// Assemblage du verdict d'un jour (EXG-08 à EXG-10, RG-01 à RG-06, v2 : points de passage).
import { cumulativeKm, midpoint } from './geo.js';
import {
  MAX_WAYPOINTS,
  atTime,
  dayVerdict,
  effectiveSpeedKmh,
  glovesAdvice,
  hourKey,
  isWorkingDay,
  nearestFullHour,
} from './rules.js';
import { valuesAt } from './weather.js';

export { MAX_WAYPOINTS };

/** Points de passage saisis (0 à 5), tolère un trajet v1 sans ce champ. */
export function waypointsOf(trip) {
  return Array.isArray(trip?.waypoints) ? trip.waypoints : [];
}

/**
 * Points météo dans l'ordre A → B (EXG-08 v2) :
 * A, P1…Pn, B ; sans point de passage : A, mi-parcours (point automatique), B.
 */
export function tripPoints(trip) {
  const wps = waypointsOf(trip);
  if (wps.length === 0) return [trip.a, midpoint(trip.a, trip.b), trip.b];
  return [trip.a, ...wps.map((w) => ({ lat: w.lat, lon: w.lon })), trip.b];
}

/** Noms affichés des points, alignés sur tripPoints. */
export function pointNames(trip) {
  const wps = waypointsOf(trip);
  const middle = wps.length === 0 ? ['Mi-parcours'] : wps.map((_, i) => `P${i + 1}`);
  return ['A', ...middle, 'B'];
}

/** Données de trajet indépendantes de la météo (RG-01, RG-02 v2). */
export function tripMetrics(trip, settings) {
  const pts = tripPoints(trip);
  // Le point automatique à mi-parcours est sur la ligne A→B : il ne rallonge pas le trajet.
  const geomPts = waypointsOf(trip).length === 0 ? [trip.a, trip.b] : pts;
  const cum = cumulativeKm(geomPts);
  if (!Number.isFinite(settings.detourCoef) || settings.detourCoef <= 0) throw new Error('Coefficient de détour invalide');
  const distanceKm = cum[cum.length - 1] * settings.detourCoef;
  const speedKmh = effectiveSpeedKmh(trip, settings);
  if (!(speedKmh > 0)) throw new Error('Vitesse invalide');
  const durationMin = (distanceKm / speedKmh) * 60;
  // Fraction du trajet parcourue à chaque point météo (0 en A, 1 en B)
  const fractions =
    waypointsOf(trip).length === 0 ? [0, 0.5, 1] : cum.map((d) => (cum[cum.length - 1] === 0 ? 0 : d / cum[cum.length - 1]));
  return { distanceKm, speedKmh, durationMin, fractions };
}

/**
 * Calcule le verdict d'un jour à partir des prévisions déjà récupérées.
 * `weather` : tableau de séries horaires alignées sur tripPoints(trip).
 */
export function computeDay({ trip, settings, weather, day }) {
  if (!isWorkingDay(day, trip.workdays)) {
    return { workingDay: false, day: hourKey(day).slice(0, 10) };
  }
  const { fractions, ...metrics } = tripMetrics(trip, settings);
  const names = pointNames(trip);
  const labels = ['', ...(waypointsOf(trip).length ? waypointsOf(trip).map((w) => w.label ?? '') : ['']), ''];
  const n = names.length;
  const fwd = [...Array(n).keys()];
  const legs = [
    { id: 'aller', label: 'Aller', start: trip.morning, order: fwd },
    { id: 'retour', label: 'Retour', start: trip.evening, order: [...fwd].reverse() },
  ];
  const points = [];
  const legResults = legs.map((leg) => {
    const t0 = atTime(day, leg.start).getTime();
    const legPoints = leg.order.map((locIndex, i) => {
      // RG-02 : le soir, le trajet part de B ; la fraction parcourue est comptée depuis B.
      const frac = leg.id === 'aller' ? fractions[locIndex] : 1 - fractions[locIndex];
      const passage = new Date(t0 + frac * metrics.durationMin * 60 * 1000);
      const key = hourKey(nearestFullHour(passage));
      const v = valuesAt(weather[locIndex], key);
      const suffix = i === 0 ? ' (départ)' : i === n - 1 ? ' (arrivée)' : '';
      const p = { leg: leg.id, name: `${names[locIndex]}${suffix}`, label: labels[locIndex], passage: passage.getTime(), forecastHour: key, ...v };
      points.push(p);
      return p;
    });
    return { id: leg.id, label: leg.label, points: legPoints };
  });
  return {
    workingDay: true,
    day: hourKey(day).slice(0, 10),
    ...metrics,
    legs: legResults,
    verdict: dayVerdict(points, settings),
    gloves: glovesAdvice(points, settings),
  };
}
