import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AssembledMemorial } from "./assemble-memorial";
import { LoadedPhotos, signedUrlEndsSoon, signedUrlRemainingMs } from "./loaded-photos";

const NOW = Date.parse("2027-01-01T12:00:00Z");
const signed = (file: string, secondsLeft: number, serial = "a") =>
  `https://storage.test/object/sign/memorial-media/${file}?token=h.${Buffer.from(JSON.stringify({ url: file, serial, exp: NOW / 1000 + secondsLeft })).toString("base64url")}.s`;

const assembly = (hero: string, src: string, variantSrc: string) =>
  ({
    status: "assembled",
    sections: [
      { sectionId: "hero", rendererKey: "HeroIntemporel", props: { photo: { readUrl: hero } } },
      { sectionId: "gallery", rendererKey: "GalleryIntemporel", props: { media: [{ mediaId: "1", src, variantSrc }, { mediaId: "2", src }] } },
    ],
    archivedSections: [],
  }) as unknown as AssembledMemorial;
const addresses = (assembled: AssembledMemorial) => {
  const [hero, gallery] = assembled.sections as unknown as [{ props: { photo: { readUrl: string } } }, { props: { media: { src: string; variantSrc?: string }[] } }];
  return { hero: hero.props.photo.readUrl, ...gallery.props.media[0] };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("COR-01 — a photograph already in the page is not downloaded again", () => {
  it("keeps the address already loaded for the same stored file; the Viewer's original keeps the new one", () => {
    const loaded = new LoadedPhotos();
    const [hero, print, original] = [signed("hero.jpg", 250), signed("p-960.webp", 250), signed("p.jpg", 250)];
    [hero, print, original].forEach((url) => loaded.note(url));
    const fresh = signed("p.jpg", 300, "b");
    expect(addresses(loaded.reuse(assembly(signed("hero.jpg", 300, "b"), fresh, signed("p-960.webp", 300, "b"))))).toMatchObject({ hero, src: fresh, variantSrc: print });
  });

  it("takes the new address for another photo, and for an address in its last minute", () => {
    const loaded = new LoadedPhotos();
    loaded.note(signed("hero.jpg", 250));
    const replaced = signed("hero-2.jpg", 300, "b");
    expect(addresses(loaded.reuse(assembly(replaced, "", replaced))).hero).toBe(replaced);
    vi.setSystemTime(NOW + 191_000);
    const again = signed("hero.jpg", 491, "b");
    expect(addresses(loaded.reuse(assembly(again, "", again))).hero).toBe(again);
  });

  it("notes only signed addresses, and never changes the assembly it was given", () => {
    const loaded = new LoadedPhotos();
    loaded.note("/assets/decor.avif");
    loaded.note("blob:https://site.test/1");
    const given = assembly(signed("hero.jpg", 300), "", "");
    expect(loaded.reuse(given)).toBe(given);
  });

  it("reads the time left from the address itself", () => {
    expect(signedUrlRemainingMs(signed("a.jpg", 120))).toBe(120_000);
    expect(signedUrlRemainingMs("https://storage.test/a.jpg")).toBeNull();
    expect(signedUrlEndsSoon(signed("a.jpg", 59))).toBe(true);
    expect(signedUrlEndsSoon(signed("a.jpg", 61))).toBe(false);
    expect(signedUrlEndsSoon("blob:x")).toBe(false);
  });
});
