#!/usr/bin/env node
// 13-B.14 — la rubrique affichée est-elle LA MÊME qu'avant ? Deux serveurs
// (`serve.mjs`), douze identités, deux formats, 1 à 4 cartes et l'Album :
// le document produit et la position de chaque élément sont comparés.
//
// Usage : node scripts/perf/contributions/identity.mjs <url avant> <url après> [part/parts]

import { createHash } from "node:crypto";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const [before, after, shard = "0/1"] = process.argv.slice(2);
const [part, parts] = shard.split("/").map(Number);
const FORMATS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
const LISTS = [["3:4"], ["C", "4:3"], ["R", "3:4", "16:9"], ["C", "R", "1:1", "4:3"], ["3:4", "3:4", "4:3", "3:4", "C", "R", "16:9", "4:3", "3:4", "1:1", "C", "R"], ["C", "R", "239:100", "3:4"]];

const cases = [];
for (const [skin, variants] of [["intemporel", ["light", "dark"]], ["epure", ["light"]]])
  for (const variant of variants)
    for (const universe of [null, "chretien", "musulman", "juif", "indien", "africain"])
      for (const format of ["desktop", "mobile"])
        LISTS.forEach((items, i) => {
          // Toutes les listes en universel ; deux par univers, en tournant.
          if (universe === null || (i + universe.length + (format === "mobile" ? 1 : 0)) % 3 === 0) cases.push({ skin, variant, universe, format, items });
        });

const read = (selector) => {
  const root = document.querySelector(selector);
  if (!root) return null;
  const html = root.outerHTML.replace(/token=[\w.-]+/g, "token").replace(/_R_\w+_|«\w+»|:r\w+:/g, "id").replace(/localhost(:|%3A)\d+/g, "hôte");
  const at = root.getBoundingClientRect();
  const boxes = [...root.querySelectorAll("*")].map((el) => {
    const r = el.getBoundingClientRect();
    return [r.x - at.x, r.y - at.y, r.width, r.height].map((v) => Math.round(v * 100) / 100).join(" ");
  });
  return { html, boxes: boxes.join("|"), size: `${at.width}x${at.height}`, count: root.querySelectorAll("li[data-contribution]").length };
};

const browser = await chromium.launch();
async function show(base, scenario, slug) {
  const context = await browser.newContext({ ...FORMATS[scenario.format], locale: "fr-FR", reducedMotion: "reduce" });
  const page = await context.newPage();
  await page.goto(`${base}/hommage/${slug}`);
  const wanted = Math.min(4, scenario.items.length);
  await page.waitForFunction((n) => document.querySelectorAll("[data-contributions-scene] li[data-contribution]").length === n, wanted, { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const scene = await page.evaluate(read, "[data-contributions-scene]");
  const page_height = await page.evaluate(() => document.documentElement.scrollHeight);
  let album = null;
  if (scenario.items.length > 4) {
    await page.getByRole("button", { name: "Voir tous les messages" }).click();
    await page.waitForFunction((n) => document.querySelectorAll("[data-contributions-album] li[data-contribution]").length === n, scenario.items.length, { timeout: 60_000 });
    await page.waitForTimeout(400);
    album = await page.evaluate(read, "[data-contributions-album]");
  }
  await context.close();
  return { scene, album, page_height };
}

let same = 0;
const gaps = [];
for (const [i, scenario] of cases.entries()) {
  if (i % parts !== part) continue;
  const slug = createHash("sha256").update(JSON.stringify([scenario.skin, scenario.variant, scenario.universe, scenario.items])).digest("hex").slice(0, 16);
  await fetch("http://127.0.0.1:54398/__set", { method: "POST", body: JSON.stringify({ slug, ...scenario }) });
  const [a, b] = await Promise.all([show(before, scenario, slug), show(after, scenario, slug)]);
  const differ = [];
  for (const part of ["scene", "album"]) for (const field of ["html", "boxes", "size", "count"]) if (a[part]?.[field] !== b[part]?.[field]) differ.push(`${part}.${field}`);
  if (a.page_height !== b.page_height) differ.push(`hauteur ${a.page_height} → ${b.page_height}`);
  if (differ.length === 0) same++;
  else gaps.push([Object.values(scenario).join(" "), differ.join(", "), a, b]);
}
await browser.close();
console.log(`${same + gaps.length} affichages comparés, ${gaps.length} écart(s)`);
for (const [name, differ, a, b] of gaps.slice(0, 5)) {
  console.log(`  ${name} : ${differ}`);
  const [x, y] = [a.scene.html, b.scene.html];
  const at = [...x].findIndex((c, i) => c !== y[i]);
  if (at >= 0) console.log(`    avant …${x.slice(Math.max(0, at - 60), at + 80)}\n    après …${y.slice(Math.max(0, at - 60), at + 80)}`);
}
process.exitCode = gaps.length ? 1 : 0;
