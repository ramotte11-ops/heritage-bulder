import type { ContributionsAlbumFrame } from "@/config/contributions-album-v1";
import { solveFamilyAlbum, type FamilyAlbumFormat, type FamilyAlbums, type PhotoShape } from "@/lib/memorial/album/family-album";
import type { ContributionsTheme } from "@/config/contributions-master-measurements";
import { CONTRIBUTIONS_MOBILE_LAYOUTS } from "@/config/contributions-mobile-v1";
import { createContributionsAlbumComposer, type ContributionsAlbumComposer, type ContributionsAlbumPlate, type ContributionsAlbumResult } from "@/lib/memorial/contributions/contributions-album";
import { contributionsSceneSteps, type ContributionSceneItem, type ContributionsSceneOptions, type ContributionsSceneResult } from "@/lib/memorial/contributions/contributions-scene";
import { contributionsRescueSteps } from "@/lib/memorial/contributions/contributions-rescue";
import type { StoredScene } from "./placement-scene";

/**
 * 13-B.14 — le moteur, à la demande et par petits pas.
 *
 * Le même code sert dans le Worker du navigateur, dans la page quand aucun
 * Worker n'est possible, et sur le serveur (`sceneSteps`). Il reçoit des
 * formes anonymes, répond des placements, et rend la main entre deux essais :
 * une demande abandonnée s'arrête au pas suivant.
 */

/** Les options de la scène principale : celles de la rubrique depuis M8. */
export function sceneOptions(frame: ContributionsAlbumFrame, theme: ContributionsTheme): ContributionsSceneOptions {
  return frame === "desktop" ? { frame, theme } : { frame, theme, geometry: CONTRIBUTIONS_MOBILE_LAYOUTS["grille-2x2"].geometry[theme] };
}

/**
 * La scène principale, essai par essai. Complément PO du 27/12 : sans composition possible,
 * la composition de secours. `rescue` : elle seule, tout de suite.
 */
export function* sceneSteps(frame: ContributionsAlbumFrame, theme: ContributionsTheme, items: readonly ContributionSceneItem[], rescue = false): Generator<void, StoredScene, void> {
  const options = sceneOptions(frame, theme);
  const r: ContributionsSceneResult | null = rescue ? null : yield* contributionsSceneSteps(items, options);
  const placements = r?.status === "PASS" ? r.placements : yield* contributionsRescueSteps(items, options);
  return { status: placements.length > 0 ? "PASS" : "STOP", placements };
}

export type PlacementRequest =
  /** `rescue` : le moteur n'a pas répondu, la composition de secours suffit. */
  | { type: "scene"; id: number; frame: ContributionsAlbumFrame; theme: ContributionsTheme; items: ContributionSceneItem[]; rescue?: boolean }
  /** Ouvre un Album ; `skip` : planches déjà reçues d'un autre moteur (reprise). */
  | { type: "album"; id: number; frame: ContributionsAlbumFrame; theme: ContributionsTheme; items: ContributionSceneItem[]; skip: number }
  /** Demande au plus `count` planches de plus. */
  | { type: "plates"; id: number; count: number }
  /** La géométrie de l'Album de la famille (Galerie). */
  | { type: "family"; id: number; format: FamilyAlbumFormat; shapes: PhotoShape[] }
  | { type: "close"; id: number };

/** L'Album sans ses planches, et les planches ajoutées depuis la réponse précédente. */
export type AlbumSlice = Omit<ContributionsAlbumResult, "plates"> & { added: ContributionsAlbumPlate[] };

export type PlacementReply =
  | { type: "ready" }
  | { type: "scene"; id: number; scene: StoredScene }
  | { type: "plates"; id: number; slice: AlbumSlice }
  | { type: "family"; id: number; album: FamilyAlbums[FamilyAlbumFormat] }
  | { type: "error"; id: number };

/** Une demande à réponse unique. */
interface Job {
  id: number;
  steps: Generator<void, PlacementReply, void>;
}
interface AlbumJob {
  composer: ContributionsAlbumComposer;
  steps: Generator<void, void, void> | null;
  sent: number;
  /** Planches encore attendues par la demande en cours (0 : aucune demande). */
  wanted: number;
}

function* sceneReply(request: Extract<PlacementRequest, { type: "scene" }>): Generator<void, PlacementReply, void> {
  return { type: "scene", id: request.id, scene: yield* sceneSteps(request.frame, request.theme, request.items, request.rescue) };
}
function* familyReply(request: Extract<PlacementRequest, { type: "family" }>): Generator<void, PlacementReply, void> {
  return { type: "family", id: request.id, album: solveFamilyAlbum(request.format, request.shapes) };
}

export function createPlacementEngine(
  post: (reply: PlacementReply) => void,
  pace: { sliceMs: number; defer: (run: () => void) => void },
): { receive: (request: PlacementRequest) => void } {
  const jobs: Job[] = [];
  const albums = new Map<number, AlbumJob>();
  let scheduled = false;

  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    pace.defer(run);
  };

  /** Avance d'un pas ; faux : plus rien à faire. */
  const advance = (): boolean => {
    const job = jobs[0];
    if (job) {
      try {
        const step = job.steps.next();
        if (!step.done) return true;
        jobs.shift();
        post(step.value);
      } catch {
        jobs.shift();
        post({ type: "error", id: job.id });
      }
      return true;
    }
    for (const [id, album] of albums) {
      if (album.wanted === 0) continue;
      try {
        album.steps ??= album.composer.steps();
        if (!album.steps.next().done) return true;
        album.steps = null;
        const { plates, ...head } = album.composer.result();
        // Une planche reprise d'un autre moteur n'est pas renvoyée.
        if (plates.length > album.sent) album.wanted--;
        if (album.wanted > 0 && !album.composer.done) return true;
        album.wanted = 0;
        const added = plates.slice(album.sent);
        // Avant l'envoi : la suite peut être demandée dans la réponse même.
        album.sent = Math.max(album.sent, plates.length);
        post({ type: "plates", id, slice: { ...head, added } });
      } catch {
        albums.delete(id);
        post({ type: "error", id });
      }
      return true;
    }
    return false;
  };

  const run = () => {
    scheduled = false;
    const until = performance.now() + pace.sliceMs;
    while (advance()) {
      if (performance.now() >= until) return schedule();
    }
  };

  return {
    receive(request) {
      switch (request.type) {
        case "scene":
          jobs.push({ id: request.id, steps: sceneReply(request) });
          break;
        case "family":
          jobs.push({ id: request.id, steps: familyReply(request) });
          break;
        case "album":
          albums.set(request.id, { composer: createContributionsAlbumComposer(request.items, request), steps: null, sent: request.skip, wanted: 0 });
          return;
        case "plates": {
          const album = albums.get(request.id);
          if (album) album.wanted = Math.max(1, request.count);
          break;
        }
        case "close": {
          albums.delete(request.id);
          const at = jobs.findIndex((job) => job.id === request.id);
          if (at >= 0) jobs.splice(at, 1);
          return;
        }
      }
      schedule();
    },
  };
}
