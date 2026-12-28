#!/usr/bin/env node
// 13-B.14 — les situations d'une vraie visite, dans Chromium : Album ouvert,
// téléphone tourné, liens renouvelés, contribution retirée, visites
// simultanées, réserve en panne.
//
// Usage : node scripts/perf/contributions/behaviour.mjs <url> [cpu] [situation…]
// `blocage` : la plus longue tâche du fil de la page PENDANT la situation.

import { randomBytes, randomInt } from "node:crypto";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const [base, cpu = "1", ...only] = process.argv.slice(2);
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const DESK = { viewport: { width: 1440, height: 900 } };
const CARDS = "[data-contributions-scene] li[data-contribution]";
const ALBUM = "[data-contributions-album] li[data-contribution]";
const set = (slug, m) => fetch("http://127.0.0.1:54398/__set", { method: "POST", body: JSON.stringify({ slug, skin: "epure", variant: "light", universe: null, ...m }) });
const calls = async () => (await fetch("http://127.0.0.1:54398/__calls")).json();
// Un rapport jamais vu : rien n'est connu d'avance.
const fresh = (w, h) => `${w * 100 + randomInt(1, 99)}:${h * 100}`;
const newSlug = () => randomBytes(8).toString("hex");

const browser = await chromium.launch();
async function open(format, slug, prepare) {
  const context = await browser.newContext({ ...format, locale: "fr-FR" });
  const page = await context.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  await page.addInitScript(() => {
    window.__tasks = [];
    window.__asked = 0;
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (...args) {
      window.__asked++;
      return post.apply(this, args);
    };
    new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__tasks.push([e.startTime, Math.round(e.duration)]))).observe({ type: "longtask", buffered: true });
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(cpu) });
  await prepare?.(page);
  await page.goto(`${base}/hommage/${slug}`, { waitUntil: "domcontentloaded" });
  return page;
}
const count = (page, selector, n) => page.waitForFunction(([s, wanted]) => document.querySelectorAll(s).length === wanted, [selector, n], { timeout: 40_000 });
const texts = (page, selector) => page.$$eval(selector, (all) => all.map((li) => li.getAttribute("data-contribution")));
/** La plus longue tâche pendant `run`, et sa durée jusqu'au résultat. */
async function during(page, run) {
  await page.waitForTimeout(600);
  const from = await page.evaluate(() => performance.now());
  await run();
  const took = (await page.evaluate(() => performance.now())) - from;
  await page.waitForTimeout(400);
  const longest = await page.evaluate((at) => Math.max(0, ...window.__tasks.filter(([t]) => t >= at).map(([, d]) => d)), from);
  return `${Math.round(took)} ms, blocage ${longest} ms`;
}
const mix = (n) => Array.from({ length: n }, (_, i) => (i % 5 === 3 ? "C" : i % 5 === 4 ? "R" : [fresh(3, 4), fresh(4, 3), fresh(16, 9)][i % 3]));

const situations = {
  async album() {
    for (const [name, format] of [["mobile", PHONE], ["desktop", DESK]]) {
      const slug = newSlug();
      await set(slug, { items: mix(30) });
      const page = await open(format, slug);
      await count(page, CARDS, 4);
      const opening = await during(page, async () => {
        await page.getByRole("button", { name: "Voir tous les messages" }).click();
        await page.waitForSelector(ALBUM, { timeout: 40_000 });
      });
      const rest = await during(page, () => count(page, ALBUM, 30));
      console.log(`Album des proches ${name}, 30 contributions : première planche ${opening} ; toutes ${rest} ; erreurs ${page.errors.length}`);
      await page.context().close();
    }
  },
  async galerie() {
    for (const [name, format] of [["mobile", PHONE], ["desktop", DESK]]) {
      const slug = newSlug();
      await set(slug, { skin: "intemporel", items: ["C"], gallery: Array.from({ length: 30 }, (_, i) => [fresh(3, 4), fresh(4, 3), fresh(16, 9)][i % 3]) });
      const page = await open(format, slug);
      const cta = page.getByTestId("cta-7plus");
      await cta.scrollIntoViewIfNeeded({ timeout: 40_000 });
      const opening = await during(page, async () => {
        await cta.evaluate((button) => button.click());
        await page.waitForSelector("[data-memorial-gallery-album] [data-album-status=PASS]", { timeout: 40_000 });
      });
      console.log(`Album de la famille ${name}, 30 photographies : ${opening} ; erreurs ${page.errors.length}`);
      await page.context().close();
    }
  },
  /** Un visiteur qui fait défiler l'hommage dès qu'il apparaît : la plus longue image figée. */
  async defilement() {
    const slug = newSlug();
    await set(slug, { items: Array(4).fill(fresh(4, 3)) });
    const page = await open(PHONE, slug);
    await page.evaluate(() => {
      window.__gaps = [];
      let last = performance.now();
      const frame = (t) => { window.__gaps.push(Math.round(t - last)); last = t; requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
    });
    const cdp = await page.context().newCDPSession(page);
    for (let i = 0; i < 12; i++) await cdp.send("Input.synthesizeScrollGesture", { x: 195, y: 600, yDistance: -500, speed: 1600 });
    await count(page, CARDS, 4);
    const [longest, slow, y] = await page.evaluate(() => [Math.max(...window.__gaps), window.__gaps.filter((g) => g > 50).length, Math.round(scrollY)]);
    console.log(`défilement pendant le chargement : plus longue image figée ${longest} ms, images de plus de 50 ms ${slow}, arrivé à ${y} px ; erreurs ${page.errors.length}`);
    await page.context().close();
  },
  async rotation() {
    const slug = newSlug();
    await set(slug, { items: Array(4).fill(fresh(4, 3)) });
    const page = await open(PHONE, slug);
    await count(page, CARDS, 4);
    const before = await texts(page, CARDS);
    const turned = await during(page, async () => {
      await page.setViewportSize({ width: 1180, height: 820 });
      await page.waitForFunction((s) => document.querySelector("[data-contributions-placements]")?.getAttribute("data-contributions-placements") === "ready" && document.querySelectorAll(s).length === 4, CARDS, { timeout: 40_000 });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await count(page, CARDS, 4);
    console.log(`changement de format : ${turned} ; retour : mêmes cartes ${JSON.stringify(await texts(page, CARDS)) === JSON.stringify(before)} ; erreurs ${page.errors.length}`);
    await page.context().close();
  },
  /** Avec un serveur `:depot-ferme` ou `:depot-muet` : la page et ses cartes arrivent quand même. */
  async panne() {
    const slug = newSlug();
    await set(slug, { items: Array(4).fill(fresh(4, 3)) });
    const page = await open(PHONE, slug);
    await count(page, CARDS, 4);
    const seen = await page.evaluate(() => [performance.getEntriesByName("first-contentful-paint")[0]?.startTime, performance.now(), performance.getEntriesByType("navigation")[0].responseEnd].map(Math.round));
    console.log(`réserve en panne : premier affichage ${seen[0]} ms, cartes ${seen[1]} ms, page reçue en ${seen[2]} ms ; erreurs ${page.errors.length}`);
    await page.context().close();
  },
  // À lancer seule : la durée des liens vaut pour tout le faux Supabase.
  async liens() {
    const slug = newSlug();
    const items = Array(4).fill(fresh(3, 4));
    const before = await calls();
    const since = async (name) => ((await calls())[name] ?? 0) - (before[name] ?? 0);
    // Des liens d'une seconde, et des images demandées plus tard : chacune est refusée, puis renouvelée.
    await set(slug, { items, life: 1 });
    const page = await open(PHONE, slug, (p) => p.route(/object\/sign\/contributions/, async (route) => {
      await new Promise((done) => setTimeout(done, 2_500));
      await route.continue();
    }));
    await count(page, CARDS, 4);
    await set(slug, { items, life: 300 });
    const placed = () => page.$$eval(CARDS, (all) => all.map((e) => { const r = e.getBoundingClientRect(); return `${r.x.toFixed(1)} ${(r.y + scrollY).toFixed(1)} ${r.width.toFixed(1)}`; }).join("|"));
    const where = await placed();
    const asked = await page.evaluate(() => window.__asked);
    const renewed = await during(page, async () => {
      await page.locator(CARDS).first().scrollIntoViewIfNeeded();
      await page.waitForFunction((s) => [...document.querySelectorAll(`${s} img`)].filter((img) => img.complete && img.naturalWidth > 1).length === 4, CARDS, { timeout: 40_000 });
    });
    console.log(`liens renouvelés : ${await since("image refusée")} images refusées, ${await since("read_public_contributions_by_ids_v1")} renouvellement(s), toutes affichées, ${renewed} ; positions inchangées ${where === (await placed())} ; nouvelles demandes au moteur ${(await page.evaluate(() => window.__asked)) - asked} ; erreurs ${page.errors.length}`);
    await page.context().close();
  },
  async retrait() {
    const slug = newSlug();
    // Chaque contribution a sa propre forme : son rapport la reconnaît dans la page.
    const items = [fresh(3, 4), "C", fresh(4, 3), fresh(1, 1), fresh(16, 9)];
    await set(slug, { items });
    const shown = (page) => page.$$eval(`${CARDS} img`, (all) => all.map((img) => /(\d+)x(\d+)\/(\d+)\.webp/.exec(img.src)?.[3]).filter(Boolean));
    let page = await open(PHONE, slug);
    await count(page, CARDS, 4);
    await page.waitForTimeout(1_500);
    const [gone] = await shown(page);
    await page.context().close();
    // La famille retire une photographie affichée : la base ne la rend plus.
    await set(slug, { items: items.map((kind, i) => (i === Number(gone) ? null : kind)) });
    page = await open(PHONE, slug);
    await count(page, CARDS, 4);
    const html = await page.content();
    const [w, h] = items[Number(gone)].split(":").map((v) => v * 100);
    console.log(`retrait : photographie n° ${gone} affichée avant ; après : ${html.includes(`${w}x${h}`) ? "ENCORE dans la page" : "absente de toute la page"}, cartes ${await page.locator(CARDS).count()} ; erreurs ${page.errors.length}`);
    await page.context().close();
  },
  async simultanees() {
    const slug = newSlug();
    await set(slug, { items: Array(4).fill(fresh(4, 3)) });
    const from = performance.now();
    const all = await Promise.all(Array.from({ length: 20 }, () => fetch(`${base}/hommage/${slug}`).then(async (r) => [r.status, performance.now() - from, (await r.text()).includes("zIndex")])));
    let after = false;
    for (let i = 0; i < 60 && !after; i++) {
      await new Promise((r) => setTimeout(r, 250));
      after = (await (await fetch(`${base}/hommage/${slug}`)).text()).includes("zIndex");
    }
    console.log(`20 visites simultanées : statuts ${[...new Set(all.map(([s]) => s))]}, la plus lente ${Math.round(Math.max(...all.map(([, t]) => t)))} ms, composition reçue ensuite ${after} (calculs : voir le journal du serveur)`);
  },
};
for (const [name, run] of Object.entries(situations)) if (only.length === 0 || only.includes(name)) await run();
await browser.close();
