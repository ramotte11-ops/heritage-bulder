"use client";

import type { ReactNode } from "react";
import type { PreviewContributions } from "@/lib/memorial/contributions/preview-contributions";
import { PublicContributionsProvider } from "./contributions-host";

/**
 * 13-L6 R11 — l'aperçu privé d'un hommage déjà publié : la rubrique
 * « Contributions des proches » y lit ses contributions RÉELLES (lecture
 * publique, mêmes règles que la page `/hommage/[slug]`), en lecture seule —
 * aucun dépôt possible depuis l'aperçu. Sans contributions réelles (hommage
 * jamais publié), l'hôte reste en mode `preview` : démonstration M7.
 */
/** Les Server Actions publiques (pagination de l'Album, liens photo), chargées à la demande. */
const publicActions = () => import("@/app/hommage/[slug]/contribution-actions");

export function PreviewRealContributions({ contributions, children }: { contributions: PreviewContributions | null; children: ReactNode }) {
  if (contributions === null) return <>{children}</>;
  const { slug, initial } = contributions;
  return (
    <PublicContributionsProvider
      initial={initial}
      loadMore={(cursor) => publicActions().then((a) => a.loadContributions(slug, cursor))}
      renewPhotos={(ids) => publicActions().then((a) => a.renewContributionPhotos(slug, ids))}
      ownerPreview
    >
      {children}
    </PublicContributionsProvider>
  );
}
