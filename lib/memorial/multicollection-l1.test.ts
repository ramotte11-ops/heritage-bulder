import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { OFFERS, OFFER_IDS } from "@/config/offers";
import {
  COLLECTIONS,
  COLLECTION_IDS,
  SKINS,
  SKIN_VARIANTS,
  effectiveLook,
  effectiveVariant,
} from "@/config/skins";
import {
  RENDERER_KEYS,
  RENDERER_SKINS,
  SECTION_RENDERERS,
  rendererServesSkin,
} from "@/config/memorial-section-renderers";
import lock from "@/config/memorial-renderer-registry.lock.json";
import type { MemorialEditRepository, MemorialEditSnapshot } from "@/lib/adapters/memorial-edit-repository";
import { authorizeMemorialEdit } from "./edit-authorization";
import { changedConfigurationMutation } from "./edit-mutations";
import { commitAuthorizedConfigurationEdit } from "./persist-edit";
import {
  canPublishCollection,
  canUseCollection,
  isCollectionChange,
  usableSkinsForOffer,
} from "./collection-access";
import { planRepublication, type RepublicationBasis } from "./republication";
import { republishForOwner } from "./server-republication";
import { computePublicationPreview } from "./publication-preview";
import { fullAnnouncementWithTraditions, FIXTURE_HERO_MEDIA_ID } from "./assembly/test-fixtures";
import { resolveSkinRuntime } from "./skin-runtime";

const REPO = path.resolve(import.meta.dirname, "../..");
const OWNER = "11111111-1111-4111-8111-111111111111";

describe("13-L1 — collection model (contrat V1.1 § 3.1)", () => {
  it("recognises `epure` as a skin and as a collection, Light only, open to every family (PO 2026-12-15)", () => {
    expect(SKINS).toContain("epure");
    expect(resolveSkinRuntime("epure")).toEqual({ status: "resolved", skin: "epure" });
    expect(COLLECTION_IDS).toEqual(["intemporel", "epure"]);
    expect(COLLECTIONS.epure).toEqual({ variants: ["light"], family: "epure", openToFamilies: true });
  });

  it("keeps Intemporel Light and Dark intact and open", () => {
    expect(COLLECTIONS.intemporel).toEqual({ variants: ["light", "dark"], family: "intemporel", openToFamilies: true });
    expect(effectiveLook("intemporel", "light")).toBe("intemporel-light");
    expect(effectiveLook("intemporel", "dark")).toBe("intemporel-dark");
  });

  it("effectiveLook is total: every stored pair maps to a shipped appearance (Épure + dark → epure-light)", () => {
    for (const skin of SKINS) {
      for (const variant of SKIN_VARIANTS) {
        const look = effectiveLook(skin, variant);
        expect(look.startsWith(`${skin}-`)).toBe(true);
        if (skin === "intemporel" || skin === "epure") {
          expect(COLLECTIONS[skin].variants).toContain(effectiveVariant(skin, variant));
        }
      }
    }
    expect(effectiveLook("epure", "dark")).toBe("epure-light");
    expect(effectiveVariant("epure", "dark")).toBe("light");
  });

  it("one offer, two collections: Intemporel allows both with Intemporel as technical default", () => {
    expect(OFFERS.intemporel.allowedSkins).toEqual(["intemporel", "epure"]);
    expect(OFFERS.intemporel.defaultSkin).toBe("intemporel");
    for (const offerId of OFFER_IDS) {
      expect(OFFERS[offerId].allowedSkins).toContain(OFFERS[offerId].defaultSkin);
    }
    // Cultural offers untouched: one skin each, never Épure.
    expect(OFFERS.musulman.allowedSkins).toEqual(["musulman"]);
    expect(OFFERS.juif.allowedSkins).toEqual(["juif"]);
    expect(OFFERS.hindou.allowedSkins).toEqual(["hindou"]);
  });
});

describe("13-L1 — centralised availability control (Chef 11 § 7)", () => {
  it("opens Épure to every new choice, anonymous or signed in (PO decision 2026-12-15: no lock on the Builder path)", () => {
    expect(canUseCollection("epure", { ownerId: null })).toBe(true);
    expect(canUseCollection("epure", { ownerId: OWNER })).toBe(true);
    expect(usableSkinsForOffer("intemporel", { ownerId: OWNER })).toEqual(["intemporel", "epure"]);
    expect(usableSkinsForOffer("intemporel", { ownerId: null })).toEqual(["intemporel", "epure"]);
  });

  it("an open collection does not depend on any acceptance account", () => {
    expect(canUseCollection("epure", { ownerId: OWNER }, [])).toBe(true);
    expect(canUseCollection("epure", { ownerId: "someone-else" }, [OWNER])).toBe(true);
    expect(canUseCollection("epure", { ownerId: null }, [OWNER])).toBe(true);
  });

  it("never gates Intemporel or the cultural skins", () => {
    for (const skin of ["intemporel", "musulman", "juif", "hindou"] as const) {
      expect(canUseCollection(skin, { ownerId: null })).toBe(true);
    }
  });

  it("distinguishes a new choice from maintenance of the published collection", () => {
    expect(isCollectionChange("epure", null)).toBe(true);
    expect(isCollectionChange("epure", "intemporel")).toBe(true);
    expect(isCollectionChange("epure", "epure")).toBe(false);
    // Open Épure: maintaining, republishing and publishing it newly are all
    // possible.
    expect(canPublishCollection("epure", "epure", { ownerId: OWNER })).toBe(true);
    expect(canPublishCollection("epure", "intemporel", { ownerId: OWNER })).toBe(true);
    expect(canPublishCollection("epure", null, { ownerId: OWNER })).toBe(true);
    // Returning to Intemporel is always possible.
    expect(canPublishCollection("intemporel", "epure", { ownerId: OWNER })).toBe(true);
  });
});

describe("13-L1 — renderer registry guarantees (contrat V1.1 § 3.10 bis)", () => {
  it("guarantee 1: the locked rows of open collections are present and unchanged", () => {
    for (const [section, row] of Object.entries(lock.rows)) {
      for (const [skin, renderer] of Object.entries(row)) {
        const current = (SECTION_RENDERERS as Record<string, Record<string, string> | undefined>)[section]?.[skin];
        expect(current, `${section} × ${skin}`).toBeDefined();
        expect(current).toBe(renderer);
      }
    }
  });

  it("every registry row is served by its renderer's declaration, and every renderer is declared", () => {
    expect(Object.keys(RENDERER_SKINS).sort()).toEqual([...RENDERER_KEYS].sort());
    for (const [section, row] of Object.entries(SECTION_RENDERERS)) {
      for (const [skin, renderer] of Object.entries(row ?? {})) {
        expect(rendererServesSkin(renderer, skin as never), `${section} × ${skin}`).toBe(true);
      }
    }
  });

  // 13-L2, 13-L4 then 13-L5: the Épure renderers shipped so far. Every
  // other section stays fail-closed in Épure (noRenderer, skinMismatch).
  // 13-L5: the media rubriques keep ONE engine — the same key serves both.
  const EPURE_RENDERERS: Readonly<Record<string, string>> = {
    hero: "HeroEpure",
    deathNotice: "DeathNoticeEpure",
    ceremony: "CeremonyEpure",
    story: "RecitDeVieEpure",
    traditions: "TraditionsEpure",
    video: "VideoHommageV1Section",
    symbolicOfferings: "SymbolicOfferingsV1Section",
    testimonials: "ContributionsV1Section",
    gallery: "GalleryIntemporel",
  };

  it("13-L2/13-L4: only the shipped Épure renderers serve Épure; every other adapter refuses Épure (skinMismatch, fail closed)", () => {
    for (const [section, row] of Object.entries(SECTION_RENDERERS)) {
      expect(row?.epure, section).toBe(EPURE_RENDERERS[section]);
    }
    const epureKeys = new Set(Object.values(EPURE_RENDERERS));
    for (const key of RENDERER_KEYS) expect(rendererServesSkin(key, "epure")).toBe(epureKeys.has(key));
    expect(rendererServesSkin("HeroEpure", "intemporel")).toBe(false);
    for (const key of RENDERER_KEYS) expect(rendererServesSkin(key, null)).toBe(false);
  });

  it("guarantee 5: a collection may be open only if every public Intemporel section has its renderer (Épure exempted by the PO)", () => {
    // PO decision of 2026-12-15: no lock anywhere on the Builder path. Épure
    // opens while only its Hero renderer exists; its other sections stay
    // fail-closed (13-L2 test above) until their renderers ship. Any other
    // collection still needs full coverage before it opens.
    const OPENED_BEFORE_FULL_COVERAGE: readonly string[] = ["epure"];
    for (const id of COLLECTION_IDS) {
      if (!COLLECTIONS[id].openToFamilies || OPENED_BEFORE_FULL_COVERAGE.includes(id)) continue;
      for (const [section, row] of Object.entries(SECTION_RENDERERS)) {
        if (row?.intemporel) expect(row[id], `${section} × ${id}`).toBeDefined();
      }
    }
  });

  it("guarantee 4: rendering never reads availability", () => {
    const roots = ["components/memorial", "lib/memorial/assembly", "lib/memorial/composition", "lib/memorial/public"];
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
          const text = readFileSync(full, "utf8");
          if (text.includes("collection-access") || text.includes("openToFamilies")) offenders.push(full);
        }
      }
    };
    for (const root of roots) walk(path.join(REPO, root));
    expect(offenders).toEqual([]);
  });
});

describe("13-L1 — `skin` configuration target (D-B4)", () => {
  const snapshot = (over: Partial<MemorialEditSnapshot> = {}): MemorialEditSnapshot => ({
    status: "published", firstPublishedAt: "2026-11-01T00:00:00Z", language: "fr", skin: "intemporel",
    skinVariant: "dark", draft: { content: {} as never, updatedAt: "2026-11-01T00:00:00Z", revision: 3 }, ...over,
  });
  const repository = () => {
    const commitConfiguration = vi.fn().mockResolvedValue(undefined);
    return { repo: { commitConfiguration } as unknown as MemorialEditRepository, commitConfiguration };
  };

  it("is allowed before and after publication, like skinVariant (private until republication)", () => {
    const claim = [{ kind: "configuration" as const, target: "skin" }];
    for (const firstPublicationExists of [false, true]) {
      const decision = authorizeMemorialEdit(
        { actor: "owner", status: firstPublicationExists ? "published" : "draft", firstPublicationExists, locks: { ceremony: "unknown" } },
        claim,
      );
      expect(decision.decision).toBe("ALLOW");
    }
  });

  it("accepts Épure (open to every family) with the stored value as CAS basis", async () => {
    const { repo, commitConfiguration } = repository();
    await commitAuthorizedConfigurationEdit({
      repository: repo, access: { memorialId: "m", ownerId: OWNER }, snapshot: snapshot(), target: "skin",
      value: "epure", mutations: changedConfigurationMutation("skin", "intemporel", "epure"),
    });
    expect(commitConfiguration).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      target: "skin", expectedValue: "intemporel", value: "epure", mutationTargets: ["configuration.skin"],
    }));
  });

  it("returns to Intemporel with the stored value as CAS basis and never touches skinVariant", async () => {
    const { repo, commitConfiguration } = repository();
    await commitAuthorizedConfigurationEdit({
      repository: repo, access: { memorialId: "m", ownerId: OWNER }, snapshot: snapshot({ skin: "epure" }), target: "skin",
      value: "intemporel", mutations: changedConfigurationMutation("skin", "epure", "intemporel"),
    });
    expect(commitConfiguration).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      target: "skin", expectedValue: "epure", value: "intemporel", mutationTargets: ["configuration.skin"],
    }));
  });

  it("refuses a cultural memorial moving to a collection", async () => {
    const { repo, commitConfiguration } = repository();
    await expect(commitAuthorizedConfigurationEdit({
      repository: repo, access: { memorialId: "m", ownerId: OWNER }, snapshot: snapshot({ skin: "juif" }), target: "skin",
      value: "intemporel", mutations: changedConfigurationMutation("skin", "juif", "intemporel"),
    })).rejects.toThrow("collection_unavailable");
    expect(commitConfiguration).not.toHaveBeenCalled();
  });
});

describe("13-L1 — republication of a collection change (D-B4)", () => {
  function fixture(overrides: Partial<RepublicationBasis> = {}): RepublicationBasis {
    const draft = fullAnnouncementWithTraditions();
    const first = computePublicationPreview({ draft, accessLevel: "complet", skin: "intemporel" });
    if (!first.ok) throw new Error(first.error.code);
    return {
      open: true, accessLevel: "complet", language: "fr", skin: "intemporel", skinVariant: "light",
      publishedSkin: "intemporel", publishedSkinVariant: "light",
      slug: "hommage-test", firstPublishedAt: "2026-11-01", publishedAt: "2026-11-01", revision: 8,
      draft, published: first.projection.content,
      photos: { [FIXTURE_HERO_MEDIA_ID]: "hero" }, latestVideos: {}, publicVideos: {},
      ...overrides,
    };
  }

  it("a collection change alone is a publishable change; the same collection is unchanged", () => {
    expect(planRepublication(fixture())?.state).toBe("unchanged");
    // Back to Intemporel from a published Épure copy, content untouched.
    expect(planRepublication(fixture({ publishedSkin: "epure" }))?.state).toBe("ready");
  });

  it("a confirmation computed for another published collection is obsolete (digest)", () => {
    const a = planRepublication(fixture({ publishedSkin: "epure" }))!;
    const b = planRepublication(fixture({ publishedSkin: "intemporel" }))!;
    expect(a.digest).not.toBe(b.digest);
  });

  it("the L0 basis without publishedSkin keeps its historical digest", () => {
    const legacy = fixture();
    delete (legacy as Partial<RepublicationBasis>).publishedSkin;
    const withField = planRepublication(fixture())!;
    expect(planRepublication(legacy)!.digest).not.toBe(withField.digest);
    expect(planRepublication(legacy)!.state).toBe("unchanged");
  });

  it("a newly chosen Épure (open) passes the availability gate at republication", async () => {
    const basis = fixture({ skin: "epure", publishedSkin: "intemporel" });
    const rpc = vi.fn().mockResolvedValue({ data: basis, error: null });
    const client = { rpc } as unknown as Pick<SupabaseClient, "rpc">;
    // The gate passes; the (stale) digest is what stops this call.
    await expect(republishForOwner(client, { memorialId: "m", ownerId: OWNER, revision: 8, digest: "stale" }))
      .resolves.toBe("preview_outdated");
  });

  it("maintenance of an already-published Épure memorial is never refused by the availability gate", async () => {
    const basis = fixture({ skin: "epure", publishedSkin: "epure" });
    const rpc = vi.fn().mockResolvedValue({ data: basis, error: null });
    const client = { rpc } as unknown as Pick<SupabaseClient, "rpc">;
    // The gate passes; the (stale) digest is what stops this call.
    await expect(republishForOwner(client, { memorialId: "m", ownerId: OWNER, revision: 8, digest: "stale" }))
      .resolves.toBe("preview_outdated");
  });
});
