# HH1 × Stripe — contrat commun proposé (T5-B2, vague 3)

**Préparation vague 4 :** avis favorable du Chef 10 sur ce contrat (SHA `0b0575e`). Conditions complémentaires, autorité unique, permissions et correspondance des états : `docs/hh1-v4-transition-chef10.md` (prévaut sur ce document).

**Statut :** proposition de contrat, **implémentée en isolé** côté HH1 (`lib/entitlement/hh1-sinks/stripe-anchor.ts`),
non raccordée. **Aucune modification** du chantier du Chef 10 ni de sa PR #174. Les points marqués « à convenir »
appellent l'accord du Chef 10 avant tout raccordement.

## 1. Principe : une seule autorité d'attribution

Le commerce Stripe (Chef 10) établit le **fait** : un paiement est confirmé, échoué, remboursé ou contesté. Son
point d'attribution actuel est `commerce_decide_grant_v1`.

HH1 établit la **décision** d'attribuer le droit Premium. Cette décision est signée, chaînée et copiée.

Au raccordement, il n'y a qu'une seule décision par commande :

- le commerce **demande** l'attribution à HH1 avec des identifiants dérivés de la commande ;
- HH1 décide une seule fois (I1).

Les preuves Stripe complètent HH1. Elles ne constituent jamais une seconde autorité :

| Élément Stripe | Rôle dans HH1 | Ce qu'il ne fait jamais |
|---|---|---|
| Paiement confirmé (fait commerce) | Rend l'attribution **due** : politique des opérations non résolues, « achever », jamais « annuler » | Attribuer sans décision HH1 |
| Ancrage `heritage_hh1_anchor_v1` (métadonnée du PaymentIntent) | **Témoin** de continuité : prouve qu'une décision de rang r et de digest d existe | Créer, modifier ou rétablir un droit |
| Ancrage absent des copies | **Trou** : mode sûr, reconstruction refusée | Déclencher une attribution |

## 2. Identifiants dérivés de la commande

`stripeDirectIds(environment, orderId)` donne `operationId`, `authorizationId` et `rightId`. Ils sont dérivés par
SHA-256 sous le domaine `heritage-hh1-stripe-v1`, au format UUID version 8.

Le webhook, le retour navigateur et le rapprochement désignent donc **la même** opération HH1, quel que soit
le nombre de déclenchements. L'autorité la décide une seule fois : la double attribution est impossible par
construction.

- **Entrée :** l'identifiant de commande HERITAGE (`heritage_order_id`, UUID). La requête HH1 porte
  `origin: "stripe_direct"` et `provenanceRef: orderId`.
- **Stabilité :** la fonction est pure et versionnée par son domaine. Toute évolution passe par un nouveau domaine
  (`-v2`), jamais par une modification.
- **À convenir :** le moment où le commerce sollicite HH1 (après `apply_checkout_session_v1`), et le retrait de
  l'attribution directe par `commerce_decide_grant_v1` au profit de HH1. Ce retrait est un changement du chantier
  Chef 10, donc hors de cette vague.

## 3. Ancrage

- **Clé :** `heritage_hh1_anchor_v1`, réservée à HH1 sur le PaymentIntent.
- **Valeur :** `<environnement>:<époque>:<rang>:<sha256 de la décision canonique>`. Aucune donnée personnelle.
- **Quand :** après la projection, de façon asynchrone. Le réconciliateur reprend les ancrages manquants. Un
  ancrage n'est **jamais** requis pour confirmer à la famille, car les copies S2 et S3 le sont.
- **Règles :**
  - création seule ;
  - une valeur différente déjà présente est un **conflit** (alerte), jamais remplacée ;
  - une réponse perdue est tranchée par relecture ;
  - un refus n'est jamais ancré.
- **Concurrence :** les métadonnées Stripe sont fusionnées sans condition (dernier écrivain). Deux écrivains d'une
  même décision écrivent la même valeur, ce qui est sans effet. Deux décisions différentes pour un même paiement
  seraient déjà une anomalie, et la relecture de l'écrivain perdant la révèle.
- **À convenir :**
  - l'écriture `paymentIntents.update(id, { metadata })` n'est pas dans la liste blanche actuelle du
    fournisseur Chef 10 (« lecture seule, sauf création et expiration de sessions »). Il faut l'y ajouter, limitée
    à cette seule clé ;
  - à défaut, l'ancrage peut être porté par un journal du commerce. Il perd alors son indépendance vis-à-vis de
    Supabase (voir `docs/hh1-t5b2-vague3.md` §3).

## 4. Témoins lus

`stripeWitnesses(port, payments, environment, epoch)` rend trois listes :

- les témoins de l'époque ;
- les ancrages **invalides** (illisibles ou d'un autre environnement), qui sont signalés ;
- les paiements **non ancrés**, à reprendre.

Un ancrage illisible n'est jamais ignoré en silence.

## 5. États de paiement consommés par HH1

La politique des opérations non résolues (`hh1-unresolved.ts`) lit l'état du paiement lié :

| État commerce (Chef 10) | État HH1 | Effet |
|---|---|---|
| Session `paid` et PaymentIntent `succeeded` | `confirmed` | Achever l'attribution ; jamais annuler |
| `processing`, `open`, `unknown`, `insufficient_proof` | `pending` / `unknown` | Attendre ; au-delà de 24 h, incident signalé |
| Paiement différé échoué, session expirée sans paiement | `failed` | Refus enregistré par l'autorité (rien n'était dû) |
| Remboursé avant attribution | `refunded` | **Mode sûr**, décision produit D-V3-1 non tranchée |
| Aucun paiement lisible pour une origine payante | — | Mode sûr (incohérence) |

**À convenir :** la correspondance exacte avec les statuts SQL du commerce (`commerce_financial_transition_ok_v1`).
Le principe est fixé : seul un fait **définitif** d'échec autorise un refus, et une incertitude n'en autorise jamais.

## 6. Qualification réelle (B2.6)

- **H-ANCHOR :** comportement réel de la fusion des métadonnées et de la relecture immédiate en mode test Stripe.
- **H-STOR :** réponse réelle de Supabase Storage à un envoi sur un chemin occupé. La documentation indique HTTP 400
  avec `statusCode: "409"`.

Aucun appel Stripe ou Supabase réel n'a été fait dans cette vague.
