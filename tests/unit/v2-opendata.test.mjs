import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFeed, GTFS_RT_URL, GtfsRtError, STOP_SKIPPED, TRIP_CANCELED, TRIP_DELETED } from '../../app/js/core/gtfsrt.js';
import { realtimeNeeded, RT_LEAD_MS, RT_TAIL_MS, applyRealtime, dayKeyOf, fetchOpenDataTrains, fetchRealtime, fetchTimetable, hasRelation, relationKey, RT_MAX_AGE_MS, timetableTrains, TIMETABLE_URL } from '../../app/js/core/opendata.js';
import { selectEvening, selectMorning, trainState } from '../../app/js/core/trains.js';
import { encodeFeed, unix } from '../helpers/fake-gtfsrt.mjs';
import { timetableJson, tripIdOf } from '../helpers/fake-sncf.mjs';

const MON = new Date(2026, 11, 7);
const TUE = new Date(2026, 11, 8);
const t = (hhmm, d = MON) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
};
const TT = timetableJson([MON, TUE]);
const SN = '87481705';
const NA = '87481002';
const stop = (uic) => `StopPoint:OCETrain TER-${uic}`;

test('GTFS-realtime : décodage (heure, retard négatif, suppression, arrêt sauté, champs inconnus)', () => {
  const buf = encodeFeed([
    { tripId: 'A', startDate: '20261207', updates: [{ stopId: stop(SN), departure: { delay: 300, time: unix(2026, 12, 7, 7, 47) } }, { stopId: stop(NA), seq: 9, arrival: { delay: -60 } }] },
    { tripId: 'B', startDate: '20261207', relationship: TRIP_CANCELED },
    { tripId: 'C', updates: [{ stopId: stop(NA), relationship: STOP_SKIPPED }] },
    { tripId: 'A', startDate: '20261208', updates: [] },
  ]);
  const f = decodeFeed(buf);
  assert.equal(f.timestamp, 1796700000 * 1000);
  assert.equal(f.updates.size, 3);
  const a = f.updates.get('A');
  assert.equal(a.length, 2, 'même train, 2 jours');
  assert.deepEqual(a[0].updates[0].departure, { delay: 300, time: unix(2026, 12, 7, 7, 47) });
  assert.equal(a[0].updates[1].arrival.delay, -60);
  assert.equal(a[0].updates[1].stopSequence, 9);
  assert.equal(f.updates.get('B')[0].trip.scheduleRelationship, TRIP_CANCELED);
  assert.equal(f.updates.get('C')[0].updates[0].scheduleRelationship, STOP_SKIPPED);
  // filtre des trains utiles, ArrayBuffer accepté
  assert.deepEqual([...decodeFeed(buf.buffer, (id) => id === 'B').updates.keys()], ['B']);
  // entité sans trip_update, en-tête sans horodatage
  assert.equal(decodeFeed(new Uint8Array([0x0a, 0x00, 0x12, 0x02, 0x0a, 0x00])).updates.size, 0);
  assert.match(GTFS_RT_URL, /^https:\/\/proxy\.transport\.data\.gouv\.fr\//);
  assert.equal(TRIP_DELETED, 7);
});

test('GTFS-realtime : flux invalide ou tronqué refusé', () => {
  assert.throws(() => decodeFeed(new Uint8Array([0x0a, 0x05, 0x01])), GtfsRtError);
  assert.throws(() => decodeFeed(new Uint8Array([0x08])), /tronqué/);
  assert.throws(() => decodeFeed(new Uint8Array([0x0b])), /type 3/);
  assert.throws(() => decodeFeed(new Uint8Array([0x08, ...Array(10).fill(0xff), 0x01])), /trop long/);
  assert.throws(() => decodeFeed(new Uint8Array([0x09, 1, 2])), /tronqué/);
});

test('Horaires sans clé : trains directs théoriques d’une relation pour un jour', () => {
  assert.equal(relationKey(SN, NA), '87481705>87481002');
  assert.equal(dayKeyOf(MON), '2026-12-07');
  assert.equal(TIMETABLE_URL, 'data/horaires-sncf.json');
  const m = timetableTrains(TT, SN, NA, MON);
  assert.equal(m.length, 7);
  assert.deepEqual(m[3], { key: `858107|${t('07:42')}`, number: '858107', mode: 'TER', tripId: tripIdOf('858107', MON), date: '20261207', depBase: t('07:42'), arrBase: t('08:25'), dep: t('07:42'), arr: t('08:25'), fromUic: SN, toUic: NA, cancelled: false });
  // heure après minuit (GTFS > 24:00) et mode absent
  const late = { relations: { [relationKey(SN, NA)]: { '2026-12-07': [{ tripId: 'x', number: 1, dep: 1450, arr: 1500 }] } } };
  const [l] = timetableTrains(late, SN, NA, MON);
  assert.equal(l.depBase, new Date(2026, 11, 8, 0, 10).getTime());
  assert.equal(l.mode, 'Train');
  assert.throws(() => timetableTrains(null, SN, NA, MON), /invalide/);
  assert.throws(() => timetableTrains({}, SN, NA, MON), /invalide/);
  assert.throws(() => timetableTrains(TT, SN, '87000000', MON), (e) => e.code === 'relation');
  assert.throws(() => timetableTrains(TT, SN, NA, new Date(2026, 11, 20)), (e) => e.code === 'outdated');
});

test('Temps réel open data : retard, avance, suppression, arrêt sauté, absent du flux, autre jour', () => {
  const base = timetableTrains(TT, SN, NA, MON);
  const id = (n) => tripIdOf(n, MON);
  const feed = decodeFeed(
    encodeFeed([
      { tripId: id('858107'), startDate: '20261207', updates: [{ stopId: stop(SN), departure: { delay: 300, time: unix(2026, 12, 7, 7, 47) } }, { stopId: stop(NA), arrival: { delay: 720 } }] },
      { tripId: id('858105'), startDate: '20261207', relationship: TRIP_CANCELED },
      { tripId: id('858103'), startDate: '20261207', updates: [{ stopId: stop(NA), relationship: STOP_SKIPPED }] },
      { tripId: id('858109'), startDate: '20261206', updates: [{ stopId: stop(NA), arrival: { delay: 600 } }] },
      { tripId: id('858111'), startDate: '20261207', relationship: TRIP_DELETED },
      { tripId: id('858113'), updates: [{ stopId: stop(SN), departure: {} }] },
      { tripId: id('858101'), startDate: '20261207', updates: [{ seq: 1, arrival: { delay: 60 } }, { stopId: stop(NA), arrival: { delay: -60 } }] },
    ]),
  );
  const by = Object.fromEntries(applyRealtime(base, feed, { published: true }).map((x) => [x.number, x]));
  assert.equal(by['858107'].dep, t('07:47'));
  assert.equal(by['858107'].arr, t('08:37'));
  assert.equal(trainState(by['858107'], { kind: 'morning', rank: 0, limit: t('08:30') }).label, 'retard de 12 min');
  assert.equal(by['858105'].cancelled, true);
  assert.equal(by['858103'].cancelled, true, 'arrêt à Nantes supprimé');
  assert.equal(by['858111'].cancelled, true);
  assert.equal(by['858109'].arr, by['858109'].arrBase, 'mise à jour d’un autre jour ignorée');
  assert.equal(by['858109'].realtime, true, 'absent du flux du jour : à l’heure');
  assert.equal(by['858113'].dep, by['858113'].depBase, 'sans heure : théorique');
  assert.equal(trainState(by['858101'], { kind: 'morning', rank: 0, limit: t('08:30') }).label, 'à l’heure');
  // Demain : absent du flux → horaire théorique
  const tue = applyRealtime(timetableTrains(TT, SN, NA, TUE), feed, { published: false });
  assert.ok(tue.every((x) => x.realtime === false));
  assert.equal(trainState(tue[0], { kind: 'morning', rank: 0, limit: 0 }).label, 'horaire théorique');
  // Sans flux
  assert.ok(applyRealtime(base, null, { published: false }).every((x) => !x.realtime));
  // RG-12 sur les trains open data
  assert.equal(selectMorning(applyRealtime(base, feed, { published: true }), t('08:55')).first.number, '858107');
  assert.equal(selectEvening(applyRealtime(timetableTrains(TT, NA, SN, MON), feed, { published: true }), t('18:30')).first.number, '858158');
});

const res = (body, { ok = true, status = 200, bad = false } = {}) => ({
  ok,
  status,
  json: async () => {
    if (bad) throw new SyntaxError('x');
    return body;
  },
  arrayBuffer: async () => {
    if (bad) throw new Error('x');
    return body.buffer;
  },
});

const AT_7 = new Date(2026, 11, 7, 7, 0).getTime();

test('P-V2-1 / I-16 : flux temps réel seulement aujourd’hui, de 3 h avant le départ à 1 h après l’arrivée d’un train affiché', async () => {
  const t = { depBase: AT_7 + 3600e3, arrBase: AT_7 + 2 * 3600e3 };
  assert.equal(realtimeNeeded([t], t.depBase - RT_LEAD_MS), true);
  assert.equal(realtimeNeeded([t], t.depBase - RT_LEAD_MS - 1), false);
  assert.equal(realtimeNeeded([t], t.arrBase + RT_TAIL_MS), true);
  assert.equal(realtimeNeeded([t], t.arrBase + RT_TAIL_MS + 1), false);
  assert.equal(realtimeNeeded([], AT_7), false);
  const feedBuf = encodeFeed([{ tripId: tripIdOf('858107', MON), startDate: '20261207', updates: [{ stopId: stop(NA), arrival: { delay: 120 } }] }]);
  let rt = 0;
  const fetchImpl = async (url) => (url === TIMETABLE_URL ? res(TT) : (rt++, res(feedBuf)));
  const first = (list) => list.filter((x) => x.number === '858107'); // train affiché : 07:42 → 08:25
  const dirs = { morning: { fromUic: SN, toUic: NA, pick: first } };
  // 04:00 : 3 h 42 avant le départ → pas de téléchargement, horaire théorique sans avertissement
  const early = await fetchOpenDataTrains({ dirs, day: MON, isToday: true, fetchImpl, now: new Date(2026, 11, 7, 4, 0).getTime() });
  assert.equal(rt, 0);
  assert.equal(early.rtError, null);
  assert.ok(early.morning.every((x) => x.realtime === false));
  // 05:00 : dans la fenêtre → flux lu
  const inWin = await fetchOpenDataTrains({ dirs, day: MON, isToday: true, fetchImpl, now: new Date(2026, 11, 7, 5, 0).getTime() });
  assert.equal(rt, 1);
  assert.equal(inWin.morning.find((x) => x.number === '858107').arr, new Date(2026, 11, 7, 8, 27).getTime());
  // Demain (onglet ouvert) : flux lu pour les suppressions annoncées, absent = horaire théorique
  const tomorrow = await fetchOpenDataTrains({ dirs, day: MON, isToday: false, fetchImpl, now: new Date(2026, 11, 6, 20, 0).getTime() });
  assert.equal(rt, 2);
  assert.ok(tomorrow.morning.filter((x) => x.number !== '858107').every((x) => x.realtime === false));
});

test('Téléchargements open data : horaires et flux, erreurs claires', async () => {
  const calls = [];
  const feedBuf = encodeFeed([{ tripId: tripIdOf('858107', MON), startDate: '20261207', updates: [{ stopId: stop(NA), arrival: { delay: 120 } }] }]);
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return url === TIMETABLE_URL ? res(TT) : res(feedBuf);
  };
  assert.deepEqual(await fetchTimetable({ fetchImpl }), TT);
  assert.equal(calls[0].init.cache, 'no-cache');
  const f = await fetchRealtime([tripIdOf('858107', MON)], { fetchImpl });
  assert.equal(f.updates.size, 1);
  assert.equal(calls[1].url, GTFS_RT_URL, 'aucun paramètre envoyé (ENF-09)');
  const both = await fetchOpenDataTrains({ dirs: { morning: { fromUic: SN, toUic: NA }, evening: { fromUic: NA, toUic: SN } }, day: MON, isToday: true, fetchImpl, now: AT_7 });
  assert.equal(both.rtError, null);
  assert.equal(both.morning.find((x) => x.number === '858107').arr, t('08:27'));
  assert.equal(both.evening.length, 6);
  // Flux temps réel en panne : horaires théoriques gardés
  const rtDown = async (url) => (url === TIMETABLE_URL ? res(TT) : res(null, { ok: false, status: 503 }));
  const d = await fetchOpenDataTrains({ dirs: { morning: { fromUic: SN, toUic: NA } }, day: MON, isToday: true, fetchImpl: rtDown, now: AT_7 });
  assert.equal(d.rtError.code, 'http');
  assert.ok(d.morning.every((x) => x.realtime === false));
  // Relation vide : pas d'appel au flux
  const empty = { relations: { [relationKey(SN, NA)]: { '2026-12-07': [] } } };
  let rtCalls = 0;
  const e = await fetchOpenDataTrains({ dirs: { morning: { fromUic: SN, toUic: NA } }, day: MON, isToday: true, now: AT_7, fetchImpl: async (u) => (u === TIMETABLE_URL ? res(empty) : (rtCalls++, res(feedBuf))) });
  assert.deepEqual(e.morning, []);
  assert.equal(rtCalls, 0);
  // Erreurs
  const code = (p) => p.then(() => 'ok', (x) => x.code);
  assert.equal(await code(fetchTimetable({ fetchImpl: async () => res(null, { ok: false, status: 404 }) })), 'http');
  assert.equal(await code(fetchTimetable({ fetchImpl: async () => { throw new TypeError('x'); } })), 'network');
  assert.equal(await code(fetchTimetable({ fetchImpl: async () => res(null, { bad: true }) })), 'invalid');
  assert.equal(await code(fetchRealtime([], { fetchImpl: async () => res(new Uint8Array([0x08])) })), 'invalid');
  assert.equal(await code(fetchRealtime([], { fetchImpl: async () => res(null, { bad: true }) })), 'invalid');
  // ANO-V2-01 : flux émis il y a plus de 15 min = traité comme en panne (horaires théoriques + avertissement)
  const feedTs = 1796700000 * 1000;
  const fresh = await fetchOpenDataTrains({ dirs: { morning: { fromUic: SN, toUic: NA } }, day: TUE, isToday: true, fetchImpl, now: feedTs + RT_MAX_AGE_MS });
  assert.equal(fresh.rtError, null, '15 min tout juste : accepté');
  const old = await fetchOpenDataTrains({ dirs: { morning: { fromUic: SN, toUic: NA } }, day: TUE, isToday: true, fetchImpl, now: feedTs + 3 * 3600e3 });
  assert.equal(old.rtError.code, 'stale');
  const hh = new Date(feedTs);
  assert.equal(old.rtError.message, `flux du ${String(hh.getHours()).padStart(2, '0')}:${String(hh.getMinutes()).padStart(2, '0')}, trop ancien`);
  assert.ok(old.morning.every((x) => x.realtime === false), 'absent du flux : horaire théorique, pas « à l’heure »');
  // ANO-V2-04 : relation préparée dans les 2 sens
  assert.equal(hasRelation(TT, SN, NA), true);
  assert.equal(hasRelation(TT, SN, '87481614'), false);
  assert.equal(hasRelation({ relations: { [relationKey(SN, NA)]: {} } }, SN, NA), false, 'un seul sens');
  assert.equal(hasRelation(null, SN, NA), false);
  const slow = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('abort'))));
  assert.equal(await code(fetchTimetable({ fetchImpl: slow, timeoutMs: 5 })), 'network');
});
