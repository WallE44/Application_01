// Trains (EXG-17 à EXG-26, RG-11 à RG-14, RG-16) : API SNCF (moteur Navitia, api.sncf.com).
// Seuls partent vers l'API les codes des 2 gares et la date/heure (ENF-09).
// La clé est envoyée dans l'en-tête Authorization, jamais dans l'URL ni dans les journaux (ENF-10).
import { atTime } from './rules.js';

export const SNCF_API = 'https://api.sncf.com/v1/coverage/sncf';
export const TRAIN_MIN_INTERVAL_MS = 2 * 60 * 1000; // RG-16 : au plus un appel par sens toutes les 2 min
export const TRAIN_STALE_AFTER_MS = 30 * 60 * 1000; // RG-16 : périmé au-delà de 30 min
export const MORNING_WINDOW_MS = 3 * 60 * 60 * 1000; // recherche du matin : départs à partir de limite − 3 h
export const FORBIDDEN_MODES = Object.freeze(['physical_mode:Bus', 'physical_mode:Coach', 'physical_mode:Taxi']);

export class TrainError extends Error {
  /** code : no-key | refused | quota | network | http | invalid */
  constructor(code, message, cause) {
    super(message);
    this.name = 'TrainError';
    this.code = code;
    this.cause = cause;
  }
}

const pad = (n) => String(n).padStart(2, '0');

/** Date locale → format Navitia « YYYYMMDDTHHMMSS ». */
export function navitiaDateTime(date) {
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}T${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

/** Format Navitia (heure locale de la France) → millisecondes ; NaN si invalide. */
export function parseNavitiaDateTime(s) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(String(s ?? ''));
  if (!m) return NaN;
  const [, y, mo, d, h, mi, se] = m.map(Number);
  return new Date(y, mo - 1, d, h, mi, se).getTime();
}

export const stopAreaId = (uic) => `stop_area:SNCF:${uic}`;

/** URL de recherche d'itinéraires entre 2 gares. */
export function buildJourneysUrl({ fromUic, toUic, datetime, freshness, minJourneys = 6 }) {
  const p = new URLSearchParams({
    from: stopAreaId(fromUic),
    to: stopAreaId(toUic),
    datetime: navitiaDateTime(datetime),
    datetime_represents: 'departure',
    data_freshness: freshness,
    min_nb_journeys: String(minJourneys),
    max_nb_journeys: String(minJourneys + 4),
    direct_path: 'none',
    max_nb_transfers: '0', // trains directs seulement (décision user_01 du 06/12/2026, I-04)
  });
  for (const f of FORBIDDEN_MODES) p.append('forbidden_uris[]', f);
  return `${SNCF_API}/journeys?${p.toString()}`;
}

const NO_SOLUTION_IDS = new Set(['no_solution', 'date_out_of_bounds', 'no_origin', 'no_destination', 'no_origin_nor_destination']);

/**
 * Lit une réponse « journeys ». Un itinéraire = un train (ou plusieurs avec correspondance).
 * Seuls les trains directs sont gardés (décision user_01 du 06/12/2026).
 * Retourne [{ key, number, mode, depBase, arrBase, dep, arr, cancelled }].
 */
export function parseJourneys(json) {
  if (json == null || typeof json !== 'object') throw new TrainError('invalid', 'Réponse SNCF illisible');
  if (!Array.isArray(json.journeys)) {
    if (NO_SOLUTION_IDS.has(json.error?.id)) return [];
    throw new TrainError('invalid', 'Réponse SNCF invalide (aucun itinéraire)');
  }
  const noService = new Set(
    (json.disruptions ?? []).filter((d) => d?.severity?.effect === 'NO_SERVICE').map((d) => d.id),
  );
  const seen = new Set();
  const trains = [];
  for (const j of json.journeys) {
    const pts = (j?.sections ?? []).filter((s) => s?.type === 'public_transport');
    // Trains directs seulement (I-04) : un itinéraire avec correspondance est ignoré.
    if (pts.length !== 1) continue;
    const first = pts[0];
    const last = pts[pts.length - 1];
    const info = first.display_informations ?? {};
    const depBase = parseNavitiaDateTime(first.base_departure_date_time ?? first.departure_date_time);
    const arrBase = parseNavitiaDateTime(last.base_arrival_date_time ?? last.arrival_date_time);
    const dep = parseNavitiaDateTime(first.departure_date_time);
    const arr = parseNavitiaDateTime(last.arrival_date_time);
    if (![depBase, arrBase, dep, arr].every(Number.isFinite)) continue;
    const number = String(info.trip_short_name || info.headsign || info.label || '?');
    const key = `${number}|${depBase}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const linked = (info.links ?? []).filter((l) => l?.type === 'disruption').map((l) => l.id);
    trains.push({
      key,
      number,
      mode: String(info.commercial_mode || info.physical_mode || 'Train'),
      depBase,
      arrBase,
      dep,
      arr,
      cancelled: j.status === 'NO_SERVICE' || linked.some((id) => noService.has(id)),
    });
  }
  return trains;
}

/**
 * Fusionne horaires théoriques et temps réel : les trains sont ceux du théorique (sélection RG-12/RG-13),
 * les heures et suppressions viennent du temps réel quand le même train y figure (numéro + départ théorique).
 */
export function mergeRealtime(base, realtime) {
  const rt = new Map((realtime ?? []).map((t) => [t.key, t]));
  return base.map((t) => {
    const r = rt.get(t.key);
    if (!r) return { ...t, dep: t.depBase, arr: t.arrBase, realtime: false };
    return { ...t, dep: r.dep, arr: r.arr, cancelled: t.cancelled || r.cancelled, realtime: true };
  });
}

/** RG-11 : limite du matin = départ de A − marge (ms). */
export function morningLimit(day, trip) {
  return atTime(day, trip.morning).getTime() - trip.train.marginMin * 60 * 1000;
}

/** RG-11 : limite du soir = départ de B + durée B→A + marge, arrondie à la minute supérieure (ms). */
export function eveningLimit(day, trip, durationMin) {
  const t = atTime(day, trip.evening).getTime() + (durationMin + trip.train.marginMin) * 60 * 1000;
  return Math.ceil(t / 60000) * 60000;
}

/**
 * RG-12 : 1er train = arrivée théorique la plus proche de la limite, avant ou à la limite ;
 * 2e = le train suivant sur la relation (secours), même s'il arrive après la limite.
 * Sans 1er train possible : on affiche le premier train après la limite comme secours.
 */
export function selectMorning(trains, limit) {
  const sorted = [...trains].sort((x, y) => x.arrBase - y.arrBase || x.depBase - y.depBase);
  let i = -1;
  for (let k = 0; k < sorted.length; k++) if (sorted[k].arrBase <= limit) i = k;
  if (i < 0) return { first: null, second: sorted[0] ?? null };
  return { first: sorted[i], second: sorted[i + 1] ?? null };
}

/** RG-13 : 1er train = départ théorique le plus proche de la limite, après ou à la limite ; 2e = le suivant. */
export function selectEvening(trains, limit) {
  const sorted = [...trains].filter((t) => t.depBase >= limit).sort((x, y) => x.depBase - y.depBase || x.arrBase - y.arrBase);
  return { first: sorted[0] ?? null, second: sorted[1] ?? null };
}

/** RG-20 : écart toléré entre l'heure choisie et le départ théorique du jour. */
export const PICK_TOLERANCE_MIN = 15;

/**
 * RG-20 : train choisi, reconnu par son seul départ théorique (HH:MM), à 15 min près, le plus proche
 * (à égalité, le plus tôt) ; 2e = le train direct suivant du même jour. null si aucun train à 15 min près.
 */
export function selectPicked(trains, pickHhmm, day) {
  const [h, m] = String(pickHhmm).split(':').map(Number);
  const target = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
  const sorted = [...trains].sort((x, y) => x.depBase - y.depBase);
  let best = -1;
  sorted.forEach((t, i) => {
    const gap = Math.abs(t.depBase - target);
    if (gap <= PICK_TOLERANCE_MIN * 60e3 && (best < 0 || gap < Math.abs(sorted[best].depBase - target))) best = i;
  });
  if (best < 0) return null;
  return { first: sorted[best], second: sorted[best + 1] ?? null };
}

/**
 * RG-14 : état d'un train. Retard en minutes = temps réel − théorique :
 * à l'arrivée pour le matin (enchaînement avec le trajet A→B), au départ pour le soir.
 * `compromised` : 1er train du matin qui, avec son retard, arrive après la limite (EXG-22) ;
 * train choisi du soir (RG-20, `picked`) qui part avant la limite du soir.
 */
export function trainState(train, { kind, rank, limit, picked = false }) {
  if (train.cancelled) return { code: 'cancelled', label: 'supprimé', delayMin: null, compromised: false };
  // Heures réelles si connues, sinon théoriques (un train choisi peut déjà être hors limite sans retard)
  const compromised = rank === 0 && (kind === 'morning' ? train.arr > limit : picked && train.dep < limit);
  if (!train.realtime) return { code: 'theoretical', label: 'horaire théorique', delayMin: null, compromised };
  const diff = kind === 'morning' ? train.arr - train.arrBase : train.dep - train.depBase;
  const delayMin = Math.round(diff / 60000);
  if (delayMin <= 0) return { code: 'on-time', label: 'à l’heure', delayMin: 0, compromised };
  return { code: 'late', label: `retard de ${delayMin} min`, delayMin, compromised };
}

const hhmm = (ms) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * ANO-V21-01 : train proposé au choix (RG-20) incompatible avec la limite RG-11, sur les horaires théoriques.
 * Matin : arrivée après la limite ; soir : départ avant la limite. Retourne le texte « arrive après HH:MM »
 * ou « part avant HH:MM », ou null (compatible, ou limite inconnue).
 */
export function pickConflict(kind, train, limit) {
  if (!train || !Number.isFinite(limit)) return null;
  if (kind === 'morning') return train.arrBase > limit ? `arrive après ${hhmm(limit)}` : null;
  return train.depBase < limit ? `part avant ${hhmm(limit)}` : null;
}

/** RG-17 : ligne train de la notification « Train HH:MM → HH:MM, à l'heure ». */
export function trainNotificationLine(train, state) {
  if (!train) return null;
  return `Train ${hhmm(train.depBase)} → ${hhmm(train.arrBase)}, ${state.label}`;
}

async function call(url, key, fetchImpl, timeoutMs) {
  if (!key) throw new TrainError('no-key', 'Clé API SNCF non renseignée');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(url, { headers: { Authorization: key }, signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch (e) {
    throw new TrainError('network', 'API SNCF injoignable (réseau indisponible ?)', e);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 || res.status === 403) throw new TrainError('refused', 'Clé API SNCF refusée');
  if (res.status === 429) throw new TrainError('quota', 'Quota de l’API SNCF dépassé, réessayez plus tard');
  let json = null;
  try {
    json = await res.json();
  } catch (e) {
    if (res.ok) throw new TrainError('invalid', 'Réponse SNCF illisible', e);
  }
  if (!res.ok && !NO_SOLUTION_IDS.has(json?.error?.id)) throw new TrainError('http', `API SNCF en erreur (HTTP ${res.status})`);
  return json;
}

/** Trains d'une relation autour d'une heure : théorique + temps réel fusionnés. */
export async function fetchTrains({ key, fromUic, toUic, datetime, minJourneys, fetchImpl = fetch, timeoutMs = 10000 }) {
  const base = parseJourneys(await call(buildJourneysUrl({ fromUic, toUic, datetime, freshness: 'base_schedule', minJourneys }), key, fetchImpl, timeoutMs));
  let rt = [];
  if (base.length) rt = parseJourneys(await call(buildJourneysUrl({ fromUic, toUic, datetime, freshness: 'realtime', minJourneys }), key, fetchImpl, timeoutMs));
  return mergeRealtime(base, rt);
}

/** EXG-25 : test de la clé (réponse en moins de 10 s). */
export async function testKey(key, { fetchImpl = fetch, timeoutMs = 10000 } = {}) {
  try {
    await call(SNCF_API, String(key ?? '').trim(), fetchImpl, timeoutMs);
    return { ok: true, message: 'Clé valide' };
  } catch (e) {
    if (e.code === 'refused') return { ok: false, message: 'Clé refusée' };
    return { ok: false, message: e.message };
  }
}
