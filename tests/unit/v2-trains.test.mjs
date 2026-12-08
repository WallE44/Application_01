import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJourneysUrl,
  eveningLimit,
  fetchTrains,
  mergeRealtime,
  morningLimit,
  navitiaDateTime,
  parseJourneys,
  parseNavitiaDateTime,
  selectEvening,
  selectMorning,
  selectPicked,
  PICK_TOLERANCE_MIN,
  pickConflict,
  SNCF_API,
  stopAreaId,
  testKey,
  TrainError,
  trainNotificationLine,
  trainState,
} from '../../app/js/core/trains.js';
import { dayTrains, fakeSncfFetch, journeysJson, train } from '../helpers/fake-sncf.mjs';

const MON = new Date(2026, 11, 7); // lundi 07/12/2026
const t = (hhmm, d = MON) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
};
const KEY = 'cle-test-0123456789';
const trip = (over = {}) => ({ morning: '09:00', evening: '18:00', train: { enabled: true, marginMin: 5 }, ...over });
const merged = (dir, overrides = {}, day = MON) => mergeRealtime(parseJourneys(journeysJson(dayTrains(day, dir, overrides))), parseJourneys(journeysJson(dayTrains(day, dir, overrides), { freshness: 'realtime' })));

test('Format des dates Navitia (heure locale)', () => {
  assert.equal(navitiaDateTime(new Date(2026, 11, 7, 8, 5, 9)), '20261207T080509');
  assert.equal(parseNavitiaDateTime('20261207T080509'), new Date(2026, 11, 7, 8, 5, 9).getTime());
  assert.ok(Number.isNaN(parseNavitiaDateTime('2026-12-07')));
  assert.ok(Number.isNaN(parseNavitiaDateTime(undefined)));
  assert.equal(stopAreaId('87481705'), 'stop_area:SNCF:87481705');
});

test('ENF-09 / ENF-10 URL : seuls les codes des 2 gares et la date partent, jamais la clé', () => {
  const url = buildJourneysUrl({ fromUic: '87481705', toUic: '87481002', datetime: new Date(2026, 11, 7, 5, 55), freshness: 'realtime' });
  const u = new URL(url);
  assert.equal(`${u.origin}${u.pathname}`, `${SNCF_API}/journeys`);
  assert.equal(u.searchParams.get('from'), 'stop_area:SNCF:87481705');
  assert.equal(u.searchParams.get('to'), 'stop_area:SNCF:87481002');
  assert.equal(u.searchParams.get('datetime'), '20261207T055500');
  assert.equal(u.searchParams.get('data_freshness'), 'realtime');
  assert.equal(u.searchParams.get('min_nb_journeys'), '6');
  assert.equal(u.searchParams.get('max_nb_transfers'), '0', 'trains directs seulement');
  assert.deepEqual(u.searchParams.getAll('forbidden_uris[]'), ['physical_mode:Bus', 'physical_mode:Coach', 'physical_mode:Taxi']);
  assert.doesNotMatch(url, /lat|lon|cle|key|token/i);
});

test('Lecture des itinéraires : numéro, horaires, trains directs seulement (I-04), suppression', () => {
  const trains = parseJourneys(
    journeysJson([
      train(MON, '07:42', '08:25', '858107'),
      train(MON, '08:15', '08:58', '858109', { cancelled: true }),
      train(MON, '08:45', '09:28', '858111', { via: 'Savenay' }),
      train(MON, '07:42', '08:25', '858107'), // doublon ignoré
    ]),
  );
  assert.equal(trains.length, 2, 'le trajet avec correspondance à Savenay est ignoré');
  assert.deepEqual(trains[0], { key: `858107|${t('07:42')}`, number: '858107', mode: 'TER', depBase: t('07:42'), arrBase: t('08:25'), dep: t('07:42'), arr: t('08:25'), cancelled: false });
  assert.equal(trains[1].cancelled, true);
  assert.ok(trains.every((x) => x.number !== '858111'));
  // Suppression signalée par une perturbation NO_SERVICE liée au train, sans statut sur l'itinéraire
  const j = journeysJson([train(MON, '08:15', '08:58', '858109', { cancelled: true })]);
  j.journeys[0].status = '';
  assert.equal(parseJourneys(j)[0].cancelled, true);
  // Itinéraires sans train, horaires invalides, champs absents
  const odd = {
    journeys: [
      { sections: [{ type: 'street_network' }] },
      { sections: [{ type: 'public_transport', departure_date_time: 'x', arrival_date_time: 'y' }] },
      { sections: [{ type: 'public_transport', departure_date_time: '20261207T070000', arrival_date_time: '20261207T074000', from: { name: 'A' } }] },
      {},
      null,
    ],
  };
  const r = parseJourneys(odd);
  assert.equal(r.length, 1);
  assert.equal(r[0].number, '?');
  assert.equal(r[0].mode, 'Train');
  assert.equal(parseJourneys({ journeys: [{ sections: [{ type: 'public_transport', departure_date_time: '20261207T070000', arrival_date_time: '20261207T074000', display_informations: { label: 'TER', physical_mode: 'Train' } }] }] })[0].number, 'TER');
  // Aucune solution : liste vide ; réponse inattendue : erreur
  assert.deepEqual(parseJourneys({ error: { id: 'no_solution' } }), []);
  assert.throws(() => parseJourneys({ error: { id: 'bad_filter' } }), TrainError);
  assert.throws(() => parseJourneys(null), /illisible/);
  assert.throws(() => parseJourneys('x'), /illisible/);
});

test('Fusion théorique / temps réel : retards, train absent du temps réel', () => {
  const m = merged('morning', { 858107: { delay: 12 }, 858109: { cancelled: true } });
  const by = Object.fromEntries(m.map((x) => [x.number, x]));
  assert.equal(by['858107'].arr - by['858107'].arrBase, 12 * 60000);
  assert.equal(by['858107'].realtime, true);
  assert.equal(by['858109'].cancelled, true);
  assert.equal(by['858109'].realtime, false);
  const noRt = mergeRealtime(parseJourneys(journeysJson(dayTrains(MON, 'morning'))), undefined);
  assert.ok(noRt.every((x) => x.realtime === false && x.dep === x.depBase));
});

test('RG-11 limites du matin et du soir (exemples de la SDB)', () => {
  assert.equal(morningLimit(MON, trip()), t('08:55'));
  assert.equal(eveningLimit(MON, trip(), 25), t('18:30'));
  assert.equal(eveningLimit(MON, trip(), 24.2), t('18:30'), 'arrondi à la minute supérieure');
  assert.equal(morningLimit(MON, trip({ train: { marginMin: 0 } })), t('09:00'));
});

test('RG-12 trains du matin : 1er arrivant au plus tard à la limite, 2e = le suivant (secours)', () => {
  const m = merged('morning');
  const s = selectMorning(m, t('08:55'));
  assert.equal(s.first.number, '858107'); // arrivée 08:25
  assert.equal(s.second.number, '858109'); // arrivée 08:58, après la limite : secours
  // Arrivée pile à la limite acceptée
  assert.equal(selectMorning(m, t('08:58')).first.number, '858109');
  // Aucun train avant la limite : secours = premier train
  const none = selectMorning(m, t('06:00'));
  assert.equal(none.first, null);
  assert.equal(none.second.number, '858101');
  // Dernier train de la liste : pas de suivant
  assert.equal(selectMorning(m, t('23:00')).second, null);
  assert.deepEqual(selectMorning([], t('08:55')), { first: null, second: null });
  // Même arrivée : départ le plus tôt d'abord (idem le soir à départ égal)
  const twins = [train(MON, '07:50', '08:25', 'B'), train(MON, '07:42', '08:25', 'A')];
  const tw = parseJourneys(journeysJson(twins));
  assert.deepEqual(selectMorning(tw, t('08:55')), { first: tw[0], second: null });
  assert.equal(selectMorning(tw, t('08:25')).first.number, 'B');
  const tw2 = parseJourneys(journeysJson([train(MON, '18:35', '19:30', 'D'), train(MON, '18:35', '19:18', 'C')]));
  assert.deepEqual(selectEvening(tw2, t('18:30')).first.number, 'C');
});

test('RG-13 trains du soir : 1er partant à partir de la limite, 2e = le suivant', () => {
  const e = merged('evening');
  const s = selectEvening(e, t('18:30'));
  assert.equal(s.first.number, '858158'); // 18:35
  assert.equal(s.second.number, '858160'); // 19:05
  assert.equal(selectEvening(e, t('18:35')).first.number, '858158', 'départ pile à la limite');
  assert.deepEqual(selectEvening(e, t('19:06')), { first: null, second: null });
  assert.equal(selectEvening(e, t('19:05')).second, null);
});

test('RG-14 / EXG-22 état : à l’heure, retard, supprimé, correspondance compromise', () => {
  const m = merged('morning', { 858107: { delay: 12 }, 858109: { delay: 40 }, 858105: { delay: 0 }, 858103: { cancelled: true }, 858111: { delay: -1 } });
  const by = Object.fromEntries(m.map((x) => [x.number, x]));
  const lim = t('08:30');
  assert.deepEqual(trainState(by['858105'], { kind: 'morning', rank: 0, limit: lim }), { code: 'on-time', label: 'à l’heure', delayMin: 0, compromised: false });
  assert.deepEqual(trainState(by['858111'], { kind: 'morning', rank: 1, limit: lim }), { code: 'on-time', label: 'à l’heure', delayMin: 0, compromised: false });
  // 1er train du matin : 08:25 + 12 min = 08:37 > limite 08:30 → compromise
  assert.deepEqual(trainState(by['858107'], { kind: 'morning', rank: 0, limit: lim }), { code: 'late', label: 'retard de 12 min', delayMin: 12, compromised: true });
  // 2e train jamais signalé « compromise »
  assert.equal(trainState(by['858109'], { kind: 'morning', rank: 1, limit: lim }).compromised, false);
  // retard sans effet sur l'enchaînement
  assert.equal(trainState(by['858107'], { kind: 'morning', rank: 0, limit: t('08:55') }).compromised, false);
  assert.deepEqual(trainState(by['858103'], { kind: 'morning', rank: 0, limit: lim }), { code: 'cancelled', label: 'supprimé', delayMin: null, compromised: false });
  // Soir : retard mesuré au départ
  const e = merged('evening', { 858158: { delay: 3, depDelay: 7 } });
  const ev = e.find((x) => x.number === '858158');
  assert.equal(trainState(ev, { kind: 'evening', rank: 0, limit: t('18:30') }).label, 'retard de 7 min');
  // Sans temps réel (vue « Demain »)
  const theo = { ...ev, realtime: false };
  assert.equal(trainState(theo, { kind: 'evening', rank: 0, limit: 0 }).label, 'horaire théorique');
});

test('RG-17 ligne train de la notification', () => {
  const m = merged('morning', { 858107: { delay: 6 } });
  const tr = m.find((x) => x.number === '858107');
  assert.equal(trainNotificationLine(tr, trainState(tr, { kind: 'morning', rank: 0, limit: t('08:55') })), 'Train 07:42 → 08:25, retard de 6 min');
  assert.equal(trainNotificationLine(null), null);
});

test('Appels API SNCF : clé dans l’en-tête, théorique puis temps réel', async () => {
  const calls = [];
  const fetchImpl = fakeSncfFetch({ overrides: { morning: { 858107: { delay: 4 } } } }, calls);
  const trains = await fetchTrains({ key: KEY, fromUic: '87481705', toUic: '87481002', datetime: new Date(t('05:55')), fetchImpl });
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /data_freshness=base_schedule/);
  assert.match(calls[1].url, /data_freshness=realtime/);
  assert.ok(calls.every((c) => c.headers.Authorization === KEY && !c.url.includes(KEY)));
  assert.equal(trains.find((x) => x.number === '858107').arr - t('08:25'), 4 * 60000);
  // Aucun train : un seul appel, liste vide
  const c2 = [];
  assert.deepEqual(await fetchTrains({ key: KEY, fromUic: '87481705', toUic: '87481002', datetime: new Date(t('05:55')), fetchImpl: fakeSncfFetch({ noTrains: true }, c2) }), []);
  assert.equal(c2.length, 1);
});

test('ENF-06 / EXG-26 erreurs API SNCF classées', async () => {
  const args = { fromUic: '87481705', toUic: '87481002', datetime: new Date(t('05:55')) };
  const code = async (p) => p.then(() => 'ok', (e) => e.code);
  assert.equal(await code(fetchTrains({ ...args, key: '', fetchImpl: fakeSncfFetch() })), 'no-key');
  assert.equal(await code(fetchTrains({ ...args, key: 'mauvaise', fetchImpl: fakeSncfFetch() })), 'refused');
  assert.equal(await code(fetchTrains({ ...args, key: KEY, fetchImpl: fakeSncfFetch({ status: 403 }) })), 'refused');
  assert.equal(await code(fetchTrains({ ...args, key: KEY, fetchImpl: fakeSncfFetch({ status: 429 }) })), 'quota');
  assert.equal(await code(fetchTrains({ ...args, key: KEY, fetchImpl: fakeSncfFetch({ status: 500 }) })), 'http');
  assert.equal(await code(fetchTrains({ ...args, key: KEY, fetchImpl: fakeSncfFetch({ down: true }) })), 'network');
  const badJson = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } });
  assert.equal(await code(fetchTrains({ ...args, key: KEY, fetchImpl: badJson })), 'invalid');
  const badJson500 = async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('x'); } });
  assert.equal(await code(fetchTrains({ ...args, key: KEY, fetchImpl: badJson500 })), 'http');
  const slow = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new Error('abort'))));
  assert.equal(await code(fetchTrains({ ...args, key: KEY, fetchImpl: slow, timeoutMs: 5 })), 'network');
});

test('EXG-25 test de la clé', async () => {
  assert.deepEqual(await testKey(` ${KEY} `, { fetchImpl: fakeSncfFetch() }), { ok: true, message: 'Clé valide' });
  assert.deepEqual(await testKey('mauvaise', { fetchImpl: fakeSncfFetch() }), { ok: false, message: 'Clé refusée' });
  assert.deepEqual(await testKey('', { fetchImpl: fakeSncfFetch() }), { ok: false, message: 'Clé API SNCF non renseignée' });
  assert.deepEqual(await testKey(null, { fetchImpl: fakeSncfFetch() }), { ok: false, message: 'Clé API SNCF non renseignée' });
  assert.equal((await testKey(KEY, { fetchImpl: fakeSncfFetch({ down: true }) })).ok, false);
});

test('RG-20 train choisi : départ théorique à 15 min près, le plus proche (égalité : le plus tôt), 2e = le suivant', () => {
  const mk = (dep, n) => ({ number: n, depBase: t(dep), arrBase: t(dep) + 40 * 60e3 });
  // Exemple de la SDB : choix 07:40, trains 07:31, 07:52 et 08:20 → 07:31 (9 min), secours 07:52
  const day = [mk('08:20', 'c'), mk('07:52', 'b'), mk('07:31', 'a')];
  const r = selectPicked(day, '07:40', MON);
  assert.deepEqual([r.first.number, r.second.number], ['a', 'b']);
  assert.equal(PICK_TOLERANCE_MIN, 15);
  // Égalité d'écart : le plus tôt
  assert.equal(selectPicked([mk('07:50', 'y'), mk('07:30', 'x')], '07:40', MON).first.number, 'x');
  // 15 min tout juste : retenu ; 16 min : aucun
  assert.equal(selectPicked([mk('07:55', 'z')], '07:40', MON).first.number, 'z');
  assert.equal(selectPicked([mk('07:55', 'z')], '07:40', MON).second, null);
  assert.equal(selectPicked([mk('07:56', 'z')], '07:40', MON), null);
  assert.equal(selectPicked([], '07:40', MON), null);
});

test('RG-20 correspondance compromise du train choisi : matin arrivée après la limite, soir départ avant la limite', () => {
  const tr = (dep, arr, rt = {}) => ({ depBase: t(dep), arrBase: t(arr), dep: rt.dep ?? t(dep), arr: rt.arr ?? t(arr), realtime: rt.realtime ?? true, cancelled: false });
  // Matin : train choisi arrivant après la limite, même sans retard (horaire théorique)
  assert.equal(trainState(tr('08:10', '08:58', { realtime: false }), { kind: 'morning', rank: 0, limit: t('08:55'), picked: true }).compromised, true);
  // Soir : train choisi qui part avant la limite (18:25 < 18:30) ; avec 10 min de retard il part à 18:35 → plus compromis
  assert.equal(trainState(tr('18:25', '19:05'), { kind: 'evening', rank: 0, limit: t('18:30'), picked: true }).compromised, true);
  assert.equal(trainState(tr('18:25', '19:05', { dep: t('18:35') }), { kind: 'evening', rank: 0, limit: t('18:30'), picked: true }).compromised, false);
  // Soir en sélection automatique : jamais « compromise » ; secours jamais non plus
  assert.equal(trainState(tr('18:25', '19:05'), { kind: 'evening', rank: 0, limit: t('18:30') }).compromised, false);
  assert.equal(trainState(tr('18:25', '19:05'), { kind: 'evening', rank: 1, limit: t('18:30'), picked: true }).compromised, false);
});

test('ANO-V21-01 listes de choix : train incompatible avec la limite RG-11 (horaires théoriques)', () => {
  const tr = (dep, arr) => ({ depBase: t(dep), arrBase: t(arr) });
  // Matin : limite 08:55 (09:00 − 5) ; arrivée à la limite = compatible
  assert.equal(pickConflict('morning', tr('08:10', '08:58'), t('08:55')), 'arrive après 08:55');
  assert.equal(pickConflict('morning', tr('08:10', '08:55'), t('08:55')), null);
  // Soir : limite 18:30 ; départ à la limite = compatible
  assert.equal(pickConflict('evening', tr('18:25', '19:05'), t('18:30')), 'part avant 18:30');
  assert.equal(pickConflict('evening', tr('18:30', '19:10'), t('18:30')), null);
  // Limite inconnue (A/B absents, vitesse invalide) ou pas de train : pas d'avertissement
  assert.equal(pickConflict('evening', tr('18:25', '19:05'), null), null);
  assert.equal(pickConflict('morning', null, t('08:55')), null);
});
