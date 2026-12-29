// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LANGUAGES } from "@/config/languages";
import type { TributeSharing } from "@/lib/adapters/owned-memorial-list-repository";
import { NotificationRhythmForm } from "./NotificationRhythmForm";
import { PublishedMoment } from "./PublishedMoment";
import { QrDownload } from "./QrDownload";
import { ShareCard } from "./ShareCard";
import { TributeSharingPage } from "./TributeSharingPage";

const SLUG = "9f3a1c7be204";
const URL_ = `https://herelys.com/hommage/${SLUG}`;
const online = (overrides: Partial<TributeSharing> = {}): TributeSharing => ({ publicSlug: SLUG, state: "online", until: "2036-12-28T10:00:00Z", premium: true, ...overrides });
const free = (overrides: Partial<TributeSharing> = {}) => online({ premium: false, until: "2027-02-11T10:00:00Z", ...overrides });
const setNavigator = (name: "share" | "clipboard", value: unknown) => Object.defineProperty(navigator, name, { configurable: true, value });

beforeEach(() => { setNavigator("share", undefined); setNavigator("clipboard", { writeText: vi.fn(async () => {}) }); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const page = (sharing: TributeSharing, language: (typeof LANGUAGES)[number] = "fr") =>
  render(<TributeSharingPage language={language} memorialId="m1" name="Éléonore Vasseur" sharing={sharing} />);

describe("09-Q — sharing the address", () => {
  it("copies the whole address, and only says so once it is done", async () => {
    let done!: () => void;
    const writeText = vi.fn(() => new Promise<void>((resolve) => { done = resolve; }));
    setNavigator("clipboard", { writeText });
    render(<ShareCard language="fr" publicSlug={SLUG} name="Jeanne" />);
    fireEvent.click(screen.getByRole("button", { name: "Copier" }));
    expect(writeText).toHaveBeenCalledExactlyOnceWith(URL_);
    expect(screen.getByRole("status").textContent).toBe("");
    await act(async () => done());
    expect(screen.getByRole("status").textContent).toBe("Adresse copiée.");
  });

  it("without a clipboard, the full address is selected for the family to copy", async () => {
    setNavigator("clipboard", { writeText: vi.fn(async () => { throw new Error("denied"); }) });
    render(<ShareCard language="fr" publicSlug={SLUG} name="Jeanne" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copier" })));
    const field = screen.getByLabelText<HTMLInputElement>("Adresse de l’hommage");
    expect(field.value).toBe(URL_);
    expect(document.activeElement).toBe(field);
    expect(screen.queryByText("Adresse copiée.")).toBeNull();
  });

  it("« Partager » exists only with a share sheet; closing it says nothing", async () => {
    render(<ShareCard language="fr" publicSlug={SLUG} name="Jeanne" />);
    expect(screen.queryByRole("button", { name: "Partager" })).toBeNull();
    cleanup();
    const share = vi.fn(async () => { throw new DOMException("closed", "AbortError"); });
    setNavigator("share", share);
    render(<ShareCard language="fr" publicSlug={SLUG} name="Jeanne" />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Partager" })));
    expect(share).toHaveBeenCalledExactlyOnceWith({ url: URL_ });
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("WhatsApp and e-mail are plain links to the family's own applications", () => {
    render(<ShareCard language="fr" publicSlug={SLUG} name="Jeanne" />);
    expect(screen.getByRole("link", { name: "WhatsApp" }).getAttribute("href")).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(screen.getByRole("link", { name: "E-mail" }).getAttribute("href")).toMatch(/^mailto:\?subject=/);
  });
});

describe("09-Q — « Partager mon hommage »", () => {
  it("Premium: both files, engraving advice with the date, never a photograph", () => {
    const { container } = page(online());
    expect([...container.querySelectorAll("[data-qr-download]")].map((link) => link.getAttribute("href"))).toEqual([
      "/owner/hommages/m1/qr?format=png", "/owner/hommages/m1/qr?format=svg",
    ]);
    expect(container.querySelector("[data-qr-before]")?.textContent).toContain("28\u00a0décembre\u00a02036");
    expect(container.querySelector("img")).toBeNull();
  });

  it("free: the PNG, the date and the advice against engraving before the page is left, no SVG link, nothing blocked", () => {
    const { container } = page(free());
    expect(container.querySelectorAll("[data-qr-download]")).toHaveLength(1);
    expect(container.querySelector("[data-qr-svg]")?.getAttribute("data-qr-svg")).toBe("premium-only");
    expect(container.querySelector("[data-sharing-until]")?.textContent).toContain("11\u00a0février\u00a02027");
    expect(container.querySelector('[data-qr-before="free"]')?.textContent).toContain("11\u00a0février\u00a02027");
    // The date is read before the download, on the screen and by a screen reader.
    const [until, download] = [container.querySelector("[data-sharing-until]")!, container.querySelector("[data-qr-download]")!];
    expect(until.compareDocumentPosition(download) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each([["private", /privé pour le moment/], ["ended", /s’est terminée le 11 février 2027/]] as const)("%s: nothing to share, the same QR code kept", (state, notice) => {
    const drawing = page(free()).container.querySelector("[data-tribute-qr]")!.innerHTML;
    cleanup();
    const { container } = page(free({ state }));
    expect(screen.getByText(notice)).toBeTruthy();
    expect(container.querySelector("[data-tribute-share-card]")).toBeNull();
    expect(container.querySelector(`a[href="/hommage/${SLUG}"]`)).toBeNull();
    expect(container.querySelector("[data-tribute-qr]")!.innerHTML).toBe(drawing);
    expect(container.querySelectorAll("[data-qr-download]")).toHaveLength(1);
  });

  it.each(LANGUAGES)("%s: no raw key, no hole, whatever the state", (language) => {
    for (const state of ["online", "private", "ended"] as const) {
      for (const until of ["2036-12-28T10:00:00Z", null]) {
        for (const premium of [true, false]) {
          expect(page({ publicSlug: SLUG, state, until, premium }, language).container.textContent).not.toMatch(/\{\w+\}|\b(qr|share|sharePage|published)\.\w|null|undefined/);
          cleanup();
        }
      }
    }
  });
});

describe("09-Q — « Son souvenir continue de vivre. »", () => {
  it("one title, the address, the QR code, and nothing that could publish again", () => {
    const { container } = render(<PublishedMoment language="fr" memorialId="m1" name="Éléonore Vasseur" sharing={free()} photo={null} spaceHref="/owner?hommage=m1" />);
    expect(screen.getAllByRole("heading", { level: 1 }).map((title) => title.textContent)).toEqual(["Son souvenir continue de vivre."]);
    expect(screen.getByRole("link", { name: "Voir l’hommage" }).getAttribute("href")).toBe(`/hommage/${SLUG}`);
    expect(container.querySelector("form")).toBeNull();
    expect(screen.queryByRole("button", { name: /Publier/ })).toBeNull();
    const [until, download] = [container.querySelector("[data-qr-until]")!, container.querySelector("[data-qr-download]")!];
    expect(until.textContent).toContain("11\u00a0février\u00a02027");
    expect(until.compareDocumentPosition(download) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("09-Q — downloading", () => {
  const show = () => render(<QrDownload language="fr" href="/owner/hommages/m1/qr?format=png" fileName={`heritage-qr-code-${SLUG}.png`} wide />);

  it("says « prêt » once the file is there", async () => {
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("x", { headers: { "content-type": "image/png" } }));
    const { container } = show();
    await act(async () => fireEvent.click(container.querySelector("[data-qr-download]")!));
    expect(click).toHaveBeenCalledOnce();
    expect(container.querySelector("[data-qr-download-state]")?.getAttribute("data-qr-download-state")).toBe("ready");
  });

  it.each([
    ["refused", async () => new Response(null, { status: 404 })],
    ["sent to a sign-in page", async () => new Response("<html>", { headers: { "content-type": "text/html" } })],
    ["offline", async () => { throw new TypeError("offline"); }],
  ])("%s: never « prêt »", async (_label, answer) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(answer);
    const { container } = show();
    await act(async () => fireEvent.click(container.querySelector("[data-qr-download]")!));
    expect(container.querySelector("[data-qr-download-state]")?.textContent).toBe("Le téléchargement n’a pas abouti. Réessayez dans un instant.");
  });
});

describe("09-Q — « Mes notifications »", () => {
  it("shows the stored choice, saves on demand only, and says it once the server has", async () => {
    const save = vi.fn(async () => "saved" as const);
    const { container } = render(<NotificationRhythmForm language="fr" rhythm="daily" save={save} />);
    const state = () => container.querySelector("[data-notification-state]")!;
    expect(container.querySelector<HTMLInputElement>("#rhythm-daily")!.checked).toBe(true);
    fireEvent.click(container.querySelector("#rhythm-none")!);
    expect(save).not.toHaveBeenCalled();
    await act(async () => fireEvent.submit(container.querySelector("form")!));
    expect(save).toHaveBeenCalledExactlyOnceWith("none");
    expect(state().getAttribute("data-notification-state")).toBe("saved");
    fireEvent.click(container.querySelector("#rhythm-weekly")!);
    expect(state().textContent).toBe("");
    save.mockRejectedValueOnce(new Error("offline"));
    await act(async () => fireEvent.submit(container.querySelector("form")!));
    expect(state().getAttribute("data-notification-state")).toBe("failed");
  });
});
