// HERITAGE 10-SEC-01 — test ciblé du correctif cross-spawn (GHSA-ghv9-86vm-4v8m).
// Sous Windows : un fichier batch reçoit des arguments hostiles ; aucun ne doit
// être interprété par cmd.exe comme une commande (injection), chaque argument
// doit arriver intact, et un saut de ligne doit être refusé.
// Sous Linux/macOS : vérifie seulement la version et le passage d'arguments.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';
import { createRequire } from 'node:module';
// Résolu depuis le dépôt testé (répertoire courant), pas depuis ce script.
const fromRepo = createRequire(path.join(process.cwd(), 'package.json'));
const spawn = fromRepo('cross-spawn');
const version = fromRepo('cross-spawn/package.json').version;
const [maj, min] = version.split('.').map(Number);
assert(maj === 7 && min >= 1, `cross-spawn ${version} : version corrigée attendue (>= 7.1.0)`);
console.log(`cross-spawn ${version} — plateforme ${process.platform} — Node ${process.version}`);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'heritage-xspawn-'));
const marker = path.join(dir, 'INJECTED');
const hostile = [
  `a & echo pwned> "${marker}"`,
  `b" & echo pwned> "${marker}" & "`,
  `%PATH%`,
  `c | echo pwned> "${marker}"`,
  `d ^& echo pwned> "${marker}"`,
  `e) & (echo pwned> "${marker}"`,
];
let results = 0;
if (process.platform === 'win32') {
  // Le batch transmet ses arguments à Node, qui les écrit en JSON (convention du runtime C Microsoft).
  const echoJs = path.join(dir, 'echo-args.js');
  fs.writeFileSync(echoJs, 'process.stdout.write(JSON.stringify(process.argv.slice(2)))');
  const bat = path.join(dir, 'echo args.cmd');
  fs.writeFileSync(bat, `@echo off\r\n"${process.execPath}" "${echoJs}" %*\r\n`);
  const r = spawn.sync(bat, hostile, { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, `le batch doit s'exécuter : ${r.stderr}`);
  assert(!fs.existsSync(marker), 'INJECTION : une commande hostile a été exécutée par cmd.exe');
  assert.deepStrictEqual(JSON.parse(r.stdout), hostile, 'les arguments doivent arriver intacts');
  assert.throws(() => spawn.sync(bat, ['x\r\necho pwned']), /line breaks/, 'un saut de ligne doit être refusé');
  results = 3;
} else {
  const r = spawn.sync(process.execPath, ['-e', 'process.stdout.write(JSON.stringify(process.argv.slice(1)))', ...hostile], { encoding: 'utf8' });
  assert.deepStrictEqual(JSON.parse(r.stdout), hostile, 'les arguments doivent arriver intacts');
  assert(!fs.existsSync(marker), 'aucune commande hostile exécutée');
  results = 1;
}
fs.rmSync(dir, { recursive: true, force: true });
console.log(`OK : ${results} contrôle(s) cross-spawn réussi(s)`);
