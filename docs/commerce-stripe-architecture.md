# Commerce Stripe — architecture et contrats (10-C.1-B)

Mission 10-C.1-B, « Connexion Stripe et orchestration sécurisée des paiements ».
Ce document décrit la couche applicative posée sur les fondations SQL 10-C.1-A / R1.
Ces fondations sont le **contrat** : aucune règle commerciale n'est réécrite côté
application.

Vision commerciale tenue :
- 119 € TTC, paiement unique, sans abonnement, Checkout hébergé ;
- le même hommage est converti, sans publication automatique ni résurrection ;
- aucun remboursement automatique, aucun cadeau accordé par le moteur Stripe ;
- promotions et affiliation possibles dès l'ouverture.

## Modules (`lib/commerce/stripe/`, tous SERVER ONLY)

| Module | Rôle |
|---|---|
| `provider.ts` | Interface `PaymentProvider`, types normalisés, `PaymentProviderError` (definitive / temporary / ambiguous), liste blanche des paramètres de création. |
| `stripe-provider.ts` | Adaptateur **réel** : SDK officiel `stripe` 23.2.0 épinglé, version d'API `2026-11-18.endive` imposée (refus au démarrage si le SDK change de version), `maxNetworkRetries: 0`, délai de 20 s, télémétrie coupée. Classification des erreurs. Lecture seule, sauf la création et l'expiration de sessions. |
| `fake-provider.ts` | Adaptateur **simulé** (Stripe en mémoire) : idempotence, expiration, inventaire paginé, pannes injectables avant ou après exécution, actions « en vol ». |
| `normalize.ts` | Normalisation stricte vers les charges SQL. Montant **encaissé** retenu. Date de paiement B5. |
| `commerce-repository.ts` | Appels aux fonctions SQL par le client service_role, une transaction par appel. |
| `config.ts` | Lecture de l'environnement : fermé par défaut, noms invalides signalés, valeurs jamais journalisées. |
| `checkout-service.ts` | B2 — création et réutilisation des sessions. |
| `webhook.ts` + `app/api/stripe/webhook/route.ts` | B3 — réception signée. |
| `payment-sync.ts` | B4 — traitement **unique** : relecture chez Stripe, normalisation, application SQL. |
| `reconcile.ts` | B6 — rapprochement borné. |
| `runtime.ts` | Point d'assemblage unique ; rien n'est construit tant qu'un interrupteur n'est pas `enabled`. |

## Fonctions Stripe utilisées

| Opération | Appel Stripe |
|---|---|
| Lire un tarif | `prices.retrieve(id, expand product)` ou `prices.list(lookup_keys, active, limit 2)`. Exactement un tarif est exigé. |
| Créer une session | `checkout.sessions.create(create_params conservés, { idempotencyKey })` |
| Lire une session | `checkout.sessions.retrieve(id, expand line_items, payment_intent.latest_charge, discounts.promotion_code)` |
| Expirer une session | `checkout.sessions.expire(id)` |
| Inventaire | `checkout.sessions.list(created gte/lte, limit 100, starting_after)` |
| Paiement | `paymentIntents.retrieve(id, expand latest_charge)` |
| Remboursements | `refunds.retrieve(id)`, `refunds.list(charge, starting_after)`. **Aucune écriture.** |
| Contestations | `disputes.retrieve(id)` (mouvements lus sur `balance_transactions`) |

Aucune création ni modification de tarif, de coupon, de produit ou de remboursement.

## Erreurs

| Catégorie | Cas | Conséquence |
|---|---|---|
| `ambiguous` | Réseau, absence de statut, 5xx, clé d'idempotence réutilisée avec d'autres paramètres | La commande devient **incertaine** (`unknown`), toujours bloquante. Jamais un échec. |
| `temporary` | 429, 409 (requête idempotente en cours), `Stripe-Should-Retry: true`, budget épuisé | À reprendre, rien n'est conclu. |
| `definitive` | Autres 4xx, authentification, permission | Échec prouvé **seulement** au premier appel de création. |

Le message d'origine du SDK, qui peut citer des paramètres, n'est jamais propagé.

## B2 — création

1. Le tarif est relu chez Stripe **avant toute écriture** et vérifié : identifiant, actif, produit actif et attendu, `one_time`, `per_unit`, EUR, montant attendu (11 900 par défaut, réglable côté serveur), taxes incluses, `livemode`.
2. `begin_checkout_order_v1` (SQL) décide :
   - propriété de l'hommage, environnement, éligibilité, adresse vérifiée ;
   - intention de suppression, tentative déjà engagée, incident bloquant.
3. Création avec **exactement** les `create_params` et la clé d'idempotence stockés. L'échéance absolue n'est jamais recalculée. C.1-B ajoute deux paramètres :
   - `allowed_payment_method_types: ["card"]` : la carte, portefeuilles compatibles compris ;
   - `adaptive_pricing.enabled: false` : aucune conversion de devise.
4. La réponse doit être cohérente : même commande, même mode, même échéance, URL https, identifiant `cs_`. Sinon la commande devient incertaine.
5. `record_checkout_session_v1`, puis `commerce_checkout_offerable_v1` : l'adresse remise est celle que la base confirme. Une session devenue non proposable est expirée chez Stripe (CI-11-01).
6. Au plus deux tours : une session ouverte périmée est d'abord expirée, puis relue.

## B3 — webhook

- Corps brut ; taille au plus 512 Kio.
- Signature vérifiée par le SDK (`v1`, HMAC-SHA256). Tolérance de 300 s **dans les deux sens** : le SDK ne borne que le passé, le futur est refusé en amont.
- Rotation : secret courant, puis l'ancien.
- `livemode` doit correspondre à l'environnement.
- Journal durable `record_stripe_event_v1` avant tout traitement. Seuls l'identifiant, le type, l'objet visé et les dates sont conservés : jamais le corps, jamais de donnée personnelle.
- Revendication avec bail (`claim_stripe_event_v1`, 120 s), traitement, clôture (`finish_stripe_event_v1`).
- Réponses :

| Code | Cas |
|---|---|
| 200 | Traité, ignoré, doublon, ou détenu par un autre exécutant |
| 500 | Différé, réessayable, ou base indisponible : jamais marqué traité |
| 400 / 401 / 413 / 503 | Sans détail |

Événements suivis (version d'API `2026-11-18.endive`) :
- `checkout.session.completed`, `.expired`, `.async_payment_succeeded`, `.async_payment_failed` ;
- `refund.created`, `.updated`, `.failed` (ajout C.1-B) ;
- `charge.refunded` ;
- `charge.dispute.created`, `.updated`, `.closed`, `.funds_withdrawn`, `.funds_reinstated`.

## B4 — traitement unifié

Le webhook, le futur retour navigateur et le rapprochement ne transmettent qu'un **identifiant**. L'objet est toujours relu chez Stripe, puis appliqué par le SQL :
- `apply_checkout_session_v1`, `record_commerce_refund_v1`, `record_commerce_dispute_v1` ;
- point unique d'attribution des droits : `commerce_decide_grant_v1`.

Règles :
- Une session « payée » dont le PaymentIntent relu n'est pas `succeeded` est incohérente : nouvelle tentative.
- Montant et devise sont ceux **réellement encaissés** (`amount_received`). Un écart fait échouer la vérification SQL : la commande est suspendue, rien n'est perdu.
- Un échec de paiement différé se lit sur l'objet, jamais sur le type d'événement.
- Les paiements orphelins et excédentaires sont inscrits par R1. Les remboursements et contestations sont rattachés au paiement par son PaymentIntent. Un remboursement reçu avant son paiement est différé, puis rattaché.

## B5 — date du paiement

`payment_confirmed_at` vaut `latest_charge.created` **seulement** si toutes ces conditions sont réunies :
- la charge est `succeeded`, `paid` et `captured` ;
- le moyen de paiement est `card` ;
- la devise est celle du paiement.

Dans tous les autres cas, la date est **absente**, et le SQL applique son comportement prudent : promotion évaluée à la date de traitement, droits suspendus si elle n'est plus valable.

Ne sont jamais utilisées comme date de paiement : la création de la session, celle du PaymentIntent, une date HERITAGE.

Le plafond de 50 % reste une garde technique provisoire. Aucun taux de commission n'est posé. Hypothèse **H-B5** : voir `commerce-stripe-hypotheses-recette.md`.

## B6 — rapprochement

`scheduledCommerceReconcile` ne lance `runCommerceReconcile` que sur `HERITAGE_COMMERCE_RECONCILE=enabled` et avec sa configuration complète. Depuis 10-C, la fonction Netlify `commerce-reconcile` la raccorde toutes les cinq minutes, seulement sur un déploiement publié de contexte production configuré en `test` ou `live`.

Bornes par défaut :
- 20 commandes, 20 événements et 10 orphelins par passage ;
- 10 pages d'inventaire par commande ;
- **120 appels fournisseur au total** : au-delà, tout appel échoue en `temporary`.

Aucun appel fournisseur sous verrou PostgreSQL : chaque fonction SQL est sa propre transaction, et les baux sont posés par report de date (`next_reconcile_at`, `next_check_at`, `lease_until`).

| État de la commande | Traitement |
|---|---|
| `creating` périmée | Passe à `unknown` (jamais à « échec »). |
| `unknown`, fenêtre de rejeu ouverte | Rejeu **identique** (même clé, mêmes paramètres). L'issue d'un rejeu ne prouve rien. |
| `unknown`, fenêtre fermée | Inventaire de [création − 6 min, maintenant], une fois la fenêtre close après la dernière tentative (marge SQL de 5 min + 1 min). Absence prouvée seulement si l'inventaire est **complet** (`has_more = false`) et sans correspondance. Correspondance trouvée : chaque session est appliquée. Incomplet, interrompu, en erreur ou budget épuisé : `insufficient_proof`, la commande reste bloquée. Au-delà d'un jour après l'échéance, un incident `creation_unresolved` est ouvert. |
| `open` + `must_expire` | Expiration, puis relecture. La relecture tranche : une session déjà payée gagne. |
| `processing` | Relecture. |

Les événements en `received`, `deferred` ou `retry` échus, ou dont le bail a expiré, sont repris. Les orphelins sont relus avec une attente croissante plafonnée à 6 h.

## Migration additive `20261210094000_chef10_c1b_stripe_adapter_contract.sql`

Les quatre migrations acceptées ne sont pas modifiées. Ajouts ciblés :

1. **Statuts d'appel des contestations** : `appeal_needs_response` et `appeal_under_review`, apparus avec cette version d'API, comptés comme contestation ouverte.
2. **`refund.failed`** ajouté aux types suivis.
3. **`create_params`** : `allowed_payment_method_types` (carte) et `adaptive_pricing` désactivé. `payment_method_types` est retiré de Checkout dans cette version d'API.
4. **`commerce_checkout_offerable_v1`** : point d'adaptation unique de CI-11-01.
5. **Orphelins** : `next_check_at` et `check_attempts` sur `commerce_payments`, et `claim_commerce_orphan_payments_v1` (SKIP LOCKED, borné).

Ordre des verrous I1 inchangé. Droits : service_role seulement, SECURITY DEFINER, `search_path` vide.

## Consolidation 10-C.1-B-R1

### R1 — dernier contrôle avant toute remise d'URL

`checkout-service.ts:offer()` est désormais le **seul** chemin qui remet une URL à la famille, que la session vienne d'être créée ou qu'elle soit **réutilisée** (`reuse`).

L'URL remise est celle que `commerce_checkout_offerable_v1` confirme à cet instant, jamais celle de la décision SQL initiale. Une session qui n'est plus proposable est traitée ainsi :
- pas d'URL ;
- `readOrderTimeline` donne l'identifiant de la session ;
- expiration chez Stripe ;
- **relecture**.

Si le paiement a gagné la course, Stripe refuse l'expiration et la relecture applique l'encaissement selon le contrat : `refused_deleted` et P1, ou `held`. Un échec d'expiration n'efface rien : la commande reste ouverte, et le rapprochement l'expire ensuite (`must_expire`).

La fenêtre entre ce contrôle et un paiement chez Stripe ne peut pas être supprimée. Les paiements tardifs restent traités par B4 et B6.

### R2 — budget de durée du rapprochement

Deux budgets se complètent :

| Budget | Valeur | Rôle |
|---|---|---|
| Appels | 120 | Nombre total d'appels Stripe par exécution |
| Durée globale | 11 s au plus, réglable à partir de 5 s (`HERITAGE_COMMERCE_RECONCILE_BUDGET_SECONDS`) | Appel planifié coupé par Netlify à 15 s, H-NETLIFY |
| Réserve finale | 2,5 s | Jamais entamée par une opération nouvelle : laisse finir les écritures en cours |
| Délai par appel | au plus 6 s, et au plus le temps restant hors réserve | Transmis au SDK (`timeout` par requête, annulation réelle par `AbortSignal`) et imposé aussi par une course |
| Plancher de départ | 1,5 s | En deçà, aucun appel ni aucune opération n'est commencé |

Aucune opération nouvelle n'est commencée après l'échéance : commande, événement, orphelin, page d'inventaire, appel.

Une opération interrompue n'est jamais classée définitivement :
- un appel coupé est classé `ambiguous` (il a pu s'exécuter chez Stripe) ;
- un événement est clos en `retry` ;
- un inventaire est incomplet.

Les éléments revendiqués mais non traités sont repris à l'expiration de leur bail :
- événements : durée de l'exécution + 30 s ;
- commandes : `next_reconcile_at` ;
- orphelins : `next_check_at`.

Le bilan indique `stoppedBy` : `time_budget`, `call_budget` ou rien. Aucune tâche planifiée n'est créée.

### R3 — preuve d'absence

Quatre conditions distinctes, toutes requises :

1. **Couverture de la fenêtre** : [création − 6 min, maintenant − 5 min]. Les 5 dernières minutes ne sont jamais lues (délai d'indexation). La fenêtre doit être close au moins 6 min après la dernière tentative.
2. **Exhaustivité technique du parcours** : jusqu'à `has_more = false`. Le parcours est incomplet dès qu'apparaît l'un de ces faits : erreur, budget, page vide annonçant une suite, curseur répété, objet en double, objet hors fenêtre ou de l'autre mode, limite de pages.
3. **Cohérence** : un **second parcours** complet doit rendre exactement le même ensemble. Sinon l'inventaire est contradictoire (objet apparu ou disparu).
4. **Garantie fournisseur** : Stripe ne documente ni l'ordre ni l'exhaustivité de `checkout.sessions.list` par fenêtre de création (H-INV). Tant qu'elle n'est pas levée, une absence en **live** n'est jamais soumise comme complète. La commande reste bloquée, reprise, et signalée : incident `creation_unresolved` après un jour. En **test**, sans argent réel, l'absence cohérente est retenue. `HERITAGE_COMMERCE_ABSENCE_PROOF=trusted` ne s'active que sur GO PO.

Toute session de la commande trouvée par l'un ou l'autre parcours, même expirée, est appliquée, et il n'y a alors jamais de preuve d'absence.

### R4 — observations financières désordonnées

`observed_at` n'est **pas** une date Stripe : aucune n'est fournie pour un changement de statut. C'est l'instant où HERITAGE **émet** la lecture, une borne inférieure de l'état lu ; il était auparavant pris à l'arrivée de la réponse.

Le contrat SQL est explicite (migration `20261210095000_chef10_c1b_r1_financial_observations.sql`) :
- une observation **plus ancienne** que l'état connu n'écrase rien. Elle reste un fait du journal, une seule fois ;
- une observation plus récente ne change le statut que par une **évolution légitime** (`commerce_financial_transition_ok_v1`, fermeture transitive du cycle de vie, H-STATUS). Sinon : `reread`, rien n'est écrit, l'application relit plus tard. L'événement passe en `retry`, puis en `intervention` au-delà du nombre d'essais ;
- un montant changé : `reread` ;
- une date future est refusée.

Conséquences :
- **pas de double comptabilisation** : le journal est unique par objet et statut, et le recalcul est inchangé ;
- **décisions d'administration protégées** : les états qu'elles lisent ne régressent plus.

## Consolidation interchantiers 10-C.1-I

- **Candidat combiné** : `main` 0da0dba (Chefs 11 et 12) fusionné localement avec le commerce 10-C.1-B-R1 (b35a2c1), par un commit de fusion (`--no-ff`). Les historiques réceptionnés ne sont pas réécrits.
- **Fermeture du Chef 11** : la préparation durable (`prepare_memorial_deletion_v2`) pose `permanently_deleted_at`. Dès cet état B, le commerce applique donc le contrat « hommage supprimé » : aucun droit, aucune URL, aucun rejeu, et un remboursement signalé à la PO, jamais automatique. Aucune fonction SQL n'a été modifiée et aucune migration n'a été ajoutée (voir `commerce-stripe-ci-11-01.md`).
- **Restauration** : `scheduledCommerceReconcile` renvoie `recovery_locked` tant que le trafic n'est pas rouvert par la libération signée (`heritageTrafficAllowed`, Chef 11), comme `media-sweep`. Le webhook est déjà couvert par `proxy.ts`, qui répond 503 ; Stripe réessaie.
- **Ordre des verrous** : le registre du Chef 11 est pris avant l'hommage, et le commerce ne le prend jamais. Un contrôle statique et deux courses réelles le vérifient (section C1I).

## Consolidation finale 10-C.1-I-R1

- **Candidat final** : candidat 10-C.1-I (6b0625a) fusionné localement avec le correctif Chef 11 11-E.3-D (427753b, Codex), par un commit de fusion (`--no-ff`). Les historiques réceptionnés ne sont pas réécrits.
- **Correctif** : la migration `20261210100000_chef11_11e3d_cleanup_execute_grants.sql` rend à `service_role` le droit EXECUTE sur les deux fonctions de nettoyage (F-I-01, F-I-02), et seulement à lui. Elle est conservée à l'identique.
- **Recette commerce** : la purge de C.9 / C.10 est désormais réclamée et clôturée sous `service_role` ; le contournement superutilisateur est retiré. Aucun code applicatif commerce n'est modifié.
