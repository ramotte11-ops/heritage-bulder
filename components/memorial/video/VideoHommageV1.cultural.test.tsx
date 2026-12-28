// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { VIDEO_COMPOSITIONS } from "@/config/video-compositions";
import type { VideoHommageItem } from "@/lib/memorial/video/video-hommage";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/font/google", () => ({
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

const { VideoHommageV1 } = await import("./VideoHommageV1");
const { VideoHommageV1Section } = await import("./VideoHommageV1Section");

afterEach(cleanup);

const stream = (id: string, title: string | null, durationSeconds: number): VideoHommageItem => ({
  id,
  title,
  durationSeconds,
  status: "ready",
  source: { kind: "stream", url: `https://stream.example/${id}.m3u8`, posterUrl: `https://image.example/${id}.jpg`, expiresAt: "2099-01-01T00:00:00Z" },
});
const FOUR = [stream("v-a", "Souvenirs de famille", 204), stream("v-b", null, 137), stream("v-c", "Les petits bonheurs", 113), stream("v-d", "Au jardin", 40)];

describe("13-B.11 — compositions culturelles (même moteur)", () => {
  it.each(Object.values(VIDEO_COMPOSITIONS))("$id : ses deux fonds, son ambiance, aucun Master universel ni aucune marque", (composition) => {
    const { container } = render(<VideoHommageV1 items={FOUR.slice(0, 3)} skinVariant="light" language="fr" dress="epure" composition={composition} />);
    const section = container.querySelector("[data-video-hommage]")!;
    expect(section.getAttribute("data-dress")).toBe("cultural");
    expect(section.getAttribute("data-composition")).toBe(composition.id);
    const scope = container.querySelector("[data-heritage-skin]")!;
    expect(scope.getAttribute("data-heritage-skin")).toBe(composition.collection);
    expect(scope.getAttribute("data-heritage-skin-variant")).toBe(composition.variant);
    expect([...container.querySelectorAll("[data-video-ground]")].map((img) => img.getAttribute("src"))).toEqual([composition.mobile.webp, composition.desktop.webp]);
    for (const img of container.querySelectorAll("[data-video-ground]")) {
      expect(img.getAttribute("alt")).toBe("");
      expect(img.getAttribute("loading")).toBe("lazy");
    }
    expect(container.querySelector("[data-video-master]")).toBeNull();
    expect(container.textContent).not.toMatch(/heritage|hommage intemporel/i);
    expect(screen.getByRole("heading", { level: 2, name: "Des instants pour se souvenir" })).toBeTruthy();
  });

  it("les vignettes, titres et durées sont ceux des vidéos ; la sélection reste celle du moteur", () => {
    render(<VideoHommageV1 items={FOUR.slice(0, 3)} skinVariant="dark" language="fr" composition={VIDEO_COMPOSITIONS["intemporel-juif"]} />);
    const buttons = within(screen.getByRole("list", { name: "Choisir un souvenir" })).getAllByRole("button");
    expect(buttons.map((button) => button.querySelector("img")?.getAttribute("src"))).toEqual(["v-a", "v-b", "v-c"].map((id) => `https://image.example/${id}.jpg`));
    expect(buttons[0]!.getAttribute("aria-label")).toBe("Lire Souvenirs de famille, 3 min 24 s");
    expect(buttons[1]!.textContent).toContain("Souvenir 2");
    fireEvent.click(buttons[2]!);
    expect(buttons.map((button) => button.getAttribute("aria-pressed"))).toEqual(["false", "false", "true"]);
  });

  it("une vidéo : le lecteur seul ; deux : deux rangées, aucun emplacement fictif", () => {
    const composition = VIDEO_COMPOSITIONS["epure-africain"];
    const { container, rerender } = render(<VideoHommageV1 items={FOUR.slice(0, 1)} skinVariant="light" language="fr" composition={composition} />);
    expect(container.querySelector("[data-video-selectors]")).toBeNull();
    expect(container.querySelectorAll("[data-video-player]")).toHaveLength(1);
    rerender(<VideoHommageV1 items={FOUR.slice(0, 2)} skinVariant="light" language="fr" composition={composition} />);
    expect(container.querySelectorAll("[data-video-selector]")).toHaveLength(2);
    expect(container.querySelector("[data-video-more]")).toBeNull();
  });

  it("au-delà de trois : « Voir plus de vidéos » du moteur, mêmes sélecteurs", () => {
    const { container } = render(<VideoHommageV1 items={[...FOUR, stream("v-e", null, 12)]} skinVariant="light" language="fr" composition={VIDEO_COMPOSITIONS["epure-indien"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Voir plus de vidéos" }));
    expect(container.querySelector('[data-video-selector="3"] img')?.getAttribute("src")).toBe("https://image.example/v-d.jpg");
  });

  it("page publique : la composition assemblée, et rien sans vidéo signée", () => {
    const items = [{ id: "v-a", title: "Au jardin", durationSeconds: 12 }];
    const signed = { hlsUrl: "https://stream.mux.com/a.m3u8?token=t", posterUrl: "https://image.mux.com/a.webp?token=t", mp4Url: null, expiresAt: "2099-01-01T00:00:00.000Z", durationSeconds: 12 };
    const composition = VIDEO_COMPOSITIONS["intemporel-africain"];
    const { container, rerender } = render(<VideoHommageV1Section skinVariant="dark" language="fr" items={items} composition={composition} publicPlayback={{ "v-a": signed } as never} />);
    expect(container.querySelector("[data-composition]")?.getAttribute("data-composition")).toBe("intemporel-africain");
    rerender(<VideoHommageV1Section skinVariant="dark" language="fr" items={items} composition={composition} publicPlayback={{}} />);
    expect(container.innerHTML).toBe("");
  });
});
