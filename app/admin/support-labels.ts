import type { AccessLevel } from "@/config/access-levels";
import type { EntitlementSource, EntitlementStatus } from "@/config/entitlements";
import type { Language } from "@/config/languages";
import type { EditorialContext } from "@/config/memorial";
import type { Skin, SkinVariant } from "@/config/skins";
import type { AdminSupportQueryKind } from "@/lib/admin/support-search";
import type { SupportPublicationState } from "@/lib/admin/support-publication";

/** 12-REC-02-B — French wording of the Support page. Display only. */

export const QUERY_LABELS: Record<AdminSupportQueryKind, string> = {
  ownerEmail: "Email du propriétaire",
  // Mission 019B — the only identifier a family actually holds. Every
  // other mode here needs something they have never seen.
  externalOrderId: "N° de commande Etsy",
  memorialId: "Identifiant de l’hommage",
  entitlementId: "Identifiant du droit",
};

export const MALFORMED_MESSAGES: Record<AdminSupportQueryKind, string> = {
  ownerEmail: "Cette adresse email n’est pas valide. Saisissez l’adresse complète, par exemple nom@domaine.fr.",
  externalOrderId: "Ce numéro de commande n’est pas valide. Un numéro Etsy contient uniquement des chiffres.",
  memorialId: "Cet identifiant n’a pas un format valide. Copiez l’identifiant complet de l’hommage.",
  entitlementId: "Cet identifiant n’a pas un format valide. Copiez l’identifiant complet du droit.",
};

export const NOT_FOUND_HINTS: Record<AdminSupportQueryKind, string> = {
  ownerEmail: "Vérifiez l’orthographe. L’adresse recherchée est celle du dossier : elle peut différer de l’adresse de connexion.",
  externalOrderId: "Vérifiez le numéro. Une commande Etsy qui n’a pas encore ouvert de droit n’apparaît pas ici.",
  memorialId: "Vérifiez l’identifiant et le type de recherche choisi.",
  entitlementId: "Vérifiez l’identifiant et le type de recherche choisi.",
};

export const LEVEL_LABELS: Record<AccessLevel, string> = { avis: "Gratuit", complet: "Premium" };

export const RIGHT_LABELS: Record<EntitlementStatus, string> = {
  available: "Droit non activé",
  redeemed: "Droit activé",
  revoked: "Droit révoqué",
};

export const SOURCE_LABELS: Record<EntitlementSource, string> = {
  etsy: "Etsy",
  direct: "Site HERITAGE",
};

export const PUBLICATION_LABELS: Record<SupportPublicationState, string> = {
  draft: "Brouillon",
  ready: "Brouillon prêt à publier",
  online: "Publié, en ligne",
  withdrawn: "Publié, retiré par la famille",
  keptPrivate: "Publié, gardé privé",
  expired: "Publié, période de visibilité terminée",
  editing: "En cours de modification",
  archived: "Archivé",
  deleted: "Supprimé définitivement",
  unknown: "Statut non reconnu",
};

export const SKIN_LABELS: Record<Skin, string> = {
  intemporel: "Intemporel",
  epure: "Épure",
  musulman: "Musulman",
  juif: "Juif",
  hindou: "Hindou",
};

export const VARIANT_LABELS: Record<SkinVariant, string> = { light: "Claire", dark: "Sombre" };

export const CONTEXT_LABELS: Record<EditorialContext, string> = {
  announcement: "Annonce de décès",
  remembrance: "Hommage de souvenir",
};

export const LANGUAGE_LABELS: Record<Language, string> = {
  fr: "Français",
  en: "Anglais",
  es: "Espagnol",
};
