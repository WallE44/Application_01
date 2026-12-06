import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchStations,
  loadStations,
  nearestStation,
  normalize,
  parseStations,
  searchStations,
  STATIONS_KEY,
  STATIONS_MAX_AGE_MS,
  STATIONS_URL,
  StationsError,
  toTripStation,
} from '../../app/js/core/stations.js';
import { memoryStore } from '../../app/js/core/store.js';
import { createLogger } from '../../app/js/core/logs.js';
import { GARES } from '../helpers/fake-sncf.mjs';

const list = parseStations(GARES);
const okFetch = (j = GARES) => async () => ({ ok: true, status: 200, json: async () => j });

test('Liste des gares : format open data normalisé, premier code UIC retenu', () => {
  assert.equal(list.length, GARES.length);
  assert.deepEqual(list.find((s) => s.name === 'Saint-Nazaire'), { name: 'Saint-Nazaire', uic: '87481705', lat: 47.286412, lon: -2.211096 });
  assert.equal(list.find((s) => s.name === 'Avignon TGV').uic, '87318964');
  // lignes invalides ignorées
  const mixed = parseStations([...GARES.slice(0, 1), { nom: '', codes_uic: '87000000', position_geographique: { lat: 1, lon: 1 } }, { nom: 'X', codes_uic: 'abc' }, { nom: 'Y', codes_uic: '87000001', position_geographique: null }, null]);
  assert.equal(mixed.length, 1);
  assert.throws(() => parseStations({}), StationsError);
  assert.throws(() => parseStations([]), /vide/);
  assert.match(STATIONS_URL, /^https:\/\/data\.sncf\.com\/.*gares-de-voyageurs/);
});

test('EXG-17 recherche par nom : « Saint-Naz » propose Saint-Nazaire en premier', () => {
  assert.equal(normalize('  Saint-Étienne-de-Montluc '), 'saint etienne de montluc');
  assert.equal(normalize(null), '');
  const r = searchStations(list, 'Saint-Naz');
  assert.equal(r[0].name, 'Saint-Nazaire');
  assert.ok(r.some((s) => s.name === 'Saint-Hilaire - Saint-Nazaire'), 'mot commençant par la saisie');
  assert.equal(searchStations(list, 'saint naz')[0].name, 'Saint-Nazaire');
  assert.equal(searchStations(list, 'etienne')[0].name, 'Saint-Étienne-de-Montluc');
  assert.deepEqual(searchStations(list, 'aint-Naz').map((s) => s.name), ['Saint-Hilaire - Saint-Nazaire', 'Saint-Nazaire'], 'contient la saisie, ordre alphabétique');
  assert.deepEqual(searchStations(list, 'n'), [], '2 caractères minimum');
  assert.deepEqual(searchStations(list, 'zzz'), []);
  assert.equal(searchStations(list, 'sa', 2).length, 2);
  assert.equal(searchStations(list, 'nantes')[0].name, 'Nantes');
});

test('EXG-18 / RG-10 gare la plus proche de A, calculée sur le téléphone', () => {
  // A dans le centre de Nantes (place Royale)
  const n = nearestStation(list, { lat: 47.2153, lon: -1.5585 });
  assert.equal(n.station.name, 'Nantes');
  assert.ok(n.km > 1 && n.km < 1.5, `${n.km}`);
  assert.equal(nearestStation(list, { lat: 47.28, lon: -2.2 }).station.name, 'Saint-Nazaire');
  assert.throws(() => nearestStation(list, null), /Point A/);
  assert.throws(() => nearestStation([], { lat: 47, lon: -1 }), /vide/);
  assert.deepEqual(toTripStation({ ...list[0], extra: 1 }), { name: list[0].name, uic: list[0].uic, lat: list[0].lat, lon: list[0].lon });
});

test('Téléchargement de la liste des gares : erreurs claires', async () => {
  assert.equal((await fetchStations({ fetchImpl: okFetch() })).length, GARES.length);
  await assert.rejects(fetchStations({ fetchImpl: async () => { throw new TypeError('x'); } }), /injoignable/);
  await assert.rejects(fetchStations({ fetchImpl: async () => ({ ok: false, status: 503 }) }), /HTTP 503/);
  await assert.rejects(fetchStations({ fetchImpl: async () => ({ ok: true, json: async () => { throw new SyntaxError('x'); } }) }), /illisible/);
  // délai dépassé
  const slow = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('abort'))));
  await assert.rejects(fetchStations({ fetchImpl: slow, timeoutMs: 5 }), /injoignable/);
});

test('Liste des gares en cache, rafraîchie tous les 30 jours, ancienne liste gardée si échec', async () => {
  const store = memoryStore();
  const logger = createLogger(store);
  const t0 = Date.UTC(2026, 11, 6);
  let calls = 0;
  const counting = async () => { calls++; return { ok: true, status: 200, json: async () => GARES }; };
  assert.equal((await loadStations({ store, logger, fetchImpl: counting, now: t0 })).length, GARES.length);
  await loadStations({ store, logger, fetchImpl: counting, now: t0 + STATIONS_MAX_AGE_MS });
  assert.equal(calls, 1, 'pas de nouvel appel avant 30 jours');
  const down = async () => { throw new TypeError('x'); };
  assert.equal((await loadStations({ store, logger, fetchImpl: down, now: t0 + STATIONS_MAX_AGE_MS + 1 })).length, GARES.length);
  await loadStations({ store, logger, fetchImpl: counting, now: t0 + STATIONS_MAX_AGE_MS + 1 });
  assert.equal(calls, 2);
  assert.equal((await store.get(STATIONS_KEY)).fetchedAt, t0 + STATIONS_MAX_AGE_MS + 1);
  await assert.rejects(loadStations({ store: memoryStore(), fetchImpl: down }), /injoignable/);
  const logs = await logger.list();
  assert.ok(logs.some((e) => e.type === 'train' && /gares/.test(e.message)));
  assert.ok(logs.some((e) => e.type === 'error' && /Gares/.test(e.message)));
});
