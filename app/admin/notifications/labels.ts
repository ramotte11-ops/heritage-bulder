import type { AdminNotification, NotificationNature } from "@/lib/admin/notifications";
import { SERVICES } from "@/lib/admin/services-health";

/** Only `purchase:*` speaks of a sale. A key, a grant or a test payment never does. */
export const NOTIFICATION_TEXTS: Record<Exclude<NotificationNature, `alert:${string}`>, { title: string; detail: string }> = {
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
  "music_report:received": {
    title: "Musique signalée",
    detail: "Un visiteur conteste la musique d’un hommage. L’hommage reste en ligne.",
  },
  "music_traffic:memorial_listens": {
    title: "Musique très écoutée",
    detail: "Les écoutes d’un hommage sont inhabituelles aujourd’hui. Si rien ne l’explique, sa musique peut être suspendue.",
  },
  "music_traffic:memorial_ceiling": {
    title: "Musique au silence jusqu’à demain",
    detail: "Un hommage a atteint le plafond d’écoutes du jour. Il reste en ligne, sans musique.",
  },
  "music_traffic:site_listens": {
    title: "Musique : la moitié du plafond du mois",
    detail: "Les écoutes de tous les hommages approchent le plafond du mois. Vérifiez la consommation de Supabase.",
  },
  "music_traffic:site_ceiling": {
    title: "Musique au silence sur tous les hommages",
    detail: "Le plafond d’écoutes du mois est atteint. Les hommages restent en ligne, sans musique.",
  },
};

const ALERT_TITLES: Record<Extract<NotificationNature, `alert:${string}`>, string> = {
  "alert:vigilance": "Vigilance",
  "alert:incident": "Incident",
  "alert:resolved": "Incident résolu",
  "alert:stopped": "Suivi terminé",
};

export interface NotificationView {
  title: string;
  detail: string;
  link: { href: string; label: string };
  /** Only a technical alert has a level, and someone to call while it lasts. */
  level?: "vigilance" | "incident" | "resolved" | "stopped";
  contact?: string;
}

export function viewOf({ nature, subject }: Pick<AdminNotification, "nature" | "subject">): NotificationView {
  if ("memorialId" in subject) {
    return {
      ...NOTIFICATION_TEXTS[nature as keyof typeof NOTIFICATION_TEXTS],
      link: nature.startsWith("music_")
        ? { href: subject.memorialId === null ? "/admin/musique" : `/admin/musique?q=${subject.memorialId}`, label: "Voir la musique" }
        : { href: `/admin?kind=memorialId&q=${subject.memorialId}#resultats`, label: "Voir le dossier" },
    };
  }
  const { name, contact } = SERVICES[subject.service];
  const level = nature.slice("alert:".length) as NonNullable<NotificationView["level"]>;
  return {
    title: `${ALERT_TITLES[nature as keyof typeof ALERT_TITLES]} : ${name}`,
    detail: level === "resolved" ? "Le service fonctionne de nouveau normalement."
      : level === "stopped" ? "Le service a été désactivé : son état n’est plus contrôlé." : subject.explanation,
    link: { href: "/admin/sante", label: "Voir Santé de HERITAGE" },
    level,
    ...(level === "vigilance" || level === "incident" ? { contact } : {}),
  };
}
