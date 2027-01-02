import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
import { readFileSync } from "node:fs";
import path from "node:path";
import { isValidElement, type ReactElement } from "react";

/**
 * QG 016 / M2 — `/hommage/[slug]`. Like the other route tests of this
 * repository, the async Server Component is called directly (Vitest runs
 * in the "node" environment). The loader has its own end-to-end tests
 * (lib/memorial/public/load-public-memorial.test.ts); this file proves the
 * ROUTE: request-time rendering, the service-role client, one neutral 404
 * for every non-ready outcome, the existing MemorialAssembly with no
 * Builder chrome, and noindex.
 */

const { notFound } = vi.hoisted(() => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("next/navigation", () => ({ notFound }));

const { connection } = vi.hoisted(() => ({ connection: vi.fn(async () => undefined) }));
const after = vi.hoisted(() => vi.fn<(task: () => unknown) => void>());
vi.mock("next/server", () => ({ connection, after }));

const { createServiceRoleSupabaseClient } = vi.hoisted(() => ({
  createServiceRoleSupabaseClient: vi.fn(() => ({ fake: "service-role-client" })),
}));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient }));

const { loadPublicMemorial } = vi.hoisted(() => ({ loadPublicMemorial: vi.fn() }));
vi.mock("@/lib/memorial/public/load-public-memorial", () => ({ loadPublicMemorial }));

const { resolvePublicOwnerReturnHref } = vi.hoisted(() => ({ resolvePublicOwnerReturnHref: vi.fn() }));
vi.mock("@/lib/owner/resolve-public-owner-return", () => ({ resolvePublicOwnerReturnHref }));

// The real renderers load next/font at import time, which only works under Next's compiler;
// the route test checks WHICH component is mounted and with WHAT, as app/admin/atelier/preview does.
const { MemorialAssembly } = vi.hoisted(() => ({ MemorialAssembly: function MemorialAssembly() { return null; } }));
const { AlbumLotProvider } = vi.hoisted(() => ({ AlbumLotProvider: function AlbumLotProvider() { return null; } }));
vi.mock("@/components/memorial/gallery/album-lots", () => ({ AlbumLotProvider }));
vi.mock("./album-actions", () => ({ loadPublicAlbumLotAction: vi.fn() }));
// 10-B3-D — « Voir plus de vidéos » : the page's provider and its Server Action.
const { PublicVideoMoreProvider } = vi.hoisted(() => ({ PublicVideoMoreProvider: function PublicVideoMoreProvider() { return null; } }));
vi.mock("@/components/memorial/video/public-video-more", () => ({ PublicVideoMoreProvider }));
const { loadMorePublicVideosAction } = vi.hoisted(() => ({ loadMorePublicVideosAction: vi.fn() }));
vi.mock("./video-actions", () => ({ loadMorePublicVideosAction }));
vi.mock("@/components/memorial/assembly/MemorialAssembly", () => ({ MemorialAssembly }));
const { OwnerReturnLink } = vi.hoisted(() => ({ OwnerReturnLink: function OwnerReturnLink() { return null; } }));
vi.mock("@/components/memorial/navigation/OwnerReturnLink", () => ({ OwnerReturnLink }));

// 07-MUSIQUE — la commande de la musique et la lecture serveur de ses droits.
const { MemorialMusic, readPublicSong } = vi.hoisted(() => ({ MemorialMusic: function MemorialMusic() { return null; }, readPublicSong: vi.fn() }));
vi.mock("@/components/memorial/music/MemorialMusic", () => ({ MemorialMusic }));
const { MemorialEnding } = vi.hoisted(() => ({ MemorialEnding: function MemorialEnding() { return null; } }));
vi.mock("@/components/memorial/ending/MemorialEnding", () => ({ MemorialEnding }));
vi.mock("@/lib/memorial/music/server-songs", () => ({ readPublicSong }));

// QG 016 — Offrandes symboliques : the public host and the page's Server Action.
const { PublicOfferingsProvider } = vi.hoisted(() => ({
  PublicOfferingsProvider: function PublicOfferingsProvider() { return null; },
}));
vi.mock("@/components/memorial/symbolic-offerings/v1/offerings-public", () => ({ PublicOfferingsProvider }));
const { PublicContributionsProvider, loadPublicContributionsInitial } = vi.hoisted(() => ({
  PublicContributionsProvider: function PublicContributionsProvider() { return null; },
  loadPublicContributionsInitial: vi.fn(),
}));
vi.mock("@/components/memorial/contributions/contributions-host", () => ({ PublicContributionsProvider }));
vi.mock("@/lib/memorial/contributions/visitor-contributions", () => ({ loadPublicContributionsInitial }));
vi.mock("@/lib/memorial/contributions/server-contributions", () => ({ createVisitorContributionDeps: () => ({ fake: "visitor-deps" }) }));
const { loadContributions, renewContributionPhotos, openContributionWindow, depositContributionText, beginContributionPhoto, completeContributionPhoto } = vi.hoisted(() => ({
  loadContributions: vi.fn(),
  renewContributionPhotos: vi.fn(),
  openContributionWindow: vi.fn(),
  depositContributionText: vi.fn(),
  beginContributionPhoto: vi.fn(),
  completeContributionPhoto: vi.fn(),
}));
vi.mock("./contribution-actions", () => ({ loadContributions, renewContributionPhotos, openContributionWindow, depositContributionText, beginContributionPhoto, completeContributionPhoto }));
// M8-E6-F — le verrou de publication : fermé en réalité ; chaque test choisit son état.
const readiness = vi.hoisted(() => ({ CONTRIBUTIONS_DEPOSIT_PUBLIC_READY: false }));
vi.mock("@/config/contributions-deposit-readiness", () => readiness);
const { depositSymbolicOffering, signSymbolicOfferingAction } = vi.hoisted(() => ({
  depositSymbolicOffering: vi.fn(),
  signSymbolicOfferingAction: vi.fn(),
}));
vi.mock("./actions", () => ({ depositSymbolicOffering, signSymbolicOfferingAction }));

const { loadPublicVideoVisit } = vi.hoisted(() => ({ loadPublicVideoVisit: vi.fn(async () => ({ playback: {}, deferred: {} })) }));
vi.mock("@/lib/memorial/video/hosting/public-video-playback", () => ({ loadPublicVideoVisit }));
const { default: PublicMemorialPage, metadata } = await import("./page");

const ASSEMBLED = { status: "assembled", skin: "intemporel", language: "fr", skinVariant: "dark", sections: [], archivedSections: [], failures: [] };
const MEMORIAL_ID = "d64ad8ab-0c21-4e16-a0cb-e2e48b28d129";

function ready(assembled: unknown = ASSEMBLED) {
  return { status: "ready", memorialId: MEMORIAL_ID, assembled, albumVersion: "2026-12-01T10:00:00.123456+00:00" };
}

function pageChildren(element: ReactElement) {
  return (element.props as { children: [ReactElement | null, ReactElement] }).children;
}

function ownerReturnOf(element: ReactElement) {
  return pageChildren(element)[0];
}

function offeringsOf(element: ReactElement) {
  return pageChildren(element)[1];
}

function contributionsOf(element: ReactElement) {
  return (offeringsOf(element).props as { children: ReactElement }).children;
}

function call(slug: string) {
  return PublicMemorialPage({ params: Promise.resolve({ slug }) });
}

beforeEach(() => {
  vi.clearAllMocks();
  readiness.CONTRIBUTIONS_DEPOSIT_PUBLIC_READY = true;
  resolvePublicOwnerReturnHref.mockResolvedValue(null);
});

describe("/hommage/[slug]", () => {
  it("renders the published memorial through the existing MemorialAssembly, with the service-role loader", async () => {
    loadPublicMemorial.mockResolvedValue(ready());
    const element = (await call("95bd2601eac8")) as ReactElement<{ lang: string }>;
    expect(connection).toHaveBeenCalledTimes(1);
    expect(loadPublicMemorial).toHaveBeenCalledWith("95bd2601eac8", { client: { fake: "service-role-client" } });
    expect(isValidElement(element)).toBe(true);
    expect(element.type).toBe("main");
    expect(element.props.lang).toBe("fr");
    const host = offeringsOf(element) as ReactElement<{ slug: string; deposit: unknown; children: ReactElement }>;
    expect(host.type).toBe(PublicOfferingsProvider);
    // M8-E3 : l'hôte public des Contributions, entre les Offrandes et l'assemblage.
    const contributions = host.props.children as ReactElement<{ initial: unknown; children: ReactElement }>;
    expect(contributions.type).toBe(PublicContributionsProvider);
    // Aucune rubrique Contributions dans cette copie : rien n'est lu, l'hôte reçoit null.
    expect(contributions.props.initial).toBeNull();
    expect(loadPublicContributionsInitial).not.toHaveBeenCalled();
    // 10-B3-B : les lots suivants de la Galerie, Server Action liée à CE slug et à CETTE version.
    const lots = contributions.props.children as ReactElement<{ load: unknown; children: ReactElement }>;
    expect(lots.type).toBe(AlbumLotProvider);
    expect(typeof lots.props.load).toBe("function");
    // 10-B3-D : « Voir plus de vidéos », Server Action liée à CE slug.
    const more = lots.props.children as ReactElement<{ load: unknown; children: ReactElement }>;
    expect(more.type).toBe(PublicVideoMoreProvider);
    expect(typeof more.props.load).toBe("function");
    const child = more.props.children;
    expect(child.type).toBe(MemorialAssembly);
    expect((child.props as { assembled: unknown }).assembled).toBe(ASSEMBLED);
  });

  it("renders the permanent control only after the private server check grants ownership", async () => {
    loadPublicMemorial.mockResolvedValue(ready());
    resolvePublicOwnerReturnHref.mockResolvedValue(`/owner?hommage=${MEMORIAL_ID}`);

    const element = (await call("95bd2601eac8")) as ReactElement;
    const control = ownerReturnOf(element);

    expect(resolvePublicOwnerReturnHref).toHaveBeenCalledExactlyOnceWith(MEMORIAL_ID);
    expect(control?.type).toBe(OwnerReturnLink);
    expect(control?.props).toMatchObject({
      href: `/owner?hommage=${MEMORIAL_ID}`,
      language: "fr",
      skinVariant: "dark",
    });
  });

  it("leaves no control or reserved wrapper for a visitor, non-owner, expired session, or uncertain check", async () => {
    loadPublicMemorial.mockResolvedValue(ready());
    resolvePublicOwnerReturnHref.mockResolvedValue(null);

    const element = (await call("95bd2601eac8")) as ReactElement;

    expect(ownerReturnOf(element)).toBeNull();
    expect(offeringsOf(element).type).toBe(PublicOfferingsProvider);
  });

  describe("07-MUSIQUE — « La chanson de sa vie » on the public page", () => {
    const after = (element: ReactElement) => (element.props as { children: (ReactElement<Record<string, unknown>> | null)[] }).children.slice(2) as [ReactElement<Record<string, unknown>> | null, ReactElement<Record<string, unknown>>];

    it("no song in the published copy: nothing is read, no command; HERITAGE signs, with nothing to report", async () => {
      loadPublicMemorial.mockResolvedValue(ready());
      const [command, ending] = after(await call("95bd2601eac8"));
      expect(command).toBeNull();
      expect(readPublicSong).not.toHaveBeenCalled();
      expect(ending.type).toBe(MemorialEnding);
      expect(ending.props).toMatchObject({ language: "fr", skin: "intemporel", skinVariant: "dark" });
      expect(ending.props.reportHref).toBeUndefined();
    });

    it("suspended, withdrawn, expired or unreadable: the tribute opens without any command nor report link, still signed", async () => {
      loadPublicMemorial.mockResolvedValue({ ...ready(), hasSong: true });
      readPublicSong.mockResolvedValueOnce(null);
      const element = await call("95bd2601eac8");
      expect(readPublicSong).toHaveBeenCalledWith({ fake: "service-role-client" }, "95bd2601eac8");
      const [command, ending] = after(element);
      expect(command).toBeNull();
      expect(ending.type).toBe(MemorialEnding);
      expect(ending.props.reportHref).toBeUndefined();
      expect(offeringsOf(element).type).toBe(PublicOfferingsProvider);
    });

    it("heard: the browser gets one address of ours, never the file's, and the report link after the tribute", async () => {
      loadPublicMemorial.mockResolvedValue({ ...ready(), hasSong: true });
      readPublicSong.mockResolvedValueOnce({ id: "song-id", storagePath: "private/path/song.mp3" });
      const [command, ending] = after(await call("95bd2601eac8"));
      expect(command!.type).toBe(MemorialMusic);
      expect(command!.props).toEqual({ src: "/hommage/95bd2601eac8/musique", language: "fr", skinVariant: "dark" });
      expect(ending.type).toBe(MemorialEnding);
      expect(ending.props).toMatchObject({ reportHref: "/hommage/95bd2601eac8/musique/signaler", language: "fr", skin: "intemporel", skinVariant: "dark" });
      expect(JSON.stringify([command!.props, ending.props])).not.toMatch(/private|song-id/);
    });

    it("the ending prolongs the section really drawn last: a video rubrique with nothing to play does not count", async () => {
      const rubrique = (sectionId: string, rendererKey: string, props: object = {}) => ({ sectionId, rendererKey, props });
      const sections = [rubrique("hero", "HeroIntemporel"), rubrique("gallery", "GalleryIntemporel"), rubrique("video", "VideoHommageV1Section", { items: [{ id: "v-a", title: null, durationSeconds: 10 }] })];
      const signed = { hlsUrl: "https://stream.mux.com/pb.m3u8?token=t" };
      for (const [playback, last] of [[{}, "gallery"], [{ "v-a": signed }, "video"]] as const) {
        loadPublicMemorial.mockResolvedValue(ready({ ...ASSEMBLED, sections }));
        loadPublicVideoVisit.mockResolvedValueOnce({ playback, deferred: {} });
        expect(after(await call("95bd2601eac8"))[1].props.after).toBe(last);
      }
    });
  });

  describe("VID-08 — « Des instants pour se souvenir » on the public page", () => {
    const videoSection = { sectionId: "video", rendererKey: "VideoHommageV1Section", props: { skinVariant: "dark", language: "fr", items: [{ id: "v-a", title: "Mariage", durationSeconds: 40 }, { id: "v-b", title: null, durationSeconds: 10 }] } };
    const withVideo = { ...ASSEMBLED, sections: [{ sectionId: "testimonials", rendererKey: "ContributionsV1Section", props: {} }, videoSection] };
    type Assembled = { sections: { sectionId: string; props: Record<string, unknown> }[] };
    // <main> → Offrandes → Contributions → Lots de la Galerie (10-B3-B) → Vidéos supplémentaires (10-B3-D) → MemorialAssembly
    const assembledOf = (element: ReactElement) =>
      (contributionsOf(element).props as { children: ReactElement<{ children: ReactElement<{ children: ReactElement<{ assembled: Assembled }> }> }> }).children.props.children.props.children.props.assembled;
    const signed = { hlsUrl: "https://stream.mux.com/pb.m3u8?token=t", posterUrl: "https://image.mux.com/pb/thumbnail.webp?token=t", mp4Url: null, expiresAt: "2026-11-25T14:00:00.000Z", durationSeconds: 39.9 };

    it("no video rubrique in the published copy: nothing is read", async () => {
      loadPublicMemorial.mockResolvedValue(ready());
      await call("slug");
      expect(loadPublicVideoVisit).not.toHaveBeenCalled();
    });

    it("the server signs the visit's videos; the rubrique receives only its own, after the Contributions", async () => {
      loadPublicMemorial.mockResolvedValue(ready(withVideo));
      loadPublicVideoVisit.mockResolvedValueOnce({ playback: { "v-a": signed, "v-other": signed }, deferred: {} });
      const assembled = assembledOf(await call("slug"));
      // 10-B3-D : l'ordre de la copie publiée est transmis, pour ne signer que la présentation principale.
      expect(loadPublicVideoVisit).toHaveBeenCalledWith({ slug: "slug", client: { fake: "service-role-client" }, order: ["v-a", "v-b"] });
      expect(assembled.sections.map((s) => s.sectionId)).toEqual(["testimonials", "video"]);
      expect(assembled.sections[1]!.props.publicPlayback).toEqual({ "v-a": signed });
      expect(assembled.sections[1]!.props.publicDeferred).toBeUndefined();
    });

    it("10-B3-D — videos beyond the main presentation reach the rubrique WITHOUT any address (only their duration)", async () => {
      loadPublicMemorial.mockResolvedValue(ready(withVideo));
      loadPublicVideoVisit.mockResolvedValueOnce({ playback: { "v-a": signed }, deferred: { "v-b": { durationSeconds: 10 }, "v-other": { durationSeconds: 5 } } });
      const props = assembledOf(await call("slug")).sections[1]!.props;
      expect(props.publicPlayback).toEqual({ "v-a": signed });
      expect(props.publicDeferred).toEqual({ "v-b": { durationSeconds: 10 } });
      expect(JSON.stringify(props.publicDeferred)).not.toMatch(/https?:|token/);
    });

    it("free offer, unconfigured hosting, nothing ready or a read error (empty map): the rubrique is not drawn", async () => {
      loadPublicMemorial.mockResolvedValue(ready(withVideo));
      loadPublicVideoVisit.mockResolvedValueOnce({ playback: {}, deferred: {} });
      expect(assembledOf(await call("slug")).sections.map((s) => s.sectionId)).toEqual(["testimonials"]);
    });
  });

  it("M8-E3 — a copy carrying the rubrique reads the visit's real contributions for the public host", async () => {
    const assembled = { ...ASSEMBLED, sections: [...((ASSEMBLED as { sections?: unknown[] }).sections ?? []), { sectionId: "testimonials", rendererKey: "ContributionsV1Section", props: {} }] };
    loadPublicMemorial.mockResolvedValue(ready(assembled));
    const initial = { categories: { condolences: true, stories: true, photos: true }, total: 0, items: [], complete: true, nextCursor: null };
    loadPublicContributionsInitial.mockResolvedValueOnce(initial);
    const element = (await call("95bd2601eac8")) as ReactElement;
    expect(loadPublicContributionsInitial).toHaveBeenCalledWith({ fake: "visitor-deps" }, "95bd2601eac8");
    expect((contributionsOf(element).props as { initial: unknown }).initial).toBe(initial);
    // Les Server Actions de pagination et de renouvellement sont liées au slug validé.
    const host = contributionsOf(element).props as unknown as { loadMore: (c: string) => unknown; renewPhotos: (ids: string[]) => unknown };
    host.loadMore("cursor-1");
    host.renewPhotos(["id-1"]);
    expect(loadContributions).toHaveBeenCalledWith("95bd2601eac8", "cursor-1");
    expect(renewContributionPhotos).toHaveBeenCalledWith("95bd2601eac8", ["id-1"]);
  });

  it("13-B.14 — les placements partent en promesse, sans retenir la page ; le calcul attend la fin de la réponse", async () => {
    after.mockClear();
    const assembled = { ...ASSEMBLED, sections: [{ sectionId: "testimonials", rendererKey: "ContributionsV1Section", props: { skinVariant: "light" } }] };
    loadPublicMemorial.mockResolvedValue(ready(assembled));
    const item = { id: "7f0c", type: "condolence", authorName: "Marie", text: "Pensées", caption: null, publishedAt: "2026-12-01T00:00:00Z", photo: null };
    loadPublicContributionsInitial.mockResolvedValueOnce({ categories: { condolences: true, stories: true, photos: true }, total: 1, items: [item], sceneExtras: [], complete: true, nextCursor: null });
    const first = (contributionsOf((await call("95bd2601eac8")) as ReactElement).props as unknown as { scenes: Promise<unknown> }).scenes;
    expect(first).toBeInstanceOf(Promise);
    await expect(first).resolves.toBeNull();
    expect(after).toHaveBeenCalledTimes(1);
    await after.mock.calls[0][0]();
    // La visite suivante, mêmes formes, autre proche : la composition est déjà là, sans rien de la première.
    loadPublicContributionsInitial.mockResolvedValueOnce({ categories: { condolences: true, stories: true, photos: true }, total: 1, items: [{ ...item, id: "9d2e", authorName: "Paul", text: "Souvenir" }], sceneExtras: [], complete: true, nextCursor: null });
    const second = await (contributionsOf((await call("95bd2601eac8")) as ReactElement).props as unknown as { scenes: Promise<Record<string, { key: string }>> }).scenes;
    expect(Object.keys(second)).toEqual(["desktop", "mobile"]);
    expect(JSON.stringify(second)).not.toMatch(/7f0c|Marie|Pensées|95bd2601eac8/);
  });

  it("M8-E6-F — verrou fermé : la rubrique n'est ni lue ni dessinée, et aucun dépôt n'est transmis", async () => {
    readiness.CONTRIBUTIONS_DEPOSIT_PUBLIC_READY = false;
    const assembled = { ...ASSEMBLED, sections: [{ sectionId: "testimonials", rendererKey: "ContributionsV1Section", props: {} }] };
    loadPublicMemorial.mockResolvedValue(ready(assembled));
    const element = (await call("95bd2601eac8")) as ReactElement;
    expect(loadPublicContributionsInitial).not.toHaveBeenCalled();
    expect((contributionsOf(element).props as { initial: unknown }).initial).toBeNull();
    expect((contributionsOf(element).props as { deposit: unknown }).deposit).toBeUndefined();
  });

  it("M8-E6-F — verrou ouvert : les quatre actions de dépôt E2 sont transmises, avec le slug validé", async () => {
    const assembled = { ...ASSEMBLED, sections: [{ sectionId: "testimonials", rendererKey: "ContributionsV1Section", props: {} }] };
    loadPublicMemorial.mockResolvedValue(ready(assembled));
    loadPublicContributionsInitial.mockResolvedValue({ categories: { condolences: true, stories: true, photos: true }, total: 0, items: [], sceneExtras: [], complete: true, nextCursor: null });
    const element = (await call("95bd2601eac8")) as ReactElement;
    expect((contributionsOf(element).props as { deposit: unknown }).deposit).toEqual({
      slug: "95bd2601eac8",
      actions: { openContributionWindow, depositContributionText, beginContributionPhoto, completeContributionPhoto },
    });
  });

  it("M8-E3 — a failed contributions read never breaks the page nor shows a demonstration", async () => {
    const assembled = { ...ASSEMBLED, sections: [{ sectionId: "testimonials", rendererKey: "ContributionsV1Section", props: {} }] };
    loadPublicMemorial.mockResolvedValue(ready(assembled));
    loadPublicContributionsInitial.mockRejectedValueOnce(new Error("db"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const element = (await call("95bd2601eac8")) as ReactElement;
    expect((contributionsOf(element).props as { initial: unknown }).initial).toBeNull();
  });

  it("QG 016 — the public Offrandes host gets the validated slug and the page's own Server Action", async () => {
    loadPublicMemorial.mockResolvedValue(ready());
    const element = (await call("95bd2601eac8")) as ReactElement;
    const host = offeringsOf(element).props as { slug: string; deposit: unknown; sign: unknown };
    expect(host.slug).toBe("95bd2601eac8");
    expect(host.deposit).toBe(depositSymbolicOffering);
    // Lot 2 — the page's own signing Server Action, and nothing else.
    expect(host.sign).toBe(signSymbolicOfferingAction);
  });

  it("renders at request time: connection() runs before any read (no prerender, no cached signed URL)", async () => {
    const order: string[] = [];
    connection.mockImplementationOnce(async () => {
      order.push("connection");
    });
    loadPublicMemorial.mockImplementationOnce(async () => {
      order.push("load");
      return ready();
    });
    await call("95bd2601eac8");
    expect(order).toEqual(["connection", "load"]);
  });

  it("every non-ready outcome is the same neutral notFound()", async () => {
    loadPublicMemorial.mockResolvedValue({ status: "unavailable" });
    for (const slug of ["95bd2601eac8", "ffffffffffff", "jeanne-test-s1"]) {
      await expect(call(slug)).rejects.toThrow("NEXT_NOT_FOUND");
    }
    expect(notFound).toHaveBeenCalledTimes(3);
    expect(resolvePublicOwnerReturnHref).not.toHaveBeenCalled();
  });

  it("is not indexed (first TEST version): noindex, nofollow, nocache", () => {
    expect(metadata.robots).toMatchObject({ index: false, follow: false, nocache: true });
    expect(metadata.title).toBe("Hommage — HERITAGE");
  });

  it("has no Builder chrome, no editor link, no client-side Supabase and no proxy session", () => {
    const source = readFileSync(path.join(import.meta.dirname, "page.tsx"), "utf8");
    const imports = source.split("\n").filter((line) => line.startsWith("import "));
    expect(imports.join("\n")).not.toMatch(/components\/builder|BuilderShell|GuidedFlowPause|browser-client|server-client|heritage-session/);
    expect(source).not.toMatch(/href=["'`]\/builder/);
    expect(source).not.toMatch(/"use client"/);
    const proxy = readFileSync(path.join(import.meta.dirname, "..", "..", "..", "proxy.ts"), "utf8");
    expect(proxy).not.toContain("/hommage");
  });

  it("cartes mémorielles V2.1: the public frame clips but never becomes a scroll container", () => {
    // `overflow: hidden | auto | scroll` (either axis) makes `.page` a scroll
    // container that never scrolls: the cards' `position: sticky` then never
    // pins, and the validated covering effect degrades. `clip` does not.
    const css = readFileSync(path.join(import.meta.dirname, "page.module.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const declarations = [...css.matchAll(/(overflow(?:-x|-y)?)\s*:\s*([^;}]+)/g)].map(([, property, value]) => [property, value.trim()]);
    expect(declarations).toEqual([["overflow-x", "clip"]]);
    const frame = css.match(/\.page\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(frame).toMatch(/overflow-x\s*:\s*clip\s*;/);
  });
});
