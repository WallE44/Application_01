import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeDay, MAX_WAYPOINTS, pointNames, tripMetrics, tripPoints, waypointsOf } from '../../app/js/core/forecast.js';
import { cumulativeKm, haversineKm } from '../../app/js/core/geo.js';
import { addDays, homeViews, isStation, validateTrip } from '../../app/js/core/rules.js';
import { DEFAULT_SETTINGS as S, validateSettings, withDefaults } from '../../app/js/core/settings.js';
import { getDayReport, getTrainReport, notificationText, tripSignature } from '../../app/js/core/service.js';
import { maybeNotify } from '../../app/js/core/notifier.js';
import { memoryStore, KEYS } from '../../app/js/core/store.js';
import { createLogger } from '../../app/js/core/logs.js';
import { openMeteoJson, flat } from '../helpers/fake-weather.mjs';
import { parseForecast } from '../../app/js/core/weather.js';
import { fakeSncfFetch, NANTES, SAINT_NAZAIRE } from '../helpers/fake-sncf.mjs';

const A = { lat: 47.2153, lon: -1.5585 };
const B = { lat: 47.2557, lon: -1.5276 };
const P1 = { label: 'P1', lat: 47.23, lon: -1.55 };
const P2 = { label: 'P2', lat: 47.245, lon: -1.535 };
const KEY = 'cle-test-0123456789';
const base = (over = {}) => ({ a: A, b: B, morning: '09:00', evening: '18:00', workdays: [1, 2, 3, 4, 5], mode: 'bike', manualSpeed: null, ...over });
const withTrain = (over = {}) => base({ train: { enabled: true, from: SAINT_NAZAIRE, to: NANTES, marginMin: 5 }, ...over });
const MON_0700 = new Date(2026, 11, 7, 7, 0).getTime();
const at = (d, h, m) => new Date(2026, 11, d, h, m).getTime();

test('RG-01 / RG-02 v2 : trajet par les points de passage', () => {
  assert.equal(MAX_WAYPOINTS, 5);
  assert.deepEqual(waypointsOf({}), []);
  assert.deepEqual(pointNames(base()), ['A', 'Mi-parcours', 'B']);
  assert.deepEqual(pointNames(base({ waypoints: [P1, P2] })), ['A', 'P1', 'P2', 'B']);
  assert.equal(tripPoints(base({ waypoints: [P1, P2] })).length, 4);
  assert.deepEqual(tripPoints(base({ waypoints: [P1] }))[1], { lat: P1.lat, lon: P1.lon });
  // Sans point : identique à la v1 (A→B × coef)
  const m0 = tripMetrics(base(), S);
  assert.ok(Math.abs(m0.distanceKm - haversineKm(A, B) * 1.3) < 1e-9);
  assert.deepEqual(m0.fractions, [0, 0.5, 1]);
  // Avec points : somme des tronçons × coef
  const m2 = tripMetrics(base({ waypoints: [P1, P2] }), S);
  const sum = haversineKm(A, P1) + haversineKm(P1, P2) + haversineKm(P2, B);
  assert.ok(Math.abs(m2.distanceKm - sum * 1.3) < 1e-9);
  assert.ok(Math.abs(m2.durationMin - (sum * 1.3 / 18) * 60) < 1e-9);
  assert.equal(m2.fractions[0], 0);
  assert.equal(m2.fractions[3], 1);
  assert.deepEqual(cumulativeKm([A, A]), [0, 0]);
  assert.deepEqual(tripMetrics(base({ waypoints: [{ label: 'x', ...A }], b: A }), S).fractions, [0, 0, 0]);
  assert.throws(() => cumulativeKm([A]), /2 points/);
  assert.throws(() => tripMetrics(base(), { ...S, detourCoef: 0 }), /détour/);
  assert.throws(() => tripMetrics(base({ manualSpeed: 0 }), S), /Vitesse/);
});

test('EXG-08 v2 : météo à chaque point, aller puis retour en ordre inverse (de 6 à 14 points)', () => {
  const trip = base({ waypoints: [P1, P2] });
  const weather = parseForecast(openMeteoJson(new Date(2026, 11, 7), (i) => ({ prob: [10, 20, 60, 30][i], mm: 0, temp: [12, 11, 8, 12][i] }), 4), 4);
  const r = computeDay({ trip, settings: S, weather, day: new Date(2026, 11, 7) });
  assert.deepEqual(r.legs[0].points.map((p) => p.name), ['A (départ)', 'P1', 'P2', 'B (arrivée)']);
  assert.deepEqual(r.legs[1].points.map((p) => p.name), ['B (départ)', 'P2', 'P1', 'A (arrivée)']);
  assert.equal(r.legs[0].points[1].label, 'P1');
  const noLabel = computeDay({ trip: base({ waypoints: [{ lat: P1.lat, lon: P1.lon }, P2] }), settings: S, weather, day: new Date(2026, 11, 7) });
  assert.equal(noLabel.legs[0].points[1].label, '');
  assert.equal(r.legs[0].points[0].passage, at(7, 9, 0));
  assert.equal(r.legs[1].points[0].passage, at(7, 18, 0));
  assert.ok(Math.abs(r.legs[0].points[3].passage - (at(7, 9, 0) + r.durationMin * 60000)) < 1);
  // retour : P2 est atteint après B → P2, soit (1 − fraction de P2) du trajet
  const m = tripMetrics(trip, S);
  assert.ok(Math.abs(r.legs[1].points[1].passage - (at(7, 18, 0) + (1 - m.fractions[2]) * m.durationMin * 60000)) < 1);
  assert.equal(r.verdict.level, 2);
  assert.equal(r.verdict.maxProb, 60);
  assert.equal(r.gloves.code, 'winter');
  assert.equal(r.legs[0].points.length + r.legs[1].points.length, 8);
  const five = base({ waypoints: [P1, P2, P1, P2, P1] });
  const w7 = parseForecast(openMeteoJson(new Date(2026, 11, 7), flat(5), 7), 7);
  const r5 = computeDay({ trip: five, settings: S, weather: w7, day: new Date(2026, 11, 7) });
  assert.equal(r5.legs[0].points.length + r5.legs[1].points.length, 14);
  // La signature du cache météo change avec les points
  assert.notEqual(tripSignature(base()), tripSignature(trip));
});

test('EXG-24 / EXG-17 à EXG-19 validation du trajet v2', () => {
  assert.equal(validateTrip(base({ waypoints: [] })).ok, true);
  assert.equal(validateTrip(base({ waypoints: [P1, P2, P1, P2, P1] })).ok, true);
  assert.deepEqual(validateTrip(base({ waypoints: [P1, P2, P1, P2, P1, P2] })).errors, ['5 points de passage au maximum']);
  assert.deepEqual(validateTrip(base({ waypoints: [{ lat: 99, lon: 0 }] })).errors, ['Points de passage invalides']);
  assert.deepEqual(validateTrip(base({ waypoints: 'x' })).errors, ['Points de passage invalides']);
  assert.equal(validateTrip(withTrain()).ok, true);
  assert.equal(validateTrip(base({ train: { enabled: false } })).ok, true, 'train désactivé : gares non exigées');
  const bad = validateTrip(base({ train: { enabled: true, from: null, to: { name: 'X', uic: '123' }, marginMin: 61 } }));
  assert.deepEqual(bad.errors, ['Train : choisissez la gare de départ', 'Train : choisissez la gare d’arrivée', 'Marge de correspondance : nombre entier de minutes entre 0 et 60']);
  assert.deepEqual(validateTrip(withTrain({ train: { enabled: true, from: NANTES, to: NANTES, marginMin: 0 } })).errors, ['Train : la gare d’arrivée doit être différente de la gare de départ']);
  for (const marginMin of [-1, 2.5, NaN, undefined]) assert.equal(validateTrip(withTrain({ train: { enabled: true, from: SAINT_NAZAIRE, to: NANTES, marginMin } })).ok, false, String(marginMin));
  assert.equal(validateTrip(withTrain({ train: { enabled: true, from: SAINT_NAZAIRE, to: NANTES, marginMin: 60 } })).ok, true);
  assert.equal(isStation(null), false);
  assert.equal(isStation({ name: '', uic: '87481002' }), false);
  assert.equal(isStation({ name: 'Nantes' }), false);
});

test('RG-15 vue « Demain » seulement si le lendemain est travaillé', () => {
  const thu = new Date(2026, 11, 10, 7, 0);
  assert.deepEqual(homeViews(thu, [4, 5]).map((v) => v.id), ['today', 'tomorrow']);
  const fri = new Date(2026, 11, 11, 7, 0);
  assert.deepEqual(homeViews(fri, [1, 2, 3, 4, 5]).map((v) => v.id), ['today']);
  const sun = new Date(2026, 11, 6, 20, 0);
  assert.deepEqual(homeViews(sun, [1, 2, 3, 4, 5]).map((v) => v.id), ['today', 'tomorrow']);
  assert.equal(addDays(new Date(2026, 11, 31, 8, 30), 1).getTime(), new Date(2027, 0, 1, 8, 30).getTime());
  // passage à l'heure d'hiver : même heure locale
  assert.equal(addDays(new Date(2026, 9, 24, 8, 0), 1).getHours(), 8);
});

test('RG-09 v2 paramètres : clé SNCF facultative, fournisseur en liste fermée, données v1 conservées', () => {
  assert.equal(validateSettings({ ...S, sncfKey: '' }).ok, true);
  assert.equal(validateSettings({ ...S, sncfKey: `  ${KEY}  ` }).value.sncfKey, KEY);
  assert.equal(validateSettings({ ...S, sncfKey: 'avec espace' }).ok, false);
  assert.equal(validateSettings({ ...S, sncfKey: 'x'.repeat(201) }).ok, false);
  assert.equal(validateSettings({ ...S, trainProvider: 'navitia-io' }).ok, false);
  // Paramètres enregistrés par la v1 (sans les champs v2) : complétés, réglages conservés (ENF-11)
  const v1 = { ...S, speedBike: 20 };
  delete v1.trainProvider;
  delete v1.sncfKey;
  assert.deepEqual(withDefaults(v1), { ...S, speedBike: 20 });
  const { trainProvider, sncfKey, ...noTrain } = S;
  assert.equal(validateSettings(noTrain).value.trainProvider, 'open-data');
  assert.equal(validateSettings({ ...S, trainProvider: 'api-sncf' }).ok, true);
});

const API = { ...S, trainProvider: 'api-sncf' };
async function setup(trip = withTrain(), settings = { ...API, sncfKey: KEY }) {
  const store = memoryStore();
  await store.set(KEYS.trip('u1'), trip);
  await store.set(KEYS.settings, settings);
  return { store, logger: createLogger(store), userId: 'u1' };
}

test('EXG-20 / EXG-21 trains du matin et du soir (RG-11 à RG-13)', async () => {
  const env = await setup();
  const calls = [];
  const r = await getTrainReport({ ...env, fetchImpl: fakeSncfFetch({}, calls), now: MON_0700 });
  assert.equal(r.status, 'ok');
  assert.equal(r.morning.from.name, 'Saint-Nazaire');
  assert.equal(r.evening.from.name, 'Nantes');
  assert.equal(r.morning.limit, at(7, 8, 55));
  assert.deepEqual(r.morning.trains.map((x) => [x.rank, x.train.number, x.state.code]), [[0, '858107', 'on-time'], [1, '858109', 'on-time']]);
  // Soir : départ de B 18:00 + trajet A↔B (≈ 20 min) + 5 min
  const { durationMin } = tripMetrics(withTrain(), S);
  assert.equal(r.evening.limit, Math.ceil((at(7, 18, 0) + (durationMin + 5) * 60000) / 60000) * 60000);
  assert.deepEqual(r.evening.trains.map((x) => x.train.number), ['858158', '858160']);
  assert.equal(r.morning.fetchedAt, MON_0700);
  assert.equal(r.morning.stale, false);
  assert.equal(calls.length, 4, '2 appels par sens (théorique + temps réel)');
  // ENF-09 : ni coordonnées ni clé dans les URL
  assert.ok(calls.every((c) => !/lat|lon/.test(c.url) && !c.url.includes(KEY)));
  const logs = await env.logger.list();
  assert.ok(logs.some((e) => e.type === 'train' && /Saint-Nazaire → Nantes \(matin du 07\/12\)/.test(e.message)));
  assert.ok(logs.every((e) => !e.message.includes(KEY)), 'ENF-10 : jamais la clé dans les journaux');
});

test('RG-16 cache 2 min par sens, périmé après 30 min, hors-ligne = derniers trains', async () => {
  const env = await setup();
  const calls = [];
  const f = fakeSncfFetch({}, calls);
  await getTrainReport({ ...env, fetchImpl: f, now: MON_0700 });
  await getTrainReport({ ...env, fetchImpl: f, now: MON_0700 + 119e3 });
  assert.equal(calls.length, 4, 'pas de nouvel appel avant 2 min');
  await getTrainReport({ ...env, fetchImpl: f, now: MON_0700 + 120e3 });
  assert.equal(calls.length, 8);
  const off = await getTrainReport({ ...env, fetchImpl: fakeSncfFetch({ down: true }), now: MON_0700 + 31 * 60e3 + 120e3 });
  assert.equal(off.morning.trains.length, 2, 'derniers trains connus');
  assert.equal(off.morning.errorCode, 'network');
  assert.equal(off.morning.stale, true);
  // lecture seule (affichage immédiat) : aucun appel
  const c2 = [];
  const ro = await getTrainReport({ ...env, refresh: false, fetchImpl: fakeSncfFetch({}, c2), now: MON_0700 + 60e3 });
  assert.equal(c2.length, 0);
  assert.equal(ro.morning.trains.length, 2);
  // Changement de marge : nouvelle limite, le cache n'est plus utilisé
  await env.store.set(KEYS.trip('u1'), withTrain({ train: { enabled: true, from: SAINT_NAZAIRE, to: NANTES, marginMin: 40 } }));
  const ro2 = await getTrainReport({ ...env, refresh: false, now: MON_0700 + 60e3 });
  assert.equal(ro2.morning.trains.length, 0);
  assert.equal(ro2.morning.fetchedAt, null);
  // Les jours passés sont purgés du cache
  await getTrainReport({ ...env, fetchImpl: f, now: at(8, 7, 0) });
  assert.ok(Object.keys(await env.store.get(KEYS.trains('u1'))).every((k) => k.startsWith('2026-12-08')));
});

test('EXG-22 retard et suppression en temps réel', async () => {
  const env = await setup();
  const scenario = { overrides: { morning: { 858107: { delay: 35 } }, evening: { 858158: { cancelled: true } } } };
  const r = await getTrainReport({ ...env, fetchImpl: fakeSncfFetch(scenario), now: MON_0700 });
  const [first, second] = r.morning.trains;
  assert.equal(first.state.label, 'retard de 35 min');
  assert.equal(first.state.compromised, true);
  assert.equal(second.state.compromised, false);
  assert.equal(r.evening.trains[0].state.code, 'cancelled');
});

test('EXG-28 / EXG-29 / RG-20 trains choisis (sans clé) : reconnus par l’heure, secours, sinon automatique + message ; API gelée (O-5)', async () => {
  const { encodeFeed } = await import('../helpers/fake-gtfsrt.mjs');
  const { timetableJson } = await import('../helpers/fake-sncf.mjs');
  const MON = new Date(2026, 11, 7);
  const tt = timetableJson([MON]);
  const feed = encodeFeed([], { timestamp: Math.floor(MON_0700 / 1000) });
  const od = async (url) => (url === 'data/horaires-sncf.json' ? { ok: true, status: 200, json: async () => tt } : { ok: true, status: 200, arrayBuffer: async () => feed.buffer });
  const picks = (morningPick, eveningPick) => withTrain({ train: { enabled: true, from: SAINT_NAZAIRE, to: NANTES, marginMin: 5, morningPick, eveningPick } });
  // Matin : choix 07:40 → 07:42 (858107) ; soir : choix 17:00 → 17:05 (858152), qui part avant la limite (≈ 18:25)
  const env = await setup(picks('07:40', '17:00'), S);
  const r = await getTrainReport({ ...env, fetchImpl: od, now: MON_0700 });
  assert.equal(r.morning.picked, true);
  assert.equal(r.morning.pick, '07:40');
  assert.deepEqual(r.morning.trains.map((x) => x.train.number), ['858107', '858109']);
  assert.deepEqual(r.evening.trains.map((x) => x.train.number), ['858152', '858154']);
  assert.equal(r.evening.trains[0].state.compromised, true, 'RG-20 : train choisi du soir avant la limite');
  // Aucun train à 15 min près : automatique + message
  const env2 = await setup(picks('11:30', null), S);
  const r2 = await getTrainReport({ ...env2, fetchImpl: od, now: MON_0700 });
  assert.equal(r2.morning.picked, false);
  assert.equal(r2.morning.pickMissing, true);
  assert.deepEqual(r2.morning.trains.map((x) => x.train.number), ['858107', '858109'], 'RG-12');
  assert.equal(r2.evening.pickMissing, false);
  // O-5 : fournisseur API SNCF gelé, le choix est ignoré
  const env3 = await setup(picks('07:10', null));
  const r3 = await getTrainReport({ ...env3, fetchImpl: fakeSncfFetch({}), now: MON_0700 });
  assert.equal(r3.morning.picked, false);
  assert.equal(r3.morning.pickMissing, false);
  assert.deepEqual(r3.morning.trains.map((x) => x.train.number), ['858107', '858109']);
  // Validation du trajet
  assert.ok(validateTrip(picks('7h40', null)).errors.includes('Train du matin choisi : heure invalide (HH:MM)'));
});

test('EXG-23 / RG-15 trains de demain', async () => {
  const env = await setup();
  const calls = [];
  const r = await getTrainReport({ ...env, fetchImpl: fakeSncfFetch({}, calls), now: at(6, 20, 0), dayOffset: 1 });
  assert.equal(r.day, '2026-12-07');
  assert.equal(r.morning.trains[0].train.number, '858107');
  assert.match(calls[0].url, /datetime=20261207T055500/);
  assert.equal((await getTrainReport({ ...env, now: at(11, 20, 0), dayOffset: 1 })).status, 'day-off');
});

test('EXG-26 sans clé, sans train, clé refusée : pas de plantage', async () => {
  assert.equal((await getTrainReport({ ...(await setup()), now: MON_0700, refresh: false })).status, 'ok');
  assert.deepEqual(await getTrainReport({ ...(await setup(withTrain(), API)), now: MON_0700 }), { status: 'no-key' });
  assert.deepEqual(await getTrainReport({ ...(await setup(base())), now: MON_0700 }), { status: 'off' });
  const empty = memoryStore();
  assert.deepEqual(await getTrainReport({ store: empty, userId: 'u1', now: MON_0700 }), { status: 'no-trip' });
  const refused = await getTrainReport({ ...(await setup(withTrain(), { ...API, sncfKey: 'mauvaise' })), fetchImpl: fakeSncfFetch(), now: MON_0700 });
  assert.equal(refused.morning.errorCode, 'refused');
  assert.deepEqual(refused.morning.trains, []);
  const none = await getTrainReport({ ...(await setup()), fetchImpl: fakeSncfFetch({ noTrains: true }), now: MON_0700 });
  assert.deepEqual(none.morning.trains, []);
  assert.equal(none.morning.error, null);
  // Aucun train arrivant avant la limite : secours seul
  const early = await getTrainReport({ ...(await setup(withTrain({ morning: '06:30' }))), fetchImpl: fakeSncfFetch(), now: MON_0700 });
  assert.equal(early.morning.firstMissing, true);
  assert.deepEqual(early.morning.trains.map((x) => [x.rank, x.train.number]), [[1, '858101']]);
  // erreur sans code (exception inattendue)
  const weird = await getTrainReport({ ...(await setup()), fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ journeys: [{ sections: [{ type: 'public_transport', departure_date_time: '20261207T060000', arrival_date_time: '20261207T064000', display_informations: { get links() { throw new Error('boum'); } } }] }] }) }), now: MON_0700 });
  assert.equal(weird.morning.errorCode, 'error');
});

test('Vue « Demain » météo : même prévision, jour suivant', async () => {
  const env = await setup();
  const w = openMeteoJson(new Date(2026, 11, 6), (i, k) => ({ prob: k.startsWith('2026-12-07') ? 70 : 10, mm: 0, temp: 12 }));
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => w });
  const today = await getDayReport({ ...env, fetchImpl, now: at(6, 20, 0) });
  assert.equal(today.status, 'day-off');
  const tomorrow = await getDayReport({ ...env, fetchImpl, now: at(6, 20, 0), dayOffset: 1 });
  assert.equal(tomorrow.result.day, '2026-12-07');
  assert.equal(tomorrow.result.verdict.level, 2);
});

test('RG-17 notification : verdict + 1er train du matin, ligne omise sans données train', async () => {
  const env = await setup();
  await env.store.set(KEYS.notify, { enabled: true, userId: 'u1' });
  const weather = openMeteoJson(new Date(2026, 11, 7), flat(80, 1, 6));
  const sncf = fakeSncfFetch({ overrides: { morning: { 858107: { delay: 6 } } } });
  const fetchImpl = async (url, init) => (url.startsWith('https://api.open-meteo.com') ? { ok: true, status: 200, json: async () => weather } : sncf(url, init));
  const sent = [];
  const show = async (title, o) => sent.push({ title, ...o });
  assert.equal(await maybeNotify({ ...env, show, now: at(7, 7, 30), fetchImpl }), 'sent');
  assert.equal(sent[0].body, 'Prenez vos vêtements de pluie. Gants hiver.\nTrain 07:42 → 08:25, retard de 6 min');
  // Sans clé : pas de ligne train
  const env2 = await setup(withTrain(), API);
  await env2.store.set(KEYS.notify, { enabled: true, userId: 'u1' });
  const sent2 = [];
  await maybeNotify({ ...env2, show: async (t, o) => sent2.push(o), now: at(7, 7, 30), fetchImpl });
  assert.equal(sent2[0].body, 'Prenez vos vêtements de pluie. Gants hiver.');
  // Erreur inattendue côté trains : notification météo envoyée quand même
  const env3 = await setup();
  await env3.store.set(KEYS.notify, { enabled: true, userId: 'u1' });
  await env3.store.set(KEYS.trains('u1'), 'corrompu');
  const sent3 = [];
  assert.equal(await maybeNotify({ ...env3, show: async (t, o) => sent3.push(o), now: at(7, 7, 30), fetchImpl }), 'sent');
  assert.ok((await env3.logger.list()).some((e) => /Trains/.test(e.message)));
  // notificationText sans trains ou sans 1er train
  const rep = { result: { verdict: { level: 0, levelInfo: { label: 'Pas nécessaire' }, maxProb: 5 }, gloves: { label: 'Gants été' } } };
  assert.equal(notificationText(rep).body, 'Pas besoin de vêtements de pluie aujourd’hui. Gants été.');
  assert.equal(notificationText(rep, { status: 'ok', morning: { trains: [] } }).body, 'Pas besoin de vêtements de pluie aujourd’hui. Gants été.');
  assert.equal(notificationText(rep, { status: 'ok' }).body, 'Pas besoin de vêtements de pluie aujourd’hui. Gants été.');
});

test('Open data (sans clé, fournisseur par défaut) : un seul téléchargement pour les 2 sens', async () => {
  const { encodeFeed } = await import('../helpers/fake-gtfsrt.mjs');
  const { timetableJson, tripIdOf } = await import('../helpers/fake-sncf.mjs');
  const MON = new Date(2026, 11, 7);
  const TUE = new Date(2026, 11, 8);
  const tt = timetableJson([MON, TUE]);
  const feed = encodeFeed([
    { tripId: tripIdOf('858107', MON), startDate: '20261207', updates: [{ stopId: 'StopPoint:OCETrain TER-87481002', arrival: { delay: 2400 } }] },
    { tripId: tripIdOf('858158', MON), startDate: '20261207', relationship: 3 },
  ]);
  const calls = [];
  const mk = (rtOk = true) => async (url) => {
    calls.push(url);
    if (url === 'data/horaires-sncf.json') return { ok: true, status: 200, json: async () => tt };
    if (!rtOk) return { ok: false, status: 502 };
    return { ok: true, status: 200, arrayBuffer: async () => feed.buffer };
  };
  const env = await setup(withTrain(), S); // paramètres par défaut : open data, sans clé
  const r = await getTrainReport({ ...env, fetchImpl: mk(), now: MON_0700 });
  assert.equal(r.provider, 'open-data');
  assert.equal(calls.length, 2, 'horaires + flux, une fois pour les 2 sens');
  assert.equal(r.morning.trains[0].train.number, '858107');
  assert.equal(r.morning.trains[0].state.label, 'retard de 40 min');
  assert.equal(r.morning.trains[0].state.compromised, true);
  assert.equal(r.morning.trains[1].state.label, 'à l’heure');
  assert.equal(r.evening.trains[0].state.code, 'cancelled');
  const logs = await env.logger.list();
  assert.ok(logs.some((e) => /Open data SNCF : 7 train\(s\) Saint-Nazaire → Nantes/.test(e.message)));
  // Demain : horaires théoriques
  const tue = await getTrainReport({ ...env, fetchImpl: mk(), now: MON_0700, dayOffset: 1 });
  assert.equal(tue.morning.trains[0].state.label, 'horaire théorique');
  // Flux temps réel en panne : trains théoriques + avertissement
  const env2 = await setup(withTrain(), S);
  const w = await getTrainReport({ ...env2, fetchImpl: mk(false), now: MON_0700 });
  assert.match(w.morning.rtWarning, /HTTP 502/);
  assert.equal(w.morning.trains[0].state.label, 'horaire théorique');
  assert.ok((await env2.logger.list()).some((e) => /sans temps réel/.test(e.message)));
  // Gares non préparées dans le fichier
  const env3 = await setup(withTrain({ train: { enabled: true, from: SAINT_NAZAIRE, to: { name: 'Savenay', uic: '87481838' }, marginMin: 5 } }), S);
  const rel = await getTrainReport({ ...env3, fetchImpl: mk(), now: MON_0700 });
  assert.equal(rel.morning.errorCode, 'relation');
});
