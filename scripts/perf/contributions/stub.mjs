#!/usr/bin/env node
// 13-B.14 — faux Supabase LOCAL de la page publique, pour le banc des
// Contributions. Données fictives, aucun secret, aucun appel sortant.
//
//   POST /__set {slug, skin, variant, universe, items, gallery?, life?}  décrit un hommage
//   GET  /__calls                                       appels reçus, par nom
//
// Un item : "C" (condoléance), "R" (récit) ou "3:4" (photographie de ce rapport) ;
// `null` : une contribution retirée, les autres gardent leur identité.
// `gallery` : les rapports des photographies de la Galerie ; `life` : durée des
// liens signés, en secondes (300) ; passée, l'image est refusée.
// Usage : node scripts/perf/contributions/stub.mjs <copie.json> [port]

import fs from "node:fs";
import http from "node:http";
import sharp from "sharp";

const { content, heroMediaId } = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const PORT = Number(process.argv[3] ?? 54398);
const NOW = "2026-12-20T09:00:00.000000+00:00";
const MEMORIAL = "33333333-3333-4333-8333-333333333333";
const memorials = new Map();
const calls = {};
let signatures = 0;

let life = 300;
const token = () => ["e30", Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + life, n: ++signatures })).toString("base64url"), "s"].join(".");
const expired = (url) => JSON.parse(Buffer.from((url.searchParams.get("token") ?? "").split(".")[1] ?? "", "base64url").toString() || '{"exp":0}').exp * 1000 < Date.now();
const galleryId = (i) => `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
const signed = (path) => `/object/sign/${path}?token=${token()}`;
const text = "Son rire, sa patience et ses dimanches au jardin resteront avec nous.";

function row(kind, i) {
  const [w, h] = kind.includes(":") ? kind.split(":").map(Number) : [];
  const id = `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;
  return {
    contribution_id: id,
    message_type: w ? "photo" : kind === "R" ? "testimonial" : "condolence",
    author_name: `Proche ${i + 1}`,
    content: w ? null : text,
    caption: w ? "Un été ensemble" : null,
    published_at: new Date(Date.UTC(2026, 11, 20, 9) - i * 3_600_000).toISOString(),
    media: w ? { media_id: id, storage_path: `contributions/${w * 100}x${h * 100}/${i}.webp`, width: w * 100, height: h * 100, requires_term_recheck: false } : null,
  };
}

const RPC = {
  read_public_memorial_v1: (m, slug) => [{ memorial_id: MEMORIAL, slug, skin: m.skin, skin_variant: m.variant, artistic_universe: m.universe, language: "fr", access_level: "complet", first_published_at: NOW, published_at: NOW, content: m.gallery ? { ...content, gallery: { items: m.gallery.map((_, i) => ({ mediaId: galleryId(i), caption: null })) } } : content, media: [{ media_id: heroMediaId, purpose: "hero", storage_path: "hero/1600x2000/hero.webp", width: 1600, height: 2000 }, ...(m.gallery ?? []).map((ratio, i) => { const [w, h] = ratio.split(":").map((v) => v * 100); return { media_id: galleryId(i), purpose: "gallery", storage_path: `gallery/${w}x${h}/${i}.webp`, width: w, height: h }; })] }],
  read_public_media_term_v1: () => [{ complete_until: null }],
  read_public_gallery_state_v1: () => [{ version: NOW, complete_until: null }],
  read_public_gallery_variants_v1: () => [],
  read_public_contributions_overview_v1: (m) => {
    const count = (type) => m.rows.filter((r) => r.message_type === type).length;
    return [{ condolences: true, stories: true, photos: true, published_condolences: count("condolence"), published_stories: count("testimonial"), published_photos: count("photo") }];
  },
  read_public_contributions_v2: (m, _slug, p) => {
    const rows = m.rows.filter((r) => !p.p_types || p.p_types.includes(r.message_type));
    const from = p.p_before_id ? rows.findIndex((r) => r.contribution_id === p.p_before_id) + 1 : 0;
    return rows.slice(from, from + p.p_limit);
  },
  read_public_contributions_by_ids_v1: (m, _slug, p) => m.rows.filter((r) => p.p_ids.includes(r.contribution_id)),
};

const images = new Map();
async function image(path) {
  const [, w, h] = /(\d+)x(\d+)/.exec(path) ?? [];
  if (!w) return null;
  const key = `${w}x${h}`;
  if (!images.has(key)) {
    const scale = Math.min(1, 900 / Math.max(+w, +h));
    images.set(key, sharp({ create: { width: Math.round(w * scale), height: Math.round(h * scale), channels: 3, background: { r: 150, g: 140, b: 125 } } }).webp().toBuffer());
  }
  return images.get(key);
}

http
  .createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", async () => {
      const url = new URL(req.url, "http://stub");
      const json = (payload, status = 200) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(payload));
      };
      if (url.pathname === "/__set") {
        const m = JSON.parse(body);
        life = m.life ?? 300;
        memorials.set(m.slug, { ...m, rows: m.items.map((kind, i) => (kind === null ? null : row(kind, i))).filter(Boolean) });
        return json("ok");
      }
      if (url.pathname === "/__calls") return json(calls);
      if (req.method === "GET" && url.pathname.startsWith("/storage/v1/object/sign/")) {
        calls[expired(url) ? "image refusée" : "image"] = (calls[expired(url) ? "image refusée" : "image"] ?? 0) + 1;
        if (expired(url)) return json({ error: "InvalidJWT" }, 400);
        const bytes = await image(url.pathname);
        if (!bytes) return json({}, 404);
        res.writeHead(200, { "content-type": "image/webp", "access-control-allow-origin": "*" });
        return res.end(bytes);
      }
      if (url.pathname.startsWith("/storage/v1/object/sign/")) {
        const rest = url.pathname.slice("/storage/v1/object/sign/".length);
        const { paths } = JSON.parse(body || "{}");
        return json(paths ? paths.map((path) => ({ path, error: null, signedURL: signed(`${rest}/${path}`) })) : { signedURL: signed(rest) });
      }
      const fn = url.pathname.replace("/rest/v1/rpc/", "");
      calls[fn] = (calls[fn] ?? 0) + 1;
      const args = body ? JSON.parse(body) : {};
      const m = memorials.get(args.p_slug);
      return json(m && RPC[fn] ? RPC[fn](m, args.p_slug, args) : []);
    });
  })
  .listen(PORT, "127.0.0.1", () => console.log(`faux Supabase prêt sur http://127.0.0.1:${PORT}`));
