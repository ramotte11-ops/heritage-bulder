// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { useContext, useEffect, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { translate } from "@/lib/i18n/translate";
import type { PreviewPublication, PublishFromPreview } from "@/lib/memorial/publication-preview-types";
import type { MemorialContent } from "@/types/memorial";
import { assembleMemorial } from "@/lib/memorial/assembly/assemble-memorial";
import {
  FIXTURE_DISPLAY_NAME,
  FIXTURE_READ_URL,
  fullAnnouncement,
  recordingResolver,
} from "@/lib/memorial/assembly/test-fixtures";

/**
 * Étape 3 — the Preview host around a real Builder screen (`BuilderScreen`
 * + a step using the real `useAutosave`), opening the REAL assembled
 * Memorial through `MemorialAssembly` and the real renderers. Only the
 * server action is a test double (`loadPreview`).
 */

vi.mock("next/font/google", () => ({
  Allura: () => ({ variable: "--font-heritage-contributions-signature-mock", className: "" }),
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

// « Changer l'ambiance » (correction Light / Dark) navigates through the
// journey provider, never through the host itself.
const { routerPush, useRouter } = vi.hoisted(() => {
  const push = vi.fn();
  return { routerPush: push, useRouter: vi.fn(() => ({ push, replace: vi.fn(), refresh: vi.fn() })) };
});
vi.mock("next/navigation", () => ({ useRouter }));

class StubResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", StubResizeObserver);

const { BuilderPreviewHost, PreviewEntryContext } = await import("./BuilderPreviewHost");
type HostResult = Awaited<ReturnType<React.ComponentProps<typeof BuilderPreviewHost>["loadPreview"]>>;
const { BuilderScreen } = await import("@/components/builder/BuilderScreen");
const { useAutosave } = await import("@/lib/builder/use-autosave");
const { resolveJourney } = await import("@/lib/builder/guided-flow/journey");

const OPEN = "Voir l'aperçu";
const BACK = "Retour à la création";
const UNAVAILABLE = "L’aperçu n’est pas disponible pour le moment. Réessayez dans un instant.";

let events: string[];
let mounts: number;
const scrollTo = vi.fn();

beforeEach(() => {
  events = [];
  mounts = 0;
  scrollTo.mockReset();
  window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
  Object.defineProperty(window, "scrollY", { configurable: true, value: 420 });
});
afterEach(cleanup);

/** A Guided Flow screen as the real ones are built: local content
 * state, the real autosave, the shared BuilderScreen chrome. */
function Step({ persist }: { persist: (content: MemorialContent) => Promise<{ updatedAt: string }> }) {
  const [content, setContent] = useState<MemorialContent>({});
  useAutosave({ content, persist });
  useEffect(() => {
    mounts += 1;
  }, []);
  return (
    <BuilderScreen progress={0.5}>
      <h1>Écran courant</h1>
      <input
        aria-label="champ"
        onChange={(event) => setContent({ hero: { displayName: event.target.value } } as unknown as MemorialContent)}
      />
    </BuilderScreen>
  );
}

const okPersist = (content: MemorialContent) => {
  events.push(`persist:${JSON.stringify(content)}`);
  return Promise.resolve({ updatedAt: "2026-09-24T00:00:00.000Z" });
};

async function readyResult(): Promise<HostResult> {
  const assembled = await assembleMemorial(
    { skin: "intemporel", skinVariant: "light", language: "fr", content: fullAnnouncement() },
    { resolveMedia: recordingResolver().resolve },
  );
  return { status: "ready", assembled };
}

function renderHost(options: {
  available?: boolean;
  load?: () => Promise<HostResult>;
  persist?: (content: MemorialContent) => Promise<{ updatedAt: string }>;
}) {
  const load = vi.fn(async () => {
    events.push("load");
    return options.load ? options.load() : readyResult();
  });
  const props = { available: options.available ?? true, language: "fr" as const, loadPreview: load };
  const view = render(
    <BuilderPreviewHost {...props}>
      <Step persist={options.persist ?? okPersist} />
    </BuilderPreviewHost>,
  );
  return { ...view, load, props };
}

function builderWrapper(container: HTMLElement) {
  return container.querySelector("[data-builder-screen]") as HTMLElement;
}

async function openPreview() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: OPEN }));
  });
}

// ---------------------------------------------------------------------

describe("availability — nothing before T08, on a Reveal, or without a Hero renderer", () => {
  it("not available → no control, no Preview DOM, nothing reserved", () => {
    const { container } = renderHost({ available: false });
    expect(screen.queryByRole("button", { name: OPEN })).toBeNull();
    expect(container.querySelector("[data-memorial-preview]")).toBeNull();
    expect(builderWrapper(container).hidden).toBe(false);
  });

  it("BuilderScreen outside any host shows no control at all", () => {
    render(
      <BuilderScreen progress={0.5}>
        <p>Écran</p>
      </BuilderScreen>,
    );
    expect(screen.queryByRole("button", { name: OPEN })).toBeNull();
  });

  it("available → the control sits inside BuilderScreen, with its locked label", () => {
    const { container } = renderHost({});
    const button = screen.getByRole("button", { name: OPEN });
    expect(container.querySelector("main")?.contains(button)).toBe(true);
  });

  it("the wrapper never changes with availability — the screen is never remounted", () => {
    const { rerender, props } = renderHost({ available: false });
    fireEvent.change(screen.getByLabelText("champ"), { target: { value: "garde-moi" } });
    rerender(
      <BuilderPreviewHost {...props} available>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    expect(mounts).toBe(1);
    expect((screen.getByLabelText("champ") as HTMLInputElement).value).toBe("garde-moi");
  });
});

describe("opening — flush, then a fresh server read, then full screen", () => {
  it("drains the autosave BEFORE reading the draft", async () => {
    renderHost({});
    fireEvent.change(screen.getByLabelText("champ"), { target: { value: "Éléonore" } });
    await openPreview();
    expect(events).toEqual([`persist:${JSON.stringify({ hero: { displayName: "Éléonore" } })}`, "load"]);
  });

  it("a failed flush → no read, no Preview, the Builder stays", async () => {
    const { container, load } = renderHost({ persist: () => Promise.reject(new Error("offline")) });
    fireEvent.change(screen.getByLabelText("champ"), { target: { value: "x" } });
    await openPreview();
    expect(load).not.toHaveBeenCalled();
    expect(container.querySelector("[data-memorial-preview]")).toBeNull();
    expect(builderWrapper(container).hidden).toBe(false);
    // The step's own AutosaveIndicator is not part of this fake step;
    // the host adds no second message of its own for a failed save.
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
  });

  it("aria-busy while loading", async () => {
    let release: (value: HostResult) => void = () => {};
    renderHost({ load: () => new Promise<HostResult>((resolve) => (release = resolve)) });
    await openPreview();
    expect(screen.getByRole("button", { name: "Ouverture de l'aperçu…" }).getAttribute("aria-busy")).toBe("true");
    await act(async () => release({ status: "unavailable" }));
    expect(screen.getByRole("button", { name: OPEN }).getAttribute("aria-busy")).toBe("false");
  });

  it("ready → the real Memorial full screen, the Builder hidden (not unmounted)", async () => {
    const { container } = renderHost({});
    fireEvent.change(screen.getByLabelText("champ"), { target: { value: "garde-moi" } });
    await openPreview();

    const preview = container.querySelector("[data-memorial-preview]") as HTMLElement;
    expect(preview).toBeTruthy();
    expect(preview.tagName).toBe("MAIN");
    expect(preview.querySelectorAll("[data-memorial-section]").length).toBe(5);
    // M3 — the Preview is the one host of the Offrandes: drawn, with the
    // simulated-response notice.
    const offerings = preview.querySelector('[data-memorial-section="symbolicOfferings"]') as HTMLElement;
    expect(offerings.querySelector("[data-offerings-preview] [role=note]")?.textContent).toMatch(/simulée/);
    expect(preview.querySelector(`img[src="${FIXTURE_READ_URL}"]`)).toBeTruthy();

    expect(builderWrapper(container).hidden).toBe(true);
    expect(mounts).toBe(1);
    expect((screen.getByLabelText("champ", { selector: "input" }) as HTMLInputElement).value).toBe("garde-moi");
  });

  it("only the Memorial's own <h1> is exposed while the Builder is hidden", async () => {
    const { container } = renderHost({});
    await openPreview();
    const exposed = Array.from(container.querySelectorAll("h1")).filter((h) => h.closest("[hidden]") === null);
    expect(exposed.map((h) => h.textContent)).toEqual([FIXTURE_DISPLAY_NAME]);
  });

  it("focus moves to « Retour à la création », at the top of the page", async () => {
    renderHost({});
    await openPreview();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: BACK }));
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
  });
});

describe("loading — the keepsake album, for exactly as long as the real work lasts", () => {
  const LOADING = "Ouverture de l'aperçu…";
  const loader = (container: HTMLElement) => container.querySelector("[data-preview-loading]");

  it("appears at once on the click, before the autosave drain or the read resolve", async () => {
    let release: (value: HostResult) => void = () => {};
    const { container } = renderHost({ load: () => new Promise<HostResult>((resolve) => (release = resolve)) });
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: OPEN }));
    });
    expect(loader(container)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(LOADING);
    await act(async () => release(await readyResult()));
  });

  it("stays while the read is pending, then gives way to the Preview the moment it is ready", async () => {
    let release: (value: HostResult) => void = () => {};
    const { container } = renderHost({ load: () => new Promise<HostResult>((resolve) => (release = resolve)) });
    await openPreview();
    expect(loader(container)).toBeTruthy();
    expect(container.querySelector("[data-memorial-preview]")).toBeNull();
    await act(async () => release(await readyResult()));
    expect(loader(container)).toBeNull();
    expect(container.querySelector("[data-memorial-preview]")).toBeTruthy();
  });

  it("a fast answer is never held back — no minimum duration", async () => {
    const { container } = renderHost({});
    await openPreview();
    expect(loader(container)).toBeNull();
    expect(container.querySelector("[data-memorial-preview]")).toBeTruthy();
  });

  it("repeated clicks while loading start a single attempt", async () => {
    let release: (value: HostResult) => void = () => {};
    const { load } = renderHost({ load: () => new Promise<HostResult>((resolve) => (release = resolve)) });
    const button = screen.getByRole("button", { name: OPEN });
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
      fireEvent.click(button);
    });
    await waitFor(() => expect(screen.getByRole("button", { name: LOADING })).toBeTruthy());
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => release(await readyResult()));
  });

  it("an unavailable Preview removes the album, shows the message, and permits another attempt", async () => {
    let answer: HostResult = { status: "unavailable" };
    const { container, load } = renderHost({ load: async () => answer });
    await openPreview();
    expect(loader(container)).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe(UNAVAILABLE);

    answer = await readyResult();
    await openPreview();
    expect(load).toHaveBeenCalledTimes(2);
    expect(container.querySelector("[data-memorial-preview]")).toBeTruthy();
  });

  it("a failed autosave drain removes the album and keeps the Builder", async () => {
    const { container } = renderHost({ persist: () => Promise.reject(new Error("offline")) });
    fireEvent.change(screen.getByLabelText("champ"), { target: { value: "x" } });
    await openPreview();
    expect(loader(container)).toBeNull();
    expect(builderWrapper(container).hidden).toBe(false);
  });

  it.each([
    ["en", "Opening preview…"],
    ["es", "Abriendo la vista previa…"],
  ] as const)("speaks the Builder's language (%s)", async (language, text) => {
    let release: (value: HostResult) => void = () => {};
    render(
      <BuilderPreviewHost
        available
        language={language}
        loadPreview={() => new Promise<HostResult>((resolve) => (release = resolve))}
      >
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: language === "en" ? "View preview" : "Ver vista previa" }));
    });
    expect(screen.getByRole("status").textContent).toBe(text);
    await act(async () => release({ status: "unavailable" }));
  });

  it("uses pure CSS and honours prefers-reduced-motion", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "PreviewLoading.module.css"), "utf8");
    expect(css).toMatch(/\.veil \{\s*composes: veil from "[./]+\/feedback\/arriving\.module\.css";/);
    const shared = readFileSync(path.resolve(import.meta.dirname, "../../feedback/arriving.module.css"), "utf8");
    expect(shared.slice(shared.indexOf("@media (prefers-reduced-motion: reduce)"))).toMatch(/\.veil,\s*\.rise\s*\{\s*animation: none;/);
    const tsx = readFileSync(path.resolve(import.meta.dirname, "PreviewLoading.tsx"), "utf8");
    expect(tsx).not.toMatch(/from "(framer-motion|motion|lottie[^"]*|gsap)"/);
    expect(tsx).not.toMatch(/setTimeout|setInterval/);
  });
});

describe("unavailable — never a false or empty Memorial", () => {
  it.each<[string, () => Promise<HostResult>]>([
    ["unavailable", () => Promise.resolve({ status: "unavailable" })],
    ["locked", () => Promise.resolve({ status: "locked" })],
    ["a refused/failed action", () => Promise.reject(new Error("Preview refused."))],
  ])("%s → stays in the Builder with preview.unavailable", async (_label, load) => {
    const { container } = renderHost({ load });
    await openPreview();
    expect(container.querySelector("[data-memorial-preview]")).toBeNull();
    expect(builderWrapper(container).hidden).toBe(false);
    expect(screen.getByRole("alert").textContent).toBe(UNAVAILABLE);
  });

  it("the alert clears on the next attempt", async () => {
    let answer: HostResult = { status: "unavailable" };
    renderHost({ load: async () => answer });
    await openPreview();
    expect(screen.queryByText(UNAVAILABLE)).toBeTruthy();
    answer = await readyResult();
    await openPreview();
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
  });
});

describe("return — same screen, same state, same place", () => {
  it("« Retour à la création » restores the Builder exactly, scroll and focus included", async () => {
    const { container } = renderHost({});
    fireEvent.change(screen.getByLabelText("champ"), { target: { value: "garde-moi" } });
    await openPreview();
    fireEvent.click(screen.getByRole("button", { name: BACK }));

    expect(container.querySelector("[data-memorial-preview]")).toBeNull();
    expect(builderWrapper(container).hidden).toBe(false);
    expect(mounts).toBe(1);
    expect((screen.getByLabelText("champ") as HTMLInputElement).value).toBe("garde-moi");
    expect(scrollTo).toHaveBeenLastCalledWith(0, 420);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: OPEN }));
  });

  it("Escape closes the Preview", async () => {
    const { container } = renderHost({});
    await openPreview();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(container.querySelector("[data-memorial-preview]")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: OPEN }));
  });

  it("re-opening flushes and reads again — a fresh assembly (and signed URL) every time", async () => {
    const { load } = renderHost({});
    await openPreview();
    fireEvent.click(screen.getByRole("button", { name: BACK }));
    fireEvent.change(screen.getByLabelText("champ"), { target: { value: "modifié" } });
    await openPreview();
    expect(load).toHaveBeenCalledTimes(2);
    expect(events.filter((e) => e === "load")).toHaveLength(2);
    expect(events[events.length - 2]).toBe(`persist:${JSON.stringify({ hero: { displayName: "modifié" } })}`);
    await waitFor(() => expect(screen.getByRole("button", { name: BACK })).toBeTruthy());
  });
});

describe("correction Light / Dark — « Changer l'ambiance » in the Preview", () => {
  const CHANGE = "Changer l'ambiance";
  const journey = { snapshot: resolveJourney(fullAnnouncement()), builderPath: "/builder/m-1", skinVariant: "light" as const };

  function RevealScreen() {
    return <h1>Écran T08</h1>;
  }

  beforeEach(() => routerPush.mockClear());

  it("a discreet link in the Preview's bar opens T08 for revision", async () => {
    render(
      <BuilderPreviewHost available language="fr" loadPreview={readyResult} journey={journey}>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    await openPreview();
    fireEvent.click(screen.getByRole("button", { name: CHANGE }));
    await waitFor(() => expect(routerPush).toHaveBeenCalledWith("/builder/m-1?etape=reveal&rubrique=person&apercu=1"));
  });

  it("13-L6 R02 — Épure has a single ambiance (V1): no « Changer l'ambiance » in its Preview; Intemporel keeps it", async () => {
    async function epureResult(): Promise<HostResult> {
      const assembled = await assembleMemorial(
        { skin: "epure", skinVariant: "light", language: "fr", content: fullAnnouncement() },
        { resolveMedia: recordingResolver().resolve },
      );
      return { status: "ready", assembled };
    }
    const view = render(
      <BuilderPreviewHost available language="fr" loadPreview={epureResult} journey={journey}>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    await openPreview();
    expect(screen.queryByRole("button", { name: CHANGE })).toBeNull();
    // « Retour à la création » stays, as a real button.
    expect(screen.getByRole("button", { name: BACK }).tagName).toBe("BUTTON");
    view.unmount();
    render(
      <BuilderPreviewHost available language="fr" loadPreview={readyResult} journey={journey}>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    await openPreview();
    expect(screen.getByRole("button", { name: CHANGE })).toBeTruthy();
  });

  it("recette Builder V1 — the Preview closes when the route brings T08 under revision, even through the same screen component", async () => {
    const view = render(
      <BuilderPreviewHost available language="fr" loadPreview={readyResult} journey={journey}>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    await openPreview();
    // The host outlives `?etape=` navigations: same element type, but another screen (T08 under revision).
    view.rerender(
      <BuilderPreviewHost
        available={false}
        language="fr"
        loadPreview={readyResult}
        journey={{ ...journey, snapshot: resolveJourney(fullAnnouncement(), "reveal"), returnToPreview: true }}
      >
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    expect(view.container.querySelector("[data-memorial-preview]")).toBeNull();
    expect(builderWrapper(view.container).hidden).toBe(false);
  });

  it("recette Builder V1 — back from T08 (`openOnArrival`): the Preview opens again, through the drained autosave and a fresh read, once", async () => {
    const load = vi.fn(readyResult);
    const view = render(
      <BuilderPreviewHost available language="fr" loadPreview={load} journey={journey} openOnArrival>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    await waitFor(() => expect(view.container.querySelector("[data-memorial-preview]")).not.toBeNull());
    expect(load).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: BACK }));
    expect(view.container.querySelector("[data-memorial-preview]")).toBeNull();
    // A later re-render of the same arrival (router.refresh) never reopens it on its own.
    view.rerender(
      <BuilderPreviewHost available language="fr" loadPreview={load} journey={journey} openOnArrival>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    await act(async () => {});
    expect(view.container.querySelector("[data-memorial-preview]")).toBeNull();
    expect(load).toHaveBeenCalledOnce();
  });

  it("recette Builder V1 — `openOnArrival` where the Preview is not available opens nothing", async () => {
    const load = vi.fn(readyResult);
    render(
      <BuilderPreviewHost available={false} language="fr" loadPreview={load} journey={journey} openOnArrival>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    await act(async () => {});
    expect(load).not.toHaveBeenCalled();
  });

  it("the Preview closes once the route brings T08 — never left covering it", async () => {
    const view = render(
      <BuilderPreviewHost available language="fr" loadPreview={readyResult} journey={journey}>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    await openPreview();
    expect(builderWrapper(view.container).hidden).toBe(true);

    view.rerender(
      <BuilderPreviewHost available={false} language="fr" loadPreview={readyResult} journey={journey}>
        <RevealScreen />
      </BuilderPreviewHost>,
    );
    expect(builderWrapper(view.container).hidden).toBe(false);
    expect(screen.getByRole("heading", { name: "Écran T08" })).toBeTruthy();
    expect(view.container.querySelector("[data-memorial-preview]")).toBeNull();
    expect(scrollTo).toHaveBeenLastCalledWith(0, 0);
  });

  it("without a journey there is no link (and no navigation)", async () => {
    renderHost({});
    await openPreview();
    expect(screen.getByRole("button", { name: BACK })).toBeTruthy();
    expect(screen.queryByRole("button", { name: CHANGE })).toBeNull();
  });
});

describe("never a navigation, never a second rendering system", () => {
  const CODE = ["BuilderPreviewHost.tsx", "PreviewEntry.tsx"]
    .map((file) => readFileSync(path.resolve(import.meta.dirname, file), "utf8"))
    .join("\n")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

  it("no router, no refresh, no navigation", () => {
    expect(CODE).not.toMatch(/next\/navigation|useRouter|router\.|refresh\(|location\./);
  });

  it("renders only through MemorialAssembly — never the legacy MemorialPreview or demo data", () => {
    expect(CODE).toMatch(/<MemorialAssembly /);
    expect(CODE).not.toMatch(/\bMemorialPreview\b|demo-memorials|qg-runtime-demo|BuilderPreviewLayout/);
  });
});

describe("QG 008 Lot 3 — « Publier » exists only where the page asks for it", () => {
  const PUBLICATION = {
    revision: 4,
    accessLevel: "avis" as const,
    digest: "b".repeat(64),
    gallery: { total: 0, limit: 6, selection: undefined, proposed: false, choices: [] },
    premiumSections: [],
    readiness: "publishable" as const,
    otherActiveFreeDrafts: 0,
  };
  async function withPublication(): Promise<HostResult> {
    const ready = await readyResult();
    return { ...(ready as Extract<HostResult, { status: "ready" }>), publication: PUBLICATION };
  }

  it("without a `publish` action (guest Builder, pilots) there is no « Publier », even if the Preview describes a publication", async () => {
    renderHost({ load: withPublication });
    fireEvent.click(screen.getByRole("button", { name: OPEN }));
    await screen.findByRole("button", { name: BACK });
    expect(screen.queryByRole("button", { name: "Publier mon hommage" })).toBeNull();
  });

  it("with a `publish` action, the Preview offers « Publier », and closing the Preview drops it", async () => {
    const publish = vi.fn();
    render(
      <BuilderPreviewHost available language="fr" loadPreview={withPublication} publish={publish}>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    fireEvent.click(screen.getByRole("button", { name: OPEN }));
    fireEvent.click(await screen.findByRole("button", { name: "Votre hommage est prêt" }));
    expect(screen.getByRole("button", { name: "Publier mon hommage" })).toBeTruthy();
    expect(publish).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: BACK }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Publier mon hommage" })).toBeNull());
  });

  it("05-R1 — the confirmation recaps the Preview the server assembled (free variant)", async () => {
    render(
      <BuilderPreviewHost available language="fr" loadPreview={withPublication} publish={vi.fn()}>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    fireEvent.click(screen.getByRole("button", { name: OPEN }));
    fireEvent.click(await screen.findByRole("button", { name: "Votre hommage est prêt" }));
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    const dialog = screen.getByRole("dialog", { name: "Ce que vos proches découvriront" });
    const visible = dialog.querySelector("[data-publication-recap-visible]")!;
    expect(visible.querySelector('[data-section="hero"]')!.textContent).toBe("Le portrait de votre proche");
    expect(dialog.querySelector("[data-publication-recap-duration]")!.textContent).toContain("45");
    expect(dialog.textContent).not.toContain("tel que vous le voyez");
  });

  describe("UX-F — « Publier » outside the Preview", () => {
    function Outside() {
      const entry = useContext(PreviewEntryContext);
      const publication = entry?.publication;
      return (
        <BuilderScreen progress={1}>
          <h1>Fin du parcours</h1>
          <button type="button" disabled={entry?.busy} onClick={() => publication !== undefined && "start" in publication && publication.start()}>
            Publier directement
          </button>
          <p data-state="">{JSON.stringify({ publication: publication === undefined ? null : Object.keys(publication), now: entry?.publishedNow })}</p>
        </BuilderScreen>
      );
    }
    const state = () => JSON.parse(document.querySelector("[data-state]")!.textContent!);
    function show(publication: Partial<PreviewPublication> = {}, publish: PublishFromPreview = vi.fn(async () => "published" as const)) {
      const load = vi.fn(async () => ({ ...(await withPublication()), publication: { ...PUBLICATION, ...publication } }) as HostResult);
      render(
        <BuilderPreviewHost available language="fr" loadPreview={load} publish={publish} draftRevision={4} draftContent={{}}>
          <Outside />
        </BuilderPreviewHost>,
      );
      const button = screen.getByRole("button", { name: "Publier directement" });
      button.focus();
      fireEvent.click(button);
      return { load, publish, button };
    }

    it("opens the confirmation at once, on the same server read; nothing is sent before « Confirmer »", async () => {
      const { load, publish } = show();
      await screen.findByRole("dialog", { name: "Ce que vos proches découvriront" });
      expect(load).toHaveBeenCalledOnce();
      expect(publish).not.toHaveBeenCalled();
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" })));
      expect(publish).toHaveBeenCalledExactlyOnceWith(4, PUBLICATION.digest, undefined);
      expect(await screen.findByRole("dialog", { name: translate("fr", "publish.done") })).toBeTruthy();
      expect(state()).toEqual({ publication: ["start"], now: true });
    });

    it.each(["« Retour »", "Échap"])("%s leaves without publishing, back to the same screen and button", async (way) => {
      const { publish, button } = show();
      await screen.findByRole("dialog", { name: "Ce que vos proches découvriront" });
      if (way === "Échap") fireEvent.keyDown(document.body, { key: "Escape" });
      else fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Retour" }));
      await waitFor(() => expect(document.querySelector("[data-memorial-preview]")).toBeNull());
      expect(document.activeElement).toBe(button);
      expect(publish).not.toHaveBeenCalled();
      expect(state().now).toBe(false);
    });

    it("changes to publish: their own panel, already open", async () => {
      show({ readiness: "published", republication: "ready" });
      expect(await screen.findByRole("button", { name: "Publier mes modifications" })).toBeTruthy();
    });

    it("refused by the server: said, and no longer proposed as ready", async () => {
      show({}, vi.fn(async () => "free_window_closed" as const));
      await screen.findByRole("dialog", { name: "Ce que vos proches découvriront" });
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Confirmer la publication" })));
      expect(screen.getByRole("alert").textContent).toBe(translate("fr", "publish.windowClosed"));
      expect(document.querySelector("[data-memorial-preview]")).toBeTruthy();
      expect(state().now).toBe(false);
    });

    it("the guest host only knows the way to sign in; a host that publishes nothing offers nothing", () => {
      const { unmount } = render(
        <BuilderPreviewHost available language="fr" loadPreview={withPublication} signInHref="/brouillon/sauvegarder?langue=fr"><Outside /></BuilderPreviewHost>,
      );
      expect(state().publication).toEqual(["signInHref", "signedIn"]);
      unmount();
      render(<BuilderPreviewHost available language="fr" loadPreview={withPublication}><Outside /></BuilderPreviewHost>);
      expect(state().publication).toBeNull();
    });
  });

  it("a gallery choice reloads the Preview through the same server read, with the selection", async () => {
    const id = (n: number) => `5e0c2a4b-1f3d-4e6a-8b7c-${String(n).padStart(12, "0")}`;
    const choices = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ mediaId: id(n), readUrl: FIXTURE_READ_URL }));
    const load = vi.fn(async (selection?: string[]) => {
      const ready = await readyResult();
      return {
        ...(ready as Extract<HostResult, { status: "ready" }>),
        publication: { ...PUBLICATION, gallery: { total: 7, limit: 6, selection: selection ?? [1, 2, 3, 4, 5, 6].map(id), proposed: selection === undefined, choices } },
      };
    });
    render(
      <BuilderPreviewHost available language="fr" loadPreview={load} publish={vi.fn()}>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    fireEvent.click(screen.getByRole("button", { name: OPEN }));
    // VID-15 — the choice is made in the publication step, opened by « Publier ».
    fireEvent.click(await screen.findByRole("button", { name: "Votre hommage est prêt" }));
    fireEvent.click(screen.getByRole("button", { name: "Publier mon hommage" }));
    const boxes = await screen.findAllByRole("checkbox");
    expect(boxes).toHaveLength(7);
    fireEvent.click(boxes[0]);
    await waitFor(() => expect(load).toHaveBeenLastCalledWith([2, 3, 4, 5, 6].map(id)));
  });

  it("VID-15 — the Preview opens on the memorial (Hero first); « Publier » and no photo form come only AFTER it", async () => {
    const id = (n: number) => `5e0c2a4b-1f3d-4e6a-8b7c-${String(n).padStart(12, "0")}`;
    const choices = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ mediaId: id(n), readUrl: FIXTURE_READ_URL }));
    const load = vi.fn(async () => {
      const ready = await readyResult();
      return {
        ...(ready as Extract<HostResult, { status: "ready" }>),
        publication: { ...PUBLICATION, gallery: { total: 7, limit: 6, selection: [1, 2, 3, 4, 5, 6].map(id), proposed: true, choices } },
      };
    });
    const { container } = render(
      <BuilderPreviewHost available language="fr" loadPreview={load} publish={vi.fn()}>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    fireEvent.click(screen.getByRole("button", { name: OPEN }));
    fireEvent.click(await screen.findByRole("button", { name: "Votre hommage est prêt" }));
    const cta = screen.getByRole("button", { name: "Publier mon hommage" });
    const preview = container.querySelector("[data-memorial-preview]")!;
    const firstSection = preview.querySelector("[data-memorial-section]")!;
    expect(firstSection.getAttribute("data-memorial-section")).toBe("hero");
    // The memorial precedes the publication panel in the document order.
    expect(firstSection.compareDocumentPosition(cta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
    expect(preview.querySelector("[data-publication-gallery]")).toBeNull();
  });
});

describe("QG 008 Lot 3 (E1) — the main photo is needed to publish", () => {
  const HERO_REQUIRED = "La photo principale est nécessaire pour publier. Votre brouillon reste enregistré.";
  const journey = { snapshot: resolveJourney(fullAnnouncement()), builderPath: "/builder/m-1", skinVariant: "light" as const };

  it("hero_photo_required → stays in the Builder, says why (draft saved), links to the photo screen; no Preview, no « Publier »", async () => {
    const publish = vi.fn();
    render(
      <BuilderPreviewHost
        available
        language="fr"
        loadPreview={async () => ({ status: "hero_photo_required" as const })}
        publish={publish}
        journey={journey}
      >
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    fireEvent.click(screen.getByRole("button", { name: OPEN }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(HERO_REQUIRED);
    expect(alert.textContent).not.toContain(UNAVAILABLE);
    expect(screen.getByRole("link", { name: "Ajouter la photo principale" }).getAttribute("href")).toBe("/builder/m-1?etape=photo");
    expect(screen.queryByRole("button", { name: BACK })).toBeNull();
    expect(screen.queryByRole("button", { name: "Publier mon hommage" })).toBeNull();
    expect(publish).not.toHaveBeenCalled();
  });

  it("any other refusal keeps the generic message, without the photo link", async () => {
    render(
      <BuilderPreviewHost available language="fr" loadPreview={async () => ({ status: "unavailable" as const })} journey={journey}>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    fireEvent.click(screen.getByRole("button", { name: OPEN }));
    expect((await screen.findByRole("alert")).textContent).toBe(UNAVAILABLE);
    expect(screen.queryByRole("link", { name: "Ajouter la photo principale" })).toBeNull();
  });

  it("without a route (no journey) the reason is still said, with no link", async () => {
    render(
      <BuilderPreviewHost available language="fr" loadPreview={async () => ({ status: "hero_photo_required" as const })}>
        <Step persist={okPersist} />
      </BuilderPreviewHost>,
    );
    fireEvent.click(screen.getByRole("button", { name: OPEN }));
    expect((await screen.findByRole("alert")).textContent).toBe(HERO_REQUIRED);
    expect(screen.queryByRole("link", { name: "Ajouter la photo principale" })).toBeNull();
  });
});
