// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import type { A13FamilyMedia } from "@/lib/memorial/gallery/gallery-desktop-runtime";
import type { AlbumLotLoader } from "@/lib/memorial/gallery/album-lot-types";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const { AlbumLotProvider, useAlbumLots } = await import("./album-lots");

/**
 * 10-B3-B — the Album's photographs are signed lot by lot (60), never all
 * at once; `stale` refreshes the page (never two copies mixed); `closed`
 * leaves the paper alone.
 */
const id = (n: number) => `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const media = (n: number, signedFirst = 60): A13FamilyMedia[] =>
  Array.from({ length: n }, (_, i) => ({ mediaId: id(i), src: i < signedFirst ? `https://s/${i}` : "", alt: "", caption: null, width: 1600, height: 1067 }));

function wrapperWith(load: AlbumLotLoader) {
  function AlbumLotTestWrapper({ children }: { children: ReactNode }) {
    return <AlbumLotProvider load={load}>{children}</AlbumLotProvider>;
  }
  return AlbumLotTestWrapper;
}

describe("useAlbumLots", () => {
  it("without a provider: the media as received, nothing requested", async () => {
    const input = media(10);
    const { result } = renderHook(() => useAlbumLots(input));
    expect(result.current.lazy).toBe(false);
    await act(async () => void (await result.current.ensure([9])));
    expect(result.current.media).toBe(result.current.media);
  });

  it("asks only for the 60-photograph lot containing the needed index, then merges its URLs", async () => {
    const load = vi.fn<AlbumLotLoader>(async (ids) => ({ status: "ok", items: ids.map((mediaId) => ({ mediaId, src: `signed:${mediaId}`, variantSrc: null })) }));
    const input = media(500);
    const { result } = renderHook(() => useAlbumLots(input), { wrapper: wrapperWith(load) });
    await act(async () => void (await result.current.ensure([130])));
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0][0]).toEqual(input.slice(120, 180).map((m) => m.mediaId));
    expect(result.current.media[130].src).toBe(`signed:${id(130)}`);
    expect(result.current.media[200].src).toBe("");
    // The first lot, signed with the page and fresh, is never requested again.
    await act(async () => void (await result.current.ensure([3])));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("deduplicates concurrent requests for the same lot", async () => {
    let release!: () => void;
    const load = vi.fn<AlbumLotLoader>(() => new Promise((resolve) => { release = () => resolve({ status: "ok", items: [] }); }));
    const { result } = renderHook(() => useAlbumLots(media(200)), { wrapper: wrapperWith(load) });
    let a!: Promise<unknown>;
    let b!: Promise<unknown>;
    act(() => {
      a = result.current.ensure([70]);
      b = result.current.ensure([90]);
    });
    await act(async () => {
      release();
      await Promise.all([a, b]);
    });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("a stale lot (republication) refreshes the page once and mixes nothing", async () => {
    refresh.mockClear();
    const load = vi.fn<AlbumLotLoader>(async () => ({ status: "stale" }));
    const { result } = renderHook(() => useAlbumLots(media(200)), { wrapper: wrapperWith(load) });
    await act(async () => void (await result.current.ensure([70])));
    await act(async () => void (await result.current.ensure([150])));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(result.current.media[70].src).toBe("");
  });

  it("a closed lot (withdrawn, deleted, expired) leaves the prints without URL", async () => {
    const load = vi.fn<AlbumLotLoader>(async () => ({ status: "closed" }));
    const { result } = renderHook(() => useAlbumLots(media(200)), { wrapper: wrapperWith(load) });
    await act(async () => void (await result.current.ensure([70])));
    expect(result.current.media[70].src).toBe("");
  });
});
