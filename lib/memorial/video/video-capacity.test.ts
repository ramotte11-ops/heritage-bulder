import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isVideoFileSizeAdmissible, VIDEO_CAPACITY, VIDEO_DRAFT_STRUCTURAL_MAX, VIDEO_SCENE_SIZE, VIDEO_UPLOAD_TIMEOUT_SECONDS } from "./video-capacity";
import { VIDEO_HOMMAGE_MAX_TOTAL_SECONDS, VIDEO_HOMMAGE_MAX_VIDEOS } from "./video-hommage";

/**
 * 10-B3-C — une seule source de vérité : les réglages SQL. Le miroir
 * TypeScript (Builder, aperçu, offre, messages) doit leur être égal ; toute
 * divergence casse la suite au lieu de tromper une famille.
 */
const MIGRATION = readFileSync(join(process.cwd(), "supabase/migrations/20261205090000_chef10_b3cd_video_settings.sql"), "utf8");

function sqlDefault(column: string): string {
  const match = new RegExp(`add column ${column} \\w+ not null default ([0-9]+)`).exec(MIGRATION);
  if (match === null) throw new Error(`default of ${column} not found`);
  return match[1]!;
}

describe("10-B3-C — capacité vidéo : SQL et TypeScript identiques", () => {
  it("valeurs par défaut de la migration = miroir TypeScript", () => {
    expect(Number(sqlDefault("complete_video_slots"))).toBe(VIDEO_CAPACITY.slots);
    expect(Number(sqlDefault("complete_video_total_ms"))).toBe(VIDEO_CAPACITY.totalMs);
    expect(Number(sqlDefault("video_physical_rows_cap"))).toBe(VIDEO_CAPACITY.physicalResources);
    expect(Number(sqlDefault("video_file_max_bytes"))).toBe(VIDEO_CAPACITY.fileMaxBytes);
    expect(Number(sqlDefault("video_upload_timeout_seconds"))).toBe(VIDEO_UPLOAD_TIMEOUT_SECONDS);
  });

  it("R1 : délai d'envoi de 6 h, dans la plage Mux, distinct du bail de réconciliation", () => {
    expect(VIDEO_UPLOAD_TIMEOUT_SECONDS).toBe(21_600);
    expect(MIGRATION).toContain("video_upload_timeout_seconds between 60 and 604800");
    expect(MIGRATION).toContain("add column video_late_asset_window interval not null default interval '24 hours'");
  });

  it("décisions PO : 6 vidéos, 20 minutes, 18 ressources, 2 Go décimaux", () => {
    expect(VIDEO_CAPACITY).toEqual({ slots: 6, totalMs: 1_200_000, physicalResources: 18, fileMaxBytes: 2_000_000_000 });
    expect(VIDEO_SCENE_SIZE).toBe(3);
  });

  it("le Builder, l'aperçu et les messages lisent le même miroir", () => {
    expect(VIDEO_HOMMAGE_MAX_VIDEOS).toBe(VIDEO_CAPACITY.slots);
    expect(VIDEO_HOMMAGE_MAX_TOTAL_SECONDS * 1000).toBe(VIDEO_CAPACITY.totalMs);
  });

  it("le plafond structurel du brouillon est la borne haute de la contrainte SQL", () => {
    expect(MIGRATION).toContain(`complete_video_slots between 1 and ${VIDEO_DRAFT_STRUCTURAL_MAX}`);
    expect(MIGRATION).toContain("video_physical_rows_cap >= 2 * complete_video_slots");
  });

  it("taille déclarée : entiers positifs jusqu'à 2 000 000 000 octets inclus", () => {
    expect(isVideoFileSizeAdmissible(2_000_000_000)).toBe(true);
    expect(isVideoFileSizeAdmissible(1)).toBe(true);
    for (const bad of [0, -1, 2_000_000_001, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) expect(isVideoFileSizeAdmissible(bad)).toBe(false);
  });
});
