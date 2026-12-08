// Accueil : onglets Aujourd'hui / Demain (RG-15), trains (EXG-20 à EXG-22, EXG-26),
// verdict pluie et gants (EXG-08 à EXG-10, EXG-12, RG-07).
import { getDayReport, getTrainReport, loadSettings, stamp } from '../../core/service.js';
import { addDays, homeViews, MODES, pointLevel, sameDay, WEEKDAYS } from '../../core/rules.js';
import { KEYS } from '../../core/store.js';
import { alertBox, fmtNum, fmtTime, h, mount } from '../dom.js';

const ADVICE = [
  ['Pas besoin de vêtements de pluie aujourd’hui.', 'Vêtements de pluie conseillés.', 'Prenez vos vêtements de pluie.'],
  ['Pas besoin de vêtements de pluie demain.', 'Vêtements de pluie conseillés demain.', 'Prévoyez vos vêtements de pluie demain.'],
];

// Onglet choisi, conservé pendant la session (retour sur l'accueil)
let selectedOffset = 0;
// Numéro du dernier rendu lancé : un rendu plus ancien (double appui sur Actualiser) n'écrit plus l'écran.
let renderSeq = 0;

/** EXG-12 / ANO-04 : la date est ajoutée quand la mise à jour n'est pas du jour. */
function updatedLabel(fetchedAt) {
  return sameDay(new Date(fetchedAt), new Date()) ? `Mis à jour à ${fmtTime(fetchedAt)}` : `Mis à jour le ${stamp(fetchedAt)}`;
}

function verdictCard(report, offset) {
  const { verdict, gloves } = report.result;
  return h(
    'section',
    { class: `card verdict level-${verdict.level}`, id: 'verdict', dataset: { level: String(verdict.level) }, 'aria-label': offset ? 'Verdict de demain' : 'Verdict du jour' },
    h('p', { class: 'label' }, 'Vêtements de pluie'),
    h('p', { class: 'value' }, verdict.levelInfo.label),
    h('p', { class: 'risk' }, `Risque de pluie max : ${verdict.maxProb} %`),
    h('p', {}, ADVICE[offset ? 1 : 0][verdict.level]),
    h(
      'div',
      { class: 'chips' },
      h('span', { class: 'chip', id: 'gloves' }, `🧤 ${gloves.label} (min ${fmtNum(gloves.minTemp)} °C)`),
      h('span', { class: 'chip', id: 'updated' }, updatedLabel(report.fetchedAt)),
    ),
  );
}

function legTable(leg, settings) {
  return h(
    'div',
    { class: 'card' },
    h('h3', {}, leg.label),
    h(
      'table',
      { class: 'points', dataset: { leg: leg.id } },
      h('thead', {}, h('tr', {}, h('th', {}, 'Point'), h('th', { class: 'num' }, 'Passage'), h('th', { class: 'num' }, 'Pluie'), h('th', { class: 'num' }, 'mm'), h('th', { class: 'num' }, '°C'))),
      h(
        'tbody',
        {},
        leg.points.map((p) => {
          const lvl = pointLevel(p, settings);
          return h(
            'tr',
            { title: p.label || null },
            h('td', {}, h('span', { class: `dot l${lvl}`, 'aria-hidden': 'true' }), p.name),
            h('td', { class: 'num' }, fmtTime(p.passage)),
            h('td', { class: 'num' }, `${p.prob} %`),
            h('td', { class: 'num' }, fmtNum(p.mm)),
            h('td', { class: 'num' }, fmtNum(p.temp)),
          );
        }),
      ),
    ),
  );
}

// ---------- Trains ----------

const ERROR_TEXT = {
  relation: 'horaires sans clé non préparés pour ces gares (à ajouter dans data/relations-sncf.json du dépôt).',
  outdated: 'fichier des horaires SNCF trop ancien (la mise à jour de la nuit a échoué).',
  'no-key': 'la clé API SNCF n’est pas renseignée (Paramètres admin).',
  refused: 'la clé API SNCF est refusée (à vérifier dans les Paramètres admin).',
  quota: 'le quota de l’API SNCF est dépassé, réessayez plus tard.',
  network: 'API SNCF injoignable (réseau indisponible ?).',
};
/** ANO-V2-05 : textes propres à l'API SNCF (avec clé) ; en open data, le message d'origine est affiché. */
const API_ONLY = new Set(['network']);
const errorText = (data, provider) => (API_ONLY.has(data.errorCode) && provider === 'open-data' ? null : ERROR_TEXT[data.errorCode]) ?? data.error;

const STATE_CLASS = { 'on-time': 'ok', late: 'warn', cancelled: 'bad', theoretical: 'neutral' };

function trainItem({ train, state, rank }, dir, picked = false) {
  const real = train.realtime && !train.cancelled && (train.dep !== train.depBase || train.arr !== train.arrBase);
  const cls = state.compromised ? 'warn' : STATE_CLASS[state.code];
  return h(
    'li',
    { class: `train ${cls}`, dataset: { state: state.code, rank: String(rank), ...(state.compromised ? { compromised: '1' } : {}) } },
    h(
      'div',
      { class: 'train-head' },
      h('strong', { class: 'train-times' }, `${fmtTime(train.depBase)} → ${fmtTime(train.arrBase)}`),
      h('span', { class: `badge ${cls}` }, state.compromised ? `${state.label} · correspondance compromise` : state.label),
    ),
    h(
      'div',
      { class: 'muted small' },
      `${train.mode} ${train.number}`,
      real ? ` · temps réel ${fmtTime(train.dep)} → ${fmtTime(train.arr)}` : '',
      rank === 1 ? (dir === 'morning' || picked ? ' · train suivant (secours)' : ' · train suivant') : '',
    ),
  );
}

function trainBlock(dir, data, { title, trip, provider }) {
  const id = `train-${dir}`;
  const head = h('h3', {}, title);
  if (!data) return h('section', { class: 'card trains', id, 'aria-busy': 'true' }, head, h('p', { class: 'muted small' }, 'Recherche des trains…'));
  const route = `${data.from.name} → ${data.to.name}`;
  const parts = [head, h('p', { class: 'muted small route' }, route)];
  if (dir === 'morning') {
    parts.push(h('p', { class: 'muted small', id: `${id}-limit` }, `Arrivée en gare au plus tard à ${fmtTime(data.limit)} (départ de A à ${trip.morning}, marge ${trip.train.marginMin} min)`));
  } else {
    parts.push(h('p', { class: 'muted small', id: `${id}-limit` }, `Départ de la gare à partir de ${fmtTime(data.limit)} (départ de B à ${trip.evening}, trajet et marge ${trip.train.marginMin} min compris)`));
  }
  // EXG-29 / RG-20 : train choisi, ou message si aucun train à 15 min près ce jour
  if (data.picked) parts.push(h('p', { class: 'muted small', id: `${id}-pick` }, `Votre train choisi (départ vers ${data.pick}) puis le train suivant (secours).`));
  if (data.pickMissing) parts.push(h('div', { class: 'alert', role: 'status', id: `${id}-pick` }, `Aucun train proche de ${data.pick} ce jour : choix automatique.`));
  if (data.error && !data.fetchedAt) {
    parts.push(alertBox(`Trains indisponibles : ${errorText(data, provider)}`, 'warn'));
    return h('section', { class: 'card trains', id }, parts);
  }
  if (data.error) parts.push(alertBox(`Mise à jour impossible (${errorText(data, provider)}) : derniers trains connus.`, 'warn'));
  if (data.stale) parts.push(h('div', { class: 'alert', role: 'status' }, '⚠ Horaires de plus de 30 min : ils peuvent ne plus être à jour.'));
  if (data.rtWarning) parts.push(alertBox(`Retards indisponibles (${data.rtWarning}) : horaires théoriques affichés.`, 'warn'));
  if (data.trains.length === 0) {
    // ANO-V2-03 : le soir, préciser qu'il n'y a plus de train après l'heure limite
    const between = route.replace(' → ', ' et ');
    parts.push(h('p', { class: 'empty' }, dir === 'evening' ? `Plus de train direct après ${fmtTime(data.limit)} entre ${between}.` : `Pas de train direct entre ${between} pour ce matin.`));
  } else {
    if (dir === 'morning' && data.firstMissing) parts.push(h('p', { class: 'small' }, `Aucun train n’arrive avant ${fmtTime(data.limit)}. Train suivant :`));
    parts.push(h('ul', { class: 'list trains-list' }, data.trains.map((t) => trainItem(t, dir, data.picked))));
  }
  parts.push(h('p', { class: 'muted small source' }, `Selon SNCF, ${updatedLabel(data.fetchedAt).toLowerCase()}`));
  return h('section', { class: 'card trains', id }, parts);
}

function trainMessage(status) {
  if (status === 'no-key') {
    return h(
      'section',
      { class: 'card trains', id: 'train-off' },
      h('h3', {}, 'Trains'),
      h('p', {}, 'Bloc train indisponible : la clé API SNCF n’est pas renseignée.'),
      h('p', { class: 'muted small' }, 'L’administrateur la saisit dans Paramètres admin, section Trains.'),
    );
  }
  return h('section', { class: 'card trains', id: 'train-off' }, h('h3', {}, 'Trains'), alertBox('Trains indisponibles pour le moment (erreur inattendue, voir les journaux).', 'warn'));
}

// ---------- Écran ----------

function tabs(views, offset, onSelect, now) {
  if (views.length < 2) return null;
  return h(
    'div',
    { class: 'seg tabs', role: 'tablist', 'aria-label': 'Jour affiché' },
    views.map((v) => {
      const d = addDays(now, v.offset);
      const wd = WEEKDAYS.find((w) => w.id === d.getDay());
      return h(
        'label',
        {},
        h('input', { type: 'radio', name: 'home-day', id: `tab-${v.id}`, checked: v.offset === offset, onchange: () => onSelect(v.offset) }),
        h('span', { role: 'tab', 'aria-selected': v.offset === offset ? 'true' : 'false' }, `${v.label} · ${wd.short.toLowerCase()} ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`),
      );
    }),
  );
}

async function draw(view, ctx, { report, trains, offset, views, refreshing, isCurrent = () => true }) {
  const settings = await loadSettings(ctx.store);
  const trip = await ctx.store.get(KEYS.trip(ctx.user.id));
  if (!isCurrent()) return;
  const now = new Date();
  const title = h('h2', {}, offset ? 'Verdict de demain' : 'Verdict du jour');
  const tabBar = tabs(views, offset, (o) => {
    selectedOffset = o;
    renderHome(view, ctx);
  }, now);
  const refreshBtn = h('button', { class: 'block', id: 'refresh', disabled: refreshing, onclick: () => renderHome(view, ctx) }, refreshing ? 'Mise à jour…' : 'Actualiser');

  if (report.status === 'no-trip') {
    return mount(
      view,
      h('h2', {}, 'Verdict du jour'),
      h('div', { class: 'card' }, h('p', {}, 'Renseignez d’abord votre trajet (domicile, travail, horaires, mode).'), h('a', { class: 'btn primary', href: '#/trajet' }, 'Configurer mon trajet')),
    );
  }
  if (report.status === 'day-off') {
    return mount(
      view,
      title,
      tabBar,
      h('div', { class: 'card', id: 'day-off' }, h('p', {}, offset ? 'Demain n’est pas un jour de travail : pas de verdict.' : 'Aujourd’hui n’est pas un jour de travail : pas de verdict.'), h('p', { class: 'muted small' }, 'Modifiez vos jours de travail dans « Mon trajet ».')),
    );
  }

  const trainOn = trip.train?.enabled;
  const tTitle = (dir) => `Train du ${dir === 'morning' ? 'matin' : 'soir'}`;
  const block = (dir) => {
    if (!trainOn) return null;
    if (trains?.status === 'ok') return trainBlock(dir, trains[dir], { title: tTitle(dir), trip, provider: trains.provider });
    if (trains && trains.status !== 'ok') return dir === 'morning' ? trainMessage(trains.status) : null;
    return trainBlock(dir, null, { title: tTitle(dir), trip });
  };

  // Ordre demandé par user_01 le 06/12/2026 : vêtements de pluie, puis trains, puis détail du trajet.
  const parts = [title, tabBar];
  if (report.status === 'error') {
    parts.push(alertBox(`Prévision indisponible : ${report.error}`), block('morning'), block('evening'), refreshBtn);
    return mount(view, parts);
  }
  if (report.error && !refreshing) parts.push(alertBox(`Hors ligne ou service météo indisponible : dernière prévision affichée (${report.error}).`, 'warn'));
  if (report.stale) parts.push(h('div', { class: 'alert', id: 'stale', role: 'status' }, '⚠ Prévision de plus de 3 h : elle peut ne plus être à jour.'));
  parts.push(verdictCard(report, offset), block('morning'), block('evening'));
  const r = report.result;
  const nWp = Array.isArray(trip.waypoints) ? trip.waypoints.length : 0;
  parts.push(
    h('h3', { id: 'trip-detail' }, 'Détail du trajet'),
    h(
      'p',
      { class: 'muted small', id: 'trip-summary' },
      `${MODES[trip.mode].label}${trip.manualSpeed != null ? ' (vitesse manuelle)' : ''} · ${fmtNum(r.distanceKm)} km · ${fmtNum(r.speedKmh)} km/h · ${Math.round(r.durationMin)} min${nWp ? ` · ${nWp} point${nWp > 1 ? 's' : ''} de passage` : ''}`,
    ),
  );
  for (const leg of r.legs) parts.push(legTable(leg, settings));
  parts.push(refreshBtn);
  mount(view, parts);
}

export async function renderHome(view, ctx) {
  const base = { store: ctx.store, logger: ctx.logger, userId: ctx.user.id };
  const trip = await ctx.store.get(KEYS.trip(ctx.user.id));
  const views = trip ? homeViews(new Date(), trip.workdays) : [];
  if (!views.some((v) => v.offset === selectedOffset)) selectedOffset = 0;
  const offset = selectedOffset;
  const seq = ++renderSeq;
  const isCurrent = () => view.isConnected && selectedOffset === offset && seq === renderSeq;
  const state = { offset, views, isCurrent };

  // 1. Affichage immédiat depuis les caches (rapide et hors-ligne : ENF-04, EXG-12)
  const cached = await getDayReport({ ...base, refresh: false, dayOffset: offset });
  const cachedTrains = await getTrainReport({ ...base, refresh: false, dayOffset: offset }).catch(() => null);
  if (!isCurrent()) return;
  if (cached.status === 'no-trip' || cached.status === 'day-off') return draw(view, ctx, { ...state, report: cached, refreshing: false });
  if (cached.status === 'ok') await draw(view, ctx, { ...state, report: cached, trains: cachedTrains?.status === 'ok' && cachedTrains.morning.fetchedAt ? cachedTrains : null, refreshing: true });
  else mount(view, h('h2', {}, offset ? 'Verdict de demain' : 'Verdict du jour'), h('p', { class: 'muted' }, 'Récupération de la météo…'));

  // 2. Rafraîchissement (RG-07, RG-16) : météo et trains en parallèle, la météo n'attend pas les trains (ENF-04)
  const trainsP = getTrainReport({ ...base, refresh: true, dayOffset: offset }).catch(async (e) => {
    await ctx.logger.log('error', `Trains : ${e.message}`);
    return null;
  });
  const report = await getDayReport({ ...base, refresh: true, dayOffset: offset });
  if (!isCurrent()) return;
  await draw(view, ctx, { ...state, report, trains: cachedTrains?.status === 'ok' && cachedTrains.morning.fetchedAt ? cachedTrains : null, refreshing: true });
  const trains = (await trainsP) ?? { status: 'failed' };
  if (!isCurrent()) return;
  await draw(view, ctx, { ...state, report, trains, refreshing: false });
}
