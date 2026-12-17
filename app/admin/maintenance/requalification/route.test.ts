import { beforeEach, describe, expect, it, vi } from "vitest";

const readAdminRegisterRequalification = vi.fn();
vi.mock("@/lib/admin/register-requalification", () => ({ readAdminRegisterRequalification }));

const { GET, dynamic } = await import("./route");

describe("GET /admin/maintenance/requalification — Chef 15", () => {
  beforeEach(() => readAdminRegisterRequalification.mockReset());

  it("répond 404 sans corps à qui n'est pas administrateur", async () => {
    readAdminRegisterRequalification.mockResolvedValue(null);
    const response = await GET();
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("renvoie le script en texte brut, jamais mis en cache", async () => {
    readAdminRegisterRequalification.mockResolvedValue("-- script\nselect 1;\n");
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("-- script\nselect 1;\n");
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(dynamic).toBe("force-dynamic");
  });
});
