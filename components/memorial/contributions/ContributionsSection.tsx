"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { layoutWidth } from "@/lib/memorial/gallery/layout-width";
import type { Language } from "@/config/languages";
import type { ContributionsTheme } from "@/config/contributions-master-measurements";
import { CONTRIBUTIONS_MOBILE_LAYOUTS } from "@/config/contributions-mobile-v1";
import type { ContributionsAlbumFrame } from "@/config/contributions-album-v1";
import { translate } from "@/lib/i18n/translate";
import { contributionsViewAllFrom, solveContributionsScene, type ContributionSceneItem } from "@/lib/memorial/contributions/contributions-scene";
import { createContributionsAlbumComposer, type ContributionsAlbumComposer, type ContributionsAlbumResult } from "@/lib/memorial/contributions/contributions-album";
import { ContributionsSceneDesktop, type ContributionContent } from "./ContributionsSceneDesktop";
import { ContributionsSceneMobileP1 } from "./ContributionsSceneMobileP1";
import { ContributionsAlbum } from "./ContributionsAlbum";
import { ContributionsSceneEmpty } from "./ContributionsSceneEmpty";
import { useContributionsComposition } from "./contributions-composition";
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
 *  - un Album que le moteur ne sait pas composer (STOP) n'est jamais
 *    ouvert : la scène reste en place, focus sur son bouton ; un STOP sur
 *    une planche tardive ramène à la scène comme « Retour ».
 * Composition progressive : les premières planches à l'ouverture, les
 * suivantes par tranches de 8 ms (un grand Album ne gèle jamais la page).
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
}

type View = "scene" | "album";

/** Seuil Desktop / Mobile : celui du pont responsive A13 (1024 px). */
export const CONTRIBUTIONS_DESKTOP_FROM = 1024;

/** Composition à l'ouverture : au moins ces planches (l'écran rempli), dans ce budget. */
const ALBUM_FIRST_PLATES = 3;
const ALBUM_FIRST_BUDGET_MS = 24;
/**
 * Puis une tranche par tâche, rendant la main au navigateur entre deux. Le
 * nombre de planches par tranche est borné aussi : en cache, une tranche de
 * 8 ms en produirait des dizaines, et leurs cartes se mesurent au rendu.
 */
const ALBUM_SLICE_BUDGET_MS = 8;
const ALBUM_SLICE_MAX_PLATES = 3;

export function ContributionsSection({ theme, items, contents, title, subtitle, closing, language = "fr", sceneItems, closingEmpty, albumHasMore = false, onAlbumEndReached, viewAll: viewAllFromHost }: ContributionsSectionProps) {
  const composition = useContributionsComposition();
  const rootRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const previousView = useRef<View>("scene");
  const [width, setWidth] = useState<number | null>(null);
  const [view, setView] = useState<View>("scene");
  const [album, setAlbum] = useState<ContributionsAlbumResult | null>(null);
  /** La liste dont l'Album affiché est issu (M8-E3 : recomposé si elle change). */
  const [albumSource, setAlbumSource] = useState<readonly ContributionSceneItem[]>(items);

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

  const scene = useMemo(() => {
    if (!frame) return null;
    const visible = (sceneItems ?? items).slice(0, 4);
    if (visible.length === 0) return null;
    return frame === "desktop"
      ? solveContributionsScene(visible, { frame: "desktop", theme })
      : solveContributionsScene(visible, { frame: "mobile", theme, geometry: CONTRIBUTIONS_MOBILE_LAYOUTS["grille-2x2"].geometry[theme] });
  }, [frame, items, sceneItems, theme]);
  // « Voir tous » suit la règle PO sur le TOTAL (dès 5 dans les deux collections, 13-L6), pas sur la
  // tranche déjà lue : l'hôte public le décide sur le total ; sinon, d'autres pages annoncées comptent.
  const viewAll = viewAllFromHost ?? (items.length >= contributionsViewAllFrom(theme) || albumHasMore);

  // Composition PROGRESSIVE : les premières planches à l'ouverture (l'écran est rempli
  // aussitôt), les suivantes par tranches de quelques ms, sans bloquer la page.
  const composerRef = useRef<ContributionsAlbumComposer | null>(null);
  const startComposer = useCallback(
    (f: ContributionsAlbumFrame) => {
      const composer = createContributionsAlbumComposer(items, { frame: f, theme });
      composer.run(ALBUM_FIRST_BUDGET_MS);
      while (!composer.done && composer.result().plates.length < ALBUM_FIRST_PLATES) composer.step();
      composerRef.current = composer;
      return composer.result();
    },
    [items, theme],
  );

  const openAlbum = useCallback(
    (trigger: HTMLElement) => {
      if (!frame) return;
      const first = startComposer(frame);
      if (first.status !== "PASS") {
        console.error("Contributions : Album non composé — la scène reste affichée.", first.status, first.detail);
        trigger.focus({ preventScroll: true });
        return;
      }
      triggerRef.current = trigger;
      setAlbumSource(items);
      setAlbum(first);
      setView("album");
    },
    [frame, items, startComposer],
  );
  const closeAlbum = useCallback(() => setView("scene"), []);

  // Le repère change (rotation, redimensionnement) pendant la consultation : l'Album est recomposé pour lui.
  // M8-E3 : de même quand de nouvelles contributions arrivent (pagination progressive) ou qu'une photo
  // retirée disparaît : l'Album suit toujours la liste courante, dans l'ordre P1.
  useEffect(() => {
    if (view !== "album" || !frame || (album?.frame === frame && albumSource === items)) return;
    const first = startComposer(frame);
    // Effet de synchronisation avec la largeur mesurée et la liste reçue (sources externes) : une seule mise à jour.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setAlbumSource(items);
    if (first.status === "PASS") setAlbum(first);
    else setView("scene");
  }, [view, frame, album, albumSource, items, startComposer]);

  // Suite de la composition, tranche par tranche, tant que l'Album est ouvert.
  useEffect(() => {
    if (view !== "album" || !album || album.complete) return;
    const composer = composerRef.current;
    if (!composer) return;
    const timer = setTimeout(() => {
      composer.run(ALBUM_SLICE_BUDGET_MS, undefined, ALBUM_SLICE_MAX_PLATES);
      const r = composer.result();
      // Un STOP tardif : retour à la scène, exactement comme « Retour » (jamais un Album tronqué).
      if (r.status !== "PASS") {
        console.error("Contributions : Album non composé — retour à la scène.", r.status, r.detail);
        setView("scene");
      } else setAlbum(r);
    }, 0);
    return () => clearTimeout(timer);
  }, [view, album]);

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
      ) : frame && scene ? (
        <>
          {/* 13-L6 R04 — derrière la page secondaire, inerte, à sa hauteur : l'hommage ne bouge pas. */}
          <div data-contributions-scene-host={view === "album" ? "parked" : "shown"}>
            {scene.status !== "PASS" ? null : frame === "desktop" ? (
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
