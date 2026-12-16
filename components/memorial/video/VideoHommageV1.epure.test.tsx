// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { VideoHommageItem } from "@/lib/memorial/video/video-hommage";

vi.mock("next/font/google", () => ({
  Cormorant_Garamond: () => ({ variable: "--font-heritage-hero-serif-mock", className: "" }),
  La_Belle_Aurore: () => ({ variable: "--font-heritage-hero-script-mock", className: "" }),
  EB_Garamond: () => ({ variable: "--font-heritage-ceremony-serif-mock", className: "" }),
  Playfair_Display: () => ({ variable: "--font-heritage-serif-mock", className: "" }),
  Inter: () => ({ variable: "--font-heritage-sans-mock", className: "" }),
}));

const { VideoHommageV1 } = await import("./VideoHommageV1");
const { VIDEO_EPURE_SPRIG, videoEpureMobileSceneHeight } = await import("@/config/video-epure-tokens");

afterEach(cleanup);

function stream(id: string, title: string | null, durationSeconds: number): VideoHommageItem {
  return {
    id,
    title,
    durationSeconds,
    status: "ready",
    source: { kind: "stream", url: `https://stream.example/${id}.m3u8`, posterUrl: `https://image.example/${id}.jpg`, expiresAt: "2099-01-01T00:00:00Z" },
  };
}

const THREE = [stream("v-a", "Souvenirs de famille", 204), stream("v-b", null, 137), stream("v-c", "Les petits bonheurs", 113)];

describe("13-L5 — Vidéo hommage, habillage Épure (même moteur)", () => {
  it("dresses the same section in Épure: Épure scope, no Intemporel Master, the title set by the rubrique", () => {
    const { container } = render(<VideoHommageV1 items={THREE} skinVariant="light" language="fr" dress="epure" />);
    const section = container.querySelector("[data-video-hommage]")!;
    expect(section.getAttribute("data-dress")).toBe("epure");
    expect(container.querySelector("[data-heritage-skin]")?.getAttribute("data-heritage-skin")).toBe("epure");
    expect(container.querySelector("[data-video-master]")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Des instants pour se souvenir" })).toBeTruthy();
    const sprig = container.querySelector(`img[src="${VIDEO_EPURE_SPRIG.src}"]`);
    expect(sprig?.getAttribute("alt")).toBe("");
  });

  it("keeps the Intemporel presentation untouched without a dress", () => {
    const { container } = render(<VideoHommageV1 items={THREE} skinVariant="light" language="fr" />);
    expect(container.querySelector("[data-video-hommage]")!.hasAttribute("data-dress")).toBe(false);
    expect(container.querySelector("[data-heritage-skin]")?.getAttribute("data-heritage-skin")).toBe("intemporel");
    expect(container.querySelectorAll("[data-video-master]").length).toBeGreaterThan(0);
  });

  it("draws each selector with the stream's signed poster, its title and duration, keeping the same accessible name", () => {
    render(<VideoHommageV1 items={THREE} skinVariant="light" language="fr" dress="epure" />);
    const list = screen.getByRole("list", { name: "Choisir un souvenir" });
    const buttons = within(list).getAllByRole("button");
    expect(buttons).toHaveLength(3);
    expect(buttons[0]!.getAttribute("aria-label")).toBe("Lire Souvenirs de famille, 3 min 24 s");
    expect(buttons[1]!.textContent).toContain("Souvenir 2");
    expect(buttons[1]!.querySelector("img")?.getAttribute("src")).toBe("https://image.example/v-b.jpg");
    expect(buttons[0]!.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(buttons[2]!);
    expect(buttons[2]!.getAttribute("aria-pressed")).toBe("true");
  });

  it("sizes the Mobile scene by the number of videos in the scene (1240 / 1392 / 1536)", () => {
    expect([1, 2, 3, 6].map(videoEpureMobileSceneHeight)).toEqual([1240, 1392, 1536, 1536]);
    const { container } = render(<VideoHommageV1 items={THREE.slice(0, 2)} skinVariant="light" language="fr" dress="epure" />);
    const scene = container.querySelector("[data-video-hommage] > div") as HTMLElement;
    expect(scene.style.getPropertyValue("--video-epure-scene-h")).toBe("1392");
  });

  it("keeps « Voir plus de vidéos » under the scene from the fourth video, in the Épure selectors", () => {
    const items = [...THREE, stream("v-d", "Noël 2019", 95), stream("v-e", null, 60)];
    const { container } = render(<VideoHommageV1 items={items} skinVariant="light" language="fr" dress="epure" />);
    const toggle = screen.getByRole("button", { name: "Voir plus de vidéos" });
    expect(container.querySelector("[data-video-more]")).toBeTruthy();
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: /Noël 2019/ }).querySelector("img")?.getAttribute("src")).toBe("https://image.example/v-d.jpg");
  });
});
