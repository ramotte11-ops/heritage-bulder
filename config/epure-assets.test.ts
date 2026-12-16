import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEATH_NOTICE_EPURE_PAPER,
  DEATH_NOTICE_EPURE_PRECISIONS,
  DEATH_NOTICE_EPURE_SPRIG_SRC,
} from "./death-notice-epure-tokens";
import { CEREMONY_EPURE_PAPER, CEREMONY_EPURE_PICTOS, CEREMONY_EPURE_SPRIG } from "./ceremony-epure-tokens";
import { RECIT_EPURE_PAPER } from "./recit-de-vie-epure-tokens";
import { TRADITIONS_EPURE_PAPER, TRADITIONS_EPURE_PICTO, TRADITIONS_EPURE_SPRIGS } from "./traditions-epure-tokens";
import { OFFERINGS_EPURE_ASSETS } from "./symbolic-offerings-epure-tokens";
import { CONTRIBUTIONS_EPURE_ASSETS } from "./contributions-epure-v1";
import { GALLERY_EPURE_ASSETS } from "./gallery-epure-v1";
import { VIDEO_EPURE_DESKTOP_BACKGROUND, VIDEO_EPURE_MOBILE_BACKGROUND, VIDEO_EPURE_SPRIG } from "./video-epure-tokens";

/**
 * 13-L4 — every Studio file an Épure editorial rubrique draws is served
 * from public/assets, named `<sha256>-<name>` (13-C06 / 13-C08 packages):
 * the file must exist and its content must still match its name.
 */
function assetPaths(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string") {
    if (value.startsWith("/assets/")) into.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) assetPaths(item, into);
  } else if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) assetPaths(item, into);
  }
  return into;
}

const RUBRIQUES: Record<string, unknown> = {
  deathNotice: [DEATH_NOTICE_EPURE_PAPER, DEATH_NOTICE_EPURE_PRECISIONS, DEATH_NOTICE_EPURE_SPRIG_SRC],
  ceremony: [CEREMONY_EPURE_PAPER, CEREMONY_EPURE_PICTOS, CEREMONY_EPURE_SPRIG],
  story: [RECIT_EPURE_PAPER],
  traditions: [TRADITIONS_EPURE_PAPER, TRADITIONS_EPURE_PICTO, TRADITIONS_EPURE_SPRIGS],
  // 13-L5 (paquet 13-C09).
  video: [VIDEO_EPURE_DESKTOP_BACKGROUND, VIDEO_EPURE_MOBILE_BACKGROUND, VIDEO_EPURE_SPRIG],
  symbolicOfferings: OFFERINGS_EPURE_ASSETS,
  testimonials: CONTRIBUTIONS_EPURE_ASSETS,
  gallery: GALLERY_EPURE_ASSETS,
};

describe("13-L4 — Épure editorial assets", () => {
  for (const [rubrique, tokens] of Object.entries(RUBRIQUES)) {
    it(`${rubrique}: every asset exists and matches its SHA-256 prefix`, () => {
      const paths = [...new Set(assetPaths(tokens))];
      expect(paths.length).toBeGreaterThan(0);
      for (const asset of paths) {
        const file = path.join(process.cwd(), "public", asset);
        expect(existsSync(file), asset).toBe(true);
        const sha = path.basename(asset).split("-")[0];
        expect(sha, asset).toMatch(/^[0-9a-f]{64}$/);
        expect(createHash("sha256").update(readFileSync(file)).digest("hex"), asset).toBe(sha);
      }
    });
  }
});
