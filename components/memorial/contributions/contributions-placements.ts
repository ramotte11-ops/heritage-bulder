"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CONTRIBUTIONS_ALBUM_FRAMES, type ContributionsAlbumFrame } from "@/config/contributions-album-v1";
import type { ContributionsTheme } from "@/config/contributions-master-measurements";
import { usePlacements } from "@/components/memorial/placements";
import type { ContributionSceneItem, ContributionScenePlacement } from "@/lib/memorial/contributions/contributions-scene";
import type { ContributionsAlbumResult } from "@/lib/memorial/contributions/contributions-album";
import type { AlbumSession } from "@/lib/memorial/contributions/placement/placement-client";
import { bindScene, sceneKey, shapeOf, type ServedScenes } from "@/lib/memorial/contributions/placement/placement-scene";

/**
 * 13-B.14 — la scène principale, sans calcul sur le fil de la page.
 *
 * Dans l'ordre : ce que la page connaît déjà, ce que le serveur a gardé pour
 * ces formes, puis le moteur hors du fil. En attendant, les cartes déjà posées
 * restent à leur place — jamais une contribution qui n'est plus dans la liste
 * reçue. Un lien de photographie renouvelé ne change aucune forme : rien n'est
 * redemandé.
 */

/** Au-delà, la réponse du serveur n'est plus attendue : le navigateur calcule. */
const SERVED_WAIT_MS = 700;

export interface ScenePlacements {
  /**
   * `composing` : la composition arrive ; `ready` : elle est posée ;
   * `unplaced` : aucune composition harmonieuse, ou moteur indisponible.
   */
  state: "composing" | "ready" | "unplaced";
  placements: readonly ContributionScenePlacement[];
}

interface Posed {
  frame: ContributionsAlbumFrame;
  theme: ContributionsTheme;
  shapes: ReadonlyMap<string, string>;
  placements: readonly ContributionScenePlacement[];
}
const NOTHING: readonly ContributionScenePlacement[] = [];

export function useScenePlacements(frame: ContributionsAlbumFrame | null, theme: ContributionsTheme, items: readonly ContributionSceneItem[], served?: Promise<ServedScenes | null>): ScenePlacements {
  const engine = usePlacements();
  const key = frame && items.length > 0 ? sceneKey(frame, theme, items) : null;
  const known = useSyncExternalStore(engine.subscribe, () => (key ? engine.get(key) : undefined), () => undefined);

  useEffect(() => {
    if (!key || !frame) return;
    let alive = true;
    const compose = () => {
      if (alive) engine.request(key, frame, theme, items);
    };
    if (!served) compose();
    else {
      void Promise.race([served, new Promise<null>((resolve) => setTimeout(() => resolve(null), SERVED_WAIT_MS))])
        .then((scenes) => {
          if (scenes) engine.offer(scenes);
        })
        .catch(() => undefined)
        .then(compose);
    }
    return () => {
      alive = false;
      engine.release(key);
    };
    // `key` dit tout ce que le moteur lit de `items` : de nouveaux liens n'y changent rien.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, key, frame, theme, served]);

  // La même scène, tant que ni les formes ni l'ordre des contributions ne changent.
  const ids = items.map((it) => it.id).join("|");
  const posed = useMemo<Posed | null>(
    () => (frame && known && known !== "failed" && known.status === "PASS" ? { frame, theme, shapes: new Map(items.map((it) => [it.id, shapeOf(it)])), placements: bindScene(known, items) } : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [frame, theme, known, ids],
  );
  const [last, setLast] = useState<Posed | null>(null);
  if (posed && posed !== last) setLast(posed);

  if (posed) return { state: "ready", placements: posed.placements };
  if (known) return { state: "unplaced", placements: NOTHING };
  if (!last || last.frame !== frame || last.theme !== theme) return { state: "composing", placements: NOTHING };
  const still = new Map(items.map((it) => [it.id, shapeOf(it)]));
  return { state: "composing", placements: last.placements.filter((p) => still.get(p.itemId) === last.shapes.get(p.itemId)) };
}

/** Planches demandées à la fois : leurs cartes se mesurent au rendu, une grande tranche bloquerait la page. */
const ALBUM_SLICE_PLATES = 3;

/** Les planches sans les contributions qui ne sont plus dans la liste (les autres planches gardent leur identité). */
function withoutGone(album: ContributionsAlbumResult, items: readonly ContributionSceneItem[]): ContributionsAlbumResult {
  const still = new Set(items.map((it) => it.id));
  return { ...album, plates: album.plates.map((plate) => (plate.placements.every((p) => still.has(p.itemId)) ? plate : { ...plate, placements: plate.placements.filter((p) => still.has(p.itemId)) })) };
}

/**
 * L'Album ouvert, planche après planche. `null` : fermé. La liste ou le repère
 * change (page suivante, contribution retirée, rotation) : l'Album affiché
 * reste jusqu'à ce que le nouveau le rattrape, sans les contributions
 * retirées. Un STOP (`onStop`) ne laisse jamais un Album tronqué.
 */
export function useAlbumPlacements(open: boolean, frame: ContributionsAlbumFrame | null, theme: ContributionsTheme, items: readonly ContributionSceneItem[], onStop: () => void): ContributionsAlbumResult | null {
  const engine = usePlacements();
  const session = useRef<AlbumSession | null>(null);
  const reached = useRef(0);
  const [album, setAlbum] = useState<ContributionsAlbumResult | null>(null);
  if (!open && album) setAlbum(null);
  const list = useMemo(() => items.map((it) => `${it.id}=${shapeOf(it)}`).join("|"), [items]);

  const ask = (from: AlbumSession, count: number) =>
    from.more(count, (next) => {
      if (session.current !== from) return;
      if (next.status !== "PASS") {
        console.error("Contributions : Album non composé — retour à la scène.", next.status, next.detail);
        onStop();
        return;
      }
      reached.current = next.plates.length;
      setAlbum(next);
    });

  useEffect(() => {
    if (!open || !frame) {
      reached.current = 0;
      return;
    }
    const opened = engine.openAlbum(frame, theme, items);
    session.current = opened;
    ask(opened, Math.max(ALBUM_SLICE_PLATES, reached.current));
    return () => {
      session.current = null;
      opened.close();
    };
    // `list` dit tout ce que le moteur lit de `items` et leur ordre ; de nouveaux liens n'y changent rien.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, engine, frame, theme, list]);

  // La suite, une tranche par rendu : la page reste libre entre deux.
  useEffect(() => {
    if (!album || album.complete) return;
    const timer = setTimeout(() => {
      if (session.current) ask(session.current, ALBUM_SLICE_PLATES);
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [album]);

  const shown = useMemo(() => album && withoutGone(album, items), [album, items]);
  if (!open || !frame) return null;
  if (shown && shown.frame === frame && shown.theme === theme) return shown;
  return { frame, theme, total: items.length, status: "PASS", detail: null, plates: [], width: CONTRIBUTIONS_ALBUM_FRAMES[frame].width, height: 0, complete: false };
}
