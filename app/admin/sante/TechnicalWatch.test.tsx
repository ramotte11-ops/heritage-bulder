import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WatchState } from "@/lib/admin/technical-watch";

const { requireAdminForRequest, rpc, createServiceRoleSupabaseClient } = vi.hoisted(() => {
  const rpc = vi.fn();
  return { requireAdminForRequest: vi.fn(), rpc, createServiceRoleSupabaseClient: vi.fn(() => ({ rpc })) };
});
vi.mock("@/lib/admin/admin-session", () => ({ requireAdminForRequest }));
vi.mock("@/lib/supabase/service-role-client", () => ({ createServiceRoleSupabaseClient }));

const { TechnicalWatch } = await import("./TechnicalWatch");

const AT = "2026-12-25T10:00:00.000Z";
const NOW = new Date("2026-12-25T10:05:00.000Z");
const incident = { id: "a", service: "video", vigilanceAt: null, incidentAt: AT, explanation: "Le service vidéo ne répond pas.", closedAt: null, outcome: null } as const;
const state: WatchState = { revision: 4, checkedAt: AT, history: {}, incidents: [], outbox: [], mail: "off" };
const answer = (result: { data: unknown; error: unknown }) => rpc.mockReturnValue({ abortSignal: () => Promise.resolve(result) });
const render = async (now = NOW) => renderToStaticMarkup(await TechnicalWatch({ now }));

describe("Surveillance automatique", () => {
  beforeEach(() => {
    requireAdminForRequest.mockReset().mockResolvedValue({ status: "granted" });
    createServiceRoleSupabaseClient.mockClear();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("ne lit rien pour une personne refusée", async () => {
    requireAdminForRequest.mockResolvedValue({ status: "denied" });
    expect(await render()).toBe("");
    expect(createServiceRoleSupabaseClient).not.toHaveBeenCalled();
  });

  it("se dit désactivée sans la migration ou avant le premier passage, et illisible en cas de panne", async () => {
    for (const result of [{ data: null, error: { code: "PGRST202" } }, { data: null, error: null }]) {
      answer(result);
      expect(await render()).toContain("n’est pas activée");
    }
    for (const result of [{ data: null, error: { code: "57014" } }, { data: { revision: 1 }, error: null }]) {
      answer(result);
      const markup = await render();
      expect(markup).toContain("n’a pas pu être lu");
      expect(markup).not.toContain("Aucun incident");
    }
  });

  it("montre les incidents en cours et terminés", async () => {
    answer({ data: { ...state, incidents: [{ ...incident, id: "b", service: "site", closedAt: AT, outcome: "resolved" }, incident] }, error: null });
    const markup = await render();
    for (const text of ["toutes les 10 minutes", "Incident : Service vidéo (Mux)", "À contacter : Chef 11", "Incident résolu : Site public", "25 décembre 2026 à 11:00, heure de Paris"]) {
      expect(markup).toContain(text);
    }
  });

  it("signale son propre arrêt, et un e-mail qui ne part pas", async () => {
    answer({ data: { ...state, mail: "failing" }, error: null });
    expect(await render()).toContain("n’a pas pu partir");
    const markup = await render(new Date("2026-12-25T10:31:00.000Z"));
    expect(markup).toContain("ne fonctionne plus");
    expect(markup).not.toContain("e-mail");
    expect(markup).not.toContain("Aucun incident en cours");
  });
});
