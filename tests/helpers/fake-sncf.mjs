// Réponses simulées de l'API SNCF (moteur Navitia, format réel de /journeys) pour les tests :
// l'environnement de développement n'a pas accès à api.sncf.com (ENF-08).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const pad = (n) => String(n).padStart(2, '0');
export const nav = (d) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;

/** Extrait réel de la liste des gares data.sncf.com (relevé le 06/12/2026). */
export const GARES = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'gares-extrait.json'), 'utf8'));

export const SAINT_NAZAIRE = { name: 'Saint-Nazaire', uic: '87481705', lat: 47.286412, lon: -2.211096 };
export const NANTES = { name: 'Nantes', uic: '87481002', lat: 47.216148, lon: -1.542356 };

/** Horaires théoriques simulés (HH:MM départ, HH:MM arrivée, numéro). */
export const MORNING_TT = [
  ['06:12', '06:55', '858101'],
  ['06:45', '07:28', '858103'],
  ['07:15', '07:58', '858105'],
  ['07:42', '08:25', '858107'],
  ['08:15', '08:58', '858109'],
  ['08:45', '09:28', '858111'],
  ['09:42', '10:25', '858113'],
];
export const EVENING_TT = [
  ['16:35', '17:18', '858150'],
  ['17:05', '17:48', '858152'],
  ['17:35', '18:18', '858154'],
  ['18:05', '18:48', '858156'],
  ['18:35', '19:18', '858158'],
  ['19:05', '19:48', '858160'],
];

const at = (day, hhmm, plusMin = 0) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m + plusMin);
};

/**
 * Construit un train simulé.
 * opts : { delay (min, à l'arrivée et au départ), cancelled, via (gare de correspondance), mode }
 */
export function train(day, dep, arr, number, opts = {}) {
  return { day, dep, arr, number, delay: opts.delay ?? 0, depDelay: opts.depDelay ?? opts.delay ?? 0, cancelled: !!opts.cancelled, via: opts.via ?? null, mode: opts.mode ?? 'TER' };
}

function section(from, to, depBase, arrBase, depRt, arrRt, number, mode, realtime) {
  const s = {
    type: 'public_transport',
    from: { name: from, stop_point: { name: from } },
    to: { name: to, stop_point: { name: to } },
    departure_date_time: nav(depRt),
    arrival_date_time: nav(arrRt),
    display_informations: { commercial_mode: mode, physical_mode: 'Train régional / TER', headsign: number, trip_short_name: number, network: 'TER Pays de la Loire', links: [] },
  };
  if (realtime) Object.assign(s, { base_departure_date_time: nav(depBase), base_arrival_date_time: nav(arrBase), data_freshness: 'realtime' });
  return s;
}

/** Réponse /journeys pour une liste de trains simulés. */
export function journeysJson(trains, { freshness = 'base_schedule', from = 'Saint-Nazaire', to = 'Nantes' } = {}) {
  const realtime = freshness === 'realtime';
  const disruptions = [];
  const journeys = [];
  for (const t of trains) {
    if (realtime && t.cancelled) continue; // en temps réel, Navitia ne propose plus un train supprimé
    const depBase = at(t.day, t.dep);
    const arrBase = at(t.day, t.arr);
    const depRt = realtime ? at(t.day, t.dep, t.depDelay) : depBase;
    const arrRt = realtime ? at(t.day, t.arr, t.delay) : arrBase;
    const sections = [{ type: 'crow_fly', duration: 0 }];
    if (t.via) {
      const mid = new Date((depBase.getTime() + arrBase.getTime()) / 2);
      sections.push(section(from, t.via, depBase, mid, depRt, mid, t.number, t.mode, realtime));
      sections.push({ type: 'transfer', duration: 300 });
      sections.push(section(t.via, to, mid, arrBase, mid, arrRt, `${t.number}B`, t.mode, realtime));
    } else {
      sections.push(section(from, to, depBase, arrBase, depRt, arrRt, t.number, t.mode, realtime));
    }
    const pt = sections.find((s) => s.type === 'public_transport');
    if (t.cancelled) {
      const id = `disrupt-${t.number}`;
      disruptions.push({ id, disruption_id: id, severity: { effect: 'NO_SERVICE', name: 'trip canceled' } });
      pt.display_informations.links.push({ type: 'disruption', id, rel: 'disruptions' });
    }
    journeys.push({
      departure_date_time: nav(depRt),
      arrival_date_time: nav(arrRt),
      nb_transfers: t.via ? 1 : 0,
      status: t.cancelled ? 'NO_SERVICE' : t.delay > 0 ? 'SIGNIFICANT_DELAYS' : '',
      sections,
    });
  }
  return { journeys, disruptions, links: [], context: { timezone: 'Europe/Paris' } };
}

/** Horaires du jour pour un sens, avec surcharges par numéro de train ({ '858105': { delay: 12 } }). */
export function dayTrains(day, dir = 'morning', overrides = {}) {
  const tt = dir === 'morning' ? MORNING_TT : EVENING_TT;
  return tt.map(([d, a, n]) => train(day, d, a, n, overrides[n] ?? {}));
}

const parseNav = (s) => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(s);
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
};

/**
 * Simule l'API : `scenario` = { key, down, status, overrides: { morning: {...}, evening: {...} } }.
 * Retourne { status, json } pour une URL donnée et l'en-tête Authorization reçu.
 */
export function respond(url, authorization, scenario = {}) {
  const u = new URL(url);
  if (scenario.status) return { status: scenario.status, json: { message: 'error' } };
  if (!authorization || authorization !== (scenario.key ?? 'cle-test-0123456789')) {
    return { status: 401, json: { message: 'Token absent in the database' } };
  }
  if (!u.pathname.endsWith('/journeys')) return { status: 200, json: { regions: [{ id: 'sncf' }] } };
  const from = u.searchParams.get('from');
  const dt = parseNav(u.searchParams.get('datetime'));
  const dir = from.endsWith(SAINT_NAZAIRE.uic) ? 'morning' : 'evening';
  if (scenario.noTrains) return { status: 404, json: { error: { id: 'no_solution', message: 'no solution found for this journey' } } };
  const day = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  const all = dayTrains(day, dir, scenario.overrides?.[dir] ?? {});
  const max = Number(u.searchParams.get('max_nb_journeys') || 10);
  const list = all.filter((t) => at(day, t.dep) >= dt).slice(0, max);
  const freshness = u.searchParams.get('data_freshness');
  return {
    status: 200,
    json: journeysJson(list, { freshness, from: dir === 'morning' ? 'Saint-Nazaire' : 'Nantes', to: dir === 'morning' ? 'Nantes' : 'Saint-Nazaire' }),
  };
}

/** fetch simulé (tests unitaires) : API SNCF + liste des gares ; `calls` reçoit les URL et en-têtes. */
export function fakeSncfFetch(scenario = {}, calls = []) {
  return async (url, init = {}) => {
    calls.push({ url, headers: init.headers ?? {} });
    if (scenario.down) throw new TypeError('Failed to fetch');
    if (url.startsWith('https://data.sncf.com/')) return { ok: true, status: 200, json: async () => GARES };
    const { status, json } = respond(url, init.headers?.Authorization, scenario);
    return { ok: status >= 200 && status < 300, status, json: async () => json };
  };
}

/** Fichier data/horaires-sncf.json simulé (format produit par scripts/horaires-sncf.mjs). */
export function timetableJson(days, { morning = MORNING_TT, evening = EVENING_TT } = {}) {
  const min = (hhmm) => {
    const [h, m] = hhmm.split(':').map(Number);
    return h * 60 + m;
  };
  const dk = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const rel = (tt) => Object.fromEntries(days.map((d) => [dk(d), tt.map(([dep, arr, n]) => ({ tripId: tripIdOf(n, d), number: n, mode: 'TER', dep: min(dep), arr: min(arr) }))]));
  return {
    version: 1,
    generatedAt: '2026-12-07T02:30:00Z',
    source: 'https://eu.ftp.opendatasoft.com/sncf/plandata/Export_OpenData_SNCF_GTFS_NewTripId.zip',
    relations: { [`${SAINT_NAZAIRE.uic}>${NANTES.uic}`]: rel(morning), [`${NANTES.uic}>${SAINT_NAZAIRE.uic}`]: rel(evening) },
  };
}
export const tripIdOf = (n, d) => `OCESN${n}F1187_F:TER:FR:Line::TEST::87481705:87481002:${d.getDate()}`;
