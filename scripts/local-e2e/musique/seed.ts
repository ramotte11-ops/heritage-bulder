/**
 * Supabase LOCAL seulement. Deux familles, une administration, le brouillon de
 * la famille A prêt jusqu'à « La chanson de sa vie », et un hommage publié par
 * apparence (collections × ambiances × cultures), chacun avec sa chanson,
 * passée par le moteur réel (`saveSong`) ; puis les mêmes sans musique, et trois
 * hommages gratuits. Voir README.md.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { fullAnnouncementWithTraditions } from "@/lib/memorial/assembly/test-fixtures";
import { QG_RUNTIME_DEMO_MEDIA } from "@/lib/builder/qg-runtime-demo";
import { commitA03 } from "@/lib/builder/guided-flow/death-notice-step";
import { commitA13 } from "@/lib/builder/guided-flow/gallery-step";
import { commitA15 } from "@/lib/builder/guided-flow/contributions-step";
import { commitA16, skipA16 } from "@/lib/builder/guided-flow/video-step";
import { commitA17 } from "@/lib/builder/guided-flow/music-step";
import { saveSong } from "@/lib/memorial/music/server-songs";
import { writeSongReference } from "@/lib/memorial/music/song-content";
import type { MemorialContent } from "@/types/memorial";

const { DB_URL, NEXT_PUBLIC_SUPABASE_URL: URL_, SUPABASE_SERVICE_ROLE_KEY: KEY, E2E_PW, E2E_SONG, E2E_STATE } = process.env as Record<string, string>;
if (!/^http:\/\/127\.0\.0\.1:/.test(URL_ ?? "") || !/@127\.0\.0\.1:/.test(DB_URL ?? "")) throw new Error("refus : pas local");
const client = createClient(URL_, KEY, { auth: { persistSession: false } });
const sql = (query: string) => execFileSync("psql", [DB_URL, "-XAtq", "-v", "ON_ERROR_STOP=1"], { input: query }).toString().trim();
const text = (value: unknown) => `'${(typeof value === "string" ? value : JSON.stringify(value)).replaceAll("'", "''")}'`;
const ok = <T extends { ok: boolean }>(result: T) => { if (!result.ok) throw new Error(JSON.stringify(result)); return (result as unknown as { content: MemorialContent }).content; };

async function account(email: string, admin = false) {
  const { data, error } = await client.auth.admin.createUser({ email, password: E2E_PW, email_confirm: true, app_metadata: admin ? { heritage_role: "admin" } : {} });
  if (error) throw error;
  const user = data.user!.id;
  const owner = sql(`insert into owners (auth_user_id, email) values ('${user}','${email}') returning id;`);
  sql(`insert into owner_email_verifications (owner_id, auth_user_id, email_normalized, method) values ('${owner}','${user}','${email}','email_otp');`);
  return { user, owner };
}

const portrait = await sharp("public/assets/contributions/v1/demo/photo-demo-jardin-portrait.webp").resize(1200, 1600, { fit: "cover" }).webp({ quality: 82 }).toBuffer();
async function photo(memorial: string, owner: string, purpose: "hero" | "gallery") {
  const id = randomUUID(), path = `${memorial}/${id}/original.webp`;
  const { error } = await client.storage.from("memorial-media").upload(path, portrait, { contentType: "image/webp" });
  if (error) throw error;
  sql(`insert into media (id, memorial_id, owner_id, storage_path, media_type, mime_type, size_bytes, width, height, purpose, status) values ('${id}','${memorial}','${owner}','${path}','photo','image/webp',${portrait.length},1200,1600,'${purpose}','ready');`);
  return id;
}

async function memorial(who: { user: string; owner: string }, look: { level: string; skin?: string; variant?: string; universe?: string | null; name?: string; video?: boolean; photos?: number }) {
  let id: string;
  if (look.level === "avis") {
    id = sql(`select memorial_id from create_free_memorial_v1('${who.owner}','${look.skin ?? "intemporel"}','${look.variant ?? "light"}');`);
    sql(`select anchor_free_memorial_v1('${id}','${who.owner}'); update memorials set language='fr', editorial_context='announcement' where id='${id}';`);
  } else {
    const entitlement = sql(`insert into entitlements (access_level, source, offer_id) values ('complet','direct','intemporel') returning id;`);
    id = sql(`insert into memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, artistic_universe) values ('${who.owner}','${entitlement}','person','announcement','${look.skin ?? "intemporel"}','${look.variant ?? "light"}','fr',${look.universe ? `'${look.universe}'` : "null"}) returning id;`);
  }
  const hero = await photo(id, who.owner, "hero");
  let content = JSON.parse(JSON.stringify(fullAnnouncementWithTraditions()).replaceAll(QG_RUNTIME_DEMO_MEDIA.id, hero)) as MemorialContent;
  const items = look.level === "complet" ? await Promise.all(Array.from({ length: look.photos ?? 5 }, () => photo(id, who.owner, "gallery"))) : [];
  content = { ...content, hero: { ...content.hero!, displayName: look.name ?? "Éléonore Vasseur", birth: { precision: "date", date: "1938-03-14" }, death: { precision: "date", date: "2026-09-21" }, shortPhrase: "Dans nos cœurs, toujours" }, ...(items.length ? { gallery: { items: items.map((mediaId) => ({ mediaId })) } } : {}) } as MemorialContent;
  content = ok(commitA15(ok(commitA13(ok(commitA03(content)))), { condolences: true, stories: true, photos: true }));
  content = look.video ? ok(commitA16(content, [{ id: "v-un", title: "Au jardin", durationSeconds: 6 }, { id: "v-deux", title: "Un anniversaire", durationSeconds: 6 }])) : ok(skipA16(content));
  sql(`update memorial_drafts set content=${text(content)} where memorial_id='${id}';`);
  return { id, content };
}

/** Une adresse publique de la forme réelle (hexadécimale), déduite du nom de l'essai. */
const slugOf = (name: string) => createHash("sha256").update(name).digest("hex").slice(0, 12);

async function published(who: { user: string; owner: string }, name: string, look: Parameters<typeof memorial>[1], music = true) {
  const slug = slugOf(name);
  const made = await memorial(who, look);
  let { content } = made, song = "";
  if (music) {
    const saved = await saveSong(client, { memorialId: made.id, ownerId: who.owner, authUserId: who.user, bytes: readFileSync(E2E_SONG), fileName: "La valse du jardin.mp3", declaration: "2027-01", language: "fr" });
    if (saved.status !== "saved") throw new Error(JSON.stringify(saved));
    song = saved.id;
    content = commitA17(writeSongReference(content, song));
  }
  if (look.video) for (const [slot, n] of [["v-un", 1], ["v-deux", 2]]) {
    sql(`insert into memorial_videos (memorial_id, owner_id, draft_video_id, status, verified_duration_ms, mux_asset_id, mux_playback_id, ready_at) values ('${made.id}','${who.owner}','${slot}','ready',6000,'asset-${made.id}-${n}','essai-${slot}',now()-interval '1 hour');`);
  }
  sql(`update memorial_drafts set content=${text(content)} where memorial_id='${made.id}';
    update memorials set slug='${slug}', status='published', first_published_at=now() where id='${made.id}';
    insert into memorial_published_snapshots (memorial_id, content) values ('${made.id}', ${text(content)});`);
  return { id: made.id, slug, song };
}

const a = await account("famille.a@example.test"), b = await account("famille.b@example.test"), admin = await account("administration@example.test", true);
const draftA = await memorial(a, { level: "avis", name: "Élise Martin" });
const draftB = await memorial(b, { level: "avis", name: "Louis Durand" });
// Douze photographies : la Galerie ouvre alors son Album.
const scene = await published(b, "video", { level: "complet", video: true, photos: 12 });
const LONG = "Marie-Antoinette Vandenbroucke-Delacourt";
const universes = ["musulman", "juif", "chretien", "indien", "africain"];
const APPEARANCES: Record<string, object> = {
  "intemporel-clair": {}, "intemporel-sombre": { variant: "dark" }, epure: { skin: "epure" },
  ...Object.fromEntries(universes.flatMap((universe) => [
    [`intemporel-clair-${universe}`, { universe }], [`intemporel-sombre-${universe}`, { universe, variant: "dark" }], [`epure-${universe}`, { skin: "epure", universe }],
  ])),
};
const looks: Record<string, { id: string; slug: string; song: string }> = {}, silent: Record<string, { id: string; slug: string }> = {};
for (const [name, look] of Object.entries({
  ...APPEARANCES, "nom-long-clair": { name: LONG }, "nom-long-sombre": { name: LONG, variant: "dark" }, "nom-long-epure": { name: LONG, skin: "epure" },
})) looks[name] = await published(b, name, { level: "complet", ...look });
// Sans musique : les hommages Premium de chaque apparence, avec vidéos, et un gratuit par composition universelle.
for (const [name, look] of Object.entries(APPEARANCES)) silent[name] = await published(b, `sans-${name}`, { level: "complet", video: true, ...look }, false);
for (const [n, [name, look]] of Object.entries(APPEARANCES).slice(0, 3).entries()) {
  silent[`gratuit-${name}`] = await published(await account(`famille.gratuite${n}@example.test`), `gratuit-${name}`, { level: "avis", ...look }, false);
}
writeFileSync(E2E_STATE, JSON.stringify({ a, b, admin, draftA: draftA.id, draftB: draftB.id, scene, looks, silent }, null, 1));
console.log(Object.keys(looks).length, "apparences publiées,", Object.keys(silent).length, "hommages sans musique");
