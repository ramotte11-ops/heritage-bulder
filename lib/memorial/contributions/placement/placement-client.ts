import type { ContributionsAlbumFrame } from "@/config/contributions-album-v1";
import type { ContributionsTheme } from "@/config/contributions-master-measurements";
import type { ContributionSceneItem } from "@/lib/memorial/contributions/contributions-scene";
import type { ContributionsAlbumResult } from "@/lib/memorial/contributions/contributions-album";
import type { FamilyAlbumFormat, FamilyAlbums, PhotoShape } from "@/lib/memorial/album/family-album";
import { createPlacementEngine, type AlbumSlice, type PlacementReply, type PlacementRequest } from "./placement-engine";
import { anonymousItems, type ServedScenes, type StoredScene } from "./placement-scene";

/**
 * 13-B.14 — le moteur vu de la page : jamais un calcul long sur son fil.
 *
 *  - Un seul Worker, créé à la première demande et gardé pour la visite.
 *  - Un Worker absent, refusé ou muet est remplacé par le même moteur dans la
 *    page, par tranches de quelques millisecondes ; les demandes en cours y
 *    sont reprises.
 *  - Une composition déjà connue de la page (calculée ou remise par le
 *    serveur) n'est jamais redemandée ; deux demandes égales n'en font qu'une.
 */

/** Un Worker qui ne s'annonce pas dans ce délai est remplacé. */
export const WORKER_READY_MS = 5_000;
/** Au-delà, le moteur n'est plus attendu : la page compose elle-même la scène de secours. */
export const SCENE_DEADLINE_MS = 25_000;
/** Dans la page, chaque tranche laisse la place à l'affichage. */
const PAGE_SLICE_MS = 8;
const KNOWN_LIMIT = 64;

type Port = { send: (request: PlacementRequest) => void; close: () => void };
export type PlacementPort = (reply: (r: PlacementReply) => void, failed: () => void) => Port;

function workerPort(reply: (r: PlacementReply) => void, failed: () => void): Port {
  const worker = new Worker(new URL("./placement.worker.ts", import.meta.url), { type: "module", name: "heritage-placements" });
  const silent = setTimeout(failed, WORKER_READY_MS);
  worker.onmessage = (event: MessageEvent<PlacementReply>) => {
    clearTimeout(silent);
    reply(event.data);
  };
  worker.onerror = (event) => {
    event.preventDefault();
    failed();
  };
  worker.onmessageerror = failed;
  return {
    send: (request) => worker.postMessage(request),
    close() {
      clearTimeout(silent);
      worker.terminate();
    },
  };
}

function pagePort(reply: (r: PlacementReply) => void): Port {
  const engine = createPlacementEngine(reply, { sliceMs: PAGE_SLICE_MS, defer: (run) => setTimeout(run, 0) });
  return { send: engine.receive, close: () => undefined };
}

/** Tests : le moteur répond dans l'appel même. */
export function inlinePort(reply: (r: PlacementReply) => void): Port {
  const engine = createPlacementEngine(reply, { sliceMs: Infinity, defer: (run) => run() });
  return { send: engine.receive, close: () => undefined };
}

export interface AlbumSession {
  /** Compose au plus `count` planches de plus et rend l'Album tel qu'il est alors. */
  more: (count: number, onAlbum: (album: ContributionsAlbumResult) => void) => void;
  close: () => void;
}

export interface Placements {
  subscribe: (listener: () => void) => () => void;
  /** La composition connue pour cette clé ; `failed` : elle n'a pas pu être calculée. */
  get: (key: string) => StoredScene | "failed" | undefined;
  /** Les compositions remises par le serveur. */
  offer: (served: ServedScenes) => void;
  request: (key: string, frame: ContributionsAlbumFrame, theme: ContributionsTheme, items: readonly ContributionSceneItem[]) => void;
  /** L'Album de la famille : mêmes règles, par dimensions de photographies. */
  getAlbum: <F extends FamilyAlbumFormat>(key: string, format: F) => FamilyAlbums[F] | "failed" | undefined;
  requestAlbum: (key: string, format: FamilyAlbumFormat, shapes: readonly PhotoShape[]) => void;
  /** Abandonne un calcul dont plus personne n'attend le résultat. */
  release: (key: string) => void;
  openAlbum: (frame: ContributionsAlbumFrame, theme: ContributionsTheme, items: readonly ContributionSceneItem[]) => AlbumSession;
}

interface OpenAlbum {
  request: Extract<PlacementRequest, { type: "album" }>;
  ids: readonly string[];
  album: ContributionsAlbumResult | null;
  /** Demande en cours, reprise telle quelle si le moteur change. */
  waiting: { count: number; onAlbum: (album: ContributionsAlbumResult) => void } | null;
}

type Known = StoredScene | FamilyAlbums[FamilyAlbumFormat] | "failed";

export function createPlacements(first: PlacementPort | null = typeof Worker === "function" ? workerPort : null): Placements {
  const known = new Map<string, Known>();
  const listeners = new Set<() => void>();
  const pending = new Map<string, { request: PlacementRequest; deadline: ReturnType<typeof setTimeout> }>();
  const keys = new Map<number, string>();
  const albums = new Map<number, OpenAlbum>();
  let port: Port | null = null;
  let factory: PlacementPort = first ?? pagePort;
  let ids = 0;

  const settle = (key: string, value: Known) => {
    known.delete(key);
    known.set(key, value);
    if (known.size > KNOWN_LIMIT) known.delete(known.keys().next().value!);
  };
  const emit = () => listeners.forEach((listener) => listener());

  const finish = (id: number, value: Known) => {
    const key = keys.get(id);
    if (key === undefined) return;
    keys.delete(id);
    clearTimeout(pending.get(key)?.deadline);
    pending.delete(key);
    settle(key, value);
    emit();
  };

  /** 13-B.14, complément PO — moteur en erreur ou trop long : une scène reçoit sa composition de secours, dans la page. */
  const giveUp = (id: number) => {
    const key = keys.get(id);
    const waiting = key === undefined ? undefined : pending.get(key);
    if (key === undefined || waiting?.request.type !== "scene" || waiting.request.rescue) return finish(id, "failed");
    clearTimeout(waiting.deadline);
    const request = { ...waiting.request, rescue: true };
    pending.set(key, { request, deadline: setTimeout(() => finish(id, "failed"), SCENE_DEADLINE_MS) });
    pagePort(onReply).send(request);
  };

  /** Les identités de la visite reviennent ici, par le rang : elles n'ont pas quitté la page. */
  const extend = (open: OpenAlbum, { added, ...head }: AlbumSlice): ContributionsAlbumResult => {
    const plates = added.map((plate) => ({ ...plate, placements: plate.placements.map((p) => ({ ...p, itemId: open.ids[Number(p.itemId)] })) }));
    return { ...head, plates: head.status === "PASS" ? [...(open.album?.plates ?? []), ...plates] : [] };
  };

  const onReply = (reply: PlacementReply) => {
    if (reply.type === "scene") finish(reply.id, reply.scene);
    else if (reply.type === "family") finish(reply.id, reply.album);
    else if (reply.type === "plates") {
      const open = albums.get(reply.id);
      const waiting = open?.waiting;
      if (!open || !waiting) return;
      open.waiting = null;
      open.album = extend(open, reply.slice);
      waiting.onAlbum(open.album);
    } else if (reply.type === "error") {
      giveUp(reply.id);
      const open = albums.get(reply.id);
      if (!open) return;
      albums.delete(reply.id);
      open.waiting?.onAlbum({ frame: open.request.frame, theme: open.request.theme, total: open.ids.length, status: "CONTRIBUTIONS_ALBUM_NO_HARMONIOUS_PLATE", detail: "moteur indisponible", plates: [], width: 0, height: 0, complete: true });
    }
  };

  const connect = (): Port => {
    if (port) return port;
    let current: Port | null = null;
    const failed = () => {
      // Le moteur de la page est le dernier recours : lui ne se remplace pas.
      if (port !== current || factory === pagePort) return;
      current?.close();
      port = null;
      factory = pagePort;
      resume();
    };
    try {
      current = factory(onReply, failed);
    } catch {
      factory = pagePort;
      current = pagePort(onReply);
    }
    port = current;
    return current;
  };
  const resume = () => {
    const to = connect();
    for (const { request } of [...pending.values()]) to.send(request);
    for (const [id, open] of [...albums]) {
      to.send({ ...open.request, skip: open.album?.plates.length ?? 0 });
      if (open.waiting) to.send({ type: "plates", id, count: open.waiting.count });
    }
  };

  const ask = (key: string, build: (id: number) => PlacementRequest) => {
    const already = known.get(key);
    if (pending.has(key) || (already && already !== "failed")) return;
    const id = ++ids;
    const request = build(id);
    keys.set(id, key);
    const deadline = setTimeout(() => {
      port?.send({ type: "close", id });
      giveUp(id);
    }, SCENE_DEADLINE_MS);
    pending.set(key, { request, deadline });
    connect().send(request);
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    // Une clé dit sa nature : une scène et un Album n'en partagent jamais.
    get: (key) => known.get(key) as StoredScene | "failed" | undefined,
    getAlbum: <F extends FamilyAlbumFormat>(key: string) => known.get(key) as FamilyAlbums[F] | "failed" | undefined,
    offer(served) {
      let added = false;
      for (const entry of Object.values(served)) {
        const already = known.get(entry.key);
        if (already && already !== "failed") continue;
        settle(entry.key, entry.scene);
        added = true;
      }
      if (added) emit();
    },
    request: (key, frame, theme, items) => ask(key, (id) => ({ type: "scene", id, frame, theme, items: anonymousItems(items) })),
    requestAlbum: (key, format, shapes) => ask(key, (id) => ({ type: "family", id, format, shapes: shapes.map(({ width, height }) => ({ width, height })) })),
    release(key) {
      const waiting = pending.get(key);
      if (!waiting) return;
      clearTimeout(waiting.deadline);
      pending.delete(key);
      keys.delete(waiting.request.id);
      port?.send({ type: "close", id: waiting.request.id });
    },
    openAlbum(frame, theme, items) {
      const id = ++ids;
      const open: OpenAlbum = { request: { type: "album", id, frame, theme, items: anonymousItems(items), skip: 0 }, ids: items.map((it) => it.id), album: null, waiting: null };
      albums.set(id, open);
      connect().send(open.request);
      return {
        more(count, onAlbum) {
          if (!albums.has(id)) return;
          open.waiting = { count, onAlbum };
          connect().send({ type: "plates", id, count });
        },
        close() {
          if (albums.delete(id)) port?.send({ type: "close", id });
        },
      };
    },
  };
}
