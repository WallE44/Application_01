// Recette v2.1.0 (Rec_A, 08/12/2026) : choix manuel des trains (RG-20, EXG-28/29) et optimisations O-1, O-4, O-5.
// Cas REC-V21-xx du cahier de recette v2.3. Horaires réels du mardi 08/12/2026 (relevés en CI).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLogger } from '../../app/js/core/logs.js';
import { memoryStore, KEYS } from '../../app/js/core/store.js';
import { DEFAULT_SETTINGS } from '../../app/js/core/settings.js';
import { getDayReport, getTrainReport, notificationText } from '../../app/js/core/service.js';
import { GTFS_RT_URL } from '../../app/js/core/gtfsrt.js';
import { TIMETABLE_URL } from '../../app/js/core/opendata.js';
import { pickConflict, selectPicked, trainState } from '../../app/js/core/trains.js';
import { validateTrip } from '../../app/js/core/rules.js';
import { listShell, updateSw } from '../../scripts/sw-shell.mjs';
import { encodeFeed } from '../helpers/fake-gtfsrt.mjs';
import { NANTES, SAINT_NAZAIRE, timetableJson, tripIdOf } from '../helpers/fake-sncf.mjs';
import { openMeteoJson, flat } from '../helpers/fake-weather.mjs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const REEL_MATIN = [
  ['05:23', '05:58', '8900'], ['06:08', '06:46', '858052'], ['06:34', '07:24', '858004'], ['07:04', '07:44', '858054'],
  ['07:34', '08:24', '858006'], ['08:10', '08:48', '858056'], ['08:23', '08:58', '8912'], ['08:36', '09:26', '858008'],
  ['09:10', '09:48', '858058'], ['10:15', '10:52', '858012'],
];
const REEL_SOIR = [
  ['16:09', '16:44', '858073'], ['16:36', '17:23', '858023'], ['17:09', '17:44', '858075'], ['17:34', '18:23', '858025'],
  ['18:06', '18:44', '858077'], ['18:38', '19:27', '858027'], ['19:09', '19:44', '858079'], ['19:40', '20:29', '858029'],
];
const TUE = new Date(2026, 11, 8);
const WED = new Date(2026, 11, 9);
const at = (h, m, d = 8) => new Date(2026, 11, d, h, m).getTime();
const TT = timetableJson([TUE, WED], { morning: REEL_MATIN, evening: REEL_SOIR });
const A = { lat: 47.2153, lon: -1.5585 };
const B = { lat: 47.2557, lon: -1.5276 };
const trip = (train = {}, over = {}) => ({
  a: A, b: B, morning: '09:00', evening: '18:00', workdays: [1, 2, 3, 4, 5], mode: 'bike', manualSpeed: null,
  train: { enabled: true, from: SAINT_NAZAIRE, to: NANTES, marginMin: 5, ...train }, ...over,
});
async function setup(t = trip(), settings = DEFAULT_SETTINGS) {
  const store = memoryStore();
  await store.set(KEYS.trip('u1'), t);
  await store.set(KEYS.settings, settings);
  return { store, logger: createLogger(store), userId: 'u1' };
}
function fakeFetch(feed, calls = []) {
  return async (url, init = {}) => {
    calls.push(String(url));
    if (url === TIMETABLE_URL) return { ok: true, status: 200, json: async () => TT };
    if (url === GTFS_RT_URL) return { ok: true, status: 200, arrayBuffer: async () => feed.buffer };
    if (String(url).startsWith('https://api.open-meteo.com')) return { ok: true, status: 200, json: async () => openMeteoJson(TUE, flat(10, 0, 12)) };
    if (String(url).startsWith('https://api.sncf.com')) return { ok: true, status: 200, json: async () => ({ journeys: [] }) };
    throw new Error(`requête inattendue ${url}`);
  };
}
const emptyFeed = (now) => encodeFeed([], { timestamp: Math.floor(now / 1000) });
const nums = (r) => r.trains.map((t) => t.train.number);

test('REC-V21-F01 RG-20 exemple de la SDB : choix 07:40, trains 07:31 / 07:52 / 08:20 → 07:31 puis 07:52', () => {
  const mk = (hh, mm, n) => ({ number: n, depBase: at(hh, mm), arrBase: at(hh, mm + 40) });
  const r = selectPicked([mk(8, 20, 'c'), mk(7, 52, 'b'), mk(7, 31, 'a')], '07:40', TUE);
  assert.deepEqual([r.first.number, r.second.number], ['a', 'b']);
  // Égalité d'écart (07:30 et 07:50 pour 07:40) : le plus tôt
  const tie = selectPicked([mk(7, 50, 'y'), mk(7, 30, 'x')], '07:40', TUE);
  assert.equal(tie.first.number, 'x');
  // Bornes 15 min : 15 min reconnu, 16 min non
  assert.equal(selectPicked([mk(7, 55, 'z')], '07:40', TUE).first.number, 'z');
  assert.equal(selectPicked([mk(7, 56, 'z')], '07:40', TUE), null);
  // Dernier train choisi : pas de secours
  assert.equal(selectPicked([mk(7, 40, 'z')], '07:40', TUE).second, null);
});

test('REC-V21-F02 EXG-29 train du matin choisi (07:34) appliqué sur les horaires réels ; le secours est le direct suivant', async () => {
  const env = await setup(trip({ morningPick: '07:34' }));
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(emptyFeed(at(7, 0))), now: at(7, 0) });
  assert.equal(r.morning.picked, true);
  assert.deepEqual(nums(r.morning), ['858006', '858056']);
  assert.equal(r.morning.trains[0].state.compromised, false, '08:24 ≤ limite 08:55');
  // Le soir sans choix : sélection automatique inchangée
  assert.equal(r.evening.picked, false);
  assert.equal(r.evening.pickMissing, false);
});

test('REC-V21-F03 RG-20 train choisi du matin qui arrive après la limite : « correspondance compromise »', async () => {
  const env = await setup(trip({ morningPick: '08:36' }));
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(emptyFeed(at(7, 0))), now: at(7, 0) });
  assert.equal(r.morning.trains[0].train.number, '858008');
  assert.equal(r.morning.trains[0].state.compromised, true, '09:26 > 08:55, sans retard');
});

test('REC-V21-F04 RG-20 train choisi du soir parti avant la limite : « correspondance compromise »', async () => {
  const env = await setup(trip({ eveningPick: '17:34' }));
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(emptyFeed(at(7, 0))), now: at(7, 0) });
  assert.equal(r.evening.trains[0].train.number, '858025');
  assert.equal(r.evening.trains[0].state.compromised, true);
  assert.equal(r.evening.trains[1].state.compromised, false, 'le secours n’est jamais signalé');
  assert.equal(trainState({ realtime: false, cancelled: false, dep: at(18, 40), depBase: at(18, 40) }, { kind: 'evening', rank: 0, limit: at(18, 30), picked: true }).compromised, false);
});

test('REC-V21-F05 EXG-29 aucun train à 15 min près : choix automatique + message', async () => {
  const env = await setup(trip({ morningPick: '11:30' }));
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(emptyFeed(at(7, 0))), now: at(7, 0) });
  assert.equal(r.morning.picked, false);
  assert.equal(r.morning.pickMissing, true);
  assert.deepEqual(nums(r.morning), ['858056', '8912'], 'retour à RG-12');
  assert.match(read('app/js/ui/screens/home.js'), /Aucun train proche de \$\{data\.pick\} ce jour : choix automatique\./);
});

test('REC-V21-F06 Train choisi supprimé dans le flux : affiché « supprimé », secours proposé', async () => {
  const env = await setup(trip({ morningPick: '07:34' }));
  const feed = encodeFeed([{ tripId: tripIdOf('858006', TUE), startDate: '20261208', relationship: 3 }], { timestamp: Math.floor(at(7, 0) / 1000) });
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(feed), now: at(7, 0) });
  assert.equal(r.morning.trains[0].state.code, 'cancelled');
  assert.equal(r.morning.trains[1].train.number, '858056');
});

test('REC-V21-F07 RG-17 notification : ligne du train choisi', async () => {
  const env = await setup(trip({ morningPick: '07:34' }));
  const fetchImpl = fakeFetch(emptyFeed(at(7, 30)));
  const day = await getDayReport({ ...env, fetchImpl, now: at(7, 30) });
  const trains = await getTrainReport({ ...env, fetchImpl, now: at(7, 30) });
  assert.match(notificationText(day, trains).body, /Train 07:34 → 08:24, à l’heure/);
});

test('REC-V21-F08 Vue « Demain » : le choix s’applique aussi au lendemain', async () => {
  const env = await setup(trip({ morningPick: '07:34' }));
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(emptyFeed(at(20, 0))), now: at(20, 0), dayOffset: 1 });
  assert.deepEqual(nums(r.morning), ['858006', '858056']);
});

test('REC-V21-F09 Changer de choix invalide le cache des trains (pas d’ancien train affiché)', async () => {
  const env = await setup(trip({ morningPick: '07:34' }));
  const calls = [];
  await getTrainReport({ ...env, fetchImpl: fakeFetch(emptyFeed(at(7, 0)), calls), now: at(7, 0) });
  await env.store.set(KEYS.trip('u1'), trip({ morningPick: '08:10' }));
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(emptyFeed(at(7, 1)), calls), now: at(7, 1) });
  assert.equal(r.morning.trains[0].train.number, '858056');
});

test('REC-V21-F10 EXG-28 validation : heure HH:MM ou rien', () => {
  assert.equal(validateTrip(trip({ morningPick: '07:34', eveningPick: null })).ok, true);
  for (const bad of ['7h34', '25:00', '07:34;<b>', 734]) assert.equal(validateTrip(trip({ morningPick: bad })).ok, false, String(bad));
});

test('REC-V21-F11 O-5 fournisseur API SNCF : le choix manuel est ignoré (mode gelé)', async () => {
  const env = await setup(trip({ morningPick: '07:34' }), { ...DEFAULT_SETTINGS, trainProvider: 'api-sncf', sncfKey: 'cle-test' });
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(emptyFeed(at(7, 0))), now: at(7, 0) });
  assert.equal(r.morning.picked, false);
  assert.equal(r.morning.pickMissing, false);
});

test('REC-V21-F12 O-1 météo réutilisée moins de 15 min, relue à 15 min, relue si le trajet change', async () => {
  const env = await setup();
  const calls = [];
  const f = fakeFetch(emptyFeed(at(7, 0)), calls);
  const meteo = () => calls.filter((u) => u.startsWith('https://api.open-meteo.com')).length;
  await getDayReport({ ...env, fetchImpl: f, now: at(7, 0) });
  await getDayReport({ ...env, fetchImpl: f, now: at(7, 14) });
  await getDayReport({ ...env, fetchImpl: f, now: at(7, 0), dayOffset: 1 });
  assert.equal(meteo(), 1, 'Aujourd’hui, Actualiser, Demain : un seul appel en 15 min');
  await getDayReport({ ...env, fetchImpl: f, now: at(7, 15) });
  assert.equal(meteo(), 2);
  await env.store.set(KEYS.trip('u1'), trip({}, { b: { lat: 47.3, lon: -1.5 } }));
  await getDayReport({ ...env, fetchImpl: f, now: at(7, 16) });
  assert.equal(meteo(), 3, 'trajet modifié : nouvelle prévision');
  // Horloge du téléphone reculée : pas de réutilisation d'une prévision « du futur »
  await getDayReport({ ...env, fetchImpl: f, now: at(7, 10) });
  assert.equal(meteo(), 4);
});

test('REC-V21-T01 O-4 liste hors-ligne générée : tous les fichiers de l’app, ni données ni licences, à jour', () => {
  const files = listShell();
  for (const f of ['index.html', 'js/ui/screens/trip-train.js', 'js/core/trains.js', 'css/app.css', 'manifest.webmanifest']) assert.ok(files.includes(f), f);
  assert.ok(!files.some((f) => f.startsWith('data/') || f === 'sw.js' || /LICENSE/.test(f)));
  const sw = read('app/sw.js');
  assert.equal(updateSw(sw, files), sw, 'app/sw.js à jour');
  assert.match(read('.github/workflows/ci-pages.yml'), /node scripts\/sw-shell\.mjs --check/);
});

test('REC-V21-T02 Version à jour partout (2.2.0 depuis le lot v2.2)', () => {
  assert.equal(JSON.parse(read('package.json')).version, '2.2.0');
  assert.match(read('app/sw.js'), /const VERSION = 'v2\.2\.0';/);
  assert.match(read('app/js/ui/app.js'), /APP_VERSION = '2\.2\.0'/);
});

test('REC-V21-S01 Choix du train : rien de plus n’est envoyé (2 requêtes, sans paramètre)', async () => {
  const env = await setup(trip({ morningPick: '07:34', eveningPick: '18:06' }));
  const calls = [];
  await getTrainReport({ ...env, fetchImpl: fakeFetch(emptyFeed(at(7, 0)), calls), now: at(7, 0) });
  assert.deepEqual(calls, [TIMETABLE_URL, GTFS_RT_URL]);
});

test('REC-V21-F13 ANO-V21-01 trains incompatibles signalés dans Mon trajet (bornes comprises)', () => {
  const lim = at(7, 55);
  const t = (dep, arr) => ({ depBase: dep, arrBase: arr });
  assert.equal(pickConflict('morning', t(at(7, 15), at(7, 58)), lim), 'arrive après 07:55');
  assert.equal(pickConflict('morning', t(at(7, 15), at(7, 55)), lim), null, 'arrivée pile à la limite : compatible (RG-12)');
  assert.equal(pickConflict('evening', t(at(17, 5), at(17, 48)), at(17, 57)), 'part avant 17:57');
  assert.equal(pickConflict('evening', t(at(17, 57), at(18, 40)), at(17, 57)), null, 'départ pile à la limite : compatible (RG-13)');
  assert.equal(pickConflict('morning', null, lim), null);
  assert.equal(pickConflict('morning', t(0, 1), NaN), null);
  const ui = read('app/js/ui/screens/trip-train.js');
  assert.match(ui, /pickConflict/);
  assert.match(ui, /-warn/, 'avertissement repris sous la liste');
});
