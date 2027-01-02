import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/config/decor-derivatives", () => ({
  DECOR_DERIVATIVES: { "/assets/a/master.png": "/assets/fingerprinted/1-master.avif", "/assets/a/grain.webp": "/assets/fingerprinted/2-grain.avif" },
}));
const { decorFile, decorLayers } = await import("./decor-layers");

afterEach(() => vi.unstubAllGlobals());

describe("COR-01 — decorLayers", () => {
  it("gives the derivative to a browser that reads it, the Master to the others, nothing while the section is held", () => {
    expect(decorLayers({ "--m-src": "url(/assets/a/master.png)" })).toEqual({
      "--m-src-avif": 'var(--decor-avif) image-set(url(/assets/fingerprinted/1-master.avif) type("image/avif"), url(/assets/a/master.png) type("image/png"))',
      "--m-src": "var(--decor-gate, var(--m-src-avif, url(/assets/a/master.png)))",
    });
  });

  it("replaces only the Masters of a list: gradients, inline SVG and existing image-set are kept as they are", () => {
    const noise = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'><rect filter='url(%23n)'/></svg>\")";
    const set = 'image-set(url(/assets/a/x.avif) type("image/avif"), url(/assets/a/x.webp) type("image/webp"))';
    const out = decorLayers({ "--paper-images": `url(/assets/a/grain.webp), ${noise}, url(/assets/a/unknown.png), ${set}` }) as Record<string, string>;
    expect(out["--paper-images-avif"]).toBe(
      `var(--decor-avif) image-set(url(/assets/fingerprinted/2-grain.avif) type("image/avif"), url(/assets/a/grain.webp) type("image/webp")), ${noise}, url(/assets/a/unknown.png), ${set}`,
    );
  });

  it("only gates a decor without derivative, and serves real properties as well as custom ones", () => {
    expect(decorLayers({ "--d-edges-src-left": "none" })).toEqual({ "--d-edges-src-left": "var(--decor-gate, none)" });
    expect(decorLayers({ backgroundImage: 'url("/assets/a/master.png")' })).toEqual({
      "--decor-backgroundImage-avif": 'var(--decor-avif) image-set(url(/assets/fingerprinted/1-master.avif) type("image/avif"), url("/assets/a/master.png") type("image/png"))',
      backgroundImage: 'var(--decor-gate, var(--decor-backgroundImage-avif, url("/assets/a/master.png")))',
    });
  });

  it("the switch is declared once, only for browsers that read a typed image-set", () => {
    const css = readFileSync(path.join(process.cwd(), "styles/globals.css"), "utf8");
    expect(css).toMatch(/@supports \(background-image: image-set\(url\("\/decor\.avif"\) type\("image\/avif"\)\)\) \{\s*:root \{\s*--decor-avif: ;\s*\}\s*\}/);
  });
});

describe("COR-01 — decorFile", () => {
  it("chooses in the browser, and falls back to the Master", () => {
    expect(decorFile("/assets/a/master.png")).toBe("/assets/a/master.png");
    vi.stubGlobal("CSS", { supports: () => true });
    expect(decorFile("/assets/a/master.png")).toBe("/assets/fingerprinted/1-master.avif");
    expect(decorFile("/assets/a/unknown.png")).toBe("/assets/a/unknown.png");
  });
});
