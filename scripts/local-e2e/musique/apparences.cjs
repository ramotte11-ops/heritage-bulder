// La commande devant chaque apparence publiée et chaque taille d'écran : mesures de recouvrement et captures. Voir README.md.
/* eslint-disable @typescript-eslint/no-require-imports */
const { BASE, check, end, open, shot, song, state } = require('./commun.cjs');

const SCREENS = {
  mobile: [390, 844], petit: [320, 568], etroit: [360, 800], iphone: [375, 667], android: [412, 915], grand: [430, 932],
  paysage: [844, 390], tablette: [820, 1180], 'tablette-paysage': [1180, 820], 'petit-ordinateur': [1024, 768],
  portable: [1280, 720], ordinateur: [1440, 900], 'grand-ordinateur': [1920, 1080],
};

/** Textes, images et commandes de l'hommage que la commande recouvre, à l'arrivée. */
const covered = () => {
  const box = document.querySelector('[data-music-command]').getBoundingClientRect();
  const meets = (r) => r.width > 0 && r.height > 0 && r.left < box.right && r.right > box.left && r.top < box.bottom && r.bottom > box.top;
  const visible = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const found = [];
  const root = document.querySelector('main') ?? document.body;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.data.trim() === '' || node.parentElement.closest('[data-memorial-music-place]') || !visible(node.parentElement)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    if ([...range.getClientRects()].some(meets)) found.push(`texte « ${node.data.trim().slice(0, 40)} »`);
  }
  for (const e of document.querySelectorAll('a, button, input, select, textarea')) {
    if (!e.closest('[data-memorial-music-place]') && visible(e) && meets(e.getBoundingClientRect())) found.push(`commande « ${(e.getAttribute('aria-label') ?? e.innerText).trim().slice(0, 40)} »`);
  }
  return { box: [box.left, box.top, box.width, box.height].map(Math.round), found, wide: document.documentElement.scrollWidth > innerWidth };
};

(async () => {
  const browser = await open('refused');
  const todo = Object.entries(state.looks).flatMap(([name, look]) => Object.entries(SCREENS).map(([screen, size]) => ({ name, look, screen, size })));
  const work = async () => {
    for (let next = todo.shift(); next !== undefined; next = todo.shift()) {
      const { name, look, screen, size: [width, height] } = next;
      const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, locale: 'fr-FR' });
      const page = await context.newPage();
      const answer = await page.goto(`${BASE}/hommage/${look.slug}`, { waitUntil: 'networkidle' });
      if (!(await page.locator('[data-music-command]').waitFor({ timeout: 10000 }).then(() => true, () => false))) {
        check(`${name}, ${screen} : rien n’est recouvert à l’arrivée`, false, `commande absente, réponse ${answer.status()}`);
        await context.close();
        continue;
      }
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500);
      const spoken = await page.evaluate(covered);
      check(`${name}, ${screen} : rien n’est recouvert à l’arrivée`, spoken.found.length === 0 && !spoken.wide && !(await song(page)).hidden, `commande ${spoken.box.join(',')}${spoken.found.length === 0 ? '' : ` ; ${spoken.found.join(' ; ')}`}`);
      await shot(page, `apparence-${name}-${screen}`);
      await context.close();
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  await browser.close();
  end();
})().catch((error) => { console.error(error); process.exit(1); });
