# Commerce Stripe — hypothèses fournisseur à confirmer en recette mode test réel (10-C.1-B)

Tout C.1-B a été vérifié **sans aucun appel Stripe authentifié**, de deux façons :
- l'adaptateur réel, avec le SDK officiel et un `fetch` simulé ;
- un Stripe simulé, branché sur les vraies fonctions SQL d'une base jetable.

Les points ci-dessous (15 en 10-C.1-B, 18 depuis 10-C.1-B-R1) reposent sur la documentation publique ou sur les types du SDK 23.2.0. Ils doivent être **observés** lors d'une recette mode test réel (GO PO requis, aucun paiement réel).

| Id | Hypothèse | Ce qu'on suppose | Ce qu'il faut observer | Si elle est fausse |
|---|---|---|---|---|
| H-B5 | Date du paiement | Pour une **carte** (portefeuilles compris), `latest_charge.created` est l'instant de la confirmation du paiement (autorisation et capture synchrones). Aucune propriété documentée ne donne l'instant du succès. | Payer en mode test par carte, Apple Pay et Google Pay : `charge.created` ≈ moment du clic « Payer », et `status=succeeded`, `captured=true`. Par portefeuille, `payment_method_details.type` vaut-il bien `card` ? | Restreindre ou étendre la règle dans `normalize.ts:paymentConfirmedAt`. En cas de doute, date absente (prudent). |
| H-INV | Inventaire complet | `checkout.sessions.list` filtré par `created[gte/lte]`, paginé par `starting_after` jusqu'à `has_more=false`, renvoie **toutes** les sessions de la fenêtre, y compris expirées et payées. L'ordre n'est pas documenté. **10-C.1-B-R1 :** tant que H-INV n'est pas levée, une absence n'est **jamais** retenue en live (`HERITAGE_COMMERCE_ABSENCE_PROOF` vide). | Créer N sessions de test (N > 100), les lister par fenêtre et vérifier l'exhaustivité. Tester une session créée juste au bord de la fenêtre, une session créée pendant le parcours, et le délai d'apparition dans la liste (fenêtre arrêtée 5 min avant maintenant). | L'absence n'est pas prouvable par inventaire : les commandes incertaines restent bloquées, reprises et signalées (comportement live actuel). |
| H-IDEM | Idempotence | Même clé et mêmes paramètres → même session pendant au moins 24 h. Paramètres différents → erreur d'idempotence (classée ambiguë). | Rejouer une création avec la même clé. | Fenêtre de rejeu SQL (`replay_deadline` ≤ 20 h) à revoir. |
| H-EXP | `expires_at` | Échéance absolue de 30 min à 24 h ; la réponse renvoie la même valeur. | Créer une session ; comparer `expires_at`. | La vérification de cohérence rendrait toute création « incertaine » : c'est sûr, mais bloquant. |
| H-PM | Moyens de paiement | `allowed_payment_method_types: ["card"]` propose la carte et les portefeuilles compatibles (Apple Pay, Google Pay), sans Link ni moyen différé. | Ouvrir la page Checkout de test sur Safari, Chrome Android et un ordinateur. | Ajuster `create_params` dans une nouvelle migration. |
| H-WALLET | Domaines des portefeuilles | Checkout **hébergé** : aucun enregistrement de domaine HERITAGE n'est requis pour Apple Pay et Google Pay. | Vérifier l'affichage des portefeuilles. | Enregistrement de domaine (tableau de bord, GO PO). |
| H-ADAPT | Conversion de devise | `adaptive_pricing.enabled=false` garantit un paiement en EUR. | Ouvrir la page avec une carte et une localisation hors zone euro. | Toute devise différente fait échouer la vérification SQL : commande suspendue, rien n'est perdu. |
| H-DISC | Promotions | `discounts[].promotion_code` étendu donne `code` et `promotion.coupon`. Le coupon peut aussi être porté par `discounts[].coupon`. | Payer avec un code de test. | Ajuster `stripe-provider.ts:sessionOf`. |
| H-EVT | Événements | Le point de terminaison épinglé sur `2026-11-18.endive` émet les 13 événements suivis (dont `refund.failed`, `charge.dispute.funds_*`), avec `data.object` portant `id` et `object`. | Déclencher chaque événement en mode test. | Liste à ajuster (record_stripe_event_v1 + payment-sync). |
| H-ROLL | Rotation | Pendant un « roll », les deux signatures `v1` sont envoyées et l'ancien secret reste valable jusqu'à 7 jours. | Faire un roll en mode test. | Procédure de rotation à adapter (deux variables déjà prévues). |
| H-REFUND | Pagination des remboursements | `refunds.list(charge)` renvoie tous les remboursements d'une charge. 5 pages de 100 au plus par traitement. | Remboursement partiel puis total. | La reprise relira le reste (résultat `retry`). |
| H-DISPUTE | Mouvements de fonds | `disputes.retrieve` liste `balance_transactions` : montant négatif pour un retrait, positif pour une restitution. | Contestations de test (cartes dédiées). | Ajuster `normalizeDispute`. |
| H-KEY | Clé restreinte | Les droits listés dans `commerce-stripe-configuration.md` suffisent, sans écriture de remboursement. | Configurer la clé de test et faire un parcours complet. | Ajuster les droits, jamais au-delà de la lecture pour les remboursements. |
| H-URL | Adresse de paiement | `session.url` est en `https://checkout.stripe.com/…`. | Créer une session. | La vérification exige seulement https, pas le domaine. |
| H-STATUS | Cycle de vie des statuts (R4) | Remboursement : `pending` ⇄ `requires_action` → `succeeded` / `failed` / `canceled`, et `succeeded` → `failed`. Contestation : avertissement → `needs_response` → `under_review` → `won` / `lost`, puis `lost` → `appeal_*` → `won` / `lost`, et `prevented`. Fermeture transitive, car des états intermédiaires peuvent ne pas être observés. | Suivre un remboursement de test jusqu'à l'échec, et une contestation de test jusqu'à l'appel. | Une évolution réelle absente du graphe est refusée (`reread`), puis l'événement passe en intervention. Rien n'est perdu ; le graphe est à compléter par migration additive. La boucle `lost` ⇄ `appeal_*` rend certaines transitions impossibles à trancher sur le seul statut (acceptées). |
| H-NETLIFY | Durée d'une fonction planifiée (R2) | 30 s, non configurable, sur tous les plans. Valeur relevée par la mission VID (novembre 2026), **non reconfirmée** en 10-C.1-B-R1 : documentation Netlify injoignable depuis l'environnement de travail. | Relire la documentation Netlify au GO de la mise en service. | Ajuster `HERITAGE_COMMERCE_RECONCILE_BUDGET_SECONDS`, sans changement de code. |
| H-NETLIFY-SYNC | Durée des fonctions synchrones (webhook, création) | Le webhook fait au plus quelques appels de 20 s au plus chacun. Hors périmètre R2 ; limite Netlify des fonctions synchrones non vérifiée dans cette mission. | Relire la limite des fonctions synchrones et du Next.js Runtime de Netlify au GO. | Un webhook coupé par la plateforme n'est jamais « traité » : il est journalisé avant traitement, Stripe le renvoie, et le rapprochement le reprend. Réduire alors le délai par appel des chemins synchrones. |
| H-SDK | Annonce du SDK | Sous Claude Code (`CLAUDECODE`), le SDK 23.2.0 écrit une ligne `<claude-code-hint …>` sur stderr et détecte un « agent IA » pour son User-Agent. Absent en production Netlify. | Rien à faire en production ; constat de la recette locale. | — |

## Hors recette réelle : déjà couvert sans Stripe

Les cas suivants sont couverts par `scripts/db/commerce-contract.sh` (sections C1B-SQL et C1B-E2E) et par `lib/commerce/stripe/*.test.ts`.

**Signatures et événements**
- signatures valide, invalide, expirée, future ; corps altéré ; mauvais environnement ; rotation ;
- doublons, désordre, événement interrompu puis repris.

**Création de session**
- tarif incohérent ou indisponible ;
- créations concurrentes, réutilisation, rejeu identique, création ambiguë ;
- expiration concurrente d'un paiement.

**Paiements**
- paiement différé, en succès comme en échec ;
- paiement tardif ou sans commande ;
- paiement excédentaire, et remboursement de ce seul excédent.

**Remboursements et contestations**
- remboursements partiels, totaux et échoués ;
- contestations dans le désordre, statuts d'appel.

**Promotions et date de paiement**
- promotion expirée après le paiement ;
- date de paiement indisponible.

**Suppression de l'hommage**
- paiement concurrent d'une suppression ;
- création en vol pendant une fermeture ;
- aucun droit après une suppression définitive.

**Consolidation 10-C.1-B-R1**
- dernier contrôle avant remise d'URL sur la réutilisation (fermeture, conversion, paiement gagnant, expiration en échec) ;
- exécution coupée par son échéance, puis reprise ;
- pagination interrompue, curseur répété, inventaires contradictoires, objet tardif, session retrouvée expirée, absence live non retenue ;
- deux lectures concurrentes dont les réponses arrivent dans l'ordre inverse, et lecture récente rendant un état périmé.

Aucune hypothèse n'est levée par le simulateur.

**Effets et confidentialité**
- un remboursement ordinaire n'a aucun effet sur les droits ;
- aucun appel fournisseur interrupteurs fermés ;
- aucune fuite de secret ni de donnée personnelle.
