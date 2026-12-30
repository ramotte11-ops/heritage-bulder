import { createHash } from "node:crypto";
import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { tributeQr, tributeQrSvg } = await import("./tribute-qr");
const { QR_PNG_PIXELS, tributeQrPng } = await import("./tribute-qr-png");
const { mailShareHref, tributeShareMessage, whatsappShareHref } = await import("./share-links");

const SLUG = "9f3a1c7be204";
const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");

/** The dark modules, read back from the path alone. */
function darkModules(path: string): Set<string> {
  const dark = new Set<string>();
  for (const [, x, y, width] of path.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let i = 0; i < Number(width); i++) dark.add(`${Number(x) + i},${y}`);
  }
  return dark;
}

describe("09-Q — the QR code of a tribute", () => {
  /**
   * The reference drawing. If this fails, the codes families have already
   * printed or engraved still work, but a new download would no longer be the
   * same: never update the value without a product decision.
   */
  it("always draws the same symbol for the same address", () => {
    expect(sha256(tributeQrSvg(SLUG))).toBe("c8713d2927a3ca444288adeb2f398b90746e9cbee77c35baf7ad5cee7eeb0c24");
    expect(tributeQrSvg(SLUG)).toBe(tributeQrSvg(SLUG));
    expect(tributeQrSvg("9f3a1c7be205")).not.toBe(tributeQrSvg(SLUG));
  });

  it("keeps the four white modules of the standard on every side", () => {
    const { size, path } = tributeQr(SLUG);
    expect(size).toBe(45);
    const cells = [...darkModules(path)].map((cell) => cell.split(",").map(Number));
    expect(Math.min(...cells.flat())).toBe(4);
    expect(Math.max(...cells.flat())).toBe(size - 5);
  });

  it("the SVG is one black outline on white: no image, no script, no metadata", () => {
    const svg = tributeQrSvg(SLUG);
    expect(svg).not.toMatch(/<(image|script|metadata|style|text)|href/);
    expect(svg.match(/fill="[^"]+"/g)).toEqual(['fill="#fff"', 'fill="#000"']);
    expect(svg).toContain('width="40mm" height="40mm"');
    expect(svg).not.toContain(SLUG);
  });

  it("the PNG is the very same symbol, in pure black and white, whole pixels per module, at 300 dpi", async () => {
    const png = await tributeQrPng(SLUG);
    const { width, height, density } = await sharp(png).metadata();
    expect([width, height, density]).toEqual([QR_PNG_PIXELS, QR_PNG_PIXELS, 300]);
    const { data, info } = await sharp(png).greyscale().raw().toBuffer({ resolveWithObject: true });
    const { size, path } = tributeQr(SLUG);
    const dark = darkModules(path);
    const side = QR_PNG_PIXELS / size;
    expect(Number.isInteger(side)).toBe(true);
    let wrong = 0;
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        const expected = dark.has(`${Math.floor(x / side)},${Math.floor(y / side)}`) ? 0 : 255;
        if (data[(y * info.width + x) * info.channels] !== expected) wrong++;
      }
    }
    expect(wrong).toBe(0);
    expect(sha256(await tributeQrPng(SLUG))).toBe(sha256(png));
  });
});

describe("09-Q — what a family passes on", () => {
  it.each(["fr", "en", "es"] as const)("%s: the permanent address, the name, and nothing else", (language) => {
    const message = tributeShareMessage(language, "Zoé & Léa", SLUG);
    expect(message).toContain("Zoé & Léa");
    expect(message).toContain(`https://herelys.com/hommage/${SLUG}`);
    expect(message).not.toMatch(/\{\w+\}/);
    expect(new URL(whatsappShareHref(language, "Zoé & Léa", SLUG)).searchParams.get("text")).toBe(message);
    const mail = mailShareHref(language, "Zoé & Léa", SLUG);
    expect(mail.startsWith("mailto:?subject=")).toBe(true);
    expect(decodeURIComponent(mail.split("&body=")[1])).toBe(message);
  });
});
