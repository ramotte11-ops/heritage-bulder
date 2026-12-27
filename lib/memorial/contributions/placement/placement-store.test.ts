import { mkdtempSync, readdirSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BlobsServer } from "@netlify/blobs/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { ContributionSceneItem } from "@/lib/memorial/contributions/contributions-scene";
import type { StoredScene } from "./placement-scene";
import type { PlacementBlobs } from "./placement-store";

vi.mock("server-only", () => ({}));
const { createPlacementService, netlifyPlacementBlobs, placementBlobKey, PLACEMENT_READ_MS } = await import("./placement-store");

/**
 * 13-B.14 — le dépôt des compositions, contre le vrai client `@netlify/blobs`
 * et son émulateur officiel. Une SIMULATION : la persistance réelle entre
 * instances et déploiements se vérifie sur Netlify (protocole du rapport).
 */
const items: ContributionSceneItem[] = [{ id: "personne-1", kind: "condolence" }, { id: "personne-2", kind: "photo", photo: { width: 3024, height: 4032 } }];
const directory = mkdtempSync(path.join(tmpdir(), "placements-"));
const token = "jeton-de-test";
let server: BlobsServer;

beforeAll(async () => {
  server = new BlobsServer({ directory, token, port: 0 });
  const { port } = await server.start();
  const edgeURL = `http://localhost:${port}`;
  // Lue par le client officiel lui-même, comme sur Netlify.
  vi.stubEnv("NETLIFY_BLOBS_CONTEXT", Buffer.from(JSON.stringify({ siteID: "site-de-test", token, edgeURL, uncachedEdgeURL: edgeURL, primaryRegion: "eu-central-1" })).toString("base64"));
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  vi.unstubAllEnvs();
  await server.stop();
});

const blobs = (deploy = "production") => () => netlifyPlacementBlobs({ Netlify: { context: { deploy: { context: deploy } } } });
const files = (dir = directory): string[] => readdirSync(dir).flatMap((name) => (statSync(path.join(dir, name)).isDirectory() ? files(path.join(dir, name)) : [path.join(dir, name)]));
const composed = () => vi.mocked(console.info).mock.calls.filter(([m]) => String(m).includes("placements composed")).length;
const quiet = () => {
  vi.spyOn(console, "info").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
};

describe("compositions gardées", () => {
  it("hors de Netlify : aucun dépôt", () => {
    expect(netlifyPlacementBlobs({}, {})).toBeNull();
  });

  it("première visite sans attente ; la composition sert ensuite toute instance, tout déploiement, tout hommage", async () => {
    quiet();
    const first = createPlacementService(blobs()).serve("light", items);
    await expect(first.scenes).resolves.toBeNull();
    await first.complete();
    expect(composed()).toBe(1);
    // Une autre instance (mémoire vide), un autre hommage aux mêmes formes.
    const other = createPlacementService(blobs()).serve("light", [{ id: "autre", kind: "condolence" }, { id: "autre-2", kind: "photo", photo: { width: 1536, height: 2048 } }]);
    const scenes = await other.scenes;
    expect(Object.keys(scenes!)).toEqual(["desktop", "mobile"]);
    expect(scenes!.mobile!.scene.placements).toHaveLength(2);
    await other.complete();
    expect(composed()).toBe(1);
  });

  it("rien de personnel dans le dépôt : ni identifiant, ni lien, ni nom", () => {
    const stored = files().map((f) => `${f}\n${readFileSync(f, "utf8")}`).join("\n");
    expect(stored).toContain("C,P3:4");
    expect(stored).not.toMatch(/personne|autre|https?:|authorName|3024/);
    expect(placementBlobKey("light", items)).toMatch(/^v1\/[0-9a-f]{64}$/);
    expect(placementBlobKey("light", items)).not.toBe(placementBlobKey("dark", items));
  });

  it("un aperçu de déploiement a son propre dépôt", async () => {
    quiet();
    await expect(createPlacementService(blobs("deploy-preview")).serve("light", items).scenes).resolves.toBeNull();
  });

  it("dix premières visites simultanées, dix instances : un seul calcul gardé", async () => {
    quiet();
    const list: ContributionSceneItem[] = [{ id: "s", kind: "story" }, { id: "c", kind: "condolence" }, { id: "s2", kind: "story" }];
    // L'émulateur vérifie puis écrit : il n'arbitre pas deux écritures simultanées. Ce dépôt-ci le fait, comme `onlyIfNew` sur Netlify.
    const entries = new Map<string, unknown>();
    const later = () => new Promise((next) => setTimeout(next, 2));
    const atomic: PlacementBlobs = {
      get: async (key) => (await later(), entries.get(key) ?? null),
      put: async (key, value) => (await later(), void entries.set(key, value)),
      claim: async (key) => (await later(), entries.has(`en-cours/${key}`) ? false : !!entries.set(`en-cours/${key}`, 1)),
      unclaim: async (key) => (await later(), void entries.delete(`en-cours/${key}`)),
    };
    const visits = Array.from({ length: 10 }, () => createPlacementService(() => atomic).serve("epure", list));
    expect(await Promise.all(visits.map((v) => v.scenes))).toEqual(Array(10).fill(null));
    await Promise.all(visits.map((v) => v.complete()));
    expect(composed()).toBe(1);
    expect([...entries.keys()].filter((key) => key.startsWith("en-cours/"))).toEqual([]);
    expect(console.error).not.toHaveBeenCalled();
    // Une même instance ne calcule pas deux fois non plus.
    const service = createPlacementService(() => null);
    const twice = [service.serve("epure", list), service.serve("epure", list)];
    await Promise.all(twice.map((v) => v.complete()));
    expect(composed()).toBe(2);
  });

  it("réservation du calcul : une seule à la fois, rendue après, et jamais bloquante si l'instance s'est arrêtée", async () => {
    const store = blobs()()!;
    expect(await store.claim("v1/essai")).toBe(true);
    expect(await store.claim("v1/essai")).toBe(false);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 121_000);
    expect(await store.claim("v1/essai")).toBe(true);
    vi.restoreAllMocks();
    await store.unclaim("v1/essai");
    expect(await store.claim("v1/essai")).toBe(true);
    await store.unclaim("v1/essai");
  });

  it("lecture trop lente à l'ouverture : la composition gardée est relue avant de calculer", async () => {
    quiet();
    const list: ContributionSceneItem[] = [{ id: "r", kind: "story" }];
    await createPlacementService(blobs()).serve("light", list).complete();
    expect(composed()).toBe(1);
    const real = blobs()()!;
    let reads = 0;
    const late = createPlacementService(() => ({ ...real, get: async (key, patient) => (reads++ ? real.get(key, patient) : null) }));
    await late.serve("light", list).complete();
    expect(reads).toBe(2);
    expect(composed()).toBe(1);
  });

  it("composition illisible, dépôt en panne ou muet : la visite continue, le calcul se refait", async () => {
    quiet();
    const put = vi.fn(async () => undefined);
    const spoiled = createPlacementService(() => ({ get: async () => ({ shapes: "C,P3:4", desktop: { status: "PASS", placements: [] } }), put, claim: async () => true, unclaim: async () => undefined })).serve("light", items);
    await expect(spoiled.scenes).resolves.toBeNull();
    await spoiled.complete();
    expect(put).toHaveBeenCalledTimes(1);

    const down = async () => {
      throw new Error("panne");
    };
    const service = createPlacementService(() => ({ get: down, put: down, claim: down, unclaim: down }));
    const visit = service.serve("light", items);
    await expect(visit.scenes).resolves.toBeNull();
    await visit.complete();
    // La mémoire de l'instance sert ses visites suivantes.
    expect((await service.serve("light", items).scenes)?.desktop?.scene.status satisfies StoredScene["status"] | undefined).toBe("PASS");

    const from = performance.now();
    await expect(createPlacementService(() => ({ get: () => new Promise(() => undefined), put: down, claim: down, unclaim: down })).serve("light", items).scenes).resolves.toBeNull();
    expect(performance.now() - from).toBeLessThan(PLACEMENT_READ_MS + 300);
  });

  it("aucune contribution : aucune lecture", async () => {
    const get = vi.fn();
    const none = createPlacementService(() => ({ get, put: vi.fn(), claim: vi.fn(), unclaim: vi.fn() })).serve("light", []);
    await expect(none.scenes).resolves.toBeNull();
    await none.complete();
    expect(get).not.toHaveBeenCalled();
  });
});
