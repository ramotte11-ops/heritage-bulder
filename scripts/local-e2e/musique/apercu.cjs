// La chanson dans la prévisualisation privée : famille gratuite, famille Premium, accès refusés. Voir README.md.
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
const { BASE, audio, check, end, info, login, moving, open, shot, song, sql, state, throughAlbum, until } = require('./commun.cjs');

const FREE = state.draftB, PREMIUM = state.looks['intemporel-sombre'], SCENE = state.scene;
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'fr-FR' };
const counted = () => sql('select coalesce(sum(issued),0) from memorial_music_traffic where memorial_id in (\'' + FREE + "','" + PREMIUM.id + "')");
const draftSong = (id) => sql(`select coalesce(content #>> '{music,trackId}','-') from memorial_drafts where memorial_id='${id}'`);
const publicSong = (id) => sql(`select coalesce(content #>> '{music,trackId}','-') from memorial_published_snapshots where memorial_id='${id}'`);
const command = (page) => page.locator('[data-music-command]');

async function prepare(page, id, name) {
  await page.goto(`${BASE}/builder/${id}`);
  await page.waitForLoadState('networkidle');
  if (await page.locator('[data-music-add], [data-music-song]').count() === 0) {
    await page.getByRole('button', { name: 'Sommaire' }).click();
    const item = page.locator('[data-screen="music"] button');
    if (!(await item.isVisible())) await page.locator('[data-section="music"] h3 button').click();
    await item.click();
  }
  await page.locator('[data-music-add], [data-music-song]').first().waitFor();
  await page.locator('[data-music-add] input').first().setInputFiles(audio(name));
  await page.locator('[data-music-candidate] input[type=checkbox]').check({ timeout: 90000 });
  await page.getByRole('button', { name: 'Garder cette chanson', exact: true }).click();
  await page.locator('[data-music-saved=kept]').waitFor({ timeout: 30000 });
}
async function openPreview(page) {
  await page.getByRole('button', { name: 'Voir l\'aperçu' }).first().click();
  await page.locator('[data-memorial-preview]').waitFor({ timeout: 45000 });
  await page.waitForTimeout(700);
}
const closePreview = async (page) => {
  // L'invitation à publier, à la fin de l'hommage, se ferme d'abord.
  if (await page.locator('[data-invitation-close]').isVisible()) { await page.locator('[data-invitation-close]').click(); await page.waitForTimeout(500); }
  await page.getByRole('button', { name: 'Retour à la création' }).click(); await page.locator('[data-memorial-preview]').waitFor({ state: 'detached' });
};
/** Écoutée, d'elle-même ou au premier appui : l'un ou l'autre est correct, jamais un silence inexpliqué. */
async function hear(page, who) {
  const arrived = await until(page, (s) => s.state !== 'starting', 6000);
  check(`${who} : la commande est là, et dit vrai`, ['playing', 'waiting'].includes(arrived.state) && !arrived.hidden, arrived.state === 'playing' ? 'démarrage naturel accepté' : 'refus du navigateur, invitation affichée');
  if (!arrived.playing) await command(page).click();
  return until(page, (s) => s.playing && s.at > 0.3);
}
const sounds = (page) => page.evaluate(() => [...document.querySelectorAll('audio, video')].filter((e) => !e.paused).length);

(async () => {
  const browser = await open();
  const family = await browser.newContext(PHONE);
  family.setDefaultTimeout(15000);
  await family.route(/https:\/\/(stream|image)\.mux\.com\//, (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop();
    if (route.request().url().includes('image.')) return route.abort();
    const [contentType, file] = name.endsWith('.m3u8') ? ['application/vnd.apple.mpegurl', 'film.m3u8'] : name.endsWith('.ts') ? ['video/mp2t', name] : ['video/webm', 'video.webm'];
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType, body: fs.readFileSync(audio(file)) });
  });
  const page = await login(family, 'famille.b@example.test');
  const errors = [], publicCalls = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('request', (request) => { if (/\/hommage\/.*musique/.test(request.url())) publicCalls.push(request.url()); });
  const before = counted();

  console.log('-- Famille gratuite --');
  await prepare(page, FREE, 'Berceuse du soir.mp3');
  await page.locator('[data-music-song] [data-music-listen]').click();
  await page.waitForFunction(() => { const a = document.querySelector('[data-music-song] audio'); return !a.paused && a.currentTime > 0.3; }, null, { timeout: 8000 });
  await openPreview(page);
  const free = await hear(page, 'hommage gratuit');
  check('la famille entend la chanson de son brouillon', !free.late && Math.round(free.length) === 12, `durée ${free.length?.toFixed(1)} s`);
  check('l’écran de préparation s’est tu : un seul son', await sounds(page) === 1 && await page.evaluate(() => document.querySelector('[data-music-song] audio').paused));
  const [bar, box] = await page.evaluate(() => ['[data-memorial-preview] > div', '[data-music-command]'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }));
  check('commande en haut à droite, sous la barre de l’aperçu', box[1] >= bar[3] && box[1] < bar[3] + 16 && box[2] > 375 && box[2] <= 390, `barre ${bar}, commande ${box}`);
  await shot(page, 'apercu-gratuit-haut');
  const at = (await song(page)).at;
  await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 90)); } });
  check('elle continue d’une rubrique à l’autre', (await song(page)).at > at && await moving(page));
  check('la commande reste atteignable jusqu’en bas', await command(page).isVisible() && (await command(page).boundingBox()).y < bar[3] + 16);
  // À la fin, l'invitation à publier pose un voile : la musique se coupe quand même.
  await page.locator('[data-invitation-veil]').waitFor({ timeout: 6000 }).catch(() => info('pas d’invitation à publier à la fin de cet aperçu'));
  await page.waitForTimeout(900);
  await shot(page, 'apercu-gratuit-bas');
  await command(page).click({ timeout: 5000 });
  check('silence d’un geste, même devant l’invitation à publier', (await until(page, (s) => !s.playing)).state === 'silent');
  await closePreview(page);
  check('aperçu fermé : ni son ni commande', await page.locator('[data-music-command]').count() === 0 && await sounds(page) === 0);
  await openPreview(page);
  await page.waitForTimeout(1200);
  check('rouvert : le silence choisi est respecté', (await song(page)).state === 'silent' && await sounds(page) === 0);
  await command(page).click();
  check('et levé par la famille seule', !(await until(page, (s) => s.playing && s.at > 0.2)).late);
  await closePreview(page);
  check('rien n’a été publié', publicSong(FREE) === '' && sql(`select status from memorials where id='${FREE}'`) === 'draft');

  console.log('-- Famille Premium : le brouillon diffère de l’hommage publié --');
  const published = publicSong(PREMIUM.id);
  await prepare(page, PREMIUM.id, 'Berceuse du soir.mp3');
  check('une autre chanson est préparée', draftSong(PREMIUM.id) !== published && publicSong(PREMIUM.id) === published);
  await openPreview(page);
  const premium = await hear(page, 'hommage Premium');
  check('l’aperçu joue la chanson du brouillon', Math.round(premium.length) === 12, `durée ${premium.length?.toFixed(1)} s`);
  await shot(page, 'apercu-premium-haut');
  const visitor = await browser.newContext(PHONE);
  const heard = (await visitor.request.get(`${BASE}/hommage/${PREMIUM.slug}/musique`, { maxRedirects: 0 })).headers().location;
  check('le visiteur entend toujours la chanson publiée', heard.includes(published) && !heard.includes(draftSong(PREMIUM.id)));
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(900);
  await page.locator('[data-publication-cta]').first().click().catch(() => {});
  if (await page.locator('[role=dialog][aria-modal=true]').waitFor({ timeout: 8000 }).then(() => true, () => false)) {
    await page.waitForTimeout(500);
    check('la fenêtre de publication n’est jamais recouverte par la commande', await page.evaluate(() => {
      const r = document.querySelector('[data-music-command]').getBoundingClientRect(), w = document.querySelector('[role=dialog][aria-modal=true]').getBoundingClientRect();
      const apart = r.right <= w.left || r.left >= w.right || r.bottom <= w.top || r.top >= w.bottom;
      return apart || document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('[data-music-command]') === null;
    }));
    await shot(page, 'apercu-publication');
  } else info('fenêtre de publication non ouverte');

  console.log('-- Vidéos dans l’aperçu --');
  await page.goto(`${BASE}/builder/${SCENE.id}`); await page.waitForLoadState('networkidle');
  await openPreview(page);
  await hear(page, 'hommage avec vidéos');
  await throughAlbum(page, 'apercu-album');
  const video = page.locator('[data-memorial-preview] [data-video-player] video').first();
  if (await video.count()) {
    await video.scrollIntoViewIfNeeded(); await page.waitForTimeout(700);
    await video.evaluate((v) => v.play());
    const held = await until(page, (s) => s.state === 'held' && !s.playing, 4000);
    check('une vidéo démarre : la musique se tait, sa commande s’efface', !held.late && held.hidden);
    await page.waitForFunction(() => document.querySelector('[data-memorial-preview] [data-video-player] video').ended, null, { timeout: 15000 });
    const resumed = await until(page, (s) => s.playing && s.at > held.at, 4000);
    check('elle se termine : la chanson reprend où elle était', !resumed.late && resumed.at < held.at + 1.5, `${held.at.toFixed(2)} s puis ${resumed.at.toFixed(2)} s`);
  } else info('aucune vidéo lisible dans cet aperçu');

  console.log('-- Accès et compteurs --');
  const other = await browser.newContext(PHONE);
  await login(other, 'famille.a@example.test');
  for (const [who, context] of [['une autre famille', other], ['un visiteur', visitor]]) {
    const answers = [await context.request.get(`${BASE}/builder/${FREE}/musique`, { maxRedirects: 0 }), await context.request.get(`${BASE}/builder/${PREMIUM.id}/musique`, { maxRedirects: 0 })];
    check(`${who} n’obtient ni la chanson ni son adresse`, answers.every((r) => r.status() === 404 && r.headers().location === undefined), answers.map((r) => r.status()).join());
  }
  const own = await family.request.get(`${BASE}/builder/${FREE}/musique`, { maxRedirects: 0 });
  check('la famille : adresse signée de courte durée, jamais gardée', own.status() === 302 && /token=/.test(own.headers().location) && own.headers()['cache-control'] === 'private, no-store');
  const visits = Number(counted()) - Number(before);
  check('aucune écoute privée comptée, aucune adresse publique utilisée', visits === 1 && publicCalls.length === 0, `${visits} écoute publique (celle du visiteur), ${publicCalls.length} appel public`);

  console.log('-- Chanson suspendue, session terminée --');
  await closePreview(page).catch(() => {});
  sql(`insert into memorial_music_moderation (memorial_id, suspended_by) values ('${SCENE.id}','${state.admin.user}') on conflict do nothing`);
  await openPreview(page);
  await page.waitForTimeout(900);
  check('suspendue : l’aperçu s’ouvre sans musique ni commande, comme en public', await song(page) === null && await sounds(page) === 0);
  sql(`delete from memorial_music_moderation where memorial_id='${SCENE.id}'`);
  await closePreview(page);
  await openPreview(page);
  await hear(page, 'suspension levée');
  await command(page).click();
  await closePreview(page);
  await family.clearCookies();
  const gone = await family.request.get(`${BASE}/builder/${SCENE.id}/musique`, { maxRedirects: 0 });
  check('session terminée : plus aucune adresse n’est délivrée', gone.status() === 404 && gone.headers().location === undefined, String(gone.status()));
  check('aucune erreur de page', errors.length === 0, errors.join(' | '));
  await browser.close();
  end();
})().catch((error) => { console.error(error); process.exit(1); });
