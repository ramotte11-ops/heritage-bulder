import type { ContributionsAlbumFrame } from "@/config/contributions-album-v1";
import type { ContributionsTheme } from "@/config/contributions-master-measurements";
import type { ContributionSceneItem, ContributionScenePlacement } from "@/lib/memorial/contributions/contributions-scene";

/**
 * 13-B.14 — le placement d'une scène, séparé de ce qu'elle montre.
 *
 * Le moteur ne lit d'une contribution que sa nature et, pour une photographie,
 * le rapport de ses côtés. Une composition appartient donc à une SUITE DE
 * FORMES, pas à des proches : elle se garde, se partage et se réutilise sans
 * nom, sans texte, sans image, sans identifiant ni lien. Les contributions
 * d'une visite y sont posées à la fin, par leur rang (`bindScene`).
 *
 * Un placement ne dit jamais ce qui est visible : il est demandé pour la liste
 * que la visite vient de lire, et seule cette liste y est posée.
 *
 * Aucun calcul ici : module commun au navigateur, au Worker et au serveur.
 */

/**
 * Version du moteur. À AUGMENTER dès qu'un placement change pour une même
 * suite de formes (`placement-version.test.ts` échoue alors). Les compositions
 * gardées sous l'ancienne version ne sont plus jamais lues.
 *
 * 2 (complément PO) : une suite sans composition possible reçoit la composition de
 * secours ; les autres n'ont pas changé.
 */
export const CONTRIBUTIONS_PLACEMENT_VERSION = 2;

export interface StoredScene {
  /** `STOP` : pas même une composition de secours (jamais observé ; la rubrique garde alors l'accès à l'Album). */
  status: "PASS" | "STOP";
  /**
   * `itemId` = rang de la contribution dans la suite de formes (`"0"` … `"3"`).
   * Une composition de secours peut ne poser que les premières.
   */
  placements: ContributionScenePlacement[];
}

/** Compositions remises par le serveur pour une visite, par repère, avec leur clé. */
export type ServedScenes = Partial<Record<ContributionsAlbumFrame, { key: string; scene: StoredScene }>>;

function gcd(a: number, b: number): number {
  while (b) [a, b] = [b, a % b];
  return a;
}

/** `C`, `R`, `P3:4` : tout ce que le moteur lit d'une contribution. */
export function shapeOf(item: ContributionSceneItem): string {
  if (item.kind !== "photo") return item.kind === "condolence" ? "C" : "R";
  const { width, height } = item.photo ?? { width: 0, height: 0 };
  // Le quotient de deux entiers et celui de leur fraction réduite sont le même nombre, au bit près.
  const d = Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0 ? gcd(width, height) : 1;
  return `P${width / d}:${height / d}`;
}

/** La suite de formes d'une scène, dans l'ordre de la source. */
export function shapesOf(items: readonly ContributionSceneItem[]): string {
  return items.map(shapeOf).join(",");
}

/** Clé d'une composition dans la page (jamais envoyée ni gardée ailleurs). */
export function sceneKey(frame: ContributionsAlbumFrame, theme: ContributionsTheme, items: readonly ContributionSceneItem[]): string {
  return `${CONTRIBUTIONS_PLACEMENT_VERSION}|${frame}|${theme}|${shapesOf(items)}`;
}

/** Les mêmes formes, sans identité : la seule chose confiée au moteur. */
export function anonymousItems(items: readonly ContributionSceneItem[]): ContributionSceneItem[] {
  return items.map((it, i) => ({ id: String(i), kind: it.kind, ...(it.kind === "photo" && it.photo ? { photo: { width: it.photo.width, height: it.photo.height } } : {}) }));
}

/** Pose les contributions de CETTE visite sur une composition de même suite de formes. */
export function bindScene(scene: StoredScene, items: readonly ContributionSceneItem[]): ContributionScenePlacement[] {
  return scene.placements.map((p) => ({ ...p, itemId: items[Number(p.itemId)].id }));
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const point = (v: unknown) => typeof v === "object" && v !== null && finite((v as { x: unknown }).x) && finite((v as { y: unknown }).y);

/**
 * Relit une composition gardée : la suite de formes attendue, ses premières
 * contributions (toutes, d'ordinaire) posées une fois et à leur nature, des nombres partout où l'écran
 * en attend. Tout doute rend `null` : la composition est alors recalculée.
 */
export function readStoredScene(value: unknown, items: readonly ContributionSceneItem[]): StoredScene | null {
  if (typeof value !== "object" || value === null) return null;
  const { status, placements } = value as { status?: unknown; placements?: unknown };
  if (!Array.isArray(placements)) return null;
  if (status === "STOP") return placements.length === 0 ? { status, placements: [] } : null;
  if (status !== "PASS" || placements.length === 0 || placements.length > items.length) return null;
  const seen = new Set<string>();
  for (const p of placements as Partial<ContributionScenePlacement>[]) {
    if (typeof p !== "object" || p === null || typeof p.itemId !== "string" || seen.has(p.itemId)) return null;
    seen.add(p.itemId);
    const item = /^\d$/.test(p.itemId) && Number(p.itemId) < placements.length ? items[Number(p.itemId)] : undefined;
    if (!item || p.kind !== item.kind || typeof p.anchorId !== "string" || typeof p.format !== "string") return null;
    if (!finite(p.zIndex) || !finite(p.rotationDeg) || !finite(p.scale) || !point(p.center) || !point(p.translation)) return null;
    if (![p.outer, p.protectedRegion].every((q) => Array.isArray(q) && q.length === 4 && q.every(point))) return null;
    const layout = p.layout as { kind?: unknown; card?: unknown; polaroid?: unknown } | undefined;
    if (!layout || layout.kind !== (item.kind === "photo" ? "polaroid" : "card") || typeof (item.kind === "photo" ? layout.polaroid : layout.card) !== "object") return null;
  }
  return { status, placements: placements as ContributionScenePlacement[] };
}
