// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { PendingActionLabel } from "@/components/builder/PendingActionLabel";
import { WaitingLink } from "@/components/builder/WaitingLink";
import { ArrivingImage } from "./ArrivingImage";
import { Skeleton } from "./Skeleton";
import { WaitingLine } from "./WaitingLine";

const root = path.resolve(import.meta.dirname, "../..");
const css = (file: string) => readFileSync(path.join(root, file), "utf8");
afterEach(cleanup);

describe("UX-D2 — the shared waits", () => {
  it("only the sentence is announced: dots, line and silhouettes are decorative, without any value", () => {
    const { container } = render(
      <>
        <PendingActionLabel pending pendingLabel="Un instant…">Continuer</PendingActionLabel>
        <WaitingLine />
        <Skeleton />
      </>,
    );
    expect(screen.getByRole("status").textContent).toBe("Un instant…");
    for (const mark of ["[data-waiting-dots]", "[data-waiting-line]", "[data-skeleton]"]) {
      expect(container.querySelector(mark)?.getAttribute("aria-hidden")).toBe("true");
    }
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("nothing of a wait exists once it is over", () => {
    const { container } = render(<PendingActionLabel pending={false} pendingLabel="Un instant…">Continuer</PendingActionLabel>);
    expect(container.querySelector("[data-waiting-dots]")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("dots in the Builder; the other spaces and the tributes keep their own wheel", () => {
    expect(css("styles/tokens/builder.css")).toMatch(/--heritage-wait-wheel: none;\s*--heritage-wait-dots: inline-flex;/);
    const shared = css("styles/tokens/semantic.css");
    const block = shared.slice(shared.indexOf(":root,\n[data-heritage-tribute]"));
    expect(block).toMatch(/--heritage-wait-wheel: block;\s*--heritage-wait-dots: none;/);
  });

  it("every movement stops under prefers-reduced-motion, where a press is still visible", () => {
    const waiting = css("components/feedback/waiting.module.css");
    const reduced = waiting.slice(waiting.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/\.dot,\s*\.line::after,\s*\.skeleton,\s*\.media\[data-media="waiting"\] \{\s*animation: none;/);
    const living = css("components/feedback/living.module.css");
    const still = living.slice(living.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(still).toMatch(/scale: none;\s*opacity: 0\.8;/);
  });

  it("the press is 97 % and a silhouette sweeps in two seconds — both tokens", () => {
    const tokens = css("styles/tokens/primitives.css");
    expect(tokens).toContain("--heritage-press-scale: 0.97;");
    expect(tokens).toContain("--heritage-motion-skeleton: 2s;");
  });
});

describe("UX-D2 — ArrivingImage", () => {
  it("wears its silhouette until the picture is there, and again for the next one", () => {
    const { rerender } = render(<ArrivingImage src="blob:one" alt="Photo" />);
    const image = screen.getByAltText("Photo");
    Object.defineProperty(image, "complete", { value: false, configurable: true });
    rerender(<ArrivingImage src="blob:two" alt="Photo" />);
    expect(image.getAttribute("data-media")).toBe("waiting");
    fireEvent.load(image);
    expect(image.getAttribute("data-media")).toBe("settled");
    rerender(<ArrivingImage src="blob:three" alt="Photo" />);
    expect(image.getAttribute("data-media")).toBe("waiting");
  });

  it("never waits for a picture that will not come", () => {
    const { rerender } = render(<ArrivingImage src="blob:one" alt="Photo" />);
    const image = screen.getByAltText("Photo");
    Object.defineProperty(image, "complete", { value: false, configurable: true });
    rerender(<ArrivingImage src="blob:two" alt="Photo" />);
    fireEvent.error(image);
    expect(image.getAttribute("data-media")).toBe("settled");
  });
});

describe("UX-D2 — WaitingLink", () => {
  const link = () => {
    render(<WaitingLink href="#next" pendingLabel="Un instant…">Retour</WaitingLink>);
    return screen.getByRole("link");
  };

  it("answers the click at once and finds its words again when the page comes back", () => {
    const element = link();
    fireEvent.click(element);
    expect(element.textContent).toBe("Un instant…");
    expect(element.getAttribute("aria-busy")).toBe("true");
    fireEvent(window, new Event("pageshow"));
    expect(element.textContent).toBe("Retour");
  });

  it("stays as it is when the click opens another tab", () => {
    const element = link();
    fireEvent.click(element, { ctrlKey: true });
    expect(element.textContent).toBe("Retour");
  });
});
