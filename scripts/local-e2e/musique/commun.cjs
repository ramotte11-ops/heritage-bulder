// Outils communs des essais « La chanson de sa vie ». Supabase LOCAL seulement. Voir README.md.
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const playwright = require('playwright');

const BASE = 'http://localhost:3100';
const { DB_URL, E2E_PW, E2E_STATE, E2E_AUDIO, E2E_SHOTS, E2E_BROWSER = 'chromium', E2E_WS } = process.env;
if (!/@127\.0\.0\.1:/.test(DB_URL ?? '')) throw new Error('refus : pas local');
const state = JSON.parse(fs.readFileSync(E2E_STATE, 'utf8'));
const audio = (name) => `${E2E_AUDIO}/${name}`;
const sql = (query) => execFileSync('psql', [DB_URL, '-XAtq', '-v', 'ON_ERROR_STOP=1', '-c', query]).toString().trim();

/** `allowed` : le navigateur accepte la lecture automatique ; `refused` : il exige un geste. */
function open(autoplay = 'refused') {
  const allowed = autoplay === 'allowed';
  const options = E2E_BROWSER === 'chromium'
    ? { args: [`--autoplay-policy=${allowed ? 'no-user-gesture-required' : 'document-user-activation-required'}`] }
    : E2E_BROWSER === 'firefox' ? { firefoxUserPrefs: { 'media.autoplay.default': allowed ? 0 : 1, 'media.autoplay.blocking_policy': 0 } } : {};
  return E2E_WS === undefined ? playwright[E2E_BROWSER].launch(options)
    : playwright[E2E_BROWSER].connect(E2E_WS, { headers: { 'x-playwright-browser': E2E_BROWSER, 'x-playwright-launch-options': JSON.stringify(options) } });
}

async function login(context, email) {
  const page = await context.newPage();
  await page.goto(`${BASE}/login`);
  await page.getByRole('tab', { name: /déjà un compte/i }).click().catch(() => {});
  await page.locator('input[name=email]').fill(email);
  await page.locator('input[name=password]').fill(E2E_PW);
  await Promise.all([page.waitForURL(/\/owner/, { timeout: 60000 }), page.locator('form button[type=submit]').last().click()]);
  return page;
}

let failures = 0, passed = 0;
function check(name, ok, detail = '') {
  if (ok) passed += 1; else failures += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} [${E2E_BROWSER}] ${name}${detail === '' ? '' : ` — ${detail}`}`);
}
const info = (text) => console.log(`INFO [${E2E_BROWSER}] ${text}`);
function end() {
  console.log(`BILAN [${E2E_BROWSER}] ${passed} réussis, ${failures} échoués`);
  process.exitCode = failures === 0 ? 0 : 1;
}

/** L'état réel du lecteur de la page publique. */
const song = (page) => page.evaluate(() => {
  const audioElement = document.querySelector('[data-memorial-music-place] audio');
  if (audioElement === null) return null;
  const command = document.querySelector('[data-music-command]');
  return {
    state: document.querySelector('[data-memorial-music]').dataset.memorialMusic, playing: !audioElement.paused, at: audioElement.currentTime,
    length: audioElement.duration, volume: audioElement.volume, loaded: audioElement.readyState, error: audioElement.error?.code ?? null,
    hidden: command.hidden, label: command.getAttribute('aria-label'),
  };
});
async function until(page, test, timeout = 8000) {
  const deadline = Date.now() + timeout;
  let last;
  do {
    last = await song(page);
    if (last !== null && test(last)) return last;
    await page.waitForTimeout(60);
  } while (Date.now() < deadline);
  return { ...last, late: true };
}
const moving = async (page, ms = 700) => { const a = await song(page); await page.waitForTimeout(ms); const b = await song(page); return b.playing && b.at > a.at + ms / 2500; };
const shot = (page, name, options = {}) => (E2E_SHOTS === undefined ? null : page.screenshot({ path: `${E2E_SHOTS}/${name}.png`, ...options }));

module.exports = { BASE, audio, check, end, info, login, moving, open, shot, song, sql, state, until };
