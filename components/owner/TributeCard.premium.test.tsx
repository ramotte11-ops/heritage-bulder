// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FamilyTribute } from "@/lib/owner/family-space";
import { TributeCard } from "./TributeCard";
import { ContributionsCard } from "./FamilyFeatures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const base: FamilyTribute = {
  id: "tribute",
  displayName: "Rani Facteur",
  language: "fr",
  state: "in_preparation",
  years: "1948 – 2023",
  photo: null,
  publicSlug: null,
  freeDeadlines: null,
};

afterEach(cleanup);

/** T2-UX lot 2 — UX-05 (Premium distinct de la publication), UX-06 (clé masquée), UX-11 (condoléances). */
describe("TributeCard — Premium, apart from the publication state", () => {
  it("shows no Premium mark and keeps the key action for a free tribute", () => {
    const { container } = render(<TributeCard tribute={base} photo={null} language="fr" notes={[]} />);
    expect(container.querySelector("[data-tribute-premium]")).toBeNull();
    expect(container.querySelector("[data-tribute-use-key]")).not.toBeNull();
  });

  it("marks a converted draft Premium, says when its ten years begin, and keeps « En préparation » as its state", () => {
    const tribute = { ...base, premium: { startsAtPublication: true, until: null } };
    const { container } = render(
      <TributeCard tribute={tribute} photo={null} language="fr" notes={[]} premium="Dix années à compter de la première publication" />,
    );
    const mark = container.querySelector("[data-tribute-premium]");
    expect(mark?.textContent).toBe("PremiumDix années à compter de la première publication");
    expect(container.querySelector("[data-state]")?.getAttribute("data-state")).toBe("in_preparation");
    expect(container.querySelector("[data-tribute-use-key]")).toBeNull();
  });

  it("gives the real end for a published Premium tribute in each language, and hides the key action", () => {
    const tribute = { ...base, state: "published" as const, publicSlug: "abc123def456", premium: { startsAtPublication: false, until: "2036-12-18T10:00:00Z" } };
    for (const [language, text] of [["fr", "Jusqu’au 18 décembre 2036"], ["en", "Until 18 December 2036"], ["es", "Hasta el 18 de diciembre de 2036"]] as const) {
      const { container, unmount } = render(<TributeCard tribute={tribute} photo={null} language={language} notes={[]} premium={text} />);
      expect(container.querySelector("[data-tribute-premium]")?.textContent).toContain(text);
      expect(container.querySelector("[data-tribute-use-key]")).toBeNull();
      unmount();
    }
  });

  it("does not repeat a second commercial label when the Premium mark already says it", () => {
    const tribute = { ...base, premium: { startsAtPublication: false, until: null } };
    const { container } = render(
      <TributeCard tribute={tribute} photo={null} language="fr" notes={[]} premium="" commerce={{ view: "already_complete" } as never} />,
    );
    expect(container.querySelectorAll("[data-tribute-premium]")).toHaveLength(1);
    expect(container.textContent).not.toContain("Hommage complet");
  });
});

describe("ContributionsCard — condolences (UX-11)", () => {
  it("says condolences are published at once and links to the published view", () => {
    render(
      <ContributionsCard
        language="fr"
        summary={{ status: "ready", pending: 0 }}
        href="/owner/hommages/t/contributions"
        condolencesHref="/owner/hommages/t/contributions?vue=published"
      />,
    );
    expect(screen.getByText(/Les condoléances sont publiées dès leur dépôt/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Voir les condoléances publiées/ }).getAttribute("href"))
      .toBe("/owner/hommages/t/contributions?vue=published");
  });
});
