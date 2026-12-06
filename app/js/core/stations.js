// Gares de voyageurs SNCF (open data data.sncf.com, sans clé) : recherche par nom (EXG-17)
// et gare la plus proche de A (EXG-18, RG-10). Le calcul est fait sur le téléphone :
// les coordonnées de A ne sont jamais envoyées (ENF-09).
import { haversineKm, isValidPoint } from './geo.js';

export const STATIONS_URL =
  'https://data.sncf.com/api/explore/v2.1/catalog/datasets/gares-de-voyageurs/exports/json?select=nom,codes_uic,position_geographique';
export const STATIONS_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // rafraîchie tous les 30 jours
export const STATIONS_KEY = 'stations';

export class StationsError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'StationsError';
    this.cause = cause;
  }
}

/**
 * Normalise la liste open data : { name, uic, lat, lon }.
 * Une gare peut porter plusieurs codes UIC (« 87271494;87001479 ») : le premier est retenu.
 */
export function parseStations(json) {
  if (!Array.isArray(json)) throw new StationsError('Liste des gares invalide');
  const out = [];
  for (const r of json) {
    const uic = String(r?.codes_uic ?? '').split(/[;,\s]+/)[0];
    const pos = r?.position_geographique;
    const p = { name: String(r?.nom ?? '').trim(), uic, lat: Number(pos?.lat), lon: Number(pos?.lon) };
    if (p.name && /^\d{8}$/.test(uic) && isValidPoint(p)) out.push(p);
  }
  if (out.length === 0) throw new StationsError('Liste des gares vide');
  return out;
}

/** Minuscules sans accents ni ponctuation, pour une recherche tolérante (« saint naz » → « Saint-Nazaire »). */
export function normalize(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * EXG-17 : recherche par nom de ville ou de gare (2 caractères minimum).
 * Ordre : nom commençant par la saisie, puis mot commençant par la saisie, puis contenant la saisie ; puis alphabétique.
 */
export function searchStations(list, query, limit = 8) {
  const q = normalize(query);
  if (q.length < 2) return [];
  const scored = [];
  for (const s of list) {
    const n = normalize(s.name);
    let score = -1;
    if (n.startsWith(q)) score = 0;
    else if (` ${n}`.includes(` ${q}`)) score = 1;
    else if (n.includes(q)) score = 2;
    if (score >= 0) scored.push([score, s]);
  }
  scored.sort((x, y) => x[0] - y[0] || x[1].name.localeCompare(y[1].name, 'fr'));
  return scored.slice(0, limit).map(([, s]) => s);
}

/** RG-10 : gare dont la distance à vol d'oiseau au point est la plus petite (avec la distance en km). */
export function nearestStation(list, point) {
  if (!isValidPoint(point)) throw new StationsError('Point A non renseigné');
  let best = null;
  for (const s of list) {
    const d = haversineKm(point, s);
    if (!best || d < best.km) best = { station: s, km: d };
  }
  if (!best) throw new StationsError('Liste des gares vide');
  return best;
}

/** Gare au format enregistré dans le trajet. */
export const toTripStation = (s) => ({ name: s.name, uic: s.uic, lat: s.lat, lon: s.lon });

/** Téléchargement de la liste (≈ 320 Ko, une fois puis tous les 30 jours). */
export async function fetchStations({ fetchImpl = fetch, timeoutMs = 20000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(STATIONS_URL, { signal: ctrl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch (e) {
    throw new StationsError('Liste des gares injoignable (réseau indisponible ?)', e);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new StationsError(`Liste des gares en erreur (HTTP ${res.status})`);
  let json;
  try {
    json = await res.json();
  } catch (e) {
    throw new StationsError('Liste des gares illisible', e);
  }
  return parseStations(json);
}

/**
 * Liste des gares depuis le stockage local, téléchargée si absente ou âgée de plus de 30 jours.
 * En cas d'échec de mise à jour, l'ancienne liste reste utilisée.
 */
export async function loadStations({ store, logger, fetchImpl, now = Date.now() }) {
  const cached = await store.get(STATIONS_KEY);
  if (cached?.list?.length && now - cached.fetchedAt <= STATIONS_MAX_AGE_MS) return cached.list;
  try {
    const list = await fetchStations({ fetchImpl });
    await store.set(STATIONS_KEY, { fetchedAt: now, list });
    await logger?.log('train', `Liste des gares SNCF mise à jour (${list.length} gares)`);
    return list;
  } catch (e) {
    await logger?.log('error', `Gares : ${e.message}`);
    if (cached?.list?.length) return cached.list;
    throw e;
  }
}
