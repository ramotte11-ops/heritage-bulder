import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadFamilySpace, loadTributePhotos, redirect, notFound, rpc } = vi.hoisted(() => ({
  loadFamilySpace: vi.fn(), loadTributePhotos: vi.fn(), rpc: vi.fn(),
  redirect: vi.fn((url: string) => { throw new Error(`REDIRECT:${url}`); }),
  notFound: vi.fn(() => { throw new Error("NOT_FOUND"); }),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "", className: "" });
  return { Allura: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font, Playfair_Display: font, Inter: font };
});
vi.mock("next/navigation", () => ({ redirect, notFound }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "accept-language": accepted }) }));
vi.mock("@/lib/owner/load-family-space", () => ({ loadFamilySpace }));
vi.mock("@/lib/owner/load-tribute-photos", () => ({ loadTributePhotos }));
vi.mock("@/lib/media/server-media-engine", () => ({ createServerMediaEngineDeps: () => ({}) }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => ({ rpc }) }));
vi.mock("@/lib/auth/heritage-session", () => ({ getHeritageActor: vi.fn() }));
vi.mock("@/app/auth/actions", () => ({ signOut: vi.fn() }));

const { default: PublishedPage } = await import("./publie/page");
const { default: SharePage } = await import("./partager/page");
const { default: NotificationsPage } = await import("@/app/owner/notifications/page");
const { saveNotificationRhythmAction } = await import("@/app/owner/notifications/actions");
const { getHeritageActor } = await import("@/lib/auth/heritage-session");
const { UnavailablePage } = await import("@/components/unavailable/UnavailablePage");
const { default: FamilyPageNotFound } = await import("@/app/owner/not-found");
const { default: UnknownFamilyPage } = await import("@/app/owner/[...inconnu]/page");
const { default: WorkshopNotFound } = await import("@/app/builder/[memorialId]/not-found");
const { sanitizeReturnPath } = await import("@/lib/auth/return-path");

let accepted = "";
const OWN = "11111111-1111-4111-8111-111111111111";
const OTHER = "99999999-9999-4999-8999-999999999999";
const SLUG = "9f3a1c7be204";
const PHOTO = "https://storage.test/portrait?token=1";
const actor = { audience: "owner", owner: { id: "owner-1" } };

function ready(state: string | null, language = "fr") {
  loadFamilySpace.mockResolvedValue({
    status: "ready", email: "famille@example.com", actor,
    tributes: [{
      id: OWN, displayName: "Jeanne Martin", language, state: "published", years: null, photo: null, publicSlug: null, freeDeadlines: null,
      ...(state === null ? {} : { sharing: { publicSlug: SLUG, state, until: "2036-12-28T10:00:00Z", premium: true } }),
    }],
  });
}
type Page = typeof PublishedPage | typeof SharePage;
async function render(page: Page, memorialId = OWN, search: Record<string, string> = {}) {
  const { renderToStaticMarkup } = await import("react-dom/server");
  return renderToStaticMarkup(await page({ params: Promise.resolve({ memorialId }), searchParams: Promise.resolve(search) }));
}

beforeEach(() => {
  vi.clearAllMocks();
  accepted = "";
  loadTributePhotos.mockResolvedValue(new Map([[OWN, { readUrl: PHOTO, frame: null }]]));
});

describe("09-Q — the two pages of a published tribute", () => {
  it.each([["publie", PublishedPage], ["partager", SharePage]] as const)("%s: signed out, comes back to this very page after signing in", async (name, page) => {
    loadFamilySpace.mockResolvedValue({ status: "visitor" });
    const target = `/owner/hommages/${OWN}/${name}`;
    await expect(render(page)).rejects.toThrow(`REDIRECT:/login?next=${target}`);
    expect(sanitizeReturnPath(target)).toBe(target);
  });

  it.each([["publie", PublishedPage], ["partager", SharePage]] as const)("%s: the same 404 for someone else's tribute and one never published", async (_name, page) => {
    ready("online");
    await expect(render(page, OTHER)).rejects.toThrow("NOT_FOUND");
    ready(null);
    await expect(render(page)).rejects.toThrow("NOT_FOUND");
    loadFamilySpace.mockResolvedValue({ status: "error", email: null });
    await expect(render(page)).rejects.toThrow("NOT_FOUND");
  });

  it("publie: the portrait and one main title; without its photo, the page still stands", async () => {
    ready("online");
    const html = await render(PublishedPage);
    expect(html).toContain(PHOTO);
    expect(html.match(/<h1/g)).toHaveLength(1);
    vi.spyOn(console, "error").mockImplementation(() => {});
    loadTributePhotos.mockRejectedValueOnce(new Error("storage down"));
    const without = await render(PublishedPage);
    expect(without).toContain("Son souvenir continue de vivre.");
    expect(without).not.toContain("<img");
  });

  it("publie: private or over, leads to « Partager mon hommage »", async () => {
    for (const state of ["private", "ended"]) {
      ready(state);
      await expect(render(PublishedPage)).rejects.toThrow(`REDIRECT:/owner/hommages/${OWN}/partager`);
    }
  });

  it("partager: no photograph, none even asked for", async () => {
    ready("online");
    const html = await render(SharePage);
    expect(html).not.toContain("<img");
    expect(loadTributePhotos).not.toHaveBeenCalled();
    expect(html.match(/<h1/g)).toHaveLength(1);
    expect(html).toContain(`href="/owner?hommage=${OWN}"`);
  });

  it("the family's language, or the one asked for", async () => {
    ready("online", "es");
    expect(await render(SharePage)).toContain('lang="es"');
    expect(await render(SharePage, OWN, { langue: "en" })).toContain('lang="en"');
  });
});

describe("09-Q — « Mes notifications »", () => {
  const renderNotifications = async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    return renderToStaticMarkup(await NotificationsPage({ searchParams: Promise.resolve({}) }));
  };

  it("signed out: signs in, then comes back", async () => {
    loadFamilySpace.mockResolvedValue({ status: "visitor" });
    await expect(renderNotifications()).rejects.toThrow("REDIRECT:/login?next=/owner/notifications");
  });

  it("shows the stored rhythm of the signed-in family", async () => {
    ready("online");
    rpc.mockResolvedValue({ data: "weekly", error: null });
    const html = await renderNotifications();
    expect(rpc).toHaveBeenCalledExactlyOnceWith("read_family_digest_rhythm_v1", { p_owner_id: "owner-1" });
    expect(html).toMatch(/<input[^>]*checked=""[^>]*value="weekly"|<input[^>]*value="weekly"[^>]*checked=""/);
  });

  it("unreadable (or migration not applied yet): says so, never shows a choice that may be wrong", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    ready("online");
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "not found" } });
    const html = await renderNotifications();
    expect(html).toContain('role="alert"');
    expect(html).not.toContain("<form data-notification");
    expect(html).not.toContain('type="radio"');
  });

  it("saves for the session's own family only, and only known rhythms", async () => {
    vi.mocked(getHeritageActor).mockResolvedValue(actor as never);
    rpc.mockResolvedValue({ data: "none", error: null });
    await expect(saveNotificationRhythmAction("none")).resolves.toBe("saved");
    expect(rpc).toHaveBeenCalledExactlyOnceWith("set_family_digest_rhythm_v1", { p_owner_id: "owner-1", p_rhythm: "none" });
    for (const value of ["hourly", null, { p_owner_id: "x" }]) await expect(saveNotificationRhythmAction(value)).resolves.toBe("failed");
    vi.mocked(getHeritageActor).mockResolvedValue({ audience: "visitor" } as never);
    await expect(saveNotificationRhythmAction("daily")).resolves.toBe("failed");
    expect(rpc).toHaveBeenCalledOnce();
  });
});

describe("09-Q — a tribute that does not answer", () => {
  it.each([["", "fr"], ["de-DE,es;q=0.8", "es"], ["en-GB,en;q=0.9", "en"], ["de", "fr"]])("speaks the visitor's language (%s)", async (header, language) => {
    accepted = header;
    const { renderToStaticMarkup } = await import("react-dom/server");
    const html = renderToStaticMarkup(await UnavailablePage({ kind: "gone" }));
    expect(html).toContain(`lang="${language}"`);
    expect(html).toContain('href="/owner"');
    expect(html).not.toMatch(/premium|€|expir|retir|supprim|withdraw|delete/i);
  });

  it.each([
    ["en-GB,en;q=0.9", "en", "This page is not available.", "Back to my family space"],
    ["es", "es", "Esta página no está accesible.", "Volver a mi espacio familiar"],
    ["fr-FR", "fr", "Cette page n’est pas accessible.", "Revenir à mon espace famille"],
  ])("in the family space too, with the way back (%s)", async (header, language, title, back) => {
    accepted = header;
    const { renderToStaticMarkup } = await import("react-dom/server");
    const html = renderToStaticMarkup(await UnavailablePage({ kind: "lost" }));
    expect(html).toContain(`lang="${language}"`);
    expect(html).toContain(`${title}</h1>`);
    expect(html).toMatch(new RegExp(`href="/owner"[^>]*>${back}</a>`));
    expect(html).not.toMatch(/404|supprim|autre famille|delete|another family|elimin/i);
    expect(loadFamilySpace).not.toHaveBeenCalled();
  });

  it("the workshop and any mistyped address of the space give that same page", () => {
    expect(WorkshopNotFound).toBe(FamilyPageNotFound);
    expect(FamilyPageNotFound()).toMatchObject({ type: UnavailablePage, props: { kind: "lost" } });
    expect(UnknownFamilyPage).toThrow("NOT_FOUND");
  });
});
