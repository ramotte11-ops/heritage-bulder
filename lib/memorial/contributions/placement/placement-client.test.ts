import { afterEach, describe, expect, it, vi } from "vitest";
import { contributionsAlbumSnapshot, solveContributionsAlbum, type ContributionsAlbumResult } from "@/lib/memorial/contributions/contributions-album";
import { contributionsRescue } from "@/lib/memorial/contributions/contributions-rescue";
import { solveContributionsScene, type ContributionSceneItem } from "@/lib/memorial/contributions/contributions-scene";
import { createPlacements, inlinePort, SCENE_DEADLINE_MS, WORKER_READY_MS, type PlacementPort } from "./placement-client";
import { createPlacementEngine, sceneOptions, type PlacementReply, type PlacementRequest } from "./placement-engine";
import { anonymousItems, bindScene, readStoredScene, sceneKey, shapesOf, type StoredScene } from "./placement-scene";

const photo = (id: string, width: number, height: number): ContributionSceneItem => ({ id, kind: "photo", photo: { width, height } });
const items: ContributionSceneItem[] = [{ id: "a1-personne", kind: "condolence" }, { id: "b2-personne", kind: "story" }, photo("c3-personne", 3024, 4032)];
const key = sceneKey("mobile", "light", items);

afterEach(() => vi.useRealTimers());

describe("placement anonyme et versionné", () => {
  it("la clé ne lit que la nature et le rapport des côtés", () => {
    expect(shapesOf(items)).toBe("C,R,P3:4");
    expect(sceneKey("mobile", "light", [{ id: "x", kind: "condolence" }, { id: "y", kind: "story" }, photo("z", 1536, 2048)])).toBe(key);
    expect(sceneKey("mobile", "light", [items[1], items[0], items[2]])).not.toBe(key);
    expect(sceneKey("desktop", "light", items)).not.toBe(key);
    expect(sceneKey("mobile", "epure", items)).not.toBe(key);
  });

  it("deux photographies de même rapport ont le même placement, au caractère près", () => {
    for (const [a, b] of [[[3024, 4032], [3, 4]], [[1080, 1350], [4, 5]], [[4000, 2250], [16, 9]], [[1999, 2665], [1999, 2665]]] as const) {
      for (const theme of ["light", "epure"] as const) {
        const solve = (size: readonly [number, number]) => JSON.stringify(solveContributionsScene([photo("0", size[0], size[1]), { id: "1", kind: "condolence" }], sceneOptions("mobile", theme)).placements);
        expect(solve(a)).toBe(solve(b));
      }
    }
  });

  it("une composition relue est vérifiée : tout doute la fait recalculer", () => {
    const placements = solveContributionsScene(items.map((it, i) => ({ ...it, id: `${i}` })), sceneOptions("mobile", "light")).placements;
    const good = JSON.parse(JSON.stringify({ status: "PASS", placements })) as StoredScene;
    expect(JSON.stringify(readStoredScene(good, items))).toBe(JSON.stringify(good));
    expect(bindScene(good, items).map((p) => p.itemId).sort()).toEqual(["a1-personne", "b2-personne", "c3-personne"]);
    expect(readStoredScene({ status: "STOP", placements: [] }, items)).toEqual({ status: "STOP", placements: [] });
    const broken: unknown[] = [null, "x", {}, { status: "PASS", placements: [] }, { status: "STOP", placements }, { status: "PASS", placements: placements.slice(1) }];
    const spoil = (change: (p: Record<string, unknown>) => void) => {
      const copy = JSON.parse(JSON.stringify(good)) as { placements: Record<string, unknown>[] };
      change(copy.placements[0]);
      broken.push(copy);
    };
    spoil((p) => (p.itemId = "1"));
    spoil((p) => (p.itemId = "9"));
    spoil((p) => (p.kind = "photo"));
    spoil((p) => (p.center = { x: null, y: 2 }));
    spoil((p) => (p.outer = []));
    spoil((p) => (p.layout = { kind: "polaroid" }));
    spoil((p) => delete p.rotationDeg);
    for (const value of broken) expect(readStoredScene(value, items)).toBeNull();
  });
});

/** Un Worker de théâtre : ce qui y entre est noté, ce qui en sort est décidé par le test. */
function stage() {
  const sent: PlacementRequest[] = [];
  let reply: (r: PlacementReply) => void = () => undefined;
  let fail = () => undefined as void;
  let closed = 0;
  const port: PlacementPort = (r, f) => {
    reply = r;
    fail = f;
    return { send: (request) => sent.push(request), close: () => closed++ };
  };
  return { port, sent, reply: (r: PlacementReply) => reply(r), fail: () => fail(), closed: () => closed };
}

describe("le moteur vu de la page", () => {
  it("rien de personnel n'est confié au moteur ; deux demandes égales n'en font qu'une ; le résultat est repris", () => {
    const worker = stage();
    const p = createPlacements(worker.port);
    p.request(key, "mobile", "light", items);
    p.request(key, "mobile", "light", items);
    expect(worker.sent).toHaveLength(1);
    expect(JSON.stringify(worker.sent)).not.toContain("personne");
    const heard = vi.fn();
    p.subscribe(heard);
    worker.reply({ type: "scene", id: worker.sent[0].id, scene: { status: "STOP", placements: [] } });
    expect(heard).toHaveBeenCalledTimes(1);
    expect(p.get(key)).toEqual({ status: "STOP", placements: [] });
    p.request(key, "mobile", "light", items);
    expect(worker.sent).toHaveLength(1);
  });

  it("une composition remise par le serveur évite tout calcul", () => {
    const worker = stage();
    const p = createPlacements(worker.port);
    p.offer({ mobile: { key, scene: { status: "STOP", placements: [] } } });
    p.request(key, "mobile", "light", items);
    expect(worker.sent).toHaveLength(0);
  });

  it("une demande abandonnée est retirée, et sa réponse tardive ignorée", () => {
    const worker = stage();
    const p = createPlacements(worker.port);
    p.request(key, "mobile", "light", items);
    p.release(key);
    expect(worker.sent.at(-1)).toEqual({ type: "close", id: worker.sent[0].id });
    worker.reply({ type: "scene", id: worker.sent[0].id, scene: { status: "STOP", placements: [] } });
    expect(p.get(key)).toBeUndefined();
  });

  it.each(["en panne", "impossible à créer"])("Worker %s : la page reprend les demandes en cours, mêmes placements", async (how) => {
    const worker = stage();
    const p = createPlacements(how === "en panne" ? worker.port : () => { throw new Error("refusé"); });
    p.request(key, "mobile", "light", items);
    if (how === "en panne") worker.fail();
    await vi.waitFor(() => expect(p.get(key)).toBeDefined());
    const direct = solveContributionsScene(items.map((it, i) => ({ ...it, id: `${i}` })), sceneOptions("mobile", "light")).placements;
    expect(JSON.stringify((p.get(key) as StoredScene).placements)).toBe(JSON.stringify(direct));
    if (how === "en panne") expect(worker.closed()).toBe(1);
  });

  it.each(["en erreur", "trop long"])("13-B.14, complément PO — moteur %s : la page compose la scène de secours, une seule fois", (how) => {
    vi.useFakeTimers();
    const worker = stage();
    const p = createPlacements(worker.port);
    p.request(key, "mobile", "light", items);
    if (how === "en erreur") worker.reply({ type: "error", id: worker.sent[0].id });
    else vi.advanceTimersByTime(SCENE_DEADLINE_MS);
    vi.advanceTimersByTime(1_000);
    const scene = p.get(key) as StoredScene;
    expect(scene.status).toBe("PASS");
    expect(JSON.stringify(scene.placements)).toBe(JSON.stringify(contributionsRescue(anonymousItems(items), sceneOptions("mobile", "light"))));
    p.request(key, "mobile", "light", items);
    expect(worker.sent.filter((r) => r.type === "scene")).toHaveLength(1);
    expect(WORKER_READY_MS).toBeLessThan(SCENE_DEADLINE_MS);
  });

  it("un secours abandonné ne revient pas", () => {
    vi.useFakeTimers();
    const worker = stage();
    const p = createPlacements(worker.port);
    p.request(key, "mobile", "light", items);
    worker.reply({ type: "error", id: worker.sent[0].id });
    p.release(key);
    vi.advanceTimersByTime(SCENE_DEADLINE_MS * 2);
    expect(p.get(key)).toBeUndefined();
  });

  it("si le secours lui-même échoue : indisponible, jamais une attente sans fin", () => {
    vi.useFakeTimers();
    const worker = stage();
    const p = createPlacements(worker.port);
    p.request(key, "mobile", "light", [{ id: "x", kind: "photo", photo: null as never }]);
    worker.reply({ type: "error", id: worker.sent[0].id });
    vi.advanceTimersByTime(SCENE_DEADLINE_MS * 2);
    const known = p.get(key);
    expect(known === "failed" || (known as StoredScene).status === "STOP").toBe(true);
  });
});

describe("Album par tranches", () => {
  const plain = (album: ContributionsAlbumResult) => JSON.parse(contributionsAlbumSnapshot(album)) as unknown;
  const list = Array.from({ length: 23 }, (_, i): ContributionSceneItem => (i % 3 === 0 ? photo(`id-${i}`, i % 2 ? 4 : 3, i % 2 ? 3 : 4) : { id: `id-${i}`, kind: i % 3 === 1 ? "condolence" : "story" }));
  const collect = (session: ReturnType<ReturnType<typeof createPlacements>["openAlbum"]>, count: number) => {
    const steps: ContributionsAlbumResult[] = [];
    const next = () => session.more(count, (album) => {
      steps.push(album);
      if (!album.complete) next();
    });
    next();
    return steps;
  };

  it("le même Album que d'un seul tenant, trois planches à la fois", () => {
    for (const frame of ["desktop", "mobile"] as const) {
      const steps = collect(createPlacements(inlinePort).openAlbum(frame, "light", list), 3);
      expect(steps[0].plates).toHaveLength(3);
      expect(plain(steps.at(-1)!)).toEqual(plain(solveContributionsAlbum(list, { frame, theme: "light" })));
      // Une planche déjà rendue garde son identité : elle n'est pas redessinée.
      expect(steps.at(-1)!.plates[0]).toBe(steps[0].plates[0]);
    }
  });

  it("Worker perdu en cours d'Album : la suite reprend où elle en était", async () => {
    let fail = () => undefined as void;
    const flaky: PlacementPort = (reply, failed) => {
      fail = failed;
      let answers = 0;
      return { ...inlinePort((r) => (r.type === "plates" && ++answers > 1 ? undefined : reply(r))) };
    };
    const session = createPlacements(flaky).openAlbum("mobile", "light", list);
    const steps = collect(session, 3);
    expect(steps).toHaveLength(1);
    fail();
    await vi.waitFor(() => expect(steps.at(-1)!.complete).toBe(true));
    expect(plain(steps.at(-1)!)).toEqual(plain(solveContributionsAlbum(list, { frame: "mobile", theme: "light" })));
  });

  it("fermé : plus rien n'arrive", () => {
    const later: (() => void)[] = [];
    const slow: PlacementPort = (reply) => ({ send: createPlacementEngine(reply, { sliceMs: 0, defer: (run) => later.push(run) }).receive, close: () => undefined });
    const session = createPlacements(slow).openAlbum("mobile", "light", list);
    const heard = vi.fn();
    session.more(3, heard);
    later.shift()!();
    session.close();
    while (later.length) later.shift()!();
    expect(heard).not.toHaveBeenCalled();
  });

  it("une scène longue rend la main entre deux essais", () => {
    const later: (() => void)[] = [];
    const engine = createPlacementEngine(() => undefined, { sliceMs: 0, defer: (run) => later.push(run) });
    engine.receive({ type: "scene", id: 1, frame: "desktop", theme: "epure", items: ["0", "1", "2"].map((id) => photo(id, 16, 9)) });
    let turns = 0;
    let longest = 0;
    while (later.length) {
      const from = performance.now();
      later.shift()!();
      longest = Math.max(longest, performance.now() - from);
      turns++;
    }
    expect(turns).toBeGreaterThan(20);
    expect(longest).toBeLessThan(1_000);
  });
});
