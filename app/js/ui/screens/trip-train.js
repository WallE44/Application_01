// Mon trajet, section Train (EXG-17 à EXG-19 ; v2.1 : choix manuel EXG-28 / RG-20, avertissement EXG-30).
// Sortie de trip.js (O-3, état des lieux du 08/12/2026).
import { fetchTimetable, hasRelation, timetableTrains } from '../../core/opendata.js';
import { tripMetrics } from '../../core/forecast.js';
import { addDays, isWorkingDay, MARGIN_MAX, MARGIN_MIN } from '../../core/rules.js';
import { eveningLimit, morningLimit, pickConflict } from '../../core/trains.js';
import { loadStations, nearestStation, searchStations, toTripStation } from '../../core/stations.js';
import { alertBox, fmtNum, h, mount } from '../dom.js';

/**
 * Construit la section Train. `trip.train` est modifié en place au fil des choix.
 * `getTrip()` donne les valeurs en cours de saisie de l'écran (horaires, A, B, points, mode, vitesse) :
 * les listes de choix marquent les trains incompatibles avec la limite qui en découle (ANO-V21-01).
 * Retourne { card, init, proposeArrival, read, refreshLimits, pickWarnings }.
 */
export function createTrainSection({ trip, ctx, settings, getTrip = () => trip }) {
  // ---------- Train (EXG-17 à EXG-19) ----------
  let stations = null;
  let stationsP = null;
  const trainMsg = h('div', { id: 'train-msg' });
  const ensureStations = () => {
    stationsP ??= loadStations({ store: ctx.store, logger: ctx.logger })
      .then((list) => (stations = list))
      .catch((e) => {
        stationsP = null;
        mount(trainMsg, alertBox(`${e.message}. Réessayez quand le réseau est disponible.`));
        throw e;
      });
    return stationsP;
  };
  const stationUi = {};
  // ANO-V2-04 : en open data, prévenir tout de suite si les horaires sans clé ne sont pas préparés pour ces gares.
  const relationMsg = h('div', { id: 'relation-msg', role: 'status' });
  let timetableP = null;
  let relationSeq = 0;
  // EXG-28 / RG-20 : choix facultatif du train du matin et du soir (heure de départ théorique)
  const pickUi = {};
  const fmtMin = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
  // Listes proposées (horaires du prochain jour de travail) gardées pour recalculer les avertissements
  const pickLists = { morning: [], evening: [] };
  let pickDay = null;
  /** ANO-V21-01 : limites RG-11 du jour proposé, d'après les valeurs en cours de saisie (null si inconnue). */
  function currentLimits() {
    const margin = readMargin();
    if (!pickDay || !Number.isFinite(margin)) return { morning: null, evening: null };
    const t = getTrip();
    const tt = { ...t, train: { marginMin: margin } };
    let evening = null;
    try {
      if (t.a && t.b) evening = eveningLimit(pickDay, tt, tripMetrics(t, settings).durationMin);
    } catch {
      /* durée inconnue (vitesse saisie invalide) : pas d'avertissement du soir */
    }
    return { morning: morningLimit(pickDay, tt), evening };
  }
  function fillPick(dir, list, limit = currentLimits()[dir]) {
    pickLists[dir] = list;
    const { select } = pickUi[dir];
    const current = trip.train[`${dir}Pick`] ?? '';
    const opts = [h('option', { value: '' }, 'Choix automatique (selon mes horaires et la marge)')];
    const seen = new Set();
    for (const t of list) {
      const v = fmtMin(t.dep);
      if (seen.has(v)) continue;
      seen.add(v);
      const conflict = pickConflict(dir, t, limit);
      opts.push(h('option', { value: v, selected: v === current }, `${v} → ${fmtMin(t.arr)} · ${t.mode} ${t.number}${conflict ? ` · ⚠ ${conflict}` : ''}`));
    }
    if (current && !seen.has(current)) opts.push(h('option', { value: current, selected: true }, `${current} (train choisi)`));
    mount(select, opts);
    select.value = current;
    showPickWarn(dir, limit);
  }
  /** Sur téléphone, le libellé de la liste fermée est coupé : l'avertissement du train choisi est repris dessous. */
  function showPickWarn(dir, limit = currentLimits()[dir]) {
    const v = pickUi[dir].select.value;
    const t = v && pickLists[dir].find((x) => fmtMin(x.dep) === v);
    const conflict = t && pickConflict(dir, t, limit);
    pickUi[dir].warn.textContent = conflict ? `⚠ Ce train ${conflict} : correspondance compromise.` : '';
    pickUi[dir].warn.hidden = !conflict;
  }
  /** Recalcule les marques ⚠ quand horaires, marge, mode, vitesse ou trajet changent. */
  function refreshLimits() {
    const lim = currentLimits();
    for (const dir of ['morning', 'evening']) fillPick(dir, pickLists[dir], lim[dir]);
  }
  /** Avertissements à l'enregistrement (non bloquants) pour les trains choisis incompatibles. */
  function pickWarnings() {
    const lim = currentLimits();
    const out = [];
    for (const [dir, name] of [['morning', 'du matin'], ['evening', 'du soir']]) {
      const v = pickUi[dir].select.value;
      const t = v && pickLists[dir].find((x) => fmtMin(x.dep) === v);
      const conflict = t && pickConflict(dir, t, lim[dir]);
      if (conflict) {
        const why = dir === 'morning' ? 'pour partir de A à l’heure avec la marge' : 'heure où vous pouvez être à la gare, avec la marge';
        out.push(`Votre train ${name} de ${v} ${conflict} (${why}) : il est gardé, mais sera signalé comme compromis. Choisissez un autre train ou modifiez vos horaires si besoin.`);
      }
    }
    return out;
  }
  /** Trains directs du prochain jour de travail (aujourd'hui compris), d'après le fichier des horaires. */
  function nextWorkingDay() {
    const now = new Date();
    let d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    for (let i = 0; i < 7 && !isWorkingDay(d, trip.workdays); i++) d = addDays(d, 1);
    return d;
  }
  function pickBlock(dir, title) {
    const select = h('select', { id: `pick-${dir}`, onchange: () => { trip.train[`${dir}Pick`] = select.value || null; showPickWarn(dir); } });
    const autoBtn = h('button', { type: 'button', id: `pick-${dir}-auto`, onclick: () => { select.value = ''; trip.train[`${dir}Pick`] = null; showPickWarn(dir); } }, 'Choix automatique');
    const warn = h('p', { class: 'small warn-text', id: `pick-${dir}-warn`, role: 'status', hidden: true });
    pickUi[dir] = { select, warn };
    return h('div', {}, h('label', { for: `pick-${dir}` }, title), select, warn, h('div', { class: 'actions' }, autoBtn));
  }
  async function checkRelation() {
    const seq = ++relationSeq;
    const { from, to } = trip.train;
    const lists = { morning: [], evening: [] };
    if (!from || !to) {
      fillPick('morning', []);
      fillPick('evening', []);
      return mount(relationMsg);
    }
    try {
      timetableP ??= fetchTimetable();
      const tt = await timetableP;
      if (seq !== relationSeq) return;
      const day = nextWorkingDay();
      pickDay = day;
      for (const [dir, a, b] of [['morning', from, to], ['evening', to, from]]) {
        try {
          lists[dir] = timetableTrains(tt, a.uic, b.uic, day).map((t) => ({ ...t, dep: Math.round((t.depBase - day.getTime()) / 60000), arr: Math.round((t.arrBase - day.getTime()) / 60000) }));
        } catch {
          /* relation non préparée : seulement « Choix automatique » */
        }
      }
      fillPick('morning', lists.morning);
      fillPick('evening', lists.evening);
      if (settings.trainProvider !== 'open-data') return mount(relationMsg);
      mount(relationMsg, hasRelation(tt, from.uic, to.uic) ? null : alertBox(`Horaires sans clé non préparés entre ${from.name} et ${to.name} : les trains ne s’afficheront pas. Choisissez une autre gare, ou ajoutez ces gares dans data/relations-sncf.json du dépôt (ou utilisez l’API SNCF avec clé).`, 'warn'));
    } catch {
      timetableP = null;
      if (seq !== relationSeq) return;
      fillPick('morning', []); // hors ligne : pas de liste, le choix enregistré est gardé
      fillPick('evening', []);
      mount(relationMsg);
    }
  }
  function setStation(which, st, note = '') {
    trip.train[which] = st ? toTripStation(st) : null;
    if (which === 'to') trip.train.toAuto = !!note;
    stationUi[which].input.value = st ? st.name : '';
    stationUi[which].label.textContent = st ? `✓ ${st.name} (code UIC ${st.uic})${note}` : 'Non renseignée';
    checkRelation();
  }
  /** EXG-18 / RG-10 : gare d'arrivée proposée = la plus proche de A, tant que user_01 n'en a pas choisi une autre. */
  async function proposeArrival(force = false) {
    if (!trip.train.enabled || !trip.a) return;
    if (!force && trip.train.to && !trip.train.toAuto) return;
    try {
      await ensureStations();
      const { station, km } = nearestStation(stations, trip.a);
      setStation('to', station, ` · gare la plus proche de A, à ${fmtNum(km)} km`);
    } catch {
      /* message déjà affiché */
    }
  }
  function stationBlock(which, title) {
    const input = h('input', { type: 'text', id: `station-${which}`, placeholder: 'Nom de ville ou de gare', autocomplete: 'off' });
    const list = h('ul', { class: 'suggestions', id: `sugg-station-${which}`, role: 'listbox' });
    const label = h('div', { class: 'station-label', id: `label-station-${which}` });
    input.addEventListener('input', async () => {
      const q = input.value;
      try {
        await ensureStations();
      } catch {
        return;
      }
      if (input.value !== q) return;
      const res = searchStations(stations, q);
      if (q.trim().length >= 2 && res.length === 0) return mount(list, h('li', {}, h('button', { type: 'button', disabled: true }, 'Aucune gare trouvée')));
      mount(list, res.map((st) => h('li', { role: 'option' }, h('button', { type: 'button', onclick: () => { mount(list); setStation(which, st); } }, st.name))));
    });
    stationUi[which] = { input, label };
    return h('div', {}, h('label', { for: `station-${which}` }, title), input, list, label);
  }

  const trainMargin = h('input', { type: 'number', id: 'train-margin', min: MARGIN_MIN, max: MARGIN_MAX, step: '1', inputmode: 'numeric', value: trip.train.marginMin, oninput: () => refreshLimits() });
  const nearestBtn = h('button', { type: 'button', id: 'nearest-to', onclick: () => proposeArrival(true) }, 'Proposer la gare la plus proche de A');
  const trainFields = h(
    'div',
    { id: 'train-fields', hidden: !trip.train.enabled },
    stationBlock('from', 'Gare de départ'),
    stationBlock('to', 'Gare d’arrivée (la plus proche de A est proposée)'),
    relationMsg,
    h('div', { class: 'actions' }, nearestBtn),
    // O-5 : choix manuel seulement sans clé (fournisseur API SNCF gelé)
    h(
      'div',
      { id: 'pick-fields', hidden: settings.trainProvider !== 'open-data' },
      pickBlock('morning', 'Mon train du matin (facultatif, le suivant sera le train de secours)'),
      pickBlock('evening', 'Mon train du soir (facultatif, le suivant sera le train de secours)'),
      h('p', { class: 'muted small' }, 'Le train choisi est retrouvé chaque jour par son heure de départ, à 15 min près ; sinon, choix automatique.'),
    ),
    h('label', { for: 'train-margin' }, `Marge de correspondance entre le train et le départ de A (minutes, ${MARGIN_MIN} à ${MARGIN_MAX})`),
    trainMargin,
    trainMsg,
  );
  const trainOn = h('input', {
    type: 'checkbox',
    id: 'train-on',
    checked: trip.train.enabled,
    onchange: () => {
      trip.train.enabled = trainOn.checked;
      trainFields.hidden = !trainOn.checked;
      if (trainOn.checked) {
        ensureStations().catch(() => {});
        proposeArrival();
      }
    },
  });
  function readMargin() {
    const raw = String(trainMargin.value).trim();
    return raw === '' ? NaN : Number(raw);
  }


  const card = h(
    'div',
    { class: 'card', id: 'train-card' },
    h('h3', {}, 'Train'),
    h('label', { class: 'check', for: 'train-on' }, trainOn, 'Je prends le train pour rejoindre A'),
    trainFields,
  );
  function init() {
    for (const w of ['from', 'to']) {
      const st = trip.train[w];
      if (st) setStation(w, st, w === 'to' && trip.train.toAuto ? ' · gare la plus proche de A' : '');
      else stationUi[w].label.textContent = 'Non renseignée';
    }
    if (!trip.train.from || !trip.train.to) checkRelation();
  }
  const read = () => ({ ...trip.train, marginMin: readMargin(), morningPick: pickUi.morning.select.value || null, eveningPick: pickUi.evening.select.value || null });
  return { card, init, proposeArrival, read, refreshLimits, pickWarnings };
}
