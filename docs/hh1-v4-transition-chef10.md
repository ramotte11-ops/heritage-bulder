# HH1 × Chef 10 — Autorité unique, ancrage Stripe, correspondance des états financiers

**Statut :** préparation (vague 4), en réponse au complément contractuel du Chef 10 du 20 décembre 2026. Le Chef 10
a rendu un avis favorable sur `docs/hh1-contrat-stripe.md`, au SHA `0b0575e`. Ce document **complète** ce contrat
sans le réécrire.

- **Sources :**
  - Chef 10 : `main` `a5fbdf8`, migrations `20261210091000`, `20261210093000` et `20261210094000`, et
    `docs/commerce-stripe-*` ;
  - documentation Stripe consultée le 20 décembre 2026 : clés restreintes, idempotence, métadonnées.
- **Interdits rappelés :** aucun rebase, aucun raccordement, aucun déploiement, aucune écriture distante, aucune
  ouverture commerciale.

## 1. Ancrage Stripe — conditions du Chef 10 intégrées

| Condition | Mise en œuvre |
|---|---|
| Métadonnée réservée `heritage_hh1_anchor_v1` | `HH1_ANCHOR_KEY` (22 caractères, limite Stripe : 40) |
| Format `environnement:époque:rang:digest` | `anchorValue` (au plus 150 caractères, limite Stripe : 500) |
| Aucune donnée personnelle | Identifiants opaques et empreinte SHA-256 seulement |
| Asynchrone et idempotent | Après la projection ; repris par le réconciliateur ; `anchorIdempotencyKey` pour les rejeux |
| Aucun blocage de la confirmation familiale | Les copies S2 et S3 sont requises, l'ancrage ne l'est pas (`docs/hh1-v4-preparation.md` §6) |

### Réserve du Chef 10 : aucune écriture conditionnelle chez Stripe

La documentation Stripe décrit une **fusion** des métadonnées. Elle ne décrit ni écriture conditionnelle, ni
comparaison-échange, ni versionnement. Par conséquent :

- la lecture préalable, l'écriture puis la relecture d'`anchorDecision` **détectent** certains conflits sans les
  **empêcher** ;
- le test `v4-prep.test.ts` (« RÉSERVE ») montre l'entrelacement défavorable. A et B lisent « absent », A écrit et
  relit (« stored »), puis B écrit. A croit son ancrage posé alors qu'il a été écrasé.

**La garantie d'unicité est portée en amont par l'autorité HERITAGE**, et seulement par elle :

1. le seul point d'entrée prévu est `anchorOrderDecision(port, paiement, décision, { environnement, commande })`.
   Il **refuse** toute décision qui n'est pas celle de l'opération dérivée de la commande payée
   (`stripeDirectIds`) dans cet environnement ;
2. l'autorité ne décide qu'une fois par opération (I1), et un rang ne porte qu'une décision (I2) ;
3. la valeur est une fonction pure de cette décision.

Il n'existe donc **qu'une valeur canonique possible par commande**. Les écrivains concurrents légitimes écrivent
les mêmes octets (test : 8 écrivains). Une autre valeur ne peut venir que d'une anomalie : rang réemployé après
restauration de S1, ou falsification. La continuité la révèle (témoin ≠ copie : `divergent`, mode sûr). La clé
d'idempotence Stripe ne change rien à ce raisonnement : elle rejoue la réponse d'une **même** requête pendant au
moins 24 heures, et refuse une même clé avec d'autres paramètres. Elle ne protège pas contre deux requêtes de
valeurs différentes.

Cette réserve figure au dossier de relecture (§9 de `docs/hh1-relecture-independante.md`) et au protocole
H-ANCHOR (`docs/hh1-v4-qualification.md`).

## 2. Sécurité : restriction applicative ≠ permission Stripe

**Ce que Stripe accorde réellement.**

- Une clé restreinte reçoit, **par ressource**, la permission None, Read ou Write.
- Write inclut Read.
- Les requêtes POST et DELETE sont des écritures.
- Aucune permission par champ, ni « métadonnées seulement ».
- « PaymentIntents : Write » permet donc toute requête POST sur les PaymentIntents : modifier les métadonnées, mais
  aussi la description ou le montant d'un paiement non abouti, l'annuler, le confirmer, le capturer.

L'exemple documenté est la création. Pour les autres opérations, c'est une **déduction** du principe POST =
écriture : elle est à vérifier au protocole (H-KEY-HH1).

**Ce que HERITAGE restreint.** Le code n'écrit que `heritage_hh1_anchor_v1`. C'est une **restriction
applicative** : elle ne vaut que tant que le code et la clé ne sont pas détournés.

**Proposition, au moindre privilège :**

| Mesure | Détail |
|---|---|
| Clé distincte | `HH1_STRIPE_ANCHOR_KEY`, restreinte, **séparée** de `STRIPE_RESTRICTED_KEY` du Chef 10, dont les droits restent inchangés (PaymentIntents : lecture) |
| Droits | PaymentIntents : Write (qui inclut la lecture). **Tout le reste à None** |
| Détention | Variable secrète du seul projet Netlify **dédié** HH1 (arbitrage 1), jamais du projet applicatif |
| Restriction d'origine | Stripe permet de limiter une clé à des adresses IP stables. Les fonctions Netlify n'en garantissent pas par défaut (à vérifier) : sans IP stable, cette protection n'est pas disponible |
| Rotation | Sur événement seulement (compromission, départ, incident fournisseur), automatisée : `docs/hh1-v4-ceremonie.md` §3 |
| Surveillance | Le réconciliateur relit les ancrages (`stripeWitnesses`) et signale tout ancrage illisible, d'un autre environnement ou divergent (P1) |

**Rayon d'action si la clé d'ancrage fuit :**

- modifier des métadonnées de PaymentIntents, y compris celles que le commerce pose à la création ;
- annuler ou modifier des paiements non aboutis.

Elle ne permet ni de rembourser, ni de lire les clients, sessions, remboursements ou litiges. **À confirmer avec le
Chef 10 :** le commerce ne fait-il jamais confiance aux métadonnées seules ? Il relit la session et rattache par
identifiants en base.

**Alternative sans aucune écriture Stripe.** Le témoin tiers inaltérable (`docs/hh1-v4-preparation.md` §5,
option A) couvre aussi les activations payées. Si le Chef 10 ou la PO refusent la permission d'écriture, il remplace
l'ancrage sans perte d'indépendance. L'arbitrage 2, qui mentionne les ancrages Stripe, devrait alors être revu par
la PO.

**Directive A08.** Le texte de la directive A08 ne figure pas dans le dépôt : ni `docs/`, ni `main`. Cette
proposition applique le moindre privilège tel qu'énoncé par le complément. **Le Chef 14 voudra bien confirmer** la
correspondance avec A08 ou transmettre son texte.

## 3. Transition contrôlée vers l'autorité unique HH1

**Aujourd'hui.** `commerce_decide_grant_v1` est l'unique point d'attribution Stripe. Sur un paiement vérifié, il
appelle `upgrade_memorial_access_v1(memorial, owner, 'direct_payment', 'stripe:<checkout_session_id>')`, le moteur
commun T2.

**Règle :** jamais deux autorités actives. La bascule est un **interrupteur unique, monotone et lu sous verrou par
les deux côtés** :

| Élément | Proposition (nouvelle migration, append-only, mission dédiée) |
|---|---|
| Interrupteur | `commerce_settings.grant_authority` : `commerce` puis `hh1`. Le passage inverse est refusé par une garde, comme l'environnement `live` → `test` aujourd'hui |
| Côté commerce | `commerce_decide_grant_v1` lit l'interrupteur (`FOR SHARE`). Avec `hh1`, il garde **toutes** ses vérifications (hommage supprimé, R3, R4, doublon) et laisse l'ordre en `pending` au lieu d'appeler le moteur T2 |
| Côté HH1 | `heritage_hh1.reserve` refuse `origin = 'stripe_direct'` tant que l'interrupteur vaut `commerce` (lu `FOR SHARE`, même ligne) |
| Effet | `heritage_hh1.project` applique le droit par le moteur T2 et passe l'ordre en `granted` par `commerce_set_order_states_v1`, dans la **même transaction** |

Une transaction voit l'interrupteur avant ou après la bascule, jamais les deux. Aucune attribution ne peut venir des
deux côtés.

**Étapes :**

1. **Préparation.** Infrastructure HH1 dédiée (mission QG), cérémonie (`docs/hh1-v4-ceremonie.md`). HH1 ne reçoit
   aucune demande Stripe. Contrôle hors ligne, en lecture : les identifiants dérivés des commandes existantes sont
   distincts et stables.
2. **Bascule.** Une seule mise à jour de l'interrupteur, sur GO PO et QG.
3. **Reprise des commandes en cours.** Les ordres `pending` vérifiés sont présentés à HH1 par le rapprochement, avec
   leurs identifiants dérivés. Les ordres `held` restent en décision humaine, sans attribution automatique.
4. **Retour arrière d'urgence.** Seulement par mission QG nommée, après **gel** de l'époque HH1. HH1 ne peut alors
   plus décider. Il faut une migration dédiée, puisque la garde interdit le retour.

**Ce qui est préservé :**

| Élément | Préservation |
|---|---|
| Contrats T2 | `upgrade_memorial_access_v1` et `premium_conversion_core_v1` inchangés. HH1 les appelle par la projection, avec la même source `direct_payment` |
| Provenance | La projection écrit l'événement d'accès avec `external_reference = 'stripe:' \|\| checkout_session_id`. C'est la même référence qu'aujourd'hui, donc la détection de doublon du commerce reste valable. La requête HH1 porte `provenanceRef = commande` |
| Journal financier | Entièrement au commerce (`commerce_financial_objects`, transitions d'états). HH1 ne l'écrit jamais. Il ne fait que le lire (§4) |
| Idempotence | Journal d'événements Stripe (Chef 10), plus identifiants dérivés commande → opération (HH1), plus `proof_digest` de la projection |
| Incidents | Les types et priorités du commerce sont inchangés. Les alertes HH1 rejoignent la même file (`docs/hh1-v4-preparation.md` §3) |

**Constat de la finalisation (modèle PostgreSQL, `lib/entitlement/hh1-transition.pg.test.ts`) :** l'interrupteur
seul **ne suffit pas**. Une commande attribuée par le commerce juste avant la bascule est attribuée une seconde fois
par HH1 juste après : chaque transaction a raison isolément. Démontré sur base jetable (variante A : deux
attributions). Correctif prouvé (variante B, plus 40 commandes traitées par les deux chemins pendant une bascule,
puis reprise : exactement une attribution chacune) — les **deux** chemins suivent le même ordre de verrous :

1. verrou de la **ligne de commande** (`FOR UPDATE`) ;
2. lecture de l'interrupteur (`FOR SHARE`) ;
3. refus si la commande est déjà attribuée (`granted`), quel que soit l'auteur.

Ce verrou est **en base**, jamais en mémoire locale. La migration réelle reste à écrire en mission dédiée.

Observation annexe : des verrous `FOR SHARE` compatibles ne font pas la queue derrière un `UPDATE` en attente. Une
demande HH1 lancée avant la validation de la bascule lit donc encore « commerce » et est refusée, puis reprise par le
rapprochement. C'est sûr, mais la bascule peut attendre tant que des lectures se succèdent : elle doit être faite à
faible trafic, avec un délai d'attente de verrou explicite.

**À convenir avec le Chef 10 :**

- **remboursement partiel (arbitrage PO n° 3, écart à aligner).** `commerce_payment_incompatibility_v1` renvoie
  `refund_recorded` dès que `amount_refunded > 0` : le commerce **retient** aujourd'hui un ordre partiellement
  remboursé avant attribution. HH1 l'achève désormais, sans réduction de droit. La règle commerciale du Chef 10 doit
  distinguer le remboursement intégral (aucun nouveau droit) du partiel (attribution intégrale). Sans cet
  alignement, l'ordre resterait `held` côté commerce pendant que HH1 attribuerait : incohérence à proscrire avant
  bascule ;
- **remboursement intégral après un droit acquis (arbitrage n° 4) :** aucune révocation automatique ; l'incident
  `refund_recorded` du commerce reste une information, jamais une action sur le droit ;

- l'état d'ordre après un **refus** HH1 pour remboursement intégral (D-V3-1). Il n'existe pas de
  `refused_refunded` aujourd'hui : faut-il un nouvel état, ou `held` avec décision humaine ?
- la lecture complète des charges (`charges.list({ payment_intent })`) pour prouver l'absence de prélèvement, au-delà
  de `latest_charge` ;
- le point d'appel du commerce vers HH1 (après `apply_checkout_session_v1`).

## 4. Correspondance formelle des états (code : `hh1-payment-facts.ts`)

| Stripe (relu) | SQL commerce (Chef 10) | État HH1 | Politique HH1 (aucune décision existante) | Message famille |
|---|---|---|---|---|
| Session en création ou ouverte, paiement en cours | `creating`, `open`, `processing` | `pending` | Attendre ; alerte à 15 min, incident à 1 h | `payment.verifying` |
| Issue de création inconnue | `unknown` | `unknown` | Attendre | `payment.verifying` |
| Session payée, PaymentIntent `succeeded`, rien de remboursé | `paid` + `collected` | `confirmed` | **Achever**, jamais annuler | `paid.pending.*` |
| Remboursement créé, non abouti | `paid` + `amount_refund_pending > 0` | `refund_pending` | Attendre (incertitude) | `checking` / `payment.verifying` |
| Remboursement partiel abouti | `paid` + `partially_refunded`, aucun en cours | `partially_refunded` | **Achever**, comme un paiement confirmé ; aucune réduction de droit ni de durée (arbitrage PO n° 3) | Parcours normal (`pending.*`, puis `activated`), sans affirmation sur le paiement |
| Remboursement intégral abouti | `paid` + `refunded` (montant remboursé ≥ encaissé), aucun en cours | `refunded` | **Refus enregistré** : aucun nouveau droit (D-V3-1). Droit déjà acquis : conservé | `refund.confirmed` (texte PO) ; `refund.confirmed.premium_kept` si un droit est acquis (adaptation proposée) |
| Litige ouvert ou perdu | `paid` + `disputed`, `dispute_lost` | `disputed` | Mode sûr, décision humaine | `checking` / `payment.verifying` |
| Session sans montant | `no_charge` | `none` | Origine payante sans paiement : mode sûr (R4 du Chef 10) | — |
| Paiement différé échoué, session expirée | `failed`, `expired` | `failed` | Refus enregistré | `payment.failed` **si** l'absence de prélèvement est vérifiée et aucune autorisation présente ; `payment.authorization` (texte PO) si une autorisation est présente, la demande enregistrée, le suivi disponible et la notification acheminable ; sinon `payment.verifying` |
| Session jamais créée | `create_failed` | `failed`, absence vérifiée | Refus enregistré | `payment.failed` |
| Contradiction (échec, mais charge encaissée ou en cours) | `failed` / `expired` + charge | `unknown` | Attendre, alerte | `payment.verifying` |

**Dans tous les cas :**

- une décision HH1 existante, acceptée ou refusée, est seulement re-projetée, jamais révoquée ;
- une autorité injoignable mène à l'attente, jamais à un refus.

Ces règles sont testées sur toutes les combinaisons :

- 9 états de commande × 6 états financiers × 2 × 8 jeux de charges, de bout en bout jusqu'à la politique ;
- 2 160 combinaisons de faits pour la politique.
