// Recette v2.2.0 (Rec_A, 08/12/2026) : accueil allégé (EXG-31 à EXG-33, I-17), nom « Les Roues au sec », logo, charte.
// Cas REC-V22-xx du cahier de recette v2.5.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { listShell } from '../../scripts/sw-shell.mjs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const css = read('app/css/app.css');
const home = read('app/js/ui/screens/home.js');

/** Variables CSS d'un bloc de thème. */
function themeVars(selectorRe) {
  const block = css.match(selectorRe)[1];
  const root = Object.fromEntries([...css.match(/:root \{([\s\S]*?)\}/)[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const vars = Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
  const res = (v) => (v?.startsWith('var(') ? res(root[v.slice(6, -1)] ?? vars[v.slice(6, -1)]) : v);
  return Object.fromEntries(Object.keys(vars).map((k) => [k, res(vars[k])]));
}
const lum = (hex) => {
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const DARK = themeVars(/:root,\s*\[data-theme='dark'\] \{([\s\S]*?)\}/);
const LIGHT = themeVars(/\[data-theme='light'\] \{([\s\S]*?)\}/);

test('REC-V22-F01 EXG-31 une seule phrase pluie par niveau, « demain » dans l’onglet Demain ; plus de libellé ni de niveau seul', () => {
  for (const s of ['Pas besoin de vêtements de pluie', 'Vêtements de pluie conseillés', 'Prenez vos vêtements de pluie',
    'Pas besoin de vêtements de pluie demain', 'Vêtements de pluie conseillés demain', 'Prenez vos vêtements de pluie demain']) assert.ok(home.includes(`'${s}'`), s);
  assert.ok(!/h\('p', \{ class: 'label' \}, 'Vêtements de pluie'\)/.test(home));
  assert.ok(!/levelInfo\.label/.test(home), 'niveau seul (« Pas nécessaire »…) retiré de l’accueil');
  assert.match(home, /Risque de pluie max : \$\{verdict\.maxProb\} %/);
});

test('REC-V22-F02 EXG-32 gants sur une ligne à part, au moins aussi grands que le risque ; mise à jour en petit', () => {
  const size = (cls) => parseFloat(css.match(new RegExp(`\\.verdict \\.${cls} \\{[^}]*font-size: ([\\d.]+)rem`))[1]);
  assert.ok(size('gloves') >= size('risk'), `${size('gloves')} ≥ ${size('risk')}`);
  assert.ok(size('updated') < size('risk'));
  assert.match(home, /🧤 \$\{gloves\.label\} · min /);
});

test('REC-V22-F03 EXG-33 plus de ligne de limite ni de rappel du train choisi ; messages d’exception conservés', () => {
  assert.ok(!/Arrivée en gare au plus tard|Départ de la gare à partir de|Votre train choisi/.test(home));
  for (const s of ['Aucun train proche de', 'Plus de train direct après', 'Aucun train n’arrive avant', 'Trains indisponibles', 'Selon SNCF']) assert.ok(home.includes(s), s);
});

test('REC-V22-F04 I-17 titre « Verdict du jour » retiré ; jour seul en titre sans onglet Demain', () => {
  const code = home.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.ok(!/Verdict du jour|Verdict de demain/.test(code));
  assert.match(home, /h\('h2', \{ id: 'day-title' \}/);
});

test('REC-V22-A01 Accessibilité : contrastes ≥ 4,5 dans les deux thèmes (phrase pluie et texte de la carte, boutons et onglets jaunes / encre, menu)', () => {
  for (const [name, t] of [['sombre', DARK], ['clair', LIGHT]]) {
    for (const [txt, bg] of [['ok-text', 'ok-bg'], ['warn-text', 'warn-bg'], ['bad-text', 'bad-bg'], ['text', 'ok-bg'], ['text', 'warn-bg'], ['text', 'bad-bg'], ['accent-text', 'accent'], ['accent', 'surface']]) {
      const r = ratio(t[txt], t[bg]);
      assert.ok(r >= 4.5, `${name} : ${txt} sur ${bg} = ${r.toFixed(2)}`);
    }
  }
});

test('REC-V22-S01 Logo : SVG sans script ni lien externe, servi par le site, dans la liste hors-ligne ; CSP inchangée', () => {
  for (const f of ['app/img/logo-sombre.svg', 'app/img/logo-clair.svg']) {
    const svg = read(f);
    assert.ok(!/<script|on\w+=|href=|xlink|<foreignObject|https?:/i.test(svg.replace('http://www.w3.org/2000/svg', '')), f);
  }
  const shell = listShell();
  assert.ok(shell.includes('img/logo-sombre.svg') && shell.includes('img/logo-clair.svg'));
  const html = read('app/index.html');
  assert.match(html, /img-src 'self' data: https:\/\/tile\.openstreetmap\.org;/);
  assert.match(html, /alt="" width="38" height="38"/, 'logo décoratif : le nom est lu dans le titre');
});

test('REC-V22-T01 Nom « Les Roues au sec » partout, plus aucun « Pluie Trajet » dans l’app', () => {
  const m = JSON.parse(read('app/manifest.webmanifest'));
  assert.equal(m.short_name, 'Les Roues au sec');
  for (const f of ['app/index.html', 'app/js/ui/app.js', 'app/js/ui/screens/prefs.js', 'app/manifest.webmanifest']) assert.ok(!read(f).includes('Pluie Trajet'), f);
  assert.equal(JSON.parse(read('package.json')).version, '2.2.0');
});
