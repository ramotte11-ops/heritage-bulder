# T5-B2 — Vague 3 : sauvegardes complémentaires et sécurisation durable des droits Premium

**Statut :** développement **isolé**, sans raccordement runtime. Aucune migration appliquée, aucune intervention
sur Supabase A ou B, aucune infrastructure créée, aucun secret de production, aucun paiement, aucune fusion, aucun
déploiement. La garde commerciale reste fermée. Ce document complète `docs/hh1-t5b2-vague2.md`. Il prévaut sur
les spécifications de vague 1 pour les points qu'il traite.

## 1. Modules livrés

| Lot | Module | Rôle |
|---|---|---|
| A | `lib/entitlement/hh1-sinks/storage-sink.ts` | S2 : copie Supabase Storage, création seule (upsert désactivé), port `Hh1ObjectStore` et adaptateur Supabase |
| A | `lib/entitlement/hh1-sinks/database-sink.ts` | S3 : copie append-only en base, port `Hh1CopyDatabase` et adaptateur `rpc` |
| A | `supabase/drafts/20261220090000_chef14_t5b2_hh1_s3_copies.sql` | **Brouillon non appliqué** de la table S3 et de ses trois fonctions |
| A | `lib/entitlement/hh1-sinks/stripe-anchor.ts` | Ancrages Stripe (témoins) et identifiants HH1 dérivés d'une commande |
| A | `docs/hh1-contrat-stripe.md` | Contrat commun proposé au Chef 10 |
| B | `lib/entitlement/hh1-secure.ts` | Orchestration : décision → copies requises → projection → confirmation |
| B | `lib/entitlement/hh1-cut-witness.ts` | Témoin de coupe hors du projet dédié, qui ne recule jamais |
| B | `lib/entitlement/hh1-continuity.ts` (étendu) | Témoin d'anti-retour : les décisions **appliquées** par la projection doivent être prouvées par la chaîne |
| C | `lib/entitlement/hh1-authority-blobs.ts` (optimisé) | Cache des clés immuables, réemploi de la tête, option `trustAck` |
| C | `lib/blobs/testing/latency-model.ts` (étendu) | Nouveau modèle de durée et de coût, chemin utilisateur complet |
| D | `lib/entitlement/hh1-unresolved.ts` | Politique des opérations non résolues |
| Arb. 3 | `lib/entitlement/hh1-family-status.ts` | Messages aux familles par état réel, en FR, EN et ES (contrat de textes, sans interface) |
| Arb. 5 | `lib/entitlement/hh1-capacity.ts` | Alertes de consommation anticipées, sans recharge |
| E | `docs/hh1-relecture-independante.md` | Dossier de relecture indépendante |

Les doubles et harnais réservés aux tests sont `testing/hh1-fake-stores.ts` et `testing/hh1-pg-harness.ts`
(étendu : brouillons SQL, copies S3, décisions appliquées). Le verrou `no-runtime-import` couvre tous les modules
ci-dessus.

## 2. Lot A — triple protection

### S2, Supabase Storage

- **Disposition :** un objet par rang, `hh1/<époque>/r/<rang sur 12 chiffres>.json`, contenant
  l'enregistrement canonique `{decision, receipt}`.
- **Écriture :** création seule. Un chemin occupé est comparé : `exists-identical` ou `conflict`. Une réponse
  perdue est tranchée par relecture. Une indisponibilité donne `Hh1SinkUnresolved`, jamais un refus.
- **Dernier rang :** un seul listage trié par ordre décroissant (`limit: 1`). La continuité parcourt ensuite
  jusqu'au premier rang absent.

### S3, base Supabase

Le schéma est **rédigé, non appliqué** (`supabase/drafts/…`, hors de `supabase/migrations`). Il prévoit :

- la table `heritage_hh1_copy.records`, avec une clé primaire `(environnement, époque, rang)` et l'unicité de
  `(environnement, époque, opération)` ;
- des déclencheurs qui refusent UPDATE, DELETE et TRUNCATE, **y compris pour le propriétaire** ;
- RLS active, sans politique ;
- `public.hh1_copy_put_v1`, `hh1_copy_read_v1` et `hh1_copy_max_rank_v1` en SECURITY DEFINER, `search_path` vide,
  EXECUTE réservé à `service_role`.

La fonction d'écriture vérifie elle-même que l'enregistrement correspond à son rang, son époque et son
environnement (erreur 22023 sinon). Ces propriétés sont **prouvées sur PostgreSQL local** : 20 connexions
concurrentes, droits, déclencheurs.

### Ancrages Stripe

Ce sont des témoins, jamais une autorité (voir `docs/hh1-contrat-stripe.md`). Les identifiants HH1 sont dérivés de la
commande : webhook, retour navigateur et rapprochement désignent la même opération, que l'autorité décide une seule
fois.

## 3. Limites d'indépendance entre fournisseurs (arbitrage 2)

| Source | Fournisseur | Restauration ou perte qui l'emporte avec elle |
|---|---|---|
| S1 autorité | Netlify Blobs, projet dédié | Perte du projet dédié ou du store |
| S2 copie | Supabase Storage, projet B | **Restauration de la base B** : les métadonnées des objets vivent dans la base (documentation Supabase : « the database only includes metadata about these objects »). Des objets créés après T peuvent devenir invisibles |
| S3 copie | Base Supabase B | Restauration de la base B |
| Projection (droits servis) | Base Supabase B | Restauration de la base B |
| Témoin de coupe | Netlify Blobs, **autre** store (proposition : projet applicatif) | Perte de ce store |
| Ancrages | Stripe | Indépendant (paiements Stripe Direct seulement) |

**Conséquence :** S2, S3 et la projection reviennent en arrière **ensemble** quand la base B est restaurée. Cela
contredit une hypothèse de la spécification de vague 1 (« une restauration de base ne fait pas revenir Storage en
arrière »), désormais corrigée. Les lieux réellement indépendants sont :

- S1 (Netlify, projet dédié) ;
- le témoin de coupe (Netlify, autre store) ;
- les ancrages (Stripe).

Les scénarios suivants sont testés sur PostgreSQL local (`hh1-secure.pg.test.ts`) :

| Sinistre | Détection | Issue |
|---|---|---|
| S1 revenu à T (store restauré), sans gel | Le rang réemployé heurte S2 et S3 (`Hh1CopyConflict`) | Aucun effet, mode sûr, échec signalé par le réconciliateur |
| Base B entière revenue en arrière, S1 intact | Continuité `behind` | S2 et S3 reconstruits depuis S1 ; gel ; rejeu ; droits identiques |
| S1 perdu **et** base B revenue à T, projection intacte | Témoin de projection : décisions appliquées non prouvées | `gap`, reconstruction refusée |
| S1 perdu **et** base B (projection comprise) revenue à T | Témoin de coupe externe au rang N > T | `gap`, reconstruction refusée |
| Les mêmes, sans aucun témoin | Complétude non démontrable | Reconstruction refusée |

**Risque résiduel (R3-1).** Une perte reste **indétectable** si tous les éléments suivants reviennent en arrière
ensemble :

- S1, le témoin de coupe et la base B ;
- et aucune opération concernée n'est ancrée chez Stripe.

C'est la limite de la triple protection actuelle, qu'il faut documenter. Le témoin de coupe externe la réduit à la
perte simultanée de deux stores Netlify distincts et d'une base Supabase.

## 4. Lot B — sécurisation avant confirmation

`Hh1SecuredProjection` enveloppe la projection sans modifier `Hh1Durability`. Son `apply` est appelé après la
décision et avant toute réponse. Il ne fait effet qu'une fois la décision signée **et** son reçu présents,
identiques, dans S2 **et** S3, soit trois lieux avec S1.

| Situation | Effet |
|---|---|
| Les deux copies sont en place (`stored` ou `exists-identical`) | Projection, puis confirmation |
| Une copie est indisponible ou en échéance | Aucun effet ; issue inconnue ; « confirmation en cours » ; reprise identique |
| Une copie est **différente** au même rang | Aucun effet ; mode sûr (`Hh1CopyConflict`, non transitoire, alerte) |
| L'attestation diffère de la chaîne, ou la clé n'est pas certifiée | Refus ; rien n'est copié |

Le réconciliateur classe `Hh1SinkUnresolved` en « non résolu » (reprise) et `Hh1CopyConflict` en échec signalé.

**Interruption à chaque frontière.** Le balayage porte sur 20 points, sur PostgreSQL local :

- les 7 écritures Blobs, chacune soit non partie, soit faite avec une réponse perdue ;
- la copie S2 (deux variantes) ;
- la copie S3 (deux variantes) ;
- l'application SQL (deux variantes).

Après chaque interruption :

1. aucun droit n'a pris effet sans ses copies ;
2. la reprise applique l'opération **une seule fois** ;
3. S1, S2 et S3 sont identiques ;
4. la continuité est `ok`, témoin de projection compris.

**Concurrence.** 8 opérations, chacune exécutée par 3 instances simultanées, donnent 8 rangs, 8 droits et des copies
cohérentes.

## 5. Lot C — performances (réserve R2 de vague 2)

| Levier | Effet | Garantie préservée |
|---|---|---|
| Cache des clés **immuables** (`receipt`, `scope`, `rank`, `done`) | −5 lectures | Ces clés sont en création seule, jamais remplacées ni effacées. Une **absence** n'est jamais mise en cache. `op/` et `head`, remplacés par CAS, sont toujours relus (testé) |
| Tête lue pour le contrôle de gel, réemployée dans `chain()` | −1 lecture | Lue avant l'index `done`, elle reste une borne inférieure valide (raisonnement I2 inchangé) |
| Etag de cette tête pour avancer la tête | −1 lecture | Un etag périmé fait échouer le CAS, et la tête est relue |
| `trustAck` (C2, 960 accusés réels, 0 contredit) | −7 lectures | Toute issue ambiguë (absence d'accusé, exception, échéance) reste **relue** (W4/W5) |

**Coût mesuré** sur l'adaptateur et verrouillé dans les deux modes (`hh1-budget.test.ts`) :

- relecture systématique : 7 écritures et **16** lectures fortes (23 en vague 2) ;
- `trustAck` : 7 écritures et **9** lectures fortes.

Toute la suite de l'adaptateur passe dans les deux modes.

**Modèle de durée.** Ce sont des **estimations, pas des mesures** (`latency-model.ts`). Elles reposent sur les
latences réelles T5-B1 entre régions différentes pour Blobs, et sur les **hypothèses H-SUPA** pour Supabase
(RPC 120 / 450 ms, envoi Storage 200 / 700 ms en p50 / p99).

| Chemin | p50 | p99 | Échéance 10 s |
|---|---|---|---|
| Décision seule, vague 2 | 8,5 s | 10,2 s | dépassée |
| Décision seule, vague 3 | 6,3 s | 7,8 s | tenue |
| Décision seule, vague 3, `trustAck` | 4,1 s | 5,4 s | tenue |
| **Chemin utilisateur complet** (réservation, décision, copies S2 ∥ S3, application) | 6,7 s | **9,4 s** | tenue, marge 0,6 s |
| Chemin utilisateur complet, `trustAck` | 4,7 s | **7,0 s** | tenue, marge 3,0 s |

**Sensibilité.** Avec des latences Supabase doublées, seul `trustAck` garde le p99 sous 10 s (8,6 s contre 11,0 s).

**Recommandation technique, sans décision PO :** activer `trustAck` sur le chemin utilisateur au raccordement.

**Colocalisation.** Placer les fonctions du projet dédié dans la région du store réduirait fortement les latences,
mais aucun chiffre ne lui est attribué tant qu'elle n'est pas mesurée en B2.6.

**Coût proportionnel à l'activité (arbitrage 5).** Une décision coûte :

- 7 écritures et 16 lectures Blobs (9 avec `trustAck`) ;
- 3 appels SQL : réservation, copie S3, application ;
- 1 objet Storage d'environ 3 Ko.

Le calcul Netlify est facturé à la durée. Au modèle (`monthlyComputeCredits`, 1 Go, durée p50 du chemin
utilisateur), le coût est d'environ **21 crédits par mois pour 1 000 décisions**, contrôle quotidien et
réconciliations compris, et d'environ 15 avec `trustAck` (verrouillé par `latency-model.test.ts`). Ce coût est linéaire en nombre de décisions et n'impose aucun seuil d'architecture.

`hh1-capacity.ts` émet des alertes graduées (50, 80 et 95 % du forfait en vigueur) et une projection d'épuisement.
Il alerte aussi sur la longueur de la chaîne d'une époque, pour prévoir la rotation, qui est un événement et non une
reconstruction. Il ne recharge et n'engage rien.

## 6. Lot D — opérations non résolues

La politique est pure (`decideUnresolved`) et testée sur toutes les combinaisons de faits : 1 440 cas. L'exécution
passe par `Hh1Durability`.

| Faits | Action |
|---|---|
| Une décision existe (acceptée **ou refusée**) | **Re-projeter** seulement ; jamais remplacer |
| Divergence (copie, gel dépassé, paramètres changés) | **Mode sûr**, aucune action automatique |
| Autorité muette ; paiement en cours ou inconnu | **Attendre** ; au-delà de 24 h, incident signalé, jamais un refus |
| Paiement **confirmé** | **Achever** l'attribution ; si l'achèvement est impossible, mode sûr ; jamais annuler |
| Paiement définitivement échoué (origine payante) | **Refus enregistré** par l'autorité |
| Remboursé avant attribution | **Mode sûr** (décision produit D-V3-1) |
| Sans paiement, impossibilité de règle prouvée (délai de remplacement ou de consommation dépassé) | **Refus enregistré** |
| Sans paiement, sinon | **Achever** la demande de la famille |

Une annulation est un **refus enregistré par l'autorité**, sous la même exclusion (CAS) qu'une acceptation. Si une
acceptation l'a précédée, c'est elle qui est rendue et projetée. Ces propriétés sont prouvées sur PostgreSQL local :

- course annulation contre acceptation sur 12 manches : une seule décision, que la projection suit ;
- une décision confirmée n'est jamais remplacée ;
- un remplacement annulé laisse l'ancienne clé valable ;
- un remplacement accepté n'est jamais « libéré » par une annulation ultérieure.

**Constat du test exhaustif.** Le test sur toutes les combinaisons a révélé un cas, corrigé avant livraison. Un
paiement lisible attaché à une opération d'origine non payante pouvait mener à une annulation. L'état du paiement
prime désormais sur l'origine déclarée.

### Décisions produit révélées (à signaler, non tranchées)

- **D-V3-1 — Remboursement avant attribution.** Un paiement est remboursé alors qu'aucune décision HH1 n'existe
  encore : faut-il refuser l'attribution ou l'accorder quand même ? Défaut appliqué : mode sûr, aucune action
  automatique.
- **D-V3-2 — Délai d'escalade.** Délai au-delà duquel une attente devient un incident signalé. Défaut proposé :
  24 h (paramètre).
- **D-V3-3 — Message après refus.** La formulation de « L'activation n'a pas pu aboutir » quand un paiement a
  définitivement échoué, en particulier s'il faut mentionner qu'aucun montant n'a été prélevé. Cette mention n'est
  pas écrite, faute de preuve systématique.

## 7. Arbitrage 3 — réassurance des familles

`familyStatus` associe l'état **réel** de l'opération à l'un des 8 messages suivants, identiques en FR, EN et ES :

- `pending.durable`
- `pending.recording`
- `paid.pending.durable`
- `paid.pending.recording`
- `delayed`
- `checking`
- `activated`
- `not_completed`

La formulation de la PO est reprise mot pour mot pour la demande enregistrée. Ces règles sont vérifiées par les
tests :

- « vous pouvez quitter cette page » et « suivi » n'apparaissent que si la demande est **enregistrée durablement et**
  le suivi **disponible** ;
- « activé » n'apparaît qu'après application ;
- un paiement confirmé n'est jamais suivi d'un message d'échec ;
- aucun jargon technique, aucune invitation à payer de nouveau.

Les dictionnaires runtime ne sont pas modifiés (contrats FR, EN et ES préservés). Ces textes les rejoindront au
raccordement.

## 8. Respect des cinq arbitrages PO

| Arbitrage | Respect dans cette vague |
|---|---|
| 1 — Autorité indépendante | Ports injectés, aucune infrastructure créée. Le seul élément proposé dans le projet applicatif est le témoin de coupe : aucun secret, un rang et une empreinte |
| 2 — Triple protection | S2, S3 et les ancrages implémentés ; copies requises avant tout effet ; limites d'indépendance documentées (§3) |
| 3 — Protection et récupération automatiques | Mode sûr sur incohérence ; reconstruction seulement à complétude démontrée ; réconciliation ; confirmation différée ; décisions confirmées préservées ; messages par état réel |
| 4 — Autonomie cryptographique | Aucune manipulation récurrente introduite ; cérémonie et qualification en vague 4 |
| 5 — Évolutivité économique | Coût linéaire, quotas en paramètres, alertes anticipées, aucune recharge |

## 9. Réserves

- **R1 — Relecture indépendante.** Toujours **obligatoire** avant intégration. Le dossier est prêt
  (`docs/hh1-relecture-independante.md`).
- **R2 — Durée.** Traitée **au modèle** (p99 de 9,4 s, 7,0 s avec `trustAck`), sur des hypothèses Supabase
  non mesurées. La qualification réelle reste en B2.6.
- **R3 — Environnement de preuve.** Émulateur Blobs, PostgreSQL local, doubles Storage et Stripe. Les réponses
  réelles de Storage (H-STOR) et de Stripe (H-ANCHOR) sont à qualifier en B2.6.
- **R3-1 — Perte simultanée indétectable.** Voir §3.
- **R4 et R5 (vague 2).** Inchangées. La réutilisation de la tête allonge d'un appel la fenêtre de R5 (gel en
  vol) ; la détection reste inchangée, en échec fermé.
- **R6 — Écriture Stripe.** L'ancrage suppose l'ajout, chez le Chef 10, de `paymentIntents.update`, limité à la clé
  d'ancrage. C'est à convenir.
- **R7 — Témoin de projection.** Il suppose que l'appelant ne fournit que les décisions de l'époque vérifiée, car
  la projection ne porte pas l'époque. Une rotation d'époque devra partitionner les décisions appliquées.
