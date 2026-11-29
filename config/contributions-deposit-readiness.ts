/**
 * M8-E4 — verrou de publication du dépôt public des contributions.
 *
 * Le moteur (`useContributionDeposit`) et le transport réel sont prêts et
 * testés. Tant que ce verrou est fermé, la page publique ne charge pas la
 * rubrique et ne transmet pas le dépôt. Les actions publiques de dépôt,
 * de pagination de l'Album et de renouvellement des liens photo répondent
 * `unavailable` avant d'initialiser leurs dépendances serveur.
 *
 * Confidentialité (M8-Q6) : informations FR/EN/ES rédigées et approuvées
 * pour publication par la PO ; cette approbation n'est pas un avis juridique externe.
 * Les contrôles de droits, de retrait et de modération restent en vigueur.
 * Les migrations E1 à E4 sont présentes et le contact de retrait fonctionne.
 * Le déploiement reste manuel et soumis à une vérification finale du QG.
 */
export const CONTRIBUTIONS_DEPOSIT_PUBLIC_READY = true as const;

/** Contrôles de mise en service à confirmer sur le site effectivement déployé. */
export const CONTRIBUTIONS_DEPOSIT_BLOCKERS = [
  { id: "netlify-release-check", authority: "QG / PO", detail: "Déploiement manuel et contrôle du secret formulaire, du nettoyage des uploads et du périmètre des hommages." },
] as const;

/** Clés de la notice Q6, conservées pour les contrôles de complétude. */
export { PRIVACY_KEYS as CONTRIBUTIONS_DEPOSIT_PROVISIONAL_KEYS } from "./contributions-privacy";
