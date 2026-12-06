// Tests sur l'API SNCF RÉELLE (api.sncf.com) et la liste des gares réelle (data.sncf.com).
// Demandés par user_01 le 06/12/2026 : ils complètent les tests sur réponses simulées.
//
// Lancement (sur une machine qui a accès à Internet, jamais dans le dépôt ni dans un fichier) :
//   PowerShell : $env:SNCF_KEY="<clé>"; npm run test:sncf
//   bash       : SNCF_KEY=<clé> npm run test:sncf
// Sans SNCF_KEY, les tests qui demandent la clé sont ignorés (« skip ») et le signalent.
// La clé n'est jamais affichée : seuls des résultats sont écrits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJourneysUrl,
  fetchTrains,
  morningLimit,
  eveningLimit,
  parseJourneys,
  selectEvening,
  selectMorning,
  SNCF_API,
  testKey,
  trainState,
} from '../../app/js/core/trains.js';
import { fetchStations, nearestStation, searchStations } from '../../app/js/core/stations.js';

const KEY = (process.env.SNCF_KEY ?? '').trim();
const noKey = KEY ? false : 'SNCF_KEY absente : test sur l’API réelle non lancé';
const SAINT_NAZAIRE = '87481705';
const NANTES = '87481002';
const PLACE_ROYALE = { lat: 47.2153, lon: -1.5585 };

/** Prochain jour du lundi au vendredi (à partir de demain), à 00:00. */
function nextWorkday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  do d.setDate(d.getDate() + 1);
  while (d.getDay() === 0 || d.getDay() === 6);
  return d;
}
const DAY = nextWorkday();
const TRIP = { morning: '09:00', evening: '18:00', train: { enabled: true, marginMin: 5 } };
const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5);

async function raw(url) {
  const t0 = Date.now();
  const res = await fetch(url, { headers: { Authorization: KEY } });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, ms: Date.now() - t0 };
}

test('R-01 liste des gares réelle : Saint-Nazaire, Nantes, gare la plus proche de A', async () => {
  const list = await fetchStations();
  assert.ok(list.length > 2500, `${list.length} gares`);
  assert.equal(searchStations(list, 'Saint-Naz')[0].uic, SAINT_NAZAIRE);
  assert.equal(searchStations(list, 'Nantes')[0].uic, NANTES);
  assert.equal(nearestStation(list, PLACE_ROYALE).station.uic, NANTES);
});

test('R-02 clé refusée reconnue (sans clé valide)', async () => {
  assert.deepEqual(await testKey('cle-invalide-pour-test'), { ok: false, message: 'Clé refusée' });
});

test('R-03 EXG-25 la clé de user_01 est acceptée en moins de 10 s', { skip: noKey }, async () => {
  const t0 = Date.now();
  const r = await testKey(KEY);
  assert.deepEqual(r, { ok: true, message: 'Clé valide' });
  assert.ok(Date.now() - t0 < 10000);
});

test('R-04 identifiants de gare « stop_area:SNCF:<UIC> » reconnus', { skip: noKey }, async () => {
  for (const [uic, name] of [[SAINT_NAZAIRE, /Saint-Nazaire/], [NANTES, /Nantes/]]) {
    const r = await raw(`${SNCF_API}/stop_areas/stop_area:SNCF:${uic}`);
    assert.equal(r.status, 200, `gare ${uic} : HTTP ${r.status}`);
    assert.match(r.json.stop_areas[0].name, name);
  }
});

for (const dir of ['morning', 'evening']) {
  const label = dir === 'morning' ? 'matin Saint-Nazaire → Nantes' : 'soir Nantes → Saint-Nazaire';
  test(`R-05 format réel des réponses /journeys (${label}) : trains directs, horaires théoriques et temps réel`, { skip: noKey }, async () => {
    const [from, to] = dir === 'morning' ? [SAINT_NAZAIRE, NANTES] : [NANTES, SAINT_NAZAIRE];
    const limit = dir === 'morning' ? morningLimit(DAY, TRIP) : eveningLimit(DAY, TRIP, 25);
    const datetime = new Date(dir === 'morning' ? limit - 3 * 3600e3 : limit);
    for (const freshness of ['base_schedule', 'realtime']) {
      const r = await raw(buildJourneysUrl({ fromUic: from, toUic: to, datetime, freshness }));
      assert.equal(r.status, 200, `${freshness} : HTTP ${r.status} ${JSON.stringify(r.json?.error ?? r.json?.message ?? '')}`);
      assert.ok(r.ms < 4000, `${freshness} : ${r.ms} ms (ENF-04 : moins de 4 s)`);
      const journeys = r.json.journeys;
      assert.ok(journeys.length >= 2, `${freshness} : ${journeys.length} itinéraire(s)`);
      for (const j of journeys) {
        const pt = j.sections.filter((s) => s.type === 'public_transport');
        assert.equal(pt.length, 1, 'trains directs seulement (max_nb_transfers=0)');
        assert.ok(pt[0].display_informations?.trip_short_name || pt[0].display_informations?.headsign, 'numéro de train présent');
        assert.match(pt[0].departure_date_time, /^\d{8}T\d{6}$/);
        if (freshness === 'realtime') assert.match(pt[0].base_departure_date_time ?? '', /^\d{8}T\d{6}$/, 'heure théorique présente en temps réel (fusion)');
      }
      const parsed = parseJourneys(r.json);
      assert.equal(parsed.length, journeys.length, 'chaque itinéraire réel est lu');
    }
  });

  test(`R-06 RG-12 / RG-13 sélection sur données réelles (${label})`, { skip: noKey }, async () => {
    const [from, to] = dir === 'morning' ? [SAINT_NAZAIRE, NANTES] : [NANTES, SAINT_NAZAIRE];
    const limit = dir === 'morning' ? morningLimit(DAY, TRIP) : eveningLimit(DAY, TRIP, 25);
    const datetime = new Date(dir === 'morning' ? limit - 3 * 3600e3 : limit);
    const trains = await fetchTrains({ key: KEY, fromUic: from, toUic: to, datetime, minJourneys: dir === 'morning' ? 6 : 4 });
    const { first, second } = (dir === 'morning' ? selectMorning : selectEvening)(trains, limit);
    assert.ok(first, 'un 1er train trouvé');
    assert.ok(second, 'un 2e train trouvé');
    if (dir === 'morning') {
      assert.ok(first.arrBase <= limit && second.arrBase >= first.arrBase);
    } else {
      assert.ok(first.depBase >= limit && second.depBase >= first.depBase);
    }
    for (const [rank, t] of [[0, first], [1, second]]) {
      const s = trainState(t, { kind: dir, rank, limit });
      console.log(`# ${label} ${DAY.toISOString().slice(0, 10)} limite ${hhmm(limit)} · ${rank + 1}er/e train ${t.mode} ${t.number} ${hhmm(t.depBase)} → ${hhmm(t.arrBase)} : ${s.label}`);
    }
  });
}
