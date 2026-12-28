// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { solveContributionsScene, type ContributionSceneItem } from "@/lib/memorial/contributions/contributions-scene";
import { createPlacements, type PlacementPort } from "@/lib/memorial/contributions/placement/placement-client";
import { createPlacementEngine, sceneOptions, type PlacementReply, type PlacementRequest } from "@/lib/memorial/contributions/placement/placement-engine";
import { anonymousItems, sceneKey, type ServedScenes } from "@/lib/memorial/contributions/placement/placement-scene";
import { COMPOSING_NOTICE_MS } from "@/components/memorial/ComposingNotice";
import { ContributionsSection, type ContributionsSectionProps } from "./ContributionsSection";
import type { ContributionContent } from "./ContributionsSceneDesktop";
import { PlacementsProvider } from "@/components/memorial/placements";

/** 13-B.14 — la rubrique pendant, après et sans la composition. */
const photo = (id: string, width: number, height: number): ContributionSceneItem => ({ id, kind: "photo", photo: { width, height } });
const items: ContributionSceneItem[] = [photo("a", 3024, 4032), photo("b", 4032, 3024), { id: "c", kind: "condolence" }];
const contentsOf = (list: readonly ContributionSceneItem[], link = "1"): Record<string, ContributionContent> =>
  Object.fromEntries(list.map((it) => [it.id, { author: `Proche-${it.id}`, text: it.photo ? null : "Pensées", caption: null, photo: it.photo ? { src: `https://storage.test/${it.id}?v=${link}`, ...it.photo } : null }]));

/** Le vrai moteur, qui ne répond que lorsque le test le décide. */
function heldEngine() {
  const sent: PlacementRequest[] = [];
  const later: (() => void)[] = [];
  const port: PlacementPort = (reply: (r: PlacementReply) => void) => {
    const engine = createPlacementEngine(reply, { sliceMs: Infinity, defer: (run) => later.push(run) });
    return { send: (r) => (sent.push(r), engine.receive(r)), close: () => undefined };
  };
  return { placements: createPlacements(port), sent, answer: () => act(() => { while (later.length) later.shift()!(); }) };
}
const show = (engine: ReturnType<typeof heldEngine>, props: Partial<ContributionsSectionProps> = {}) => {
  const all = { theme: "light" as const, items, contents: contentsOf(props.items ?? items), title: "Contributions", subtitle: "", closing: "", ...props };
  const tree = (more: Partial<ContributionsSectionProps> = {}) => (
    <PlacementsProvider value={engine.placements}>
      <ContributionsSection {...all} {...more} />
    </PlacementsProvider>
  );
  const view = render(tree());
  return { ...view, tree, again: (more: Partial<ContributionsSectionProps>) => view.rerender(tree(more)) };
};
const cards = () => [...document.querySelectorAll<HTMLElement>("[data-contributions-scene] li[data-contribution]")].map((n) => /storage\.test\/(\w+)|Proche-(\w+)/.exec(n.innerHTML)?.slice(1).find(Boolean)).sort();
const host = () => document.querySelector<HTMLElement>("[data-contributions-scene-host]")!;

beforeEach(() => {
  const proto = HTMLDialogElement.prototype as HTMLDialogElement & { showModal?: () => void };
  proto.showModal ??= function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("en attendant la composition", () => {
  it("décor, titre et action tout de suite ; un signe discret seulement si l'attente dure ; puis les cartes, sans changer la hauteur", () => {
    vi.useFakeTimers();
    const engine = heldEngine();
    show(engine);
    expect(host().dataset.contributionsPlacements).toBe("composing");
    expect(host().getAttribute("aria-busy")).toBe("true");
    expect(document.body.textContent).toContain("Contributions");
    expect(cards()).toEqual([]);
    const height = document.querySelector<HTMLElement>("[data-contributions-scene]")!.getAttribute("style");
    expect(screen.queryByRole("status")).toBeNull();
    act(() => vi.advanceTimersByTime(COMPOSING_NOTICE_MS));
    expect(screen.getByRole("status").textContent).toBe("Un instant…");
    engine.answer();
    expect(host().dataset.contributionsPlacements).toBe("ready");
    expect(host().hasAttribute("aria-busy")).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
    expect(cards()).toEqual(["a", "b", "c"]);
    expect(document.querySelector<HTMLElement>("[data-contributions-scene]")!.getAttribute("style")).toBe(height);
  });

  it("le rendu serveur ne calcule rien", () => {
    const engine = heldEngine();
    renderToString(show(engine).tree());
    expect(engine.sent).toHaveLength(1);
  });
});

describe("rien n'est recalculé sans raison", () => {
  it("un lien de photographie renouvelé : la même scène, la photographie nouvelle, aucune demande", () => {
    const engine = heldEngine();
    const view = show(engine);
    engine.answer();
    view.again({ items: items.map((it) => ({ ...it })), contents: contentsOf(items, "2") });
    expect(engine.sent).toHaveLength(1);
    expect(host().dataset.contributionsPlacements).toBe("ready");
    expect(document.body.innerHTML).toContain("https://storage.test/a?v=2");
    expect(document.body.innerHTML).not.toContain("https://storage.test/a?v=1");
  });

  it("la composition gardée par le serveur est posée sans moteur", async () => {
    const engine = heldEngine();
    const frame = "mobile" as const;
    const scene = { status: "PASS" as const, placements: solveContributionsScene(anonymousItems(items), sceneOptions(frame, "light")).placements };
    const servedScenes: Promise<ServedScenes> = Promise.resolve({ mobile: { key: sceneKey(frame, "light", items), scene } });
    show(engine, { servedScenes });
    await act(async () => servedScenes);
    await act(async () => undefined);
    expect(cards()).toEqual(["a", "b", "c"]);
    expect(engine.sent).toHaveLength(0);
  });

  it("dépôt muet ou en échec : le navigateur compose lui-même", async () => {
    vi.useFakeTimers();
    const broken = Promise.reject<null>(new Error("panne"));
    broken.catch(() => undefined);
    for (const servedScenes of [new Promise<null>(() => undefined), broken]) {
      const engine = heldEngine();
      show(engine, { servedScenes });
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
      expect(engine.sent).toHaveLength(1);
      engine.answer();
      expect(cards()).toEqual(["a", "b", "c"]);
      cleanup();
    }
  });
});

describe("la liste change pendant la visite", () => {
  it("contribution retirée : elle disparaît aussitôt, les autres attendent leur nouvelle place", () => {
    const engine = heldEngine();
    const view = show(engine);
    engine.answer();
    const rest = items.slice(1);
    view.again({ items: rest, contents: contentsOf(rest) });
    expect(cards()).toEqual(["b", "c"]);
    expect(host().dataset.contributionsPlacements).toBe("composing");
    engine.answer();
    expect(cards()).toEqual(["b", "c"]);
    expect(host().dataset.contributionsPlacements).toBe("ready");
  });

  it("retirée pendant le calcul : le résultat en retard n'est jamais posé", () => {
    const engine = heldEngine();
    const view = show(engine);
    const rest = items.slice(1);
    view.again({ items: rest, contents: contentsOf(rest) });
    expect(engine.sent.map((r) => r.type)).toEqual(["scene", "close", "scene"]);
    engine.answer();
    expect(cards()).toEqual(["b", "c"]);
  });

  it("remplacée par une autre de même forme : même composition, jamais l'ancienne", () => {
    const engine = heldEngine();
    const view = show(engine);
    engine.answer();
    const next = [photo("d", 1536, 2048), ...items.slice(1)];
    view.again({ items: next, contents: contentsOf(next) });
    expect(cards()).toEqual(["b", "c", "d"]);
    expect(engine.sent).toHaveLength(1);
  });

  it("Album ouvert : une contribution retirée en disparaît aussitôt, l'Album reste ouvert puis se recompose", () => {
    const engine = heldEngine();
    const many = Array.from({ length: 9 }, (_, i): ContributionSceneItem => (i % 2 ? photo(`p${i}`, 4, 3) : { id: `m${i}`, kind: "condolence" }));
    const view = show(engine, { items: many, contents: contentsOf(many) });
    fireEvent.click(screen.getByRole("button", { name: /Voir tous les messages/ }));
    const inAlbum = () => [...document.querySelectorAll<HTMLElement>("[data-contributions-album] [data-item-id]")].map((n) => n.dataset.itemId);
    // Ouvert tout de suite, avant la première planche.
    expect(document.querySelector("[data-contributions-album-host]")).not.toBeNull();
    expect(inAlbum()).toEqual([]);
    engine.answer();
    expect(inAlbum().length).toBeGreaterThan(5);
    const rest = many.filter((it) => it.id !== "p1");
    view.again({ items: rest, contents: contentsOf(rest) });
    expect(inAlbum()).not.toContain("p1");
    expect(inAlbum().length).toBeGreaterThan(4);
    engine.answer();
    expect(inAlbum()).not.toContain("p1");
    expect(document.querySelector("[data-contributions-album-host]")).not.toBeNull();
  });
});

describe("13-B.14, complément PO — la composition de secours", () => {
  const tall = [photo("a", 1080, 1920), photo("b", 1080, 1920), photo("c", 1080, 1920), photo("d", 1080, 1920)];

  it("quatre photographies 9:16, sans composition possible jusqu'ici : les quatre sont là", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 1440, height: 900, x: 0, y: 0, top: 0, left: 0, right: 1440, bottom: 900 } as DOMRect);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1440);
    expect(solveContributionsScene(tall, sceneOptions("desktop", "light")).status).toBe("CONTRIBUTIONS_NO_HARMONIOUS_PLACEMENT");
    const engine = heldEngine();
    show(engine, { items: tall });
    engine.answer();
    expect(document.querySelector("[data-contributions-scene]")!.getAttribute("data-contributions-scene")).toBe("desktop");
    expect(cards()).toEqual(["a", "b", "c", "d"]);
    expect(screen.queryByRole("button", { name: /Voir tous les messages/ })).toBeNull();
  });

  it("moins de cartes que de contributions : « Voir tous les messages » donne accès à toutes", () => {
    const engine = heldEngine();
    const key = sceneKey("mobile", "light", tall);
    const placements = solveContributionsScene(anonymousItems(tall.slice(0, 3)), sceneOptions("mobile", "light")).placements;
    engine.placements.offer({ mobile: { key, scene: { status: "PASS", placements } } });
    show(engine, { items: tall });
    expect(cards()).toEqual(["a", "b", "c"]);
    fireEvent.click(screen.getByRole("button", { name: /Voir tous les messages/ }));
    engine.answer();
    expect(new Set([...document.querySelectorAll("[data-contributions-album] li[data-contribution]")].map((n) => /storage\.test\/(\w+)/.exec(n.innerHTML)?.[1]))).toEqual(new Set(["a", "b", "c", "d"]));
  });

  it("moteur en erreur : la page pose le secours elle-même", () => {
    vi.useFakeTimers();
    let reply: (r: PlacementReply) => void = () => undefined;
    const sent: PlacementRequest[] = [];
    const placements = createPlacements((r) => {
      reply = r;
      return { send: (request) => sent.push(request), close: () => undefined };
    });
    render(
      <PlacementsProvider value={placements}>
        <ContributionsSection theme="light" items={items} contents={contentsOf(items)} title="Contributions" subtitle="" closing="" />
      </PlacementsProvider>,
    );
    act(() => reply({ type: "error", id: sent[0].id }));
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(host().dataset.contributionsPlacements).toBe("ready");
    expect(cards()).toEqual(["a", "b", "c"]);
  });

  it("pas même un secours : le titre et les actions restent, l'Album donne accès à tout", () => {
    let reply: (r: PlacementReply) => void = () => undefined;
    const sent: PlacementRequest[] = [];
    const placements = createPlacements((r) => {
      reply = r;
      return { send: (request) => sent.push(request), close: () => undefined };
    });
    render(
      <PlacementsProvider value={placements}>
        <ContributionsSection theme="light" items={items} contents={contentsOf(items)} title="Contributions" subtitle="" closing="" />
      </PlacementsProvider>,
    );
    expect(screen.queryByRole("button", { name: /Voir tous les messages/ })).toBeNull();
    act(() => reply({ type: "scene", id: sent[0].id, scene: { status: "STOP", placements: [] } }));
    expect(host().dataset.contributionsPlacements).toBe("unplaced");
    expect(host().hasAttribute("aria-busy")).toBe(false);
    expect(document.querySelector("[data-contributions-scene]")).not.toBeNull();
    expect(screen.getByRole("button", { name: /Voir tous les messages/ })).toBeTruthy();
  });
});
