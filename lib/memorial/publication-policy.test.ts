import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { GalleryItem } from "@/types/gallery";
import type { MemorialContent } from "@/types/memorial";
import {
  AVIS_SNAPSHOT_KEYS,
  FREE_PUBLICATION_GALLERY_LIMIT,
  projectMemorialPublication,
  type PublicationProjection,
} from "./publication-policy";
import { traditionsConfirmationAnswer } from "@/lib/builder/guided-flow/traditions-step";
import { SECTION_RENDERERS } from "@/config/memorial-section-renderers";

function mediaId(index: number): string {
  return `00000000-0000-4000-8000-${index.toString().padStart(12, "0")}`;
}

function galleryItems(count: number): GalleryItem[] {
  return Array.from({ length: count }, (_, index) => ({
    mediaId: mediaId(index + 1),
    caption: `Photo ${index + 1}`,
  }));
}

function draftWithGallery(count: number): MemorialContent {
  return { gallery: { items: galleryItems(count) } };
}

function project(
  draft: MemorialContent,
  accessLevel: unknown,
  gallerySelection?: unknown,
) {
  return projectMemorialPublication({
    draft,
    accessLevel,
    skin: "intemporel",
    gallerySelection,
  });
}

function successfulProjection(
  draft: MemorialContent,
  accessLevel: unknown,
  gallerySelection?: unknown,
): PublicationProjection {
  const result = project(draft, accessLevel, gallerySelection);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`Projection failed: ${result.error.code}`);
  return result.projection;
}

function projectedGalleryItems(projection: PublicationProjection): GalleryItem[] {
  const gallery = projection.content.gallery as unknown as { items?: GalleryItem[] } | undefined;
  return gallery?.items ?? [];
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

describe("M1-B1 publication policy", () => {
  describe("avis gallery", () => {
    it.each([0, 1, 2, 3, 4, 5, 6])(
      "publishes the available photographs when the draft contains %i",
      (count) => {
        const projection = successfulProjection(draftWithGallery(count), "avis");
        expect(projectedGalleryItems(projection)).toEqual(galleryItems(count));
      },
    );

    it("uses the family's explicit selection and its explicit order", () => {
      const draft = draftWithGallery(12);
      const selection = [mediaId(9), mediaId(2), mediaId(12), mediaId(4), mediaId(7), mediaId(1)];

      const projection = successfulProjection(draft, "avis", selection);

      expect(projectedGalleryItems(projection).map((item) => item.mediaId)).toEqual(selection);
      expect(projectedGalleryItems(projection).map((item) => item.caption)).toEqual([
        "Photo 9",
        "Photo 2",
        "Photo 12",
        "Photo 4",
        "Photo 7",
        "Photo 1",
      ]);
    });

    it("refuses seven selected photographs", () => {
      const result = project(draftWithGallery(12), "avis", galleryItems(7).map((item) => item.mediaId));
      expect(result).toEqual({
        ok: false,
        error: { code: "too_many_gallery_media", maximum: FREE_PUBLICATION_GALLERY_LIMIT },
      });
    });

    it("refuses duplicate selected identifiers", () => {
      const duplicate = mediaId(3);
      const result = project(draftWithGallery(8), "avis", [duplicate, duplicate]);
      expect(result).toEqual({
        ok: false,
        error: { code: "duplicate_gallery_media", mediaId: duplicate },
      });
    });

    it("refuses an identifier absent from the draft", () => {
      const unknown = mediaId(99);
      const result = project(draftWithGallery(8), "avis", [mediaId(1), unknown]);
      expect(result).toEqual({
        ok: false,
        error: { code: "unknown_gallery_media", mediaId: unknown },
      });
    });

    it("refuses a malformed selection received at the trust boundary", () => {
      expect(project(draftWithGallery(8), "avis", [mediaId(1), 2])).toEqual({
        ok: false,
        error: { code: "invalid_gallery_selection" },
      });
    });

    it("requires an explicit non-empty selection above six prepared photographs", () => {
      expect(project(draftWithGallery(7), "avis")).toEqual({
        ok: false,
        error: { code: "gallery_selection_required" },
      });
      expect(project(draftWithGallery(7), "avis", [])).toEqual({
        ok: false,
        error: { code: "gallery_selection_required" },
      });
    });

    it("never exposes unselected photographs", () => {
      const selected = [mediaId(2), mediaId(6), mediaId(8)];
      const projection = successfulProjection(draftWithGallery(10), "avis", selected);
      const serialized = JSON.stringify(projection);

      expect(projectedGalleryItems(projection).map((item) => item.mediaId)).toEqual(selected);
      for (const omitted of [mediaId(1), mediaId(3), mediaId(4), mediaId(5), mediaId(7), mediaId(9), mediaId(10)]) {
        expect(serialized).not.toContain(omitted);
      }
    });

    it("does not demand a selection for a gallery hidden by the family", () => {
      const draft = {
        ...draftWithGallery(12),
        presentation: { hiddenSections: ["gallery"] },
      } as MemorialContent;

      const projection = successfulProjection(draft, "avis");

      expect(projection.content).not.toHaveProperty("gallery");
      expect(projection.content).toMatchObject({ presentation: { hiddenSections: ["gallery"] } });
    });

    it("refuses a corrupted gallery instead of publishing or truncating it", () => {
      const draft = { gallery: { items: [{ mediaId: mediaId(1), caption: null, leaked: true }] } } as MemorialContent;
      expect(project(draft, "avis")).toEqual({ ok: false, error: { code: "invalid_gallery" } });
    });
  });

  it("keeps the complete gallery in the family's draft order", () => {
    const projection = successfulProjection(draftWithGallery(12), "complet", [mediaId(2)]);
    expect(projectedGalleryItems(projection)).toEqual(galleryItems(12));
  });

  it("M8-E3 (D1): avis allows condolences, stories and photos, never the complete-only memory message", () => {
    const projection = successfulProjection({}, "avis");
    expect(projection.allowedMessageTypes).toEqual(["condolence", "testimonial", "photo"]);
    expect(projection.allowedMessageTypes).not.toContain("memory_message");
  });

  it("represents the complete message eligibility without inventing a renderer", () => {
    const draft = {
      condolences: { entries: ["condolence"] },
      testimonials: { entries: ["testimonial"] },
      memoryMessage: { entries: ["memory"] },
    } as unknown as MemorialContent;
    const projection = successfulProjection(draft, "complet");

    expect(projection.allowedMessageTypes).toEqual(["condolence", "memory_message", "testimonial", "photo"]);
    expect(projection.content).not.toHaveProperty("condolences");
    expect(projection.content).not.toHaveProperty("testimonials");
    expect(projection.content).not.toHaveProperty("memoryMessage");
  });

  it("never includes video in an avis projection", () => {
    const projection = successfulProjection(
      { video: { mediaId: "future-video", playbackUrl: "secret" } } as MemorialContent,
      "avis",
    );
    expect(projection.content).not.toHaveProperty("video");
    expect(JSON.stringify(projection)).not.toContain("future-video");
  });

  it("VID-08 — an unreadable (pre-VID-06) video key is never published, and never blocks the publication", () => {
    const projection = successfulProjection(
      { video: { mediaId: "future-video", playbackUrl: "secret" } } as MemorialContent,
      "complet",
    );
    expect(projection.content).not.toHaveProperty("video");
  });

  it("VID-08 — complet publishes only the video descriptions (id, title, duration, order), never an address or an unknown key", () => {
    const draft = {
      video: { extra: "x", items: [{ id: "v-b", title: "Mariage", durationSeconds: 40, playbackUrl: "secret" }, { id: "v-a", title: null, durationSeconds: null }] },
    } as unknown as MemorialContent;
    expect(successfulProjection(draft, "complet").content).toEqual({
      video: { items: [{ id: "v-b", title: "Mariage", durationSeconds: 40 }, { id: "v-a", title: null, durationSeconds: null }] },
    });
    expect(successfulProjection(draft, "avis").content).not.toHaveProperty("video");
  });

  it("VID-08 — a video rubrique hidden by the family is not published", () => {
    const draft = { video: { items: [{ id: "v-a", title: null, durationSeconds: 5 }] }, presentation: { hiddenSections: ["video"] } } as unknown as MemorialContent;
    expect(successfulProjection(draft, "complet").content).not.toHaveProperty("video");
  });

  it("excludes a non-existent memory-book model for both access levels", () => {
    const draft = { memoryBook: { privateEntries: ["secret"] } } as unknown as MemorialContent;
    expect(successfulProjection(draft, "avis").content).toEqual({});
    expect(successfulProjection(draft, "complet").content).toEqual({});
  });

  it.each(["avis", "complet"] as const)(
    "does not publish the Preview-only symbolic-offerings renderer for %s",
    (accessLevel) => {
      const projection = successfulProjection({}, accessLevel);

      expect(projection.content).not.toHaveProperty("symbolicOfferings");
    },
  );

  it("QG 016: symbolic offerings are a public renderer now, and never an avis premium section", () => {
    const source = readFileSync(new URL("./publication-policy.ts", import.meta.url), "utf8");
    const publicRenderers = source.match(
      /const PUBLIC_RENDERERS:[\s\S]*?new Set\(\[([\s\S]*?)\]\);/,
    )?.[1];
    const premiumSectionIds = source.match(
      /const PREMIUM_SECTION_IDS:[\s\S]*?new Set\(\[([\s\S]*?)\]\);/,
    )?.[1];

    expect(publicRenderers).toBeDefined();
    expect(publicRenderers).toContain('"SymbolicOfferingsV1Section"');
    expect(premiumSectionIds).toBeDefined();
    expect(premiumSectionIds).not.toContain('"symbolicOfferings"');
  });

  it("13-L5 (anti-R01): every renderer the registry serves, in any collection, is a public renderer", () => {
    const source = readFileSync(new URL("./publication-policy.ts", import.meta.url), "utf8");
    const publicRenderers = source.match(
      /const PUBLIC_RENDERERS:[\s\S]*?new Set\(\[([\s\S]*?)\]\);/,
    )?.[1];
    expect(publicRenderers).toBeDefined();
    const served = Object.entries(SECTION_RENDERERS).flatMap(([sectionId, bySkin]) =>
      Object.entries(bySkin ?? {}).map(([skin, key]) => `${sectionId}.${skin}=${key}`));
    const missing = served.filter((entry) => !publicRenderers!.includes(`"${entry.split("=")[1]}"`));
    expect(served.some((entry) => entry.includes(".epure="))).toBe(true);
    expect(missing).toEqual([]);
  });

  it("preserves the private source byte-for-byte and shares no gallery references", () => {
    const draft = deepFreeze({
      ...draftWithGallery(9),
      video: { mediaId: "private-video" },
      testimonials: { entries: ["private-testimonial"] },
    } as MemorialContent);
    const before = JSON.stringify(draft);

    const projection = successfulProjection(draft, "avis", [mediaId(2), mediaId(4)]);
    projectedGalleryItems(projection)[0]!.caption = "Changed after projection";

    expect(JSON.stringify(draft)).toBe(before);
    expect(((draft.gallery as unknown as { items: GalleryItem[] }).items[1])).toEqual({
      mediaId: mediaId(2),
      caption: "Photo 2",
    });
  });

  it("fails closed on indirect and malformed fields instead of copying them", () => {
    const draft = {
      gallery: { items: [{ mediaId: mediaId(1), caption: "video is only a family caption" }] },
      guidedFlow: {
        A13: { status: "completed" },
        A00: { status: "completed", answer: "https://private.example/video.mp4" },
        T08: { status: "completed", answer: "indirect-known-step-video" },
        futurePremiumStep: { video: { mediaId: "indirect-video" } },
      },
      presentation: {
        hiddenSections: ["gallery", "video", "testimonials"],
        premiumPayload: { mediaId: "indirect-media" },
      },
      privateEnvelope: { testimonials: ["indirect-testimonial"] },
    } as unknown as MemorialContent;

    const projection = successfulProjection(draft, "avis");
    const serialized = JSON.stringify(projection);

    expect(projection.content).toEqual({
      guidedFlow: {
        T08: { status: "completed" },
        A13: { status: "completed" },
      },
      // M8-E3 (D1) : « Contributions des proches » existe dans l'offre gratuite ;
      // le choix de la famille de la masquer atteint la copie publiée. La
      // Vidéo, premium, reste écartée.
      presentation: { hiddenSections: ["gallery", "testimonials"] },
    });
    expect(serialized).not.toContain("indirect-video");
    expect(serialized).not.toContain("private.example");
    expect(serialized).not.toContain("indirect-known-step-video");
    expect(serialized).not.toContain("indirect-media");
    expect(serialized).not.toContain("indirect-testimonial");
  });

  it("Chef 03 / O03 — keeps A09's confirmation only when its fingerprint matches the repères published", () => {
    const ENTRY = { id: "t-pp", origin: "custom", suggestionId: null, title: null, text: "Un repère fictif." };
    const traditions = { entries: [ENTRY] };
    const answer = traditionsConfirmationAnswer({ traditions } as unknown as MemorialContent)!;
    expect(answer).toMatch(/^independent:[0-9a-f]{8}$/);

    for (const [status, access] of [["completed", "avis"], ["skipped", "complet"]] as const) {
      const projection = successfulProjection(
        { traditions, guidedFlow: { A09: { status, answer } } } as unknown as MemorialContent,
        access,
      );
      expect((projection.content as { guidedFlow: unknown }).guidedFlow).toEqual({ A09: { status, answer } });
    }

    // Changed since the confirmation, the pre-fingerprint value, a forged or
    // foreign answer: the status is kept, the confirmation never is.
    const changed = { entries: [{ ...ENTRY, text: "Modifié sans confirmer." }] };
    for (const [content, record] of [
      [changed, { status: "skipped", answer }],
      [traditions, { status: "completed", answer: "independent" }],
      [traditions, { status: "completed", answer: "independent:00000000" }],
      [traditions, { status: "completed", answer: "https://private.example/x" }],
      [traditions, { status: "completed" }],
      [undefined, { status: "completed", answer }],
    ] as const) {
      const draft = { ...(content === undefined ? {} : { traditions: content }), guidedFlow: { A09: record } };
      const projection = successfulProjection(draft as unknown as MemorialContent, "avis");
      expect((projection.content as { guidedFlow: unknown }).guidedFlow).toEqual({ A09: { status: record.status } });
    }
  });

  it("normalizes an operational section through its closed parser", () => {
    const draft = { hero: { displayName: "Jeanne", unexpectedPremium: { video: true } } } as MemorialContent;
    const projection = successfulProjection(draft, "avis");
    expect(projection.content).toEqual({
      hero: {
        displayName: "Jeanne",
        birth: null,
        death: null,
        shortPhrase: null,
        photo: null,
      },
    });
    expect(JSON.stringify(projection)).not.toContain("unexpectedPremium");
  });

  it.each([undefined, null, "free", "AVIS", { accessLevel: "avis" }])(
    "accepts no implicit access level (%j)",
    (accessLevel) => {
      expect(project({}, accessLevel)).toEqual({
        ok: false,
        error: { code: "unsupported_access_level" },
      });
    },
  );

  it("rejects an unknown skin rather than making a module available", () => {
    expect(
      projectMemorialPublication({ draft: {}, accessLevel: "avis", skin: "future-skin" }),
    ).toEqual({ ok: false, error: { code: "unsupported_skin" } });
  });

  it("returns the same projection for the same values", () => {
    const draft = {
      ...draftWithGallery(8),
      guidedFlow: { A13: { status: "completed" } },
    } as MemorialContent;
    const input = {
      draft,
      accessLevel: "avis",
      skin: "intemporel",
      gallerySelection: [mediaId(8), mediaId(1), mediaId(3)],
    } as const;

    expect(projectMemorialPublication(input)).toEqual(projectMemorialPublication(input));
  });
});

describe("QG 008 — the free copy's keys, mirrored by the database", () => {
  it("AVIS_SNAPSHOT_KEYS equals memorial_access_settings.avis_snapshot_keys in the migrations (QG 008 + M8-E1)", () => {
    const migration = readFileSync(
      new URL("../../supabase/migrations/20261031120000_qg008_free_offer_v8_alignment.sql", import.meta.url),
      "utf8",
    );
    const literal = migration.match(/avis_snapshot_keys = array\[([\s\S]*?)\]/)?.[1];
    expect(literal).toBeDefined();
    const sqlKeys = [...(literal ?? "").matchAll(/'([A-Za-z]+)'/g)].map((match) => match[1]);
    // M8-E1 ajoute `contributions` (D1), sans retirer aucune clé.
    const e1 = readFileSync(new URL("../../supabase/migrations/20261119090000_m8_e1_contributions.sql", import.meta.url), "utf8");
    const appended = [...e1.matchAll(/array_append\(avis_snapshot_keys, '([A-Za-z]+)'\)/g)].map((match) => match[1]);
    expect(appended).toEqual(["contributions"]);
    expect([...sqlKeys, ...appended].sort()).toEqual([...AVIS_SNAPSHOT_KEYS].sort());
  });

  it("M8-E3: the A15 choices reach the published copy (three switches only), for both offers", () => {
    const draft = {
      contributions: { features: { condolences: true, stories: false, photos: true, futureSwitch: true }, privateNote: "x" },
    } as unknown as MemorialContent;
    for (const level of ["avis", "complet"] as const) {
      expect(successfulProjection(draft, level).content).toEqual({ contributions: { features: { condolences: true, stories: false, photos: true } } });
    }
  });

  it("M8-E3: unreadable A15 choices refuse the publication instead of guessing", () => {
    const result = projectMemorialPublication({ draft: { contributions: "tout" } as unknown as MemorialContent, accessLevel: "avis", skin: "intemporel" });
    expect(result).toEqual({ ok: false, error: { code: "invalid_section_content", sectionId: "testimonials" } });
  });

  it("M8-E3: a family that hid the rubrique publishes no choices (the database then reads everything closed)", () => {
    const draft = {
      contributions: { features: { condolences: true, stories: true, photos: true } },
      presentation: { hiddenSections: ["testimonials"] },
    } as unknown as MemorialContent;
    expect(successfulProjection(draft, "complet").content).toEqual({ presentation: { hiddenSections: ["testimonials"] } });
  });

  it("no avis projection, even from a maximal draft, produces a key outside that list", () => {
    const maximal = {
      ...draftWithGallery(3),
      hero: { displayName: "Jeanne" },
      video: { items: [{ url: "https://vimeo.com/1" }] },
      testimonials: { enabled: true },
      memoryMessage: { enabled: true },
      condolences: { enabled: true },
      symbolicOfferings: { enabled: true },
      unknownFutureSection: { anything: true },
    } as unknown as MemorialContent;
    const keys = Object.keys(successfulProjection(maximal, "avis").content);
    expect(keys.every((key) => (AVIS_SNAPSHOT_KEYS as readonly string[]).includes(key))).toBe(true);
    expect(keys).not.toEqual(expect.arrayContaining(["video"]));
  });

  it("the six-photo publication limit equals the database's avis_gallery_limit", () => {
    expect(FREE_PUBLICATION_GALLERY_LIMIT).toBe(6);
  });

  // -------------------------------------------------------------------
  // QG 016 — Offrandes symboliques : the family's « désactiver » choice
  // -------------------------------------------------------------------

  it.each(["avis", "complet"] as const)("QG 016 (%s): a family that disabled the Offrandes keeps that choice in the PUBLISHED copy", (accessLevel) => {
    const draft = { ...draftWithGallery(2), presentation: { hiddenSections: ["symbolicOfferings"] } } as MemorialContent;
    const projection = successfulProjection(draft, accessLevel, accessLevel === "avis" ? [mediaId(1), mediaId(2)] : undefined);
    expect((projection.content as Record<string, unknown>).presentation).toEqual({ hiddenSections: ["symbolicOfferings"] });
  });

  it("QG 016: Offrandes left enabled (default) add nothing to the published copy", () => {
    const projection = successfulProjection(draftWithGallery(2), "complet");
    expect((projection.content as Record<string, unknown>).presentation).toBeUndefined();
  });
});

