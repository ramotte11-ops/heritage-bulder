// Octets réellement servis par le stockage pour une chanson de trois minutes : écoute courte, écoute entière, boucles.
// La passerelle doit écrire son journal (STORAGE_LOG). Voir README.md.
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
const { BASE, audio, end, info, check, open, song, sql, state, until } = require('./commun.cjs');

const served = () => fs.readFileSync(process.env.STORAGE_LOG, 'utf8').split('\n').filter((l) => l.includes(`${look.id}/`) && l.includes('song.mp3') && l.includes(' GET ')).map((l) => Number(l.split(' ').pop()));
const look = state.looks['intemporel-clair'];

(async () => {
  // Une vraie chanson de trois minutes à la place de celle de l'essai, le temps de la mesure.
  const path = sql(`select storage_path from memorial_music where id='${look.song}'`);
  const put = await fetch(`http://127.0.0.1:54321/storage/v1/object/memorial-media/${path}`, { method: 'PUT', headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, 'content-type': 'audio/mpeg', 'cache-control': `max-age=${process.env.E2E_MAX_AGE ?? 300}`, 'x-upsert': 'true' }, body: fs.readFileSync(audio('trois-minutes.mp3')) });
  if (!put.ok) throw new Error(await put.text());
  const size = fs.statSync(audio('trois-minutes.mp3')).size;
  const browser = await open('refused');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/hommage/${look.slug}`, { waitUntil: 'networkidle' });
  const before = served().length;
  check('aucun octet de musique avant le geste du visiteur', (await song(page)).playing || before === served().length, `${before} lecture`);
  await page.locator('[data-music-command]').click();
  await until(page, (s) => s.playing && s.at > 8, 20000);
  await page.waitForTimeout(500);
  const short = served().slice(before);
  info(`fichier : ${size} octets ; après huit secondes : ${short.length} lecture(s) terminée(s), ${short.reduce((a, b) => a + b, 0)} octets`);
  for (const turn of [1, 2, 3]) {
    await page.evaluate(() => { const a = document.querySelector('[data-memorial-music-place] audio'); a.currentTime = a.duration - 1; });
    await until(page, (s) => s.playing && s.at > 0.5 && s.at < 10, 8000);
    await page.waitForTimeout(1500);
    const all = served().slice(before);
    info(`après ${turn} boucle(s) : ${all.length} lecture(s), ${all.reduce((a, b) => a + b, 0)} octets, soit ${(all.reduce((a, b) => a + b, 0) / size).toFixed(2)} fois le fichier`);
  }
  await browser.close();
  end();
})().catch((error) => { console.error(error); process.exit(1); });
