/**
 * M8-E4 — verrou de publication du dépôt public des contributions.
 *
 * Le moteur (`useContributionDeposit`) et le transport réel sont prêts et
 * testés. Tant que ce verrou est fermé, la page publique ne charge pas la
 * rubrique et ne transmet pas le dépôt. Les actions publiques de dépôt,
 * de pagination de l'Album et de renouvellement des liens photo répondent
 * `unavailable` avant d'initialiser leurs dépendances serveur.
 *
 * Confidentialité (M8-Q6) : les mentions par type et la notice
 * (`contributionsPrivacy.*`, FR/EN/ES) sont des PROPOSITIONS non validées
 * juridiquement. La PO a confirmé la réception du contact de retrait (E6-T).
 * L'application des migrations E1 à E4 a été vérifiée dans le diagnostic A15.
 * Configuration Q6 : config/contributions-privacy.ts.
 * Le verrou ne peut pas s'ouvrir tant que `privacyPublicationBlockers()`
 * n'est pas vide (test).
 */
export const CONTRIBUTIONS_DEPOSIT_PUBLIC_READY = false as const;

export const CONTRIBUTIONS_DEPOSIT_BLOCKERS = [
  { id: "Q6-legal", authority: "Juridique / PO", detail: "Validation juridique de la mention de confidentialité (FR/EN/ES)." },
  { id: "E6-form-secret", authority: "QG", detail: "Vérifier la présence et la portée de CONTRIBUTIONS_FORM_TOKEN_SECRET en production." },
  { id: "A15-existing-public-contributions", authority: "PO / QG", detail: "Contrôler les contributions déjà éligibles et valider le périmètre public (docs/contributions-a15-preouverture.md)." },
  { id: "media-sweep", authority: "QG", detail: "Valider le balayage en simulation et décider de sa mise en service avant l'ouverture des photos." },
] as const;

/** Clés de texte provisoires (Q6) : jamais publiables tant que le verrou est fermé. */
export { PRIVACY_KEYS as CONTRIBUTIONS_DEPOSIT_PROVISIONAL_KEYS } from "./contributions-privacy";
