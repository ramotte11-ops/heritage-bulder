// Ce que vit un visiteur : arrivée, lecture, silence, boucle, vidéos, clavier. Voir README.md.
// Les vidéos de Mux sont remplacées par un petit film local, réellement lu par le navigateur.
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
const { BASE, audio, check, end, info, moving, open, shot, song, state, throughAlbum, until } = require('./commun.cjs');

/** Un vrai flux HLS (ou, pour un navigateur sans ce lecteur, le film entier). */
function film(url) {
  const name = new URL(url).pathname.split('/').pop();
  if (name.endsWith('.m3u8')) return { contentType: 'application/vnd.apple.mpegurl', body: fs.readFileSync(audio('film.m3u8')) };
  if (name.endsWith('.ts')) return { contentType: 'video/mp2t', body: fs.readFileSync(audio(name)) };
  return { contentType: 'video/webm', body: fs.readFileSync(audio('video.webm')) };
}
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'fr-FR' };
const address = (look) => `${BASE}/hommage/${look.slug}`;
const LOOK = state.looks['intemporel-clair'], OTHER = state.looks.epure, SCENE = state.scene;

async function visit(browser, look, { touched = false, ...options } = PHONE) {
  const context = await browser.newContext(options);
  const asked = [];
  // WebKit annonce, sans en-têtes, des demandes qu'il annule avant de les envoyer : le site ne les reçoit pas.
  context.on('request', (request) => { if (Object.keys(request.headers()).length > 0 && /\/hommage\/[^/]+\/musique$|song\.mp3/.test(request.url())) asked.push(request.url().replace(/\?.*/, '')); });
  await context.route(/https:\/\/(stream|image)\.mux\.com\//, (route) => (route.request().url().includes('image.') ? route.abort()
    : route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, ...film(route.request().url()) })));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.goto(address(look));
  // Interroger la page vaut un geste du visiteur pour le navigateur (Playwright
  // évalue avec `userGesture`) : rien ne la touche avant sa tentative de lecture.
  // `touched` s'en sert, à l'inverse, quand le navigateur n'a pas de réglage pour l'accepter.
  if (!touched) await new Promise((resolve) => setTimeout(resolve, 1500));
  await page.locator('[data-memorial-music]').waitFor({ state: 'attached', timeout: 15000 });
  return { context, page, asked, errors };
}
const command = (page) => page.locator('[data-music-command]');
const silence = (page) => page.evaluate(() => localStorage.getItem('heritage:musique'));
/** Les états successifs de la commande, tels qu'ils s'affichent. */
const follow = (page) => page.evaluate(() => {
  window.__etats = [];
  const root = document.querySelector('[data-memorial-music]');
  new MutationObserver(() => { if (window.__etats.at(-1) !== root.dataset.memorialMusic) window.__etats.push(root.dataset.memorialMusic); }).observe(root, { attributes: true, attributeFilter: ['data-memorial-music'] });
});
const player = (page) => page.locator('[data-video-player] video').first();
const videoState = (page) => player(page).evaluate((v) => ({ playing: !v.paused, at: v.currentTime, ended: v.ended, error: v.error?.code ?? null, src: v.currentSrc !== '' }));
async function playVideo(page) {
  await player(page).scrollIntoViewIfNeeded();
  // Le film s'attache à l'approche de la rubrique : on attend qu'il soit prêt, comme le fait un visiteur.
  await page.waitForFunction(() => document.querySelector('[data-video-player] video').currentSrc !== '', null, { timeout: 8000 }).catch(() => info('film pas encore attaché'));
  await page.waitForTimeout(500);
  await player(page).evaluate((v) => v.play());
}

(async () => {
  console.log('-- Lecture automatique refusée par le navigateur --');
  let browser = await open('refused');
  {
    const { context, page, asked, errors } = await visit(browser, LOOK);
    await page.waitForTimeout(1500);
    const first = await song(page);
    const refusedHere = !first.playing;
    info(refusedHere ? 'le navigateur refuse la lecture automatique' : 'ce navigateur d’essai accepte la lecture automatique malgré le réglage');
    check('accès direct au HERO : aucune fenêtre, aucun écran préalable', await page.evaluate(() => document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog]').length === 0 && window.scrollY === 0) && await page.locator('h1').first().isVisible());
    check('aucun lecteur visible, une seule commande', await page.evaluate(() => document.querySelector('[data-memorial-music-place] audio').controls === false && document.querySelectorAll('[data-music-command]').length === 1));
    if (refusedHere) {
      check('elle attend le visiteur, et dit son nom', first.state === 'waiting' && first.label === 'Écouter sa chanson' && await command(page).getAttribute('data-spoken') === '');
      check('un refus du navigateur n’est jamais gardé comme un silence', await silence(page) === null);
      info(`adresses demandées avant tout geste : ${asked.length} ; données audio chargées : ${first.loaded >= 2}`);
    }
    const corner = await command(page).boundingBox();
    check('commande en haut à droite, zone tactile d’au moins 44 px', corner.y < 16 && Math.abs(390 - corner.x - corner.width - 6) < 2 && corner.width >= 44 && corner.height >= 44, [corner.x, corner.y, corner.width, corner.height].map(Math.round).join(','));
    await follow(page);
    await page.evaluate(() => { document.activeElement?.blur?.(); });
    await page.keyboard.press(process.env.E2E_BROWSER === 'webkit' ? 'Alt+Tab' : 'Tab');
    check('premier arrêt du clavier', await page.evaluate(() => document.activeElement?.hasAttribute('data-music-command') === true));
    if (refusedHere) await page.keyboard.press('Enter');
    const on = await until(page, (s) => s.playing && s.at > 0.3);
    check('activation volontaire, au clavier', on.state === 'playing' && on.label === 'Couper la musique' && !on.late);
    if (refusedHere) check('la commande dit « démarrage » avant de dire « lecture »', await page.evaluate(() => window.__etats.join()) === 'starting,playing', await page.evaluate(() => window.__etats.join()));
    await shot(page, 'visiteur-musique-active');
    const before = (await song(page)).at;
    await page.evaluate(async () => { for (let y = 0; y < document.documentElement.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); } });
    const after = await song(page);
    check('elle continue d’une rubrique à l’autre, sans recommencer', after.playing && after.at > before, `${before.toFixed(1)} s puis ${after.at.toFixed(1)} s`);
    await page.evaluate(() => { location.hash = '#cérémonie'; history.pushState(null, '', '#recit'); });
    check('ni une ancre ni un changement d’adresse ne l’interrompent', await moving(page));
    const length = after.length;
    await page.evaluate(() => { const a = document.querySelector('[data-memorial-music-place] audio'); a.currentTime = a.duration - 1.2; });
    const looped = await until(page, (s) => s.playing && s.at < 3 && s.at > 0.2, 6000);
    check('elle reprend en boucle, sans geste', !looped.late && await moving(page), `durée ${length.toFixed(1)} s`);
    await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
    const away = await until(page, (s) => !s.playing);
    await page.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
    const back = await until(page, (s) => s.playing && s.volume === 1, 4000);
    check('onglet caché : elle se tait, puis reprend au même endroit (simulé)', !away.late && !back.late && back.at >= away.at && back.at < away.at + 4);

    await command(page).click();
    const cut = await until(page, (s) => !s.playing);
    check('coupée d’un geste : un silence choisi, dit autrement qu’une attente', cut.state === 'silent' && cut.label === 'Remettre la musique' && await silence(page) === 'silence');
    asked.length = 0;
    await page.reload(); await page.waitForTimeout(1500);
    check('le silence est gardé à la visite suivante, sans invitation', (await song(page)).state === 'silent' && await command(page).getAttribute('data-spoken') === null && asked.length === 0, `${asked.length} demande`);
    await page.goto(address(OTHER)); await page.waitForTimeout(1500);
    check('et pour les autres hommages', (await song(page)).playing === false && asked.length === 0);
    await command(page).click();
    check('jusqu’à ce que le visiteur la redemande', !(await until(page, (s) => s.playing && s.at > 0.2)).late && await silence(page) === null);
    await page.reload(); await new Promise((resolve) => setTimeout(resolve, 1500));
    const reloaded = await song(page);
    check('rechargée en pleine écoute : elle reprend, ou attend un geste, jamais un silence', ['playing', 'waiting'].includes(reloaded.state) && await silence(page) === null, reloaded.state);
    if (reloaded.state === 'waiting') {
      await page.evaluate(() => window.scrollTo(0, 600)); await page.waitForTimeout(300);
      await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
      check('l’invitation ne se répète pas', await command(page).getAttribute('data-spoken') === null);
    }
    check('aucune erreur de page', errors.length === 0, errors.join(' | '));
    await context.close();
  }

  console.log('-- Coordination avec les vidéos --');
  {
    const { context, page, errors } = await visit(browser, SCENE);
    if (!(await song(page)).playing) await command(page).click();
    await until(page, (s) => s.playing && s.at > 1);
    await throughAlbum(page, 'visiteur-album');
    await playVideo(page);
    const held = await until(page, (s) => !s.playing && s.state === 'held', 3000);
    const film1 = await videoState(page);
    check('une vidéo démarre : la musique se tait aussitôt', !held.late && film1.playing, `position gardée ${held.at.toFixed(2)} s`);
    check('sa commande s’efface pendant la vidéo', held.hidden);
    await shot(page, 'visiteur-video');
    await page.waitForTimeout(800);
    check('position conservée, aucune superposition', (await song(page)).at === held.at && (await videoState(page)).playing);
    await page.waitForFunction(() => document.querySelector('[data-video-player] video').ended, null, { timeout: 15000 }).catch(async () => info(`film inachevé : ${JSON.stringify(await player(page).evaluate((v) => ({ at: v.currentTime, paused: v.paused, ready: v.readyState, network: v.networkState, length: v.duration, buffered: v.buffered.length && v.buffered.end(v.buffered.length - 1), hidden: document.hidden })))}`));
    const resumed = await until(page, (s) => s.playing && s.at > held.at, 4000);
    check('fin de la vidéo : elle reprend où elle était, en douceur', !resumed.late && resumed.at < held.at + 1.5, `${held.at.toFixed(2)} s puis ${resumed.at.toFixed(2)} s`);

    await page.locator('[data-video-selector="1"]').first().click().catch(() => {});
    await page.waitForTimeout(600);
    if (!(await videoState(page)).playing) await playVideo(page);
    const second = await until(page, (s) => s.state === 'held', 3000);
    check('deuxième vidéo : même silence', !second.late && !second.playing);
    await page.locator('[data-video-selector="0"]').first().click().catch(() => {});
    await page.waitForTimeout(700);
    const switched = { film: await videoState(page), song: await song(page) };
    check('changement de vidéo : jamais deux sons', !(switched.film.playing && switched.song.playing), `vidéo ${switched.film.playing ? 'en lecture' : 'arrêtée'}, musique ${switched.song.playing ? 'en lecture' : 'en silence'}`);
    if (!switched.film.playing) await playVideo(page);
    await until(page, (s) => s.state === 'held', 3000);
    await player(page).evaluate((v) => v.pause());
    await page.waitForTimeout(900);
    check('vidéo en pause sous les yeux du visiteur : la musique attend', (await song(page)).playing === false);
    await page.evaluate(() => window.scrollTo(0, 0));
    check('il quitte la rubrique : elle reprend', !(await until(page, (s) => s.playing, 4000)).late);

    await playVideo(page);
    await until(page, (s) => s.state === 'held', 3000);
    await page.evaluate(() => window.scrollTo(0, 0));
    const left = await until(page, (s) => s.playing, 5000);
    check('il quitte la rubrique pendant la vidéo : la vidéo s’arrête, la musique reprend', !left.late && !(await videoState(page)).playing);

    await playVideo(page);
    await until(page, (s) => s.state === 'held', 3000);
    await player(page).evaluate((v) => { v.src = 'data:video/webm;base64,AAAA'; v.load(); });
    const broken = await until(page, (s) => s.playing, 5000);
    check('une vidéo en erreur rend la parole à la musique', !broken.late);
    check('aucune erreur de page', errors.length === 0, errors.join(' | '));
    await context.close();
  }
  {
    const { context, page } = await visit(browser, SCENE);
    if (!(await song(page)).playing) await command(page).click();
    await until(page, (s) => s.playing && s.at > 0.5);
    await command(page).click();
    await until(page, (s) => !s.playing);
    await playVideo(page);
    await page.waitForFunction(() => document.querySelector('[data-video-player] video').ended, null, { timeout: 15000 });
    await page.waitForTimeout(1200);
    check('silence choisi : la fin d’une vidéo ne relance rien', (await song(page)).playing === false && (await song(page)).hidden === false);
    await context.close();
  }
  await browser.close();

  console.log('-- Lecture automatique acceptée par le navigateur --');
  browser = await open('allowed');
  {
    const touched = process.env.E2E_BROWSER === 'webkit';
    const { context, page } = await visit(browser, LOOK, { ...PHONE, touched });
    const started = await until(page, (s) => s.playing && s.at > 0.3, 8000);
    if (started.late) info('ce navigateur refuse toujours la lecture automatique : démarrage seul non observable ici');
    else check('elle accompagne dès l’arrivée, sans geste ni fenêtre', started.state === 'playing' && started.label === 'Couper la musique', touched ? 'autorisation donnée par l’outil d’essai' : 'autorisation réglée dans le navigateur');
    await shot(page, 'visiteur-demarrage-automatique');
    await context.close();
  }

  // Un navigateur neuf : une chanson déjà entendue en entier n'est pas redemandée.
  await browser.close();
  browser = await open('refused');
  console.log('-- Adresse expirée au milieu de la chanson --');
  {
    const { context, page, asked } = await visit(browser, state.looks['intemporel-sombre']);
    await fetch('http://127.0.0.1:54321/essai/coupure', { method: 'POST' });
    asked.length = 0;
    await command(page).click();
    const again = await until(page, (s) => s.playing && s.at > 6.5, 20000);
    const addresses = asked.filter((url) => url.endsWith('/musique')).length;
    check('coupure puis adresse expirée : renouvelée, la chanson continue au même endroit', !again.late && again.state === 'playing' && addresses >= 2, `${addresses} adresses, position ${again.at.toFixed(1)} s`);
    await context.close();
  }

  console.log('-- Accessibilité --');
  {
    const { context, page } = await visit(browser, LOOK, { ...PHONE, reducedMotion: 'reduce' });
    await page.addScriptTag({ path: require.resolve('axe-core', { paths: [process.cwd(), `${__dirname}/../../..`] }) });
    const axe = await page.evaluate(async () => (await window.axe.run('[data-memorial-music-place], [data-memorial-ending]')).violations.map((v) => `${v.id} (${v.nodes.length})`));
    check('axe : aucune violation sur la commande ni sur la fin de composition', axe.length === 0, axe.join(', '));
    const report = page.locator('[data-music-report-link]');
    await report.scrollIntoViewIfNeeded();
    const line = await report.boundingBox();
    check('signalement : tout en bas, nommé, atteignable au doigt', line.height >= 44 && await report.innerText() === 'Signaler la musique' && await report.evaluate((e) => e.getBoundingClientRect().bottom + window.scrollY > document.documentElement.scrollHeight - 60));
    check('annoncée : rubrique et bouton nommés', await page.getByRole('region', { name: 'La chanson de sa vie' }).getByRole('button', { name: /Écouter sa chanson|Couper la musique/ }).count() === 1);
    check('mouvement réduit respecté', await command(page).locator('span > span').evaluate((e) => getComputedStyle(e).transitionDuration).then((d) => d === '0s'));
    await context.close();
  }
  await browser.close();
  end();
})().catch((error) => { console.error(error); process.exit(1); });
