// O-4 : liste SHELL du service worker générée (scripts/sw-shell.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listShell, renderShell, updateSw } from '../../scripts/sw-shell.mjs';

test('O-4 liste SHELL : tous les fichiers de app/, sauf sw.js, data/, licences et fichiers cachés ; sw.js à jour', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shell-'));
  for (const f of ['index.html', 'sw.js', 'data/horaires-sncf.json', 'js/a.js', 'vendor/x/LICENSE', 'vendor/x/x.js', '.DS_Store']) {
    mkdirSync(join(dir, f, '..'), { recursive: true });
    writeFileSync(join(dir, f), '');
  }
  assert.deepEqual(listShell(dir), ['./', 'index.html', 'js/a.js', 'vendor/x/x.js']);
  assert.equal(renderShell(['./', 'a.js']), "const SHELL = [\n  './',\n  'a.js',\n];");
  assert.equal(updateSw("x\nconst SHELL = [\n  'old',\n];\ny", ['./']), "x\nconst SHELL = [\n  './',\n];\ny");
  assert.throws(() => updateSw('rien', []), /SHELL introuvable/);
  // Le vrai sw.js contient la liste générée (sinon : node scripts/sw-shell.mjs)
  const sw = readFileSync(new URL('../../app/sw.js', import.meta.url), 'utf8');
  assert.equal(updateSw(sw, listShell()), sw, 'app/sw.js à jour');
  assert.ok(listShell().includes('js/ui/screens/trip-train.js'));
});
