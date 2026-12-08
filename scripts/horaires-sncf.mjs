#!/usr/bin/env node
// Préparation nocturne des horaires SNCF sans clé (repli open data, décision user_01 du 08/12/2026).
// Lit le GTFS statique SNCF (zip ouvert, sans clé) et écrit app/data/horaires-sncf.json :
// trains DIRECTS (I-04) de chaque relation de data/relations-sncf.json, pour les N prochains jours.
//
// Usage : TZ=Europe/Paris node scripts/horaires-sncf.mjs [--zip fichier.zip] [--out app/data/horaires-sncf.json]
//         [--relations data/relations-sncf.json] [--days 8] [--fallback URL du fichier publié]
// Sans --zip, le zip est téléchargé. Si le téléchargement échoue et qu'un --fallback est donné,
// le fichier déjà publié est repris tel quel (l'application signale « trop ancien » une fois périmé).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

export const GTFS_URL = 'https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Lit un zip en mémoire (méthodes 0 « stocké » et 8 « deflate ») : Map nom → Buffer. */
export function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Zip invalide (fin de répertoire introuvable)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = new Map();
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Zip invalide (répertoire central)');
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    if (method === 0) files.set(name, data);
    else if (method === 8) files.set(name, inflateRawSync(data));
    else throw new Error(`Zip : méthode de compression ${method} non gérée (${name})`);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

/** Découpe une ligne CSV (guillemets doubles gérés). */
export function splitCsvLine(line) {
  if (!line.includes('"')) return line.split(',');
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/** Parcourt un fichier CSV GTFS : appelle fn(objet colonne → valeur) pour chaque ligne. */
export function eachRow(buf, fn) {
  const text = buf.toString('utf8').replace(/^﻿/, '');
  const lines = text.split(/\r?\n/);
  const head = splitCsvLine(lines[0]).map((h) => h.trim());
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const cells = splitCsvLine(lines[i]);
    const row = {};
    head.forEach((h, j) => (row[h] = cells[j] ?? ''));
    fn(row);
  }
}

/** « HH:MM:SS » (HH peut dépasser 24) → minutes depuis minuit du jour de circulation. */
export const toMinutes = (hms) => {
  const [h, m] = hms.split(':').map(Number);
  return h * 60 + m;
};
/** stop_id « StopPoint:OCETrain TER-87481705 » → { uic, mode } ; null si autocar ou format inconnu. */
export function parseStopId(stopId) {
  const m = /^StopPoint:OCE(.+)-(\d{8})$/.exec(stopId);
  if (!m) return null;
  if (/^Car\b/i.test(m[1])) return null; // autocars exclus (trains seulement)
  return { uic: m[2], mode: m[1].replace(/^Train /, '') };
}
/** Numéro du train : trip_headsign, sinon lu dans le trip_id « OCESN<numéro>F… », sinon le trip_id. */
export const trainNumber = (headsign, tripId) => headsign || (/^OCESN(\d+)/.exec(tripId) ?? [null, tripId])[1];
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const gtfsDate = (d) => dayKey(d).replaceAll('-', '');

/**
 * Construit le fichier des horaires : { version, generatedAt, source, feedVersion, relations }.
 * files : Map nom → Buffer (trips.txt, stop_times.txt, calendar_dates.txt, calendar.txt facultatif, feed_info.txt facultatif).
 */
export function buildTimetable(files, { relations, start, days = 8, generatedAt = new Date(), source = GTFS_URL }) {
  const need = (n) => {
    const f = files.get(n);
    if (!f) throw new Error(`GTFS : fichier ${n} absent`);
    return f;
  };
  const dates = Array.from({ length: days }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const wanted = new Map(dates.map((d) => [gtfsDate(d), dayKey(d)]));
  // Jours de circulation de chaque service (calendar.txt facultatif, puis exceptions calendar_dates.txt)
  const serviceDays = new Map();
  const addDay = (sid, ymd) => (serviceDays.get(sid) ?? serviceDays.set(sid, new Set()).get(sid)).add(ymd);
  if (files.has('calendar.txt')) {
    const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    eachRow(files.get('calendar.txt'), (r) => {
      for (const d of dates) {
        const ymd = gtfsDate(d);
        if (ymd >= r.start_date && ymd <= r.end_date && r[names[d.getDay()]] === '1') addDay(r.service_id, ymd);
      }
    });
  }
  if (files.has('calendar_dates.txt')) {
    eachRow(files.get('calendar_dates.txt'), (r) => {
      if (!wanted.has(r.date)) return;
      if (r.exception_type === '1') addDay(r.service_id, r.date);
      else serviceDays.get(r.service_id)?.delete(r.date);
    });
  }
  const trips = new Map();
  eachRow(need('trips.txt'), (r) => {
    if (serviceDays.get(r.service_id)?.size) trips.set(r.trip_id, { serviceId: r.service_id, headsign: r.trip_headsign, stops: [] });
  });
  eachRow(need('stop_times.txt'), (r) => {
    const t = trips.get(r.trip_id);
    if (!t) return;
    const s = parseStopId(r.stop_id);
    if (!s) return;
    t.stops.push({ seq: Number(r.stop_sequence), uic: s.uic, mode: s.mode, dep: r.departure_time, arr: r.arrival_time, pickup: r.pickup_type, dropOff: r.drop_off_type });
  });
  const out = {};
  for (const [from, to] of relations) {
    const rel = Object.fromEntries(dates.map((d) => [dayKey(d), []]));
    for (const [tripId, t] of trips) {
      const stops = t.stops.sort((a, b) => a.seq - b.seq);
      const i = stops.findIndex((s) => s.uic === from && s.pickup !== '1');
      if (i < 0) continue;
      const j = stops.findIndex((s, k) => k > i && s.uic === to && s.dropOff !== '1');
      if (j < 0) continue;
      const number = trainNumber(t.headsign, tripId);
      const train = { tripId, number, mode: stops[i].mode, dep: toMinutes(stops[i].dep || stops[i].arr), arr: toMinutes(stops[j].arr || stops[j].dep) };
      for (const ymd of serviceDays.get(t.serviceId)) {
        const list = rel[wanted.get(ymd)];
        if (!list.some((x) => x.number === train.number && x.dep === train.dep)) list.push(train);
      }
    }
    for (const list of Object.values(rel)) list.sort((a, b) => a.dep - b.dep);
    out[`${from}>${to}`] = rel;
  }
  let feedVersion = null;
  if (files.has('feed_info.txt')) eachRow(files.get('feed_info.txt'), (r) => (feedVersion = r.feed_version || null));
  return { version: 1, generatedAt: generatedAt.toISOString(), source, feedVersion, days, relations: out };
}

function arg(argv, name, def) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : def;
}

/** Point d'entrée : 0 = fichier écrit (ou repris), 1 = échec. */
export async function main(argv = process.argv.slice(2), { fetchImpl = globalThis.fetch, now = new Date(), log = console.log } = {}) {
  const out = arg(argv, '--out', join(ROOT, 'app', 'data', 'horaires-sncf.json'));
  const relations = JSON.parse(readFileSync(arg(argv, '--relations', join(ROOT, 'data', 'relations-sncf.json')), 'utf8')).relations;
  const days = Number(arg(argv, '--days', '8'));
  const zipPath = arg(argv, '--zip', null);
  const fallback = arg(argv, '--fallback', null);
  const write = (obj) => {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, JSON.stringify(obj));
  };
  try {
    let buf;
    if (zipPath) buf = readFileSync(zipPath);
    else {
      const res = await fetchImpl(GTFS_URL);
      if (!res.ok) throw new Error(`téléchargement du GTFS SNCF : HTTP ${res.status}`);
      buf = Buffer.from(await res.arrayBuffer());
    }
    const tt = buildTimetable(readZip(buf), { relations, start: now, days, generatedAt: now });
    const counts = Object.entries(tt.relations).map(([k, r]) => `${k} : ${Object.values(r).reduce((n, l) => n + l.length, 0)} trains`);
    const empty = Object.values(tt.relations).every((r) => Object.values(r).every((l) => l.length === 0));
    if (empty) throw new Error('aucun train trouvé pour les relations demandées');
    write(tt);
    log(`Horaires SNCF écrits dans ${out} (${days} jours ; ${counts.join(' ; ')})`);
    return 0;
  } catch (e) {
    log(`Échec de la préparation des horaires SNCF : ${e.message}`);
    if (!fallback) return 1;
    try {
      const res = await fetchImpl(fallback);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      write(await res.json());
      log(`Fichier déjà publié repris : ${fallback}`);
      return 0;
    } catch (e2) {
      log(`Reprise du fichier publié impossible : ${e2.message}`);
      return 1;
    }
  }
}

/* node:coverage ignore next */
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = await main();
