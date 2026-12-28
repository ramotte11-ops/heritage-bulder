import "server-only";

import { createHash } from "node:crypto";
import { getStore } from "@netlify/blobs";
import { CONTRIBUTIONS_ALBUM_FRAMES, type ContributionsAlbumFrame } from "@/config/contributions-album-v1";
import type { ContributionsTheme } from "@/config/contributions-master-measurements";
import { CONTRIBUTIONS_SCENE_SEARCH, CONTRIBUTIONS_SEARCH_BUDGET, masterGeometry, type ContributionSceneItem } from "@/lib/memorial/contributions/contributions-scene";
import { sceneOptions, sceneSteps } from "./placement-engine";
import { anonymousItems, CONTRIBUTIONS_PLACEMENT_VERSION, readStoredScene, sceneKey, shapesOf, type ServedScenes, type StoredScene } from "./placement-scene";

/**
 * SERVER ONLY. 13-B.14 — les compositions de la scène principale, gardées
 * d'une visite à l'autre, d'une instance à l'autre et d'un déploiement à
 * l'autre, dans Netlify Blobs (déjà employé par le registre des suppressions,
 * le journal Premium et la veille technique).
 *
 *  - Ce qui est gardé : une suite de formes (`C,R,P3:4`), un thème et des
 *    coordonnées. Ni nom, ni texte, ni image, ni identifiant, ni lien, ni
 *    hommage : la même entrée sert à toutes les familles.
 *  - Ce n'est jamais une source de vérité : la liste des contributions est lue
 *    et filtrée par la base à CHAQUE visite, avant ; une composition ne fait
 *    que répondre « où poser ces formes ». La perdre ne coûte qu'un calcul.
 *  - Une entrée ne change jamais : sa clé porte la version du moteur et
 *    l'empreinte de toute la géométrie. Rien à invalider, rien à purger pour
 *    qu'un affichage soit juste.
 *  - La visite n'attend rien : une lecture courte part avec la page ; une
 *    composition absente est calculée APRÈS la réponse, une fois, pour les
 *    visites suivantes. Le navigateur, lui, a son propre moteur.
 */

export interface PlacementBlobs {
  /** `patient` : après la réponse, plus rien ne presse. */
  get: (key: string, patient?: boolean) => Promise<unknown>;
  put: (key: string, value: unknown) => Promise<void>;
  /** Vrai pour un seul demandeur : les autres laissent le premier calculer. */
  claim: (key: string) => Promise<boolean>;
  unclaim: (key: string) => Promise<void>;
}

const STORE = "heritage-contribution-placements";
/** La page a déjà son contenu : au-delà, le navigateur calcule sans attendre. */
export const PLACEMENT_READ_MS = 400;
const WRITE_MS = 3_000;
/** Une instance interrompue pendant son calcul ne bloque pas les suivantes. */
const CLAIM_MS = 120_000;
const MEMORY_LIMIT = 256;
const FRAMES = Object.keys(CONTRIBUTIONS_ALBUM_FRAMES) as ContributionsAlbumFrame[];

interface NetlifyGlobals {
  Netlify?: { context?: { deploy?: { context?: string } } | null };
  netlifyBlobsContext?: unknown;
}

/** `null` hors de Netlify : la mémoire de l'instance suffit alors. */
export function netlifyPlacementBlobs(globals: NetlifyGlobals = globalThis as NetlifyGlobals, env: Record<string, string | undefined> = process.env): PlacementBlobs | null {
  if (!globals.netlifyBlobsContext && !env.NETLIFY_BLOBS_CONTEXT) return null;
  // Un aperçu de déploiement n'écrit jamais dans les compositions de la production.
  const production = globals.Netlify?.context?.deploy?.context === "production";
  const within = (ms: number) => async (input: RequestInfo | URL, init?: RequestInit) => {
    // Une panne est rendue comme un refus : le client Blobs attendrait sinon cinq secondes avant chaque nouvel essai.
    const response = await fetch(input, { ...init, signal: AbortSignal.timeout(ms) }).catch(() => null);
    return response && response.status < 500 && response.status !== 429 ? response : new Response(null, { status: 424 });
  };
  const open = (ms: number) => getStore({ name: production ? STORE : `${STORE}-essai`, region: "eu-central-1", fetch: within(ms) });
  const claimKey = (key: string) => `en-cours/${key}`;
  return {
    get: (key, patient) => open(patient ? WRITE_MS : PLACEMENT_READ_MS).get(key, { type: "json" }),
    async put(key, value) {
      await open(WRITE_MS).setJSON(key, value);
    },
    async claim(key) {
      const store = open(WRITE_MS);
      if ((await store.set(claimKey(key), String(Date.now()), { onlyIfNew: true })).modified) return true;
      const held = await store.getWithMetadata(claimKey(key), { type: "text", consistency: "strong" });
      if (held && Date.now() - Number(held.data) < CLAIM_MS) return false;
      return (await store.set(claimKey(key), String(Date.now()), held?.etag ? { onlyIfMatch: held.etag } : { onlyIfNew: true })).modified;
    },
    unclaim: (key) => open(WRITE_MS).delete(claimKey(key)),
  };
}

const geometryPrints = new Map<ContributionsTheme, string>();

/** Tout ce que la recherche lit en dehors des contributions : une géométrie modifiée change la clé d'elle-même. */
function geometryPrint(theme: ContributionsTheme): string {
  let print = geometryPrints.get(theme);
  if (!print) {
    const read = FRAMES.map((frame) => sceneOptions(frame, theme).geometry ?? masterGeometry(frame, theme));
    print = createHash("sha256").update(JSON.stringify([read, CONTRIBUTIONS_SCENE_SEARCH, CONTRIBUTIONS_SEARCH_BUDGET])).digest("hex");
    geometryPrints.set(theme, print);
  }
  return print;
}

/** Clé anonyme et versionnée : le moteur, la géométrie, le thème, la suite de formes. */
export function placementBlobKey(theme: ContributionsTheme, items: readonly ContributionSceneItem[]): string {
  const print = createHash("sha256").update(JSON.stringify([geometryPrint(theme), theme, shapesOf(items)])).digest("hex");
  return `v${CONTRIBUTIONS_PLACEMENT_VERSION}/${print}`;
}

type StoredScenes = Record<ContributionsAlbumFrame, StoredScene>;

function readStored(value: unknown, items: readonly ContributionSceneItem[]): StoredScenes | null {
  if (typeof value !== "object" || value === null) return null;
  const { shapes, desktop, mobile } = value as { shapes?: unknown; desktop?: unknown; mobile?: unknown };
  if (shapes !== shapesOf(items)) return null;
  const read = { desktop: readStoredScene(desktop, items), mobile: readStoredScene(mobile, items) };
  return read.desktop && read.mobile ? (read as StoredScenes) : null;
}

/** Les deux repères, en rendant la main au serveur entre deux essais. */
async function compose(theme: ContributionsTheme, items: readonly ContributionSceneItem[]): Promise<StoredScenes> {
  const solve = async (frame: ContributionsAlbumFrame) => {
    const steps = sceneSteps(frame, theme, anonymousItems(items));
    for (;;) {
      const step = steps.next();
      if (step.done) return step.value;
      await new Promise((next) => setImmediate(next));
    }
  };
  return { desktop: await solve("desktop"), mobile: await solve("mobile") };
}

const wait = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));

/**
 * `scenes` part avec la page ; `complete` se lance après la réponse
 * (`after`) et ne fait rien quand la composition était connue.
 */
export interface PlacementService {
  serve: (theme: ContributionsTheme, items: readonly ContributionSceneItem[]) => { scenes: Promise<ServedScenes | null>; complete: () => Promise<void> };
}

export function createPlacementService(blobs: () => PlacementBlobs | null): PlacementService {
  const memory = new Map<string, StoredScenes>();
  const composing = new Map<string, Promise<void>>();
  let warned = false;
  const unavailable = () => {
    if (!warned) console.error("Contributions: stored placements unavailable");
    warned = true;
    return null;
  };
  const remember = (key: string, scenes: StoredScenes) => {
    memory.delete(key);
    memory.set(key, scenes);
    if (memory.size > MEMORY_LIMIT) memory.delete(memory.keys().next().value!);
    return scenes;
  };
  const read = async (key: string, items: readonly ContributionSceneItem[]): Promise<StoredScenes | null> => {
    const held = memory.get(key);
    if (held) return remember(key, held);
    try {
      const stored = readStored(await blobs()?.get(key), items);
      return stored && remember(key, stored);
    } catch {
      return unavailable();
    }
  };
  const composeOnce = async (key: string, theme: ContributionsTheme, items: readonly ContributionSceneItem[]) => {
    let store: PlacementBlobs | null = null;
    try {
      store = blobs();
      if (store) {
        if (!(await store.claim(key))) return;
        // Écrite entre-temps par une autre instance, ou lue trop lentement à l'ouverture : rien à calculer.
        const written = readStored(await store.get(key, true), items);
        if (written) {
          remember(key, written);
          await store.unclaim(key);
          return;
        }
      }
    } catch {
      // Sans dépôt joignable, la mémoire de l'instance sert encore ses visites suivantes.
      store = null;
      unavailable();
    }
    const from = performance.now();
    const scenes = remember(key, await compose(theme, items));
    // Compte des calculs réels, à rapprocher des visites (aucune donnée de l'hommage).
    console.info(`Contributions: placements composed (${theme}, ${items.length}) in ${Math.round(performance.now() - from)} ms`);
    if (!store) return;
    try {
      await store.put(key, { shapes: shapesOf(items), ...scenes });
      await store.unclaim(key);
    } catch {
      unavailable();
    }
  };

  return {
    serve(theme, items) {
      if (items.length === 0) return { scenes: Promise.resolve(null), complete: async () => undefined };
      const key = placementBlobKey(theme, items);
      const found = read(key, items);
      return {
        scenes: Promise.race([found, wait(PLACEMENT_READ_MS)]).then((stored) => stored && Object.fromEntries(FRAMES.map((frame) => [frame, { key: sceneKey(frame, theme, items), scene: stored[frame] }]))),
        async complete() {
          if ((await found) || memory.has(key)) return;
          let running = composing.get(key);
          if (!running) {
            running = composeOnce(key, theme, items).finally(() => composing.delete(key));
            composing.set(key, running);
          }
          await running;
        },
      };
    },
  };
}

/** Le service de cette instance. */
export const contributionPlacements: PlacementService = createPlacementService(netlifyPlacementBlobs);
