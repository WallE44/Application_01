// Mon trajet (EXG-04 à EXG-07) : adresses, carte, ma position, horaires, jours, mode/vitesse.
// v2 : section Train (EXG-17 à EXG-19) et points de passage (EXG-24).
import { reverseLabel, searchAddress } from '../../core/address.js';
import { tripMetrics } from '../../core/forecast.js';
import {
  eveningBeforeMorning,
  MANUAL_SPEED_MAX,
  MANUAL_SPEED_MIN,
  MARGIN_DEFAULT,
  MARGIN_MAX,
  MARGIN_MIN,
  MAX_WAYPOINTS,
  MODES,
  validateTrip,
  WEEKDAYS,
} from '../../core/rules.js';
import { loadSettings } from '../../core/service.js';
import { fetchTimetable, hasRelation } from '../../core/opendata.js';
import { loadStations, nearestStation, searchStations, toTripStation } from '../../core/stations.js';
import { KEYS } from '../../core/store.js';
import { alertBox, fmtNum, h, mount, timeInput } from '../dom.js';

const DEFAULT_TRAIN = { enabled: false, from: null, to: null, toAuto: false, marginMin: MARGIN_DEFAULT };
const DEFAULT_TRIP = { a: null, b: null, morning: '08:00', evening: '17:30', workdays: [1, 2, 3, 4, 5], mode: 'bike', manualSpeed: null, waypoints: [], train: DEFAULT_TRAIN };

let leafletPromise;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  leafletPromise ??= new Promise((resolve, reject) => {
    const css = h('link', { rel: 'stylesheet', href: 'vendor/leaflet/leaflet.css' });
    const js = h('script', { src: 'vendor/leaflet/leaflet.js' });
    js.onload = () => resolve(window.L);
    js.onerror = () => reject(new Error('Carte indisponible'));
    document.head.append(css, js);
  });
  return leafletPromise;
}

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Géolocalisation non disponible'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      (e) => reject(new Error(e.code === 1 ? 'Autorisation de localisation refusée' : 'Position introuvable')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  });
}

export async function renderTrip(view, ctx) {
  const settings = await loadSettings(ctx.store);
  const saved = await ctx.store.get(KEYS.trip(ctx.user.id));
  const trip = structuredClone(saved || DEFAULT_TRIP);
  // ENF-11 : un trajet v1 est complété avec les champs v2, sans perte
  trip.waypoints = Array.isArray(trip.waypoints) ? trip.waypoints : [];
  trip.train = { ...DEFAULT_TRAIN, ...(trip.train || {}) };
  const msg = h('div', { id: 'trip-msg' });
  const metrics = h('p', { class: 'muted small', id: 'trip-metrics' });
  let map;
  let line = null;
  const markers = {};
  const wpMarkers = [];
  let target = 'a';

  const pointUi = {};
  function setPoint(which, point) {
    if (which === 'wp') return addWaypoint(point);
    trip[which] = point;
    pointUi[which].label.textContent = point ? `✓ ${point.label}` : 'Non renseigné';
    if (point) pointUi[which].input.value = point.label;
    drawMarkers();
    updateMetrics();
    if (which === 'a') proposeArrival();
  }

  function drawMarkers() {
    if (!map) return;
    const L = window.L;
    for (const m of wpMarkers) m.remove();
    wpMarkers.length = 0;
    line?.remove();
    line = null;
    trip.waypoints.forEach((w, i) => {
      wpMarkers.push(
        L.circleMarker([w.lat, w.lon], { radius: 8, color: '#38bdf8', weight: 3, fillOpacity: 0.8 })
          .addTo(map)
          .bindTooltip(`P${i + 1}`, { permanent: true, direction: 'top', offset: [0, -8] }),
      );
    });
    // EXG-24 : la carte trace A → P1 … → B
    const path = [trip.a, ...trip.waypoints, trip.b].filter(Boolean).map((p) => [p.lat, p.lon]);
    if (path.length >= 2) line = L.polyline(path, { color: '#38bdf8', weight: 3, dashArray: '6 6' }).addTo(map);
    for (const w of ['a', 'b']) {
      markers[w]?.remove();
      markers[w] = null;
      if (trip[w]) {
        markers[w] = L.marker([trip[w].lat, trip[w].lon], { title: w === 'a' ? 'A' : 'B', alt: w === 'a' ? 'Point A' : 'Point B' })
          .addTo(map)
          .bindTooltip(w === 'a' ? 'A · domicile' : 'B · travail', { permanent: true, direction: 'top', offset: [0, -30] });
      }
    }
    const pts = path;
    if (pts.length >= 2) map.fitBounds(pts, { padding: [40, 40], maxZoom: 15 });
    else if (pts.length === 1) map.setView(pts[0], 14);
  }

  function updateMetrics() {
    if (!trip.a || !trip.b) return (metrics.textContent = 'Renseignez A et B pour estimer la durée.');
    try {
      const m = tripMetrics({ ...trip, manualSpeed: readManualSpeed() ?? null, mode: modeRadios.find((x) => x.radio.checked)?.code ?? trip.mode }, settings);
      metrics.textContent = `Distance estimée ${fmtNum(m.distanceKm)} km (vol d’oiseau × ${fmtNum(settings.detourCoef)}) · ${fmtNum(m.speedKmh)} km/h · ${Math.round(m.durationMin)} min`;
    } catch {
      metrics.textContent = '';
    }
  }

  function pointBlock(which, title) {
    const input = h('input', { type: 'text', id: `addr-${which}`, placeholder: 'Tapez une adresse (France)', autocomplete: 'off', 'aria-describedby': `label-${which}` });
    const list = h('ul', { class: 'suggestions', id: `sugg-${which}`, role: 'listbox' });
    const label = h('div', { class: 'point-label', id: `label-${which}` });
    let timer;
    let seq = 0;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value;
      timer = setTimeout(async () => {
        const my = ++seq;
        try {
          const res = await searchAddress(q);
          if (my !== seq) return;
          if (q.trim().length >= 3 && res.length === 0) {
            return mount(list, h('li', {}, h('button', { type: 'button', disabled: true }, 'Adresse introuvable')));
          }
          mount(
            list,
            res.map((r) =>
              h('li', { role: 'option' }, h('button', { type: 'button', onclick: () => { mount(list); input.value = r.label; setPoint(which, r); } }, r.label)),
            ),
          );
        } catch (e) {
          if (my === seq) mount(list, h('li', {}, h('button', { type: 'button', disabled: true }, e.message)));
          await ctx.logger.log('error', `Adresse : ${e.message}`);
        }
      }, 350);
    });
    const geoBtn = h(
      'button',
      {
        type: 'button',
        id: `geo-${which}`,
        onclick: async () => {
          geoBtn.disabled = true;
          try {
            const p = await getPosition();
            setPoint(which, { ...p, label: await reverseLabel(p) });
          } catch (e) {
            mount(msg, alertBox(e.message));
          } finally {
            geoBtn.disabled = false;
          }
        },
      },
      '📍 Ma position',
    );
    pointUi[which] = { input, label };
    return h('div', {}, h('label', { for: `addr-${which}` }, title), input, list, label, h('div', { class: 'actions' }, geoBtn));
  }

  // ---------- Points de passage (EXG-24) ----------
  const wpList = h('ul', { class: 'list waypoints', id: 'waypoints' });
  const wpMsg = h('div', { id: 'wp-msg' });
  function addWaypoint(point) {
    if (!point) return;
    if (trip.waypoints.length >= MAX_WAYPOINTS) {
      mount(wpMsg, alertBox(`${MAX_WAYPOINTS} points de passage au maximum : supprimez-en un pour en ajouter un autre.`));
      return;
    }
    trip.waypoints.push({ label: point.label, lat: point.lat, lon: point.lon });
    mount(wpMsg);
    pointUi.wp.input.value = '';
    drawWaypoints();
  }
  function moveWaypoint(i, delta) {
    const j = i + delta;
    if (j < 0 || j >= trip.waypoints.length) return;
    [trip.waypoints[i], trip.waypoints[j]] = [trip.waypoints[j], trip.waypoints[i]];
    drawWaypoints();
  }
  function drawWaypoints() {
    mount(
      wpList,
      trip.waypoints.length === 0
        ? h('li', { class: 'muted small' }, 'Aucun point de passage : la météo est prise en A, à mi-parcours et en B.')
        : trip.waypoints.map((w, i) =>
            h(
              'li',
              { dataset: { index: String(i) } },
              h('span', { class: 'wp-label' }, h('strong', {}, `P${i + 1}`), ` · ${w.label}`),
              h('button', { type: 'button', id: `wp-up-${i + 1}`, 'aria-label': `Monter P${i + 1}`, disabled: i === 0, onclick: () => moveWaypoint(i, -1) }, '↑'),
              h('button', { type: 'button', id: `wp-down-${i + 1}`, 'aria-label': `Descendre P${i + 1}`, disabled: i === trip.waypoints.length - 1, onclick: () => moveWaypoint(i, 1) }, '↓'),
              h('button', { type: 'button', class: 'danger', id: `wp-del-${i + 1}`, 'aria-label': `Supprimer P${i + 1}`, onclick: () => { trip.waypoints.splice(i, 1); mount(wpMsg); drawWaypoints(); } }, '✕'),
            ),
          ),
    );
    pointUi.wp.label.textContent = `${trip.waypoints.length} / ${MAX_WAYPOINTS} points de passage`;
    drawMarkers();
    updateMetrics();
  }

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
  async function checkRelation() {
    const seq = ++relationSeq;
    const { from, to } = trip.train;
    if (settings.trainProvider !== 'open-data' || !from || !to) return mount(relationMsg);
    try {
      timetableP ??= fetchTimetable();
      const tt = await timetableP;
      if (seq !== relationSeq) return;
      mount(relationMsg, hasRelation(tt, from.uic, to.uic) ? null : alertBox(`Horaires sans clé non préparés entre ${from.name} et ${to.name} : les trains ne s’afficheront pas. Choisissez une autre gare, ou ajoutez ces gares dans data/relations-sncf.json du dépôt (ou utilisez l’API SNCF avec clé).`, 'warn'));
    } catch {
      timetableP = null;
      if (seq === relationSeq) mount(relationMsg); // hors ligne : pas de vérification possible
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

  const morning = timeInput('morning', trip.morning, 'Départ du matin');
  const evening = timeInput('evening', trip.evening, 'Départ du soir');
  const dayBoxes = WEEKDAYS.map((d) => ({ id: d.id, box: h('input', { type: 'checkbox', id: `day-${d.id}`, checked: trip.workdays.includes(d.id) }), d }));
  const modeRadios = Object.entries(MODES).map(([code, m]) => ({ code, radio: h('input', { type: 'radio', name: 'mode', id: `mode-${code}`, value: code, checked: trip.mode === code, onchange: updateMetrics }), m }));
  const manualOn = h('input', { type: 'checkbox', id: 'manual-on', checked: trip.manualSpeed != null });
  const manualSpeed = h('input', { type: 'number', id: 'manual-speed', min: MANUAL_SPEED_MIN, max: MANUAL_SPEED_MAX, step: '0.5', inputmode: 'decimal', value: trip.manualSpeed ?? '', disabled: trip.manualSpeed == null });
  manualOn.addEventListener('change', () => {
    manualSpeed.disabled = !manualOn.checked;
    if (manualOn.checked) manualSpeed.focus();
    updateMetrics();
  });
  manualSpeed.addEventListener('input', updateMetrics);
  function readManualSpeed() {
    if (!manualOn.checked) return null;
    const n = Number(String(manualSpeed.value).replace(',', '.'));
    return manualSpeed.value === '' ? NaN : n;
  }

  const targetSeg = h(
    'div',
    { class: 'seg', role: 'radiogroup', 'aria-label': 'Point à placer sur la carte' },
    ['a', 'wp', 'b'].map((w) =>
      h('label', {}, h('input', { type: 'radio', name: 'map-target', id: `target-${w}`, value: w, checked: w === 'a', onchange: () => (target = w) }), h('span', {}, { a: 'Placer A', wp: 'Placer un point', b: 'Placer B' }[w])),
    ),
  );

  const trainMargin = h('input', { type: 'number', id: 'train-margin', min: MARGIN_MIN, max: MARGIN_MAX, step: '1', inputmode: 'numeric', value: trip.train.marginMin });
  const nearestBtn = h('button', { type: 'button', id: 'nearest-to', onclick: () => proposeArrival(true) }, 'Proposer la gare la plus proche de A');
  const trainFields = h(
    'div',
    { id: 'train-fields', hidden: !trip.train.enabled },
    stationBlock('from', 'Gare de départ'),
    stationBlock('to', 'Gare d’arrivée (la plus proche de A est proposée)'),
    relationMsg,
    h('div', { class: 'actions' }, nearestBtn),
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

  let confirmedTimes = null;
  const saveBtn = h('button', { type: 'submit', class: 'primary block', id: 'save-trip' }, 'Enregistrer mon trajet');
  const form = h(
    'form',
    {
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault();
        const candidate = {
          ...trip,
          morning: morning.value,
          evening: evening.value,
          workdays: dayBoxes.filter((d) => d.box.checked).map((d) => d.id),
          mode: modeRadios.find((m) => m.radio.checked)?.code,
          manualSpeed: readManualSpeed(),
          waypoints: trip.waypoints.map((w) => ({ ...w })),
          train: { ...trip.train, marginMin: readMargin() },
        };
        const v = validateTrip(candidate);
        if (!v.ok) return mount(msg, alertBox(v.errors.join(' · ')));
        // ANO-06 : horaires inversés → avertissement, confirmation par un second appui
        const timesKey = `${candidate.morning}|${candidate.evening}`;
        if (eveningBeforeMorning(candidate) && confirmedTimes !== timesKey) {
          confirmedTimes = timesKey;
          saveBtn.textContent = 'Enregistrer quand même';
          return mount(msg, alertBox(`Attention : le départ du soir (${candidate.evening}) n’est pas après celui du matin (${candidate.morning}). Vérifiez vos horaires, ou appuyez sur « Enregistrer quand même ».`, 'warn'));
        }
        await ctx.store.set(KEYS.trip(ctx.user.id), candidate);
        await ctx.store.del(KEYS.forecast(ctx.user.id));
        await ctx.store.del(KEYS.trains(ctx.user.id));
        mount(msg, alertBox('Trajet enregistré.', 'success'));
        setTimeout(() => ctx.go('/accueil'), 600);
      },
    },
    h('div', { class: 'card' }, pointBlock('a', 'A · Domicile'), pointBlock('b', 'B · Travail'), h('h3', {}, 'Ou touchez la carte'), targetSeg, h('div', { id: 'map', role: 'application', 'aria-label': 'Carte du trajet' }), metrics),
    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Horaires de départ'),
      h('div', { class: 'row' }, h('div', {}, h('label', { for: 'morning-h' }, 'Matin (A → B)'), morning), h('div', {}, h('label', { for: 'evening-h' }, 'Soir (B → A)'), evening)),
      h('h3', {}, 'Jours de travail'),
      h('div', { class: 'days' }, dayBoxes.map(({ box, d }) => h('label', { for: box.id, title: d.label }, d.short, box))),
    ),
    h(
      'div',
      { class: 'card' },
      h('h3', {}, 'Mode de déplacement'),
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Mode de déplacement' }, modeRadios.map(({ radio, m, code }) => h('label', { for: radio.id }, radio, h('span', {}, `${m.label} · ${fmtNum(settings[MODES[code].settingKey])} km/h`)))),
      h('label', { class: 'check', for: 'manual-on' }, manualOn, 'Saisir ma vitesse manuellement'),
      h('label', { for: 'manual-speed' }, `Vitesse manuelle (${MANUAL_SPEED_MIN} à ${MANUAL_SPEED_MAX} km/h)`),
      manualSpeed,
    ),
    h(
      'div',
      { class: 'card', id: 'waypoints-card' },
      h('h3', {}, `Points de passage (${MAX_WAYPOINTS} au maximum)`),
      h('p', { class: 'muted small' }, 'Pour une météo plus fine, ajoutez des points sur le trajet A → B, dans l’ordre du parcours. Sur la carte : « Placer un point ».'),
      wpList,
      wpMsg,
      pointBlock('wp', 'Ajouter un point par adresse'),
    ),
    h(
      'div',
      { class: 'card', id: 'train-card' },
      h('h3', {}, 'Train'),
      h('label', { class: 'check', for: 'train-on' }, trainOn, 'Je prends le train pour rejoindre A'),
      trainFields,
    ),
    msg,
    saveBtn,
  );

  mount(view, h('h2', {}, 'Mon trajet'), form);
  setPoint('a', trip.a);
  setPoint('b', trip.b);
  drawWaypoints();
  for (const w of ['from', 'to']) {
    const st = trip.train[w];
    if (st) setStation(w, st, w === 'to' && trip.train.toAuto ? ' · gare la plus proche de A' : '');
    else stationUi[w].label.textContent = 'Non renseignée';
  }

  try {
    const L = await loadLeaflet();
    if (!document.getElementById('map')) return;
    map = L.map('map', { zoomControl: true, attributionControl: true }).setView([46.6, 2.4], 5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© contributeurs OpenStreetMap',
    }).addTo(map);
    map.on('click', async (e) => {
      const p = { lat: e.latlng.lat, lon: e.latlng.lng };
      const which = target;
      if (which === 'wp') {
        const before = trip.waypoints.length;
        addWaypoint({ ...p, label: `Position ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}` });
        if (trip.waypoints.length === before) return;
        const wp = trip.waypoints[trip.waypoints.length - 1];
        wp.label = await reverseLabel(p);
        return drawWaypoints();
      }
      setPoint(which, { ...p, label: `Position ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}` });
      const label = await reverseLabel(p);
      if (trip[which]?.lat === p.lat && trip[which]?.lon === p.lon) setPoint(which, { ...p, label });
    });
    drawMarkers();
  } catch (e) {
    mount(document.getElementById('map'), h('p', { class: 'muted small' }, `${e.message} : utilisez la recherche d’adresse ou « Ma position ».`));
  }
}
