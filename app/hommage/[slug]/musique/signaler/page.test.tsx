import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/lib/i18n/translate";

vi.mock("server-only", () => ({}));
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "--font-mock", className: "" });
  return { Playfair_Display: font, Inter: font, Cormorant_Garamond: font, La_Belle_Aurore: font, EB_Garamond: font, Allura: font };
});
vi.mock("next/server", () => ({ connection: async () => undefined }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
}));
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient: () => ({ rpc }) }));
const readPublicMemorial = vi.hoisted(() => vi.fn());
vi.mock("@/lib/memorial/public/read-public-memorial", async (original) => ({ ...(await original() as object), readPublicMemorial }));

const { default: Page, metadata } = await import("./page");
const { reportSongAction } = await import("./actions");

const SLUG = "95bd2601eac8";
const SONG = "0b8f3c1e-5a4d-4c2b-9e7f-112233445566";
const found = (over: object = {}) => readPublicMemorial.mockResolvedValue({ status: "found", memorial: { language: "fr", content: { music: { trackId: SONG } }, ...over } });
const render = async (suite?: string) => renderToStaticMarkup(await Page({ params: Promise.resolve({ slug: SLUG }), searchParams: Promise.resolve({ suite }) }));
const send = (fields: Record<string, string>, slug = SLUG) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return reportSongAction(slug, form);
};

beforeEach(() => { vi.resetAllMocks(); vi.spyOn(console, "error").mockImplementation(() => {}); });

/** 07-MUSIQUE — signaler la musique, sans compte et sans script. */
describe("la page de signalement", () => {
  it("un motif suffit ; message et adresse sont facultatifs ; rien de l'hommage n'est montré", async () => {
    found();
    const markup = await render();
    expect(markup.match(/type="radio"/g)).toHaveLength(3);
    expect(markup.match(/required=""/g)).toHaveLength(3);
    expect(markup).toMatch(/<textarea(?![^>]*required)/);
    expect(markup).toMatch(/type="email"/);
    expect(markup).toContain(`href="/hommage/${SLUG}"`);
    expect(markup).not.toContain(SONG);
    expect(metadata.robots).toMatchObject({ index: false, follow: false });
  });

  it.each(["recorded", "limited", "unavailable"] as const)("dit la suite : %s, sans reproposer l'envoi", async (suite) => {
    found();
    const markup = await render(suite);
    expect(markup).toContain(translate("fr", `musicReport.${suite}`).replaceAll("'", "&#x27;"));
    expect(markup).not.toContain("<form");
  });

  it("un échec garde le formulaire ; une suite inventée n'affiche rien", async () => {
    found();
    expect(await render("failed")).toMatch(/role="alert"[\s\S]*<form/);
    expect(await render("autre")).toMatch(/^(?!.*role="(status|alert)").*data-music-report="form"/);
  });

  it("sans musique, ou introuvable : le même 404", async () => {
    found({ content: {} });
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    readPublicMemorial.mockResolvedValue({ status: "unavailable" });
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("l'envoi", () => {
  it("nettoie et borne ce qu'écrit un inconnu, puis revient sur la page", async () => {
    rpc.mockResolvedValue({ data: "recorded", error: null });
    await expect(send({ reason: "rights", message: `  Bonjour\r\n\u0000${"x".repeat(2000)}`, contact: " a@b.fr " })).rejects.toThrow(`REDIRECT /hommage/${SLUG}/musique/signaler?suite=recorded`);
    const sent = rpc.mock.calls[0][1];
    expect(rpc.mock.calls[0][0]).toBe("report_memorial_music_v1");
    expect(sent).toMatchObject({ p_slug: SLUG, p_reason: "rights", p_contact: "a@b.fr" });
    expect(sent.p_message).toHaveLength(1000);
    expect(sent.p_message).toMatch(/^Bonjour\nx/);
  });

  it("motif inconnu, adresse inconnue ou panne : rien n'est affirmé", async () => {
    await expect(send({ reason: "autre" })).rejects.toThrow("suite=failed");
    await expect(send({ reason: "rights" }, "../admin")).rejects.toThrow("suite=unavailable");
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: null, error: { code: "57014", message: "secret" } });
    await expect(send({ reason: "other" })).rejects.toThrow("suite=failed");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("secret");
    rpc.mockResolvedValue({ data: "limited", error: null });
    await expect(send({ reason: "inappropriate", message: "", contact: "x" })).rejects.toThrow("suite=limited");
    expect(rpc.mock.lastCall?.[1]).toMatchObject({ p_message: null, p_contact: null });
  });
});
