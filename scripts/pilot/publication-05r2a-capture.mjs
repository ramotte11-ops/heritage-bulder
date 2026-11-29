#!/usr/bin/env node
/**
 * 05-R2-A « La dernière page » — reproduit les rendus de référence du banc
 * `app/pilote/publication-design` (page de développement seulement).
 *
 * Usage :
 *   npx next dev -p 3110                                  # dans un autre terminal
 *   node scripts/pilot/publication-05r2a-capture.mjs [base] [dossier] [échelle]
 *     base     défaut http://localhost:3110
 *     dossier  défaut ./05-r2a-renders
 *     échelle  défaut 2 (rendus de référence : deviceScaleFactor 2)
 *
 * Requiert Playwright et Chromium (préinstallés dans l'environnement de
 * l'équipe ; non déclarés dans package.json, aucune dépendance ajoutée).
 *
 * Produit, en PNG :
 *   {a,b,c,d}-{light,dark}-{desktop,mobile}.png  — compositions à l'ouverture
 *     Desktop 1440 × 900 ; Mobile 390 × 844 ; A est cadrée sur l'invitation,
 *     sous la vraie rubrique Offrandes.
 *   {b,c,d}-{light,dark}-{desktop,mobile}-full.png — compositions entières
 *     (Desktop : fenêtre agrandie à la hauteur de la scène ; Mobile : page entière).
 *   b-state-{start,sending,error,change,verified}-{desktop,mobile}.png — Light.
 *
 * Le badge de développement de Next.js est masqué ; rien d'autre n'est retouché.
 * Les rendus de référence sont ces PNG convertis en JPEG qualité 86 (voir
 * docs/validation/05-r2a-derniere-page/README.md).
 */
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";

const load = createRequire(import.meta.url);
const { chromium } = load("playwright");

const base = process.argv[2] ?? "http://localhost:3110";
const out = process.argv[3] ?? "./05-r2a-renders";
const scale = Number(process.argv[4] ?? "2");
const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

mkdirSync(out, { recursive: true });

async function open(browser, viewport, query) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: scale });
  await page.goto(`${base}/pilote/publication-design?${query}`, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: "nextjs-portal{display:none!important}" });
  await page.waitForTimeout(600);
  return page;
}

async function assertNoHorizontalOverflow(page, name) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  if (overflow) throw new Error(`${name} : débordement horizontal`);
}

const browser = await chromium.launch();
try {
  for (const theme of ["light", "dark"]) {
    for (const screen of ["a", "b", "c", "d"]) {
      for (const device of ["desktop", "mobile"]) {
        const name = `${screen}-${theme}-${device}`;
        const page = await open(browser, device === "desktop" ? DESKTOP : MOBILE, `screen=${screen}&theme=${theme}`);
        if (screen === "a") {
          await page.evaluate(() => {
            const band = document.querySelector('[data-design="invitation"]');
            window.scrollTo(0, window.scrollY + band.getBoundingClientRect().bottom - innerHeight);
          });
          await page.waitForTimeout(400);
          await page.screenshot({ path: `${out}/${name}.png` });
        } else if (device === "mobile") {
          await page.screenshot({ path: `${out}/${name}.png` });
          const height = await page.evaluate(() => document.documentElement.scrollHeight);
          await page.setViewportSize({ width: MOBILE.width, height });
          await page.waitForTimeout(300);
          await page.screenshot({ path: `${out}/${name}-full.png` });
        } else {
          await page.screenshot({ path: `${out}/${name}.png` });
          const needed = await page.evaluate(() => {
            const stage = document.querySelector("[role=dialog]");
            const body = stage.querySelector('[class*="stageBody"]');
            return stage.offsetHeight - body.clientHeight + body.scrollHeight + 64;
          });
          await page.setViewportSize({ width: DESKTOP.width, height: Math.max(DESKTOP.height, needed) });
          await page.waitForTimeout(300);
          await page.screenshot({ path: `${out}/${name}-full.png` });
        }
        await assertNoHorizontalOverflow(page, name);
        await page.close();
        console.log(`ok ${name}`);
      }
    }
  }

  for (const state of ["start", "sending", "error", "change", "verified"]) {
    for (const device of ["desktop", "mobile"]) {
      const name = `b-state-${state}-${device}`;
      const page = await open(browser, device === "desktop" ? DESKTOP : MOBILE, `screen=b&theme=light&state=${state}`);
      await page.screenshot({ path: `${out}/${name}.png` });
      await assertNoHorizontalOverflow(page, name);
      await page.close();
      console.log(`ok ${name}`);
    }
  }
} finally {
  await browser.close();
}
