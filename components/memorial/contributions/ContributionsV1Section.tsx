"use client";

import { useCallback, useMemo, useRef, useState, type MouseEvent } from "react";
import dynamic from "next/dynamic";
import type { Language } from "@/config/languages";
import type { SkinVariant } from "@/config/skins";
import { translate } from "@/lib/i18n/translate";
import { contributionsLabels, contributionsTexts } from "@/lib/memorial/contributions/contributions-labels";
import type { ContributionsFeatures } from "@/lib/memorial/contributions/contributions-settings";
import type { ContributionSceneItem } from "@/lib/memorial/contributions/contributions-scene";
import { albumOrder, contributionsPublicState, selectSceneContributions } from "@/lib/memorial/contributions/public-contributions";
import type { PublicContribution } from "@/lib/memorial/contributions/public-contribution-types";
import { avisNameSerif, ebGaramond, ebGaramondItalic, laBelleAurore, offeringsMediumSerif } from "@/components/builder/fonts";
import { contributionsViewAllFrom } from "@/lib/memorial/contributions/contributions-scene";
import type { ContributionsTheme } from "@/config/contributions-master-measurements";
import { contributionsSignatureScript } from "./contribution-fonts";
import { ContributionsBuilderPreview } from "./ContributionsBuilderPreview";
import { ContributionsSection } from "./ContributionsSection";
import type { ContributionContent } from "./ContributionsSceneDesktop";
import { ContributionsLabelsProvider } from "./contributions-labels-context";
import { useContributionsHost, useLivePublicContributions } from "./contributions-host";
import { ContributionsPhotoRecoveryProvider } from "./contributions-photo-recovery";
import { PreviewLeaveNoteProvider } from "./LeaveMessageAction";
import type { ContributionsComposition } from "@/config/contributions-compositions/types";
import { ContributionsCompositionProvider } from "./contributions-composition";

/**
 * M8-E6-F — « La lettre des proches » et son transport réel, chargés
 * seulement quand un visiteur l'ouvre : ni la page publique ni le Builder ne
 * portent ce code tant qu'elle reste fermée.
 */
const PublicDepositLetter = dynamic(() => import("./PublicDepositLetter"), { ssr: false });

/** Les polices des Masters, posées par la rubrique elle-même (même liste que l'aperçu M7). */
const SCENE_FONTS = [ebGaramond, ebGaramondItalic, offeringsMediumSerif, laBelleAurore, contributionsSignatureScript].map((f) => f.variable).join(" ");
/** 13-L5 — Épure : titre en EB Garamond SemiBold (jetons C09). */
const EPURE_FONTS = `${SCENE_FONTS} ${avisNameSerif.variable}`;

/**
 * M8-E3 — la rubrique « Contributions des proches » dans le Mémorial
 * assemblé (renderer `ContributionsV1Section`, section `testimonials`).
 *
 *  - Aperçu du Builder (hôte `preview`) : la démonstration M7, cartes
 *    fictives des catégories choisies en A15, avec la mention « aperçu ».
 *  - Page publique (hôte `public`) : les contributions RÉELLES, filtrées par
 *    les catégories EN VIGUEUR (O9) :
 *      0 publiée → Master M0 de l'état vide ;
 *      1 à 4     → toutes, sans « Voir tous » ;
 *      5 et plus → scène M5 (sélection O8) et « Voir tous » → Album P1
 *                  (13-L6 : même seuil en Intemporel et en Épure).
 *    Aucune catégorie en vigueur → aucune rubrique.
 * Scènes, Album, Light/Dark, animations et pile des cartes : les composants
 * M4–M6 tels quels.
 */
export interface ContributionsV1SectionProps {
  skinVariant: SkinVariant;
  language: Language;
  /** Le nom de la personne (Hero), pour le sous-titre. */
  displayName: string | null;
  /** Les choix A15 de la copie lue (brouillon dans le Builder, copie publiée en public). */
  features: ContributionsFeatures;
  /**
   * 13-L5 — habit de collection : `epure` pour la collection Épure (même
   * moteur, mêmes scènes ; en-tête, cartes et seuil « Voir tous » Épure).
   * Absent : Intemporel, Light ou Dark selon `skinVariant`.
   */
  collection?: "epure";
  /**
   * 13-B.12 — fond, ornements périphériques, séparateurs et encres d'une
   * identité culturelle, toujours en ambiance Light. Absente : la rubrique
   * universelle, inchangée. Les cartes ne la lisent jamais.
   */
  composition?: ContributionsComposition;
}

function toScene(c: PublicContribution): { item: ContributionSceneItem; content: ContributionContent } | null {
  if (c.type === "photo") {
    if (!c.photo || !c.photo.width || !c.photo.height) return null;
    return {
      item: { id: c.id, kind: "photo", photo: { width: c.photo.width, height: c.photo.height } },
      content: { author: c.authorName, text: null, caption: c.caption, photo: { src: c.photo.url, width: c.photo.width, height: c.photo.height } },
    };
  }
  if (!c.text) return null;
  return {
    item: { id: c.id, kind: c.type === "condolence" ? "condolence" : "story" },
    content: { author: c.authorName, text: c.text, caption: null, photo: null },
  };
}

export function ContributionsV1Section({ skinVariant: storedVariant, language, displayName, features, collection, composition }: ContributionsV1SectionProps) {
  const host = useContributionsHost();
  const skinVariant = composition?.variant ?? storedVariant;
  const theme: ContributionsTheme = collection === "epure" ? "epure" : skinVariant;
  const fonts = theme === "epure" ? EPURE_FONTS : SCENE_FONTS;
  const labels = useMemo(() => contributionsLabels(language), [language]);
  const texts = useMemo(() => contributionsTexts(language, displayName), [language, displayName]);

  const live = useLivePublicContributions(host);

  // M8-E6-F — « Laisser un message » : chaque scène (Desktop, Mobile, état vide)
  // porte ce bouton ; un seul écouteur ici l'ouvre, sans toucher aux Masters.
  // Le dépôt n'existe que si la page l'a transmis (verrou de publication ouvert).
  const deposit = host.mode === "public" ? host.deposit : undefined;
  const [writing, setWriting] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  // Fermeture : le focus revient au bouton d'origine ; si la rubrique a changé
  // de scène entre-temps (premier message : état vide → cartes), au bouton
  // « Laisser un message » de la nouvelle scène.
  const closeLetter = useCallback(() => {
    setWriting(false);
    // La nouvelle scène peut se composer quelques images plus tard (mesure de sa
    // largeur) et remplacer le bouton tout juste ciblé : pendant ~30 images, le
    // focus est vérifié et replacé sur un « Laisser un message » présent.
    let frames = 0;
    const settle = () => {
      const active = document.activeElement as HTMLElement | null;
      const onButton = active?.isConnected && active.getAttribute("data-action") === "leave-message" && sectionRef.current?.contains(active);
      // Seulement si le focus est perdu : jamais contre un déplacement fait par le visiteur.
      const lost = !active || active === document.body || !active.isConnected;
      if (!onButton && (frames === 0 || lost)) {
        const target = opener.current?.isConnected ? opener.current : sectionRef.current?.querySelector<HTMLElement>('[data-action="leave-message"]');
        target?.focus({ preventScroll: true });
      }
      if (++frames < 30) requestAnimationFrame(settle);
    };
    requestAnimationFrame(settle);
  }, []);
  const onSectionClick = useCallback((e: MouseEvent<HTMLDivElement>) => {
    const button = (e.target as HTMLElement).closest<HTMLElement>('[data-action="leave-message"]');
    if (!button) return;
    opener.current = button;
    setWriting(true);
  }, []);
  const { refresh } = live;
  const onDeposited = useCallback(
    (_kind: string, status: "published" | "pending") => {
      // Une condoléance est publiée aussitôt : elle apparaît dans la rubrique sans recharger.
      if (status === "published") refresh();
    },
    [refresh],
  );
  const publicView = useMemo(() => {
    if (host.mode !== "public" || live.initial === null) return null;
    const { total } = live.initial;
    // 13-L6 R11 — dans l'aperçu privé, une catégorie que le brouillon ferme
    // n'est plus montrée (elle le reste en public jusqu'à la republication).
    const categories = host.ownerPreview
      ? {
          condolences: live.initial.categories.condolences && features.condolences,
          stories: live.initial.categories.stories && features.stories,
          photos: live.initial.categories.photos && features.photos,
        }
      : live.initial.categories;
    // L'Album : les pages lues, continues, ordre P1. La scène O8 y ajoute les
    // plus récentes des catégories absentes de ces pages.
    const album = albumOrder(live.items, categories);
    const mapped = album.map(toScene).filter((x): x is NonNullable<typeof x> => x !== null);
    const extras = albumOrder(live.sceneExtras, categories).map(toScene).filter((x): x is NonNullable<typeof x> => x !== null);
    const contents = Object.fromEntries([...mapped, ...extras].map((m) => [m.item.id, m.content]));
    const byId = new Map([...mapped, ...extras].map((m) => [m.item.id, m.item]));
    const scene = selectSceneContributions(
      [...album, ...live.sceneExtras].filter((c) => byId.has(c.id)),
      categories,
    ).map((c) => byId.get(c.id)!);
    // « Voir tous » et l'état vide suivent le TOTAL publié (vue d'ensemble), pas les pages déjà lues.
    // Une catégorie fermée par le brouillon (aperçu) sort du total : seules les contributions lues comptent alors.
    const narrowed = categories !== live.initial.categories && (Object.keys(categories) as (keyof typeof categories)[]).some((k) => categories[k] !== live.initial!.categories[k]);
    const count = narrowed ? mapped.length + extras.length : Math.max(total, mapped.length + extras.length);
    return { state: contributionsPublicState(categories, mapped.length + extras.length === 0 ? 0 : count, contributionsViewAllFrom(theme)), items: mapped.map((m) => m.item), scene, contents };
  }, [host, live.initial, live.items, live.sceneExtras, theme, features]);

  if (host.mode === "preview") {
    return (
      <section className={fonts} data-contributions-host="preview" aria-label={texts.title}>
        <ContributionsCompositionProvider value={composition ?? null}>
        <ContributionsBuilderPreview
          features={features}
          skinVariant={skinVariant}
          theme={theme}
          language={language}
          labels={{
            region: translate(language, "contributionsStep.previewLabel"),
            note: translate(language, "contributionsStep.previewNote"),
            empty: translate(language, "contributionsStep.previewEmpty"),
            unavailable: translate(language, "contributionsStep.previewUnavailable"),
            viewAllNote: translate(language, "contributionsStep.previewViewAllNote"),
          }}
        />
        </ContributionsCompositionProvider>
      </section>
    );
  }

  if (publicView === null || publicView.state.kind === "closed") return null;
  return (
    <div
      ref={sectionRef}
      className={fonts}
      data-contributions-host={host.mode === "public" && host.ownerPreview ? "owner-preview" : "public"}
      data-contributions-state={publicView.state.kind}
      data-contributions-deposit={deposit ? "open" : "none"}
      onClick={deposit ? onSectionClick : undefined}
    >
      <ContributionsLabelsProvider value={labels}>
        {/* 13-L6 — aperçu privé du propriétaire : pas de dépôt, une indication à la place du bouton. */}
        <PreviewLeaveNoteProvider value={host.mode === "public" && host.ownerPreview ? translate(language, "contributionsScene.previewLeaveNote") : null}>
        <ContributionsPhotoRecoveryProvider value={live.recoverPhoto}>
        <ContributionsCompositionProvider value={composition ?? null}>
        <ContributionsSection
          theme={theme}
          items={publicView.items}
          sceneItems={publicView.scene}
          contents={publicView.contents}
          title={texts.title}
          subtitle={texts.subtitle}
          closing={texts.closing}
          closingEmpty={texts.closingEmpty}
          language={language}
          albumHasMore={live.hasMore}
          onAlbumEndReached={live.loadNextPage}
          viewAll={publicView.state.kind === "contributions" && publicView.state.viewAll}
        />
        </ContributionsCompositionProvider>
        </ContributionsPhotoRecoveryProvider>
        </PreviewLeaveNoteProvider>
      </ContributionsLabelsProvider>
      {writing && deposit && live.initial ? (
        <PublicDepositLetter
          slug={deposit.slug}
          actions={deposit.actions}
          language={language}
          theme={skinVariant}
          categories={live.initial.categories}
          onClose={closeLetter}
          returnFocusRef={opener}
          fontsClassName={fonts}
          onDeposited={onDeposited}
        />
      ) : null}
    </div>
  );
}
