// Tests sur les VRAIES données ouvertes SNCF (sans clé, Internet requis) : `npm run test:opendata`.
// Lancés dans GitHub Actions (étape non bloquante : une panne SNCF ne doit pas bloquer une PR).
// O-01 : le script de la nuit produit des horaires plausibles pour Saint-Nazaire ↔ Nantes.
// O-02 : le flux temps réel se décode et ses trip_id ont le format des horaires (lien direct).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../../scripts/horaires-sncf.mjs';
import { decodeFeed, GTFS_RT_URL } from '../../app/js/core/gtfsrt.js';
import { applyRealtime, timetableTrains } from '../../app/js/core/opendata.js';

const SN = '87481705';
const NT = '87481002';
const hhmm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
let tt;

test('O-01 horaires réels : trains directs Saint-Nazaire ↔ Nantes sur 8 jours', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'horaires-reels-')), 'horaires-sncf.json');
  const t0 = Date.now();
  assert.equal(await main(['--out', out], { log: (m) => console.log(m) }), 0);
  console.log(`Durée : ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  tt = JSON.parse(readFileSync(out, 'utf8'));
  for (const [from, to] of [[SN, NT], [NT, SN]]) {
    const rel = tt.relations[`${from}>${to}`];
    assert.equal(Object.keys(rel).length, 8);
    for (const [day, list] of Object.entries(rel)) {
      const wd = new Date(`${day}T12:00:00`).getDay();
      console.log(`${from}>${to} ${day} : ${list.length} trains — ${list.map((t) => `${hhmm(t.dep)}→${hhmm(t.arr)} ${t.number}`).join(', ')}`);
      if (wd >= 1 && wd <= 5) assert.ok(list.length >= 10, `${day} : au moins 10 trains un jour de semaine`);
      for (const t of list) {
        assert.ok(t.arr > t.dep && t.arr - t.dep <= 90, `${t.number} : trajet direct de moins de 1 h 30`);
        assert.match(t.number, /^\d+$/);
        assert.match(t.tripId, /^OCESN\d+F/);
      }
    }
  }
});

test('O-02 flux temps réel réel : décodage et lien avec les horaires', async () => {
  const res = await fetch(GTFS_RT_URL);
  assert.equal(res.status, 200);
  const buf = new Uint8Array(await res.arrayBuffer());
  const feed = decodeFeed(buf);
  console.log(`Flux : ${(buf.length / 1024).toFixed(0)} Ko, ${feed.updates.size} trajets, émis il y a ${Math.round((Date.now() - feed.timestamp) / 60000)} min`);
  assert.ok(feed.updates.size > 100);
  assert.ok(Math.abs(Date.now() - feed.timestamp) < 3600e3, 'flux de moins d’une heure');
  const ids = [...feed.updates.keys()];
  assert.ok(ids.filter((id) => /^OCESN\d+F/.test(id)).length > ids.length / 2, 'format des trip_id identique aux horaires');
  if (!tt) return;
  const today = new Date();
  const trains = timetableTrains(tt, SN, NT, today);
  const known = trains.filter((t) => feed.updates.has(t.tripId)).length;
  console.log(`Aujourd'hui : ${trains.length} trains Saint-Nazaire → Nantes, dont ${known} présents dans le flux`);
  const merged = applyRealtime(trains, feed, { published: true });
  assert.equal(merged.length, trains.length);
});
