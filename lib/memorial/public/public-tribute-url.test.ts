import { describe, expect, it } from "vitest";
import { publicTributeUrl } from "./public-tribute-url";

describe("publicTributeUrl", () => {
  it("uses the permanent official domain and the supplied public slug", () => {
    expect(publicTributeUrl("abc123def456")).toBe("https://herelys.com/hommage/abc123def456");
  });

  it("encodes a slug as a single path segment", () => {
    expect(publicTributeUrl("un/slug?x=1#test")).toBe("https://herelys.com/hommage/un%2Fslug%3Fx%3D1%23test");
  });
});
