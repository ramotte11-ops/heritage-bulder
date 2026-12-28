import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadFamilySpace } = vi.hoisted(() => ({ loadFamilySpace: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/owner/load-family-space", () => ({ loadFamilySpace }));
const { GET } = await import("./route");

const OWN = "11111111-1111-4111-8111-111111111111";
const SLUG = "9f3a1c7be204";
const get = (format: string | null, memorialId = OWN) =>
  GET(new Request(`https://app.herelys.com/owner/hommages/${memorialId}/qr${format === null ? "" : `?format=${format}`}`), { params: Promise.resolve({ memorialId }) });
const family = (sharing: object | undefined) =>
  loadFamilySpace.mockResolvedValue({ status: "ready", tributes: [{ id: OWN, ...(sharing ? { sharing } : {}) }] });
const sharing = (overrides: object = {}) => ({ publicSlug: SLUG, state: "online", until: "2036-12-28T10:00:00Z", premium: true, ...overrides });

beforeEach(() => loadFamilySpace.mockReset());

/** Every refusal must look the same. */
async function expectRefused(response: Response) {
  expect(response.status).toBe(404);
  expect(await response.text()).toBe("");
  expect(response.headers.get("content-disposition")).toBeNull();
  expect(response.headers.get("cache-control")).toBe("private, no-store");
}

describe("09-Q — GET /owner/hommages/{id}/qr", () => {
  it.each([true, false])("PNG for everyone (premium: %s), as a private attachment without any name", async (premium) => {
    family(sharing({ premium }));
    const response = await get("png");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("content-disposition")).toBe(`attachment; filename="heritage-qr-code-${SLUG}.png"`);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect([...new Uint8Array(await response.arrayBuffer()).slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
  });

  it("SVG for a Premium tribute only, decided by the server", async () => {
    family(sharing());
    const response = await get("svg");
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(await response.text()).toMatch(/^<svg /);
    family(sharing({ premium: false }));
    await expectRefused(await get("svg"));
  });

  it("gives the same files while the tribute is private or its period over", async () => {
    family(sharing());
    const online = await (await get("svg")).text();
    for (const state of ["private", "ended"]) {
      family(sharing({ state }));
      expect(await (await get("svg")).text()).toBe(online);
    }
  });

  it("refuses alike: no session, someone else's tribute, never published, unavailable", async () => {
    loadFamilySpace.mockResolvedValue({ status: "visitor" });
    await expectRefused(await get("png"));
    loadFamilySpace.mockResolvedValue({ status: "error", email: null });
    await expectRefused(await get("png"));
    family(sharing());
    await expectRefused(await get("png", "99999999-9999-4999-8999-999999999999"));
    family(undefined);
    await expectRefused(await get("png"));
  });

  it.each([null, "pdf", "PNG", "svg%20"])("refuses the format %s without reading anything", async (format) => {
    await expectRefused(await get(format));
    expect(loadFamilySpace).not.toHaveBeenCalled();
  });
});
