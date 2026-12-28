// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { translate } from "@/lib/i18n/translate";
import type { Language } from "@/config/languages";
import type { PreviewPublication, PublishFromPreviewOutcome } from "@/lib/memorial/publication-preview-types";
import type { PublicationRecap } from "@/lib/memorial/publication-recap";
import { PreviewPublicationPanel } from "./PreviewPublicationPanel";

/**
 * QG 008 Lot 3 — « Publier » in the private Preview: explicit
 * confirmation, one call at a time, the selection of the Preview shown,
 * every outcome said in the family's words.
 */

afterEach(cleanup);

// 09-Q — a confirmed publication leads to its own page.
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
beforeEach(() => push.mockClear());
const CONFIRMATION = "/owner/hommages/memorial-a/publie";

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

// QG 004-B — the verification step itself is tested on its own
// (components/auth/EmailVerificationStep.test.tsx): here, only how the stage
// hosts it, and what happens once the address is proven.
vi.mock("@/components/auth/EmailVerificationStep", () => ({
  EmailVerificationStep: ({ onVerified, accountEmail }: { onVerified: () => void; accountEmail?: string | null }) => (
    <div data-email-verification="start">
      <h2 id="publication-stage-title">Confirmons votre adresse</h2>
      <p>{accountEmail}</p>
      <button type="button" onClick={onVerified}>
        (simulé) adresse prouvée
      </button>
    </div>
  ),
}));

const id = (n: number) => `5e0c2a4b-1f3d-4e6a-8b7c-${String(n).padStart(12, "0")}`;
const DIGEST = "c".repeat(64);

function publication(overrides: Partial<PreviewPublication> = {}): PreviewPublication {
  return {
    revision: 5,
    accessLevel: "avis",
    digest: DIGEST,
    gallery: { total: 2, limit: 6, selection: undefined, proposed: false, choices: [] },
    premiumSections: [],
    readiness: "publishable",
    otherActiveFreeDrafts: 0,
    ...overrides,
  };
}

/** 05-R1 — a free recap as the host derives it (lib/memorial/publication-recap.ts). */
function recap(overrides: Partial<PublicationRecap> = {}): PublicationRecap {
  return {
    offer: "free",
    ambiance: "light",
    portrait: { name: "Éléonore Vasseur", birth: { precision: "year", year: 1938 }, death: { precision: "year", year: 2026 }, photoUrl: "https://storage.test/hero", focal: { x: 0.5, y: 0.3 }, crop: { focalX: 0.5, focalY: 0.3, zoom: 1 }, cropProfile: "intemporel" },
    visible: [
      { sectionId: "hero", archived: false },
      { sectionId: "deathNotice", archived: false },
      { sectionId: "gallery", archived: false },
    ],
    galleryCount: 2,
    videoCount: null,
    previewOnlyVideoCount: 0,
    contributions: null,
    hiddenSections: [],
    ...overrides,
  };
}
const FREE_RECAP = recap();

function sevenPhotos(selection = [1, 2, 3, 4, 5, 6].map(id)): PreviewPublication["gallery"] {
  return {
    total: 7,
    limit: 6,
    selection,
    proposed: true,
    choices: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ mediaId: id(n), readUrl: `https://storage.test/${n}` })),
  };
}

/** UX-D3 — the panel is opened from its pill (jsdom has no end of page to reach). */
function openInvitation() {
  fireEvent.click(document.querySelector<HTMLButtonElement>("[data-invitation-pill]")!);
}

/** VID-15 — the gallery choice lives in the publication step, opened by « Publier ». */
function openPublication() {
  const cta = document.querySelector<HTMLButtonElement>("[data-publication-cta]");
  if (cta === null) throw new Error("no « Publier »");
  fireEvent.click(cta);
}

function renderPanel(options: { publication?: PreviewPublication; outcome?: PublishFromPreviewOutcome; recap?: PublicationRecap; language?: Language } = {}) {
  const publish = vi.fn(async () => options.outcome ?? ("published" as PublishFromPreviewOutcome));
  const reload = vi.fn(async () => true);
  const onBackToCreation = vi.fn();
  render(
    <PreviewPublicationPanel
      language={options.language ?? "fr"}
      publication={options.publication ?? publication()}
      recap={options.recap ?? FREE_RECAP}
      publish={publish}
      reload={reload}
      builderPath="/builder/memorial-a"
      onBackToCreation={onBackToCreation}
    />,
  );
  openInvitation();
  return { publish, reload, onBackToCreation };
}

describe("PreviewPublicationPanel — confirmation", () => {
  it("« Publier » opens an explicit confirmation; nothing is sent before « Confirmer »", async () => {
    const { publish } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    const dialog = screen.getByRole("dialog", { name: "Ce que vos proches découvriront" });
    // 05-R1 — the free tribute is not published « tel que vous le voyez » any more.
    expect(dialog.textContent).toContain("Voici ce qui sera réellement publié, ce qui restera privé, et pour combien de temps.");
    expect(dialog.textContent).not.toContain("tel que vous le voyez");
    expect(publish).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Confirmer la publication" })));
  });

  it("warns before a free publication when another free draft is being prepared", () => {
    renderPanel({
      publication: publication({ accessLevel: "avis", otherActiveFreeDrafts: 2 }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    expect(screen.getByText(/utilisez la publication gratuite de votre compte pour douze mois/)).toBeTruthy();
  });

  it("does not show the account warning without another free draft", () => {
    renderPanel({ publication: publication({ accessLevel: "avis", otherActiveFreeDrafts: 0 }) });
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    expect(document.querySelector("[data-free-publication-warning]")).toBeNull();
  });

  it("« Revenir à l'aperçu » and Escape close the confirmation without publishing", () => {
    const { publish } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    fireEvent.click(screen.getByRole("button", { name: "Revenir à l'aperçu" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(publish).not.toHaveBeenCalled();
  });

  it("sends ONLY the revision, the fingerprint and the selection of the Preview shown, once — double clicks are ignored", async () => {
    let finish!: (value: PublishFromPreviewOutcome) => void;
    const publish = vi.fn(() => new Promise<PublishFromPreviewOutcome>((resolve) => (finish = resolve)));
    render(
      <PreviewPublicationPanel
        language="fr"
        recap={FREE_RECAP}
        publication={publication({ gallery: sevenPhotos() })}
        publish={publish}
        reload={vi.fn(async () => true)}
        builderPath="/builder/memorial-a"
        onBackToCreation={vi.fn()}
      />,
    );
    openInvitation();
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    const confirm = screen.getByRole("button", { name: "Confirmer la publication" });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(publish).toHaveBeenCalledExactlyOnceWith(5, DIGEST, [1, 2, 3, 4, 5, 6].map(id));
    // 09-Q — the panel waits, with nothing left to press or to close.
    const waiting = screen.getByRole("dialog", { name: "Votre hommage est en cours de publication" });
    expect(waiting.querySelectorAll("button:not(:disabled), a")).toHaveLength(0);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
    await act(async () => finish("published"));
    expect(push).toHaveBeenCalledExactlyOnceWith(CONFIRMATION);
    expect(screen.queryByRole("button", { name: "Publier mon hommage" })).toBeNull();
  });

  it("no gallery choice (6 photos or fewer, complet) → no selection is sent", async () => {
    const { publish } = renderPanel();
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" }));
    await waitFor(() => expect(publish).toHaveBeenCalledExactlyOnceWith(5, DIGEST, undefined));
  });
});

describe("PreviewPublicationPanel — republication", () => {
  it("shows no republication button when the tribute is current or a video is processing", () => {
    renderPanel({ publication: publication({ readiness: "published", republication: "unchanged" }) });
    expect(screen.getByRole("heading", { name: "Votre hommage est publié" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publier mes modifications" })).toBeNull();
    cleanup();
    renderPanel({ publication: publication({ readiness: "published", republication: "waitingForVideo" }) });
    expect(screen.getByText(/Une vidéo est en cours de préparation/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publier mes modifications" })).toBeNull();
  });

  it("sends one confirmation and waits for the server before showing success", async () => {
    const { publish } = renderPanel({ publication: publication({ readiness: "published", republication: "ready" }) });
    let resolve!: (result: PublishFromPreviewOutcome) => void;
    publish.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Publier mes modifications" });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(screen.queryByRole("button", { name: "Publier mes modifications" })).toBeNull();
    expect(publish).toHaveBeenCalledExactlyOnceWith(5, DIGEST, undefined, "republish");
    expect(screen.queryByRole("heading", { name: "Votre hommage a été actualisé" })).toBeNull();
    await act(async () => resolve("republished"));
    expect(screen.getByRole("heading", { name: "Votre hommage a été actualisé" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publier mes modifications" })).toBeNull();
  });

  it("keeps the same retry action after a failure", async () => {
    const { publish } = renderPanel({ publication: publication({ readiness: "published", republication: "ready" }), outcome: "failed" });
    const button = screen.getByRole("button", { name: "Publier mes modifications" });
    fireEvent.click(button);
    expect(await screen.findByRole("dialog", { name: "La publication n’a pas abouti" })).toBeTruthy();
    publish.mockResolvedValueOnce("republished");
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    fireEvent.click(screen.getByRole("button", { name: "Publier mes modifications" }));
    expect(await screen.findByRole("heading", { name: "Votre hommage a été actualisé" })).toBeTruthy();
  });
});

describe("PreviewPublicationPanel — outcomes", () => {
  it.each(["published", "already_published"] as const)("09-Q — %s leads once to the confirmation page, which reads the database itself", async (outcome) => {
    const { reload, publish } = renderPanel({ outcome });
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" }));
    await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith(CONFIRMATION));
    expect(publish).toHaveBeenCalledOnce();
    expect(reload).not.toHaveBeenCalled();
  });

  it("T2-UX UX-10: a published tribute with its address offers « Voir mon hommage » in a new tab and « Copier l’adresse »", () => {
    const { reload } = renderPanel({ publication: publication({ readiness: "published", publicSlug: "abc123def456" }) });
    const view = screen.getByRole("link", { name: /Voir mon hommage/ });
    expect(view.getAttribute("href")).toBe("/hommage/abc123def456");
    expect(view.getAttribute("target")).toBe("_blank");
    expect(screen.getByRole("button", { name: "Copier l’adresse" })).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });

  it("preview_outdated → the Preview is reloaded and the family is told to check it", async () => {
    const { reload } = renderPanel({ outcome: "preview_outdated" });
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" }));
    expect(await screen.findByText(/l'aperçu a été actualisé/)).toBeTruthy();
    expect(reload).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Publier mon hommage" })).toBeTruthy();
  });

  it.each([
    ["free_window_closed", "Le délai de publication gratuite est dépassé."],
    ["free_quota_reached", "Vous avez déjà utilisé votre publication gratuite."],
  ] as const)("%s → its message, the draft untouched", async (outcome, message) => {
    renderPanel({ outcome });
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" }));
    expect((await screen.findByRole("alert")).textContent).toBe(message);
  });

  it("access_refused (signed in, but not this memorial's owner) → its own message, never « session expirée », no sign-in link", async () => {
    renderPanel({ outcome: "access_refused" });
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Ce compte n'a pas accès à cet hommage. Aucune publication n'a été faite.");
    expect(screen.queryByRole("link", { name: "Me reconnecter" })).toBeNull();
  });

  it("signed_out → a way to sign in again, back to this Builder", async () => {
    renderPanel({ outcome: "signed_out" });
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" }));
    const link = await screen.findByRole("link", { name: "Me reconnecter" });
    expect(link.getAttribute("href")).toBe("/login?next=%2Fbuilder%2Fmemorial-a");
  });

  it("hero_photo_required (from the server) → the reason and a way to add the photo; « Publier » disappears", async () => {
    renderPanel({ outcome: "hero_photo_required" });
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" }));
    expect((await screen.findByRole("alert")).textContent).toBe("La photo principale est nécessaire pour publier. Votre brouillon reste enregistré.");
    expect(screen.getByRole("link", { name: "Ajouter la photo principale" }).getAttribute("href")).toBe("/builder/memorial-a?etape=photo");
    expect(screen.queryByRole("button", { name: "Publier mon hommage" })).toBeNull();
  });

  it("a Preview that says hero_photo_required never offers « Publier »", () => {
    renderPanel({ publication: publication({ readiness: "hero_photo_required" }) });
    expect(screen.queryByRole("button", { name: "Publier mon hommage" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("Votre brouillon reste enregistré");
  });

  it("an already published memorial shows no « Publier »", () => {
    renderPanel({ publication: publication({ readiness: "published" }) });
    expect(screen.queryByRole("button", { name: "Publier mon hommage" })).toBeNull();
    expect(screen.getByText("Votre hommage est déjà publié.")).toBeTruthy();
  });

  it("an unavailable lifecycle state renders nothing", () => {
    const { container } = render(
      <PreviewPublicationPanel
        language="fr"
        recap={FREE_RECAP}
        publication={publication({ readiness: "unavailable" })}
        publish={vi.fn()}
        reload={vi.fn()}
        builderPath={null}
        onBackToCreation={vi.fn()}
      />,
    );
    expect(container.textContent).toBe("");
  });
});

describe("PreviewPublicationPanel — avis gallery choice", () => {
  it("6 photos or fewer: no choice is offered, even in the publication step", () => {
    renderPanel();
    openPublication();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("VID-15 — no photo choice and no form above the memorial: the choice appears only once « Publier » is clicked", () => {
    const { container } = render(
      <PreviewPublicationPanel language="fr" recap={FREE_RECAP} publication={publication({ gallery: sevenPhotos() })} publish={vi.fn()} reload={vi.fn()} builderPath={null} onBackToCreation={vi.fn()} />,
    );
    openInvitation();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(container.querySelector("[data-publication-gallery]")).toBeNull();
    openPublication();
    const dialog = screen.getByRole("dialog", { name: "Ce que vos proches découvriront" });
    expect(dialog.querySelector("[data-publication-gallery]")).not.toBeNull();
    expect(screen.getAllByRole("checkbox")).toHaveLength(7);
  });

  it("VID-15 — « Confirmer » is held while the chosen selection is being reloaded (never a stale fingerprint)", async () => {
    let finish!: (value: boolean) => void;
    const reload = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    const publish = vi.fn(async () => "published" as PublishFromPreviewOutcome);
    render(
      <PreviewPublicationPanel language="fr" recap={FREE_RECAP} publication={publication({ gallery: sevenPhotos() })} publish={publish} reload={reload} builderPath={null} onBackToCreation={vi.fn()} />,
    );
    openInvitation();
    openPublication();
    fireEvent.click(screen.getAllByRole("checkbox")[1]);
    const confirm = screen.getByRole("button", { name: "Confirmer la publication" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(publish).not.toHaveBeenCalled();
    await act(async () => finish(true));
    await waitFor(() => expect(confirm.disabled).toBe(false));
  });

  it("7 photos: the six first are checked, the 7th cannot be added while six are chosen", () => {
    renderPanel({ publication: publication({ gallery: sevenPhotos() }) });
    openPublication();
    expect(screen.getByText(/6 photos sur 7 seront publiées/)).toBeTruthy();
    const boxes = screen.getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes.map((box) => box.checked)).toEqual([true, true, true, true, true, true, false]);
    expect(boxes[6].disabled).toBe(true);
  });

  it("10-A — the Preview shows all 8 prepared photographs, the recap C announces the 6 SELECTED, never the previewed count", () => {
    // What the host now derives from the 10-A Preview: its gallery holds the 8 prepared photographs.
    const previewed = recap({ galleryCount: 8 });
    const eight: PreviewPublication["gallery"] = {
      total: 8,
      limit: 6,
      selection: [1, 2, 3, 4, 5, 6].map(id),
      proposed: true,
      choices: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ mediaId: id(n), readUrl: `https://storage.test/${n}` })),
    };
    renderPanel({ publication: publication({ gallery: eight }), recap: previewed });
    openPublication();
    const stage = document.body.textContent ?? "";
    expect(stage).toMatch(/6 photos sur 8 seront publiées/);
    expect(stage).toContain("6 photographies");
    expect(stage).toContain("2 photographies");
    expect(stage).not.toContain("8 photographies");
  });

  it("unchecking then checking reloads the Preview with the selection in the Builder's order", async () => {
    const reload = vi.fn(async () => true);
    const { rerender } = render(
      <PreviewPublicationPanel language="fr" recap={FREE_RECAP} publication={publication({ gallery: sevenPhotos() })} publish={vi.fn()} reload={reload} builderPath={null} onBackToCreation={vi.fn()} />,
    );
    openInvitation();
    openPublication();
    fireEvent.click(screen.getAllByRole("checkbox")[1]);
    await waitFor(() => expect(reload).toHaveBeenLastCalledWith([1, 3, 4, 5, 6].map(id)));
    rerender(
      <PreviewPublicationPanel language="fr" recap={FREE_RECAP} publication={publication({ gallery: { ...sevenPhotos([1, 3, 4, 5, 6].map(id)), proposed: false } })} publish={vi.fn()} reload={reload} builderPath={null} onBackToCreation={vi.fn()} />,
    );
    fireEvent.click(screen.getAllByRole("checkbox")[6]);
    await waitFor(() => expect(reload).toHaveBeenLastCalledWith([1, 3, 4, 5, 6, 7].map(id)));
  });

  it.each([
    ["fr", "Un instant…"],
    ["en", "Just a moment…"],
    ["es", "Un momento…"],
  ] as const)("shows the real reload in %s, blocks repeated changes, then returns to rest", async (language, pendingLabel) => {
    let finish!: (value: boolean) => void;
    const reload = vi.fn(() => new Promise<boolean>((resolve) => (finish = resolve)));
    const { container } = render(
      <PreviewPublicationPanel
        language={language as Language}
        recap={FREE_RECAP}
        publication={publication({ gallery: sevenPhotos() })}
        publish={vi.fn()}
        reload={reload}
        builderPath={null}
        onBackToCreation={vi.fn()}
      />,
    );
    openInvitation();
    openPublication();

    const checkbox = screen.getAllByRole("checkbox")[1];
    fireEvent.click(checkbox);
    fireEvent.click(checkbox);

    expect(reload).toHaveBeenCalledOnce();
    expect(screen.getByRole("status").textContent).toBe(pendingLabel);
    expect(container.querySelector("[data-publication-gallery-loading]")).not.toBeNull();
    expect((screen.getByRole("group") as HTMLFieldSetElement).disabled).toBe(true);

    await act(async () => finish(true));
    await waitFor(() => expect(container.querySelector("[data-publication-gallery-loading]")).toBeNull());
    expect((screen.getByRole("group") as HTMLFieldSetElement).disabled).toBe(false);
  });

  it("reports a failed reload, restores the controls, and clears the error on retry", async () => {
    const reload = vi.fn()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const { container } = render(
      <PreviewPublicationPanel
        language="fr"
        recap={FREE_RECAP}
        publication={publication({ gallery: sevenPhotos() })}
        publish={vi.fn()}
        reload={reload}
        builderPath={null}
        onBackToCreation={vi.fn()}
      />,
    );
    openInvitation();
    openPublication();

    fireEvent.click(screen.getAllByRole("checkbox")[1]);
    expect((await screen.findByRole("alert")).textContent).toBe("L’aperçu n’est pas disponible pour le moment. Réessayez dans un instant.");
    expect((screen.getByRole("group") as HTMLFieldSetElement).disabled).toBe(false);

    fireEvent.click(screen.getAllByRole("checkbox")[1]);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(2));
    expect(container.querySelector("[data-publication-gallery-error]")).toBeNull();
  });

  it("the last photo cannot be unchecked (an empty gallery choice is not a choice)", () => {
    const { reload } = renderPanel({ publication: publication({ gallery: sevenPhotos([id(3)]) }) });
    openPublication();
    fireEvent.click(screen.getAllByRole("checkbox")[2]);
    expect(reload).not.toHaveBeenCalled();
  });

  it("05-R2-B — no premium notice above the invitation any more: what stays private is said in the stage", () => {
    renderPanel({ publication: publication({ premiumSections: ["video"] }), recap: recap({ previewOnlyVideoCount: 1 }) });
    expect(document.querySelector("[data-publication-premium]")).toBeNull();
    openPublication();
    expect(screen.getByRole("dialog").querySelector("[data-publication-recap-private]")!.textContent).toContain("Vos vidéos préparées");
  });

  it("QG 004-B — an unverified address opens the verification in the same stage, nothing is published", async () => {
    const { publish } = renderPanel({
      outcome: "email_unverified",
      publication: publication({ accountEmail: "famille@exemple.fr" }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" }));
    });
    expect(publish).toHaveBeenCalledOnce();
    const dialog = await screen.findByRole("dialog", { name: "Confirmons votre adresse" }, { timeout: 3_000 });
    expect(dialog.querySelector('[data-email-verification="start"]')).not.toBeNull();
    expect(dialog.textContent).toContain("famille@exemple.fr");
    // The three steps: summary done, address current, publication to come.
    expect(dialog.querySelector("aside")!.textContent).toMatch(/Récapitulatif.*Votre adresse e-mail.*Publication/);
    expect(document.querySelector('[data-publication="done"]')).toBeNull();
  });

  it("QG 004-B — once the address is proven: « Tout est prêt. », and publishing stays the family's own click", async () => {
    const publish = vi
      .fn<(revision: number, digest: string, selection?: string[]) => Promise<PublishFromPreviewOutcome>>()
      .mockResolvedValueOnce("email_unverified")
      .mockResolvedValueOnce("published");
    render(
      <PreviewPublicationPanel language="fr" recap={FREE_RECAP} publication={publication()} publish={publish} reload={vi.fn()} builderPath={null} onBackToCreation={vi.fn()} />,
    );
    openInvitation();
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" }));
    });
    fireEvent.click(await screen.findByRole("button", { name: "(simulé) adresse prouvée" }));
    const ready = await screen.findByRole("dialog", { name: "Tout est prêt." });
    expect(publish).toHaveBeenCalledOnce();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Confirmer la publication" })));
    expect(ready.textContent).toContain("Votre adresse e-mail est confirmée.");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" }));
    });
    expect(publish).toHaveBeenCalledTimes(2);
    expect(publish).toHaveBeenLastCalledWith(5, DIGEST, undefined);
    expect(await screen.findByRole("dialog", { name: "Votre hommage est publié." })).toBeTruthy();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });
});


describe("PreviewPublicationPanel — interface A, the invitation (UX-D3)", () => {
  it("says the validated words over the Preview: no photograph, one main action, three ways to go on", () => {
    renderPanel();
    const invite = screen.getByRole("dialog", { name: "Votre hommage est prêt." });
    expect(invite.textContent).toContain("Un espace de mémoire à partager avec ceux qui vous sont chers.");
    expect(invite.querySelector("img")).toBeNull();
    expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual([
      "Fermer",
      "Publier mon hommage",
      "Poursuivre la relecture",
      "Pas maintenant",
    ]);
    // No verification form exposed at the end of the memorial.
    expect(document.querySelector("[data-email-verification]")).toBeNull();
    expect(document.querySelector("input")).toBeNull();
  });

  it("never says « prêt » when nothing can be published, and offers no useless « Publier »", async () => {
    renderPanel({ outcome: "free_quota_reached" });
    openPublication();
    fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" }));
    expect(await screen.findByRole("dialog", { name: "Votre publication gratuite est déjà utilisée." })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publier mon hommage" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Fermer" }));
    expect(screen.getByRole("button", { name: "Votre hommage est enregistré" })).toBeTruthy();
  });

  it.each([
    ["used", "publish.freeUsedTitle", "publish.freeUsedText"],
    ["expired", "publish.freeExpiredTitle", "publish.freeExpiredText"],
  ] as const)("UX-G: free publication %s — said before any confirmation, with what can really be done", (freeUnavailable, title, text) => {
    const { publish } = renderPanel({ publication: publication({ freeUnavailable }) });
    expect(screen.getByRole("dialog", { name: translate("fr", title) }).textContent).toContain(translate("fr", text));
    expect(screen.queryByRole("button", { name: "Publier mon hommage" })).toBeNull();
    expect(document.querySelector("[data-publication-confirm]")).toBeNull();
    // No offer described by the server, no key destination: neither is promised.
    expect(screen.queryByRole("button", { name: "Voir les possibilités" })).toBeNull();
    expect(document.querySelector("[data-free-unavailable-key]")).toBeNull();
    expect(document.querySelector("[data-free-unavailable-space]")!.getAttribute("href")).toBe("/owner");
    expect(screen.getByRole("button", { name: "Poursuivre la relecture" })).toBeTruthy();
    expect(publish).not.toHaveBeenCalled();
  });

  it("UX-G: a Premium tribute is never told about the free publication", () => {
    renderPanel({ publication: publication({ accessLevel: "complet", freeUnavailable: "used" }) });
    expect(document.querySelector("[data-free-unavailable]")).toBeNull();
    expect(screen.getByRole("button", { name: "Publier mon hommage" })).toBeTruthy();
  });

  it("the page stops scrolling while the stage is open, and scrolls again once it closes", () => {
    renderPanel();
    openPublication();
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(screen.getByRole("button", { name: "Revenir à l'aperçu" }));
    expect(document.body.style.overflow).toBe("");
  });
});

describe("PreviewPublicationPanel — 05-R2-B interface C, the free tribute", () => {
  it("public as a table of contents, 45 days, what stays private, sharing and the current locks", () => {
    renderPanel({
      recap: recap({
        previewOnlyVideoCount: 2,
        hiddenSections: ["story"],
        contributions: { condolences: true, stories: true, photos: true },
        visible: [
          { sectionId: "hero", archived: false },
          { sectionId: "gallery", archived: false },
          { sectionId: "testimonials", archived: false },
          { sectionId: "ceremony", archived: true },
        ],
      }),
    });
    openPublication();
    const dialog = screen.getByRole("dialog", { name: "Ce que vos proches découvriront" });
    expect(dialog.textContent).toContain("Publication · Hommage gratuit");
    const visible = dialog.querySelector("[data-publication-recap-visible]")!;
    expect([...visible.querySelectorAll("li")].map((li) => li.querySelector("span")!.textContent)).toEqual([
      "Le portrait de votre proche",
      "La galerie de souvenirs",
      "Les contributions des proches",
      "La cérémonie",
    ]);
    expect(visible.textContent).toContain("2 photographies");
    expect(visible.textContent).toContain("par un lien discret");
    expect(visible.textContent).toContain("Les condoléances de vos proches sont publiées aussitôt.");
    expect(visible.textContent).not.toMatch(/vidéo/i);

    const duration = dialog.querySelector("[data-publication-recap-duration]")!;
    expect(duration.textContent).toContain("45");
    expect(duration.textContent).toContain("jours");
    expect(duration.textContent).toContain("Chaque compte dispose d'une publication gratuite par période de 12 mois.");

    const privateBlock = dialog.querySelector("[data-publication-recap-private]")!;
    expect(privateBlock.textContent).toContain("Vos vidéos préparées");
    expect(privateBlock.textContent).toContain("L'aperçu vous les montre");
    expect(privateBlock.textContent).toContain("Le récit de vie");
    expect(privateBlock.textContent).toContain("Rubrique que vous avez masquée.");

    expect(dialog.querySelector("[data-publication-recap-share]")!.textContent).not.toContain("QR");
    expect(dialog.querySelector("[data-publication-recap-locks]")!.textContent).toContain(
      "le nom, les dates de naissance et de décès, la langue et le choix de l’annonce restent verrouillés",
    );
    expect(dialog.querySelector("[data-publication-recap-locks]")!.textContent).toContain(
      "Vos changements deviennent publics après confirmation dans l’aperçu.",
    );
    expect(dialog.textContent).not.toMatch(/republi|dix ans|archiv/i);
    expect(dialog.textContent).toContain("Hommage gratuit · visible 45 jours");
  });

  it("more than six photos: the existing choice, as a frieze, with the photos left out counted as private", () => {
    renderPanel({ publication: publication({ gallery: sevenPhotos() }) });
    openPublication();
    const dialog = screen.getByRole("dialog");
    const picker = dialog.querySelector("[data-publication-gallery]")!;
    expect(picker.querySelectorAll('input[type="checkbox"]')).toHaveLength(7);
    expect(picker.querySelectorAll("img")).toHaveLength(7);
    expect(dialog.textContent).toContain("6 photos sur 7 seront publiées. Les autres restent dans votre brouillon.");
    expect(dialog.querySelector("[data-publication-recap-private]")!.textContent).toContain("Une photographie");
    expect(dialog.querySelector("[data-publication-recap-private]")!.textContent).toContain("Conservée dans votre brouillon.");
  });

  it("empty gallery: no gallery line, no choice", () => {
    renderPanel({ recap: recap({ galleryCount: null, visible: [{ sectionId: "hero", archived: false }] }) });
    openPublication();
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector("[data-publication-recap-visible]")!.textContent).not.toContain("galerie");
    expect(dialog.querySelector("[data-publication-gallery]")).toBeNull();
    expect(dialog.textContent).toContain("1 rubrique");
  });

  it("the stage names the person and the buttons stay in the action bar", () => {
    renderPanel();
    openPublication();
    const dialog = screen.getByRole("dialog");
    expect(dialog.querySelector("header")!.textContent).toContain("Éléonore Vasseur");
    expect(dialog.querySelector("header")!.textContent).toContain("1938 – 2026");
    const confirm = screen.getByRole("button", { name: "Confirmer la publication" });
    expect(confirm.closest("footer")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Revenir à l'aperçu" }).closest("footer")).toBe(confirm.closest("footer"));
    expect(dialog.getAttribute("aria-describedby")).toBe("publication-stage-body");
  });

  it.each([["fr", "Hommage"], ["en", "Tribute"], ["es", "Homenaje"]] as const)(
    "signs « HERITAGE » and the word for a tribute, whatever the collection (%s)",
    (language, subtitle) => {
      for (const cropProfile of ["intemporel", "epure"] as const) {
        renderPanel({ language, recap: recap({ portrait: { ...FREE_RECAP.portrait!, cropProfile } }) });
        openPublication();
        const signature = document.querySelector("[role=dialog] header > p")!;
        expect([...signature.children].map((part) => part.textContent)).toEqual(["HERITAGE", subtitle]);
        cleanup();
      }
    },
  );
});

describe("PreviewPublicationPanel — 05-R2-B interface D, the complete tribute", () => {
  const COMPLETE = recap({
    offer: "complete",
    visible: [
      { sectionId: "hero", archived: false },
      { sectionId: "gallery", archived: false },
      { sectionId: "video", archived: false },
    ],
    galleryCount: 24,
    videoCount: 2,
  });
  const complete = (premiumTerm?: "active" | "inactive") =>
    publication({
      accessLevel: "complet",
      gallery: { total: 24, limit: null, selection: undefined, proposed: false, choices: [] },
      ...(premiumTerm === undefined ? {} : { premiumTerm }),
    });

  it("textual: counts, no thumbnail, no checkbox, no free-tribute rule", () => {
    renderPanel({ publication: complete("active"), recap: COMPLETE });
    openPublication();
    const dialog = screen.getByRole("dialog", { name: "Ce que vos proches découvriront" });
    expect(dialog.textContent).toContain("Publication · Hommage Premium");
    expect(dialog.textContent).toContain("24 photographies");
    expect(dialog.textContent).toContain("2 vidéos");
    expect(dialog.textContent).toContain("Seules les vidéos dont la préparation est terminée au moment de la publication y figureront.");
    expect(dialog.querySelectorAll("#publication-stage-body img")).toHaveLength(0);
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(dialog.textContent).not.toMatch(/45 jours|six photographies|12 mois/);
    expect(dialog.querySelector("[data-publication-recap-private]")).toBeNull();
  });

  it("06-F in service: ten years first, then three months of private access and twelve months of archive — no date", () => {
    renderPanel({ publication: complete("active"), recap: COMPLETE });
    openPublication();
    const dialog = screen.getByRole("dialog");
    const duration = dialog.querySelector('[data-publication-recap-duration="premium"]')!;
    expect(duration.textContent).toContain("Dix ans");
    expect(duration.textContent).toContain("à compter de la première publication");
    const steps = [...duration.querySelectorAll("ol li")].map((li) => li.textContent);
    expect(steps).toEqual([
      "Première publication",
      expect.stringContaining("Visibilité publique dix ans"),
      expect.stringContaining("Accès privé de la famille trois mois"),
      expect.stringContaining("Archivage technique douze mois"),
    ]);
    expect(duration.textContent).not.toMatch(/\b(19|20)\d\d\b|\d{1,2}\/\d{1,2}/);
    expect(dialog.textContent).toContain("Hommage Premium · visible dix ans");
  });

  it.each([["inactive"], [undefined]] as const)(
    "06-F not in service (%s): no duration is presented as a guarantee",
    (premiumTerm) => {
      renderPanel({ publication: complete(premiumTerm), recap: COMPLETE });
      openPublication();
      const dialog = screen.getByRole("dialog");
      expect(dialog.querySelector('[data-publication-recap-duration="pending"]')!.textContent).toContain(
        "Votre Hommage Premium reste visible publiquement selon les conditions de votre offre.",
      );
      expect(dialog.textContent).not.toMatch(/dix ans|trois mois|douze mois|archivage/i);
      expect(dialog.textContent).toContain("Hommage Premium — rien n'est publié avant votre confirmation.");
    },
  );

  it("a hidden section is said as private", () => {
    renderPanel({ publication: complete("active"), recap: { ...COMPLETE, hiddenSections: ["traditions"] } });
    openPublication();
    const privateBlock = screen.getByRole("dialog").querySelector("[data-publication-recap-private]")!;
    expect(privateBlock.textContent).toContain("Traditions & repères");
    expect(privateBlock.textContent).not.toContain("réservées à l'Hommage Premium");
  });

  it("« Confirmer » still sends only the revision, the fingerprint and no selection", async () => {
    const { publish } = renderPanel({ publication: complete("active"), recap: COMPLETE });
    openPublication();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" }));
    });
    expect(publish).toHaveBeenCalledExactlyOnceWith(5, DIGEST, undefined);
  });
});

describe("PreviewPublicationPanel — 05-R2-B in English and Spanish", () => {
  it.each([
    ["en", "Publish my tribute", "What your loved ones will discover", "Ten years", "45"],
    ["es", "Publicar mi homenaje", "Lo que descubrirán sus seres queridos", "Diez años", "45"],
  ] as const)("%s — both variants are translated, no raw key", (language, cta, title, years, days) => {
    renderPanel({ language, recap: recap({ previewOnlyVideoCount: 1, hiddenSections: ["story"], contributions: { condolences: true, stories: false, photos: true } }) });
    expect(document.body.textContent).not.toMatch(/publish\.|verify\.|visibility\.|\{\w+\}/);
    fireEvent.click(screen.getByRole("button", { name: cta }));
    const free = screen.getByRole("dialog", { name: title });
    expect(free.textContent).toContain(days);
    expect(free.textContent).not.toMatch(/publish\.|visibility\.|\{\w+\}/);
    cleanup();

    renderPanel({
      language,
      publication: publication({ accessLevel: "complet", premiumTerm: "active", gallery: { total: 24, limit: null, selection: undefined, proposed: false, choices: [] } }),
      recap: recap({ offer: "complete", galleryCount: 24, videoCount: 1, visible: [{ sectionId: "hero", archived: false }, { sectionId: "gallery", archived: false }, { sectionId: "video", archived: false }] }),
    });
    fireEvent.click(screen.getByRole("button", { name: cta }));
    const complete = screen.getByRole("dialog", { name: title });
    expect(complete.textContent).toContain(years);
    expect(complete.textContent).not.toMatch(/publish\.|visibility\.|\{\w+\}/);
  });
});

describe("PreviewPublicationPanel — 09-Q, a failure or a lost answer", () => {
  afterEach(() => vi.useRealTimers());

  function show(options: { publish: () => Promise<PublishFromPreviewOutcome>; reload?: () => Promise<boolean>; republish?: boolean; after?: Partial<PreviewPublication> }) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const before = publication(options.republish ? { readiness: "published", republication: "ready", publicSlug: "abc123def456" } : {});
    const publish = vi.fn(options.publish);
    const reload = vi.fn(options.reload ?? (async () => true));
    const panel = (current: PreviewPublication, language: Language = "fr") => (
      <PreviewPublicationPanel language={language} publication={current} recap={FREE_RECAP} publish={publish} reload={reload} builderPath="/builder/memorial-a" onBackToCreation={vi.fn()} />
    );
    const { rerender } = render(panel(before));
    openInvitation();
    if (!options.republish) fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    fireEvent.click(screen.getByRole("button", { name: options.republish ? "Publier mes modifications" : "Confirmer la publication" }));
    return { publish, reload, databaseSays: (overrides: Partial<PreviewPublication>) => rerender(panel({ ...before, ...overrides })) };
  }
  const lost = () => Promise.reject(new Error("network"));
  /** The answer, then the effect it starts, then its timer. */
  const settle = async (ms = 0) => {
    for (const step of [ms, 0, 0]) await act(async () => { await vi.advanceTimersByTimeAsync(step); });
  };

  it("a lost answer: the database is read three times before anything is called a failure", async () => {
    const { publish, reload } = show({ publish: lost });
    await settle();
    expect(screen.getByRole("dialog", { name: "Nous vérifions la publication" })).toBeTruthy();
    expect(reload).toHaveBeenCalledTimes(1);
    await settle(3000);
    expect(screen.queryByRole("dialog", { name: "La publication n’a pas abouti" })).toBeNull();
    await settle(3000);
    expect(screen.getByRole("dialog", { name: "La publication n’a pas abouti" })).toBeTruthy();
    expect(reload).toHaveBeenCalledTimes(3);
    expect(publish).toHaveBeenCalledOnce();
    // « Réessayer » goes back to the recap: publishing again stays an explicit gesture.
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(screen.getByRole("button", { name: "Confirmer la publication" })).toBeTruthy();
    expect(publish).toHaveBeenCalledOnce();
  });

  it("a lost answer to a publication that did happen leads to the confirmation, without a second one", async () => {
    const { publish, databaseSays } = show({ publish: lost });
    await settle();
    databaseSays({ readiness: "published", publicSlug: "abc123def456" });
    await settle();
    expect(push).toHaveBeenCalledExactlyOnceWith(CONFIRMATION);
    expect(publish).toHaveBeenCalledOnce();
  });

  it("offline: says so, never « failed », and reads again when the connection is back", async () => {
    const { reload } = show({ publish: lost, reload: async () => false });
    await settle(20_000);
    expect(screen.getByRole("dialog", { name: "Nous vérifions la publication" })).toBeTruthy();
    expect(reload).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Vérifier maintenant" }));
    await settle();
    expect(reload).toHaveBeenCalledTimes(2);
    fireEvent(window, new Event("online"));
    await settle();
    expect(reload).toHaveBeenCalledTimes(3);
  });

  it("a refusal said by the server is checked once, then announced", async () => {
    const { reload } = show({ publish: async () => "failed" });
    await settle();
    await settle();
    expect(screen.getByRole("dialog", { name: "La publication n’a pas abouti" }).textContent).toContain("Rien n’a été publié");
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("the changes of a published tribute: a lost answer is settled by the database too", async () => {
    const { databaseSays } = show({ publish: lost, republish: true });
    await settle();
    databaseSays({ republication: "unchanged" });
    await settle();
    expect(screen.getByRole("dialog", { name: "Votre hommage a été actualisé" })).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it("changes published: a light confirmation, the same address, nothing to publish again", async () => {
    show({ publish: async () => "republished", republish: true });
    await settle();
    const dialog = screen.getByRole("dialog", { name: "Votre hommage a été actualisé" });
    expect([...dialog.querySelectorAll("a")].map((link) => link.getAttribute("href"))).toEqual([
      "/hommage/abc123def456", "/owner/hommages/memorial-a/partager", "/owner",
    ]);
    expect(dialog.textContent).toContain("Son adresse et son QR code");
    expect(screen.queryByRole("button", { name: /Publier/ })).toBeNull();
    expect(push).not.toHaveBeenCalled();
  });
});
