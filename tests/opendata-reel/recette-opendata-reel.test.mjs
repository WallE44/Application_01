// Recette v2 (Rec_A, 08/12/2026) sur les VRAIES données ouvertes SNCF (sans clé, Internet requis) : `npm run test:opendata`.
// Complète O-01/O-02 de Dev_A : qualité du lien horaires ↔ temps réel, sur lequel repose I-14
// (« absent du flux = à l'heure ») : un lien raté ferait afficher « à l'heure » un train en retard ou supprimé.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../../scripts/horaires-sncf.mjs';
import { decodeFeed, GTFS_RT_URL } from '../../app/js/core/gtfsrt.js';
import { applyRealtime, timetableTrains } from '../../app/js/core/opendata.js';
import { trainState } from '../../app/js/core/trains.js';

const SN = '87481705';
const NT = '87481002';
const pad = (n) => String(n).padStart(2, '0');
const hm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const numberOf = (tripId) => /^OCESN(\d+)F/.exec(tripId)?.[1] ?? null;
let tt;
let feed;
let bytes;

test('REC-O00 préparation : horaires du jour et flux temps réel réels', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'recette-horaires-')), 'horaires-sncf.json');
  assert.equal(await main(['--out', out], { log: () => {} }), 0);
  tt = JSON.parse(readFileSync(out, 'utf8'));
  const t0 = Date.now();
  const res = await fetch(GTFS_RT_URL);
  assert.equal(res.status, 200);
  const buf = new Uint8Array(await res.arrayBuffer());
  bytes = buf.length;
  feed = decodeFeed(buf);
  console.log(`Flux : ${(bytes / 1024).toFixed(0)} Ko téléchargés en ${Date.now() - t0} ms, ${feed.updates.size} trajets, émis il y a ${Math.round((Date.now() - feed.timestamp) / 60000)} min`);
});

test('REC-O01 Fraîcheur du flux : moins de 15 min (sinon ANO-V2-01 se produit en vrai)', () => {
  const age = (Date.now() - feed.timestamp) / 60000;
  assert.ok(age < 15, `flux émis il y a ${age.toFixed(0)} min`);
});

test('REC-O02 Arrêts du flux identifiés par stop_id (sinon les retards seraient ignorés)', () => {
  let total = 0;
  let withId = 0;
  for (const list of feed.updates.values()) for (const tu of list) for (const u of tu.updates) {
    total++;
    if (u.stopId) withId++;
  }
  console.log(`Arrêts du flux : ${total}, dont ${withId} avec stop_id (${((withId / total) * 100).toFixed(1)} %)`);
  assert.ok(withId / total > 0.99);
});

test('REC-O03 Lien horaires ↔ flux : un train de la relation présent dans le flux l’est avec le même trip_id', () => {
  const today = new Date();
  const ymd = `${today.getFullYear()}${pad(today.getMonth() + 1)}${pad(today.getDate())}`;
  // Numéros des trains du jour dans le flux (quel que soit le suffixe du trip_id)
  const feedByNumber = new Map();
  for (const [id, list] of feed.updates) {
    const n = numberOf(id);
    if (n && list.some((tu) => !tu.trip.startDate || tu.trip.startDate === ymd)) feedByNumber.set(n, id);
  }
  const misses = [];
  let present = 0;
  for (const [from, to] of [[SN, NT], [NT, SN]]) {
    const trains = timetableTrains(tt, from, to, today);
    const merged = applyRealtime(trains, feed, { published: true });
    for (const [i, t] of merged.entries()) {
      const inFeed = feed.updates.has(t.tripId);
      const sameNumber = feedByNumber.get(t.number);
      if (inFeed) present++;
      if (!inFeed && sameNumber) misses.push(`${t.number} (horaires ${t.tripId} ≠ flux ${sameNumber})`);
      if (inFeed) {
        const tu = feed.updates.get(t.tripId).at(-1);
        const ids = tu.updates.map((u) => u.stopId ?? `#${u.stopSequence}`);
        const st = trainState(t, { kind: from === SN ? 'morning' : 'evening', rank: 1, limit: Infinity });
        console.log(`${from === SN ? 'SN→NT' : 'NT→SN'} ${t.number} ${hm(trains[i].depBase)}→${hm(trains[i].arrBase)} : ${st.label} (temps réel ${hm(t.dep)}→${hm(t.arr)}) ; arrêts du flux : ${ids.length} ; gares trouvées : départ ${tu.updates.some((u) => String(u.stopId).endsWith(from)) ? 'oui' : 'NON'}, arrivée ${tu.updates.some((u) => String(u.stopId).endsWith(to)) ? 'oui' : 'NON'}`);
      }
    }
  }
  console.log(`Trains du jour présents dans le flux : ${present} ; numéros présents avec un autre trip_id : ${misses.length}`);
  for (const m of misses) console.log(`  écart : ${m}`);
  assert.equal(misses.length, 0, 'un train modifié serait affiché « à l’heure » (I-14)');
});

test('REC-O04 Consommation de données : taille du flux téléchargé à chaque actualisation', () => {
  const mo = bytes / 1024 / 1024;
  console.log(`Flux : ${mo.toFixed(2)} Mo par actualisation ; 6 actualisations par jour ouvré ≈ ${(mo * 6 * 22).toFixed(0)} Mo/mois`);
  assert.ok(mo < 5);
});
