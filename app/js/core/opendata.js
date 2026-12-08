// Trains sans clé (repli open data, décision user_01 du 08/12/2026) :
// - horaires théoriques : fichier data/horaires-sncf.json, préparé chaque nuit par une tâche GitHub
//   à partir du GTFS SNCF (scripts/horaires-sncf.mjs) et publié avec l'application ;
// - temps réel : flux GTFS-realtime SNCF ouvert (gtfsrt.js), sans clé, sans paramètre envoyé.
// Produit des trains au même format que trains.js (sélection RG-12/RG-13 et état RG-14 inchangés).
import { decodeFeed, GTFS_RT_URL, GtfsRtError, STOP_SKIPPED, TRIP_CANCELED, TRIP_DELETED } from './gtfsrt.js';
import { TrainError } from './trains.js';

export const TIMETABLE_URL = 'data/horaires-sncf.json';

export const relationKey = (fromUic, toUic) => `${fromUic}>${toUic}`;
/** ANO-V2-01 : un flux temps réel émis il y a plus de 15 min est traité comme en panne. */
export const RT_MAX_AGE_MS = 15 * 60e3;
/**
 * ANO-V2-06 / P-V2-1 (user_01, 08/12) : pour aujourd'hui, le flux temps réel (≈ 0,8 Mo) n'est téléchargé que
 * de 3 h avant le départ d'un train affiché jusqu'à 1 h après son arrivée théorique. Pour demain (onglet ouvert
 * par user_01), il est lu pour voir les suppressions déjà annoncées (grève) (I-16).
 */
export const RT_LEAD_MS = 3 * 3600e3;
export const RT_TAIL_MS = 3600e3;
export const realtimeNeeded = (shown, now) => shown.some((t) => now >= t.depBase - RT_LEAD_MS && now <= t.arrBase + RT_TAIL_MS);

/** ANO-V2-02 : fichier des horaires préparé il y a plus de 2 jours = tâche de nuit à vérifier. */
export const TIMETABLE_MAX_AGE_MS = 2 * 86400e3;

/** ANO-V2-04 : les 2 sens de la relation sont-ils préparés dans le fichier des horaires ? */
export const hasRelation = (tt, fromUic, toUic) => !!(tt?.relations?.[relationKey(fromUic, toUic)] && tt.relations[relationKey(toUic, fromUic)]);
const hhmm = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const pad = (n) => String(n).padStart(2, '0');
/** Date locale → « YYYY-MM-DD ». */
export const dayKeyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/**
 * Trains directs théoriques d'une relation pour un jour (`day` : Date locale à 00:00 ou plus).
 * Les heures du fichier sont en minutes depuis minuit du jour (au-delà de 1440 après minuit).
 */
export function timetableTrains(tt, fromUic, toUic, day) {
  if (!tt || typeof tt !== 'object' || !tt.relations) throw new TrainError('invalid', 'Fichier des horaires SNCF invalide');
  const rel = tt.relations[relationKey(fromUic, toUic)];
  if (!rel) throw new TrainError('relation', 'Horaires sans clé non préparés pour ces gares');
  const dk = dayKeyOf(day);
  const list = rel[dk];
  if (!Array.isArray(list)) throw new TrainError('outdated', 'Horaires sans clé non disponibles pour ce jour (fichier à mettre à jour)');
  const midnight = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const at = (min) => new Date(midnight.getFullYear(), midnight.getMonth(), midnight.getDate(), 0, min).getTime();
  return list.map((t) => {
    const depBase = at(t.dep);
    return {
      key: `${t.number}|${depBase}`,
      number: String(t.number),
      mode: String(t.mode || 'Train'),
      tripId: t.tripId,
      date: dk.replaceAll('-', ''),
      depBase,
      arrBase: at(t.arr),
      dep: depBase,
      arr: at(t.arr),
      fromUic,
      toUic,
      cancelled: false,
    };
  });
}

/** Événement temps réel d'un arrêt (heure absolue, sinon retard), en ms ; null si inconnu. */
function eventTime(ev, base) {
  if (!ev) return null;
  if (Number.isFinite(ev.time) && ev.time > 0) return ev.time * 1000;
  if (Number.isFinite(ev.delay)) return base + ev.delay * 1000;
  return null;
}

/**
 * Applique le flux temps réel aux trains théoriques.
 * Le flux ne contient que les trains suivis en temps réel. `published` : le flux couvre ce jour
 * (aujourd'hui) ; un train absent est alors « à l'heure » selon la SNCF. Pour demain, un train
 * absent reste « horaire théorique » (I-02).
 * Un arrêt sans heure dans le flux garde son heure théorique.
 */
export function applyRealtime(trains, feed, { published }) {
  return trains.map((t) => {
    const tus = (feed?.updates?.get(t.tripId) ?? []).filter((tu) => !tu.trip.startDate || tu.trip.startDate === t.date);
    if (tus.length === 0) return { ...t, realtime: !!published };
    const tu = tus[tus.length - 1];
    const sr = tu.trip.scheduleRelationship;
    if (sr === TRIP_CANCELED || sr === TRIP_DELETED) return { ...t, realtime: true, cancelled: true };
    const find = (uic) => tu.updates.find((u) => String(u.stopId ?? '').endsWith(uic));
    const du = find(t.fromUic);
    const au = find(t.toUic);
    if (du?.scheduleRelationship === STOP_SKIPPED || au?.scheduleRelationship === STOP_SKIPPED) {
      return { ...t, realtime: true, cancelled: true };
    }
    const dep = eventTime(du?.departure, t.depBase) ?? t.depBase;
    const arr = eventTime(au?.arrival, t.arrBase) ?? t.arrBase;
    return { ...t, dep, arr, realtime: true };
  });
}

async function get(url, fetchImpl, timeoutMs, label, init) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(url, { ...init, signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch (e) {
    throw new TrainError('network', `${label} injoignable (réseau indisponible ?)`, e);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new TrainError('http', `${label} en erreur (HTTP ${res.status})`);
  return res;
}

/** Fichier des horaires théoriques (même site que l'application, toujours relu sur le réseau). */
export async function fetchTimetable({ fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  const res = await get(TIMETABLE_URL, fetchImpl, timeoutMs, 'Fichier des horaires SNCF', { cache: 'no-cache' });
  try {
    return await res.json();
  } catch (e) {
    throw new TrainError('invalid', 'Fichier des horaires SNCF illisible', e);
  }
}

/** Flux temps réel décodé, limité aux trains demandés (`tripIds`). */
export async function fetchRealtime(tripIds, { fetchImpl = fetch, timeoutMs = 15000 } = {}) {
  const res = await get(GTFS_RT_URL, fetchImpl, timeoutMs, 'Flux temps réel SNCF', {});
  try {
    const keep = new Set(tripIds);
    return decodeFeed(new Uint8Array(await res.arrayBuffer()), (id) => keep.has(id));
  } catch (e) {
    throw new TrainError('invalid', e instanceof GtfsRtError ? e.message : 'Flux temps réel SNCF illisible', e);
  }
}

/**
 * Trains des 2 sens d'un jour, en un seul téléchargement du flux temps réel.
 * `dirs` : { morning: { fromUic, toUic }, evening: {…} } → { morning: trains, evening: trains }
 * Le temps réel est facultatif : s'il échoue, les trains restent en horaire théorique (rtError).
 */
export async function fetchOpenDataTrains({ dirs, day, isToday, fetchImpl = fetch, now = Date.now() }) {
  const tt = await fetchTimetable({ fetchImpl });
  const base = {};
  for (const [dir, d] of Object.entries(dirs)) base[dir] = timetableTrains(tt, d.fromUic, d.toUic, day);
  const ids = Object.values(base).flat().map((t) => t.tripId);
  // Trains qui seront affichés (sélection RG-12/RG-13 sur l'horaire théorique), sinon tous
  const shown = Object.entries(dirs).flatMap(([dir, d]) => (d.pick ? d.pick(base[dir]) : base[dir]));
  const wanted = isToday ? realtimeNeeded(shown, now) : true;
  let feed = null;
  let rtError = null;
  if (ids.length && wanted) {
    try {
      feed = await fetchRealtime(ids, { fetchImpl });
    } catch (e) {
      rtError = e;
    }
    if (feed && now - feed.timestamp > RT_MAX_AGE_MS) {
      rtError = new TrainError('stale', `flux du ${hhmm(feed.timestamp)}, trop ancien`);
      feed = null;
    }
  }
  const out = { rtError };
  for (const dir of Object.keys(base)) out[dir] = applyRealtime(base[dir], feed, { published: isToday && wanted && !rtError });
  return out;
}
