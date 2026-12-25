import type { NotificationNature } from "@/lib/admin/notifications";

/** Only `purchase:*` speaks of a sale. A key, a grant or a test payment never does. */
export const NOTIFICATION_TEXTS: Record<NotificationNature, { title: string; detail: string }> = {
  "created:free": { title: "Nouvel hommage créé", detail: "Une famille a commencé un hommage gratuit." },
  "published:free": { title: "Hommage gratuit publié", detail: "C’est sa première publication." },
  "published:premium": { title: "Hommage Premium publié", detail: "C’est sa première publication." },
  "purchase:granted": {
    title: "Achat Premium confirmé",
    detail: "Le paiement est encaissé et l’hommage gratuit est passé en Premium.",
  },
  "purchase:to_check": {
    title: "Achat Premium confirmé, à vérifier",
    detail: "Le paiement est encaissé, mais il n’a pas donné le Premium. Consultez la rubrique Ventes.",
  },
  "conversion:admin": {
    title: "Hommage gratuit passé en Premium",
    detail: "Le Premium a été accordé par l’administration. Aucune vente n’est associée.",
  },
  "conversion:payment": {
    title: "Hommage gratuit passé en Premium",
    detail: "Ce passage fait suite à un paiement plus ancien ou à contrôler. Consultez la rubrique Ventes.",
  },
  "conversion:test_payment": {
    title: "Hommage gratuit passé en Premium",
    detail: "Il s’agit d’un paiement de test. Aucune vente n’est encaissée.",
  },
  "key_activated:new_memorial": {
    title: "Clé Premium activée",
    detail: "Un nouvel hommage Premium a été créé avec une clé. Ce n’est pas une vente encaissée.",
  },
  "key_activated:converted": {
    title: "Clé Premium activée",
    detail: "Un hommage gratuit est passé en Premium avec une clé. Ce n’est pas une vente encaissée.",
  },
  "key_activated:held": {
    title: "Clé Premium utilisée, à vérifier",
    detail: "La clé est retenue et n’a pas donné le Premium. Consultez le dossier.",
  },
};

export const dossierHref = (memorialId: string) => `/admin?kind=memorialId&q=${memorialId}#resultats`;
