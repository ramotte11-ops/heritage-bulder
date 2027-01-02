// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HERO_FIRST_MAX_MS, openDecorsOnApproach } from "./decor-gate";

class Observer {
  static last: Observer;
  seen = new Set<Element>();
  constructor(readonly callback: IntersectionObserverCallback, readonly options: IntersectionObserverInit) {
    Observer.last = this;
  }
  observe(el: Element) { this.seen.add(el); }
  unobserve(el: Element) { this.seen.delete(el); }
  disconnect() { this.seen.clear(); }
  approach(el: Element) { this.callback([{ isIntersecting: true, target: el } as unknown as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
}

function deck({ loaded = false } = {}) {
  document.body.innerHTML = `<div id="deck">
    <div data-memorial-section="hero"><img id="photo"><img id="art"><img id="other-format"></div>
    <div data-memorial-section="deathNotice" data-decor="wait"></div>
    <div data-memorial-section="story" data-decor="wait"></div>
  </div>`;
  const root = document.getElementById("deck")!;
  const [hero, notice, story] = Array.from(root.children) as HTMLElement[];
  hero.getBoundingClientRect = () => ({ bottom: 800 }) as DOMRect;
  for (const img of hero.querySelectorAll("img")) {
    Object.defineProperty(img, "complete", { value: loaded });
    img.getClientRects = () => (img.id === "other-format" ? [] : [{}]) as unknown as DOMRectList;
  }
  return { root, notice, story, photo: document.getElementById("photo")!, art: document.getElementById("art")! };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", Observer);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("COR-01 — the Hero first, the decors on approach", () => {
  it("waits for the Hero's displayed images, then opens each rubrique one screen ahead, for good", () => {
    const { root, notice, story, photo, art } = deck();
    openDecorsOnApproach(root);
    expect([notice, story].map((el) => el.getAttribute("data-decor"))).toEqual(["held", "held"]);
    photo.dispatchEvent(new Event("load"));
    expect(Observer.last.seen.size).toBe(0);
    art.dispatchEvent(new Event("load"));
    expect(Observer.last.seen.size).toBe(2);
    expect(Observer.last.options.rootMargin).toBe("100% 0px");
    Observer.last.approach(notice);
    expect(notice.hasAttribute("data-decor")).toBe(false);
    expect(story.getAttribute("data-decor")).toBe("held");
    expect(Observer.last.seen.has(notice)).toBe(false);
  });

  it.each([
    ["a failed photo", ({ photo, art }: ReturnType<typeof deck>) => { photo.dispatchEvent(new Event("error")); art.dispatchEvent(new Event("load")); }],
    ["a slow Hero", () => vi.advanceTimersByTime(HERO_FIRST_MAX_MS)],
    ["the reader scrolling", () => window.dispatchEvent(new Event("scroll"))],
  ])("%s never keeps the decors away", (_name, happens) => {
    const scene = deck();
    openDecorsOnApproach(scene.root);
    expect(Observer.last.seen.size).toBe(0);
    happens(scene);
    expect(Observer.last.seen.size).toBe(2);
  });

  it("does not wait when the Hero is already in", () => {
    const { root } = deck({ loaded: true });
    openDecorsOnApproach(root);
    expect(Observer.last.seen.size).toBe(2);
  });

  it("opens everything for printing, and where the browser cannot observe", () => {
    const printed = deck();
    openDecorsOnApproach(printed.root);
    window.dispatchEvent(new Event("beforeprint"));
    expect(printed.root.querySelector("[data-decor]")).toBeNull();

    vi.stubGlobal("IntersectionObserver", undefined);
    const old = deck();
    openDecorsOnApproach(old.root);
    expect(old.root.querySelector("[data-decor]")).toBeNull();
  });

  it("holds the decors again as soon as another appearance takes their place", () => {
    const { root, notice, story } = deck({ loaded: true });
    const stop = openDecorsOnApproach(root);
    Observer.last.approach(notice);
    Observer.last.approach(story);
    stop();
    expect([notice, story].map((el) => el.getAttribute("data-decor"))).toEqual(["held", "held"]);
    expect(root.firstElementChild!.hasAttribute("data-decor")).toBe(false);
  });

  it("leaves nothing behind once the page is closed", () => {
    const { root } = deck();
    openDecorsOnApproach(root)();
    vi.advanceTimersByTime(HERO_FIRST_MAX_MS * 2);
    window.dispatchEvent(new Event("scroll"));
    expect(Observer.last.seen.size).toBe(0);
  });
});
