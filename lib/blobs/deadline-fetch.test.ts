import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { getStore } from "@netlify/blobs";
import { afterEach, describe, expect, it } from "vitest";
import { deadlineFetch } from "./deadline-fetch";
import { writeDecision } from "./write-decision";

// Exigence 1 (vague 2) — annulation EFFECTIVE des requêtes en vol à
// l'échéance, observée côté serveur : un vrai serveur HTTP qui ne répond
// jamais, le vrai client @netlify/blobs, et writeDecision.

type Seen = { method: string; at: number; abortedAt: number | null };
let server: Server | null = null;
const open = new Set<ServerResponse>();

async function hangingServer() {
  const seen: Seen[] = [];
  server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const entry: Seen = { method: req.method ?? "?", at: Date.now(), abortedAt: null };
    seen.push(entry);
    open.add(res);
    // Ne répond jamais : seule une coupure côté client ferme la connexion.
    res.on("close", () => { if (!res.writableEnded) entry.abortedAt = Date.now(); open.delete(res); });
    req.resume();
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { seen, url: `http://127.0.0.1:${port}` };
}
afterEach(async () => {
  for (const res of open) res.destroy();
  open.clear();
  server?.closeAllConnections();
  await new Promise((resolve) => server ? server.close(resolve) : resolve(undefined));
  server = null;
});

const storeOn = (url: string, fetchImpl: typeof fetch) => getStore({ name: "decisions", siteID: "site-test", token: "fictif",
  edgeURL: url, uncachedEdgeURL: url, region: "eu-central-1", consistency: "strong", fetch: fetchImpl });
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("Exigence 1 — annulation effective des requêtes en vol à l'échéance", () => {
  it("fetch lié à l'échéance : la requête en vol est coupée côté serveur, aucune requête après l'échéance", async () => {
    const { seen, url } = await hangingServer();
    const deadline = AbortSignal.timeout(150);
    const started = Date.now();
    const outcome = await writeDecision(storeOn(url, deadlineFetch(deadline, 60_000)), "hh1/e/op/x", "valeur-unique",
      { kind: "create" }, { deadline });
    const returned = Date.now();
    expect(outcome).toEqual({ outcome: "unresolved", cause: "deadline" });
    expect(returned - started).toBeLessThan(1_000); // borne haute large : machine chargée
    // Laisser au SDK le temps d'épuiser ses réessais (1 ms d'intervalle en test).
    await sleep(300);
    expect(seen).toHaveLength(1);
    expect(seen[0].method).toBe("PUT");
    // La connexion a été fermée par le client, à l'échéance, bien que le serveur n'ait jamais répondu.
    expect(seen[0].abortedAt).not.toBeNull();
    expect(seen[0].abortedAt! - started).toBeGreaterThanOrEqual(140);
    expect(seen[0].abortedAt! - started).toBeLessThan(1_000);
    // Ni réessai réseau, ni relecture : rien n'est parti après l'échéance.
    expect(seen.filter((s) => s.at > started + 150)).toEqual([]);
  });

  it("témoin : sans fetch lié, writeDecision rend la main mais la requête reste ouverte côté serveur", async () => {
    const { seen, url } = await hangingServer();
    const deadline = AbortSignal.timeout(100);
    const outcome = await writeDecision(storeOn(url, globalThis.fetch), "hh1/e/op/y", "valeur-unique",
      { kind: "create" }, { deadline });
    expect(outcome).toEqual({ outcome: "unresolved", cause: "deadline" });
    await sleep(250);
    expect(seen).toHaveLength(1);
    expect(seen[0].abortedAt).toBeNull(); // toujours en vol : d'où l'obligation du fetch lié (docs/hh1-couts.md §2).
  });

  it("délai par tentative : chaque tentative suspendue est coupée, le SDK fait 6 essais d'écriture puis 6 de relecture", async () => {
    const { seen, url } = await hangingServer();
    const outcome = await writeDecision(storeOn(url, deadlineFetch(undefined, 40)), "hh1/e/op/z", "valeur-unique",
      { kind: "create" });
    expect(outcome).toEqual({ outcome: "unresolved", cause: "readback-failed" });
    await sleep(50);
    expect(seen.map((s) => s.method)).toEqual([...Array(6).fill("PUT"), ...Array(6).fill("GET")]);
    expect(seen.every((s) => s.abortedAt !== null)).toBe(true);
  });

  it("refuse un délai par tentative invalide", () => {
    expect(() => deadlineFetch(undefined, 0)).toThrow("invalid attempt timeout");
  });
});
