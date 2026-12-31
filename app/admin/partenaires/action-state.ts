/** INFLUENCE-01 — réponse commune des actions d'administration des partenaires. */
export type PartnerActionResult = {
  status: "done" | "refused" | "code";
  message: string;
  /** Texte à copier, affiché une seule fois (invitation). */
  copy?: string;
  /** Fiche à ouvrir après une création. */
  open?: string;
};
