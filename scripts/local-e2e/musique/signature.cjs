// La signature HERITAGE au bas de tout hommage, le signalement conditionnel, et deux silences indépendants. Voir README.md.
/* eslint-disable @typescript-eslint/no-require-imports */
const { BASE, check, end, info, login, moving, open, song, sql, state, until } = require('./commun.cjs');

const PHONE = { viewport: { width: 390, height: 844 }, locale: 'fr-FR', reducedMotion: 'reduce' };
const DESK = { ...PHONE, viewport: { width: 1440, height: 900 } };
const SCENE = state.scene;
const command = (page) => page.locator('[data-music-command]');
const memory = (page) => page.evaluate(() => Object.fromEntries(['heritage:musique', 'heritage:musique:apercu'].map((k) => [k.includes('apercu') ? 'aperçu' : 'public', localStorage.getItem(k)])));

async function visit(context, slug) {
  const page = await context.newPage();
  const asked = [], errors = [];
  page.on('request', (r) => { if (/\/musique/.test(r.url())) asked.push(r.url()); });
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.route(/mux\.com/, (route) => route.abort());
  await page.goto(`${BASE}/hommage/${slug}`, { waitUntil: 'load' });
  return { page, asked, errors };
}
/** La fin telle qu'un visiteur la lit : sa place, son texte, ses liens, et ce qui la précède. */
async function ending(page) {
  // Les images arrivent en descendant et la page s'allonge : on descend jusqu'à ce qu'elle ne grandisse plus.
  for (let i = 0, still = 0, last = 0; i < 40 && still < 3; i += 1) {
    const height = await page.evaluate(() => { const h = document.documentElement.scrollHeight; window.scrollTo(0, h); return h; });
    still = height === last ? still + 1 : 0; last = height;
    await page.waitForTimeout(120);
  }
  return page.evaluate(() => {
    const all = [...document.querySelectorAll('[data-memorial-ending]')], e = all[0], main = document.querySelector('main');
    const r = e.getBoundingClientRect(), mark = e.querySelector('p').getBoundingClientRect();
    return {
      count: all.length, text: e.innerText.replace(/\s+/g, ' ').trim(), links: [...e.querySelectorAll('a')].map((a) => a.getAttribute('href')),
      last: main.lastElementChild === e && Math.abs(r.bottom - window.innerHeight) < 2, wide: Math.round(r.width) === document.documentElement.clientWidth,
      centred: Math.abs(mark.left + mark.width / 2 - document.documentElement.clientWidth / 2) < 1.5, seen: mark.top >= 0 && mark.bottom <= window.innerHeight,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth, after: [...document.querySelectorAll('[data-memorial-section]')].at(-1).dataset.memorialSection,
      command: document.querySelector('[data-music-command]') !== null,
    };
  });
}
/** La page sans sa signature : rien d'autre ne doit avoir bougé, ni changé de taille. */
const untouched = (page) => page.evaluate(() => {
  window.scrollTo(0, 0);
  const e = document.querySelector('[data-memorial-ending]'), rest = [...document.body.querySelectorAll('*:not(next-route-announcer)')].filter((n) => !e.contains(n) && !n.contains(e));
  const measure = () => rest.map((n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => v.toFixed(2)).join(); });
  const before = measure(), height = e.getBoundingClientRect().height, total = document.documentElement.scrollHeight;
  e.remove();
  return { elements: rest.length, moved: measure().filter((m, n) => m !== before[n]).length, gap: Math.abs(total - document.documentElement.scrollHeight - height) };
});
const signed = (e) => e.count === 1 && /^HERITAGE Hommage/.test(e.text) && e.last && e.wide && e.centred && e.seen && !e.overflow;

(async () => {
  let browser = await open('refused');
  console.log('-- Tous les hommages, avec et sans musique --');
  const todo = [['sans', state.silent], ['avec', state.looks]].flatMap(([kind, list]) => Object.entries(list).flatMap(([name, { slug }]) => [['téléphone', PHONE], ['ordinateur', DESK]].map((screen) => [kind, name, slug, ...screen])));
  const seen = { sans: [], avec: [] };
  await Promise.all([1, 2, 3, 4].map(async () => {
    for (let next = todo.shift(); next !== undefined; next = todo.shift()) {
      const [kind, name, slug, screen, options] = next;
      const context = await browser.newContext(options);
      const { page, asked, errors } = await visit(context, slug);
      if (kind === 'avec') await command(page).waitFor({ timeout: 8000 });
      seen[kind].push({ where: `${name}, ${screen}`, slug, asked, errors, ...await ending(page), ...await untouched(page) });
      await context.close();
    }
  }));
  const wrong = (list, test) => list.filter((e) => !test(e)).map((e) => e.where).join(' ; ');
  const all = [...seen.sans, ...seen.avec];
  check('la signature clôt chaque hommage : une seule, centrée, tout en bas, sans débordement', all.every(signed), wrong(all, signed) || `${seen.sans.length} vues sans musique dont ${seen.sans.filter((e) => e.where.startsWith('gratuit')).length} d’hommages gratuits, ${seen.avec.length} avec`);
  const same = (e) => e.moved === 0 && e.elements > 100 && e.gap <= 1;
  check('rien d’autre n’a bougé dans la page', all.every(same), wrong(all, same) || `${all.reduce((n, e) => n + e.elements, 0)} éléments mesurés`);
  const quiet = (e) => e.links.length === 0 && e.text === 'HERITAGE Hommage' && !e.command && e.asked.length === 0;
  check('sans musique : ni signalement, ni commande, ni demande de chanson', seen.sans.every(quiet), wrong(seen.sans, quiet));
  const reports = (e) => e.links.length === 1 && e.links[0] === `/hommage/${e.slug}/musique/signaler` && e.text === 'HERITAGE Hommage Signaler la musique' && e.command;
  check('avec musique : un seul lien, le signalement', seen.avec.every(reports), wrong(seen.avec, reports));
  check('aucune erreur de page', all.every((e) => e.errors.length === 0), all.flatMap((e) => e.errors).slice(0, 2).join(' | '));
  info(`dernières rubriques rencontrées : ${[...new Set(all.map((e) => e.after))].join(', ')}`);

  console.log('-- Accessibilité, sur les deux papiers --');
  {
    const context = await browser.newContext(PHONE);
    const found = [];
    for (const name of ['intemporel-clair', 'intemporel-sombre', 'epure', 'intemporel-clair-juif', 'epure-africain', 'gratuit-intemporel-sombre']) {
      const { page } = await visit(context, state.silent[name].slug);
      await page.addScriptTag({ path: require.resolve('axe-core', { paths: [process.cwd(), `${__dirname}/../../..`] }) });
      found.push(...await page.evaluate(async (n) => (await window.axe.run('[data-memorial-ending]')).violations.map((v) => `${n} : ${v.id}`), name));
      await page.close();
    }
    check('axe : aucune violation sur la signature', found.length === 0, found.join(', '));
    await context.close();
  }

  console.log('-- Le signalement suit la musique, la signature demeure --');
  {
    const context = await browser.newContext(PHONE), look = state.looks.epure;
    const now = async () => { const { page } = await visit(context, look.slug); await page.waitForTimeout(600); const e = await ending(page); await page.close(); return e; };
    sql(`insert into memorial_music_moderation (memorial_id, suspended_by) values ('${look.id}','${state.admin.user}') on conflict do nothing`);
    const suspended = await now();
    check('chanson suspendue : plus de signalement ni de commande, la signature reste', signed(suspended) && suspended.links.length === 0 && !suspended.command);
    sql(`delete from memorial_music_moderation where memorial_id='${look.id}'`);
    const back = await now();
    check('suspension levée : le signalement revient', signed(back) && back.links.length === 1 && back.command);
    await context.close();
  }
  await browser.close();

  for (const autoplay of ['refused', 'allowed']) {
    console.log(`-- Deux silences indépendants, lecture automatique ${autoplay === 'allowed' ? 'acceptée' : 'refusée'} --`);
    browser = await open(autoplay);
    const context = await browser.newContext(PHONE);
    context.setDefaultTimeout(20000);
    // Un refus certain, dans les trois moteurs : aucun son avant un vrai toucher sur la page.
    // (`navigator.userActivation` ne convient pas : l'outil d'essai l'active lui-même.)
    if (autoplay === 'refused') await context.addInitScript(() => {
      let touched = false;
      addEventListener('pointerdown', () => { touched = true; }, true);
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function () { return touched ? play.call(this) : Promise.reject(new DOMException('geste attendu', 'NotAllowedError')); };
    });
    const family = await login(context, 'famille.b@example.test');
    await family.route(/mux\.com/, (route) => route.abort());
    await family.goto(`${BASE}/builder/${SCENE.id}`); await family.waitForLoadState('networkidle');
    const preview = async () => { await family.getByRole('button', { name: 'Voir l\'aperçu' }).first().click(); await family.locator('[data-memorial-preview]').waitFor({ timeout: 45000 }); await family.waitForTimeout(700); return until(family, (s) => s.state !== 'starting', 6000); };
    const close = async () => { await family.getByRole('button', { name: 'Retour à la création' }).click(); await family.locator('[data-memorial-preview]').waitFor({ state: 'detached' }); };
    const arrive = async () => { const { page } = await visit(context, SCENE.slug); await command(page).waitFor(); return { page, arrived: await until(page, (s) => s.state !== 'starting', 6000) }; };
    /** Le démarrage naturel : entendue si le navigateur l'accepte, sinon en attente d'un geste. Jamais « silence ». */
    const natural = (s) => s.state === 'playing' || s.state === 'waiting';
    const told = (s) => (s.state === 'playing' ? 'entendue dès l’arrivée' : 'en attente d’un geste');

    const first = await preview();
    if (!first.playing) await command(family).click();
    check('aperçu : la famille écoute sa chanson', !(await until(family, (s) => s.playing && s.at > 0.3)).late);
    const end_ = await family.evaluate(() => { const e = document.querySelector('[data-memorial-preview] [data-memorial-ending]'); return { text: e?.innerText.replace(/\s+/g, ' ').trim(), links: e?.querySelectorAll('a').length }; });
    check('aperçu : même signature que l’hommage publié, rien à signaler', end_.text === 'HERITAGE Hommage' && end_.links === 0);
    await command(family).click();
    await until(family, (s) => s.state === 'silent');
    const cut = await memory(family);
    check('elle coupe le son pour relire : le choix reste à l’aperçu', cut['aperçu'] === 'silence' && cut.public === null);
    await close();

    let { page, arrived } = await arrive();
    check('puis consulte son hommage publié : démarrage naturel, aucun silence hérité', natural(arrived) && (autoplay === 'allowed' || !arrived.playing) && (arrived.playing || await command(page).getAttribute('data-spoken') === ''), told(arrived));
    if (autoplay === 'allowed' && !arrived.playing) info('ce navigateur n’accepte pas la lecture sans geste, même réglé ainsi');
    if (!arrived.playing) await command(page).click();
    check('la chanson publiée s’entend et continue', !(await until(page, (s) => s.playing && s.at > 0.3)).late && await moving(page));
    check('l’écouter n’a pas changé le choix fait dans l’aperçu', (await memory(page))['aperçu'] === 'silence');
    await command(page).click();
    await until(page, (s) => s.state === 'silent');
    await page.reload(); await command(page).waitFor(); await page.waitForTimeout(900);
    check('silence choisi en public : gardé au rechargement, sans invitation', (await song(page)).state === 'silent' && !(await song(page)).playing && await command(page).getAttribute('data-spoken') === null);
    await page.close();

    const again = await preview();
    check('aperçu rouvert : son propre silence est gardé', again.state === 'silent' && !again.playing);
    await command(family).click();
    await until(family, (s) => s.playing && s.at > 0.2);
    const lifted = await memory(family);
    check('le lever dans l’aperçu ne lève pas celui du public', lifted['aperçu'] === null && lifted.public === 'silence');
    await close();
    const third = await preview();
    check('silence en public : l’aperçu garde son démarrage naturel', natural(third), told(third));
    await close();
    ({ page, arrived } = await arrive());
    check('et le public reste silencieux, comme choisi', arrived.state === 'silent' && !arrived.playing);
    await browser.close();
  }
  end();
})().catch((error) => { console.error(error); process.exit(1); });
