// T5-B2 — vague 1. Banc local de Netlify Blobs pour les tests, porté du banc
// T5-B1 (archivé, SHA-256 4099b593…60ef). Réservé aux tests : aucun code
// runtime ne doit l'importer (vérifié par lib/blobs/no-runtime-import.test.ts).
//
// Trois propriétés que l'émulateur officiel n'offre pas seul :
//
// 1. Atomicité. `BlobsServer` fait « lire puis écrire » sans verrou : deux
//    `onlyIfNew` concurrents peuvent tous deux réussir. La plateforme réelle,
//    elle, n'a jamais produit de double gagnant (1000/1000 en T5-B1). Le mode
//    "atomic" sérialise les PUT/DELETE pour reproduire cette garantie ; le
//    mode "raw" conserve le comportement brut, pour prouver que les tests
//    dépendent bien de l'atomicité.
// 2. Pertes de réponse. L'écriture est réellement effectuée côté serveur,
//    puis la réponse est remplacée par une exception, comme mesuré en réel.
// 3. Pannes injectées : coupure avant envoi, 502, délai.
//
// Le client utilisé est le vrai `@netlify/blobs` : aucun mock de la bibliothèque.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getStore } from "@netlify/blobs";
import { BlobsServer } from "@netlify/blobs/server";

export type EmulatorMode = "atomic" | "raw";

/** Une panne s'applique à la prochaine requête qui la satisfait, une seule fois. */
export type Fault =
  /** La requête n'est jamais envoyée ; le client reçoit une exception réseau. */
  | { kind: "reset"; method: "PUT" | "GET" }
  /** Le serveur n'est pas atteint ; le client reçoit un 502 (le SDK réessaie). */
  | { kind: "502"; method: "PUT" | "GET" }
  /** L'écriture a lieu, la réponse est perdue : exception côté client. */
  | { kind: "lost-response"; method: "PUT" }
  /** La requête est retardée de `ms` avant d'être envoyée. */
  | { kind: "delay"; method: "PUT" | "GET"; ms: number };

export interface EmulatedStoreOptions {
  /** Pannes propres à ce client, consommées dans l'ordre. */
  faults?: Fault[];
  /** Perdre la réponse de TOUTES les écritures de ce client (le SDK finit par lever). */
  loseEveryWriteResponse?: boolean;
}

export interface RequestRecord { method: string; path: string; conditional: "if-none-match" | "if-match" | null;
  status: number | "thrown" }

export interface BlobsEmulator {
  /** Un client `@netlify/blobs` réel, région et cohérence forte imposées (C6). */
  store(name: string, options?: EmulatedStoreOptions): ReturnType<typeof getStore>;
  /** Toutes les requêtes émises, pour vérifier ce qui a été (ou non) envoyé. */
  readonly requests: RequestRecord[];
  stop(): Promise<void>;
}

const siteID = "5d0c3b7e-2a41-4f6e-9c8d-7b1a2e3f4c5d";
const token = "emulator-only-token";
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function startBlobsEmulator(mode: EmulatorMode = "atomic"): Promise<BlobsEmulator> {
  const directory = await mkdtemp(join(tmpdir(), "heritage-write-decision-"));
  const server = new BlobsServer({ directory, token, logger: () => undefined });
  const { address } = await server.start();
  const requests: RequestRecord[] = [];
  let writes: Promise<unknown> = Promise.resolve();

  function emulatorFetch(options: EmulatedStoreOptions): typeof fetch {
    const faults = [...(options.faults ?? [])];
    return async (input, init) => {
      const method = (init?.method ?? "GET").toUpperCase();
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      const record: RequestRecord = { method, path: url.pathname,
        conditional: headers.has("if-none-match") ? "if-none-match" : headers.has("if-match") ? "if-match" : null,
        status: "thrown" };
      requests.push(record);
      const index = faults.findIndex((fault) => fault.method === method);
      const fault = index >= 0 ? faults.splice(index, 1)[0] : undefined;
      if (fault?.kind === "reset") throw new TypeError("emulator: connexion coupée avant envoi");
      if (fault?.kind === "502") { record.status = 502; return new Response("bad gateway", { status: 502 }); }
      if (fault?.kind === "delay") await delay(fault.ms);
      const forward = () => fetch(new URL(url.pathname + url.search, address), init);
      let response: Response;
      if (mode === "atomic" && (method === "PUT" || method === "DELETE")) {
        const turn = writes.then(forward);
        writes = turn.catch(() => undefined);
        response = await turn;
      } else {
        response = await forward();
      }
      record.status = response.status;
      if (method === "PUT" && (fault?.kind === "lost-response" || options.loseEveryWriteResponse)) {
        await response.arrayBuffer().catch(() => undefined);
        record.status = "thrown";
        throw new TypeError("emulator: réponse perdue après écriture");
      }
      return response;
    };
  }

  return {
    requests,
    store: (name, options = {}) => getStore({ name, siteID, token, edgeURL: "http://edge.blobs.invalid",
      uncachedEdgeURL: "http://uncached.blobs.invalid", region: "eu-central-1", consistency: "strong",
      fetch: emulatorFetch(options) }),
    stop: async () => {
      await server.stop();
      await rm(directory, { recursive: true, force: true });
    },
  };
}
