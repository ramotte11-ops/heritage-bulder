// La commande devant chaque apparence publiée et chaque taille d'écran : mesures de recouvrement et captures. Voir README.md.
/* eslint-disable @typescript-eslint/no-require-imports */
const { BASE, check, end, info, open, shot, song, state } = require('./commun.cjs');

/** `E2E_PART=2/3` : le deuxième tiers des vues, pour répartir la mesure. */
const [PART, PARTS] = (process.env.E2E_PART ?? '1/1').split('/').map(Number);

const SCREENS = {
  mobile: [390, 844], petit: [320, 568], etroit: [360, 800], iphone: [375, 667], android: [412, 915], grand: [430, 932],
  paysage: [844, 390], tablette: [820, 1180], 'tablette-paysage': [1180, 820], 'petit-ordinateur': [1024, 768],
  portable: [1280, 720], ordinateur: [1440, 900], 'grand-ordinateur': [1920, 1080],
};

/**
 * Textes et commandes de l'hommage que recouvre la partie visible de la
 * commande ; et la part du portrait qu'elle touche (en %, photographie
 * réellement peinte à cet endroit).
 */
const covered = () => {
  const box = document.querySelector('[data-music-command] > span').getBoundingClientRect();
  const touch = document.querySelector('[data-music-command]').getBoundingClientRect();
  const meets = (r, b = box) => r.width > 0 && r.height > 0 && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
  // Le titre réservé aux lecteurs d'écran tient dans une boîte d'un pixel : personne ne le voit.
  const spoken = (e) => { for (let p = e; p !== null; p = p.parentElement) if (p.offsetWidth <= 1 && getComputedStyle(p).overflow !== 'visible') return true; return false; };
  const visible = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !spoken(e);
  const found = [];
  const root = document.querySelector('main') ?? document.body;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.data.trim() === '' || node.parentElement.closest('[data-memorial-music-place]') || !visible(node.parentElement)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    if ([...range.getClientRects()].some((r) => meets(r))) found.push(`texte « ${node.data.trim().slice(0, 40)} »`);
  }
  for (const e of document.querySelectorAll('a, button, input, select, textarea')) {
    if (!e.closest('[data-memorial-music-place]') && visible(e) && meets(e.getBoundingClientRect(), touch)) found.push(`commande « ${(e.getAttribute('aria-label') ?? e.innerText).trim().slice(0, 40)} »`);
  }
  const portrait = [...document.querySelectorAll('img')].filter((e) => /memorial-media/.test(e.currentSrc))[0];
  let touched = 0;
  if (portrait !== undefined) {
    // La photographie n'attrape pas toujours le pointeur : le temps de la mesure, elle seule le reçoit.
    const sheet = document.head.appendChild(document.createElement('style'));
    portrait.setAttribute('data-mesure', '');
    sheet.textContent = '* { pointer-events: none !important } [data-mesure] { pointer-events: auto !important }';
    const shown = (x, y) => document.elementFromPoint(x, y) === portrait;
    // Surface en pixels : grille large pour la photographie, fine sous la commande.
    const area = (left, top, right, bottom, step) => {
      let seen = 0;
      for (let x = left + step / 2; x < right; x += step) for (let y = top + step / 2; y < bottom; y += step) if (shown(x, y)) seen += step * step;
      return seen;
    };
    const all = area(0, 0, innerWidth, innerHeight, 16);
    touched = all === 0 ? 0 : Math.round((area(box.left, box.top, box.right, box.bottom, 4) / all) * 1000) / 10;
    portrait.removeAttribute('data-mesure');
    sheet.remove();
  }
  return { box: [box.left, box.top, box.width, box.height].map(Math.round), found, touched, wide: document.documentElement.scrollWidth > innerWidth };
};
const list = (found) => (found.length === 0 ? '' : ` ; ${found.join(' ; ')}`);

(async () => {
  const browser = await open('refused');
  const todo = Object.entries(state.looks).flatMap(([name, look]) => Object.entries(SCREENS).map(([screen, size]) => ({ name, look, screen, size })))
    .filter((_, index) => index % PARTS === PART - 1);
  const views = todo.length, portraits = { invitation: [], repliee: [] };
  const work = async () => {
    for (let next = todo.shift(); next !== undefined; next = todo.shift()) {
      const { name, look, screen, size: [width, height] } = next;
      const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: 'fr-FR', reducedMotion: 'reduce' }); // sans animation : on mesure l'état final
      const page = await context.newPage();
      // Mesure d'affichage : le refus du navigateur est imposé, pour que l'invitation soit toujours là.
      await page.addInitScript(() => { HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('refus', 'NotAllowedError')); });
      const answer = await page.goto(`${BASE}/hommage/${look.slug}`, { waitUntil: 'networkidle' });
      if (!(await page.locator('[data-memorial-music=waiting]').waitFor({ state: 'attached', timeout: 10000 }).then(() => true, () => false))) {
        check(`${name}, ${screen} : rien n’est recouvert à l’arrivée`, false, `commande absente, réponse ${answer.status()}`);
        await context.close();
        continue;
      }
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(450);
      const spoken = await page.evaluate(covered);
      await shot(page, `apparence-${name}-${screen}`);
      // L'invitation a fait son temps : seul reste le haut-parleur.
      await page.locator('[data-music-command]').evaluate((e) => e.removeAttribute('data-spoken'));
      await page.waitForTimeout(600);
      const folded = await page.evaluate(covered);
      const corner = width - folded.box[0] - folded.box[2];
      check(`${name}, ${screen} : rien n’est recouvert à l’arrivée`, spoken.found.length === 0 && folded.found.length === 0 && !spoken.wide && !(await song(page)).hidden && corner === 12 && (width < 352 ? spoken.box[2] === 36 : spoken.box[2] > 120) && folded.box[2] === 36 && folded.box[3] === 36,
        `invitation ${spoken.box.join(',')}${list(spoken.found)} ; repliée ${folded.box.join(',')}${list(folded.found)}`);
      if (spoken.touched > 0) portraits.invitation.push([`${name} ${screen}`, spoken.touched]);
      if (folded.touched > 0) portraits.repliee.push([`${name} ${screen}`, folded.touched]);
      // Épure : la photographie occupe toute la largeur sur téléphone ; ailleurs, la commande seule ne la touche jamais.
      check(`${name}, ${screen} : portrait`, folded.touched <= (name.includes('epure') ? 1.5 : 0) && spoken.touched < 8, `invitation ${spoken.touched} %, repliée ${folded.touched} %`);
      await context.close();
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  await browser.close();
  for (const [when, seen] of Object.entries(portraits)) info(`portrait touché, ${when} : ${seen.length} vues sur ${views}${seen.length === 0 ? '' : `, au plus ${Math.max(...seen.map(([, part]) => part))} %`}`);
  end();
})().catch((error) => { console.error(error); process.exit(1); });
