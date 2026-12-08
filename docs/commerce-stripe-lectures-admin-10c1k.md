# Commerce Stripe — contrats de lecture administrative (10-C.1-K)

Chef 10 → Chef 12. Fondations **serveur** des écrans d'administration du
commerce : aucune interface, aucune écriture, aucun appel Stripe, aucun second
moteur. Ce document est le contrat ; il suffit pour développer les écrans.

- Migration : `supabase/migrations/20261212090000_chef10_c1k_admin_commerce_reads.sql`
  (additive ; **non appliquée** à une base officielle).
- Couche serveur TypeScript : `lib/commerce/admin/admin-reads.ts`,
  `lib/commerce/admin/runtime.ts` (`commerceAdminReadsRuntime()`).
- Recette : section `C1K` de `scripts/db/commerce-contract.sh` (PostgreSQL),
  `lib/commerce/admin/admin-reads.test.ts` (Vitest).

Toutes les données de ce document sont **fictives**.

---

## 1. Conditions de sécurité (à appliquer par le Chef 12)

`service_role` n'est **pas** une autorisation métier. Les six fonctions SQL ne
sont exécutables que par `service_role` (ni `PUBLIC`, ni `anon`, ni
`authenticated`, aucune option d'octroi) : elles ne vérifient **pas** qui est
l'administrateur. Avant tout appel, le serveur du Chef 12 DOIT :

1. authentifier l'administrateur (session serveur, jamais un jeton du navigateur) ;
2. exiger la MFA ;
3. vérifier que la session est valide et non révoquée ;
4. vérifier la capacité **`commerce.read`** (autorisation serveur, refus par défaut) ;
5. construire alors un `CommerceAdminContext` :
   `{ adminAuthUserId: "<uuid>", capabilities: ["commerce.read", …] }`.

La couche TypeScript refuse (`denied`) **avant toute base** si le contexte est
absent, si l'identifiant n'est pas un UUID ou si la capacité manque.

Règles complémentaires :

- **Aucun accès direct** du navigateur aux tables ni aux fonctions : appel
  depuis du code serveur seulement (Server Component, Server Action, route
  serveur). Les modules `lib/commerce/admin/*` sont dans la liste des modules
  serveur du test `server-only-boundary`.
- **Environnement** : jamais fourni par le navigateur. Il vient de
  `HERITAGE_COMMERCE_ENVIRONMENT` (test | live) ; la base refuse toute autre
  valeur que celle qu'elle déclare (`HC403`). Une base test ne lit jamais live.
- **Barrière de restauration** (Chef 11) : tant qu'une restauration n'est pas
  libérée (`heritageTrafficAllowed()` faux), la réponse est `recovery_locked`
  et rien n'est lu.
- **Aucune route publique d'administration**. Aucune exposition financière
  réelle avant la qualification conjointe Chef 10 / Chef 12 / PO.
- **Aucune exposition aux familles** : ces lectures ne servent qu'à
  l'administration.
- Aucune donnée personnelle n'est renvoyée : ni e-mail, ni nom, ni
  identifiant de propriétaire, ni contenu d'hommage. Les identifiants Stripe
  (`pi_…`, `cs_…`, `re_…`, `du_…`, `price_…`, `prod_…`) sont des références
  techniques destinées au rapprochement dans le tableau de bord Stripe.
- Jamais renvoyés : clé d'idempotence, paramètres de création, URL de
  paiement, preuve d'absence, clé d'idempotence d'incident (`subject_ref`),
  identité du décideur, contenu d'événement Stripe, secret.

## 2. Règles communes

| Règle | Valeur |
| --- | --- |
| Période | `[from, to[`, obligatoire, `from < to`, au plus **8784 heures** (366 jours, en heures : indépendant du fuseau). |
| Format des dates | ISO 8601 **avec fuseau** (`2026-12-01T00:00:00Z`, `…+01:00`). Réponses en ISO avec décalage. |
| Page | `limit` de 1 à 100 (défaut 50). |
| Tri | stable : date décroissante, puis identifiant décroissant. |
| Curseur | `next_cursor` de la réponse, rendu tel quel ; `null` = dernière page. Moitié de curseur refusée. |
| Recherche | identifiant **exact** seulement (voir chaque contrat). Aucune recherche libre. Casse indifférente pour les références `CMD-`, `PAY-`, `INC-`. |
| Montants | entiers en **centimes** (`*_cents`), toujours avec **leur** devise (`eur`, `usd`… en minuscules). Jamais convertis, jamais additionnés entre devises. |
| Écriture | aucune : fonctions `STABLE`, recette « sans écriture ». |
| Références d'administration | `CMD-`, `PAY-`, `INC-` + 12 premiers chiffres hexadécimaux de l'UUID, majuscules. L'UUID reste la clé. |

### Réponse de la couche TypeScript

```ts
type AdminReadResult<T> =
  | { status: "ok"; data: T }            // data = réponse SQL telle quelle
  | { status: "not_found" }              // fiche commande inconnue
  | { status: "denied" }                 // contexte ou capacité manquants
  | { status: "recovery_locked" }        // restauration non libérée
  | { status: "invalid"; field: string } // paramètre refusé (period, period_too_long, limit, cursor, search, <filtre>, orderId, parameters)
  | { status: "unavailable" };           // erreur de base : aucun message transmis
```

### Erreurs SQL

| Code | Sens |
| --- | --- |
| `22023` | paramètre invalide (`commerce admin read: invalid period`, `period too long`, `invalid limit`, `invalid cursor`, `invalid search`, `invalid <filtre>`, `invalid order`). Le message ne contient jamais la valeur reçue. |
| `HC403` | environnement non configuré ou différent de celui de la base. |
| `42501` | rôle non autorisé (`permission denied`). |

---

## 3. Contrat A — agrégats d'une période

`read_commerce_admin_summary_v1(p_environment text, p_from timestamptz, p_to timestamptz) → jsonb`
TypeScript : `reads.summary(ctx, { from, to })`.

Chaque fait est compté **une fois**, à **sa date d'inscription en base** :

| Bloc | Source | Date retenue |
| --- | --- | --- |
| `orders` | `commerce_orders` (une ligne par tentative d'achat) | `created_at` |
| `money[].payments_confirmed`, `collected_gross_cents`, `by_role` | `commerce_payments` (un encaissement **vérifié chez Stripe**, quel que soit son rôle) | `recorded_at` |
| `money[].refunds_*`, `disputes_*` | `commerce_financial_objects` (un objet Stripe, à son **état courant**) | `created_at` = première observation |
| `incidents` | `commerce_incidents` | `created_at` |

Jamais les lignes du journal (`commerce_ledger_entries`), qui gardent plusieurs
faits par objet : les compter serait un double comptage.

### Définitions exactes

| Champ | Définition |
| --- | --- |
| `orders.created` | commandes créées dans la période. |
| `orders.payment_open_or_pending` | état de paiement `creating`, `unknown` ou `open` (aucun paiement constaté). |
| `orders.processing` | `processing` : paiement différé en cours chez Stripe. **Pas un encaissement.** |
| `orders.paid` | `paid` : un paiement a été confirmé pour la commande. |
| `orders.no_charge` | `no_charge` : session close sans montant dû. |
| `orders.not_completed` | `failed`, `expired`, `create_failed`. |
| `orders.granted` / `held` / `refused` | axe des droits : Premium accordé ; suspendu (arbitrage) ; refusé (`refused_deleted`, `refused_duplicate`, `refused_mismatch`). |
| `money[]` | une entrée **par devise**, triée par devise. |
| `payments_confirmed` | nombre d'encaissements vérifiés. |
| `collected_gross_cents` | somme des montants encaissés, **brute** : ni remboursements, ni contestations, ni frais déduits. **Jamais un bénéfice ni un chiffre d'affaires net.** |
| `by_role.primary` | achat légitime d'une commande. |
| `by_role.excess` | encaissement de trop pour une commande (autre session). À rembourser selon l'incident. |
| `by_role.orphan` | encaissement sans commande identifiée. |
| `refunds_succeeded` | remboursements à l'état `succeeded` (acquis). |
| `refunds_pending` | `pending` ou `requires_action`. |
| `refunds_failed_or_canceled` | nombre seulement. |
| `disputes_open` | `warning_needs_response`, `warning_under_review`, `needs_response`, `under_review`, `appeal_needs_response`, `appeal_under_review`. Montant **contesté**, pas perdu. |
| `disputes_lost` | `lost`. |
| `disputes_closed_without_loss` | `won`, `prevented`, `warning_closed` (nombre). |
| `incidents.created` / `open` / `open_by_priority` / `blocking_open` / `closed` | incidents créés dans la période ; ouverts = `open` ou `awaiting_po` ; bloquants = bloquent un nouvel achat ; clos = `resolved` ou `dismissed`. |
| `open_incidents_all_periods` | **instantané**, toutes périodes : incidents actuellement ouverts. |

Cas particuliers :

- une commande n'est **jamais** présentée comme encaissée : l'argent ne vient
  que de `commerce_payments` ;
- plusieurs encaissements pour une commande : chacun est compté (rôles
  distincts) ;
- remboursement partiel : son montant seul ; le reste de l'encaissement reste
  dans `collected_gross_cents` ;
- un remboursement d'une période peut viser un encaissement d'une autre
  période : ce sont des **flux** datés, pas un solde ;
- aucun indicateur « net », « marge » ou « bénéfice » n'est fourni.

### Exemple (fictif)

```json
{
  "outcome": "ok",
  "environment": "test",
  "period": { "from": "2026-12-01T00:00:00+00:00", "to": "2027-01-01T00:00:00+00:00" },
  "orders": { "created": 8, "payment_open_or_pending": 1, "processing": 1, "paid": 6, "no_charge": 0,
              "not_completed": 0, "granted": 5, "held": 0, "refused": 1 },
  "money": [
    { "currency": "eur", "payments_confirmed": 7, "collected_gross_cents": 83300,
      "by_role": { "primary": { "count": 6, "amount_cents": 71400 },
                   "excess": { "count": 1, "amount_cents": 11900 },
                   "orphan": { "count": 0, "amount_cents": 0 } },
      "refunds_succeeded": { "count": 2, "amount_cents": 15900 },
      "refunds_pending": { "count": 1, "amount_cents": 2000 },
      "refunds_failed_or_canceled": { "count": 0 },
      "disputes_open": { "count": 1, "amount_cents": 11900 },
      "disputes_lost": { "count": 0, "amount_cents": 0 },
      "disputes_closed_without_loss": { "count": 0 } },
    { "currency": "usd", "payments_confirmed": 1, "collected_gross_cents": 13000,
      "by_role": { "primary": { "count": 0, "amount_cents": 0 }, "excess": { "count": 0, "amount_cents": 0 },
                   "orphan": { "count": 1, "amount_cents": 13000 } }, "…": "…" }
  ],
  "incidents": { "created": 5, "open": 4, "open_by_priority": { "P1": 2, "P2": 2, "P3": 0 },
                 "blocking_open": 3, "closed": 1 },
  "open_incidents_all_periods": 4
}
```

## 4. Contrat B — inventaire paginé des commandes

`list_commerce_orders_admin_v1(p_environment, p_from, p_to, p_payment_state text = null, p_grant_state text = null, p_financial_state text = null, p_has_open_incident boolean = null, p_search text = null, p_limit integer = 50, p_after_created_at timestamptz = null, p_after_id uuid = null) → jsonb`
TypeScript : `reads.listOrders(ctx, { from, to, paymentState?, grantState?, financialState?, hasOpenIncident?, search?, limit?, cursor? })`.

Filtres : valeurs exactes des trois axes (listes en §2 du code et §3 ci-dessus ;
`financial_state` : `none`, `collected`, `partially_refunded`, `refunded`,
`disputed`, `dispute_lost`). Recherche : UUID de commande, `CMD-…`,
`cs_test_…`/`cs_live_…` et `pi_…` (session ou paiement de la commande ou de l'un de ses
encaissements).

| Champ d'un élément | Sens |
| --- | --- |
| `order_id`, `admin_ref` | identifiant et référence `CMD-…`. |
| `created_at` | création de la tentative. |
| `offer` | `complete` : seule offre vendue par Stripe Direct (hommage complet). |
| `price_version`, `unit_amount_cents`, `currency`, `tax_behavior` | **instantané tarifaire historique** figé à la création (TTC : `inclusive`). Ne change jamais, même si le prix courant change. |
| `amount_discount_cents`, `amount_total_cents` | relus de la session payée ; `null` tant que rien n'est payé. |
| `payment_state`, `grant_state`, `financial_state` | les trois axes de la commande. |
| `paid_at`, `granted_at` | dates de paiement et d'attribution. |
| `payments_count` | encaissements rattachés (achat + excédents). |
| `has_open_incident`, `has_incident` | incident ouvert / au moins un incident. |
| `memorial_id`, `memorial_status`, `memorial_deleted` | état de l'hommage, **jamais son contenu**. |

Réponse : `{ "outcome": "ok", "items": [...], "limit": 50, "next_cursor": { "after_created_at": "...", "after_id": "..." } | null }`.

## 5. Contrat C — encaissements paginés

`list_commerce_payments_admin_v1(p_environment, p_from, p_to, p_role text = null, p_financial_state text = null, p_currency text = null, p_reconciliation text = null, p_search text = null, p_limit integer = 50, p_after_recorded_at timestamptz = null, p_after_id uuid = null) → jsonb`
TypeScript : `reads.listPayments(ctx, { from, to, role?, financialState?, currency?, reconciliation?, search?, limit?, cursor? })`.

Distinctions tenues par ce contrat : **commande** (tentative) ≠ **encaissement**
(argent reçu, vérifié chez Stripe) ≠ **objet financier** (remboursement,
contestation) ≠ **droit Premium** (`order_grant_state`) ≠ **publication**
(`memorial_status`).

| Champ | Sens |
| --- | --- |
| `payment_id`, `admin_ref` (`PAY-…`), `payment_intent_id` | identifiants. |
| `role` | `primary` (achat), `excess` (de trop), `orphan` (sans commande). |
| `order_id`, `order_admin_ref` | `null` pour un orphelin. |
| `amount_cents`, `currency` | montant et devise **réels** du fournisseur. |
| `provider_paid_at` | date de paiement selon Stripe, **facultative, jamais inventée**. |
| `recorded_at` | inscription en base (date de période et de tri). |
| `financial_state` | `collected`, `partially_refunded`, `refunded`, `disputed`, `dispute_lost`. |
| `amount_refunded_cents`, `amount_refund_pending_cents` | remboursé acquis ; en attente. |
| `refunds` | nombre d'objets par état : `succeeded`, `pending`, `failed_or_canceled`. |
| `dispute_status` | dernier état observé de la contestation, ou `null`. |
| `reconciliation_state` | `attached` (rattaché dès l'inscription), `reconciled` (orphelin rattaché ensuite, voir `reconciled_at`), `orphan_unreconciled`. |
| `order_payment_state`, `order_grant_state` | axes de la commande. |
| `memorial_status`, `memorial_deleted` | un encaissement sur un hommage supprimé reste lisible. |
| `has_open_incident` | incident ouvert visant cet encaissement (ou, pour l'achat, sa commande). |

Recherche : UUID (encaissement ou commande), `PAY-…`, `CMD-…`, `pi_…`.
**Aucun remboursement n'est déclenché** : la décision reste
`resolve_commerce_incident_v1` après validation PO.

## 6. Contrat D — incidents paginés

`list_commerce_incidents_admin_v1(p_environment, p_from, p_to, p_incident_type text = null, p_priority text = null, p_state text = null, p_search text = null, p_limit integer = 50, p_after_created_at timestamptz = null, p_after_id uuid = null) → jsonb`
TypeScript : `reads.listIncidents(ctx, { from, to, incidentType?, priority?, state?, search?, limit?, cursor? })`.

- `p_state` : `open`, `awaiting_po`, `resolved`, `dismissed`, ou `active`
  (= `open` + `awaiting_po`).
- `p_incident_type` : les 16 types du moteur (`INCIDENT_TYPES` en TypeScript).
- Recherche : UUID (incident, commande, encaissement), `INC-…`, `CMD-…`, `PAY-…`.

| Champ | Sens |
| --- | --- |
| `incident_id`, `admin_ref` (`INC-…`) | identifiants. |
| `incident_type`, `priority` (`P1` > `P2` > `P3`), `state` | qualification. |
| `blocks_new_checkout` | bloque tout nouvel achat de l'hommage tant qu'ouvert. |
| `recommended_action` | `refund_full_payment`, `verify_payment`, `review_dispute`, `review_refund`, `investigate`, `none`. **Recommandation, jamais exécutée.** |
| `order_id`/`order_admin_ref`, `payment_id`/`payment_admin_ref`, `memorial_id` | cibles. |
| `stripe_ref` | objet Stripe concerné (technique). |
| `amount_cents`, `currency`, `amount_source` | montant de l'encaissement visé (`payment`), sinon total payé de la commande (`order_total`), sinon prix figé (`order_price`), sinon `null`. |
| `decision`, `execution_ref`, `decided_at` | décision et preuve d'exécution (`re_…`) une fois clos. |
| `created_at`, `updated_at` | historique borné de l'incident. |

Aucune seconde machine d'état, aucune action de résolution : la seule
résolution reste `resolve_commerce_incident_v1` (10-C.1-A), hors périmètre ici.

## 7. Contrat E — fiche commande

`read_commerce_order_admin_v2(p_environment text, p_order_id uuid) → jsonb`
TypeScript : `reads.orderSheet(ctx, orderId)` → `not_found` si inconnue.

```json
{
  "outcome": "found",
  "order": {
    "order_id": "0d6f…", "admin_ref": "CMD-0D6F4C2A9B11", "created_at": "…", "offer": "complete",
    "price": { "price_ref": "price_Exemple", "product_ref": "prod_Exemple", "price_version": "11900-eur-1700000000",
               "unit_amount_cents": 11900, "currency": "eur", "tax_behavior": "inclusive" },
    "amounts": { "subtotal_cents": 11900, "discount_cents": 0, "tax_cents": 0, "total_cents": 11900,
                 "collected_cents": 11900, "refunded_cents": 4000, "refund_pending_cents": 2000 },
    "discount": { "promotion_code_id": null, "authorized": null },
    "payment_state": "paid", "grant_state": "granted", "financial_state": "partially_refunded",
    "checkout_session_id": "cs_test_Exemple", "payment_intent_id": "pi_Exemple",
    "paid_at": "…", "granted_at": "…", "withdrawal_waiver": null
  },
  "memorial": { "memorial_id": "…", "status": "draft", "access_level": "complet", "deleted": false, "deleted_at": null },
  "payments": [ { "payment_id": "…", "admin_ref": "PAY-…", "role": "primary", "payment_intent_id": "pi_Exemple",
                  "amount_cents": 11900, "currency": "eur", "provider_paid_at": null, "recorded_at": "…",
                  "financial_state": "partially_refunded", "amount_refunded_cents": 4000,
                  "amount_refund_pending_cents": 2000, "reconciled_at": null,
                  "financial_objects": [ { "kind": "refund", "stripe_object_id": "re_Exemple1", "amount_cents": 4000,
                                           "currency": "eur", "status": "succeeded", "funds_withdrawn": false,
                                           "funds_reinstated": false, "first_observed_at": "…", "observed_at": "…" } ] } ],
  "transitions": { "total": 5, "items": [ { "axis": "payment", "from": "creating", "to": "open", "kind": "normal", "cause": "…", "at": "…" } ] },
  "ledger": { "total": 3, "items": [ { "type": "payment", "object": "pi_Exemple", "status": "succeeded", "amount_cents": 11900, "currency": "eur", "at": "…" } ] },
  "incidents": [ ]
}
```

- Historique **borné** : 100 dernières transitions, 200 dernières écritures
  (ordre chronologique) ; `total` dit s'il en existe davantage ; 50 derniers
  incidents.
- **Après suppression définitive** de l'hommage : la fiche reste consultable
  (obligation comptable) ; `memorial` ne donne que `status`, `access_level`,
  `deleted`, `deleted_at`, jamais de contenu.
- `read_commerce_order_admin_v1` (10-C.1-A) **reste la lecture interne du
  moteur** (`readOrderTimeline`) : elle renvoie trop (clé d'idempotence,
  propriétaire…). Le Chef 12 utilise **v2**.

## 8. Contrat F — prix

Source du prix **courant** (qualifiée) : il n'existe **pas** de prix en base.
Avant chaque session, le serveur relit le tarif chez Stripe et le compare au
montant attendu de la configuration (`HERITAGE_CHECKOUT_EXPECTED_AMOUNT`,
défaut 11 900 ; `priceNonConformities`) : tout écart rend l'achat
indisponible. Le prix affiché à la famille (`completeOfferAvailability`) lit
la même valeur. Prix initial : **119 € TTC, paiement unique**.

Deux lectures, sans appel Stripe et sans configuration parallèle :

1. `reads.currentPrice(ctx)` → `{ status: "ok", data: { source: "checkout_config", amountMinor: 11900, currency: "EUR", taxIncluded: true, payment: "one_time" } }`
   ou `{ status: "not_configured" }`. Aucun identifiant Stripe.
2. `read_commerce_price_admin_v1(p_environment text) → jsonb` /
   `reads.priceSnapshots(ctx)` : les **instantanés figés** observés sur les
   commandes (10 plus récents, le plus récent d'abord) :
   `{ "outcome": "ok", "source": "order_snapshots", "snapshots": [ { "price_ref", "product_ref", "price_version", "unit_amount_cents", "currency", "tax_behavior", "first_order_at", "last_order_at", "orders", "paid_orders" } ] }`.

Affichages statiques du prix recensés (hors moteur) : pilotes de
développement `app/pilote/commerce/page.dev.tsx` (11 900 fictif) et
`app/pilote/preview/preview-pilot-action.ts` (« 119 € TTC » fictif), absents
des builds de production ; valeurs par défaut `DEFAULT_EXPECTED_AMOUNT_CENTS`
(`lib/commerce/stripe/config.ts`) et le prestataire simulé
(`lib/commerce/stripe/fake-provider.ts`). Le tarif provisoire 10-B1
(`readCompleteOfferPrice`, variable dédiée) ne sert que lorsque l'achat n'est
pas configuré.

Exigences préparées pour **10-C.2** (modification du prix, hors périmètre) :
un nouveau tarif = un **nouvel** objet Stripe (jamais une modification), un
changement **coordonné** de la configuration (identifiant et montant attendu),
les commandes existantes gardent leur instantané, une journalisation de
l'administrateur auteur, la vérification serveur inchangée (écart = achat
indisponible), et aucun prix en base sans décision PO.

---

## 9. Matrice écran → contrat → données → protections

| Écran d'administration (Chef 12) | Contrat | Données disponibles | Protections exigées |
| --- | --- | --- | --- |
| Tableau de bord commercial (période) | A `summary` | commandes par état, encaissé brut par devise et par rôle, remboursements acquis/en attente, contestations ouvertes/perdues, incidents | auth + MFA + `commerce.read` ; période ≤ 8784 h ; libellés « brut », jamais « bénéfice » ; devises séparées |
| Liste des commandes | B `listOrders` | référence, date, offre, prix historique TTC, axes, incident | idem ; pagination serveur ; recherche par identifiant exact |
| Détail d'une commande | E `orderSheet` | prix figé, encaissements, remboursements, contestations, historique borné, droit, incidents | idem ; aucun contenu d'hommage ; consultable après suppression |
| Liste des encaissements / rapprochement | C `listPayments` | montant et devise réels, état financier, remboursements, contestation, rapprochement, orphelins, excédents | idem ; lecture seule, aucun bouton de remboursement |
| File des incidents | D `listIncidents` | type, priorité, état, montant, cibles, décision | idem ; aucune action de résolution (hors périmètre) |
| Prix courant | F `currentPrice` + `priceSnapshots` | montant attendu configuré ; instantanés observés | idem ; aucune modification ; aucun identifiant de configuration exposé par `currentPrice` |

## 10. Hors périmètre

- Toute interface d'administration (Chef 12).
- Toute écriture : résolution d'incident, décision sur commande suspendue,
  remboursement, promotion, modification de prix (10-C.2), révocation de droit
  (C.4).
- Tout appel Stripe, tout paiement, toute activation commerciale.
- L'authentification, la MFA, la gestion des sessions et des capacités
  administrateur (Chef 12).
- Exports (CSV, comptabilité), rapports fiscaux, frais Stripe, soldes,
  virements, « net » ou marge : aucun n'existe en base.
- Application de la migration sur une base officielle, déploiement.

> **Note 10-C.2.** Le contrat « tarif actuel » ne lit plus la configuration
> (`HERITAGE_CHECKOUT_EXPECTED_AMOUNT`, retirée) : il lit la version active du
> registre tarifaire (`read_commerce_active_price_v1`, source `price_registry`).
> Voir `docs/commerce-tarification-10c2.md`.
