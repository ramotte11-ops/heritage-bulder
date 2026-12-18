import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { AssembledMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import type { AssembledSection } from "@/lib/memorial/assembly/renderer-adapters";
import { lockedJourneyScreens } from "@/lib/builder/guided-flow/journey-locks";
import { translate } from "@/lib/i18n/translate";
import { PREMIUM_SECTION_IDS } from "@/lib/memorial/publication-policy";
import { FREE_NEVER_PUBLIC_SECTIONS, FREE_PUBLIC_DAYS, describePublicationRecap } from "./publication-recap";

/**
 * 05-R1 — the publication recap says only what the assembled Preview (built
 * by the server from the publication projection) and the existing rules
 * support. These tests pin each sentence to the code that makes it true.
 */

const ROOT = resolve(import.meta.dirname, "../..");

const section = (sectionId: string, rendererKey: string, props: Record<string, unknown> = {}) =>
  ({ sectionId, rendererKey, props }) as unknown as AssembledSection;

const hero = section("hero", "HeroIntemporel");
const deathNotice = section("deathNotice", "DeathNoticeV2");
const gallery = (count: number) =>
  section("gallery", "GalleryIntemporel", { media: Array.from({ length: count }, (_, i) => ({ mediaId: `m${i}` })) });
const video = (count: number, previewOnly = false) =>
  section("video", "VideoHommageV1Section", {
    items: Array.from({ length: count }, (_, i) => ({ id: `v${i}`, title: null, durationSeconds: 30 })),
    ...(previewOnly ? { requiresCompleteOffer: true } : {}),
  });
const contributions = (features: { condolences: boolean; stories: boolean; photos: boolean }) =>
  section("testimonials", "ContributionsV1Section", { features });

function assembled(sections: AssembledSection[], archivedSections: AssembledSection[] = []): AssembledMemorial {
  return { status: "assembled", sections, archivedSections, failures: [] } as unknown as AssembledMemorial;
}

describe("describePublicationRecap — free tribute", () => {
  it("never lists the prepared video as public, and counts it as private (VID-15 « aperçu seulement »)", () => {
    const recap = describePublicationRecap({
      assembled: assembled([hero, deathNotice, gallery(6), video(2, true)]),
      publication: { accessLevel: "avis" },
    });
    expect(recap.offer).toBe("free");
    expect(recap.visible.map((entry) => entry.sectionId)).toEqual(["hero", "deathNotice", "gallery"]);
    expect(recap.previewOnlyVideoCount).toBe(2);
    expect(recap.videoCount).toBeNull();
    expect(recap.galleryCount).toBe(6);
  });

  it("excludes a video section even if it were not marked (second, independent guard)", () => {
    const recap = describePublicationRecap({ assembled: assembled([hero, video(1)]), publication: { accessLevel: "avis" } });
    expect(recap.visible.map((entry) => entry.sectionId)).toEqual(["hero"]);
    expect(recap.previewOnlyVideoCount).toBe(1);
  });

  it("the free guard mirrors the publication policy's premium sections", () => {
    expect([...FREE_NEVER_PUBLIC_SECTIONS].sort()).toEqual([...PREMIUM_SECTION_IDS].sort());
  });

  it("no gallery, no video: nothing to count", () => {
    const recap = describePublicationRecap({ assembled: assembled([hero]), publication: { accessLevel: "avis" } });
    expect(recap.galleryCount).toBeNull();
    expect(recap.previewOnlyVideoCount).toBe(0);
    expect(recap.contributions).toBeNull();
  });

  it("archived death notice or ceremony stays listed, as consultable by a discreet link", () => {
    const ceremony = section("ceremony", "CeremonyV2");
    const recap = describePublicationRecap({ assembled: assembled([hero], [ceremony]), publication: { accessLevel: "avis" } });
    expect(recap.visible).toEqual([
      { sectionId: "hero", archived: false },
      { sectionId: "ceremony", archived: true },
    ]);
  });

  it("hidden, ready, non-archivable sections are private; pending or archivable ones are not listed", () => {
    const recap = describePublicationRecap({
      assembled: assembled([hero]),
      publication: { accessLevel: "avis" },
      visibility: [
        { sectionId: "story", hidden: true, ready: true, archivable: false },
        { sectionId: "traditions", hidden: true, ready: false, archivable: false },
        { sectionId: "deathNotice", hidden: true, ready: true, archivable: true },
        { sectionId: "gallery", hidden: false, ready: true, archivable: false },
      ],
    });
    expect(recap.hiddenSections).toEqual(["story"]);
  });

  it("reads the published contribution choices (A15)", () => {
    const recap = describePublicationRecap({
      assembled: assembled([hero, contributions({ condolences: true, stories: false, photos: true })]),
      publication: { accessLevel: "avis" },
    });
    expect(recap.contributions).toEqual({ condolences: true, stories: false, photos: true });
  });
});

describe("describePublicationRecap — 05-R2-B portrait and ambiance", () => {
  it("takes the person, the main photo and its framing from the assembled Hero, and the ambiance", () => {
    const heroWithPhoto = section("hero", "HeroIntemporel", {
      hero: { displayName: "  Éléonore Vasseur ", birth: { precision: "year", year: 1938 }, death: null, shortPhrase: null, photo: null },
      photo: { readUrl: "https://storage.test/hero", crop: { focalX: 0.4, focalY: 0.3, zoom: 1 } },
    });
    const recap = describePublicationRecap({
      assembled: { ...assembled([heroWithPhoto]), skinVariant: "dark" } as AssembledMemorial,
      publication: { accessLevel: "avis" },
    });
    expect(recap.ambiance).toBe("dark");
    expect(recap.portrait).toEqual({
      name: "Éléonore Vasseur",
      birth: { precision: "year", year: 1938 },
      death: null,
      photoUrl: "https://storage.test/hero",
      focal: { x: 0.4, y: 0.3 },
      crop: { focalX: 0.4, focalY: 0.3, zoom: 1 },
      cropProfile: "intemporel",
    });
  });

  it("T2-UX UX-08: reads the family's framing from the stored Hero, as the real adapter gives only the photo URL", () => {
    const stored = { focalX: 0.2, focalY: 0.15, zoom: 2.1 };
    const real = section("hero", "HeroIntemporel", {
      hero: { displayName: "Rani Facteur", birth: null, death: null, shortPhrase: null, photo: { mediaId: "m", crop: stored } },
      photo: { readUrl: "https://storage.test/hero" },
    });
    const portrait = describePublicationRecap({ assembled: assembled([real]), publication: { accessLevel: "avis" } }).portrait;
    expect(portrait?.crop).toEqual(stored);
    expect(portrait?.focal).toEqual({ x: 0.2, y: 0.15 });
    expect(portrait?.cropProfile).toBe("intemporel");
  });

  it("T2-UX UX-08: Épure uses its own crop, or its own prepositioning — never Intemporel's", () => {
    const epureCrop = { focalX: 0.6, focalY: 0.1, zoom: 1.4 };
    const withEpure = section("hero", "HeroEpure", {
      hero: { displayName: "Rani Facteur", birth: null, death: null, shortPhrase: null, photo: { mediaId: "m", crop: { focalX: 0.9, focalY: 0.9, zoom: 3 }, cropsBySkin: { epure: epureCrop } } },
      photo: { readUrl: "https://storage.test/hero" },
    });
    const first = describePublicationRecap({ assembled: assembled([withEpure]), publication: { accessLevel: "avis" } }).portrait;
    expect(first?.crop).toEqual(epureCrop);
    expect(first?.cropProfile).toBe("epure");

    const withoutEpure = section("hero", "HeroEpure", {
      hero: { displayName: "Rani Facteur", birth: null, death: null, shortPhrase: null, photo: { mediaId: "m", crop: { focalX: 0.9, focalY: 0.9, zoom: 3 } } },
      photo: { readUrl: "https://storage.test/hero" },
    });
    expect(describePublicationRecap({ assembled: assembled([withoutEpure]), publication: { accessLevel: "avis" } }).portrait?.crop)
      .toEqual({ focalX: 0.5, focalY: 0, zoom: 1 });
  });

  it("no assembled Hero, or an unreadable one: no portrait, light by default", () => {
    expect(describePublicationRecap({ assembled: assembled([]), publication: { accessLevel: "complet" } })).toMatchObject({
      portrait: null,
      ambiance: "light",
    });
    expect(describePublicationRecap({ assembled: assembled([hero]), publication: { accessLevel: "avis" } }).portrait).toBeNull();
  });
});

describe("describePublicationRecap — complete tribute", () => {
  it("lists the video and counts the photographs of the gallery that will be shown", () => {
    const recap = describePublicationRecap({
      assembled: assembled([hero, gallery(24), video(3)]),
      publication: { accessLevel: "complet" },
    });
    expect(recap.offer).toBe("complete");
    expect(recap.visible.map((entry) => entry.sectionId)).toEqual(["hero", "gallery", "video"]);
    expect(recap.galleryCount).toBe(24);
    expect(recap.videoCount).toBe(3);
    expect(recap.previewOnlyVideoCount).toBe(0);
  });
});

describe("05-R1 — the recap's sentences match the implemented rules", () => {
  it("the recap follows the locked identity and the availability of ceremony corrections", () => {
    expect(lockedJourneyScreens({ status: "published" })).toEqual([
      "identity",
      "announcementChoice",
      "ceremonyMoment",
      "ceremonyDateTime",
      "ceremonyVenue",
      "ceremonyAddress",
      "ceremonyProgramme",
      "ceremonyNote",
    ]);
    expect(lockedJourneyScreens({ status: "published", ceremonyAnnounced: true })).toContain("ceremonyMoment");
    expect(lockedJourneyScreens({ status: "published", ceremonyAnnounced: true })).not.toContain("ceremonyDateTime");
  });

  it("45 days, 12 months and one free publication: the database settings are never changed after their seed", () => {
    // Seed (20261024180000): free_public_duration = 1080 h (45 days),
    // free_publication_quota_window = 12 months, free_publications_per_owner = 1.
    // A migration changing one of them must update publish.freeDuration / freeQuota.
    const dir = join(ROOT, "supabase/migrations");
    const seed = readFileSync(join(dir, "20261024180000_heritage_direct_access_foundation.sql"), "utf8");
    expect(seed).toMatch(/free_public_duration, free_private_extension,[\s\S]*?interval '1080 hours', interval '720 hours',\s*interval '12 months', 1, 1,/);
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".sql"))) {
      const sql = readFileSync(join(dir, file), "utf8");
      expect(sql, file).not.toMatch(/\b(free_public_duration|free_publication_quota_window|free_publications_per_owner)\s*=/);
    }
  });

  it.each(["fr", "en", "es"] as const)("%s — the durations shown are 45 days and 12 months", (language) => {
    expect(FREE_PUBLIC_DAYS).toBe(45);
    expect(translate(language, "publish.footerFree")).toMatch(/\b45\b/);
    expect(translate(language, "publish.freeQuota")).toMatch(/\b12\b/);
  });

  it.each(["fr", "en", "es"] as const)(
    "%s — 05-R2-B: what the complete tribute says while 06-F is not in service promises no duration",
    (language) => {
      const keys = [
        "publish.completeEyebrow",
        "publish.completeLede",
        "publish.completeVideos",
        "publish.completeTermPending",
        "publish.footerCompleteNeutral",
        "publish.recapLocked",
        "publish.shareTitle",
        "publish.shareLink",
        "publish.shareCompleteAccess",
      ] as const;
      for (const key of keys) {
        expect(translate(language, key)).not.toMatch(/\b10\b|\bdix\b|\bten\b|\bdiez\b|trois mois|three months|tres meses|douze|twelve|doce|archiv|récupér|recover|recuper/i);
      }
    },
  );

  it.each(["fr", "en", "es"] as const)("%s — 05-R2-B: the 06-F contract, when in service: ten years, three months, twelve months", (language) => {
    const text = [
      "publish.completeYears",
      "publish.termPublicLength",
      "publish.termRecoveryLength",
      "publish.termArchiveLength",
    ].map((key) => translate(language, key as Parameters<typeof translate>[1]).toLowerCase());
    const expected = {
      fr: ["dix ans", "dix ans", "trois mois", "douze mois"],
      en: ["ten years", "ten years", "three months", "twelve months"],
      es: ["diez años", "diez años", "tres meses", "doce meses"],
    }[language];
    expect(text).toEqual(expected);
  });
});

describe("05-R1-C — sharing: the link, never a promise of permanent access", () => {
  const SHARE_KEYS = [
    "publish.shareTitle",
    "publish.shareLink",
    "publish.shareFreeAccess",
    "publish.shareCompleteAccess",
  ] as const;

  it.each(["fr", "en", "es"] as const)("%s — no « permanent », « forever » or « always » wording", (language) => {
    for (const key of SHARE_KEYS) {
      expect(translate(language, key)).not.toMatch(/permanent|permanencia|toujours|à vie|définiti|forever|always|for life|siempre|para toda|indefinid/i);
    }
  });

  it.each(["fr", "en", "es"] as const)("%s — the free tribute's link and QR code follow its 45 days", (language) => {
    expect(translate(language, "publish.shareFreeAccess")).toMatch(/\b45\b/);
  });

  it.each(["fr", "en", "es"] as const)("%s — T2-UX UX-13: no QR code is mentioned while none exists", (language) => {
    for (const key of SHARE_KEYS) {
      expect(translate(language, key)).not.toMatch(/\bQR\b/i);
    }
  });
});
