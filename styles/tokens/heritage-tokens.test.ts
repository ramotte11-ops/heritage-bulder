import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Mission 028 — HERITAGE design tokens foundation.
 *
 * These are the "real guarantee" checks the mission brief (section 17)
 * asks for: the foundation exists, the essential tokens are present,
 * the Builder keeps its own identity without touching the tributes',
 * and nothing in this mission opened a client-facing way to change any
 * of it. Deliberately NOT a CSS snapshot test — that would couple this
 * suite to every future value tweak without proving anything section 2
 * (no client customization) or section 3 (preserve current rendering)
 * actually cares about.
 */

const root = path.resolve(import.meta.dirname, "..", "..");
const primitives = readFileSync(path.join(import.meta.dirname, "primitives.css"), "utf8");
const semantic = readFileSync(path.join(import.meta.dirname, "semantic.css"), "utf8");
const globals = readFileSync(path.join(root, "styles", "globals.css"), "utf8");

describe("HERITAGE design tokens foundation", () => {
  it("is wired into the app's global stylesheet", () => {
    expect(globals).toContain("./tokens/semantic.css");
  });

  it("layers semantic tokens on top of primitives (semantic.css imports primitives.css)", () => {
    expect(semantic).toContain("./primitives.css");
  });

  it("defines the validated Builder palette (mission brief section 5) as primitives", () => {
    const validatedPalette = {
      "texte principal": "#2b2b28",
      "texte secondaire": "#6f6b63",
      "surface carte": "#ffffff",
      "bordure douce": "#e0d9cc",
      "fond sélectionné": "#f2ede2",
      "bord sélectionné": "#b7a98a",
      "accent/action olive": "#3e4a34",
      désactivé: "#d7d2c7",
      "rail/progression": "#e6e0d6",
    };

    for (const value of Object.values(validatedPalette)) {
      expect(primitives.toLowerCase()).toContain(value);
    }
  });

  it("confirms the HERITAGE olive accent is exactly #3e4a34, never a different green", () => {
    expect(primitives).toMatch(/--heritage-color-olive-700:\s*#3e4a34;/);
    expect(semantic).toMatch(/--heritage-accent-primary:\s*var\(--heritage-color-olive-700\)/);
  });

  it("exposes the essential semantic tokens components are meant to consume", () => {
    const essentialSemanticTokens = [
      "--heritage-text-primary",
      "--heritage-text-secondary",
      "--heritage-surface-page",
      "--heritage-surface-card",
      "--heritage-border-soft",
      "--heritage-border-selected",
      "--heritage-surface-selected",
      "--heritage-accent-primary",
      "--heritage-state-disabled-surface",
      "--heritage-state-disabled-text",
      "--heritage-progress-track",
      "--heritage-font-family-serif",
      "--heritage-font-family-sans",
    ];

    for (const token of essentialSemanticTokens) {
      expect(semantic).toContain(`${token}:`);
    }
  });

  it("prepares radius, shadow and motion primitives without inventing new visible shadows", () => {
    expect(primitives).toContain("--heritage-radius-control:");
    expect(primitives).toContain("--heritage-radius-pill:");
    expect(primitives).toContain("--heritage-shadow-paper:");
    expect(primitives).toContain("--heritage-shadow-elevated:");
    expect(primitives).toContain("--heritage-motion-fast:");
    expect(primitives).toContain("--heritage-motion-normal:");
    expect(primitives).toContain("--heritage-easing-standard:");

    // The two shadow primitives are foundation only (mission brief
    // section 9: "ne pas renforcer les ombres existantes") — nothing in
    // the Builder tree may reference them yet.
    const builderCssFiles = [
      "BuilderScreen.module.css",
      "ChoiceCard.module.css",
      "AnnouncementChoiceStep.module.css",
      "LanguageStep.module.css",
      "PrimaryButton.module.css",
      "ProgressBar.module.css",
    ].map((file) => readFileSync(path.join(root, "components", "builder", file), "utf8"));
    const previewCss = readFileSync(
      path.join(root, "components", "builder", "preview", "BuilderPreviewLayout.module.css"),
      "utf8",
    );

    for (const css of [...builderCssFiles, previewCss]) {
      expect(css).not.toContain("--heritage-shadow-");
    }
  });

  it("does not expose any client-facing control to change tokens (mission brief section 2)", () => {
    const forbiddenPatterns = [/color.?picker/i, /font.?selector/i, /theme.?editor/i];
    for (const pattern of forbiddenPatterns) {
      expect(primitives).not.toMatch(pattern);
      expect(semantic).not.toMatch(pattern);
    }
  });

  it("UX-D1 — the Builder is matte: no background image, whatever the screen", () => {
    const screenCss = readFileSync(path.join(root, "components", "builder", "BuilderScreen.module.css"), "utf8");
    expect(screenCss).not.toContain("url(");
  });

  it("adds no cultural skin runtime — no data-skin selector or skin palette anywhere in the token files", () => {
    for (const css of [primitives, semantic]) {
      expect(css).not.toMatch(/data-skin/i);
      expect(css).not.toMatch(/musulman|juif|hindou|intemporel/i);
    }
  });
});

/**
 * UX-D1 — the Builder's graphic identity: the validated palette, readable
 * (WCAG AA), and a tribute shown inside the Builder that keeps its own values.
 */
describe("UX-D1 — the Builder's palette", () => {
  const builder = readFileSync(path.join(import.meta.dirname, "builder.css"), "utf8");
  const declared = new Map([...builder.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
  const resolve = (name: string): string => {
    const value = declared.get(name) ?? "";
    const reference = /^var\((--[\w-]+)\)$/.exec(value);
    return reference ? resolve(reference[1]) : value;
  };
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [light, dark] = [luminance(resolve(a)), luminance(resolve(b))].sort((x, y) => y - x);
    return (light + 0.05) / (dark + 0.05);
  };

  it("is the validated one", () => {
    expect(globals).toContain("./tokens/builder.css");
    expect(resolve("--heritage-surface-page")).toBe("#242424");
    expect(resolve("--heritage-surface-card")).toBe("#303030");
    expect(resolve("--heritage-accent-primary")).toBe("#c5ab83");
    expect(resolve("--heritage-text-primary")).toBe("#f4f1eb");
  });

  it.each([
    ["--heritage-text-primary", "--heritage-surface-page"],
    ["--heritage-text-primary", "--heritage-surface-selected"],
    ["--heritage-text-secondary", "--heritage-surface-page"],
    ["--heritage-text-secondary", "--heritage-surface-selected"],
    ["--heritage-accent-primary", "--heritage-surface-page"],
    ["--heritage-accent-primary", "--heritage-surface-selected"],
    ["--heritage-accent-on-primary", "--heritage-accent-primary"],
    ["--heritage-accent-on-primary", "--heritage-accent-primary-hover"],
    ["--heritage-state-disabled-text", "--heritage-state-disabled-surface"],
    ["--heritage-state-error-text", "--heritage-surface-selected"],
  ])("%s on %s reads at 4.5:1 or more", (text, surface) => {
    expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["--heritage-surface-page", "--heritage-surface-card"])("a field's border on %s stands out at 3:1 or more", (surface) => {
    expect(contrast("--heritage-border-field", surface)).toBeGreaterThanOrEqual(3);
  });

  it("a tribute inside the Builder gets back every role the Builder overrides", () => {
    const block = /:root,\s*\[data-heritage-tribute\]\s*\{([\s\S]*?)\n\}/.exec(semantic)![1];
    const overridden = [...declared.keys()].filter((name) => name.startsWith("--heritage-"));
    expect(overridden.length).toBeGreaterThan(10);
    for (const name of overridden) expect(block).toContain(`${name}:`);
  });
});
