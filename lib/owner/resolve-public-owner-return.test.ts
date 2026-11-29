import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { authorizeMemorialForRequest } = vi.hoisted(() => ({
  authorizeMemorialForRequest: vi.fn(),
}));

vi.mock("@/lib/auth/heritage-session", () => ({ authorizeMemorialForRequest }));

const { resolvePublicOwnerReturnHref } = await import("./resolve-public-owner-return");

beforeEach(() => {
  vi.clearAllMocks();
});

describe("resolvePublicOwnerReturnHref", () => {
  it("preserves the selected tribute only after the server grants ownership", async () => {
    authorizeMemorialForRequest.mockResolvedValue({
      status: "granted",
      ownerId: "owner-a",
      memorialId: "memorial/a b",
    });

    await expect(resolvePublicOwnerReturnHref("memorial/a b")).resolves.toBe(
      "/owner?hommage=memorial%2Fa%20b",
    );
    expect(authorizeMemorialForRequest).toHaveBeenCalledExactlyOnceWith("memorial/a b");
  });

  it("renders nothing for an anonymous, expired, ownerless, or non-owner session", async () => {
    authorizeMemorialForRequest.mockResolvedValue({ status: "denied" });

    await expect(resolvePublicOwnerReturnHref("memorial-b")).resolves.toBeNull();
  });

  it("fails closed without leaking identifiers when the server check is unavailable", async () => {
    authorizeMemorialForRequest.mockRejectedValue(new Error("owner-a / memorial-a / private@example.test"));
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(resolvePublicOwnerReturnHref("memorial-a")).resolves.toBeNull();
    expect(error).toHaveBeenCalledWith("Public memorial: owner return authorization unavailable");
    expect(error.mock.calls.flat().join(" ")).not.toMatch(/owner-a|memorial-a|private@example\.test/);
  });
});
