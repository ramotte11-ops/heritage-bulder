#!/usr/bin/env node
/**
 * 05-R2-B — captures du parcours de publication INTÉGRÉ (« La dernière page »)
 * dans le vrai Builder, via le pilote de l'aperçu (développement seulement) :
 * l'aperçu réel du jeu de données de l'Atelier fondateur, la vraie projection
 * de publication et le vrai panneau ; « Confirmer » est simulé (aucune
 * écriture) et renvoie `email_unverified` pour montrer la vérification (B).
 *
 * Usage :
 *   npx next dev -p 3120                                   # dans un autre terminal
 *   node scripts/pilot/publication-05r2b-capture.mjs [base] [dossier] [échelle]
 *
 * Requiert Playwright et Chromium de l'environnement (aucune dépendance ajoutée).
 * Produit a-*, b-*, c-*, d-* (Light/Dark, Desktop 1440 × 900 / Mobile 390 × 844),
 * et b-*, c-*, d-* `-full` (scène entière). Les rendus versionnés sont ces PNG
 * en JPEG qualité 86 (docs/validation/05-r2b-integration).
 */
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";

const load = createRequire(import.meta.url);
const { chromium } = load("playwright");

const base = process.argv[2] ?? "http://localhost:3120";
const out = process.argv[3] ?? "./05-r2b-renders";
const scale = Number(process.argv[4] ?? "2");
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };
mkdirSync(out, { recursive: true });

async function openPreview(browser, viewport, query) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: scale });
  await page.goto(`${base}/pilote/preview?${query}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Voir l'aperçu/ }).first().click();
  await page.waitForSelector("[data-publication-cta]", { timeout: 120_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await page.waitForTimeout(1200);
  return page;
}

async function shootStage(page, name, viewport) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/${name}.png` });
  const needed = await page.evaluate(() => {
    const stage = document.querySelector("[role=dialog]");
    const body = stage.querySelector("#publication-stage-body");
    return stage.offsetHeight - body.clientHeight + body.scrollHeight + (innerWidth > 760 ? 64 : 0);
  });
  await page.setViewportSize({ width: viewport.width, height: Math.max(viewport.height, needed) });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/${name}-full.png` });
  await page.setViewportSize(viewport);
}

const browser = await chromium.launch();
try {
  for (const theme of ["light", "dark"]) {
    for (const [device, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]]) {
      for (const offer of ["avis", "complet"]) {
        const tag = `${theme}-${device}`;
        const page = await openPreview(browser, viewport, `variant=${theme}&videos=1&publish=${offer}&term=active&outcome=email_unverified`);
        if (offer === "avis") {
          await page.evaluate(() => {
            const band = document.querySelector('[data-publication="publishable"]');
            window.scrollTo(0, window.scrollY + band.getBoundingClientRect().bottom - innerHeight);
          });
          await page.waitForTimeout(600);
          await page.screenshot({ path: `${out}/a-${tag}.png` });
        }
        await page.click("[data-publication-cta]");
        await page.waitForSelector("[role=dialog]");
        await shootStage(page, `${offer === "avis" ? "c" : "d"}-${tag}`, viewport);
        if (offer === "avis") {
          await page.click("[data-publication-confirm]");
          await page.waitForSelector("[data-email-verification]", { timeout: 30_000 });
          await shootStage(page, `b-${tag}`, viewport);
        }
        if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) {
          throw new Error(`${offer} ${tag} : débordement horizontal`);
        }
        await page.close();
        console.log(`ok ${offer} ${tag}`);
      }
    }
  }
} finally {
  await browser.close();
}
