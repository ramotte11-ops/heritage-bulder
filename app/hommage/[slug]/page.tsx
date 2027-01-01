import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after, connection } from "next/server";
import { MemorialAssembly } from "@/components/memorial/assembly/MemorialAssembly";
import { MemorialEnding } from "@/components/memorial/ending/MemorialEnding";
import { MemorialMusic } from "@/components/memorial/music/MemorialMusic";
import { OwnerReturnLink } from "@/components/memorial/navigation/OwnerReturnLink";
import { PublicOfferingsProvider } from "@/components/memorial/symbolic-offerings/v1/offerings-public";
import { PublicContributionsProvider } from "@/components/memorial/contributions/contributions-host";
import { AlbumLotProvider } from "@/components/memorial/gallery/album-lots";
import { loadPublicAlbumLotAction } from "./album-actions";
import { loadMorePublicVideosAction } from "./video-actions";
import { PublicVideoMoreProvider } from "@/components/memorial/video/public-video-more";
import { loadPublicContributionsInitial } from "@/lib/memorial/contributions/visitor-contributions";
import { createVisitorContributionDeps } from "@/lib/memorial/contributions/server-contributions";
import type { PublicContributionsInitial } from "@/lib/memorial/contributions/public-contribution-types";
import { contributionsThemeOf, publicSceneItems } from "@/lib/memorial/contributions/public-scene";
import { contributionPlacements } from "@/lib/memorial/contributions/placement/placement-store";
import { readPublicSong } from "@/lib/memorial/music/server-songs";
import { loadPublicMemorial } from "@/lib/memorial/public/load-public-memorial";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/service-role-client";
import { loadPublicVideoVisit } from "@/lib/memorial/video/hosting/public-video-playback";
import { publicVideoOrder, withPublicVideoPlayback } from "@/lib/memorial/video/video-section";
import { resolvePublicOwnerReturnHref } from "@/lib/owner/resolve-public-owner-return";
import { depositSymbolicOffering, signSymbolicOfferingAction } from "./actions";
import { CONTRIBUTIONS_DEPOSIT_PUBLIC_READY } from "@/config/contributions-deposit-readiness";
import {
  beginContributionPhoto,
  completeContributionPhoto,
  depositContributionText,
  loadContributions,
  openContributionWindow,
  renewContributionPhotos,
} from "./contribution-actions";
import styles from "./page.module.css";

/**
 * QG 016 / M2 — `/hommage/[slug]`: the public consultation of a published
 * HERITAGE memorial (first validation: Jeanne Test-S1, `95bd2601eac8`, on
 * Supabase TEST).
 *
 * - Source: the PUBLISHED SNAPSHOT returned by `read_public_memorial_v1`
 *   (service_role, server side only) — never the draft.
 * - Rendering: the one existing engine, `assembleMemorial` →
 *   `MemorialAssembly`, with the memorial's own Light/Dark variant. No
 *   Builder chrome, no editor link, no new section, no renderer touched.
 * - Photographs: only those the snapshot references, as short-lived signed
 *   URLs minted for this request; no storage path reaches the browser.
 * - Unknown, unpublished, withdrawn, expired or unrenderable: the SAME
 *   neutral 404 (`notFound()`), whatever the reason.
 * - Never cached: `connection()` makes every render request-time (signed
 *   URLs expire), and the optional owner control reads request cookies.
 *   The personalized result therefore never enters a shared public cache.
 * - Not indexed (first TEST version): `noindex, nofollow, nocache`.
 *
 * Deliberately outside `proxy.ts`'s matcher: this public page never refreshes
 * a session or emits `Set-Cookie`. Its private check validates the current
 * cookie once and fails closed when the session is absent or expired.
 */

export const metadata: Metadata = {
  title: "Hommage — HERITAGE",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false, noimageindex: true },
  },
};

async function loadContributionsForVisit(slug: string) {
  try {
    return await loadPublicContributionsInitial(createVisitorContributionDeps(), slug);
  } catch {
    console.error("Contributions: public read unavailable");
    return null;
  }
}

/** Un secours de vitesse, jamais une condition : la page se passe d'une composition gardée. */
function placementsForVisit(section: Parameters<typeof contributionsThemeOf>[0], { items, sceneExtras, categories }: PublicContributionsInitial) {
  try {
    const { scenes, complete } = contributionPlacements.serve(contributionsThemeOf(section), publicSceneItems(items, sceneExtras, categories));
    after(complete);
    return scenes;
  } catch {
    console.error("Contributions: placements not prepared");
    return undefined;
  }
}

export default async function PublicMemorialPage({ params }: { params: Promise<{ slug: string }> }) {
  await connection();
  const { slug } = await params;

  const client = createServiceRoleSupabaseClient();
  const view = await loadPublicMemorial(slug, { client });
  if (view.status !== "ready") notFound();

  // Mission 09-A — private, request-scoped and fail-closed. The existing
  // authorization boundary validates the Supabase user, resolves their Owner,
  // then compares the memorial's real owner server-side. No client polling,
  // no scroll/section listener, and no owner data reaches a visitor.
  const ownerReturnHrefPromise = resolvePublicOwnerReturnHref(view.memorialId);

  // 07-MUSIQUE — la base dit si la chanson publiée peut être entendue pour
  // CETTE visite (Premium en vigueur, ni suspendue ni retirée). Aucune requête
  // quand la copie publiée n'en porte pas ; une panne n'enlève que la musique.
  const songPromise = view.hasSong ? readPublicSong(client, slug) : null;

  // VID-08 — « Des instants pour se souvenir » : seulement les vidéos que la
  // base autorise pour CETTE visite (publié, offre complète, visible, vidéo
  // de la copie publiée et prête au moment de la publication), chacune en
  // lecture signée 720p de courte durée. Hébergement non configuré, offre
  // gratuite, aucune vidéo prête, erreur : la rubrique n'est pas dessinée.
  // Aucune requête quand la copie publiée ne porte pas la rubrique.
  // 10-B3-D : seules les trois vidéos de la présentation principale sont
  // signées ici ; les suivantes (« Voir plus de vidéos ») le sont à la
  // demande du visiteur, après une nouvelle vérification (video-actions.ts).
  const hasVideoSection = view.assembled.sections.some((s) => s.rendererKey === "VideoHommageV1Section");
  const videoVisit = hasVideoSection ? await loadPublicVideoVisit({ slug, client, order: publicVideoOrder(view.assembled.sections) }) : null;
  const assembled = videoVisit !== null
    ? { ...view.assembled, sections: withPublicVideoPlayback(view.assembled.sections, videoVisit.playback, videoVisit.deferred) }
    : view.assembled;

  // M8-E3 — Contributions des proches : les contributions RÉELLES de cette
  // visite, filtrées par les catégories EN VIGUEUR (O9). Lues seulement si
  // la copie publiée porte la rubrique ; un échec de lecture n'affiche
  // jamais la démonstration du Builder : la rubrique est simplement absente.
  //
  // M8-E6-F — VERROU DE PUBLICATION. Tant qu'il est fermé (Q6, modération
  // familiale, E6), la rubrique n'est ni lue ni dessinée en public : elle
  // inviterait à « laisser un message » sans le permettre. Aucune requête
  // n'est faite. Ouvert : la lecture, puis le dépôt (Server Actions E2).
  const contributionsSection = CONTRIBUTIONS_DEPOSIT_PUBLIC_READY && view.assembled.sections.find((s) => s.rendererKey === "ContributionsV1Section");
  const contributions = contributionsSection ? await loadContributionsForVisit(slug) : null;
  // 13-B.14 — où poser ces contributions : une composition déjà calculée pour
  // les mêmes formes, lue sans retenir la page. Absente, elle est calculée une
  // fois la réponse partie, pour les visites suivantes ; ce visiteur-ci la
  // calcule dans son navigateur, hors du fil de la page.
  const placements = contributions && contributionsSection ? placementsForVisit(contributionsSection.props, contributions) : undefined;
  const deposit = CONTRIBUTIONS_DEPOSIT_PUBLIC_READY
    ? { slug, actions: { openContributionWindow, depositContributionText, beginContributionPhoto, completeContributionPhoto } }
    : undefined;
  const ownerReturnHref = await ownerReturnHrefPromise;
  const { language, skin, skinVariant, artisticIdentity: identity } = view.assembled;
  const songPath = await songPromise === null ? null : `/hommage/${encodeURIComponent(slug)}/musique`;

  return (
    <main className={styles.page} lang={view.assembled.language} data-public-memorial="">
      {ownerReturnHref === null ? null : (
        <OwnerReturnLink
          href={ownerReturnHref}
          language={view.assembled.language}
          skinVariant={view.assembled.skinVariant}
        />
      )}
      {/* QG 016 — Offrandes symboliques : l'hôte public enregistre réellement
          le geste du visiteur (le serveur décide seul de son acceptation).
          Lot 2 : puis, s'il le souhaite, sa signature privée (famille seule). */}
      <PublicOfferingsProvider slug={slug} deposit={depositSymbolicOffering} sign={signSymbolicOfferingAction}>
        {/* M8-E3 — pages suivantes de l'Album et liens photo renouvelés : Server Actions liées
            à CE slug ; le navigateur ne choisit ni l'hommage ni ce qui est lisible. */}
        <PublicContributionsProvider initial={contributions} loadMore={loadContributions.bind(null, slug)} renewPhotos={renewContributionPhotos.bind(null, slug)} deposit={deposit} scenes={placements}>
          {/* 10-B3-B — lots suivants de la Galerie : Server Action liée à CE slug et à CETTE version
              publiée ; chaque lot revérifie visibilité, version et terme côté serveur. */}
          <AlbumLotProvider load={loadPublicAlbumLotAction.bind(null, slug, view.albumVersion)}>
            {/* 10-B3-D — « Voir plus de vidéos » : Server Action liée à CE slug ; chaque demande
                revérifie droits, version publiée et échéance côté serveur. */}
            <PublicVideoMoreProvider load={loadMorePublicVideosAction.bind(null, slug)}>
              <MemorialAssembly assembled={assembled} />
            </PublicVideoMoreProvider>
          </AlbumLotProvider>
        </PublicContributionsProvider>
      </PublicOfferingsProvider>
      {/* 07-MUSIQUE — la commande, hors du flux et de tout Master. Puis, pour tout hommage, la fin de composition :
          elle ne porte le signalement que si une chanson peut être entendue. */}
      {songPath === null ? null : <MemorialMusic src={songPath} language={language} skinVariant={skinVariant} identity={identity} />}
      <MemorialEnding
        after={assembled.sections.at(-1)?.sectionId ?? "hero"}
        reportHref={songPath === null ? undefined : `${songPath}/signaler`}
        language={language}
        skin={skin}
        skinVariant={skinVariant}
        identity={identity}
      />
    </main>
  );
}
