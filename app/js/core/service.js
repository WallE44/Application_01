// Orchestration partagée entre l'interface et le service worker :
// rafraîchissement météo, cache hors-ligne (EXG-12, RG-07) et calcul du verdict.
import { computeDay, tripMetrics, tripPoints } from './forecast.js';
import { addDays, hourKey, isStale, isWorkingDay, WEATHER_MIN_INTERVAL_MS } from './rules.js';
import { withDefaults } from './settings.js';
import { KEYS } from './store.js';
import { fetchForecast } from './weather.js';
import { fetchOpenDataTrains } from './opendata.js';
import {
  eveningLimit,
  fetchTrains,
  MORNING_WINDOW_MS,
  morningLimit,
  selectEvening,
  selectMorning,
  selectPicked,
  TRAIN_MIN_INTERVAL_MS,
  TRAIN_STALE_AFTER_MS,
  trainNotificationLine,
  trainState,
} from './trains.js';

export const tripSignature = (trip) => tripPoints(trip).map((p) => `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`).join('|');

export async function loadSettings(store) {
  return withDefaults(await store.get(KEYS.settings));
}

/**
 * Retourne le verdict du jour.
 * - Rafraîchit la météo si `refresh` est vrai (ouverture de l'app, notification) ;
 * - en cas d'échec, utilise la dernière prévision en cache (horodatée).
 * Résultat : { status, result?, fetchedAt?, stale, error?, offline }
 */
export async function getDayReport({ store, logger, userId, refresh = true, fetchImpl, now = Date.now(), dayOffset = 0 }) {
  const trip = await store.get(KEYS.trip(userId));
  if (!trip) return { status: 'no-trip' };
  const settings = await loadSettings(store);
  const day = addDays(new Date(now), dayOffset);
  if (!isWorkingDay(day, trip.workdays)) return { status: 'day-off' };

  const sig = tripSignature(trip);
  let cache = await store.get(KEYS.forecast(userId));
  if (cache && cache.sig !== sig) cache = null;
  let error = null;

  // O-1 : une prévision de moins de 15 min est réutilisée (Aujourd'hui, Demain, Actualiser, notification)
  const fresh = cache && now >= cache.fetchedAt && now - cache.fetchedAt < WEATHER_MIN_INTERVAL_MS;
  if (refresh && !fresh) {
    try {
      const { data } = await fetchForecast(tripPoints(trip), fetchImpl ? { fetchImpl } : undefined);
      cache = { sig, fetchedAt: now, weather: data };
      await store.set(KEYS.forecast(userId), cache);
      await logger?.log('weather', `Prévision Open-Meteo mise à jour (${data.length} points)`);
    } catch (e) {
      error = e.message;
      await logger?.log('error', `Météo : ${e.message}`);
    }
  }
  if (!cache) return { status: 'error', error: error ?? 'Aucune prévision disponible', stale: true };

  try {
    const result = computeDay({ trip, settings, weather: cache.weather, day });
    return { status: 'ok', result, fetchedAt: cache.fetchedAt, stale: isStale(cache.fetchedAt, now), error };
  } catch (e) {
    await logger?.log('error', `Calcul : ${e.message}`);
    return { status: 'error', error: e.message, fetchedAt: cache.fetchedAt, stale: true };
  }
}

const pad2 = (n) => String(n).padStart(2, '0');
/** « JJ/MM à HH:MM » en heure locale. */
export function stamp(ms) {
  const d = new Date(ms);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)} à ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

const DIR_LABEL = { morning: 'matin', evening: 'soir' };

/**
 * Trains d'un jour (EXG-20 à EXG-22, EXG-26, RG-11 à RG-16).
 * Résultat : { status: 'off' | 'day-off' | 'no-key' | 'no-trip' | 'ok', morning?, evening? }
 * Chaque sens : { from, to, limit, fetchedAt, stale, error, errorCode, trains: [{ train, state, rank }] }
 */
export async function getTrainReport({ store, logger, userId, refresh = true, fetchImpl, now = Date.now(), dayOffset = 0 }) {
  const trip = await store.get(KEYS.trip(userId));
  if (!trip) return { status: 'no-trip' };
  if (!trip.train?.enabled) return { status: 'off' };
  const day = addDays(new Date(now), dayOffset);
  if (!isWorkingDay(day, trip.workdays)) return { status: 'day-off' };
  const settings = await loadSettings(store);
  const openData = settings.trainProvider === 'open-data';
  if (!openData && !settings.sncfKey) return { status: 'no-key' };

  const { durationMin } = tripMetrics(trip, settings);
  const dayKey = hourKey(day).slice(0, 10);
  const today = hourKey(new Date(now)).slice(0, 10);
  const { from, to } = trip.train;
  const dirs = {
    morning: { from, to, limit: morningLimit(day, trip), auto: selectMorning, pick: openData ? (trip.train.morningPick ?? null) : null },
    evening: { from: to, to: from, limit: eveningLimit(day, trip, durationMin), auto: selectEvening, pick: openData ? (trip.train.eveningPick ?? null) : null },
  };
  // RG-20 : train choisi (heure de départ à 15 min près), sinon sélection automatique RG-12 / RG-13.
  // O-5 : fournisseur API SNCF gelé, sans choix manuel.
  for (const d of Object.values(dirs)) {
    d.select = (trains, limit) => {
      const picked = d.pick ? selectPicked(trains, d.pick, day) : null;
      if (picked) return { ...picked, picked: true };
      return { ...d.auto(trains, limit), picked: false, pickMissing: !!d.pick };
    };
  }
  const cache = (await store.get(KEYS.trains(userId))) || {};
  for (const k of Object.keys(cache)) if (k.slice(0, 10) < today) delete cache[k]; // jours passés
  let dirty = false;

  // Open data : un seul téléchargement (horaires + flux temps réel) pour les 2 sens.
  let shared = null;
  const loadOpenData = () =>
    (shared ??= fetchOpenDataTrains({
      dirs: Object.fromEntries(
        Object.entries(dirs).map(([dir, d]) => {
          const pick = (trains) => { const r = d.select(trains, d.limit); return [r.first, r.second].filter(Boolean); };
          return [dir, { fromUic: d.from.uic, toUic: d.to.uic, pick }];
        }),
      ),
      day,
      isToday: dayOffset === 0,
      fetchImpl,
      now,
    }));
  const SOURCE = openData ? 'Open data SNCF' : 'API SNCF';

  const out = { status: 'ok', day: dayKey, provider: settings.trainProvider };
  await Promise.all(
    Object.entries(dirs).map(async ([dir, d]) => {
      const cacheKey = `${dayKey}|${dir}`;
      const sig = `${settings.trainProvider}:${d.from.uic}>${d.to.uic}@${d.limit}#${d.pick ?? 'auto'}`;
      let entry = cache[cacheKey]?.sig === sig ? cache[cacheKey] : null;
      let error = null;
      let errorCode = null;
      let rtWarning = null;
      // RG-16 : au plus un appel par sens toutes les 2 min (cache)
      if (refresh && (!entry || now - entry.fetchedAt >= TRAIN_MIN_INTERVAL_MS)) {
        try {
          let trains;
          if (openData) {
            const od = await loadOpenData();
            trains = od[dir];
            if (od.rtError) rtWarning = od.rtError.message;
          } else {
            const datetime = new Date(dir === 'morning' ? d.limit - MORNING_WINDOW_MS : d.limit);
            trains = await fetchTrains({ key: settings.sncfKey, fromUic: d.from.uic, toUic: d.to.uic, datetime, minJourneys: dir === 'morning' ? 6 : 4, fetchImpl });
          }
          entry = { sig, fetchedAt: now, trains, rtWarning };
          cache[cacheKey] = entry;
          dirty = true;
          await logger?.log('train', `${SOURCE} : ${trains.length} train(s)${rtWarning ? ' sans temps réel' : ''} ${d.from.name} → ${d.to.name} (${DIR_LABEL[dir]} du ${dayKey.slice(8, 10)}/${dayKey.slice(5, 7)})`);
        } catch (e) {
          error = e.message;
          errorCode = e.code ?? 'error';
          await logger?.log('error', `${SOURCE} (${DIR_LABEL[dir]}) : ${e.message}`);
        }
      }
      const res = { from: d.from, to: d.to, limit: d.limit, error, errorCode, rtWarning: entry?.rtWarning ?? null, fetchedAt: entry?.fetchedAt ?? null, stale: false, trains: [] };
      if (entry) {
        res.stale = now - entry.fetchedAt > TRAIN_STALE_AFTER_MS;
        const { first, second, picked, pickMissing } = d.select(entry.trains, d.limit);
        res.firstMissing = !first;
        res.picked = picked;
        res.pick = d.pick;
        res.pickMissing = pickMissing;
        res.trains = [first, second]
          .map((train, rank) => (train ? { train, rank, state: trainState(train, { kind: dir, rank, limit: d.limit, picked }) } : null))
          .filter(Boolean);
      }
      out[dir] = res;
    }),
  );
  if (dirty) await store.set(KEYS.trains(userId), cache);
  return out;
}

/** Texte de la notification quotidienne (EXG-11, RG-17). `trains` : résultat de getTrainReport (optionnel). */
export function notificationText(report, trains) {
  const r = report.result;
  const title = `Pluie : ${r.verdict.levelInfo.label.toLowerCase()} (${r.verdict.maxProb} %)`;
  const advice =
    r.verdict.level === 2
      ? 'Prenez vos vêtements de pluie.'
      : r.verdict.level === 1
        ? 'Vêtements de pluie conseillés.'
        : 'Pas besoin de vêtements de pluie aujourd’hui.';
  // ANO-10 : une prévision ancienne (pas de réseau) est signalée dans la notification
  const old = report.stale && Number.isFinite(report.fetchedAt) ? ` Prévision du ${stamp(report.fetchedAt)}, non mise à jour.` : '';
  const lines = [`${advice} ${r.gloves.label}.${old}`];
  // RG-17 : ligne train = 1er train du matin (RG-12) ; omise sans données train.
  const first = trains?.status === 'ok' ? trains.morning?.trains?.find((t) => t.rank === 0) : null;
  if (first) lines.push(trainNotificationLine(first.train, first.state));
  return { title, body: lines.join('\n') };
}
