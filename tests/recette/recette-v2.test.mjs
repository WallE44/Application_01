// Recette v2 (Rec_A, 08/12/2026) : cas complémentaires à ceux de Dev_A, fournisseur par défaut « Open data SNCF ».
// Chaque test porte l'identifiant du cas du cahier de recette v2 (REC-V2-xx).
// Après les corrections de Dev_A (commit 2a81d87), les cas ANO-V2-01 à 05 sont des tests de non-régression : ils échouent si une anomalie revient.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLogger } from '../../app/js/core/logs.js';
import { memoryStore, KEYS } from '../../app/js/core/store.js';
import { DEFAULT_SETTINGS } from '../../app/js/core/settings.js';
import { getDayReport, getTrainReport, notificationText } from '../../app/js/core/service.js';
import { GTFS_RT_URL } from '../../app/js/core/gtfsrt.js';
import { TIMETABLE_URL } from '../../app/js/core/opendata.js';
import { tripMetrics } from '../../app/js/core/forecast.js';
import { eveningLimit } from '../../app/js/core/trains.js';
import { encodeFeed } from '../helpers/fake-gtfsrt.mjs';
import { NANTES, SAINT_NAZAIRE, timetableJson, tripIdOf } from '../helpers/fake-sncf.mjs';
import { openMeteoJson, flat } from '../helpers/fake-weather.mjs';

const root = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
export const findings = [];
const note = (id, text) => findings.push({ id, text });

// Horaires RÉELS du mardi 08/12/2026 (relevés par O-01 dans GitHub Actions, PR 5, run 48060453472).
const REEL_MATIN = [
  ['05:23', '05:58', '8900'], ['06:08', '06:46', '858052'], ['06:34', '07:24', '858004'], ['07:04', '07:44', '858054'],
  ['07:34', '08:24', '858006'], ['08:10', '08:48', '858056'], ['08:23', '08:58', '8912'], ['08:36', '09:26', '858008'],
  ['09:10', '09:48', '858058'], ['10:15', '10:52', '858012'], ['17:10', '17:48', '858074'], ['20:10', '20:48', '858080'],
];
const REEL_SOIR = [
  ['06:31', '07:23', '858003'], ['16:09', '16:44', '858073'], ['16:36', '17:23', '858023'], ['17:09', '17:44', '858075'],
  ['17:34', '18:23', '858025'], ['18:06', '18:44', '858077'], ['18:38', '19:27', '858027'], ['19:09', '19:44', '858079'],
  ['19:40', '20:29', '858029'], ['20:00', '20:34', '8905'], ['21:00', '21:34', '8931'], ['22:13', '22:53', '858091'],
];
const TUE = new Date(2026, 11, 8);
const WED = new Date(2026, 11, 9);
const TUE_0700 = new Date(2026, 11, 8, 7, 0).getTime();
const TT = timetableJson([TUE, WED], { morning: REEL_MATIN, evening: REEL_SOIR });
const A = { lat: 47.2153, lon: -1.5585 };
const B = { lat: 47.2557, lon: -1.5276 };
const trip = (over = {}) => ({
  a: A, b: B, morning: '09:00', evening: '18:00', workdays: [1, 2, 3, 4, 5], mode: 'bike', manualSpeed: null,
  train: { enabled: true, from: SAINT_NAZAIRE, to: NANTES, marginMin: 5 }, ...over,
});
async function setup(t = trip(), settings = DEFAULT_SETTINGS) {
  const store = memoryStore();
  await store.set(KEYS.trip('u1'), t);
  await store.set(KEYS.settings, settings);
  return { store, logger: createLogger(store), userId: 'u1' };
}
/** fetch simulé : horaires + flux ; garde toutes les requêtes (URL + options). */
function fakeFetch(feed, calls = [], { tt = TT } = {}) {
  return async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (url === TIMETABLE_URL) return { ok: true, status: 200, json: async () => tt };
    if (url === GTFS_RT_URL) return { ok: true, status: 200, arrayBuffer: async () => feed.buffer };
    if (String(url).startsWith('https://api.open-meteo.com')) return { ok: true, status: 200, json: async () => openMeteoJson(TUE, flat(10, 0, 12)) };
    throw new Error(`requête inattendue ${url}`);
  };
}
const ts = (ms) => Math.floor(ms / 1000);

// ---------- Fonctionnel / métier sur les horaires réels ----------
test('REC-V2-F01 RG-11/12/13 sur les horaires réels du 08/12 (A à 09:00, B à 18:00, marge 5 min)', async () => {
  const env = await setup();
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(encodeFeed([], { timestamp: ts(TUE_0700) })), now: TUE_0700 });
  // Matin : limite 08:55 → 1er = arrivée ≤ 08:55 la plus proche = 08:10 → 08:48 (858056) ; 2e = le suivant 8912 (08:58)
  assert.deepEqual(r.morning.trains.map((t) => t.train.number), ['858056', '8912']);
  assert.equal(r.morning.trains[0].state.label, 'à l’heure', 'I-14 : absent du flux aujourd’hui = à l’heure');
  // Soir : limite = 18:00 + durée B→A + 5 min, arrondie → 1er train partant à partir de la limite
  const { durationMin } = tripMetrics(trip(), DEFAULT_SETTINGS);
  const lim = eveningLimit(TUE, trip(), durationMin);
  assert.equal(new Date(lim).getHours() * 60 + new Date(lim).getMinutes(), 18 * 60 + Math.ceil(durationMin + 5));
  const after = REEL_SOIR.filter(([dep]) => { const [h, m] = dep.split(':').map(Number); return h * 60 + m >= 18 * 60 + Math.ceil(durationMin + 5); });
  assert.deepEqual(r.evening.trains.map((t) => t.train.number), after.slice(0, 2).map((x) => x[2]));
});

test('REC-V2-F02 Vue « Demain » : suppression annoncée la veille (grève) affichée « supprimé »', async () => {
  const env = await setup();
  const feed = encodeFeed([{ tripId: tripIdOf('858056', WED), startDate: '20261209', relationship: 3 }], { timestamp: ts(TUE_0700) });
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(feed), now: TUE_0700, dayOffset: 1 });
  assert.equal(r.morning.trains[0].train.number, '858056');
  assert.equal(r.morning.trains[0].state.code, 'cancelled');
  assert.equal(r.morning.trains[1].state.label, 'horaire théorique', 'I-02 / I-14 : demain, absent du flux = théorique');
});

test('REC-V2-F03 Même numéro de train, autre jour dans le flux : ignoré (pas de faux retard)', async () => {
  const env = await setup();
  const feed = encodeFeed([{ tripId: tripIdOf('858056', TUE), startDate: '20261207', updates: [{ stopId: 'StopPoint:OCETrain TER-87481002', arrival: { delay: 1800 } }] }], { timestamp: ts(TUE_0700) });
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(feed), now: TUE_0700 });
  assert.equal(r.morning.trains[0].state.label, 'à l’heure');
});

test('REC-V2-F04 Flux temps réel ancien (émis 3 h avant) : constat ANO-V2-01', async () => {
  const env = await setup();
  const feed = encodeFeed([], { timestamp: ts(TUE_0700 - 3 * 3600e3) });
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(feed), now: TUE_0700 });
  const s = r.morning.trains[0].state;
  if (s.code === 'on-time' && !r.morning.rtWarning) {
    note('ANO-V2-01', 'Un flux temps réel ancien (horodatage de 3 h) est utilisé sans contrôle : tous les trains absents sont annoncés « à l’heure » et aucun avertissement n’est affiché.');
  }
  assert.equal(s.code, 'theoretical', 'ANO-V2-01 corrigée : horaires théoriques');
  assert.match(r.morning.rtWarning ?? '', /flux du 04:00, trop ancien/);
});

test('REC-V2-F05 Départ de B après le dernier train : message affiché (constat ANO-V2-03)', async () => {
  const env = await setup(trip({ evening: '22:30' }));
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(encodeFeed([], { timestamp: ts(TUE_0700) })), now: TUE_0700 });
  assert.equal(r.evening.trains.length, 0);
  const home = read('app/js/ui/screens/home.js');
  if (/Aucun train direct trouvé entre/.test(home) && !/après/.test(home.match(/Aucun train direct trouvé[^\n]*/)[0])) {
    note('ANO-V2-03', 'Soir après le dernier train : l’accueil dit « Aucun train direct trouvé entre Nantes et Saint-Nazaire », alors qu’il y en a dans la journée ; message à préciser (« plus de train direct après HH:MM »).');
  }
  assert.match(home, /Plus de train direct après \$\{fmtTime\(data\.limit\)\}/, 'ANO-V2-03 corrigée');
});

test('REC-V2-F06 Gare hors relations préparées (Nantes-Chantenay) : trains indisponibles, verdict pluie intact (constat ANO-V2-04)', async () => {
  const chantenay = { name: 'Chantenay', uic: '87481614' };
  const env = await setup(trip({ train: { enabled: true, from: SAINT_NAZAIRE, to: chantenay, marginMin: 5 } }));
  const fetchImpl = fakeFetch(encodeFeed([], { timestamp: ts(TUE_0700) }));
  const r = await getTrainReport({ ...env, fetchImpl, now: TUE_0700 });
  assert.equal(r.morning.errorCode, 'relation');
  const d = await getDayReport({ ...env, fetchImpl, now: TUE_0700 });
  assert.equal(d.status, 'ok', 'EXG-26 : le verdict n’est jamais bloqué par le train');
  // O-3 (08/12) : la section Train de Mon trajet est dans trip-train.js
  const tripScreen = read('app/js/ui/screens/trip.js') + read('app/js/ui/screens/trip-train.js');
  if (!/relations-sncf|relation/.test(tripScreen)) {
    note('ANO-V2-04', 'Mon trajet accepte en open data une gare non préparée (ex. Chantenay, proposée si elle est la plus proche de A) sans prévenir ; l’erreur n’apparaît qu’à l’accueil.');
  }
  assert.match(tripScreen, /relation-msg/, 'ANO-V2-04 corrigée : avertissement dans Mon trajet');
  const { hasRelation } = await import('../../app/js/core/opendata.js');
  assert.equal(hasRelation(TT, SAINT_NAZAIRE.uic, chantenay.uic), false);
  assert.equal(hasRelation(TT, SAINT_NAZAIRE.uic, NANTES.uic), true);
});

test('REC-V2-F07 RG-17 notification en open data : 1er train du matin avec son retard', async () => {
  const env = await setup();
  const feed = encodeFeed([{ tripId: tripIdOf('858056', TUE), startDate: '20261208', updates: [{ stopId: 'StopPoint:OCETrain TER-87481002', arrival: { delay: 720 } }] }], { timestamp: ts(TUE_0700) });
  const fetchImpl = fakeFetch(feed);
  const day = await getDayReport({ ...env, fetchImpl, now: TUE_0700 });
  const trains = await getTrainReport({ ...env, fetchImpl, now: TUE_0700 });
  const { body } = notificationText(day, trains);
  assert.match(body, /Train 08:10 → 08:48, retard de 12 min/);
  assert.equal(trains.morning.trains[0].state.compromised, true, '08:48 + 12 = 09:00 > limite 08:55');
});

test('REC-V2-F08 Open data : aucun message « API SNCF » en cas de panne réseau (ANO-V2-05)', () => {
  const home = read('app/js/ui/screens/home.js');
  assert.match(home, /API_ONLY\.has\(data\.errorCode\) && provider === 'open-data'/, 'ANO-V2-05 corrigée');
});

test('REC-V2-F09 I-16 / ANO-V2-06 : flux temps réel téléchargé seulement autour des trains affichés', async () => {
  const at = (h, m) => new Date(2026, 11, 8, h, m).getTime();
  const feed = encodeFeed([], { timestamp: ts(at(12, 0)) });
  const count = async (now, dayOffset = 0) => {
    const env = await setup();
    const calls = [];
    const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(encodeFeed([], { timestamp: ts(now) }), calls), now, dayOffset });
    return { rt: calls.filter((c) => c.url === GTFS_RT_URL).length, r };
  };
  // 07:00 : 1er train du matin 08:10 → dans la fenêtre de 3 h → flux lu
  assert.equal((await count(at(7, 0))).rt, 1);
  // 12:00 : matin fini depuis plus d'1 h (08:58 + 1 h), soir dans plus de 3 h → pas de flux, horaires théoriques sans erreur
  const noon = await count(at(12, 0));
  assert.equal(noon.rt, 0);
  assert.equal(noon.r.morning.trains[0].state.code, 'theoretical');
  assert.equal(noon.r.morning.rtWarning, null);
  assert.equal(noon.r.morning.error, null);
  // 12:00, onglet « Demain » : flux lu pour voir les suppressions annoncées (REC-V2-F02)
  assert.equal((await count(at(12, 0), 1)).rt, 1);
  assert.ok(feed.length > 0);
});

// ---------- Sécurité ----------
test('REC-V2-S01 Open data : la clé SNCF enregistrée n’est jamais envoyée, aucune donnée personnelle dans les requêtes trains', async () => {
  const env = await setup(trip(), { ...DEFAULT_SETTINGS, sncfKey: 'cle-secrete-recette-123' });
  const calls = [];
  await getTrainReport({ ...env, fetchImpl: fakeFetch(encodeFeed([], { timestamp: ts(TUE_0700) }), calls), now: TUE_0700 });
  assert.deepEqual(calls.map((c) => c.url), [TIMETABLE_URL, GTFS_RT_URL], '1 fichier + 1 flux pour les 2 sens, sans paramètre');
  for (const c of calls) {
    assert.ok(!JSON.stringify(c.init).includes('cle-secrete'), 'clé absente des options');
    assert.equal(c.init.headers, undefined, 'aucun en-tête (pas d’Authorization)');
    assert.equal(c.init.credentials, 'omit');
    assert.equal(c.init.referrerPolicy, 'no-referrer');
    assert.ok(!/47\.|-1\.5/.test(c.url), 'aucune coordonnée');
  }
  const logs = JSON.stringify(await env.logger.list());
  assert.ok(!logs.includes('cle-secrete'));
});

test('REC-V2-S02 CSP : connect-src limitée aux 7 domaines attendus, aucun joker (ENF-03)', () => {
  const html = read('app/index.html');
  const csp = html.match(/content="(default-src[^"]+)"/)[1];
  const connect = csp.split(';').map((s) => s.trim()).find((s) => s.startsWith('connect-src')).split(/\s+/).slice(1);
  assert.deepEqual(connect.sort(), [
    "'self'", 'https://api-adresse.data.gouv.fr', 'https://api.open-meteo.com', 'https://api.sncf.com',
    'https://data.geopf.fr', 'https://data.sncf.com', 'https://proxy.transport.data.gouv.fr',
  ].sort());
  assert.ok(!csp.includes('*'));
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /object-src 'none'/);
});

test('REC-V2-S03 Aucune insertion HTML dans l’interface (données SNCF affichées en texte)', () => {
  for (const f of ['ui/dom.js', 'ui/app.js', 'ui/notifications.js', 'ui/screens/home.js', 'ui/screens/trip.js', 'ui/screens/admin.js', 'ui/screens/prefs.js', 'ui/screens/auth.js']) {
    const src = read(`app/js/${f}`);
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src), f);
  }
});

test('REC-V2-S04 Horaires malveillants ou corrompus : affichés comme du texte, pas d’exception', async () => {
  const bad = structuredClone(TT);
  bad.relations[`${SAINT_NAZAIRE.uic}>${NANTES.uic}`]['2026-12-08'][5].number = '<img src=x onerror=alert(1)>';
  const env = await setup();
  const r = await getTrainReport({ ...env, fetchImpl: fakeFetch(encodeFeed([], { timestamp: ts(TUE_0700) }), [], { tt: bad }), now: TUE_0700 });
  assert.equal(r.morning.trains[0].train.number, '<img src=x onerror=alert(1)>', 'chaîne conservée, rendue par textContent (REC-V2-S03)');
});

// ---------- Technique / exploitation ----------
test('REC-V2-T01 Tâche de nuit : planifiée, reprise du fichier publié si le GTFS est injoignable (constat ANO-V2-02)', () => {
  const wf = read('.github/workflows/ci-pages.yml');
  assert.match(wf, /cron: '30 2 \* \* \*'/);
  assert.match(wf, /--fallback https:\/\/walle44\.github\.io\/Application_01\/data\/horaires-sncf\.json/);
  assert.match(wf, /if: github\.event_name != 'pull_request' && github\.ref == 'refs\/heads\/main'/);
  if (!/keepalive|alerte|issues: write/i.test(wf)) {
    note('ANO-V2-02', 'GitHub désactive les tâches planifiées d’un dépôt public après 60 jours sans activité : sans commit, les horaires ne sont plus préparés et, 8 jours plus tard, l’accueil affiche « fichier trop ancien ». Aucune alerte ni maintien prévu.');
  }
  assert.match(wf, /if: github\.event_name == 'schedule'[\s\S]*?gh api -X PUT "repos\/\$\{\{ github\.repository \}\}\/actions\/workflows\/ci-pages\.yml\/enable"/, 'ANO-V2-02 corrigée : keepalive');
  assert.match(wf, /actions: write/);
  assert.match(read('app/js/ui/screens/admin.js'), /timetable-info/, 'date des horaires dans Paramètres admin');
});

test('REC-V2-T02 Service worker : horaires en réseau d’abord (copie hors-ligne), nouveaux modules dans le cache', () => {
  const sw = read('app/sw.js');
  assert.match(sw, /url\.pathname\.includes\('\/data\/'\)/);
  for (const f of ['js/core/gtfsrt.js', 'js/core/opendata.js', 'js/core/stations.js', 'js/core/trains.js']) assert.ok(sw.includes(`'${f}'`), f);
  assert.match(sw, /const VERSION = 'v2\.1\.1';/);
  assert.equal(JSON.parse(read('package.json')).version, '2.1.1');
});

test('REC-V2-T03 Synthèse des constats v2', () => {
  for (const f of findings) console.log(`# ${f.id} : ${f.text}`);
  assert.ok(true);
});
