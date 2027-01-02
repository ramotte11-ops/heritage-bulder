import { describe, expect, it } from "vitest";
import { decorGround } from "./decor-ground";

const light = (hex: string) => parseInt(hex.slice(1, 3), 16) > 0xe0;

describe("COR-01 — the tone under a decor still on its way", () => {
  it("is light where the rubrique writes in dark ink, dark where it writes in light ink", () => {
    const intemporel = (skinVariant: "light" | "dark") => ({ skin: "intemporel" as const, skinVariant });
    expect(light(decorGround("ceremony", intemporel("light"))!)).toBe(true);
    expect(light(decorGround("ceremony", intemporel("dark"))!)).toBe(false);
    // Récit de vie: petrol blue in Light, ivory in Dark (PO decision); the video's paper is always light.
    expect(light(decorGround("story", intemporel("light"))!)).toBe(false);
    expect(light(decorGround("story", intemporel("dark"))!)).toBe(true);
    expect(light(decorGround("video", intemporel("dark"))!)).toBe(true);
    const epure = { skin: "epure" as const, skinVariant: "light" as const };
    expect(light(decorGround("traditions", epure)!)).toBe(true);
    expect(light(decorGround("story", epure)!)).toBe(false);
  });

  it("leaves the worn Intemporel Hero and the dark cultural papers as they are", () => {
    expect(decorGround("hero", { skin: "intemporel", skinVariant: "light" })).toBeUndefined();
    const cultural = { skin: "intemporel" as const, skinVariant: "dark" as const, artisticIdentity: "intemporel-juif" as const };
    expect(decorGround("ceremony", cultural)).toBeUndefined();
    expect(light(decorGround("testimonials", cultural)!)).toBe(true);
  });
});
