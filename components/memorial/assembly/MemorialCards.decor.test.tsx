// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { useLayoutEffect, useRef } from "react";
import { cleanup, render } from "@testing-library/react";
import { MemorialCards } from "./MemorialCards";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** A renderer measuring itself on arrival, like the real ones: what does its rubrique say at that moment? */
function Renderer({ seen }: { seen: (state: string | null) => void }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => seen(ref.current!.closest("[data-memorial-section]")!.getAttribute("data-decor")), [seen]);
  return <p ref={ref} />;
}

describe("COR-01 — changing the appearance", () => {
  it("the new renderers arrive in a rubrique already held: no decor leaves before the Hero's", () => {
    let approach: () => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        targets: Element[] = [];
        constructor(callback: (entries: unknown[], observer: unknown) => void) {
          approach = () => callback(this.targets.map((target) => ({ isIntersecting: true, target })), this);
        }
        observe(target: Element) { this.targets.push(target); }
        unobserve() {}
        disconnect() {}
      },
    );
    const seen = vi.fn();
    const deck = (appearance: string) => (
      <MemorialCards decorKey={appearance}>
        <div data-memorial-section="hero" />
        <div data-memorial-section="ceremony" data-decor="wait">
          <Renderer key={appearance} seen={seen} />
        </div>
      </MemorialCards>
    );
    const { container, rerender } = render(deck("intemporel"));
    const ceremony = container.querySelector('[data-memorial-section="ceremony"]')!;
    approach();
    expect(ceremony.hasAttribute("data-decor")).toBe(false);

    rerender(deck("epure"));
    expect(container.querySelector('[data-memorial-section="ceremony"]')).toBe(ceremony);
    expect(seen.mock.calls).toEqual([["wait"], ["held"]]);
  });
});
