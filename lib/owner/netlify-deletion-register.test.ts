import { expect, it, vi } from "vitest";
import { netlifyDeletionRegister } from "./netlify-deletion-register";

const { getStore, set, get } = vi.hoisted(() => {
  const set = vi.fn(async () => ({ modified: false }));
  const get = vi.fn(async () => "fixture");
  return { set, get, getStore: vi.fn(() => ({ set, get })) };
});
vi.mock("@netlify/blobs", () => ({ getStore }));

it("n'utilise qu'une création conditionnelle et des lectures fortes dans la région fixe", async () => {
  const registry = netlifyDeletionRegister({ HERITAGE_DELETION_BLOBS_SITE: "fixture", HERITAGE_DELETION_BLOBS_TOKEN: "fixture" });
  await registry.add("epoch", 42, "fixture");
  expect(await registry.read("epoch", 42)).toBe("fixture");
  expect(getStore).toHaveBeenCalledWith(expect.objectContaining({ region: "eu-central-1", consistency: "strong" }));
  expect(set).toHaveBeenCalledWith("epoch/42", "fixture", { onlyIfNew: true });
  expect(get).toHaveBeenCalledWith("epoch/42", { type: "text", consistency: "strong" });
});
