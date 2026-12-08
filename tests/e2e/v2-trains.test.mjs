// Tests fonctionnels v2 : trains (API SNCF simulée), points de passage, vue « Demain », clé SNCF.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dumpDb, fillTrip, FRIDAY_DEC_0700, MONDAY_0700, setClock, setupAdmin, shot, startEnv } from './helpers.mjs';

const KEY = 'cle-test-0123456789';

async function withEnv(fn, { clock = MONDAY_0700, deviceScaleFactor } = {}) {
  const env = await startEnv({ deviceScaleFactor });
  env.weatherStart = new Date(clock.getFullYear(), clock.getMonth(), clock.getDate());
  try {
    await setClock(env, clock);
    await fn(env);
    assert.deepEqual(env.pageErrors ?? [], [], 'aucune erreur JavaScript');
  } finally {
    await env.close();
  }
}
const homeReady = (page) => page.waitForSelector('#refresh:not([disabled])');
/** Appuie sur « Actualiser » et attend la fin du nouveau rendu (l'ancien bouton est marqué). */
async function refreshAndWait(page) {
  await page.$eval('#refresh', (b) => (b.dataset.old = '1'));
  await page.click('#refresh');
  await page.waitForSelector('#refresh:not([disabled]):not([data-old])');
}

/** Fournisseur « API SNCF (clé) » avec la clé donnée (vide = sans clé). */
async function setKey(page, base, key = KEY) {
  await page.goto(base + '#/admin/parametres');
  await page.waitForSelector('#p-sncfKey');
  await page.selectOption('#p-trainProvider', 'api-sncf');
  await page.fill('#p-sncfKey', key);
  await page.click('#save-params');
  await page.waitForSelector('#params-msg .alert.success');
}

/** Trajet A→B (Nantes) avec le train Saint-Nazaire → gare la plus proche de A. */
async function tripWithTrain(page) {
  await page.waitForSelector('#train-on');
  await page.check('#train-on');
  await page.fill('#station-from', 'Saint-Naz');
  await page.click('#sugg-station-from button:has-text("Saint-Nazaire")');
  await page.waitForFunction(() => /Nantes/.test(document.querySelector('#label-station-to').textContent));
}

/** Trajet complet avec train (A renseigné d'abord pour la proposition de gare d'arrivée). */
async function fullTrip(page) {
  await page.waitForSelector('#addr-a');
  await page.fill('#addr-a', 'place royale');
  await page.click('#sugg-a button:has-text("Place Royale")');
  await tripWithTrain(page);
  await fillTrip(page);
}

test('EXG-25 clé SNCF masquée, testée, absente des journaux ; CSP limitée aux domaines SNCF', () =>
  withEnv(async ({ page, base, sncfCalls }) => {
    await setupAdmin(page, base);
    await page.goto(base + '#/admin/parametres');
    await page.waitForSelector('#p-sncfKey');
    assert.equal(await page.getAttribute('#p-sncfKey', 'type'), 'password', 'champ masqué');
    // ANO-V2-02 : date du fichier des horaires sans clé
    await page.waitForFunction(() => /préparés le 07\/12\/2026 à 03:30/.test(document.querySelector('#timetable-info').textContent));
    await page.fill('#p-sncfKey', 'mauvaise-cle');
    const t0 = Date.now();
    await page.click('#test-key');
    await page.waitForSelector('#key-result.bad');
    assert.match(await page.textContent('#key-result'), /Clé refusée/);
    await page.fill('#p-sncfKey', KEY);
    await page.click('#test-key');
    await page.waitForSelector('#key-result.ok');
    assert.ok(Date.now() - t0 < 10000, 'réponse en moins de 10 s');
    assert.match(await page.textContent('#key-result'), /Clé valide/);
    assert.ok(sncfCalls.every((c) => !c.url.includes(KEY)), 'clé jamais dans l’URL');
    await page.click('#save-params');
    await page.waitForSelector('#params-msg .alert.success');
    await shot(page, 'v2-01-parametres-trains');
    const db = await dumpDb(page);
    assert.equal(db.settings.sncfKey, KEY);
    assert.ok(db.logs.every((l) => !l.message.includes(KEY)), 'ENF-10 : clé absente des journaux');
    const csp = await page.getAttribute('meta[http-equiv=Content-Security-Policy]', 'content');
    const connect = csp.match(/connect-src ([^;]+);/)[1].split(' ');
    assert.deepEqual(connect, ["'self'", 'https://api.open-meteo.com', 'https://api-adresse.data.gouv.fr', 'https://data.geopf.fr', 'https://api.sncf.com', 'https://data.sncf.com', 'https://proxy.transport.data.gouv.fr']);
  }));

test('EXG-17 à EXG-19 / EXG-24 Mon trajet : gares, marge, 5 points de passage', () =>
  withEnv(async (env) => {
    const { page, base } = env;
    await setupAdmin(page, base);
    await page.fill('#addr-a', 'place royale');
    await page.click('#sugg-a button:has-text("Place Royale")');
    await page.fill('#addr-b', 'geraudiere');
    await page.click('#sugg-b button:has-text("Géraudière")');
    await tripWithTrain(page);
    assert.match(await page.textContent('#label-station-from'), /Saint-Nazaire \(code UIC 87481705\)/);
    assert.match(await page.textContent('#label-station-to'), /Nantes \(code UIC 87481002\) · gare la plus proche de A/);
    assert.equal(await page.inputValue('#train-margin'), '5', 'marge par défaut 5 min');
    // Autre gare d'arrivée choisie à la main
    await page.fill('#station-to', 'Chantenay');
    await page.click('#sugg-station-to button:has-text("Chantenay")');
    assert.doesNotMatch(await page.textContent('#label-station-to'), /plus proche/);
    // ANO-V2-04 : open data par défaut, gare non préparée signalée tout de suite
    await page.waitForSelector('#relation-msg .alert');
    assert.match(await page.textContent('#relation-msg'), /Horaires sans clé non préparés entre Saint-Nazaire et Chantenay/);
    await page.click('#nearest-to');
    await page.waitForFunction(() => /Nantes .*plus proche/.test(document.querySelector('#label-station-to').textContent));
    await page.waitForFunction(() => !document.querySelector('#relation-msg .alert'));
    // Marge hors bornes refusée
    await page.fill('#train-margin', '61');
    await page.click('#save-trip');
    assert.match(await page.textContent('#trip-msg'), /Marge de correspondance/);
    await page.fill('#train-margin', '5');
    // Points de passage : 5 acceptés, le 6e refusé
    for (const q of ['place du commerce', 'quai de versailles', 'place du commerce', 'quai de versailles', 'place du commerce']) {
      await page.fill('#addr-wp', q);
      await page.click('#sugg-wp button');
    }
    assert.equal(await page.locator('#waypoints li').count(), 5);
    await page.fill('#addr-wp', 'quai de versailles');
    await page.click('#sugg-wp button');
    assert.match(await page.textContent('#wp-msg'), /5 points de passage au maximum/);
    // Suppression, déplacement
    await page.click('#wp-del-5');
    await page.click('#wp-del-4');
    await page.click('#wp-del-3');
    assert.match(await page.textContent('#waypoints li:nth-child(1)'), /Commerce/);
    await page.click('#wp-up-2');
    assert.match(await page.textContent('#waypoints li:nth-child(1)'), /Versailles/);
    await page.click('#wp-down-1');
    assert.match(await page.textContent('#waypoints li:nth-child(1)'), /Commerce/);
    // La carte trace A → P1 → P2 → B
    await page.waitForSelector('#map path.leaflet-interactive');
    await shot(page, 'v2-02-mon-trajet-train-points');
    await page.click('#save-trip');
    await page.waitForSelector('text=Trajet enregistré.');
    const db = await dumpDb(page);
    const trip = Object.entries(db).find(([k]) => k.startsWith('trip:'))[1];
    assert.deepEqual(trip.train.from, { name: 'Saint-Nazaire', uic: '87481705', lat: 47.286412, lon: -2.211096 });
    assert.equal(trip.train.to.uic, '87481002');
    assert.equal(trip.train.marginMin, 5);
    assert.deepEqual(trip.waypoints.map((w) => w.label), ['Place du Commerce 44000 Nantes', 'Quai de Versailles 44000 Nantes']);
    assert.equal(env.stationsCalls, 1, 'liste des gares téléchargée une seule fois');
    // ENF-09 : les coordonnées de A ne partent pas vers les services SNCF
    assert.ok(env.externalRequests.filter((u) => u.includes('sncf.com')).every((u) => !/lat|lon|47\.21/.test(u)));
  }));

test('EXG-20 à EXG-22 accueil : trains du matin et du soir, ordre de la journée, retards', () =>
  withEnv(async (env) => {
    const { page, base } = env;
    await setupAdmin(page, base);
    await fullTrip(page); // matin 08:00, soir 17:30 : limite du matin 07:55
    await setKey(page, base);
    // 1er train du matin en retard (correspondance compromise), 2e train du soir supprimé
    env.sncf = { overrides: { morning: { 858103: { delay: 30 } }, evening: { 858158: { cancelled: true } } } };
    await page.goto(base + '#/accueil');
    await homeReady(page);
    const ids = await page.$$eval('main section.card, main .card', (els) => els.map((e) => e.id || e.querySelector('table')?.dataset.leg || ''));
    assert.deepEqual(ids.filter(Boolean), ['verdict', 'train-morning', 'train-evening', 'aller', 'retour'], 'ordre demandé par user_01 : pluie, trains, détail du trajet');
    const morning = await page.$$eval('#train-morning li.train', (els) => els.map((e) => [e.dataset.rank, e.dataset.state, e.dataset.compromised ?? '', e.textContent]));
    assert.equal(morning.length, 2);
    assert.equal(morning[0][0], '0');
    assert.match(morning[0][3], /06:45 → 07:28/);
    assert.match(morning[0][3], /retard de 30 min · correspondance compromise/);
    assert.equal(morning[0][2], '1');
    assert.match(morning[1][3], /07:15 → 07:58.*secours/);
    assert.equal(morning[1][2], '', '2e train jamais « compromise »');
    // EXG-33 (v2.2) : plus de ligne de limite ; titre, gares, 2 trains et source seulement
    assert.equal(await page.locator('#train-morning-limit, #train-evening-limit').count(), 0);
    assert.doesNotMatch(await page.textContent('#train-morning'), /au plus tard|à partir de/);
    assert.match(await page.textContent('#train-morning .route'), /Saint-Nazaire → Nantes/);
    assert.match(await page.textContent('#train-morning .source'), /Selon SNCF, mis à jour à 07:00/);
    const evening = await page.$$eval('#train-evening li.train', (els) => els.map((e) => [e.dataset.state, e.textContent]));
    assert.match(evening[0][1], /18:05 → 18:48/);
    assert.equal(evening[1][0], 'cancelled');
    assert.match(evening[1][1], /supprimé/);
    assert.ok(env.sncfCalls.every((c) => c.authorization === KEY));
    await shot(page, 'v2-03-accueil-trains');
    // RG-16 : pas de nouvel appel dans les 2 minutes
    const n = env.sncfCalls.length;
    await refreshAndWait(page);
    assert.equal(env.sncfCalls.length, n);
    // EXG-12 : sans réseau, derniers trains affichés
    await setClock(env, new Date(MONDAY_0700.getTime() + 5 * 60e3));
    env.sncf = { down: true };
    env.weatherDown = true;
    await refreshAndWait(page);
    await page.waitForSelector('#train-morning :text("derniers trains connus")');
    await homeReady(page);
    assert.equal(await page.locator('#train-morning li.train').count(), 2);
    assert.match(await page.textContent('#train-morning'), /derniers trains connus/);
  }));

test('EXG-23 / RG-15 vue « Demain » le lundi, absente le vendredi', () =>
  withEnv(async (env) => {
    const { page, base } = env;
    await setupAdmin(page, base);
    await fullTrip(page);
    await setKey(page, base);
    await page.goto(base + '#/accueil');
    await homeReady(page);
    assert.match(await page.textContent('#tab-today + span'), /Aujourd’hui · lun 07\/12/);
    await page.check('#tab-tomorrow', { force: true });
    await page.waitForFunction(() => /demain$/.test(document.querySelector('#rain-advice')?.textContent ?? ''));
    await homeReady(page);
    assert.equal(await page.locator('main h2').count(), 0, 'v2.2 : plus de titre « Verdict de demain », les onglets suffisent');
    assert.ok(env.sncfCalls.some((c) => c.url.includes('datetime=20261208T')), 'trains du mardi 08/12');
    assert.equal(await page.locator('#train-morning li.train').count(), 2);
    await shot(page, 'v2-04-accueil-demain');
  }));

test('RG-15 vendredi sans samedi travaillé : pas d’onglet « Demain »', () =>
  withEnv(
    async ({ page, base }) => {
      await setupAdmin(page, base);
      await fillTrip(page);
      await page.goto(base + '#/accueil');
      await homeReady(page);
      assert.equal(await page.locator('#tab-tomorrow').count(), 0);
      assert.equal(await page.locator('#train-morning').count(), 0, 'train non activé : pas de bloc');
    },
    { clock: FRIDAY_DEC_0700 },
  ));

test('EXG-26 / ENF-06 sans clé, clé refusée, API en panne : verdict affiché, message clair', () =>
  withEnv(async (env) => {
    const { page, base } = env;
    await setupAdmin(page, base);
    await fullTrip(page);
    await setKey(page, base, '');
    await page.goto(base + '#/accueil');
    await homeReady(page);
    assert.match(await page.textContent('#train-off'), /clé API SNCF n’est pas renseignée/);
    assert.ok(await page.isVisible('#verdict'));
    await setKey(page, base, 'cle-revoquee');
    await page.goto(base + '#/accueil');
    await homeReady(page);
    assert.match(await page.textContent('#train-morning'), /clé API SNCF est refusée/);
    assert.ok(await page.isVisible('#verdict'));
    await setKey(page, base);
    env.sncf = { status: 429 };
    await page.goto(base + '#/accueil');
    await homeReady(page);
    assert.match(await page.textContent('#train-morning'), /quota/);
    env.sncf = { noTrains: true };
    await setClock(env, new Date(MONDAY_0700.getTime() + 3 * 60e3));
    await page.reload();
    await homeReady(page);
    assert.match(await page.textContent('#train-morning'), /Pas de train direct entre Saint-Nazaire et Nantes pour ce matin/);
    await shot(page, 'v2-05-sans-train');
  }));

test('Open data sans clé (par défaut) : horaires préparés + retards du flux temps réel, flux en panne', () =>
  withEnv(async (env) => {
    const { page, base } = env;
    const { encodeFeed } = await import('../helpers/fake-gtfsrt.mjs');
    const { tripIdOf } = await import('../helpers/fake-sncf.mjs');
    const MON = new Date(2026, 11, 7);
    // 858103 (06:45 → 07:28) : 30 min de retard à Nantes ; 858158 (18:35) supprimé
    env.rtFeed = encodeFeed([
      { tripId: tripIdOf('858103', MON), startDate: '20261207', updates: [{ stopId: 'StopPoint:OCETrain TER-87481002', arrival: { delay: 1800 } }] },
      { tripId: tripIdOf('858158', MON), startDate: '20261207', relationship: 3 },
    ]);
    await setupAdmin(page, base);
    await fullTrip(page); // aucune clé saisie
    env.openDataCalls.length = 0; // Mon trajet a lu les horaires pour vérifier les gares (ANO-V2-04)
    await page.goto(base + '#/accueil');
    await homeReady(page);
    assert.equal(await page.locator('#train-off').count(), 0, 'pas de message « clé manquante »');
    const morning = await page.$$eval('#train-morning li.train', (els) => els.map((e) => [e.dataset.compromised ?? '', e.textContent]));
    assert.equal(morning.length, 2);
    assert.match(morning[0][1], /06:45 → 07:28/);
    assert.match(morning[0][1], /retard de 30 min · correspondance compromise/);
    assert.equal(morning[0][0], '1');
    const evening = await page.$$eval('#train-evening li.train', (els) => els.map((e) => [e.dataset.state, e.textContent]));
    assert.match(evening[0][1], /18:05 → 18:48/);
    assert.equal(evening[1][0], 'cancelled');
    assert.equal(env.sncfCalls.length, 0, 'aucun appel à api.sncf.com');
    assert.deepEqual(env.openDataCalls, ['horaires', 'temps-reel'], 'un seul téléchargement pour les 2 sens');
    await shot(page, 'v2-06-accueil-open-data');
    // Flux temps réel en panne : horaires théoriques affichés avec un avertissement
    await setClock(env, new Date(MONDAY_0700.getTime() + 3 * 60e3));
    env.rtDown = true;
    await refreshAndWait(page);
    assert.match(await page.textContent('#train-morning'), /Retards indisponibles/);
    assert.equal(await page.locator('#train-morning li.train').count(), 2);
    // ANO-V2-03 : plus aucun train le soir après l'heure limite
    for (const day of Object.values(env.timetable.relations['87481002>87481705'])) day.splice(0);
    env.rtDown = false;
    await setClock(env, new Date(MONDAY_0700.getTime() + 6 * 60e3));
    await refreshAndWait(page);
    assert.match(await page.textContent('#train-evening'), /Plus de train direct après 17:57 entre Nantes et Saint-Nazaire/);
    // ANO-V2-05 : hors réseau en open data, horaires gardés hors ligne et aucun message « API SNCF »
    env.timetableStatus = 0;
    env.rtDown = true;
    await setClock(env, new Date(MONDAY_0700.getTime() + 9 * 60e3));
    await refreshAndWait(page);
    assert.match(await page.textContent('#train-morning'), /Retards indisponibles \(Flux temps réel SNCF injoignable/);
    assert.doesNotMatch(await page.textContent('#train-morning'), /API SNCF/);
  }));

test('EXG-28 / EXG-29 / RG-20 choix manuel des trains : liste, secours, sinon automatique + message', () =>
  withEnv(async (env) => {
    const { page, base } = env;
    await setupAdmin(page, base);
    await fullTrip(page); // matin 08:00, soir 17:30
    await page.waitForURL(/#\/accueil$/); // retour automatique (aucun train choisi)
    await page.goto(base + '#/trajet');
    await page.waitForSelector('#pick-morning option[value="07:15"]', { state: 'attached' });
    const opts = await page.$$eval('#pick-morning option', (els) => els.map((e) => e.textContent));
    assert.equal(opts[0], 'Choix automatique (selon mes horaires et la marge)');
    // ANO-V21-01 : trains incompatibles avec la limite marqués (matin 08:00 − 5 = 07:55 ; soir 17:30 + trajet + 5)
    assert.ok(opts.includes('07:15 → 07:58 · TER 858105 · ⚠ arrive après 07:55'), opts.join(' | '));
    assert.ok(opts.includes('06:45 → 07:28 · TER 858103'));
    const optText = (sel, v) => page.$eval(`${sel} option[value="${v}"]`, (o) => o.textContent);
    assert.match(await optText('#pick-evening', '17:05'), /· ⚠ part avant 17:5\d$/);
    await page.selectOption('#pick-morning', '07:15');
    await page.selectOption('#pick-evening', '17:05');
    assert.equal(await page.textContent('#pick-morning-warn'), '⚠ Ce train arrive après 07:55 : correspondance compromise.');
    assert.ok(await page.isVisible('#pick-evening-warn'));
    await shot(page, 'v2-07-mon-trajet-trains-choisis');
    // La limite suit les horaires, la marge et le mode saisis sur le même écran
    await page.selectOption('#morning-m', '10'); // 08:10 → limite 08:05
    assert.doesNotMatch(await optText('#pick-morning', '07:15'), /⚠/);
    assert.ok(await page.isHidden('#pick-morning-warn'));
    await page.fill('#train-margin', '20'); // 08:10 − 20 = 07:50
    assert.match(await optText('#pick-morning', '07:15'), /⚠ arrive après 07:50$/);
    await page.fill('#train-margin', '5');
    await page.selectOption('#morning-m', '00');
    await page.selectOption('#evening-h', '16');
    assert.doesNotMatch(await optText('#pick-evening', '17:05'), /⚠/);
    await page.check('#mode-walk'); // trajet B → A plus long : la limite du soir recule
    assert.match(await optText('#pick-evening', '17:05'), /⚠ part avant/);
    await page.check('#mode-bike');
    await page.selectOption('#evening-h', '17');
    assert.equal(await page.inputValue('#pick-morning'), '07:15', 'le choix est gardé quand la liste est recalculée');
    await page.$eval('#save-trip', (b) => b.click());
    await page.waitForSelector('text=Trajet enregistré.');
    // Avertissement sans blocage : enregistré, on reste sur l'écran
    const warns = await page.$$eval('#trip-msg .alert.warn', (els) => els.map((e) => e.textContent));
    assert.equal(warns.length, 2);
    assert.match(warns[0], /Votre train du matin de 07:15 arrive après 07:55/);
    assert.match(warns[1], /Votre train du soir de 17:05 part avant 17:5\d/);
    await page.waitForTimeout(900);
    assert.match(page.url(), /#\/trajet$/);
    const db = await dumpDb(page);
    const trip = Object.entries(db).find(([k]) => k.startsWith('trip:'))[1];
    assert.equal(trip.train.morningPick, '07:15');
    assert.equal(trip.train.eveningPick, '17:05');
    await page.goto(base + '#/accueil');
    await homeReady(page);
    const morning = await page.$$eval('#train-morning li.train', (els) => els.map((e) => e.textContent));
    assert.match(morning[0], /07:15 → 07:58/);
    assert.match(morning[1], /07:42 → 08:25.*secours/);
    assert.equal(await page.locator('#train-morning-pick').count(), 0, 'EXG-33 : pas de message quand le train choisi est trouvé');
    const evening = await page.$$eval('#train-evening li.train', (els) => els.map((e) => [e.dataset.compromised ?? '', e.textContent]));
    assert.match(evening[0][1], /17:05 → 17:48/);
    assert.equal(evening[0][0], '1', 'RG-20 : train du soir choisi parti avant la limite (≈ 17:57)');
    assert.match(evening[1][1], /secours/);
    await shot(page, 'v2-08-accueil-trains-choisis');
    // Ce jour-là, plus de train à 15 min près de 07:15 : choix automatique + message
    const day = env.timetable.relations['87481705>87481002']['2026-12-07'];
    day.splice(day.findIndex((t) => t.number === '858105'), 1);
    await setClock(env, new Date(MONDAY_0700.getTime() + 3 * 60e3));
    await refreshAndWait(page);
    assert.match(await page.textContent('#train-morning-pick'), /Aucun train proche de 07:15 ce jour : choix automatique/);
    assert.match(await page.textContent('#train-morning li.train'), /06:45 → 07:28/, 'RG-12 : arrivée au plus tard à 07:55');
    // « Choix automatique » annule le choix
    await page.goto(base + '#/trajet');
    await page.waitForSelector('#pick-morning-auto');
    await page.click('#pick-morning-auto');
    assert.equal(await page.inputValue('#pick-morning'), '');
    await page.$eval('#save-trip', (b) => b.click());
    await page.waitForSelector('text=Trajet enregistré.');
    const db2 = await dumpDb(page);
    assert.equal(Object.entries(db2).find(([k]) => k.startsWith('trip:'))[1].train.morningPick, null);
  }));

test('v2.2 captures écran téléphone pour validation (Accueil : pluie et gants, trains, Demain)', () =>
  withEnv(
    async (env) => {
      const { page, base } = env;
      const { encodeFeed } = await import('../helpers/fake-gtfsrt.mjs');
      const { tripIdOf } = await import('../helpers/fake-sncf.mjs');
      env.weather = () => ({ prob: 40, mm: 0.2, temp: 6 });
      env.rtFeed = encodeFeed([{ tripId: tripIdOf('858103', new Date(2026, 11, 7)), startDate: '20261207', updates: [{ stopId: 'StopPoint:OCETrain TER-87481002', arrival: { delay: 600 } }] }]);
      await setupAdmin(page, base);
      await fullTrip(page);
      await page.waitForURL(/#\/accueil$/);
      await homeReady(page);
      const phone = (name) => page.screenshot({ path: `docs/captures/${name}.png` }); // écran visible du S21, sans défilement
      await phone('v22-telephone-1-accueil');
      await page.$eval('#train-evening', (e) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 64));
      await phone('v22-telephone-2-trains-soir');
      await page.check('#tab-tomorrow', { force: true });
      await page.waitForFunction(() => /demain$/.test(document.querySelector('#rain-advice')?.textContent ?? ''));
      await homeReady(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      await phone('v22-telephone-3-demain');
      // Charte graphique : écran Mon trajet (boutons, carte) puis thème clair
      await page.goto(base + '#/trajet');
      await page.waitForSelector('#pick-morning option[value="07:15"]', { state: 'attached' });
      await page.waitForTimeout(600);
      await phone('v22-telephone-4-mon-trajet');
      await page.goto(base + '#/preferences');
      await page.uncheck('#theme-dark');
      await page.goto(base + '#/accueil');
      await homeReady(page);
      await phone('v22-telephone-5-theme-clair');
    },
    { deviceScaleFactor: 2 },
  ));
