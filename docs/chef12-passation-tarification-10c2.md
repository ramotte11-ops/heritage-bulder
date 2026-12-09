# Passation Chef 12 — gestion du tarif (contrats 10-C.2)

Document prêt pour Codex. Il décrit **uniquement** les contrats serveur que
l'interface d'administration du Chef 12 doit appeler. Aucune UI n'est livrée
par 10-C.2 (STOP développement de l'interface administrative).

Module : `lib/admin/price-access.ts` (`server-only`). Référence technique :
`docs/commerce-tarification-10c2.md`.

## 1. Règles d'appel

1. Appeler ces fonctions **depuis une Server Action ou un Server Component**,
   jamais depuis le navigateur. Les Server Actions de Next.js vérifient
   l'en-tête `Origin` (protection CSRF native) ; ne pas ajouter de route GET
   qui mute.
2. Ne jamais transmettre au navigateur d'identifiant Stripe : les vues
   n'en contiennent aucun (`version` = `pv:<uuid>`).
3. `requestId` : un `crypto.randomUUID()` généré **par le serveur** au rendu
   du formulaire, renvoyé tel quel au submit. Rejouer le même `requestId`
   rend le même changement (double clic, retry réseau sans effet).
4. Montants : **entiers en centimes** (`12900` = 129,00 €). Convertir la
   saisie « 129,00 » en serveur ; refuser toute fraction de centime.
5. Afficher `message` (français métier, sans détail technique) ; brancher la
   logique sur `status` / `reason`, jamais sur le texte.
6. Après chaque mutation, relire par `readPriceChange(versionId)` : c'est la
   seule vérité (état, prochaine étape, historique).

## 2. Autorisations

| Exigence | Lecture | Mutation |
|---|---|---|
| Administrateur HERITAGE, AAL2, facteur vérifié, utilisateur relu en ligne | ✔ | ✔ |
| Capacité `commerce.price.manage` (`app_metadata.heritage_capabilities`) | ✔ | ✔ |
| Barrière de restauration Chef 11 levée | ✔ | ✔ |
| Second facteur récent (claim `amr` signé, ≤ 10 min) | — | ✔ |
| Réautorisation complète **en ligne** (même personne, même session, second facteur toujours récent) immédiatement avant **chaque** écriture du registre et **chaque** appel Stripe (10-C.2-R1) | — | ✔ |
| Compte non désactivé (`banned_until`) | ✔ | ✔ |
| `HERITAGE_COMMERCE_PRICING=enabled` + configuration complète | ✔ | ✔ |

`reauthentication_required` → afficher le défi MFA (`supabase.auth.mfa.challenge`
puis `verify`), rafraîchir la session, puis rejouer la même action (même
`requestId`).

**10-C.2-R1 — l'interface n'a rien à sécuriser elle-même.** Le serveur refait
l'autorisation complète avant chaque effet ; ne pas ajouter de contrôle
« de confort » dans la Server Action en pensant qu'il suffit, et ne pas
supposer qu'un `ok` à l'entrée vaut pour toute l'opération. Voir §11.

## 3. Type de résultat

```ts
type PriceAdminResult<T> =
  | { status: "ok"; data: T }
  | { status: "pending"; reason: string; message: string; data: AdminPriceVersionView | null;
      // 10-C.2-R1 : présent seulement si reason === "reauthorization_required"
      authorization?: "denied" | "recovery_locked" | "unavailable" | "reauthentication_required" | "not_configured" }
  | { status: "refused"; reason: string; message: string }
  | { status: "not_found"; message: string }
  | { status: "denied" | "recovery_locked" | "unavailable" | "reauthentication_required" | "not_configured"; message: string };
```

`AdminPriceVersionView` : `versionId`, `version` (`pv:<uuid>`), `amountMinor`,
`currency: "EUR"`, `taxIncluded: true`, `payment: "one_time"`, `state`,
`source` (`create` | `reuse` | `adopt`), `reusesVersionId`,
`previousVersionId`, `previousAmountMinor`, `createdAt`, `createdBy`,
`verifiedAt`, `activatedAt`, `activatedBy`, `retiredAt`, `closedAt`,
`failureCode`, `confirmation` (empreinte de 64 hex, seulement en `verified`).

## 4. Contrats

| Fonction | Signature | Effet | Stripe |
|---|---|---|---|
| `readActivePrice` | `() → {version, versionId, amountMinor, currency, activatedAt} \| null` | Lecture | Non |
| `listPriceVersions` | `(limit = 20 (1–50), cursor = null) → {items, nextCursor}` | Historique, plus récent d'abord | Non |
| `readPriceChange` | `(versionId) → {change, nextStep, history, historyTotal}` | Lecture d'un changement | Non |
| `inspectPricePointer` | `() → {status: coherent \| divergent \| no_active_price, amountMinor, pointerAmountMinor, issues}` | Cohérence registre ↔ Stripe | 1 lecture (pas pour une liste) |
| `preparePriceChange` | `({requestId, amountMinor})` | Prépare puis vérifie un **nouveau** prix | Création + relecture |
| `prepareReturnToVersion` | `({requestId, versionId, amountMinor})` | Retour à un montant passé = nouvelle version | Relecture |
| `prepareAdoptCurrent` | `({requestId})` | Amorçage : inscrire le prix désigné par Stripe | Relecture |
| `verifyPriceChange` | `(versionId)` | (Re)vérifier ; reprend une création incertaine | Selon l'état |
| `confirmPriceActivation` | `({versionId, confirmation})` | Confirmation explicite puis activation | Relecture, transfert, relecture |
| `resumePriceActivation` | `(versionId)` | Reprendre une activation interrompue | Transfert, relecture |
| `cancelPriceActivation` | `(versionId)` | Annuler une activation interrompue | Transfert inverse, relecture |
| `abandonPriceChange` | `({versionId, reason})` (`reason` : `[a-z0-9_]{1,64}`) | Clore un changement non activé | Non |

Mutations : `data = {outcome, change, issues}`.

## 5. Parcours de l'écran (à construire par le Chef 12)

1. **Tarif en vigueur** : `readActivePrice` + `listPriceVersions`.
2. **Nouveau montant** : formulaire (montant + `requestId` caché) →
   `preparePriceChange`. Résultat `ok` + `change.state = "verified"` → étape 3.
   `pending` → afficher `message` et un bouton « Relancer la vérification »
   (`verifyPriceChange`).
3. **Récapitulatif** : `readPriceChange` → « 119,00 € → 129,00 € TTC,
   paiement unique » + case « Je confirme » ; envoyer `change.confirmation`
   tel quel à `confirmPriceActivation`.
4. **Résultat** : `ok` + `outcome = "activated"` → relire et afficher. Si
   `pending` (`pointer_unknown`, `pointer_mismatch`) → boutons
   « Reprendre » (`resumePriceActivation`) / « Annuler » (`cancelPriceActivation`).
5. **Revenir à 119 €** : depuis l'historique, version `retired` →
   `prepareReturnToVersion({versionId, amountMinor: 11900, requestId})`, puis 3–4.

## 6. Prochaine étape (`nextStep`) → bouton

| `nextStep` | Bouton | Contrat |
|---|---|---|
| `create_at_provider`, `verify_at_provider`, `confirm_provider_result`, `reconcile_provider`, `verify_again` | Relancer la vérification | `verifyPriceChange` |
| `confirm_activation` | Confirmer le nouveau tarif | `confirmPriceActivation` |
| `resume_activation` | Reprendre l'activation / Annuler | `resumePriceActivation` / `cancelPriceActivation` |
| `none` | — | — |

## 7. Codes et messages

Tous les libellés sont dans `PRICE_ERROR_MESSAGES` ; `priceErrorMessage(code)`
couvre aussi `state_*` et tout code inconnu (→ message « indisponible »).

| Code | Quand |
|---|---|
| `invalid_request`, `invalid_amount` | Forme refusée avant toute écriture |
| `same_as_active` | Montant identique au tarif en vigueur |
| `change_in_progress` | Un autre changement est en vol (y compris d'un autre admin) |
| `reuse_not_eligible`, `reuse_mismatch` | Retour à une version jamais active / montant différent |
| `pointer_empty` | Amorçage sans prix désigné chez Stripe |
| `provider_unreachable` | Stripe injoignable : rien décidé |
| `verification_failed` | Prix Stripe non conforme |
| `confirmation_mismatch` | L'empreinte ne correspond plus (relire) |
| `verification_stale` | Vérification > 15 min |
| `active_changed` | Le tarif en vigueur a changé entre-temps |
| `pointer_refused`, `pointer_unknown`, `pointer_mismatch` | Transfert du pointeur refusé / inconnu / non relu |
| `pointer_not_restored` | Annulation non confirmée chez Stripe |
| `activation_in_progress` | Abandon impossible pendant une activation |
| `recovery_locked`, `reauthentication_required`, `not_configured`, `denied` | Blocages d'accès |
| `reauthorization_required` (statut `pending`, 10-C.2-R1) | Autorisation perdue **après** un premier effet de l'opération ; motif précis dans `authorization` ; message `reauthorization_required` (second facteur à refaire) ou `reauthorization_revoked` (droit, compte, session, serveur d'autorisation, restauration) |

## 8. Exemples

```ts
// Server Action (Chef 12)
"use server";
import { preparePriceChange, readPriceChange, confirmPriceActivation } from "@/lib/admin/price-access";

export async function prepareAction(form: FormData) {
  const amountMinor = Math.round(Number(String(form.get("amount")).replace(",", ".")) * 100);
  return preparePriceChange({ requestId: String(form.get("requestId")), amountMinor });
}
// → { status: "ok", data: { outcome: "verified", change: { amountMinor: 12900, previousAmountMinor: 11900,
//      state: "verified", confirmation: "3f…(64)", … }, issues: [] } }

export async function confirmAction(versionId: string, confirmation: string) {
  return confirmPriceActivation({ versionId, confirmation });
}
// → { status: "ok", data: { outcome: "activated", change: { state: "active", … } } }
// ou { status: "pending", reason: "pointer_unknown", message: "Le résultat chez Stripe…", data: {…} }
```

(Une conversion `Number` doit être bornée et validée ; l'exemple montre la
forme des appels, pas la validation de saisie.)

## 9. Cas de reprise

| Situation | Ce que voit l'écran | Action |
|---|---|---|
| Fermeture de l'onglet pendant la préparation | `readPriceChange` : `provider_pending` / `provider_unknown` | Relancer la vérification |
| Double clic sur « Préparer » | Même `requestId` → le **même** changement (même `versionId`), jamais un second | Rien |
| Deux administrateurs en même temps | Le second reçoit `change_in_progress` | Ouvrir le changement en cours |
| Coupure pendant l'activation | `activating`, `nextStep: resume_activation` | Reprendre ou annuler |
| Réauthentification expirée en cours de parcours | `reauthentication_required` | MFA puis même action |
| Autorisation perdue au milieu d'une opération (10-C.2-R1) | `pending`, `reason: "reauthorization_required"`, `authorization`, `data` = changement tel qu'il est resté | Rétablir l'autorisation (MFA si `reauthentication_required`), puis l'action de `nextStep` relu par `readPriceChange` |
| Restauration de la base | `inspectPricePointer` : `divergent` ; le paiement est indisponible | Décision : adopter (`prepareAdoptCurrent`) ou réactiver |

## 10. Matrice action admin → contrat → protection → résultat

| Action admin | Contrat | Protections | Résultat attendu |
|---|---|---|---|
| Voir le tarif | `readActivePrice` | Capacité, AAL2, barrière Chef 11 | Montant actif, aucun appel Stripe |
| Voir l'historique | `listPriceVersions` | idem | Versions paginées, anciennes lisibles |
| Voir un changement | `readPriceChange` | idem | État, prochaine étape, empreinte, transitions |
| Contrôler Stripe | `inspectPricePointer` | idem | coherent / divergent / no_active_price |
| Préparer 129 € | `preparePriceChange` | + MFA récente, réauthorisation, idempotence `requestId`, 1 changement en vol (index), entier EUR | `verified` ; 119 € reste en vigueur |
| Revenir à 119 € | `prepareReturnToVersion` | idem + version jamais active refusée, montant identique exigé | Nouvelle version `reuse`, ancienne intacte |
| Amorcer | `prepareAdoptCurrent` | idem + montant lu chez Stripe, jamais saisi | Version `adopt` `verified` |
| Relancer la vérification | `verifyPriceChange` | idem + même clé d'idempotence, fenêtre 20 h | `verified` / `failed` / `pending` |
| Confirmer | `confirmPriceActivation` | idem + empreinte exacte, vérification < 15 min, tarif remplacé inchangé, relecture Stripe juste avant | `active` ; nouvelles commandes au nouveau tarif ; commandes existantes intactes |
| Reprendre | `resumePriceActivation` | idem + pointeur relu avant d'activer | `active` ou `pending` |
| Annuler l'activation | `cancelPriceActivation` | idem + pointeur restauré **et relu** | Retour à `verified` ; ancien tarif en vigueur |
| Abandonner | `abandonPriceChange` | idem + refusé pendant `activating` | `abandoned`, conservé dans l'historique |

## 11. 10-C.2-R1 — autorisation perdue au milieu d'une opération

Signatures **inchangées** (mêmes entrées, même `PriceAdminResult`). Un seul
ajout : le champ optionnel `authorization` des résultats `pending` de motif
`reauthorization_required`, et deux messages.

Ce que fait le serveur, pour chaque mutation : contrôle complet à l'entrée,
puis, **juste avant chaque effet** (écriture du registre, création ou
désignation chez Stripe, lecture Stripe préalable à une adoption), une
nouvelle autorisation complète relue en ligne : session, JWT, AAL2,
utilisateur Supabase relu, compte non désactivé, administrateur avec facteur,
capacité `commerce.price.manage`, barrière de restauration, second facteur
récent, **même personne et même session** qu'au départ. Aucune décision
n'est mémorisée d'un effet à l'autre.

| L'autorisation tombe… | Résultat rendu | État durable | Reprise |
|---|---|---|---|
| avant tout effet | refus simple (`denied`, `reauthentication_required`, `recovery_locked`, `unavailable`) | inchangé | même action, une fois autorisé |
| après la préparation, avant Stripe | `pending` / `reauthorization_required` | `prepared` | `verifyPriceChange` |
| pendant la création Stripe (réponse perdue ou non) | idem | `provider_pending` (intention durable, même clé d'idempotence) | `verifyPriceChange` : rejoue la **même** création, un seul prix |
| pendant une observation Stripe | refus simple si rien n'a été écrit dans l'opération | inchangé | `verifyPriceChange` |
| pendant le transfert du pointeur | `pending` / `reauthorization_required` | `activating` ; **l'achat est fermé** tant que l'activation n'est pas prouvée | `resumePriceActivation` ou `cancelPriceActivation` |
| pendant un retour arrière | idem | `activating` | `cancelPriceActivation` |

Règles d'écran :

1. `authorization: "reauthentication_required"` → défi MFA, puis relire
   `readPriceChange` et proposer l'action de `nextStep`. Ne **jamais** rejouer
   aveuglément l'action initiale si `data` montre un autre état.
2. Autre `authorization` → afficher `message` ; la reprise sera faite par un
   administrateur autorisé (le même ou un autre : l'état est en base, pas
   dans la session).
3. Ne jamais afficher « tarif activé » sur un `pending` : l'activation n'est
   déclarée qu'après relecture du pointeur Stripe et inscription en base.

Limite assumée : un appel déjà parti chez Stripe quand l'autorisation tombe va
à son terme (on ne rappelle pas une requête réseau) ; l'opération s'arrête à la
frontière suivante. Aucune atomicité n'est promise entre Supabase Auth,
PostgreSQL et Stripe : la cohérence vient des états durables et de la reprise.

## 12. 10-C.2-R2 — réautorisation avant chaque requête HTTP Stripe

Signatures des contrats **inchangées**. Aucun nouveau code ni message.

* Ce qui change côté serveur : le contrôle complet du §11 est désormais refait
  **avant chaque requête HTTP réellement émise** vers Stripe (une recherche
  par clé = deux requêtes = deux contrôles ; un renvoi automatique du SDK
  après connexion fermée = un contrôle de plus). Le client Stripe de la
  gestion du tarif refuse toute requête hors d'une opération autorisée.
* `inspectPricePointer` : chaque lecture Stripe revérifie l'autorisation de
  lecture (même personne, même session ; pas de second facteur récent
  exigé). Si elle tombe : refus simple (`denied`, `recovery_locked`,
  `unavailable`…), rien n'est lu.
* Une recherche Stripe incomplète (page tronquée, seconde lecture en échec)
  rend `pending` / `provider_unreachable` : rien n'est décidé, l'état reste
  `provider_unknown`, `verifyPriceChange` reprend. Jamais « prix absent ».
* Tableau §11 : une ligne de plus.

| L'autorisation tombe… | Résultat rendu | État durable | Reprise |
|---|---|---|---|
| entre deux requêtes d'une même lecture Stripe | `pending` / `reauthorization_required` si une écriture a été engagée, sinon refus simple | inchangé (`provider_unknown`, `provider_pending`, `activating`…) ; aucune conclusion d'absence | `verifyPriceChange` / `resumePriceActivation` |

Tests à rejouer (aucun banc à reconstruire, aucun réseau) :

```bash
npx vitest run lib/commerce/pricing/frontiere-transport.codex.test.ts lib/commerce/pricing/price-manager.transport.test.ts lib/admin/price-access.test.ts
```

