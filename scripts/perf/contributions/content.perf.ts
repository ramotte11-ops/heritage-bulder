/**
 * 13-B.14 — la copie publiée du banc des Contributions, construite par les
 * mêmes fixtures que les tests, avec la rubrique ouverte.
 *   PERF_CONTRIBUTIONS_OUT=<fichier> npx vitest run --config scripts/perf/vitest.perf.config.mts scripts/perf/contributions
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { it } from "vitest";
import { commitA15 } from "@/lib/builder/guided-flow/contributions-step";
import { FIXTURE_HERO_MEDIA_ID, fullAnnouncementWithTraditions } from "@/lib/memorial/assembly/test-fixtures";

it.skipIf(!process.env.PERF_CONTRIBUTIONS_OUT)("écrit la copie publiée du banc", () => {
  const out = process.env.PERF_CONTRIBUTIONS_OUT!;
  const done = commitA15(fullAnnouncementWithTraditions(), { condolences: true, stories: true, photos: true });
  if (!done.ok) throw new Error(`copie refusée : ${done.reason}`);
  mkdirSync(dirname(out), { recursive: true });
  // La lecture publique n'accepte que des identifiants UUID.
  const heroMediaId = "55555555-5555-4555-8555-555555555555";
  writeFileSync(out, JSON.stringify({ content: done.content, heroMediaId }).replaceAll(FIXTURE_HERO_MEDIA_ID, heroMediaId));
});
