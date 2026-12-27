import { describe, expect, it, vi } from "vitest";
import { createPlacements, type PlacementPort } from "@/lib/memorial/contributions/placement/placement-client";
import { createPlacementEngine, type PlacementRequest } from "@/lib/memorial/contributions/placement/placement-engine";
import { albumFixture } from "./album-pilot-fixtures";
import { layoutAlbum } from "./album-layout";
import { solveAlbumMobileGeometry } from "./album-mobile-layout";
import { bindFamilyAlbum, familyAlbumKey, solveFamilyAlbum } from "./family-album";

/** 13-B.14 — l'Album de la famille hors du fil de la page : la même géométrie, à un aller-retour de Worker près. */
const plain = (album: { groups: readonly { stats: object }[] }) => JSON.parse(JSON.stringify({ ...album, groups: album.groups.map((g) => ({ ...g, stats: null })) })) as unknown;
/** Ce qui traverse un Worker est copié. */
const cloned: (sent: PlacementRequest[]) => PlacementPort = (sent) => (reply) => {
  const engine = createPlacementEngine((r) => reply(structuredClone(r)), { sliceMs: Infinity, defer: (run) => run() });
  return { send: (request) => (sent.push(request), engine.receive(structuredClone(request))), close: () => undefined };
};

describe("géométrie de l'Album de la famille", () => {
  it.each([7, 11, 20, 30])("%i photographies, Desktop et Mobile : identique au calcul direct", (count) => {
    const media = albumFixture(count, "natural-mix", "none").map(({ mediaId, width, height }, i) => ({ mediaId: `${mediaId}-${i}`, width, height, caption: null }));
    const sent: PlacementRequest[] = [];
    const placements = createPlacements(cloned(sent));
    for (const format of ["desktop", "mobile"] as const) {
      const key = familyAlbumKey(format, media);
      placements.requestAlbum(key, format, media);
      const album = placements.getAlbum(key, format);
      if (!album || album === "failed") throw new Error("pas de géométrie");
      expect(plain(bindFamilyAlbum(album, media.map((m) => m.mediaId)))).toEqual(plain(format === "desktop" ? layoutAlbum(media, null) : solveAlbumMobileGeometry(media)));
    }
    // Seules des dimensions sortent de la page, et une seule fois.
    expect(JSON.stringify(sent)).not.toContain("mediaId");
    placements.requestAlbum(familyAlbumKey("mobile", media), "mobile", media);
    expect(sent).toHaveLength(2);
  });

  it("la clé ne dépend que des dimensions et du format", () => {
    const a = [{ mediaId: "a", src: "https://un", width: 300, height: 400 }];
    expect(familyAlbumKey("mobile", a)).toBe(familyAlbumKey("mobile", [{ width: 300, height: 400 }]));
    expect(familyAlbumKey("mobile", a)).not.toBe(familyAlbumKey("desktop", a));
    expect(familyAlbumKey("mobile", a)).not.toBe(familyAlbumKey("mobile", [{ width: 301, height: 400 }]));
  });

  it("une demande abandonnée n'est jamais livrée", () => {
    const later: (() => void)[] = [];
    const placements = createPlacements((reply) => ({ send: createPlacementEngine(reply, { sliceMs: 0, defer: (run) => later.push(run) }).receive, close: () => undefined }));
    const heard = vi.fn();
    placements.subscribe(heard);
    placements.requestAlbum("k", "mobile", solveFamilyAlbum("mobile", []) && Array(9).fill({ width: 3, height: 4 }));
    placements.release("k");
    while (later.length) later.shift()!();
    expect(heard).not.toHaveBeenCalled();
    expect(placements.getAlbum("k", "mobile")).toBeUndefined();
  });
});
