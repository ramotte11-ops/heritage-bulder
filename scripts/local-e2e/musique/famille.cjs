// Parcours de la famille, puis de l'administration, dans de vrais navigateurs. Voir README.md.
/* eslint-disable @typescript-eslint/no-require-imports */
const { BASE, audio, check, end, info, login, open, shot, song, sql, state, until } = require('./commun.cjs');

const A = state.draftA;
const files = () => sql(`select count(*) from storage.objects where name like '${A}/%/song.mp3'`);
const draftSong = () => sql(`select coalesce(content #>> '{music,trackId}','-') from memorial_drafts where memorial_id='${A}'`);
const publicSong = () => sql(`select coalesce(content #>> '{music,trackId}','-') from memorial_published_snapshots where memorial_id='${A}'`);
const slug = () => sql(`select slug from memorials where id='${A}'`);

/** La page publique pose sa commande après son démarrage : un silence ne se constate qu'ensuite. */
const settle = async (loaded) => { await loaded; await new Promise((resolve) => setTimeout(resolve, 800)); };

(async () => {
  const browser = await open();
  const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'fr-FR' };
  const family = await browser.newContext(phone);
  const page = await login(family, 'famille.a@example.test');
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  const sent = [];
  page.on('request', (request) => { if (/\/musique$/.test(new URL(request.url()).pathname)) sent.push(request.method()); });
  const builder = async () => { await page.goto(`${BASE}/builder/${A}`); await page.waitForLoadState('networkidle'); await page.waitForTimeout(400); };
  const choose = (name) => page.locator('[data-music-add] input').first().setInputFiles(audio(name));
  const keep = () => page.getByRole('button', { name: 'Garder cette chanson', exact: true });
  const box = () => page.locator('[data-music-candidate] input[type=checkbox]');
  const candidate = async (name) => { const from = Date.now(); await choose(name); await page.locator('[data-music-candidate]').waitFor({ timeout: 90000 }); return Date.now() - from; };
  const toStep = async () => {
    await builder();
    if (await page.locator('[data-music-add], [data-music-song]').count()) return;
    await page.getByRole('button', { name: 'Sommaire' }).click();
    const item = page.locator('[data-screen="music"] button');
    if (!(await item.isVisible())) await page.locator('[data-section="music"] h3 button').click();
    await item.click();
    await page.locator('[data-music-add], [data-music-song]').first().waitFor();
  };

  console.log('-- Import : fichiers refusés --');
  await builder();
  check('la rubrique et son texte', await page.getByRole('heading', { name: 'La chanson de sa vie', level: 1 }).isVisible() && await page.getByText('Il est des chansons qui nous rappellent une voix, un sourire, un instant partagé…').isVisible());
  await shot(page, '01-atelier-etape');
  for (const [name, expected] of [['texte.mp3', 'not_audio'], ['photo.mp3', 'not_audio'], ['vide.mp3', 'empty'], ['lourd.wav', 'too_large'], ['bref.wav', 'too_short'], ['muet.wav', 'silent']]) {
    await choose(name);
    await page.locator('[data-music-problem]').waitFor({ timeout: 30000 });
    check(`refusé : ${name}`, await page.locator('[data-music-problem]').getAttribute('data-music-problem') === expected, await page.locator('[data-music-problem]').innerText());
  }
  await shot(page, '02-atelier-refus');

  console.log('-- Import : formats courants --');
  for (const name of ['long.mp3', 'court.flac', 'court.ogg', 'court.opus', 'court.m4a', 'mono22.wav']) {
    await choose(name);
    const from = Date.now();
    const outcome = page.locator('[data-music-candidate], [data-music-problem]').first();
    await outcome.waitFor({ timeout: 90000 });
    const ready = await page.locator('[data-music-candidate]').count() === 1;
    const text = (await outcome.innerText()).split('\n').filter((line) => /Durée|navigateur|chanson est plus/.test(line)).join(' ');
    // Le lecteur AAC manque dans les navigateurs d'essai sans codecs sous licence : constaté, jamais supposé.
    if (ready || name !== 'court.m4a') check(`préparé : ${name}`, ready, `${Date.now() - from} ms ; ${text}`); else info(`${name} : ${text}`);
    if (ready) await page.getByRole('button', { name: 'Ne pas garder cette chanson' }).click();
  }
  check('rien n’est envoyé avant la confirmation', sent.length === 0 && files() === '0');

  console.log('-- Plus de trois minutes, écoute, déclaration --');
  info(`préparation d’un WAV de quatre minutes : ${await candidate('long.wav')} ms`);
  check('trois minutes gardées, et la famille le sait', /Durée : 3 min/.test(await page.locator('[data-music-candidate]').innerText()) && await page.locator('[data-music-truncated]').isVisible());
  check('la case n’est pas cochée d’avance, son texte est exact', !(await box().isChecked()) && await page.getByLabel('Je confirme disposer des droits et autorisations nécessaires pour diffuser cette musique dans cet hommage.').count() === 1);
  await page.locator('[data-music-candidate] [data-music-listen]').click();
  const pressed = Date.now();
  const listened = await page.waitForFunction(() => { const a = document.querySelector('[data-music-candidate] audio'); return !a.paused && a.currentTime > 0.5; }, null, { timeout: 8000 }).then(() => true, () => false);
  check('elle s’écoute avant confirmation', listened, listened ? `une demi-seconde entendue en ${Date.now() - pressed} ms` : await page.evaluate(() => { const a = document.querySelector('[data-music-candidate] audio'); return `pause ${a.paused}, position ${a.currentTime}, état ${a.readyState}, erreur ${a.error?.message ?? 'aucune'}`; }));
  await page.locator('[data-music-candidate] [data-music-listen]').click();
  await shot(page, '03-atelier-ecoute-declaration', { fullPage: true });
  await keep().click();
  check('sans la déclaration, rien n’est gardé', await page.locator('[data-music-problem=declaration]').isVisible() && await box().evaluate((e) => e === document.activeElement) && files() === '0');
  await box().check();
  await keep().click();
  await page.locator('[data-music-saved=kept]').waitFor({ timeout: 30000 });
  const first = draftSong();
  check('gardée dans le brouillon, un seul fichier', first !== '-' && files() === '1');
  check('trois minutes au plus, 128 kbit/s', sql(`select duration_ms <= 180000 and size_bytes <= 2900000 from memorial_music where id='${first}'`) === 't', sql(`select duration_ms || ' ms, ' || size_bytes || ' octets' from memorial_music where id='${first}'`));
  check('la preuve : qui, quel hommage, quel fichier, quand, quel texte', sql(`select count(*) from memorial_music_declarations d join memorial_music m on m.id=d.music_id and m.content_sha256=d.content_sha256 where d.music_id='${first}' and d.auth_user_id='${state.a.user}' and d.memorial_id='${A}' and d.text_version='2027-01' and d.declared_at > now()-interval '5 minutes'`) === '1');
  await shot(page, '04-atelier-gardee');

  console.log('-- Reprise, remplacement, suppression --');
  await toStep();
  check('retrouvée à la reprise', /long/.test(await page.locator('[data-music-song]').innerText()));
  await page.locator('[data-music-song] [data-music-listen]').click();
  await page.waitForTimeout(1500);
  check('réécoutée depuis le serveur', await page.evaluate(() => { const a = document.querySelector('[data-music-song] audio'); return !a.paused && a.currentTime > 0.3 && Math.round(a.duration) === 180; }));
  await candidate('Berceuse du soir.mp3');
  check('un remplacement demande une nouvelle déclaration', !(await box().isChecked()) && draftSong() === first);
  await box().check(); await keep().click();
  await page.locator('[data-music-saved=kept]').waitFor({ timeout: 30000 });
  const second = draftSong();
  await page.waitForTimeout(1500);
  check('remplacée, l’ancien fichier est effacé', second !== first && files() === '1' && sql(`select status from memorial_music where id='${first}'`) === 'deleted');
  check('la nouvelle déclaration est distincte', sql(`select count(*) from memorial_music_declarations where memorial_id='${A}'`) === '2');
  check('durée réelle conservée sous trois minutes', Math.abs(Number(sql(`select duration_ms from memorial_music where id='${second}'`)) - 12000) < 200, sql(`select duration_ms from memorial_music where id='${second}'`));
  await page.getByRole('button', { name: 'Supprimer' }).click();
  await page.getByRole('button', { name: /^Oui/ }).click().catch(() => page.locator('[role=group] button').first().click());
  await page.locator('[data-music-saved=removed]').waitFor({ timeout: 15000 });
  await page.waitForTimeout(1200);
  check('supprimée sans obstacle, fichier effacé', draftSong() === '-' && files() === '0');
  await candidate('Berceuse du soir.mp3'); await box().check(); await keep().click();
  await page.locator('[data-music-saved=kept]').waitFor({ timeout: 30000 });
  const prepared = draftSong();

  console.log('-- Isolation entre familles --');
  const visitor = await browser.newContext(phone);
  const other = await browser.newContext(phone);
  await login(other, 'famille.b@example.test');
  for (const [who, context] of [['une autre famille', other], ['un visiteur', visitor]]) {
    const url = `${BASE}/builder/${A}/musique`;
    const answers = [await context.request.get(url, { maxRedirects: 0 }), await context.request.post(url, { headers: { 'content-type': 'audio/mpeg' }, data: Buffer.from('x') }), await context.request.delete(url)].map((r) => r.status());
    check(`${who} ne lit, n’envoie ni n’efface rien`, answers.join() === '404,404,404' && files() === '1', answers.join());
  }
  const stored = sql(`select storage_path from memorial_music where id='${prepared}'`);
  const direct = await visitor.request.get(`http://127.0.0.1:54321/storage/v1/object/public/memorial-media/${stored}`);
  check('le fichier n’a aucune adresse publique', direct.status() >= 400, String(direct.status()));

  console.log('-- Publication gratuite, sans musique --');
  await page.getByRole('button', { name: 'Continuer' }).click();
  await page.getByRole('button', { name: 'Publier mon hommage' }).click();
  const confirmPublication = page.getByRole('button', { name: 'Confirmer la publication' });
  await confirmPublication.waitFor({ timeout: 30000 });
  check('le récapitulatif dit que la chanson reste privée', /RESTE PRIVÉ\s+La chanson de sa vie/i.test(await page.locator('body').innerText()));
  await page.getByText('La musique accompagne l\'Hommage Premium.').last().scrollIntoViewIfNeeded().catch(() => {});
  await shot(page, '05-recapitulatif-gratuit');
  await confirmPublication.click();
  await page.getByText('Votre hommage est en ligne').waitFor({ timeout: 45000 });
  const address = `${BASE}/hommage/${slug()}`;
  const guest = await visitor.newPage();
  await settle(guest.goto(address, { waitUntil: 'networkidle' }));
  check('hommage gratuit en ligne, sans musique ni commande', await guest.locator('h1').first().isVisible() && await song(guest) === null && publicSong() === '-' && (await visitor.request.get(`${address}/musique`, { maxRedirects: 0 })).status() === 404);
  check('la préparation est gardée', draftSong() === prepared && files() === '1');
  await shot(guest, '06-hommage-gratuit-sans-musique');

  console.log('-- Conversion Premium, puis confirmation de la famille --');
  check('conversion par le moteur existant', sql(`select outcome from upgrade_memorial_access_v1('${A}','${state.a.owner}','direct_payment','essai-musique')`) === 'upgraded');
  await settle(guest.reload({ waitUntil: 'networkidle' }));
  check('la conversion seule ne change rien en public', await song(guest) === null);
  const republish = async () => {
    await builder();
    await page.getByRole('button', { name: 'Publier mes modifications' }).click();
    await page.getByRole('button', { name: /Publier|Confirmer/ }).last().waitFor({ timeout: 30000 });
    return page.getByRole('button', { name: /^(Publier|Confirmer)/ }).last();
  };
  const go = await republish();
  await page.waitForTimeout(900);
  await shot(page, '07-publication-des-modifications');
  await go.click();
  await page.waitForTimeout(4000);
  check('confirmée : la chanson préparée est publiée', publicSong() === prepared, `${publicSong()} ; ${page.url()}`);
  await settle(guest.goto(address, { waitUntil: 'networkidle' }));
  check('le visiteur a sa commande', (await until(guest, (s) => !s.hidden)).label === 'Écouter sa chanson');
  await guest.locator('[data-music-command]').click();
  check('et entend la chanson', (await until(guest, (s) => s.playing && s.at > 0.3)).state === 'playing');

  console.log('-- L’atelier ne change jamais l’hommage avant confirmation --');
  await toStep();
  check('la famille est prévenue', await page.locator('[data-music-published]').isVisible());
  await candidate('court.flac'); await box().check(); await keep().click();
  await page.locator('[data-music-saved=kept]').waitFor({ timeout: 30000 });
  await page.waitForTimeout(1200);
  const third = draftSong();
  const heard = await (await visitor.request.get(`${address}/musique`, { maxRedirects: 0 })).headers().location;
  check('en public, toujours la chanson publiée', third !== prepared && publicSong() === prepared && heard.includes(prepared) && files() === '2');
  await (await republish()).click();
  await page.waitForTimeout(4000);
  check('republiée : la nouvelle chanson', publicSong() === third && (await (await visitor.request.get(`${address}/musique`, { maxRedirects: 0 })).headers().location).includes(third));

  console.log('-- Signalement et administration --');
  await settle(guest.goto(address, { waitUntil: 'networkidle' }));
  await guest.locator('[data-music-report-link]').click();
  await guest.locator('[data-music-report=form]').waitFor();
  await shot(guest, '08-signalement');
  await guest.getByLabel(/droits/i).first().check();
  await guest.locator('textarea').fill('Je suis l’auteur de cette chanson.');
  await guest.locator('input[type=email]').fill('auteur@example.test');
  await guest.getByRole('button', { name: /Envoyer|Transmettre|Signaler/ }).click();
  await guest.locator('[data-music-report=recorded]').waitFor({ timeout: 15000 });
  check('signalement enregistré', sql(`select reason || '|' || contact from memorial_music_reports where memorial_id='${A}'`) === 'rights|auteur@example.test');
  check('l’administration est fermée aux familles', (await family.request.get(`${BASE}/admin/musique`)).status() === 404);
  const office = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, locale: 'fr-FR' });
  const desk = await login(office, 'administration@example.test');
  await desk.goto(`${BASE}/admin/musique`);
  const card = desk.locator(`[data-music-memorial="${A}"]`);
  check('l’hommage signalé vient en premier, avec sa déclaration', await desk.locator('[data-music-memorial]').first().getAttribute('data-music-memorial') === A && await card.locator('[data-music-declaration]').first().innerText().then((t) => t.includes(state.a.user) && t.includes('2027-01')));
  await shot(desk, '09-administration', { fullPage: false });
  const act = async (summary, confirm) => {
    await card.getByText(summary, { exact: true }).first().click();
    await card.getByRole('button', { name: confirm, exact: true }).first().click();
    await desk.waitForTimeout(1800);
  };
  await act('Suspendre la musique', 'Suspendre maintenant');
  await settle(guest.goto(address, { waitUntil: 'networkidle' }));
  check('suspendue : silence, l’hommage reste en ligne', await song(guest) === null && await guest.locator('h1').first().isVisible() && (await visitor.request.get(`${address}/musique`, { maxRedirects: 0 })).status() === 404);
  await toStep();
  check('la famille est informée de la suspension', await page.locator('[data-music-suspended]').isVisible());
  await shot(page, '10-atelier-suspendue');
  await candidate('court.ogg'); await box().check(); await keep().click();
  await page.locator('[data-music-saved=kept]').waitFor({ timeout: 30000 });
  const fourth = draftSong();
  await (await republish()).click();
  await page.waitForTimeout(4000);
  await settle(guest.reload({ waitUntil: 'networkidle' }));
  check('republier ne réactive rien', publicSong() === fourth && await song(guest) === null && (await visitor.request.get(`${address}/musique`, { maxRedirects: 0 })).status() === 404);
  await desk.reload();
  await act('Remettre la musique', 'Remettre maintenant');
  await settle(guest.reload({ waitUntil: 'networkidle' }));
  check('remise par l’administration seule', (await song(guest)) !== null);
  const counted = Number(sql(`select issued from memorial_music_traffic where memorial_id='${A}'`));
  const status = async () => (await visitor.request.get(`${address}/musique`, { maxRedirects: 0 })).status();
  check('chaque adresse délivrée compte une écoute, un refus n’en compte aucune', await status() === 302 && Number(sql(`select issued from memorial_music_traffic where memorial_id='${A}'`)) === counted + 1);
  sql(`update memorial_music_limits set daily_watch = ${counted + 2}, daily_max = ${counted + 2}`);
  await status();
  await settle(guest.reload({ waitUntil: 'networkidle' }));
  await desk.reload();
  check('plafond du jour atteint : silence, hommage en ligne, l’administration le voit', await status() === 404 && await song(guest) === null && await guest.locator('h1').first().isVisible() && /plafond du jour atteint/.test(await card.innerText()), await desk.locator('[data-music-month]').innerText());
  await shot(desk, '10b-administration-plafond', { fullPage: false });
  await desk.goto(`${BASE}/admin/notifications`);
  check('et il est prévenu', await desk.getByRole('heading', { name: /Musique au silence jusqu/ }).first().waitFor({ timeout: 10000 }).then(() => true, () => false));
  sql('update memorial_music_limits set daily_watch = 500, daily_max = 5000');
  await settle(guest.reload({ waitUntil: 'networkidle' }));
  check('plafond relevé : la chanson revient', await status() === 302 && await song(guest) !== null);
  await desk.goto(`${BASE}/admin/musique`);
  await act('Retirer ce fichier', 'Retirer définitivement');
  await settle(guest.reload({ waitUntil: 'networkidle' }));
  check('retirée : silence, fichier effacé, hommage en ligne', await song(guest) === null && await guest.locator('h1').first().isVisible() && files() === '0', `fichiers restants : ${files()}`);
  await desk.reload();
  await act('Clore les signalements', 'Clore');
  check('chaque intervention est tracée', sql(`select string_agg(action, ',' order by created_at) from admin_audit_events where target_type='memorial_music' and target_id='${A}' and admin_auth_user_id='${state.admin.user}'`) === 'music.suspended,music.resumed,music.withdrawn,music.reports_closed');
  await desk.reload();
  await card.getByText('Historique').click();
  await shot(desk, '11-administration-historique', { fullPage: false });
  await toStep();
  check('la famille le voit, et peut supprimer ou choisir une autre chanson', /retirée/i.test(await page.locator('[data-music-song]').innerText()) && await page.locator('[data-music-add]').count() === 1);
  await shot(page, '12-atelier-retiree');
  check('aucune erreur de page', errors.length === 0, errors.join(' | '));
  await browser.close();
  end();
})().catch((error) => { console.error(error); process.exit(1); });
