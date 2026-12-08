// Préparation nocturne des horaires SNCF sans clé (scripts/horaires-sncf.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildTimetable, eachRow, main, parseStopId, readZip, splitCsvLine, toMinutes, trainNumber } from '../../scripts/horaires-sncf.mjs';
import { makeZip, sampleGtfs, tripId } from '../helpers/fake-gtfs.mjs';
import { timetableTrains } from '../../app/js/core/opendata.js';

const SN = '87481705';
const NT = '87481002';
const RELATIONS = [[SN, NT], [NT, SN]];
const MON = new Date(2026, 11, 7, 2, 30);

test('Lecture zip (deflate et stocké), CSV avec guillemets, heures après minuit, stop_id', () => {
  const z = readZip(makeZip({ 'a.txt': 'x,y\n1,2\n' }));
  assert.equal(z.get('a.txt').toString(), 'x,y\n1,2\n');
  assert.equal(readZip(makeZip({ 'b.txt': 'b' }, { stored: true })).get('b.txt').toString(), 'b');
  assert.throws(() => readZip(Buffer.alloc(30)), /fin de répertoire/);
  const bad = makeZip({ 'a.txt': 'x' });
  bad.writeUInt32LE(0, bad.length - 22 - 46 - 5); // répertoire central abîmé
  assert.throws(() => readZip(bad), /répertoire central/);
  const m = makeZip({ 'a.txt': 'x' }, { stored: true });
  m.writeUInt16LE(12, m.length - 22 - 46 - 5 + 10); // méthode bzip2
  assert.throws(() => readZip(m), /méthode de compression 12/);
  assert.deepEqual(splitCsvLine('a,"b, c","d ""e""",'), ['a', 'b, c', 'd "e"', '']);
  const rows = [];
  eachRow(Buffer.from('﻿a,b\r\n1\r\n\r\n'), (r) => rows.push(r));
  assert.deepEqual(rows, [{ a: '1', b: '' }]);
  assert.equal(toMinutes('24:25:00'), 1465);
  assert.deepEqual(parseStopId('StopPoint:OCETrain TER-87481705'), { uic: SN, mode: 'TER' });
  assert.deepEqual(parseStopId('StopPoint:OCETGV INOUI-87481002'), { uic: NT, mode: 'TGV INOUI' });
  assert.equal(parseStopId('StopPoint:OCECar TER-87481002'), null, 'autocar exclu');
  assert.equal(parseStopId('StopArea:OCE87481002'), null);
  assert.equal(trainNumber('', 'OCESN858054F1187_F:TER'), '858054');
  assert.equal(trainNumber('', 'autre-format'), 'autre-format');
});

test('Horaires : trains directs TER/TGV, autocars et trains sans montée exclus, jours de circulation', () => {
  const tt = buildTimetable(readZip(makeZip(sampleGtfs())), { relations: RELATIONS, start: MON, days: 3, generatedAt: MON });
  assert.equal(tt.version, 1);
  assert.equal(tt.feedVersion, '2026-12-07 21:48');
  assert.equal(tt.generatedAt, MON.toISOString());
  const go = tt.relations[`${SN}>${NT}`];
  assert.deepEqual(Object.keys(go), ['2026-12-07', '2026-12-08', '2026-12-09']);
  assert.deepEqual(go['2026-12-07'].map((t) => [t.number, t.mode, t.dep, t.arr]), [['8900', 'TGV INOUI', 323, 358], ['858054', 'TER', 424, 464]]);
  assert.equal(go['2026-12-07'][1].tripId, tripId('858054'), 'tripId identique au flux temps réel');
  assert.deepEqual(go['2026-12-08'].map((t) => t.number), ['8900', '858054', '858099'], 'service S2 le mardi seulement');
  assert.equal(go['2026-12-08'][2].arr, 588, 'heure d’arrivée absente : heure de départ');
  assert.deepEqual(go['2026-12-09'], [], 'service supprimé ce jour (exception 2)');
  const back = tt.relations[`${NT}>${SN}`]['2026-12-07'];
  assert.deepEqual(back.map((t) => [t.number, t.dep, t.arr]), [['858199', 1430, 1465]], 'numéro lu dans le trip_id, passage de minuit');
  // Lisible par l'application (opendata.js)
  const trains = timetableTrains(tt, SN, NT, new Date(2026, 11, 7));
  assert.equal(trains[1].number, '858054');
  assert.equal(new Date(trains[1].depBase).getHours(), 7);
});

test('Horaires : calendar.txt facultatif, fichiers obligatoires, sans feed_info', () => {
  const files = sampleGtfs();
  files['feed_info.txt'] = 'feed_publisher_name,feed_version\nSNCF,\n';
  files['calendar.txt'] = 'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nS9,1,1,1,1,1,0,0,20261201,20261231\nS2,0,0,0,0,0,1,0,20261201,20261231\n';
  files['calendar_dates.txt'] = 'service_id,date,exception_type\nS9,20261208,2\n';
  const tt = buildTimetable(readZip(makeZip(files)), { relations: [[SN, NT]], start: MON, days: 2 });
  assert.equal(tt.feedVersion, null);
  assert.equal(tt.days, 2);
  assert.deepEqual(tt.relations[`${SN}>${NT}`]['2026-12-07'].map((t) => t.number), ['858777']);
  assert.deepEqual(tt.relations[`${SN}>${NT}`]['2026-12-08'], [], 'exception 2 sur un service du calendrier');
  const noCal = sampleGtfs();
  delete noCal['calendar_dates.txt'];
  assert.deepEqual(buildTimetable(readZip(makeZip(noCal)), { relations: [[SN, NT]], start: MON, days: 1 }).relations[`${SN}>${NT}`]['2026-12-07'], []);
  const noTrips = sampleGtfs();
  delete noTrips['trips.txt'];
  assert.throws(() => buildTimetable(readZip(makeZip(noTrips)), { relations: RELATIONS, start: MON }), /trips\.txt absent/);
});

test('Script : zip local, téléchargement, échec avec reprise du fichier publié', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'horaires-'));
  const zip = join(dir, 'gtfs.zip');
  writeFileSync(zip, makeZip(sampleGtfs()));
  const rel = join(dir, 'relations.json');
  writeFileSync(rel, JSON.stringify({ relations: RELATIONS }));
  const out = join(dir, 'sortie', 'horaires.json');
  const logs = [];
  const log = (m) => logs.push(m);
  const base = ['--out', out, '--relations', rel, '--days', '2'];
  assert.equal(await main([...base, '--zip', zip], { now: MON, log }), 0);
  const tt = JSON.parse(readFileSync(out, 'utf8'));
  assert.equal(tt.days, 2);
  assert.match(logs.at(-1), /87481705>87481002 : 5 trains ; 87481002>87481705 : 1 trains/);
  // Téléchargement
  const zipBuf = readFileSync(zip);
  const ok = async (url) => ({ ok: true, status: 200, arrayBuffer: async () => zipBuf.buffer.slice(zipBuf.byteOffset, zipBuf.byteOffset + zipBuf.length), url });
  assert.equal(await main(base, { now: MON, log, fetchImpl: ok }), 0);
  // Échec sans reprise
  const down = async () => ({ ok: false, status: 503 });
  assert.equal(await main(base, { now: MON, log, fetchImpl: down }), 1);
  assert.match(logs.at(-1), /HTTP 503/);
  // Échec, reprise du fichier publié
  const published = { version: 1, relations: {} };
  const fb = async (url) => (url.endsWith('.zip') ? { ok: false, status: 503 } : { ok: true, status: 200, json: async () => published });
  assert.equal(await main([...base, '--fallback', 'https://exemple.test/data/horaires-sncf.json'], { now: MON, log, fetchImpl: fb }), 0);
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), published);
  assert.match(logs.at(-1), /Fichier déjà publié repris/);
  // Échec de la reprise aussi
  assert.equal(await main([...base, '--fallback', 'https://exemple.test/x.json'], { now: MON, log, fetchImpl: down }), 1);
  assert.match(logs.at(-1), /Reprise du fichier publié impossible : HTTP 503/);
  // Aucune relation trouvée = échec
  writeFileSync(rel, JSON.stringify({ relations: [['87000000', '87000001']] }));
  assert.equal(await main([...base, '--zip', zip], { now: MON, log }), 1);
  assert.match(logs.at(-1), /aucun train trouvé/);
});
