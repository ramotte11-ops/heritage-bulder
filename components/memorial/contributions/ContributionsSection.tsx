"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { layoutWidth } from "@/lib/memorial/gallery/layout-width";
import type { Language } from "@/config/languages";
import type { ContributionsTheme } from "@/config/contributions-master-measurements";
import { CONTRIBUTIONS_PALETTE } from "@/config/contributions-render-v1";
import { CONTRIBUTIONS_MOBILE_LAYOUTS } from "@/config/contributions-mobile-v1";
import type { ContributionsAlbumFrame } from "@/config/contributions-album-v1";
import { translate } from "@/lib/i18n/translate";
import { CONTRIBUTIONS_SCENE_CAPACITY, contributionsViewAllFrom, type ContributionSceneItem } from "@/lib/memorial/contributions/contributions-scene";
import type { ServedScenes } from "@/lib/memorial/contributions/placement/placement-scene";
import { ContributionsSceneDesktop, type ContributionContent } from "./ContributionsSceneDesktop";
import { ContributionsSceneMobileP1 } from "./ContributionsSceneMobileP1";
import { ContributionsAlbum } from "./ContributionsAlbum";
import { ContributionsSceneEmpty } from "./ContributionsSceneEmpty";
import { useContributionsComposition } from "./contributions-composition";
import { useAlbumPlacements, useScenePlacements } from "./contributions-placements";
import { ComposingNotice } from "@/components/memorial/ComposingNotice";
import { SecondaryPage } from "@/components/memorial/secondary-page/SecondaryPage";

/**
 * M6 — hôte de la rubrique « Contributions des proches » : la scène
 * principale (Desktop M5-A ou Mobile P1 M5-C) et, par « Voir tous les
 * messages », l'Album complet.
 *
 * Même convention que l'hôte de la Galerie A13 (`GalleryIntemporel`, QG D3) :
 *  - bascule scène ↔ Album en ÉTAT LOCAL : ni route, ni entrée d'historique ;
 *  - la scène est GARÉE (montée, sans hauteur, invisible : hors de l'ordre du
 *    focus et de l'arbre d'accessibilité), jamais démontée : au retour, sa
 *    composition et ses mesures sont celles d'avant ;
 *  - ouverture : la position de défilement est gardée, l'Album est amené en
 *    haut de la rubrique, le focus va sur « Retour » (`common.back`, libellé
 *    HERITAGE déjà validé) ;
 *  - retour : la scène revient, la position de défilement est restaurée, le
 *    focus revient sur « Voir tous les messages » ;
 *  - un Album que le moteur ne sait pas composer (STOP) ne reste jamais
 *    ouvert : retour à la scène, focus sur son bouton, comme « Retour ».
 *
 * 13-B.14 — aucun placement n'est calculé sur le fil de la page (scène et
 * Album : `contributions-placements.tsx`). La scène garde sa hauteur : son
 * décor, son titre et ses actions sont là dès la mesure, les cartes s'y posent
 * quand la composition arrive, sans rien déplacer. Complément PO du 27/12 :
 * sans composition possible, ou moteur indisponible, une composition de
 * secours ; « Voir tous les messages » donne accès aux contributions qu'elle
 * ne pose pas.
 * Album : la page s'ouvre aussitôt, ses planches arrivent trois par trois.
 *
 * Aucun gestionnaire Échap global : Échap ferme la lecture agrandie (la
 * fenêtre native), rien d'autre.
 *
 * Repère : la largeur de la rubrique (mesurée avant le premier rendu et à
 * chaque redimensionnement) choisit Desktop (≥ 1024 px, comme le pont A13)
 * ou Mobile.
 */

export interface ContributionsSectionProps {
  theme: ContributionsTheme;
  /** Contributions publiées, dans l'ordre de la source. */
  items: readonly ContributionSceneItem[];
  contents: Readonly<Record<string, ContributionContent>>;
  title: string;
  subtitle: string;
  closing: string;
  language?: Language;
  /**
   * M8-E3 — la scène principale (sélection O8, au plus 4). Absente : les 4
   * premiers de `items`, comme en M6. `items` reste l'Album complet (P1).
   */
  sceneItems?: readonly ContributionSceneItem[];
  /** M8-E3 — phrase finale de l'état vide (Master M0) ; sans elle, `closing`. */
  closingEmpty?: string;
  /**
   * M8-E4 — pagination réelle de l'Album : d'autres pages existent ; à
   * l'approche de la fin de l'Album ouvert, `onAlbumEndReached` demande la
   * suivante (l'hôte n'en lit qu'une à la fois). L'Album se recompose avec la
   * liste allongée, ordre P1 conservé. Absents : Album fermé sur `items`.
   */
  albumHasMore?: boolean;
  onAlbumEndReached?: () => void;
  /**
   * 13-L6 — décision « Voir tous » prise par l'hôte sur le TOTAL publié
   * (`contributionsPublicState`). Absente (pilotes, tests M5–M7) : la règle
   * de la collection appliquée à `items`, ou d'autres pages annoncées.
   */
  viewAll?: boolean;
  /** 13-B.14 — compositions gardées par le serveur pour ces formes ; absentes ou en retard : le navigateur calcule. */
  servedScenes?: Promise<ServedScenes | null>;
}

type View = "scene" | "album";

/** Seuil Desktop / Mobile : celui du pont responsive A13 (1024 px). */
export const CONTRIBUTIONS_DESKTOP_FROM = 1024;

export function ContributionsSection({ theme, items, contents, title, subtitle, closing, language = "fr", sceneItems, closingEmpty, albumHasMore = false, onAlbumEndReached, viewAll: viewAllFromHost, servedScenes }: ContributionsSectionProps) {
  const composition = useContributionsComposition();
  const rootRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const previousView = useRef<View>("scene");
  const [width, setWidth] = useState<number | null>(null);
  const [view, setView] = useState<View>("scene");

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    // 13-B.13 — largeur de mise en page : le recul d'une carte recouverte (`scale`) ne fait pas charger le Mobile sur Desktop.
    const read = () => setWidth(layoutWidth(el));
    read();
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(read) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const frame: ContributionsAlbumFrame | null = width === null ? null : width >= CONTRIBUTIONS_DESKTOP_FROM ? "desktop" : "mobile";

  const visible = useMemo(() => (sceneItems ?? items).slice(0, CONTRIBUTIONS_SCENE_CAPACITY), [sceneItems, items]);
  const scene = useScenePlacements(frame, theme, visible, servedScenes);
  // « Voir tous » suit la règle PO sur le TOTAL (dès 5 dans les deux collections, 13-L6), pas sur la
  // tranche déjà lue : l'hôte public le décide sur le total ; sinon, d'autres pages annoncées comptent.
  // Complément PO du 27/12 : une composition de secours peut montrer moins de cartes ; l'Album les montre toutes.
  const viewAll = (viewAllFromHost ?? (items.length >= contributionsViewAllFrom(theme) || albumHasMore)) || (scene.state !== "composing" && scene.placements.length < visible.length);

  const closeAlbum = useCallback(() => setView("scene"), []);
  const album = useAlbumPlacements(view === "album", frame, theme, items, closeAlbum);
  const openAlbum = useCallback(
    (trigger: HTMLElement) => {
      if (!frame) return;
      triggerRef.current = trigger;
      setView("album");
    },
    [frame],
  );

  // Focus : aux transitions seulement. 13-L6 R04 — l'Album est une page
  // secondaire qui défile seule : l'hommage derrière n'a pas bougé, sa
  // position n'a rien à restaurer.
  useEffect(() => {
    const previous = previousView.current;
    previousView.current = view;
    if (previous === view) return;
    if (view === "album") backRef.current?.focus({ preventScroll: true });
    else triggerRef.current?.focus({ preventScroll: true });
  }, [view]);

  const back = translate(language, "memorial.backToMemorial");
  return (
    <div ref={rootRef} data-contributions-section="" data-contributions-view={view} data-contributions-frame={frame ?? "pending"}>
      {frame && items.length === 0 ? (
        // M8-E3 — aucune contribution publiée : le Master M0 de l'état vide.
        <ContributionsSceneEmpty frame={frame} theme={theme} title={title} subtitle={subtitle} closing={closingEmpty ?? closing} />
      ) : frame ? (
        <>
          {/* 13-L6 R04 — derrière la page secondaire, inerte, à sa hauteur : l'hommage ne bouge pas. */}
          <div data-contributions-scene-host={view === "album" ? "parked" : "shown"} data-contributions-placements={scene.state} aria-busy={scene.state === "composing" || undefined} style={{ position: "relative" }}>
            {frame === "desktop" ? (
              <ContributionsSceneDesktop theme={theme} placements={scene.placements} contents={contents} viewAll={viewAll} title={title} subtitle={subtitle} closing={closing} onViewAll={openAlbum} />
            ) : (
              <ContributionsSceneMobileP1
                theme={theme}
                layout={CONTRIBUTIONS_MOBILE_LAYOUTS["grille-2x2"]}
                placements={scene.placements}
                contents={contents}
                viewAll={viewAll}
                title={title}
                subtitle={subtitle}
                closing={closing}
                onViewAll={openAlbum}
              />
            )}
            {scene.state === "composing" ? <ComposingNotice color={composition?.ink.title ?? CONTRIBUTIONS_PALETTE[theme].title} label={translate(language, "common.pleaseWait")} /> : null}
          </div>
          {view === "album" && album ? (
            <SecondaryPage
              tone={theme}
              dress={composition ? { ground: composition[album.frame].tone, ink: composition.ink.title } : undefined}
              backLabel={back}
              onBack={closeAlbum}
              backRef={backRef}
              anchor={rootRef}
              data={{ "data-contributions-album-host": "" }}
              backData={{ "data-album-back": "" }}
            >
              <ContributionsAlbum frame={album.frame} theme={theme} items={items} contents={contents} title={title} subtitle={subtitle} album={album} />
              {album.complete ? null : <ComposingNotice color={composition?.ink.title ?? CONTRIBUTIONS_PALETTE[theme].title} label={translate(language, "common.pleaseWait")} below />}
              {albumHasMore && album.complete && onAlbumEndReached ? <AlbumEndSentinel onReached={onAlbumEndReached} /> : null}
            </SecondaryPage>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/**
 * M8-E4 — repère invisible posé sous la dernière planche composée : quand il
 * approche de l'écran (une marge d'environ deux écrans), la page suivante est
 * demandée. Sans IntersectionObserver (navigateur ancien), demande immédiate :
 * l'hôte limite de toute façon à une requête à la fois.
 */
function AlbumEndSentinel({ onReached }: { onReached: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver !== "function") {
      onReached();
      return;
    }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) onReached();
    }, { rootMargin: "200% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [onReached]);
  return <div ref={ref} aria-hidden="true" data-album-more="" style={{ height: 1 }} />;
}
