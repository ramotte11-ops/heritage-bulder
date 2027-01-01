// @vitest-environment jsdom

import { onScreen } from "@/lib/i18n/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import {
  createGuestDraftV3,
  updateGuestDraftV3,
  type GuestDraftPhotoAsset,
  type GuestDraftV3,
} from "@/lib/guest-draft/guest-draft-v3";
import type {
  GuestDraftV3PhotoWriteResult,
  GuestDraftV3ReadResult,
  GuestDraftV3WriteResult,
} from "@/lib/guest-draft/guest-draft-v3-store";
import type { GuestBuilderDraftStore } from "@/lib/guest-draft/guest-builder-runtime";
import { guestHeroStepProgress } from "@/lib/guest-draft/guest-hero-media";
import { commitA03 } from "@/lib/builder/guided-flow/death-notice-step";
import { translate } from "@/lib/i18n/translate";
import { EMPTY_DEATH_NOTICE_CONTENT } from "@/types/death-notice";
import type { CeremonyContent } from "@/types/ceremony";
import type { MemorialContent } from "@/types/memorial";
import type { TraditionsContent } from "@/types/traditions";

type GuestFlowContent = {
  guidedFlow: Record<string, { status: string; answer?: string }>;
  hero: { photo: unknown };
};

function localContent(draft: GuestDraftV3): GuestFlowContent {
  return draft.content as unknown as GuestFlowContent;
}

const { useRouter } = vi.hoisted(() => ({
  useRouter: vi.fn(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() })),
}));
vi.mock("next/navigation", () => ({ useRouter }));

vi.mock("next/font/google", () => ({
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  // M7 — l'écran A15 charge aussi la police des signatures de la scène.
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
}));

const { GuestBuilderRuntime } = await import("./GuestBuilderRuntime");

class MemoryStore implements GuestBuilderDraftStore {
  value: GuestDraftV3 | null;
  assets = new Map<string, GuestDraftPhotoAsset>();

  constructor(value: GuestDraftV3 | null) {
    this.value = value;
  }

  async read(): Promise<GuestDraftV3ReadResult> {
    return this.value === null
      ? { status: "empty" }
      : { status: "ready", draft: structuredClone(this.value) };
  }

  async save(draft: GuestDraftV3, expectedRevision: number | null): Promise<GuestDraftV3WriteResult> {
    if (
      (expectedRevision === null && this.value !== null)
      || (expectedRevision !== null && this.value?.revision !== expectedRevision)
    ) {
      return { ok: false, reason: "revision_conflict" };
    }
    this.value = structuredClone(draft);
    return { ok: true };
  }

  /** UX-F (F09) — the drafts set aside, as the browser's store keeps them. */
  kept: GuestDraftV3[] = [];
  async isStillOpen() { return this.value !== null; }
  async startNew(draft: GuestDraftV3): Promise<GuestDraftV3WriteResult> {
    if (this.value !== null) this.kept.push(this.value);
    this.value = structuredClone(draft);
    return { ok: true };
  }

  async readPhoto(localId: string) {
    const asset = this.assets.get(localId);
    return asset === undefined
      ? { ok: false as const, reason: "photo_not_found" as const }
      : { ok: true as const, asset: structuredClone(asset) };
  }
  async addPhoto(): Promise<GuestDraftV3PhotoWriteResult> { return { ok: false, reason: "photo_not_found" }; }
  async replacePhoto(): Promise<GuestDraftV3PhotoWriteResult> { return { ok: false, reason: "photo_not_found" }; }
  async updatePhotoPlacement(): Promise<GuestDraftV3PhotoWriteResult> { return { ok: false, reason: "photo_not_found" }; }
  async removePhoto(localId: string, expectedRevision: number, now: string): Promise<GuestDraftV3PhotoWriteResult> {
    if (this.value === null || this.value.revision !== expectedRevision) {
      return { ok: false, reason: "revision_conflict" };
    }
    if (!this.value.photos.some((photo) => photo.localId === localId)) {
      return { ok: false, reason: "photo_not_found" };
    }
    const updated = updateGuestDraftV3(this.value, {
      now,
      photos: this.value.photos.filter((photo) => photo.localId !== localId),
    });
    if (!updated.ok) return { ok: false, reason: updated.reason };
    this.value = structuredClone(updated.draft);
    return { ok: true, draft: structuredClone(updated.draft) };
  }
}

function newDraft(): GuestDraftV3 {
  const created = createGuestDraftV3({
    draftId: "guest-ui-draft",
    transferKey: "guest-ui-transfer",
    now: "2026-10-26T09:00:00.000Z",
  });
  if (!created.ok) throw new Error(created.reason);
  return created.draft;
}

function revealDraft(): { draft: GuestDraftV3; asset: GuestDraftPhotoAsset } {
  const created = createGuestDraftV3({
    draftId: "guest-reveal-draft",
    transferKey: "guest-reveal-transfer",
    now: "2026-10-26T10:00:00.000Z",
    language: "fr",
    content: {
      hero: {
        displayName: "Jeanne",
        birth: null,
        death: null,
        shortPhrase: "Toujours dans nos cœurs",
        photo: null,
      },
      guidedFlow: {
        T04: { status: "skipped" },
        A00: { status: "completed", answer: "no" },
        T05: { status: "completed" },
        T06: { status: "completed" },
        T07: { status: "completed" },
      },
    } as never,
  });
  if (!created.ok) throw new Error(created.reason);
  const crop = { focalX: 0.3, focalY: 0.7, zoom: 1.4 };
  const updated = updateGuestDraftV3(created.draft, {
    now: "2026-10-26T10:01:00.000Z",
    photos: [{ localId: "local-hero", placement: { purpose: "hero", crop } }],
  });
  if (!updated.ok) throw new Error(updated.reason);
  return {
    draft: updated.draft,
    asset: {
      localId: "local-hero",
      source: {
        blobRole: "prepared_high_quality",
        mimeType: "image/webp",
        sizeBytes: 3,
        dimensions: { status: "known", width: 1800, height: 1200 },
        originalFilename: "portrait.webp",
        lastModified: 123,
      },
      blob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" }),
    },
  };
}

function postRevealDraft(answer: "yes" | "no" | "later", skinVariant: "light" | "dark" = "light") {
  const fixture = revealDraft();
  const content = localContent(fixture.draft);
  const updated = updateGuestDraftV3(fixture.draft, {
    now: "2026-10-26T10:02:00.000Z",
    skinVariant,
    content: {
      ...content,
      guidedFlow: {
        ...content.guidedFlow,
        A00: { status: "completed", answer },
        T08: { status: "completed" },
      },
    } as never,
  });
  if (!updated.ok) throw new Error(updated.reason);
  return { draft: updated.draft, asset: fixture.asset };
}

const EMPTY_CEREMONY: CeremonyContent = {
  date: null,
  time: null,
  venueName: null,
  address: null,
  access: null,
  note: null,
};

function ceremonyDraft({
  records = {},
  ceremony = {},
  announcementAnswer = "no",
}: {
  records?: Record<string, { status: "completed" | "skipped"; answer?: string }>;
  ceremony?: Partial<CeremonyContent>;
  announcementAnswer?: "yes" | "no" | "later";
} = {}) {
  const fixture = postRevealDraft(announcementAnswer);
  const content = localContent(fixture.draft);
  fixture.draft = {
    ...fixture.draft,
    content: {
      ...fixture.draft.content,
      ceremony: { ...EMPTY_CEREMONY, ...ceremony },
      guidedFlow: {
        ...content.guidedFlow,
        A04: { status: "completed", answer: "yes" },
        ...records,
      },
    } as MemorialContent,
  };
  return fixture;
}

function announcementCeremonyDraft({
  records = {},
  ceremony = {},
  traditions = { entries: [] },
}: {
  records?: Record<string, { status: "completed" | "skipped"; answer?: string }>;
  ceremony?: Partial<CeremonyContent>;
  traditions?: TraditionsContent;
} = {}) {
  const fixture = ceremonyDraft({
    announcementAnswer: "yes",
    records: {
      A01: { status: "completed" },
      A02: { status: "skipped" },
      ...records,
    },
    ceremony,
  });
  const verified = commitA03({
    ...fixture.draft.content,
    deathNotice: {
      ...EMPTY_DEATH_NOTICE_CONTENT,
      announcementText: "Elle restera dans nos mémoires.",
    },
    traditions,
  });
  if (!verified.ok) throw new Error(verified.reason);
  fixture.draft = { ...fixture.draft, content: verified.content };
  return fixture;
}

function personSheetDraft() {
  return announcementCeremonyDraft({
    records: {
      A04: { status: "completed", answer: "no" },
      A09: { status: "skipped" },
    },
  });
}

function galleryDraft(count = 0) {
  const fixture = personSheetDraft();
  const flow = localContent(fixture.draft).guidedFlow;
  const photos = Array.from({ length: count }, (_, index) => ({
    localId: `gallery-${index + 1}`,
    placement: { purpose: "gallery" as const, caption: index === 0 ? "Souvenir initial" : null },
  }));
  const updated = updateGuestDraftV3(fixture.draft, {
    now: "2026-10-26T10:11:00.000Z",
    content: {
      ...fixture.draft.content,
      guidedFlow: {
        ...flow,
        A10: { status: "skipped" },
        A11: { status: "skipped" },
        A12: { status: "skipped" },
      },
    } as MemorialContent,
    photos: [...fixture.draft.photos, ...photos],
  });
  if (!updated.ok) throw new Error(updated.reason);
  const galleryAssets: GuestDraftPhotoAsset[] = photos.map(({ localId }, index) => ({
    localId,
    source: {
      blobRole: "prepared_high_quality",
      mimeType: "image/webp",
      sizeBytes: 1,
      dimensions: { status: "known", width: 1600, height: 1067 },
      originalFilename: `souvenir-${index + 1}.webp`,
      lastModified: index + 1,
    },
    blob: new Blob([new Uint8Array([index + 1])], { type: "image/webp" }),
  }));
  return { draft: updated.draft, asset: fixture.asset, galleryAssets };
}

function completedDraft() {
  const fixture = galleryDraft(0);
  const flow = localContent(fixture.draft).guidedFlow;
  const updated = updateGuestDraftV3(fixture.draft, {
    now: "2026-10-26T10:12:00.000Z",
    content: { ...fixture.draft.content, guidedFlow: { ...flow, A13: { status: "skipped" }, A15: { status: "skipped" }, A16: { status: "skipped" }, A17: { status: "skipped" } } } as MemorialContent,
  });
  if (!updated.ok) throw new Error(updated.reason);
  return { draft: updated.draft, asset: fixture.asset };
}

afterEach(() => {
  cleanup();
  window.history.replaceState(null, "");
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("GuestBuilderRuntime", () => {
  it.each([
    ["yes", "ceremony.momentYes", "no"],
    ["no", "ceremony.momentNo", "later"],
    ["undecided", "ceremony.momentUndecided", "no"],
  ] as const)(
    "persists A04=%s locally, keeps hidden ceremony data and continues canonically",
    async (answer, labelKey, announcementAnswer) => {
      const fixture = postRevealDraft(announcementAnswer);
      const preservedCeremony = {
        date: "2027-04-12",
        time: "14:30",
        venueName: "Lieu conservé",
        address: "Adresse conservée",
        access: "Accès conservé",
        note: "Note conservée",
      };
      fixture.draft = {
        ...fixture.draft,
        content: { ...fixture.draft.content, ceremony: preservedCeremony } as MemorialContent,
      };
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);

      const view = render(
        <GuestBuilderRuntime
          createStore={() => store}
          createId={() => "unused"}
          now={() => "2026-10-26T10:03:00.000Z"}
        />,
      );

      await screen.findByRole("heading", { name: translate("fr", "ceremony.momentTitle") });
      const expectedProgress = `${guestHeroStepProgress(fixture.draft) * 100}%`;
      expect(view.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style")).toContain(expectedProgress);
      expect(screen.queryByText(translate("fr", "deathNotice.announcementTitle"))).toBeNull();
      fireEvent.click(screen.getByRole("radio", { name: translate("fr", labelKey) }));
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

      if (answer === "yes") {
        await screen.findByRole("heading", { name: translate("fr", "ceremony.dateTimeTitle") });
      } else {
        await screen.findByRole("heading", { name: translate("fr", "traditions.title") });
        expect(screen.queryByRole("heading", { name: translate("fr", "ceremony.dateTimeTitle") })).toBeNull();
      }
      expect(localContent(store.value!).guidedFlow.A04).toEqual({ status: "completed", answer });
      expect(localContent(store.value!).guidedFlow.A00).toEqual({ status: "completed", answer: announcementAnswer });
      expect((store.value!.content as MemorialContent).ceremony).toEqual(preservedCeremony);
      expect(JSON.stringify(store.value)).not.toMatch(/mediaId|memorialId/);
      expect(fetchSpy).not.toHaveBeenCalled();

      view.unmount();
      render(
        <GuestBuilderRuntime
          createStore={() => store}
          createId={() => "unused"}
          now={() => "2026-10-26T10:04:00.000Z"}
        />,
      );
      if (answer === "yes") {
        await screen.findByRole("heading", { name: translate("fr", "ceremony.dateTimeTitle") });
      } else {
        await screen.findByRole("heading", { name: translate("fr", "traditions.title") });
      }
      expect(screen.queryByRole("heading", { name: translate("fr", "ceremony.momentTitle") })).toBeNull();
    },
  );

  it("runs A05-A08 with partial values, reloads between screens, and continues to Traditions (independent of A00, O03)", async () => {
    const fixture = ceremonyDraft();
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const props = {
      createStore: () => store,
      createId: () => "unused",
      now: () => "2026-10-26T10:03:00.000Z",
    };

    const first = render(<GuestBuilderRuntime {...props} />);
    await screen.findByRole("heading", { name: translate("fr", "ceremony.dateTimeTitle") });
    expect(first.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style"))
      .toContain(`${guestHeroStepProgress(fixture.draft) * 100}%`);
    fireEvent.change(screen.getByLabelText(translate("fr", "ceremony.timeLabel")), { target: { value: "09" } });
    fireEvent.change(screen.getByLabelText(translate("fr", "ceremony.minutesLabel")), { target: { value: "15" } });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByRole("heading", { name: translate("fr", "ceremony.venueTitle") });
    expect(first.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style"))
      .toContain(`${guestHeroStepProgress(store.value!) * 100}%`);
    expect((store.value!.content as MemorialContent).ceremony).toMatchObject({ date: null, time: "09:15" });
    expect(localContent(store.value!).guidedFlow.A05).toEqual({ status: "completed" });

    first.unmount();
    const second = render(<GuestBuilderRuntime {...props} />);
    await screen.findByRole("heading", { name: translate("fr", "ceremony.venueTitle") });
    fireEvent.change(screen.getByLabelText(translate("fr", "ceremony.venueLabel")), {
      target: { value: "Maison des familles" },
    });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByRole("heading", { name: translate("fr", "ceremony.addressTitle") });
    expect(second.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style"))
      .toContain(`${guestHeroStepProgress(store.value!) * 100}%`);
    expect((store.value!.content as MemorialContent).ceremony).toMatchObject({ venueName: "Maison des familles" });
    expect(localContent(store.value!).guidedFlow.A06).toEqual({ status: "completed" });

    second.unmount();
    const third = render(<GuestBuilderRuntime {...props} />);
    await screen.findByRole("heading", { name: translate("fr", "ceremony.addressTitle") });
    fireEvent.change(screen.getByLabelText(translate("fr", "ceremony.accessLabel")), {
      target: { value: "Entrée par la cour" },
    });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByRole("heading", { name: translate("fr", "ceremony.programmeTitle") });
    expect(third.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style"))
      .toContain(`${guestHeroStepProgress(store.value!) * 100}%`);
    expect((store.value!.content as MemorialContent).ceremony).toMatchObject({
      date: null,
      time: "09:15",
      venueName: "Maison des familles",
      address: null,
      access: "Entrée par la cour",
    });
    expect(localContent(store.value!).guidedFlow).toMatchObject({
      A05: { status: "completed" },
      A06: { status: "completed" },
      A07: { status: "completed" },
    });
    expect(screen.queryByRole("heading", { name: translate("fr", "ceremony.noteTitle") })).toBeNull();
    expect(screen.queryByRole("heading", { name: translate("fr", "traditions.title") })).toBeNull();
    expect(JSON.stringify(store.value)).not.toMatch(/mediaId|memorialId/);
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: translate("fr", "ceremony.skip") }));
    await screen.findByRole("heading", { name: translate("fr", "ceremony.noteTitle") });
    expect(localContent(store.value!).guidedFlow.A14).toEqual({ status: "skipped" });
    expect(third.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style"))
      .toContain(`${guestHeroStepProgress(store.value!) * 100}%`);
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "ceremony.skip") }));
    await screen.findByRole("heading", { name: translate("fr", "traditions.title") });
    expect(localContent(store.value!).guidedFlow.A08).toEqual({ status: "skipped" });
  });

  it.each([
    ["A05", "ceremony.dateTimeTitle", {}, "ceremony.venueTitle"],
    ["A06", "ceremony.venueTitle", { A05: { status: "skipped" as const } }, "ceremony.addressTitle"],
    ["A07", "ceremony.addressTitle", {
      A05: { status: "skipped" as const },
      A06: { status: "skipped" as const },
    }, "ceremony.programmeTitle"],
  ] as const)("skips %s durably without touching the other ceremony fields", async (step, titleKey, records, nextTitleKey) => {
    const stored = {
      date: "2027-04-12",
      time: "14:30",
      venueName: "Lieu conservé",
      address: "Adresse conservée",
      access: "Accès conservé",
      note: "Note conservée",
    };
    // The step itself holds nothing: « Passer » is only offered then.
    const preservedCeremony = {
      ...stored,
      ...{ A05: { date: null, time: null }, A06: { venueName: null }, A07: { address: null, access: null } }[step],
    };
    const fixture = ceremonyDraft({ records, ceremony: preservedCeremony });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    render(
      <GuestBuilderRuntime
        createStore={() => store}
        createId={() => "unused"}
        now={() => "2026-10-26T10:03:00.000Z"}
      />,
    );

    await screen.findByRole("heading", { name: translate("fr", titleKey) });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "ceremony.skip") }));

    if (nextTitleKey === null) {
      await screen.findByRole("heading", { name: translate("fr", "personSheet.title") });
    } else {
      await screen.findByRole("heading", { name: translate("fr", nextTitleKey) });
    }
    expect(localContent(store.value!).guidedFlow[step]).toEqual({ status: "skipped" });
    expect((store.value!.content as MemorialContent).ceremony).toEqual(preservedCeremony);
  });

  it("persists A14 add, edit, remove and order operations, reloads them, then reaches A08", async () => {
    const fixture = ceremonyDraft({
      records: {
        A05: { status: "skipped" },
        A06: { status: "skipped" },
        A07: { status: "skipped" },
      },
    });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const props = {
      createStore: () => store,
      createId: () => "unused",
      now: () => "2026-10-26T10:03:00.000Z",
    };

    const first = render(<GuestBuilderRuntime {...props} />);
    await screen.findByRole("heading", { name: translate("fr", "ceremony.programmeTitle") });
    expect(first.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style"))
      .toContain(`${guestHeroStepProgress(fixture.draft) * 100}%`);

    fireEvent.click(screen.getByRole("button", { name: translate("fr", "ceremony.programmeAddAction") }));
    fireEvent.change(screen.getByLabelText(translate("fr", "ceremony.programmeLabelLabel")), {
      target: { value: "Accueil" },
    });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "ceremony.programmeConfirmAdd") }));

    fireEvent.click(screen.getByRole("button", { name: translate("fr", "ceremony.programmeAddAction") }));
    fireEvent.change(screen.getByLabelText(translate("fr", "ceremony.programmeLabelLabel")), {
      target: { value: "Hommage" },
    });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "ceremony.programmeConfirmAdd") }));

    fireEvent.click(screen.getByRole("button", { name: "Monter « Hommage »" }));

    fireEvent.click(screen.getByRole("button", { name: "Modifier « Accueil »" }));
    fireEvent.change(screen.getByLabelText(translate("fr", "ceremony.programmeDetailLabel")), {
      target: { value: "Parvis" },
    });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.save") }));

    fireEvent.click(screen.getByRole("button", { name: "Supprimer « Hommage »" }));
    await vi.waitFor(() => expect(
      ((store.value!.content as MemorialContent).ceremony as CeremonyContent).programme?.map((moment) => moment.label),
    ).toEqual(["Accueil"]), { timeout: 3_000 });
    expect(((store.value!.content as MemorialContent).ceremony as CeremonyContent).programme?.[0]?.detail).toBe("Parvis");
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(JSON.stringify(store.value)).not.toMatch(/mediaId|memorialId/);

    first.unmount();
    render(<GuestBuilderRuntime {...props} />);
    await screen.findByText("Accueil");
    expect(screen.getByText("Parvis")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByRole("heading", { name: translate("fr", "ceremony.noteTitle") });
    expect(localContent(store.value!).guidedFlow.A14).toEqual({ status: "completed" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("persists and reloads A08 locally, then continues to Traditions, independent of A00 (O03)", async () => {
    const fixture = ceremonyDraft({
      records: {
        A05: { status: "skipped" },
        A06: { status: "skipped" },
        A07: { status: "skipped" },
        A14: { status: "skipped" },
      },
    });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const props = {
      createStore: () => store,
      createId: () => "unused",
      now: () => "2026-10-26T10:03:00.000Z",
    };

    const first = render(<GuestBuilderRuntime {...props} />);
    const input = await screen.findByLabelText(translate("fr", "ceremony.noteLabel"));
    expect(first.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style"))
      .toContain(`${guestHeroStepProgress(fixture.draft) * 100}%`);
    expect((input as HTMLTextAreaElement).hasAttribute("maxlength")).toBe(false);
    fireEvent.change(input, { target: { value: "  Stationnement derrière la mairie  " } });

    await vi.waitFor(() => expect(
      ((store.value!.content as MemorialContent).ceremony as CeremonyContent).note,
    ).toBe("Stationnement derrière la mairie"), { timeout: 3_000 });

    first.unmount();
    render(<GuestBuilderRuntime {...props} />);
    const restored = await screen.findByLabelText(translate("fr", "ceremony.noteLabel"));
    expect((restored as HTMLTextAreaElement).value).toBe("Stationnement derrière la mairie");
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByRole("heading", { name: translate("fr", "traditions.title") });
    expect(localContent(store.value!).guidedFlow.A08).toEqual({ status: "completed" });
    expect(((store.value!.content as MemorialContent).ceremony as CeremonyContent).note)
      .toBe("Stationnement derrière la mairie");
    expect(screen.queryByRole("heading", { name: translate("fr", "personSheet.title") })).toBeNull();
    expect(JSON.stringify(store.value)).not.toMatch(/mediaId|memorialId/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("preserves the A08 note through the A04 yes → no → yes cycle", async () => {
    const fixture = ceremonyDraft({
      records: {
        A05: { status: "skipped" },
        A06: { status: "skipped" },
        A07: { status: "skipped" },
        A14: { status: "skipped" },
      },
      ceremony: { note: "Note stable" },
    });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);

    const hiddenContent = structuredClone(store.value!.content) as MemorialContent;
    (hiddenContent as unknown as GuestFlowContent).guidedFlow.A04 = { status: "completed", answer: "no" };
    const hidden = updateGuestDraftV3(store.value!, { content: hiddenContent, now: "2026-10-26T10:03:00.000Z" });
    if (!hidden.ok) throw new Error(hidden.reason);
    store.value = hidden.draft;

    const hiddenView = render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
    await screen.findByRole("heading", { name: translate("fr", "traditions.title") });
    expect(((store.value.content as MemorialContent).ceremony as CeremonyContent).note).toBe("Note stable");
    expect(screen.queryByRole("heading", { name: translate("fr", "ceremony.noteTitle") })).toBeNull();
    hiddenView.unmount();

    const visibleContent = structuredClone(store.value.content) as MemorialContent;
    (visibleContent as unknown as GuestFlowContent).guidedFlow.A04 = { status: "completed", answer: "yes" };
    const visible = updateGuestDraftV3(store.value, { content: visibleContent, now: "2026-10-26T10:04:00.000Z" });
    if (!visible.ok) throw new Error(visible.reason);
    store.value = visible.draft;

    render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
    expect((await screen.findByLabelText(translate("fr", "ceremony.noteLabel")) as HTMLTextAreaElement).value)
      .toBe("Note stable");
  });

  it("blocks a stale A08 write and preserves the newer draft from another tab", async () => {
    const fixture = ceremonyDraft({
      records: {
        A05: { status: "skipped" },
        A06: { status: "skipped" },
        A07: { status: "skipped" },
        A14: { status: "skipped" },
      },
      ceremony: { note: "Note conservée" },
    });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
    await screen.findByRole("heading", { name: translate("fr", "ceremony.noteTitle") });

    const concurrent = updateGuestDraftV3(store.value!, { now: "2026-10-26T10:04:00.000Z" });
    if (!concurrent.ok) throw new Error(concurrent.reason);
    store.value = concurrent.draft;
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByText(translate("fr", "autosave.conflictTitle"));
    expect(store.value).toEqual(concurrent.draft);
    expect(localContent(store.value!).guidedFlow.A08).toBeUndefined();
    expect(((store.value!.content as MemorialContent).ceremony as CeremonyContent).note).toBe("Note conservée");
    expect(screen.getByRole("heading", { name: translate("fr", "ceremony.noteTitle") })).toBeTruthy();
  });

  it("renders A09 after A08 with Intemporel and local Hero progress, then reaches A10-A12", async () => {
    const fixture = announcementCeremonyDraft({
      records: {
        A05: { status: "skipped" },
        A06: { status: "skipped" },
        A07: { status: "skipped" },
        A14: { status: "skipped" },
      },
      ceremony: { note: "Accès côté jardin" },
    });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const view = render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
    await screen.findByRole("heading", { name: translate("fr", "ceremony.noteTitle") });

    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByRole("heading", { name: translate("fr", "traditions.title") });
    expect(localContent(store.value!).guidedFlow.A08).toEqual({ status: "completed" });
    expect(view.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style"))
      .toContain(`${guestHeroStepProgress(store.value!) * 100}%`);
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: translate("fr", "traditions.skip") }));
    await screen.findByRole("heading", { name: translate("fr", "personSheet.title") });
    expect(localContent(store.value!).guidedFlow.A09).toEqual({ status: "skipped" });
  });

  it.each(["no", "undecided"] as const)("renders A09 directly after A04=%s when A00=yes", async (answer) => {
    const fixture = announcementCeremonyDraft({ records: { A04: { status: "completed", answer } } });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);

    render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);

    await screen.findByRole("heading", { name: translate("fr", "traditions.title") });
    expect(screen.queryByRole("heading", { name: translate("fr", "ceremony.dateTimeTitle") })).toBeNull();
  });

  it("persists A09 add, edit, remove and order operations, then reloads the confirmed entries", async () => {
    const fixture = announcementCeremonyDraft({
      records: {
        A05: { status: "skipped" },
        A06: { status: "skipped" },
        A07: { status: "skipped" },
        A14: { status: "skipped" },
        A08: { status: "skipped" },
      },
    });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    const ids = vi.spyOn(globalThis.crypto, "randomUUID")
      .mockReturnValueOnce("00000000-0000-4000-8000-000000000001")
      .mockReturnValueOnce("00000000-0000-4000-8000-000000000002");
    const props = { createStore: () => store, createId: () => "unused" };

    const first = render(<GuestBuilderRuntime {...props} />);
    await screen.findByRole("heading", { name: translate("fr", "traditions.title") });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "traditions.addCustomAction") }));
    fireEvent.change(screen.getByLabelText(translate("fr", "traditions.textFieldLabel")), {
      target: { value: "Premier repère" },
    });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "traditions.confirmAdd") }));
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "traditions.addCustomAction") }));
    fireEvent.change(screen.getByLabelText(translate("fr", "traditions.textFieldLabel")), {
      target: { value: "Second repère" },
    });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "traditions.confirmAdd") }));

    fireEvent.click(screen.getAllByRole("button", { name: translate("fr", "traditions.editAction") })[0]);
    fireEvent.change(screen.getByLabelText(translate("fr", "traditions.textFieldLabel")), {
      target: { value: "Premier repère corrigé" },
    });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "traditions.saveEdit") }));
    fireEvent.click(screen.getAllByRole("button", { name: translate("fr", "traditions.removeAction") })[1]);

    await vi.waitFor(() => expect(
      ((store.value!.content as MemorialContent).traditions as TraditionsContent).entries.map((entry) => entry.text),
    ).toEqual(["Premier repère corrigé"]), { timeout: 3_000 });
    expect(((store.value!.content as MemorialContent).traditions as TraditionsContent).entries[0].id)
      .toBe("00000000-0000-4000-8000-000000000001");

    first.unmount();
    render(<GuestBuilderRuntime {...props} />);
    await screen.findByText("Premier repère corrigé");
    expect(screen.queryByText("Second repère")).toBeNull();
    ids.mockRestore();
  });

  it("O03 — keeps A09 entries through A00 yes → no → yes, and Traditions stays offered whatever A00", async () => {
    const entry = {
      id: "entry-stable",
      origin: "custom" as const,
      suggestionId: null,
      title: null,
      text: "Repère conservé",
    };
    const fixture = announcementCeremonyDraft({
      records: { A04: { status: "completed", answer: "no" } },
      traditions: { entries: [entry] },
    });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);

    const hiddenContent = structuredClone(store.value!.content) as MemorialContent;
    (hiddenContent as unknown as GuestFlowContent).guidedFlow.A00 = { status: "completed", answer: "no" };
    const hidden = updateGuestDraftV3(store.value!, { content: hiddenContent, now: "2026-10-26T10:05:00.000Z" });
    if (!hidden.ok) throw new Error(hidden.reason);
    store.value = hidden.draft;
    const hiddenView = render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
    await screen.findByRole("heading", { name: translate("fr", "traditions.title") });
    await screen.findByText("Repère conservé");
    expect(((store.value.content as MemorialContent).traditions as TraditionsContent).entries).toEqual([entry]);
    expect(screen.queryByRole("heading", { name: translate("fr", "personSheet.title") })).toBeNull();
    hiddenView.unmount();

    const visibleContent = structuredClone(store.value.content) as MemorialContent;
    (visibleContent as unknown as GuestFlowContent).guidedFlow.A00 = { status: "completed", answer: "yes" };
    const visible = updateGuestDraftV3(store.value, { content: visibleContent, now: "2026-10-26T10:06:00.000Z" });
    if (!visible.ok) throw new Error(visible.reason);
    store.value = visible.draft;
    render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
    await screen.findByText("Repère conservé");
  });

  it("blocks a stale A09 write and surfaces corrupted traditions without replacement", async () => {
    const fixture = announcementCeremonyDraft({
      records: { A04: { status: "completed", answer: "no" } },
    });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    const view = render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
    await screen.findByRole("heading", { name: translate("fr", "traditions.title") });
    const concurrent = updateGuestDraftV3(store.value!, { now: "2026-10-26T10:07:00.000Z" });
    if (!concurrent.ok) throw new Error(concurrent.reason);
    store.value = concurrent.draft;

    fireEvent.click(screen.getByRole("button", { name: translate("fr", "traditions.skip") }));
    await screen.findByText(translate("fr", "autosave.conflictTitle"));
    expect(store.value).toEqual(concurrent.draft);
    expect(localContent(store.value!).guidedFlow.A09).toBeUndefined();
    view.unmount();

    const damaged = structuredClone(store.value!.content) as MemorialContent;
    damaged.traditions = { entries: "damaged" } as never;
    const damagedDraft = updateGuestDraftV3(store.value!, { content: damaged, now: "2026-10-26T10:08:00.000Z" });
    if (!damagedDraft.ok) throw new Error(damagedDraft.reason);
    store.value = damagedDraft.draft;
    render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect((store.value.content as MemorialContent).traditions).toEqual({ entries: "damaged" });
  });

  it("renders the single A10-A12 sheet with local Hero progress, persists it, and stops before A13", async () => {
    const fixture = personSheetDraft();
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const view = render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);

    await screen.findByRole("heading", { name: translate("fr", "personSheet.title") });
    expect(view.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style"))
      .toContain(`${guestHeroStepProgress(store.value!) * 100}%`);
    fireEvent.change(screen.getByLabelText(onScreen(translate("fr", "personSheet.a10Question"))), {
      target: { value: "Elle savait accueillir chacun avec douceur." },
    });
    fireEvent.change(screen.getByLabelText(onScreen(translate("fr", "personSheet.a12Question"))), {
      target: { value: "Une attention sincère aux autres." },
    });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByRole("heading", { name: translate("fr", "galleryStep.title") });
    expect(store.value!.content).toMatchObject({
      personWords: { text: "Elle savait accueillir chacun avec douceur." },
      legacy: { text: "Une attention sincère aux autres." },
      guidedFlow: {
        A10: { status: "completed" },
        A11: { status: "skipped" },
        A12: { status: "completed" },
      },
    });
    // Chef 03 / O04 — the Gallery's single command (no photograph → skipped, as Skip did).
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));
    // M7 — after A13, the next built step: A15 « Contributions des proches ».
    await screen.findByRole("heading", { name: translate("fr", "contributionsStep.title") });
    expect(localContent(store.value!).guidedFlow.A13).toEqual({ status: "skipped" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reloads A10-A12 autosaved text and Continue preserves it while stopping before A13", async () => {
    const fixture = personSheetDraft();
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    const props = { createStore: () => store, createId: () => "unused" };
    const first = render(<GuestBuilderRuntime {...props} />);

    const lovedThings = await screen.findByLabelText(onScreen(translate("fr", "personSheet.a11Question")));
    fireEvent.change(lovedThings, { target: { value: "Les longues tablées du dimanche." } });
    await vi.waitFor(() => expect((store.value!.content as unknown as { lovedThings?: unknown }).lovedThings)
      .toEqual({ text: "Les longues tablées du dimanche." }), { timeout: 3_000 });
    first.unmount();

    render(<GuestBuilderRuntime {...props} />);
    expect(await screen.findByDisplayValue("Les longues tablées du dimanche.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByRole("heading", { name: translate("fr", "galleryStep.title") });
    expect(store.value!.content).toMatchObject({
      lovedThings: { text: "Les longues tablées du dimanche." },
      guidedFlow: {
        A10: { status: "skipped" },
        A11: { status: "completed" },
        A12: { status: "skipped" },
      },
    });
    // Chef 03 / O04 — the Gallery's single command (no photograph → skipped, as Skip did).
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));
    // M7 — after A13, the next built step: A15 « Contributions des proches ».
    await screen.findByRole("heading", { name: translate("fr", "contributionsStep.title") });
  });

  it("loads an uncapped local A13, persists order and captions, reloads blobs, removes safely, then stops", async () => {
    const fixture = galleryDraft(8);
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    fixture.galleryAssets.forEach((asset) => store.assets.set(asset.localId, asset));
    let urlSequence = 0;
    const createObjectURL = vi.fn(() => `blob:gallery-${++urlSequence}`);
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const props = { createStore: () => store, createId: () => "unused", now: () => "2026-10-26T10:12:00.000Z" };

    const first = render(<GuestBuilderRuntime {...props} />);
    await screen.findByRole("heading", { name: translate("fr", "galleryStep.title") });
    let list = screen.getByRole("list", { name: translate("fr", "galleryStep.listLabel") });
    expect(within(list).getAllByRole("listitem")).toHaveLength(8);
    expect(first.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style"))
      .toContain(`${guestHeroStepProgress(store.value!) * 100}%`);

    let rows = within(list).getAllByRole("listitem");
    fireEvent.click(within(rows[0]).getByRole("button", { name: translate("fr", "galleryStep.moveDown") }));
    rows = within(list).getAllByRole("listitem");
    fireEvent.change(within(rows[1]).getByLabelText(translate("fr", "galleryStep.captionLabel")), {
      target: { value: "  Légende conservée  " },
    });
    await vi.waitFor(() => {
      const gallery = store.value!.photos.filter((photo) => photo.placement.purpose === "gallery");
      expect(gallery.slice(0, 2)).toEqual([
        { localId: "gallery-2", placement: { purpose: "gallery", caption: null } },
        { localId: "gallery-1", placement: { purpose: "gallery", caption: "Légende conservée" } },
      ]);
    }, { timeout: 3_000 });

    first.unmount();
    expect(revokeObjectURL).toHaveBeenCalledTimes(8);
    render(<GuestBuilderRuntime {...props} />);
    await screen.findByDisplayValue("Légende conservée");
    list = screen.getByRole("list", { name: translate("fr", "galleryStep.listLabel") });
    rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(8);

    fireEvent.click(within(rows[0]).getByRole("button", { name: translate("fr", "galleryStep.remove") }));
    fireEvent.click(within(rows[0]).getByRole("button", { name: translate("fr", "galleryStep.removeConfirm") }));
    await vi.waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(7));
    expect(store.assets.has("gallery-2")).toBe(true);
    expect(store.value!.photos.filter((photo) => photo.placement.purpose === "gallery")).toHaveLength(7);

    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));
    // M7 — after A13, the next built step: A15 « Contributions des proches ».
    await screen.findByRole("heading", { name: translate("fr", "contributionsStep.title") });
    expect(localContent(store.value!).guidedFlow.A13).toEqual({ status: "completed" });
    expect((store.value!.content as unknown as { gallery?: unknown }).gallery).toBeUndefined();
    expect(JSON.stringify(store.value!.content)).not.toMatch(/mediaId|memorialId|blob:/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("fails closed when an A13 blob is missing and preserves the valid draft", async () => {
    const fixture = galleryDraft(1);
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    const before = structuredClone(store.value);

    render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);

    const alert = await screen.findByRole("alert");
    expect(alert.getAttribute("data-guest-gallery-error")).toBe("photo_not_found");
    expect(store.value).toEqual(before);
  });

  it("blocks stale A10-A12 writes and never replaces corrupted life-story data", async () => {
    const fixture = personSheetDraft();
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    const first = render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
    await screen.findByRole("heading", { name: translate("fr", "personSheet.title") });
    const concurrent = updateGuestDraftV3(store.value!, { now: "2026-10-26T10:09:00.000Z" });
    if (!concurrent.ok) throw new Error(concurrent.reason);
    store.value = concurrent.draft;

    fireEvent.click(screen.getByRole("button", { name: translate("fr", "personSheet.skip") }));
    await screen.findByText(translate("fr", "autosave.conflictTitle"));
    expect(store.value).toEqual(concurrent.draft);
    expect(localContent(store.value!).guidedFlow.A10).toBeUndefined();
    first.unmount();

    const damaged = structuredClone(store.value!.content) as MemorialContent;
    (damaged as unknown as { personWords: unknown }).personWords = { text: "présent", extra: "incompatible" };
    const damagedDraft = updateGuestDraftV3(store.value!, { content: damaged, now: "2026-10-26T10:10:00.000Z" });
    if (!damagedDraft.ok) throw new Error(damagedDraft.reason);
    store.value = damagedDraft.draft;
    render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect((store.value.content as unknown as { personWords?: unknown }).personWords)
      .toEqual({ text: "présent", extra: "incompatible" });
  });

  it("preserves an A14 programme through the A04 yes → no → yes cycle", async () => {
    const moment = { id: "moment-stable", time: "14:00", label: "Accueil", detail: null };
    const fixture = ceremonyDraft({
      records: {
        A05: { status: "skipped" },
        A06: { status: "skipped" },
        A07: { status: "skipped" },
      },
      ceremony: { programme: [moment] },
    });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);

    const hiddenContent = structuredClone(store.value!.content) as MemorialContent;
    (hiddenContent as unknown as GuestFlowContent).guidedFlow.A04 = { status: "completed", answer: "no" };
    const hidden = updateGuestDraftV3(store.value!, { content: hiddenContent, now: "2026-10-26T10:03:00.000Z" });
    if (!hidden.ok) throw new Error(hidden.reason);
    store.value = hidden.draft;

    const hiddenView = render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
    await screen.findByRole("heading", { name: translate("fr", "traditions.title") });
    expect(((store.value.content as MemorialContent).ceremony as CeremonyContent).programme).toEqual([moment]);
    expect(screen.queryByRole("heading", { name: translate("fr", "ceremony.programmeTitle") })).toBeNull();
    hiddenView.unmount();

    const visibleContent = structuredClone(store.value.content) as MemorialContent;
    (visibleContent as unknown as GuestFlowContent).guidedFlow.A04 = { status: "completed", answer: "yes" };
    const visible = updateGuestDraftV3(store.value, { content: visibleContent, now: "2026-10-26T10:04:00.000Z" });
    if (!visible.ok) throw new Error(visible.reason);
    store.value = visible.draft;

    render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
    await screen.findByRole("heading", { name: translate("fr", "ceremony.programmeTitle") });
    expect(screen.getByText("Accueil")).toBeTruthy();
    expect(((store.value.content as MemorialContent).ceremony as CeremonyContent).programme).toEqual([moment]);
  });

  it("blocks a stale A14 write and preserves the newer draft from another tab", async () => {
    const fixture = ceremonyDraft({
      records: {
        A05: { status: "skipped" },
        A06: { status: "skipped" },
        A07: { status: "skipped" },
      },
    });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
    await screen.findByRole("heading", { name: translate("fr", "ceremony.programmeTitle") });

    const concurrent = updateGuestDraftV3(store.value!, { now: "2026-10-26T10:04:00.000Z" });
    if (!concurrent.ok) throw new Error(concurrent.reason);
    store.value = concurrent.draft;
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "ceremony.skip") }));

    await screen.findByText(translate("fr", "autosave.conflictTitle"));
    expect(store.value).toEqual(concurrent.draft);
    expect(localContent(store.value!).guidedFlow.A14).toBeUndefined();
    expect(screen.getByRole("heading", { name: translate("fr", "ceremony.programmeTitle") })).toBeTruthy();
  });

  it("repairs a damaged local programme only after the explicit family action", async () => {
    const storedProgramme = [
      { id: "valid", time: null, label: "Accueil", detail: null },
      { id: "damaged", time: "25:99", label: "Illisible", detail: null },
    ];
    const fixture = ceremonyDraft({
      records: {
        A05: { status: "skipped" },
        A06: { status: "skipped" },
        A07: { status: "skipped" },
      },
      ceremony: { programme: storedProgramme as unknown as CeremonyContent["programme"] },
    });
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);

    await screen.findByRole("button", { name: translate("fr", "ceremony.programmeRepairAction") });
    expect(((store.value!.content as MemorialContent).ceremony as Record<string, unknown>).programme).toEqual(storedProgramme);
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "ceremony.programmeRepairAction") }));

    await vi.waitFor(() => expect(
      ((store.value!.content as MemorialContent).ceremony as CeremonyContent).programme,
    ).toEqual([{ id: "valid", time: null, label: "Accueil", detail: null }]), { timeout: 3_000 });
    expect(screen.queryByRole("button", { name: translate("fr", "ceremony.programmeRepairAction") })).toBeNull();
  });

  it("blocks a stale A05 write and preserves the newer draft from another tab", async () => {
    const fixture = ceremonyDraft();
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    render(
      <GuestBuilderRuntime
        createStore={() => store}
        createId={() => "unused"}
        now={() => "2026-10-26T10:03:00.000Z"}
      />,
    );
    await screen.findByRole("heading", { name: translate("fr", "ceremony.dateTimeTitle") });
    const concurrent = updateGuestDraftV3(store.value!, { now: "2026-10-26T10:04:00.000Z" });
    if (!concurrent.ok) throw new Error(concurrent.reason);
    store.value = concurrent.draft;

    fireEvent.click(screen.getByRole("button", { name: translate("fr", "ceremony.skip") }));

    await screen.findByText(translate("fr", "autosave.conflictTitle"));
    expect(store.value).toEqual(concurrent.draft);
    expect(localContent(store.value!).guidedFlow.A05).toBeUndefined();
    expect(screen.getByRole("heading", { name: translate("fr", "ceremony.dateTimeTitle") })).toBeTruthy();
  });

  it("runs the canonical A01-A03 branch locally, reloads without stale data, then reaches A04", async () => {
    const fixture = postRevealDraft("yes", "dark");
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const props = {
      createStore: () => store,
      createId: () => "unused",
      now: () => "2026-10-26T10:03:00.000Z",
    };

    const first = render(<GuestBuilderRuntime {...props} />);
    const announcement = await screen.findByLabelText(onScreen(translate("fr", "deathNotice.announcementTitle")));
    const expectedProgress = `${guestHeroStepProgress(fixture.draft) * 100}%`;
    expect(first.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style")).toContain(expectedProgress);
    fireEvent.change(announcement, { target: { value: "Elle restera dans nos mémoires." } });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByRole("heading", { name: translate("fr", "deathNotice.precisionsTitle") });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "deathNotice.precisionsSkip") }));

    await screen.findByText("Elle restera dans nos mémoires.");
    expect(first.container.querySelector('[data-testid="death-notice-v2"]')?.closest("[data-variant]")?.getAttribute("data-variant")).toBe("dark");
    expect(localContent(store.value!).guidedFlow).toMatchObject({
      A01: { status: "completed" },
      A02: { status: "skipped" },
    });

    first.unmount();
    render(<GuestBuilderRuntime {...props} />);
    await screen.findByText("Elle restera dans nos mémoires.");
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "deathNotice.editNotice") }));
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "deathNotice.editNoticeText") }));

    const reopened = await screen.findByLabelText(onScreen(translate("fr", "deathNotice.announcementTitle")));
    expect((reopened as HTMLTextAreaElement).value).toBe("Elle restera dans nos mémoires.");
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));
    // A02 remains resolved as skipped: the canonical resolver returns to A03.
    await screen.findByText("Elle restera dans nos mémoires.");
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByRole("heading", { name: translate("fr", "ceremony.momentTitle") });
    expect(localContent(store.value!).guidedFlow.A03?.status).toBe("completed");
    expect(store.value?.skinVariant).toBe("dark");
    expect(localContent(store.value!).hero.photo).toBeNull();
    expect(JSON.stringify(store.value)).not.toMatch(/mediaId|memorialId/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("L7-B — A03 draws the collection the guest chose, and goes on in Épure as in Intemporel", async () => {
    for (const [skinId, testId] of [["epure", "death-notice-epure"], ["intemporel", "death-notice-v2"]] as const) {
      const fixture = postRevealDraft("yes");
      const content = localContent(fixture.draft);
      const chosen = updateGuestDraftV3(fixture.draft, {
        now: "2026-10-26T10:03:00.000Z",
        skinId,
        content: {
          ...content,
          deathNotice: { ...EMPTY_DEATH_NOTICE_CONTENT, announcementText: "Elle restera dans nos mémoires." },
          guidedFlow: { ...content.guidedFlow, A01: { status: "completed" }, A02: { status: "skipped" } },
        } as never,
      });
      if (!chosen.ok) throw new Error(chosen.reason);
      const store = new MemoryStore(chosen.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const view = render(
        <GuestBuilderRuntime createStore={() => store} createId={() => "unused"} now={() => "2026-10-26T10:04:00.000Z"} />,
      );
      expect(await screen.findByTestId(testId)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));
      await screen.findByRole("heading", { name: translate("fr", "ceremony.momentTitle") });
      expect(localContent(store.value!).guidedFlow.A03?.status).toBe("completed");
      expect(store.value?.skinId).toBe(skinId);
      view.unmount();
    }
  });

  it("blocks a stale A04 write and preserves the newer draft from another tab", async () => {
    const fixture = postRevealDraft("later");
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    render(
      <GuestBuilderRuntime
        createStore={() => store}
        createId={() => "unused"}
        now={() => "2026-10-26T10:03:00.000Z"}
      />,
    );
    await screen.findByRole("heading", { name: translate("fr", "ceremony.momentTitle") });
    const concurrent = updateGuestDraftV3(store.value!, { now: "2026-10-26T10:04:00.000Z" });
    if (!concurrent.ok) throw new Error(concurrent.reason);
    store.value = concurrent.draft;

    fireEvent.click(screen.getByRole("radio", { name: translate("fr", "ceremony.momentYes") }));
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByText(translate("fr", "autosave.conflictTitle"));
    expect(store.value).toEqual(concurrent.draft);
    expect(localContent(store.value!).guidedFlow.A04).toBeUndefined();
    expect(screen.getByRole("heading", { name: translate("fr", "ceremony.momentTitle") })).toBeTruthy();
  });

  it("blocks a stale A01 write and preserves the newer draft from another tab", async () => {
    const fixture = postRevealDraft("yes");
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    render(
      <GuestBuilderRuntime
        createStore={() => store}
        createId={() => "unused"}
        now={() => "2026-10-26T10:03:00.000Z"}
      />,
    );
    const announcement = await screen.findByLabelText(onScreen(translate("fr", "deathNotice.announcementTitle")));
    const concurrent = updateGuestDraftV3(store.value!, { now: "2026-10-26T10:04:00.000Z" });
    if (!concurrent.ok) throw new Error(concurrent.reason);
    store.value = concurrent.draft;

    fireEvent.change(announcement, { target: { value: "Écriture devenue périmée" } });
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

    await screen.findByText(translate("fr", "autosave.conflictTitle"));
    expect(store.value).toEqual(concurrent.draft);
    expect(screen.getByLabelText(onScreen(translate("fr", "deathNotice.announcementTitle")))).toBeTruthy();
  });

  it("reuses T08 locally, revokes its object URL, persists ambiance plus progress, and reloads after it", async () => {
    const fixture = revealDraft();
    const store = new MemoryStore(fixture.draft);
    store.assets.set(fixture.asset.localId, fixture.asset);
    const fetchSpy = vi.fn();
    const createObjectUrl = vi.fn(() => "blob:guest-reveal");
    const revokeObjectUrl = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const first = render(
      <GuestBuilderRuntime
        createStore={() => store}
        createId={() => "unused"}
        now={() => "2026-10-26T10:02:00.000Z"}
        createObjectUrl={createObjectUrl}
        revokeObjectUrl={revokeObjectUrl}
      />,
    );
    // Épure ouverte à toutes les familles (décision PO 2026-12-15) : T08 commence
    // par la sélection artistique ; la famille choisit Intemporel.
    fireEvent.click(await screen.findByRole("radio", { name: /Intemporel/ }));
    fireEvent.click(screen.getByRole("button", { name: "Découvrir mon hommage" }));
    await screen.findByRole("button", { name: "Continuer" });
    expect(first.container.querySelectorAll('img[src="blob:guest-reveal"]')).toHaveLength(3);
    fireEvent.click(screen.getByRole("radio", { name: "Sombre" }));
    fireEvent.click(screen.getByRole("button", { name: "Continuer" }));

    await screen.findByRole("heading", { name: translate("fr", "ceremony.momentTitle") });
    expect(store.value?.skinVariant).toBe("dark");
    expect(store.value?.content).toMatchObject({ guidedFlow: { T08: { status: "completed" } } });
    expect(revokeObjectUrl).toHaveBeenCalledWith("blob:guest-reveal");
    expect(fetchSpy).not.toHaveBeenCalled();

    first.unmount();
    render(
      <GuestBuilderRuntime
        createStore={() => store}
        createId={() => "unused"}
        now={() => "2026-10-26T10:03:00.000Z"}
        createObjectUrl={createObjectUrl}
        revokeObjectUrl={revokeObjectUrl}
      />,
    );
    await screen.findByRole("heading", { name: translate("fr", "ceremony.momentTitle") });
    expect(screen.queryByRole("heading", { name: translate("fr", "hero.revealTitle") })).toBeNull();
    expect(createObjectUrl).toHaveBeenCalledOnce();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("persists T01 and Welcome locally, advancing and resuming the same screens after reload", async () => {
    const store = new MemoryStore(newDraft());
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const createStore = () => store;
    const now = () => "2026-10-26T09:01:00.000Z";

    const first = render(
      <GuestBuilderRuntime createStore={createStore} createId={() => "unused"} now={now} />,
    );
    await screen.findByRole("radio", { name: "Français" });
    fireEvent.click(screen.getByRole("radio", { name: "Français" }));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await screen.findByRole("heading", { name: translate("fr", "welcome.title") });
    expect(store.value).toMatchObject({
      language: "fr",
      revision: 1,
      draftId: "guest-ui-draft",
      transferKey: "guest-ui-transfer",
    });
    expect(fetchSpy).not.toHaveBeenCalled();

    first.unmount();
    const reloaded = render(<GuestBuilderRuntime createStore={createStore} createId={() => "unused"} now={now} />);
    await screen.findByRole("heading", { name: translate("fr", "welcome.title") });
    expect(screen.queryByRole("radio", { name: "Français" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: translate("fr", "welcome.cta") }));
    await screen.findByRole("heading", { name: translate("fr", "hero.identityTitle") });
    expect(store.value?.content).toMatchObject({ welcome: { status: "completed" } });
    expect(store.value?.revision).toBe(2);
    expect(fetchSpy).not.toHaveBeenCalled();

    reloaded.unmount();
    render(<GuestBuilderRuntime createStore={createStore} createId={() => "unused"} now={now} />);
    await screen.findByRole("heading", { name: translate("fr", "hero.identityTitle") });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("surfaces an unavailable local store with a visible, non-destructive recovery (QG 003)", async () => {
    const createStore = () => ({
      read: async (): Promise<GuestDraftV3ReadResult> => ({
        status: "error",
        error: Object.assign(new Error("unavailable"), { code: "unavailable" as const }),
      }),
      save: async (): Promise<GuestDraftV3WriteResult> => ({ ok: false, reason: "unavailable" }),
      readPhoto: async () => ({ ok: false as const, reason: "photo_not_found" as const }),
      addPhoto: async () => ({ ok: false as const, reason: "unavailable" as const }),
      replacePhoto: async () => ({ ok: false as const, reason: "unavailable" as const }),
      updatePhotoPlacement: async () => ({ ok: false as const, reason: "unavailable" as const }),
      removePhoto: async () => ({ ok: false as const, reason: "unavailable" as const }),
      startNew: async () => ({ ok: false as const, reason: "unavailable" as const }),
      isStillOpen: async () => true,
    });

    const reload = vi.fn();
    const view = render(
      <GuestBuilderRuntime
        createStore={createStore}
        createId={() => "unused"}
        now={() => "2026-10-26T09:01:00.000Z"}
        reload={reload}
      />,
    );

    const retry = await screen.findByRole("button", { name: translate("en", "guestRecovery.retry") });
    expect(view.container.querySelector('[data-guest-builder-error="unavailable"]')).not.toBeNull();
    expect(view.container.querySelector('[data-guest-builder-recovery="storage_unavailable"]')).not.toBeNull();
    expect(screen.getByText(translate("en", "guestRecovery.unavailableBody"))).toBeTruthy();
    expect(screen.getByText(translate("en", "guestRecovery.kept"))).toBeTruthy();
    fireEvent.click(retry);
    expect(reload).toHaveBeenCalledOnce();
  });

  describe("QG 003 — never an empty screen on resume", () => {
    function failingStore(reason: "blocked" | "unavailable") {
      return () => ({
        read: async (): Promise<GuestDraftV3ReadResult> => ({
          status: "error",
          error: Object.assign(new Error(reason), { code: reason }),
        }),
        save: async (): Promise<GuestDraftV3WriteResult> => ({ ok: false, reason: "unavailable" }),
        readPhoto: async () => ({ ok: false as const, reason: "photo_not_found" as const }),
        addPhoto: async () => ({ ok: false as const, reason: "unavailable" as const }),
        replacePhoto: async () => ({ ok: false as const, reason: "unavailable" as const }),
        updatePhotoPlacement: async () => ({ ok: false as const, reason: "unavailable" as const }),
        removePhoto: async () => ({ ok: false as const, reason: "unavailable" as const }),
      startNew: async () => ({ ok: false as const, reason: "unavailable" as const }),
      isStillOpen: async () => true,
      });
    }

    it("explains a draft held by another tab and offers to try again", async () => {
      const view = render(
        <GuestBuilderRuntime createStore={failingStore("blocked")} createId={() => "unused"} now={() => "2026-10-26T09:01:00.000Z"} reload={vi.fn()} />,
      );
      await screen.findByText(translate("en", "guestRecovery.blockedBody"));
      expect(view.container.querySelector('[data-guest-builder-recovery="storage_blocked"]')).not.toBeNull();
    });

    it("turns a load that never settles into a visible screen with a retry", async () => {
      const reload = vi.fn();
      const store = new MemoryStore(null);
      store.read = () => new Promise<GuestDraftV3ReadResult>(() => {});
      const view = render(
        <GuestBuilderRuntime
          createStore={() => store}
          createId={() => "unused"}
          now={() => "2026-10-26T09:01:00.000Z"}
          reload={reload}
          loadingTimeoutMs={20}
        />,
      );
      // L7-B — a visible, busy opening screen meanwhile, never an empty page.
      expect(view.container.querySelector('[aria-busy="true"]')?.textContent).toContain("Ouverture de votre hommage…");
      fireEvent.click(await screen.findByRole("button", { name: translate("en", "guestRecovery.retry") }));
      expect(screen.getByRole("heading", { name: translate("en", "guestRecovery.slowTitle") })).toBeTruthy();
      expect(reload).toHaveBeenCalledOnce();
      expect(store.value).toBeNull();
    });

    it("opens a draft whose Hero photo cannot be read, then reopens the photo step without losing anything", async () => {
      const fixture = revealDraft();
      const store = new MemoryStore(fixture.draft);
      // No asset: the stored photo cannot be read (the Chrome mobile case).
      const before = structuredClone(fixture.draft);
      const view = render(
        <GuestBuilderRuntime
          createStore={() => store}
          createId={() => "unused"}
          now={() => "2026-10-26T10:02:00.000Z"}
          createObjectUrl={() => "blob:never"}
          revokeObjectUrl={vi.fn()}
        />,
      );

      const action = await screen.findByRole("button", { name: translate("fr", "guestRecovery.photoAction") });
      expect(view.container.querySelector('[data-guest-builder-recovery="hero_photo_missing"]')).not.toBeNull();
      expect(screen.getByText(translate("fr", "guestRecovery.photoBody"))).toBeTruthy();
      // Nothing was written by merely showing the recovery.
      expect(store.value).toEqual(before);

      fireEvent.click(action);
      await vi.waitFor(() => {
        expect(view.container.querySelector("[data-guest-builder-recovery]")).toBeNull();
      });
      const after = store.value!;
      const flow = localContent(after).guidedFlow;
      expect(flow.T06).toBeUndefined();
      expect(flow.T07).toBeUndefined();
      expect(flow.T05).toEqual({ status: "completed" });
      expect(flow.A00).toEqual({ status: "completed", answer: "no" });
      expect(after.content).toMatchObject({ hero: { displayName: "Jeanne", shortPhrase: "Toujours dans nos cœurs" } });
      // The photo reference and its crop are kept: nothing is ever deleted.
      expect(after.photos).toEqual(before.photos);
      expect(after.language).toBe("fr");
    });
  });

  describe("M7 — A15 « Contributions des proches » in the guest Builder", () => {
    function draftAtA15() {
      const fixture = completedDraft();
      const flow = { ...localContent(fixture.draft).guidedFlow } as Record<string, unknown>;
      delete flow.A15;
      const updated = updateGuestDraftV3(fixture.draft, {
        now: "2026-10-26T10:13:00.000Z",
        content: { ...fixture.draft.content, guidedFlow: flow } as MemorialContent,
      });
      if (!updated.ok) throw new Error(updated.reason);
      return { draft: updated.draft, asset: fixture.asset };
    }

    it("shows A15 right after A13, saves only the three choices locally, resumes on the pause, keeps the rest of the draft and the Offrandes in the Preview", async () => {
      const fixture = draftAtA15();
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const before = structuredClone(store.value!.content) as unknown as Record<string, unknown>;
      vi.stubGlobal("URL", Object.assign(globalThis.URL, { createObjectURL: vi.fn(() => "blob:a15"), revokeObjectURL: vi.fn() }));
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);

      const first = render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
      await screen.findByRole("heading", { name: translate("fr", "contributionsStep.title") });
      fireEvent.click(screen.getByRole("switch", { name: new RegExp(translate("fr", "contributionsStep.condolences")) }));
      fireEvent.click(screen.getByRole("switch", { name: new RegExp(translate("fr", "contributionsStep.photos")) }));
      expect(first.container.querySelectorAll("[data-contributions-builder-preview] [data-contribution]")).toHaveLength(2);
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));
      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });

      const saved = store.value!.content as unknown as Record<string, unknown>;
      expect(saved.contributions).toEqual({ features: { condolences: true, stories: false, photos: true } });
      expect((saved.guidedFlow as Record<string, unknown>).A15).toEqual({ status: "completed" });
      // Every other key of the local draft is untouched; no example is ever stored.
      const without = (o: Record<string, unknown>, ...keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
      expect(without(saved, "contributions", "guidedFlow")).toEqual(without(before, "guidedFlow"));
      expect(without(saved.guidedFlow as Record<string, unknown>, "A15")).toEqual(before.guidedFlow);
      expect(JSON.stringify(saved)).not.toMatch(/builder-demo|Marie et Pierre|photo-demo/);

      // Resume: a fresh runtime on the same local draft rests on the pause, choices kept.
      first.unmount();
      const resumed = render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "preview.view") }));
      await screen.findByRole("button", { name: translate("fr", "preview.backToCreation") });
      const sections = [...resumed.container.querySelectorAll("[data-memorial-preview] [data-memorial-section]")].map((n) => n.getAttribute("data-memorial-section"));
      expect(sections).toContain("symbolicOfferings");
      // M8-E3 : la rubrique est dans l'Aperçu, après les Offrandes, avec la seule
      // démonstration M7 (hôte « preview ») — jamais une contribution réelle.
      expect(sections.indexOf("testimonials")).toBeGreaterThan(sections.indexOf("symbolicOfferings"));
      expect(resumed.container.querySelector('[data-memorial-preview] [data-contributions-host="preview"]')).not.toBeNull();
      expect(resumed.container.querySelector('[data-contributions-host="public"]')).toBeNull();
      expect((store.value!.content as unknown as Record<string, unknown>).contributions).toEqual({ features: { condolences: true, stories: false, photos: true } });
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe("VID-06 — A16 « Vos souvenirs en vidéo » in the guest Builder", () => {
    function draftAtA16(video?: unknown) {
      const fixture = completedDraft();
      const flow = { ...localContent(fixture.draft).guidedFlow } as Record<string, unknown>;
      delete flow.A16;
      const updated = updateGuestDraftV3(fixture.draft, {
        now: "2026-11-25T10:13:00.000Z",
        content: { ...fixture.draft.content, guidedFlow: flow, ...(video === undefined ? {} : { video }) } as MemorialContent,
      });
      if (!updated.ok) throw new Error(updated.reason);
      return { draft: updated.draft, asset: fixture.asset };
    }

    it("after a reload: shows A16 right after A15 from the local draft — titles, durations and order restored, every file to be selected again — saves locally, never touches the network", async () => {
      const video = { items: [{ id: "v-a", title: "Son anniversaire", durationSeconds: 268 }, { id: "v-b", title: null, durationSeconds: null }] };
      const fixture = draftAtA16(video);
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const before = structuredClone(store.value!.content) as unknown as Record<string, unknown>;
      vi.stubGlobal("URL", Object.assign(globalThis.URL, { createObjectURL: vi.fn(() => "blob:a16"), revokeObjectURL: vi.fn() }));
      vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);

      const view = render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
      await screen.findByRole("heading", { name: translate("fr", "videoStep.title") });
      const rows = [...view.container.querySelectorAll("[data-video-item]")];
      expect(rows.map((row) => row.getAttribute("data-video-item"))).toEqual(["v-a", "v-b"]);
      expect(rows.every((row) => row.getAttribute("data-file") === "missing")).toBe(true);
      expect(screen.getAllByText(translate("fr", "videoStep.fileMissing"))).toHaveLength(2);
      expect((rows[0]!.querySelector("input[type=text]") as HTMLInputElement).value).toBe("Son anniversaire");
      expect(view.container.querySelector("[data-video-preview] video")).toBeNull();
      expect(view.container.querySelector('[data-video-compliance="unverified"]')).not.toBeNull();

      fireEvent.change(rows[1]!.querySelector("input[type=text]")!, { target: { value: "À la plage" } });
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));
      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });

      const saved = store.value!.content as unknown as Record<string, unknown>;
      expect(saved.video).toEqual({ items: [{ id: "v-a", title: "Son anniversaire", durationSeconds: 268 }, { id: "v-b", title: "À la plage", durationSeconds: null }] });
      expect((saved.guidedFlow as Record<string, unknown>).A16).toEqual({ status: "completed" });
      const without = (o: Record<string, unknown>, ...keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
      expect(without(saved, "video", "guidedFlow")).toEqual(without(before, "video", "guidedFlow"));
      expect(JSON.stringify(saved)).not.toMatch(/blob:/);
      expect(store.assets.size).toBe(1);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe("QG 003 — the real Preview of the local draft", () => {
    it("rests after A13 on the existing pause, without the owner space, and opens the assembled Memorial", async () => {
      const fixture = completedDraft();
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const before = structuredClone(store.value);
      let sequence = 0;
      const createObjectURL = vi.fn(() => `blob:preview-${++sequence}`);
      const revokeObjectURL = vi.fn();
      vi.stubGlobal("URL", Object.assign(globalThis.URL, { createObjectURL, revokeObjectURL }));
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);

      const view = render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      expect(view.container.querySelector('[data-guest-builder-pending="post-reveal"]')).toBeTruthy();
      expect(screen.queryByText(translate("fr", "flowPause.body"))).toBeNull();
      expect(screen.queryByRole("link", { name: translate("fr", "flowPause.backToSpace") })).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: translate("fr", "preview.view") }));
      const back = await screen.findByRole("button", { name: translate("fr", "preview.backToCreation") });
      const preview = view.container.querySelector("[data-memorial-preview]")!;
      expect([...preview.querySelectorAll("[data-memorial-section]")].map((node) => node.getAttribute("data-memorial-section")))
        .toEqual(["hero", "deathNotice", "symbolicOfferings"]); // QG 016: the A10–A12 sheet is passed in this fixture — no Récit
      expect(preview.querySelector('[data-memorial-section="hero"]')?.innerHTML).toContain("blob:preview-1");
      expect(view.container.querySelector("[data-builder-screen]")?.hasAttribute("hidden")).toBe(true);

      fireEvent.click(back);
      await vi.waitFor(() => expect(view.container.querySelector("[data-memorial-preview]")).toBeNull());
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:preview-1");
      expect(screen.getByRole("heading", { name: translate("fr", "flowPause.title") })).toBeTruthy();
      expect(store.value).toEqual(before);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("offers « Voir l'aperçu » from T08 on, never on the A03 Reveal, and keeps a missing blob visible", async () => {
      const fixture = personSheetDraft();
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const before = structuredClone(store.value);
      render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} />);
      await screen.findByRole("heading", { name: translate("fr", "personSheet.title") });
      // The local blob disappears after the Builder loaded it.
      store.assets.delete(fixture.asset.localId);

      fireEvent.click(screen.getByRole("button", { name: translate("fr", "preview.view") }));
      const alert = await screen.findByText(translate("fr", "preview.unavailable"));
      expect(alert.getAttribute("role")).toBe("alert");
      expect(document.querySelector("[data-memorial-preview]")).toBeNull();
      expect(store.value).toEqual(before);

      cleanup();
      const announcement = announcementCeremonyDraft();
      const flow = localContent(announcement.draft).guidedFlow;
      delete flow.A03;
      const reveal = new MemoryStore({ ...announcement.draft, content: { ...announcement.draft.content, guidedFlow: flow } as MemorialContent });
      reveal.assets.set(announcement.asset.localId, announcement.asset);
      render(<GuestBuilderRuntime createStore={() => reveal} createId={() => "unused"} />);
      await screen.findByRole("button", { name: translate("fr", "deathNotice.editNotice") });
      expect(screen.queryByRole("button", { name: translate("fr", "preview.view") })).toBeNull();
    });
  });

  describe("QG 005-B — « Mon parcours » in the guest Builder", () => {
    function renderRuntime(store: MemoryStore) {
      let sequence = 0;
      const createObjectUrl = vi.fn(() => `blob:guest-${++sequence}`);
      const revokeObjectUrl = vi.fn();
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);
      const view = render(
        <GuestBuilderRuntime
          createStore={() => store}
          createId={() => "unused"}
          now={() => "2026-10-30T10:00:00.000Z"}
          createObjectUrl={createObjectUrl}
          revokeObjectUrl={revokeObjectUrl}
        />,
      );
      return { view, fetchSpy, revokeObjectUrl };
    }

    function openJourneyRubrique(name: string) {
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "journey.open") }));
      const panel = screen.getByRole("dialog");
      fireEvent.click(within(panel).getByRole("button", { name: new RegExp(name) }));
      return panel;
    }

    function review(label: string) {
      fireEvent.click(screen.getByRole("button", { name: `${translate("fr", "journey.review")} — ${label}` }));
    }

    it("reopens Nom et dates from the resting screen, saves it, and resumes at the notice to re-verify", async () => {
      const fixture = completedDraft();
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const { view, fetchSpy } = renderRuntime(store);

      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      const panel = openJourneyRubrique(translate("fr", "journey.section.person"));
      // The whole local Hero reads done: every person screen is reopenable.
      expect(within(panel).getAllByRole("button", { name: new RegExp(`^${translate("fr", "journey.review")} — `) }))
        .toHaveLength(6);
      review(translate("fr", "journey.screen.identity"));

      await screen.findByRole("heading", { name: translate("fr", "hero.identityTitle") });
      expect(screen.getByText(onScreen(translate("fr", "journey.revising")))).toBeTruthy();
      fireEvent.change(view.container.querySelector("#hero-display-name")!, { target: { value: "Jeanne Martin" } });
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

      // The notice shows the name: A03 is « à compléter » again and is now
      // where the family stopped — the route's own gates, with the
      // rubrique still open (its `?rubrique=`).
      await screen.findByRole("button", { name: translate("fr", "deathNotice.editNotice") });
      expect((store.value!.content as unknown as { hero: { displayName: string } }).hero.displayName).toBe("Jeanne Martin");
      expect(screen.getByRole("dialog")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "journey.finishReview") }));
      await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(screen.getByRole("button", { name: translate("fr", "deathNotice.editNotice") })).toBeTruthy();
      expect(store.value!.photos).toEqual(fixture.draft.photos);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("UX-A — a reload keeps the step, then « Continuer » goes on from there; another draft never inherits it", async () => {
      const fixture = completedDraft();
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const first = renderRuntime(store);
      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "journey.fullReviewStart") }));
      await screen.findByRole("heading", { name: translate("fr", "hero.identityTitle") });
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));
      await screen.findByRole("heading", { name: translate("fr", "hero.phraseTitle") });
      const before = structuredClone(store.value!);
      // No answer in the stored position, and nothing of it in the draft.
      const stored = JSON.stringify({ ...window.sessionStorage });
      expect(stored).toContain("phrase");
      expect(stored).not.toContain("Jeanne");
      first.view.unmount();

      const second = renderRuntime(store);
      await screen.findByRole("heading", { name: translate("fr", "hero.phraseTitle") });
      expect(screen.getByText(translate("fr", "journey.fullReviewNotice"))).toBeTruthy();
      expect(store.value).toEqual(before);
      second.view.unmount();

      const other = new MemoryStore({ ...fixture.draft, draftId: "another-draft" });
      other.assets.set(fixture.asset.localId, fixture.asset);
      renderRuntime(other);
      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
    });

    it("UX-A — a finished tribute reads 100 % on the photo screens too", async () => {
      const fixture = completedDraft();
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const { view } = renderRuntime(store);
      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      for (const id of ["photo", "crop"] as const) {
        openJourneyRubrique(translate("fr", "journey.section.person"));
        review(translate("fr", `journey.screen.${id}`));
        await screen.findByText(onScreen(translate("fr", "journey.revising")));
        // The screen is there before the move that brought it has released its lock:
        // let that move end, then click ONCE (a lost click must still fail here).
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
        expect(view.container.querySelector('[aria-hidden="true"] > div')?.getAttribute("style"))
          .toContain(`${guestHeroStepProgress(fixture.draft) * 100}%`);
        fireEvent.click(screen.getByRole("button", { name: translate("fr", "journey.resume") }));
        await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      }
      expect(store.value).toEqual(fixture.draft);
    });

    it("UX-A — « Modifier l'annonce » under a checked notice: edited unchanged, the notice stays checked", async () => {
      const fixture = completedDraft();
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      renderRuntime(store);
      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      openJourneyRubrique(translate("fr", "journey.section.deathNotice"));
      review(translate("fr", "journey.screen.announcementPreview"));
      fireEvent.click(await screen.findByRole("button", { name: translate("fr", "deathNotice.editNotice") }));
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "deathNotice.editNoticeText") }));
      await screen.findByLabelText(onScreen(translate("fr", "deathNotice.announcementTitle")));
      expect(screen.getByText(onScreen(translate("fr", "journey.revisingAndBack")))).toBeTruthy();
      expect(store.value).toEqual(fixture.draft);
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));
      await screen.findByRole("button", { name: translate("fr", "deathNotice.editNotice") });
      expect(localContent(store.value!).guidedFlow).toEqual(localContent(fixture.draft).guidedFlow);
    });

    it.each(["no", "later"] as const)(
      "Chef 03 / O04 — A00 = %s: « Modifier mon choix » reopens A00 as answered, writes nothing, and « Oui » brings the notice back",
      async (answer) => {
        const fixture = postRevealDraft(answer);
        const store = new MemoryStore(fixture.draft);
        store.assets.set(fixture.asset.localId, fixture.asset);
        renderRuntime(store);

        await screen.findByRole("heading", { name: translate("fr", "ceremony.momentTitle") });
        const revisionBefore = store.value!.revision;
        const panel = openJourneyRubrique(translate("fr", "journey.section.deathNotice"));
        fireEvent.click(
          within(panel).getByRole("button", {
            name: `${translate("fr", "journey.changeChoice")} — ${translate("fr", "journey.section.deathNotice")}`,
          }),
        );

        await screen.findByRole("heading", { name: translate("fr", "announcementChoice.title") });
        const radio = (id: string) => document.getElementById(`announcement-choice-${id}`) as HTMLInputElement;
        // UX-C — an earlier « Non » is shown as the second choice.
        expect(radio("later").checked).toBe(true);
        expect(store.value!.revision).toBe(revisionBefore);

        fireEvent.click(radio("yes"));
        fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));
        await screen.findByRole("heading", { name: translate("fr", "deathNotice.announcementTitle") });
        expect(localContent(store.value!).guidedFlow.A00).toEqual({ status: "completed", answer: "yes" });
        // Back on the notice's block, now in the route.
        const dialog = screen.getByRole("dialog");
        expect(within(dialog).getByRole("button", { name: new RegExp(`^${translate("fr", "journey.section.deathNotice")}`) })
          .getAttribute("aria-expanded")).toBe("true");
        expect(store.value!.photos).toEqual(fixture.draft.photos);
      },
    );

    it("Chef 03 / O05 — the full review from the resting screen: prefilled, « Continuer » unchanged writes nothing, way out back to the end", async () => {
      const fixture = completedDraft();
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const { view, fetchSpy } = renderRuntime(store);

      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      const before = structuredClone(store.value!);
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "journey.fullReviewStart") }));

      // 1. The very first screen, with the stored answers.
      await screen.findByRole("heading", { name: translate("fr", "hero.identityTitle") });
      expect((view.container.querySelector("#hero-display-name") as HTMLInputElement).value)
        .toBe((before.content as unknown as { hero: { displayName: string } }).hero.displayName);
      expect(screen.getByText(translate("fr", "journey.fullReviewNotice"))).toBeTruthy();

      // 2. « Continuer » without any change: the next screen, nothing rewritten.
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));
      await screen.findByRole("heading", { name: translate("fr", "hero.phraseTitle") });
      expect(store.value!.revision).toBe(before.revision);
      expect(store.value!.content).toEqual(before.content);

      // 3. Interrupted: back to where the family stood — the resting screen.
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "journey.fullReviewFinish") }));
      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      expect(store.value).toEqual(before);
      expect(store.value!.photos).toEqual(fixture.draft.photos);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    describe("UX-B — the return welcome", () => {
      const title = () => screen.queryByText(translate("fr", "resume.saved"));

      it("a voluntary return to a started draft is welcomed; « Continuer » leads to the next question, nothing is written", async () => {
        const fixture = postRevealDraft("no");
        const store = new MemoryStore(fixture.draft);
        store.assets.set(fixture.asset.localId, fixture.asset);
        const before = structuredClone(store.value);
        render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} readArrival={() => "return"} />);

        await screen.findByText(translate("fr", "resume.saved"));
        fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${translate("fr", "resume.continue")}`) }));
        await screen.findByRole("heading", { name: translate("fr", "ceremony.momentTitle") });
        expect(title()).toBeNull();
        expect(store.value).toEqual(before);
      });

      it("a reload keeps the screen the family was on", async () => {
        const fixture = postRevealDraft("no");
        const store = new MemoryStore(fixture.draft);
        store.assets.set(fixture.asset.localId, fixture.asset);
        render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} readArrival={() => "stay"} />);
        await screen.findByRole("heading", { name: translate("fr", "ceremony.momentTitle") });
        expect(title()).toBeNull();
      });

      it("reloading the welcome keeps the welcome", async () => {
        const fixture = postRevealDraft("no");
        const store = new MemoryStore(fixture.draft);
        store.assets.set(fixture.asset.localId, fixture.asset);
        const first = render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} readArrival={() => "return"} />);
        await screen.findByText(translate("fr", "resume.saved"));
        first.unmount();
        render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} readArrival={() => "stay"} />);
        expect(await screen.findByText(translate("fr", "resume.saved"))).toBeTruthy();
      });

      it("a draft with no answer yet is never welcomed back", async () => {
        const store = new MemoryStore(newDraft());
        render(<GuestBuilderRuntime createStore={() => store} createId={() => "unused"} readArrival={() => "return"} />);
        await screen.findAllByRole("heading");
        expect(title()).toBeNull();
      });
    });

    it("revises an earlier answer mid-flow and comes back to the screen where the family stopped", async () => {
      const fixture = postRevealDraft("no");
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      renderRuntime(store);

      await screen.findByRole("heading", { name: translate("fr", "ceremony.momentTitle") });
      openJourneyRubrique(translate("fr", "journey.section.person"));
      review(translate("fr", "journey.screen.phrase"));
      await screen.findByRole("heading", { name: translate("fr", "hero.phraseTitle") });
      fireEvent.change(document.querySelector("textarea")!, { target: { value: "Pour toujours" } });
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "common.continue") }));

      await screen.findByRole("heading", { name: translate("fr", "ceremony.momentTitle") });
      expect((store.value!.content as unknown as { hero: { shortPhrase: string } }).hero.shortPhrase).toBe("Pour toujours");
      expect(store.value!.photos).toEqual(fixture.draft.photos);
    });

    it("keeps « Mon parcours » after the Preview closes and changes the ambiance from it, back to the Preview", async () => {
      const fixture = completedDraft();
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const { view, fetchSpy } = renderRuntime(store);

      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "preview.view") }));
      fireEvent.click(await screen.findByRole("button", { name: translate("fr", "preview.backToCreation") }));
      await vi.waitFor(() => expect(view.container.querySelector("[data-memorial-preview]")).toBeNull());
      expect(screen.getByRole("button", { name: translate("fr", "journey.open") })).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: translate("fr", "preview.view") }));
      fireEvent.click(await screen.findByRole("button", { name: translate("fr", "preview.changeAmbiance") }));
      await screen.findByRole("button", { name: translate("fr", "hero.changeStyleConfirm") });
      expect(screen.getByText(translate("fr", "journey.revisingFromPreview"))).toBeTruthy();
      fireEvent.click(screen.getByRole("radio", { name: translate("fr", "hero.ambianceDark") }));
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "hero.changeStyleConfirm") }));

      await vi.waitFor(() => expect(view.container.querySelector("[data-memorial-preview]")).toBeTruthy());
      expect(store.value!.skinVariant).toBe("dark");
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "preview.backToCreation") }));
      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      expect(screen.getByRole("button", { name: translate("fr", "journey.open") })).toBeTruthy();
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it("leaves a revised screen opened from the Preview without changes, straight back to the Preview", async () => {
      const fixture = completedDraft();
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const before = structuredClone(store.value);
      const { view } = renderRuntime(store);

      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      fireEvent.click(screen.getByRole("button", { name: translate("fr", "preview.view") }));
      fireEvent.click(await screen.findByRole("button", { name: translate("fr", "preview.changeAmbiance") }));
      fireEvent.click(await screen.findByRole("button", { name: translate("fr", "journey.backToPreview") }));
      await vi.waitFor(() => expect(view.container.querySelector("[data-memorial-preview]")).toBeTruthy());
      expect(store.value).toEqual(before);
    });

    it("QG 008 Lot 2 — offers « Enregistrer mon hommage » under the screen, hidden with it while the Preview is open, with no network", async () => {
      const fixture = completedDraft();
      const store = new MemoryStore(fixture.draft);
      store.assets.set(fixture.asset.localId, fixture.asset);
      const { view, fetchSpy } = renderRuntime(store);

      await screen.findByRole("heading", { name: translate("fr", "flowPause.title") });
      const entry = screen.getByRole("button", { name: translate("fr", "durableSave.entry") });
      const builderScreen = entry.closest("[data-builder-screen]");
      expect(builderScreen).not.toBeNull();

      fireEvent.click(screen.getByRole("button", { name: translate("fr", "preview.view") }));
      await vi.waitFor(() => expect(view.container.querySelector("[data-memorial-preview]")).toBeTruthy());
      expect(builderScreen!.hasAttribute("hidden")).toBe(true);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });
});

describe("UX-F (F09) — « Créer un nouvel hommage » from the family space", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  function startedDraft(): GuestDraftV3 {
    const updated = updateGuestDraftV3(newDraft(), {
      now: "2026-10-26T09:01:00.000Z",
      language: "fr",
      content: { hero: { displayName: "Rani Facteur", birth: null, death: null, shortPhrase: null, photo: null } } as never,
    });
    if (!updated.ok) throw new Error(updated.reason);
    return updated.draft;
  }
  const show = (store: MemoryStore, account: string | null = "account-a", reload?: () => void) => {
    let id = 0;
    const createStore = () => store;
    const createId = () => `new-${++id}`;
    render(<GuestBuilderRuntime account={account} createStore={createStore} createId={createId} readArrival={() => "return"} {...(reload ? { reload } : {})} />);
  };

  it("opens a blank path, keeps the tribute already begun, and settles the address", async () => {
    window.history.replaceState(null, "", "/owner/creer?nouveau=1");
    const store = new MemoryStore(startedDraft());
    show(store);
    expect(await screen.findByText("Français")).toBeTruthy();
    expect(screen.queryByDisplayValue("Rani Facteur")).toBeNull();
    expect(store.value).toMatchObject({ language: null, content: {} });
    expect(store.kept).toEqual([startedDraft()]);
    expect(window.location.pathname + window.location.search).toBe("/owner/creer");
  });

  it("never falls back on the earlier tribute when the new one cannot be opened", async () => {
    window.history.replaceState(null, "", "/owner/creer?nouveau=1");
    const store = new MemoryStore(startedDraft());
    store.startNew = async () => ({ ok: false, reason: "quota_exceeded" });
    show(store);
    expect(await screen.findByRole("button", { name: /Réessayer|Try again/ })).toBeTruthy();
    expect(store.value).toEqual(startedDraft());
    expect(window.location.search).toBe("?nouveau=1");
  });

  it.each([
    ["account-a", "durableSave.entryHintSpace"],
    [null, "durableSave.entryHint"],
  ] as const)("account %s: the words fit whether the family has its account", async (account, hint) => {
    window.history.replaceState(null, "", "/creer");
    show(new MemoryStore(startedDraft()), account);
    expect(await screen.findByText(translate("fr", hint))).toBeTruthy();
  });

  it("the guest workshop never sets the guest draft aside, whatever its address says", async () => {
    window.history.replaceState(null, "", "/creer?nouveau=1");
    const store = new MemoryStore(startedDraft());
    show(store, null);
    expect(await screen.findByDisplayValue("Rani Facteur")).toBeTruthy();
    expect(store.kept).toEqual([]);
  });

  it("an older tab lets go of a guest draft an account has taken since", async () => {
    window.history.replaceState(null, "", "/creer");
    const reload = vi.fn();
    const store = new MemoryStore(startedDraft());
    show(store, null, reload);
    await screen.findByDisplayValue("Rani Facteur");
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();
    store.value = null;
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });
});
