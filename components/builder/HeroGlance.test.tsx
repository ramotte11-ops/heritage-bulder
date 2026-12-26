// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { createPreviewOverlay } from "@/lib/builder/preview-overlay";
import { HeroGlance } from "./HeroGlance";

let observed: () => void;
const room = { width: 390, height: 500 };
/** A Hero of the Mobile Masters, or of the Desktop ones. */
let ratio = 1672 / 941;

function lay() {
  vi.stubGlobal("ResizeObserver", class { constructor(run: () => void) { observed = run; } observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => room.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => room.height);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (this: HTMLElement) { return parseFloat(this.style.width) * ratio; });
}
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("draws the whole Hero in the room it is given, in its own proportions", () => {
  lay();
  const refit = vi.fn();
  window.addEventListener("resize", refit);
  const { container } = render(<HeroGlance><p>Hero</p></HeroGlance>);
  const slot = container.querySelector<HTMLElement>("[data-hero-glance]")!;
  const frame = slot.firstElementChild as HTMLElement;

  // Mobile layout: a narrower Hero, never a scaled one.
  Object.assign(window, { innerWidth: 390 });
  observed();
  expect(slot.dataset.heroGlance).toBe("ready");
  expect(parseFloat(frame.style.width) * ratio).toBeCloseTo(500);
  expect(frame.style.transform).toBe("");
  expect(parseFloat(frame.style.left)).toBe(Math.round((390 - 500 / ratio) / 2));
  // Its name engine measures again, once per width.
  const times = refit.mock.calls.length;
  observed();
  expect(refit).toHaveBeenCalledTimes(times);

  // Desktop: laid out at full width, then reduced as one piece.
  Object.assign(window, { innerWidth: 1280 });
  Object.assign(room, { width: 1280, height: 360 });
  ratio = 941 / 1672;
  observed();
  expect(frame.style.width).toBe("1280px");
  expect(Number(/scale\((.+)\)/.exec(frame.style.transform)![1]) * 1280 * ratio).toBeCloseTo(360);

  // Room to spare: its natural size, never larger than its Master.
  Object.assign(room, { width: 2400, height: 2000 });
  observed();
  expect([frame.style.width, frame.style.transform, frame.style.left]).toEqual(["1672px", "", "364px"]);
  window.removeEventListener("resize", refit);
});

it("Back closes the enlarged Hero first, then what is under it", () => {
  const overlay = createPreviewOverlay();
  const under = () => {}, above = () => {};
  const closeUnder = overlay.opened(under);
  const closeAbove = overlay.opened(above);
  expect(overlay.closer()).toBe(above);
  closeAbove();
  expect(overlay.closer()).toBe(under);
  closeUnder();
  expect(overlay.closer()).toBeNull();
});
