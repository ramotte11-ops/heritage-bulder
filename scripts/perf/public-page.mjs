#!/usr/bin/env node
// QG-QUAL-01 — contrôles d'une page publique réelle, en visiteur anonyme et en
// lecture seule : aucune connexion, aucun dépôt, aucun clic.
//
//   node scripts/perf/public-page.mjs capture <dossier> <adresse…>
//   node scripts/perf/public-page.mjs compare <dossier-avant> <dossier-après>
//   node scripts/perf/public-page.mjs rafale  <adresse> [visites=20]
//
// `capture` : téléphone et ordinateur, page entière, plus ce que la page dit d'elle-même.
// `compare` : part des points de l'image qui diffèrent, fichier par fichier.
// `rafale`  : une visite seule, puis N visites dans la même seconde, deux fois.
// Sortie 1 si un contrôle échoue. Les captures montrent la page d'une famille :
// à garder hors du dépôt. Prérequis : Playwright (voir README.md).

import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const [mode, ...args] = process.argv.slice(2);
const SCREENS = { telephone: { width: 390, height: 844 }, ordinateur: { width: 1280, height: 900 } };
let failed = false;
const say = (ok, line) => { failed ||= !ok; console.log(`${ok ? "OK    " : "ECHEC "} ${line}`); };
const launch = () => createRequire(import.meta.url)("playwright").chromium.launch();

async function capture(folder, urls) {
  fs.mkdirSync(folder, { recursive: true });
  const browser = await launch();
  const report = [];
  for (const [n, url] of urls.entries()) {
    for (const [screen, viewport] of Object.entries(SCREENS)) {
      const context = await browser.newContext({ viewport, reducedMotion: "reduce", locale: "fr-FR" });
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
      const response = await page.goto(url, { waitUntil: "load", timeout: 60_000 });
      // Une page qui en ouvre une autre (« / » mène à la connexion) : attendre la dernière.
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
      const lcp = await page.evaluate(() => new Promise((done) => {
        let last = 0;
        new PerformanceObserver((l) => { for (const e of l.getEntries()) last = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
        setTimeout(() => done(Math.round(last)), 1500);
      }));
      // Toute la page est parcourue : les images différées se chargent.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 400) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); }
        scrollTo(0, 0);
      });
      await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
      const seen = await page.evaluate(() => ({
        composition: document.querySelector("[data-hero-composition]")?.getAttribute("data-hero-composition") ?? "universel",
        inscription: document.querySelector("[data-hero-inscription]")?.getAttribute("data-hero-inscription") ?? "sans",
        rubriques: [...document.querySelectorAll("main section, main > section, h2")].filter((e) => e.tagName === "H2").map((e) => e.textContent.trim().slice(0, 40)),
        imagesVides: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.currentSrc).length,
        debord: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }));
      const name = `${n + 1}-${screen}`;
      await page.screenshot({ path: path.join(folder, `${name}.png`), fullPage: true, animations: "disabled" });
      const status = response?.status() ?? 0;
      say(status === 200 && errors.length === 0 && seen.imagesVides === 0 && seen.debord <= 0,
        `${name} | HTTP ${status} | HERO ${lcp} ms | ${seen.composition} (${seen.inscription}) | ${seen.rubriques.length} titres | images vides ${seen.imagesVides} | débord ${seen.debord} px${errors.length ? ` | ${errors[0]}` : ""}`);
      report.push({ name, status, lcp, ...seen, errors });
      await context.close();
    }
  }
  fs.writeFileSync(path.join(folder, "releve.json"), `${JSON.stringify(report, null, 2)}\n`);
  await browser.close();
}

async function compare(before, after) {
  const browser = await launch();
  const page = await browser.newPage();
  const png = (folder, file) => `data:image/png;base64,${fs.readFileSync(path.join(folder, file)).toString("base64")}`;
  for (const file of fs.readdirSync(before).filter((f) => f.endsWith(".png")).sort()) {
    if (!fs.existsSync(path.join(after, file))) { say(false, `${file} | absente après`); continue; }
    const r = await page.evaluate(async ([a, b]) => {
      const load = async (src) => { const i = new Image(); i.src = src; await i.decode(); return i; };
      const [x, y] = [await load(a), await load(b)];
      if (x.width !== y.width || x.height !== y.height) return { size: `${x.width}x${x.height} puis ${y.width}x${y.height}` };
      let changed = 0;
      // Par bandes : une page entière dépasse la surface d'un seul canevas.
      for (let top = 0; top < x.height; top += 2000) {
        const h = Math.min(2000, x.height - top);
        const [p, q] = [x, y].map((image) => {
          const c = new OffscreenCanvas(image.width, h).getContext("2d", { willReadFrequently: true });
          c.drawImage(image, 0, -top);
          return c.getImageData(0, 0, image.width, h).data;
        });
        for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 24) changed++;
      }
      return { part: (100 * changed) / (x.width * x.height) };
    }, [png(before, file), png(after, file)]);
    say(r.size === undefined && r.part < 0.1, `${file} | ${r.size ? `taille ${r.size}` : `${r.part.toFixed(3)} % de points différents`}`);
  }
  await browser.close();
}

async function burst(url, count) {
  const visit = async () => { const t = performance.now(); const r = await fetch(url, { redirect: "manual" }); await r.arrayBuffer(); return { status: r.status, ms: performance.now() - t }; };
  const alone = await visit();
  console.log(`       visite seule : HTTP ${alone.status}, ${Math.round(alone.ms)} ms`);
  for (const round of [1, 2]) {
    const all = await Promise.all(Array.from({ length: count }, visit));
    const ms = all.map((v) => v.ms).sort((a, b) => a - b);
    const p95 = ms[Math.min(ms.length - 1, Math.ceil(ms.length * 0.95) - 1)];
    const good = all.filter((v) => v.status === 200).length;
    say(good === count && p95 <= Math.max(2 * alone.ms, 1500), `rafale ${round} : ${good}/${count} réponses 200 | médiane ${Math.round(ms[ms.length >> 1])} ms | 95 % en ${Math.round(p95)} ms`);
  }
}

if (mode === "capture" && args.length >= 2) await capture(args[0], args.slice(1));
else if (mode === "compare" && args.length === 2) await compare(args[0], args[1]);
else if (mode === "rafale" && args[0]) await burst(args[0], Number(args[1] ?? 20));
else { console.error("Usage : voir l'en-tête du fichier."); process.exit(2); }
process.exit(failed ? 1 : 0);
