#!/usr/bin/env node
// O-4 (état des lieux du 08/12/2026) : liste SHELL du service worker générée à partir des fichiers de app/,
// plus de liste tenue à la main (un fichier oublié = app cassée hors ligne).
// Usage : node scripts/sw-shell.mjs          → réécrit la liste dans app/sw.js
//         node scripts/sw-shell.mjs --check  → échoue si app/sw.js n'est pas à jour (tests GitHub)
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(fileURLToPath(import.meta.url), '..', '..', 'app');
/** Fichiers jamais mis dans le cache d'installation : le service worker lui-même, les données (réseau d'abord), les licences. */
export const EXCLUDE = [/^sw\.js$/, /^data\//, /(^|\/)LICENSE/i, /(^|\/)\./];

export function listShell(dir = APP) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  walk(dir);
  return ['./', ...out.filter((f) => !EXCLUDE.some((re) => re.test(f)))];
}

export function renderShell(files) {
  return `const SHELL = [\n${files.map((f) => `  '${f}',`).join('\n')}\n];`;
}

export function updateSw(src, files) {
  const re = /const SHELL = \[[\s\S]*?\n\];/;
  if (!re.test(src)) throw new Error('Liste SHELL introuvable dans sw.js');
  return src.replace(re, renderShell(files));
}

/* node:coverage ignore next 12 */
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const swPath = join(APP, 'sw.js');
  const src = readFileSync(swPath, 'utf8');
  const next = updateSw(src, listShell());
  if (process.argv.includes('--check')) {
    if (next !== src) {
      console.error('app/sw.js : liste SHELL pas à jour. Lancer « node scripts/sw-shell.mjs ».');
      process.exitCode = 1;
    } else console.log('app/sw.js : liste SHELL à jour.');
  } else writeFileSync(swPath, next);
}
