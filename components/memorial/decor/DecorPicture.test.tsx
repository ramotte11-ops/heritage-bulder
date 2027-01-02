// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { DECOR_DERIVATIVES } from "@/config/decor-derivatives";
import { NO_DOWNLOAD_PIXEL } from "@/lib/memorial/decor/no-download-pixel";
import { DecorPicture } from "./DecorPicture";

const [master, avif] = Object.entries(DECOR_DERIVATIVES)[0];
afterEach(cleanup);

describe("COR-01 — DecorPicture", () => {
  it("offers the derivative, then the Master; the <img> itself has nothing to download", () => {
    const { container } = render(<DecorPicture src={master} className="layer" loading="lazy" aria-hidden="true" />);
    const sources = [...container.querySelectorAll("source")].map((source) => [source.type, source.getAttribute("srcset")]);
    expect(sources).toEqual([["image/avif", avif], ["", master]]);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(NO_DOWNLOAD_PIXEL);
    expect([img.className, img.getAttribute("loading"), img.alt]).toEqual(["layer", "lazy", ""]);
    // No box of its own: the layer stays exactly where the lone <img> was.
    expect(container.querySelector("picture")!.style.display).toBe("contents");
  });

  it("without a derivative, stays the plain <img> it was", () => {
    const { container } = render(<DecorPicture src="/assets/none.webp" />);
    expect(container.innerHTML).toBe('<img alt="" src="/assets/none.webp">');
  });
});
