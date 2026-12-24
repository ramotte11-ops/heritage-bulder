import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SERVICE_IDS, type HealthStatus, type ServiceHealth } from "@/lib/admin/services-health";

const { requireAdminForRequest, loadServicesHealth, revalidatePath } = vi.hoisted(() => ({
  requireAdminForRequest: vi.fn(), loadServicesHealth: vi.fn(), revalidatePath: vi.fn(),
}));
vi.mock("@/lib/admin/admin-session", () => ({ requireAdminForRequest }));
vi.mock("@/lib/admin/services-health-session", () => ({ loadServicesHealth }));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));

const { default: Page, dynamic } = await import("./page");
const { ServicesHealth, summaryOf } = await import("./ServicesHealth");
const { formatParisDate } = await import("../_components/format-date");
const { refreshServicesHealthAction } = await import("./actions");

const AT = "2026-12-24T12:00:00.000Z";
const services = (...statuses: HealthStatus[]): ServiceHealth[] => SERVICE_IDS.map((id, index) => ({
  id, status: statuses[index] ?? "green", explanation: `Explication ${id}.`, lastReliableAt: statuses[index] === "grey" ? null : AT,
}));

async function render(list: ServiceHealth[]) {
  loadServicesHealth.mockResolvedValue({ status: "completed", snapshot: { checkedAt: AT, services: list } });
  return renderToStaticMarkup(await ServicesHealth());
}

describe("Santé de HERITAGE", () => {
  beforeEach(() => {
    requireAdminForRequest.mockReset().mockResolvedValue({ status: "granted" });
    loadServicesHealth.mockReset();
    revalidatePath.mockReset();
  });

  it("répond 404 avant tout contrôle si l’accès est refusé", async () => {
    requireAdminForRequest.mockResolvedValue({ status: "denied" });

    await expect(Page()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(loadServicesHealth).not.toHaveBeenCalled();
    expect(dynamic).toBe("force-dynamic");
  });

  it("affiche chaque état en toutes lettres, sa date, et le contact seulement s’il est utile", async () => {
    const markup = await render(services("green", "orange", "red", "grey"));

    for (const text of ["Opérationnel", "Vigilance nécessaire", "Incident constaté", "État non vérifié", "Explication site.", "24 décembre 2026 à 13:00, heure de Paris", "Aucun à ce jour"]) {
      expect(markup).toContain(text);
    }
    expect(markup.match(/À contacter/g)).toHaveLength(3);
    expect(markup.match(/<button/g)).toHaveLength(1);
    expect(markup).toContain("Actualiser l’état des services");
  });

  it("ne résume jamais un état inconnu comme un bon fonctionnement", () => {
    expect(summaryOf(services())).toBe("7 services opérationnels.");
    expect(summaryOf(services("grey"))).toBe("6 services opérationnels, 1 service non vérifié.");
    expect(summaryOf(services("grey", "red", "red", "orange"))).toBe(
      "3 services opérationnels, 1 service en vigilance, 2 services en incident, 1 service non vérifié.",
    );
  });

  it("suit l’heure d’été et l’heure d’hiver", () => {
    expect(formatParisDate("2026-07-14T22:30:00Z")).toBe("15 juillet 2026 à 00:30, heure de Paris");
    expect(formatParisDate("2026-10-25T00:30:00Z")).toBe("25 octobre 2026 à 02:30, heure de Paris");
    expect(formatParisDate("2026-10-25T02:30:00Z")).toBe("25 octobre 2026 à 03:30, heure de Paris");
  });

  it("désigne le responsable de chaque service", async () => {
    const markup = await render(services(...SERVICE_IDS.map(() => "red" as const)));
    const contacts = [...markup.matchAll(/À contacter<\/dt><dd>([^<]*)/g)].map(([, contact]) => contact);

    expect(Object.fromEntries(SERVICE_IDS.map((id, index) => [id, contacts[index]]))).toEqual({
      site: "Chef 11", database: "Chef 15", media: "Chef 15", video: "Chef 11", payment: "Chef 10",
      backups: "Chefs 11 et 15", register: "Chefs 11 et 15",
    });
  });

  it("actualise par le même contrôle d’accès, sans rien lire du navigateur", async () => {
    loadServicesHealth.mockResolvedValue({ status: "denied" });
    await refreshServicesHealthAction();
    expect(loadServicesHealth).toHaveBeenCalledWith({ refresh: true });
    expect(revalidatePath).not.toHaveBeenCalled();

    loadServicesHealth.mockResolvedValue({ status: "completed" });
    await refreshServicesHealthAction();
    expect(revalidatePath).toHaveBeenCalledWith("/admin/sante");
  });
});
