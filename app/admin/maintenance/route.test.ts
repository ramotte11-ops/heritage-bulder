import { beforeEach, describe, expect, it, vi } from "vitest";

const readAdminMaintenanceStatus = vi.fn();
vi.mock("@/lib/admin/maintenance-session", () => ({ readAdminMaintenanceStatus }));

const { GET, dynamic } = await import("./route");

describe("GET /admin/maintenance — Chef 15", () => {
  beforeEach(() => readAdminMaintenanceStatus.mockReset());

  it("répond 404 sans corps à qui n'est pas administrateur", async () => {
    readAdminMaintenanceStatus.mockResolvedValue(null);
    const response = await GET();
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("renvoie l'observation telle quelle, jamais mise en cache", async () => {
    const status = { register: { status: "green", verifiedAt: "2026-12-17T18:00:00.000Z",
      value: { state: "head-read-verified", confirmedRank: 0 } } };
    readAdminMaintenanceStatus.mockResolvedValue(status);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(status);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(readAdminMaintenanceStatus).toHaveBeenCalledTimes(1);
    expect(dynamic).toBe("force-dynamic");
  });
});
