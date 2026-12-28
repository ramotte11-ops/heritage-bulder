#!/usr/bin/env node
// 13-B.14 — mesure, dans Chromium, ce que la rubrique Contributions coûte à la
// page publique. Serveurs : `serve.mjs`. Playwright doit être disponible pour Node.
//
// Usage : node scripts/perf/contributions/measure.mjs <plan.json> <résultats.jsonl>
// Plan : { cpu, repeat, touch, targets: {nom: url}, scenarios: [{skin, variant, universe, format, items, warm?}] }
//
// `cpu` ralentit le fil de la page (CDP), pas celui du Worker : la durée du
// calcul hors du fil est donc celle du poste, à multiplier pour un téléphone.

import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const [planPath, outPath] = process.argv.slice(2);
const plan = JSON.parse(fs.readFileSync(planPath, "utf8"));
const FORMATS = {
  desktop: { viewport: { width: 1440, height: 900 } },
  mobile: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};

function instrument() {
  const m = { tasks: [], gaps: [], events: [], fcp: 0, lcp: 0, stage: 0, cards: 0, cls: 0 };
  window.__m = m;
  const on = (type, run, more = {}) => {
    try {
      new PerformanceObserver((list) => list.getEntries().forEach(run)).observe({ type, buffered: true, ...more });
    } catch {}
  };
  on("longtask", (e) => m.tasks.push([Math.round(e.startTime), Math.round(e.duration)]));
  on("paint", (e) => e.name === "first-contentful-paint" && (m.fcp = Math.round(e.startTime)));
  on("largest-contentful-paint", (e) => (m.lcp = Math.round(e.startTime)));
  on("layout-shift", (e) => !e.hadRecentInput && (m.cls += e.value));
  on("event", (e) => m.events.push([e.name, Math.round(e.startTime), Math.round(e.duration)]), { durationThreshold: 16 });
  let last = 0;
  const frame = (t) => {
    if (last && t - last > 50) m.gaps.push([Math.round(last), Math.round(t - last)]);
    last = t;
    const scene = document.querySelector("[data-contributions-scene]");
    if (scene && !m.stage) m.stage = Math.round(performance.now());
    if (!m.cards && scene?.querySelector("li[data-contribution]")) m.cards = Math.round(performance.now());
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

async function visit(browser, base, scenario, cpu) {
  const slug = createHash("sha256").update(JSON.stringify([scenario.skin, scenario.variant, scenario.universe, scenario.items])).digest("hex").slice(0, 16);
  await fetch("http://127.0.0.1:54398/__set", { method: "POST", body: JSON.stringify({ slug, skin: scenario.skin, variant: scenario.variant, universe: scenario.universe ?? null, items: scenario.items }) });
  const url = `${base}/hommage/${slug}`;
  if (scenario.warm) {
    // Visite d'un autre proche : le serveur garde la composition après sa réponse.
    for (let i = 0; i < 40 && !(await (await fetch(url)).text()).includes("zIndex"); i++) await new Promise((r) => setTimeout(r, 250));
  }
  const context = await browser.newContext({ ...FORMATS[scenario.format], locale: "fr-FR" });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(instrument);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  await page.goto(url, { waitUntil: "commit" });
  const wanted = Math.min(4, scenario.items.length);
  // `touch: false` pour lire le LCP, que toute interaction arrête.
  // Un visiteur qui touche l'écran pendant le chargement : la réponse la plus lente compte.
  const until = Date.now() + (plan.limit ?? 60_000);
  let shown = 0;
  let settled = 0;
  while (Date.now() < until) {
    if (plan.touch !== false) {
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 5, y: 400, button: "left", clickCount: 1 }).catch(() => undefined);
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 5, y: 400, button: "left", clickCount: 1 }).catch(() => undefined);
    }
    shown = await page.locator("[data-contributions-scene] li[data-contribution]").count();
    if (wanted > 0 ? shown === wanted : await page.locator("[data-contributions-scene]").count()) if (++settled > 6) break;
    await page.waitForTimeout(150);
  }
  const m = await page.evaluate(() => window.__m);
  const workers = page.workers().length;
  const state = await page.evaluate(() => document.querySelector("[data-contributions-placements]")?.getAttribute("data-contributions-placements") ?? null);
  await context.close();
  const sum = (list) => list.reduce((total, [, d]) => total + d, 0);
  return {
    fcp: m.fcp, lcp: m.lcp, stage: m.stage, cards: m.cards, shown, state, workers, cls: Number(m.cls.toFixed(4)),
    longest: Math.max(0, ...m.tasks.map(([, d]) => d)),
    blocking: sum(m.tasks) - 50 * m.tasks.length,
    tasks: m.tasks,
    longestGap: Math.max(0, ...m.gaps.map(([, d]) => d)),
    slowestInput: Math.max(0, ...m.events.map(([, , d]) => d)),
    errors,
  };
}

const browser = await chromium.launch();
for (const scenario of plan.scenarios)
  for (const [target, base] of Object.entries(plan.targets))
    for (let run = 0; run < (plan.repeat ?? 1); run++) {
      const result = await visit(browser, base, { ...scenario, warm: target.includes("connu") }, plan.cpu ?? 1);
      const name = [scenario.skin, scenario.variant, scenario.universe ?? "universel", scenario.format, scenario.items.join(",") || "vide"].join(" ");
      fs.appendFileSync(outPath, `${JSON.stringify({ name, target, cpu: plan.cpu ?? 1, run, ...result })}\n`);
      console.log(`${name.padEnd(46)} ${target.padEnd(14)} FCP ${result.fcp} LCP ${result.lcp} | scène ${result.stage} cartes ${result.cards} (${result.shown}) | plus longue tâche ${result.longest} blocage ${result.blocking} image ${result.longestGap} toucher ${result.slowestInput} | CLS ${result.cls} workers ${result.workers}${result.errors.length ? ` ERREURS ${result.errors[0]}` : ""}`);
    }
await browser.close();
