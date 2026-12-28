// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlacementsProvider } from "@/components/memorial/placements";
import type { AlbumMedia } from "@/lib/memorial/album/album-layout";
import { solveAlbumMobileGeometry } from "@/lib/memorial/album/album-mobile-layout";
import { createPlacements } from "@/lib/memorial/contributions/placement/placement-client";
import { createPlacementEngine, type PlacementReply, type PlacementRequest } from "@/lib/memorial/contributions/placement/placement-engine";
import { useAlbumMedia, useFamilyAlbum } from "./use-family-album";

/** 13-B.14 — l'Album de la famille : une géométrie par suite de dimensions, jamais dans le geste du visiteur. */
const photos = (link: string) => Array.from({ length: 9 }, (_, i) => ({ mediaId: `m${i}`, width: i % 2 ? 1600 : 1200, height: i % 2 ? 1200 : 1600, caption: i === 0 ? "Mimizan" : null, src: `https://storage.test/${i}?${link}` }));
const direct = (media: AlbumMedia[]) => solveAlbumMobileGeometry(media).prints.map((p) => [p.mediaId, p.outer]);

function setup(answer: (request: PlacementRequest, reply: (r: PlacementReply) => void) => void) {
  const sent: PlacementRequest[] = [];
  const placements = createPlacements((reply) => ({ send: (r) => (sent.push(r), answer(r, reply)), close: () => undefined }));
  const wrapper = ({ children }: { children: ReactNode }) => <PlacementsProvider value={placements}>{children}</PlacementsProvider>;
  const hook = renderHook(({ media, wanted }: { media: AlbumMedia[]; wanted: boolean }) => useFamilyAlbum("mobile", useAlbumMedia(media), wanted), { wrapper, initialProps: { media: photos("1"), wanted: false } });
  return { sent, ...hook };
}

beforeEach(() => vi.stubGlobal("Worker", class {}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useFamilyAlbum", () => {
  it("rien n'est calculé avant d'être voulu ; puis une seule demande, même quand les liens sont signés ou renouvelés", () => {
    let reply: () => void = () => undefined;
    const { sent, result, rerender } = setup((request, post) => {
      const engine = createPlacementEngine((r) => (reply = () => post(r)), { sliceMs: Infinity, defer: (run) => run() });
      engine.receive(request);
    });
    expect(sent).toHaveLength(0);
    rerender({ media: photos("1"), wanted: true });
    expect(result.current).toBeNull();
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent)).not.toMatch(/storage|Mimizan|"m0"/);
    act(() => reply());
    const album = result.current!;
    expect(album.prints.map((p) => [p.mediaId, p.outer])).toEqual(direct(photos("1")));
    rerender({ media: photos("2"), wanted: true });
    expect(result.current).toBe(album);
    expect(sent).toHaveLength(1);
  });

  it("moteur en erreur : l'Album est calculé dans la page, jamais perdu", () => {
    const { result, rerender } = setup((request, post) => post({ type: "error", id: request.id }));
    rerender({ media: photos("1"), wanted: true });
    expect(result.current!.prints.map((p) => [p.mediaId, p.outer])).toEqual(direct(photos("1")));
  });

  it("navigateur sans Worker : calcul direct, comme avant", () => {
    vi.unstubAllGlobals();
    const { sent, result, rerender } = setup(() => undefined);
    rerender({ media: photos("1"), wanted: true });
    expect(result.current!.status).toBe("PASS");
    expect(sent).toHaveLength(0);
  });
});
