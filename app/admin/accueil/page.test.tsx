import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireAdminForRequest } = vi.hoisted(() => ({ requireAdminForRequest: vi.fn() }));
vi.mock("@/lib/admin/admin-session", () => ({ requireAdminForRequest }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

const { default: AdminHomePage, dynamic } = await import("./page");

describe("Mon administration", () => {
  beforeEach(() => requireAdminForRequest.mockReset());

  it("réévalue l’accès serveur à chaque rendu, y compris après un accès accordé", async () => {
    requireAdminForRequest.mockResolvedValueOnce({ status: "granted" })
      .mockResolvedValueOnce({ status: "denied" });

    await expect(AdminHomePage()).resolves.toBeTruthy();
    await expect(AdminHomePage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(requireAdminForRequest).toHaveBeenCalledTimes(2);
    expect(dynamic).toBe("force-dynamic");
  });

  it("présente les deux entrées historiques et un lien d’évitement en français", async () => {
    requireAdminForRequest.mockResolvedValue({ status: "granted" });
    const markup = renderToStaticMarkup(await AdminHomePage());

    expect(markup).toContain('lang="fr"');
    expect(markup).toContain('aria-current="page"');
    expect(markup).toContain('href="#contenu-administratif"');
    expect(markup).toContain('id="contenu-administratif"');
    expect(markup).toContain("<h1>Mon administration</h1>");
    expect(markup).toContain('href="/admin"');
    expect(markup).toContain('href="/admin/atelier"');
    expect(markup).toContain('href="/admin/ventes"');
    expect(markup).toContain('href="/admin/securite"');
    expect(markup.match(/aria-hidden="true" focusable="false"/g)).toHaveLength(6);
  });
});
