import { beforeEach, describe, expect, it, vi } from "vitest";

/** Double authentification de l'administration : secours utilisable, jamais de raccourci. */
const mocks = vi.hoisted(() => ({
  admin: vi.fn(), getClaims: vi.fn(), getUser: vi.fn(),
  listFactors: vi.fn(), challengeAndVerify: vi.fn(), enroll: vi.fn(), unenroll: vi.fn(),
}));
vi.mock("@/lib/admin/admin-session", () => ({ requireAdminForRequest: mocks.admin }));
vi.mock("@/lib/supabase/server-client", () => ({
  createServerSupabaseClient: async () => ({ auth: { getClaims: mocks.getClaims, getUser: mocks.getUser, mfa: mocks } }),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw new Error("REDIRECT " + url); },
  unstable_rethrow: (error: unknown) => { if (error instanceof Error && error.message.startsWith("REDIRECT")) throw error; },
}));

import { submitSecurity } from "./actions";
import type { SecurityFormState } from "./action-state";

const idle = { mode: "idle" } as const;
const factor = (id: string, friendly_name: string, status = "verified") =>
  ({ id, friendly_name, status, factor_type: "totp", created_at: "2026-12-24T10:00:00Z" });
const MAIN = factor("main", "Appareil principal");
const BACKUP = factor("backup", "Appareil de secours");

function account(factors: ReturnType<typeof factor>[], { minutesAgo, sales = false }: { minutesAgo?: number; sales?: boolean } = {}) {
  const now = Math.floor(Date.now() / 1000);
  mocks.getClaims.mockResolvedValue({ error: null, data: { claims: { sub: "po", aal: minutesAgo === undefined ? "aal1" : "aal2",
    amr: [{ method: "password", timestamp: now - 9000 }, ...(minutesAgo === undefined ? [] : [{ method: "totp", timestamp: now - minutesAgo * 60 }])] } } });
  mocks.getUser.mockResolvedValue({ error: null, data: { user: { id: "po", factors,
    app_metadata: { heritage_role: "admin", ...(sales && { heritage_capabilities: ["commerce.read", "commerce.price.manage"] }) } } } });
  mocks.listFactors.mockResolvedValue({ error: null, data: { all: factors, totp: factors.filter((f) => f.status === "verified") } });
}
const submit = (fields: Record<string, string>, previous: SecurityFormState = idle) => {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return submitSecurity(previous, form);
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.admin.mockResolvedValue({ status: "granted" });
  mocks.challengeAndVerify.mockResolvedValue({ error: null });
  mocks.unenroll.mockResolvedValue({ error: null });
  mocks.enroll.mockResolvedValue({ error: null, data: { id: "new", totp: { secret: "CLE", qr_code: 'data:image/svg+xml;utf-8,<svg fill="#000"/>' } } });
});

describe("sécurité du compte administrateur", () => {
  it.each(["verify", "enroll", "confirm", "remove"])("refuse %s à toute autre personne avant tout appel à Supabase", async (op) => {
    mocks.admin.mockResolvedValue({ status: "denied" });
    expect(await submit({ op, code: "123456", factor: "main", ack: "yes" })).toEqual({ mode: "message", message: "Accès refusé." });
    for (const call of [mocks.challengeAndVerify, mocks.enroll, mocks.unenroll]) expect(call).not.toHaveBeenCalled();
  });

  it("première activation : code à scanner, puis enregistrement au premier code valide", async () => {
    account([]);
    const started = await submit({ op: "enroll" });
    expect(started).toMatchObject({ mode: "enroll", factorId: "new", secret: "CLE", qr: "data:image/svg+xml;utf8," + encodeURIComponent('<svg fill="#000"/>') });
    expect(mocks.enroll).toHaveBeenCalledWith({ factorType: "totp", friendlyName: "Appareil principal", issuer: "HERITAGE HOMMAGE" });

    account([factor("new", "Appareil principal", "unverified")]);
    mocks.challengeAndVerify.mockResolvedValueOnce({ error: { status: 422 } });
    expect(await submit({ op: "confirm", factor: "new", code: "000000" }, started)).toMatchObject({ mode: "enroll", secret: "CLE", message: expect.stringContaining("pas été accepté") });
    await expect(submit({ op: "confirm", factor: "new", code: "123456" }, started)).rejects.toThrow("REDIRECT /admin/securite");
  });

  it("efface une inscription abandonnée avant d’en ouvrir une autre, jamais un appareil vérifié", async () => {
    account([MAIN, factor("stale", "Appareil de secours", "unverified")], { minutesAgo: 1 });
    expect(await submit({ op: "enroll" })).toMatchObject({ mode: "enroll" });
    expect(mocks.unenroll.mock.calls).toEqual([[{ factorId: "stale" }]]);
    expect(mocks.enroll).toHaveBeenCalledWith(expect.objectContaining({ friendlyName: "Appareil de secours" }));
  });

  it("téléphone perdu : l’appareil de secours ouvre la session", async () => {
    account([MAIN, BACKUP], { sales: true });
    mocks.challengeAndVerify.mockResolvedValueOnce({ error: { status: 422 } });
    await expect(submit({ op: "verify", code: "123456" })).rejects.toThrow("REDIRECT /admin/ventes");
    expect(mocks.challengeAndVerify.mock.calls.map(([{ factorId }]) => factorId)).toEqual(["main", "backup"]);
  });

  it("s’arrête à la limite de tentatives de Supabase", async () => {
    account([MAIN, BACKUP]);
    mocks.challengeAndVerify.mockResolvedValue({ error: { status: 429 } });
    expect(await submit({ op: "verify", code: "123456" })).toMatchObject({ message: expect.stringContaining("Trop de tentatives") });
    expect(mocks.challengeAndVerify).toHaveBeenCalledOnce();
  });

  it.each([["mot de passe seul", undefined], ["code trop ancien", 11]])("%s : ni ajout, ni confirmation, ni retrait d’appareil", async (_case, minutesAgo) => {
    account([MAIN, BACKUP, factor("new", "x", "unverified")], { minutesAgo });
    for (const op of ["enroll", "confirm", "remove"]) {
      expect(await submit({ op, code: "123456", factor: op === "confirm" ? "new" : "main", ack: "yes" })).toMatchObject({ message: expect.stringContaining("Vérifiez d’abord") });
    }
    for (const call of [mocks.challengeAndVerify, mocks.enroll, mocks.unenroll]) expect(call).not.toHaveBeenCalled();
  });

  it("retire l’appareil perdu, jamais le dernier ni celui d’un autre compte", async () => {
    account([MAIN, BACKUP], { minutesAgo: 1 });
    expect(await submit({ op: "remove", factor: "main" })).toMatchObject({ message: expect.stringContaining("Cochez") });
    expect(await submit({ op: "remove", factor: "foreign", ack: "yes" })).toMatchObject({ mode: "message" });
    expect(mocks.unenroll).not.toHaveBeenCalled();
    await expect(submit({ op: "remove", factor: "main", ack: "yes" })).rejects.toThrow("REDIRECT /admin/securite");
    mocks.unenroll.mockClear();
    account([BACKUP], { minutesAgo: 1 });
    expect(await submit({ op: "remove", factor: "backup", ack: "yes" })).toMatchObject({ message: expect.stringContaining("dernier appareil") });
    expect(mocks.unenroll).not.toHaveBeenCalled();
  });

  it("une panne reste sans détail ni secret dans les journaux", async () => {
    account([]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.enroll.mockRejectedValue(new Error("clé secrète CLE"));
    expect(await submit({ op: "enroll" })).toEqual({ mode: "message", message: "La vérification est momentanément indisponible." });
    expect(warn.mock.calls).toEqual([["[admin:securite] verification_indisponible"]]);
  });
});
