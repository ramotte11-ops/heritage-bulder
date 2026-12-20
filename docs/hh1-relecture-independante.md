# HH1 — Dossier de relecture indépendante (T5-B2, état à la vague 3)

**Objet :** permettre à un relecteur qui n'a pas écrit le code de vérifier les garanties HH1 **avant** l'intégration
finale. La relecture indépendante est **obligatoire** (réserve R1) : ce dossier ne la remplace pas, il la prépare.

**Périmètre :**

- code de `lib/entitlement/hh1-*.ts` et `lib/entitlement/hh1-sinks/*` ;
- `lib/blobs/write-decision.ts`, `lib/blobs/deadline-fetch.ts` ;
- brouillon `supabase/drafts/20261220090000_chef14_t5b2_hh1_s3_copies.sql` ;
- migration acceptée `20261214110000_chef14_t1_hh1_foundation.sql` (projection).

**Spécifications :** `docs/hh1-adaptateur-blobs.md`, `docs/hh1-continuite.md`, `docs/hh1-cles.md` et
`docs/hh1-couts.md`. Leurs écarts sont décrits dans `docs/hh1-t5b2-vague2.md` §2 et dans
`docs/hh1-t5b2-vague3.md`, qui prévalent.

## 1. Invariants de sécurité

| N° | Invariant | Où il est garanti | Preuves principales |
|---|---|---|---|
| I1 | Une seule décision par opération | CAS sur `op/<op>` (intention fixée une fois) ; `done/<op>` en création seule ; unicité `(environnement, époque, opération)` en S3 | 20 confirmations concurrentes d'une même opération ; course admission g+1 / confirmation g ; mutations M2, M3 |
| I2 | Un rang par décision, une décision par rang | `rank/<n>` en création seule ; octets déterministes (Ed25519, `decidedAt` fixé par l'intention) ; tête lue **avant** l'index | 20 opérations concurrentes ; course de reprise tête / index (M13) |
| I3 | La tête ne précède jamais l'index | `indexTail` avant `advanceHead` ; réparation de la tête sur le chemin de l'index | Balayage 7 × 2 |
| I4 | Le gel est définitif dans l'époque | `confirm` et `chain` refusent sur tête gelée ; une queue au-delà du gel est une erreur | Test de gel ; R5 (gel en vol détecté, pas empêché) |
| I5 | Aucun effet sans copies (vague 3) | `Hh1SecuredProjection.apply` : copies S2 **et** S3 avant `projection.apply` | Balayage de 20 points sur PostgreSQL ; V1, V3 |
| I6 | Un rang réemployé ne prend jamais effet (vague 3) | Copies en création seule : une autre valeur au même rang donne `Hh1CopyConflict` | Retour en arrière de S1 ; V2, V5, V6, V8 |
| I7 | Une copie n'est jamais une autorité | La continuité vérifie signature (trousseau), rang, chaînage, unicité et reçu ; reconstruction seulement si `behind` avec témoin | CR-4.x ; mutations M6–M9 |
| I8 | Une perte prouvée par un témoin interdit la reconstruction | Témoins de rang (ancrage Stripe, coupe externe) et témoin d'anti-retour (décisions appliquées) | Restaurations simultanées ; V9, V10 |
| I9 | Une incertitude n'est jamais un refus | `Hh1AuthorityUnresolved`, `Hh1SinkUnresolved` ; réconciliateur « non résolu » ; politique : attente | Tests d'indisponibilité ; V16 ; 1 440 combinaisons de faits |
| I10 | Une décision confirmée n'est jamais remplacée | `confirm` rend l'intention existante ; la politique re-projette ; l'annulation passe par la même exclusion | Course annulation / acceptation ; V11, V12 |
| I11 | Aucune clé privée ni valeur dans le dépôt ou les journaux | Clés de test éphémères ; messages masqués (W8) | CR-5.5 ; test W8 |
| I12 | Aucun branchement runtime | Verrou `no-runtime-import` | Violation volontaire détectée |

## 2. Frontières transactionnelles

Le chemin utilisateur est découpé en 16 étapes. Chaque étape est une frontière d'interruption.

| # | Étape | Système | Nature | Si l'étape est interrompue |
|---|---|---|---|---|
| 1 | `reserve` | PostgreSQL (projection) | Transaction unique | Rien de réservé, ou réservation durable : reprise identique |
| 2 | `decision(op)` | Blobs, lecture | — | Issue inconnue |
| 3 | Revendication de portée `scope/<authz>` | Blobs, création | Conditionnelle | La reprise retrouve la même valeur |
| 4 | Admission `op/<op>` | Blobs, création ou CAS | Conditionnelle | Idem |
| 5 | `advance` (génération) | PostgreSQL | `authority_generation in (n−1, n)` | Idempotent |
| 6 | Reçu `receipt/<op>/<g>` | Blobs, création | Conditionnelle | Idem |
| 7 | Intention `op/<op>` | Blobs, CAS | **Point de décision** | Une fois écrite, la décision est fixée |
| 8 | Rang `rank/<n>` | Blobs, création | Octets déterministes | Concurrents identiques |
| 9 | Index `done/<op>` | Blobs, création | — | Réparé par la reprise |
| 10 | Tête `head` | Blobs, CAS | Indice | Échec sans gravité |
| 11 | Copie S2 | Storage, création | Création seule | Relecture, puis reprise |
| 12 | Copie S3 | PostgreSQL, fonction | Transaction unique | Idem |
| 13 | `apply` | PostgreSQL (projection) | Transaction unique, idempotente (`proof_digest`) | Reprise |
| 14 | Confirmation à la famille | — | Après l'étape 13 seulement | — |
| 15 | Ancrage Stripe | Stripe, métadonnée | Asynchrone, création logique | Reprise par le réconciliateur |
| 16 | Coupe externe | Blobs (autre store), CAS monotone | Asynchrone | Reprise |

Aucun appel réseau n'est fait sous verrou PostgreSQL, et aucun verrou local en mémoire n'est utilisé.

## 3. Scénarios de concurrence couverts

| Scénario | Fichier |
|---|---|
| 20 opérations distinctes en parallèle (20 instances) | `hh1-authority-blobs.test.ts` |
| 20 confirmations de la même opération | idem |
| Rejeux concurrents d'opérations décidées | idem |
| Admission g+1 contre confirmation g (30 manches) | idem, et `.pg` (12 manches avec projection) |
| Reprise intercalée entre lecture de la tête et de l'index | `hh1-authority-blobs.test.ts` |
| 8 opérations × 3 instances avec copies et projection | `hh1-secure.pg.test.ts` |
| 20 copies concurrentes au même rang (20 connexions PostgreSQL) | `hh1-sinks/database-sink.pg.test.ts` |
| Annulation contre acceptation (12 manches) | `hh1-unresolved.pg.test.ts` |
| Réconciliateur : passages concurrents puis rejoués | `hh1-reconcile.pg.test.ts` |
| Publications concurrentes de la coupe externe | `hh1-secure.test.ts` |

**À examiner par le relecteur.** L'émulateur Blobs sérialise les écritures (R3). L'atomicité réelle des écritures
conditionnelles a été prouvée en T5-B1 (500 manches), mais pas sur ce code précis.

## 4. Scénarios de sinistre couverts

| Scénario | Attendu | Fichier |
|---|---|---|
| Blobs perdu, S2 complète, S3 restaurée à T | `behind`, puis reconstruction, gel, rejeu identique | `hh1-continuity.pg.test.ts` |
| Base Supabase entière revenue en arrière, S1 intact | S2 et S3 reconstruits, gel, rejeu, droits identiques | `hh1-secure.pg.test.ts` |
| S1 revenu à T sans gel | Conflit de copie, aucun effet | idem |
| S1 perdu et base revenue à T, projection intacte | `gap` (décisions appliquées non prouvées) | idem |
| S1 perdu et base revenue à T, projection comprise | `gap` (coupe externe) | idem |
| Aucun témoin | Reconstruction refusée | idem, et `hh1-continuity.test.ts` |
| Trou réel, rang annoncé absent, reçu manquant | `gap` | `hh1-continuity.test.ts` |
| Copie falsifiée, clé non certifiée, équivoque, clé compromise | `divergent` | idem |
| Reconstruction interrompue | Reprise sans conflit | idem |

**Risque résiduel R3-1.** Il n'est pas couvert, faute de témoin, et ne peut pas l'être : S1, la coupe externe et la
base B reviennent en arrière ensemble, sans aucun ancrage Stripe (`docs/hh1-t5b2-vague3.md` §3).

## 5. Carte des mutations

Chaque mutation injecte un défaut dans le code. Elle est **détectée** si au moins un test échoue.

| Vague | Mutation | Défaut injecté | Tests en échec |
|---|---|---|---|
| 2 | M1–M13 | Voir `docs/hh1-t5b2-vague2.md` §4 (R1) | 12 sur 13 détectées ; M4 est un mutant équivalent |
| 3 | V1 | Copies sautées avant l'effet | 12 |
| 3 | V2 | Conflit de copie ignoré | 2 |
| 3 | V3 | Copie en échec ignorée | 2 |
| 3 | V4 | Attestation non contrôlée avant copie | 1 |
| 3 | V5 | S2 : valeur existante non comparée | 2 |
| 3 | V6 | S3 : relecture non comparée après réponse perdue | 1 (survivait ; test ajouté) |
| 3 | V7 | SQL : suppression permise | 1 |
| 3 | V8 | SQL : conflit masqué | 3 |
| 3 | V9 | Témoin de projection ignoré | 1 |
| 3 | V10 | Coupe externe qui recule | 2 |
| 3 | V11 | Paiement confirmé annulable | 3 |
| 3 | V12 | Refus existant remplaçable | 2 |
| 3 | V13 | « Quitter la page » sans suivi disponible | 1 |
| 3 | V14 | Cache de clés mutables (`op/`, `head`) | 8 |
| 3 | V15 | Ancrage Stripe remplacé | 1 |
| 3 | V16 | Copie injoignable classée en échec | 1 (survivait ; test ajouté) |
| 3 | V17 | Absence mise en cache | 34 |

**Bilan vague 3 :** 17 mutations sur 17 détectées, dont 2 après ajout de tests. Le script de mutation et les motifs
exacts sont joints au rapport de réception.

## 6. Contrats communs Stripe / HH1

Voir `docs/hh1-contrat-stripe.md`. Points à vérifier :

1. les identifiants dérivés sont stables, distincts et au format opaque ;
2. un ancrage n'est jamais remplacé, et un refus n'est jamais ancré ;
3. un ancrage non couvert interdit la reconstruction ;
4. la politique ne contredit jamais un paiement confirmé ;
5. l'écriture Stripe requise (R6) est hors du périmètre actuel du Chef 10.

## 7. Questions ouvertes au relecteur

- **Réemploi de la tête (lot C).** La tête lue pour le contrôle de gel sert d'indice à `chain()`. Le
  raisonnement de la borne inférieure (I2) tient-il dans tous les entrelacements, y compris avec `freeze()` ?
- **Cache des clés immuables.** Une instance ne sert qu'une requête. Existe-t-il un chemin, par exemple une
  reconstruction pendant une requête, où une valeur immuable pourrait légitimement changer ?
- **Ordre des copies.** S2 et S3 sont écrites en parallèle, et un succès partiel est possible. Une copie présente
  sans effet est-elle toujours sans danger ? Le raisonnement : la copie précède l'effet, et une copie sans effet est
  re-projetée par la reprise.
- **Politique D.** Le refus pour impossibilité de règle s'appuie sur des messages d'erreur HH1 précis. Faut-il un
  code d'erreur typé plutôt qu'un motif textuel ?
- **Brouillon S3.** `on conflict do nothing` couvre les deux contraintes d'unicité. Le relecteur confirmera la
  visibilité de la ligne concurrente validée en lecture validée (READ COMMITTED), testée avec 20 connexions.

## 8. Réserves résiduelles

Ce sont R1 à R7 et R3-1 (`docs/hh1-t5b2-vague3.md` §9), ainsi que les décisions produit révélées D-V3-1 à
D-V3-3 (§6).

## 9. Compléments de la préparation de vague 4 : priorités de la PO et réserve du Chef 10

Les §1 à §8 sont dans leur état réceptionné (`0b0575e`). Cette section ajoute les points que la PO et le Chef 10
demandent d'examiner en priorité. Les modules de la préparation entrent dans le périmètre :

- `hh1-payment-facts.ts`, `hh1-escalation.ts`, `hh1-epoch.ts` ;
- `hh1-sinks/third-party-witness.ts` ;
- les modifications de `hh1-unresolved.ts`, `hh1-family-status.ts` et `stripe-anchor.ts`.

Documents de référence :

- `docs/hh1-v4-preparation.md` ;
- `docs/hh1-v4-transition-chef10.md` ;
- `docs/hh1-v4-ceremonie.md` ;
- `docs/hh1-v4-qualification.md`.

### 9.1 R3-1 — perte simultanée (priorité PO)

- Vérifier que le témoin tiers inaltérable (`Hh1ThirdPartyWitness`) est **réellement indépendant** de Netlify, de
  Supabase et de Stripe : aucune donnée partagée, aucun secret partagé, rétention non contournable par HERITAGE.
- Vérifier qu'il couvre les activations **sans paiement Stripe**. Test : S1, le témoin Netlify et la base reviennent
  ensemble au rang 2, et le résultat est `gap`.
- Juger le caractère proportionné : coût, automatisme, absence de maintenance PO. Juger aussi les options écartées
  (`docs/hh1-v4-preparation.md` §5).

### 9.2 Triple protection (priorité PO)

- Confirmer la lecture « S1 **et** S2 **et** S3 avant toute confirmation » : le seuil de deux copies désigne les deux
  copies, toutes deux requises (`docs/hh1-v4-preparation.md` §6). Point à vérifier : `Hh1SecuredProjection.secure`
  écrit toutes les copies configurées et lève si une seule manque.
- Vérifier le tableau des cas où une copie manque, et leur réparation automatique.
- Confirmer qu'aucun module de la préparation n'abaisse ce seuil.

### 9.3 R6 — ancrage Stripe et réserve du Chef 10 (priorité Chef 10)

- **Stripe ne garantit aucune écriture conditionnelle sur les métadonnées.** Lecture, écriture et relecture ne sont
  pas une garantie contre toutes les courses : le test « RÉSERVE » de `v4-prep.test.ts` montre l'écrasement.
- Vérifier que l'unicité de la valeur canonique est **entièrement** portée en amont :
  - `anchorOrderDecision` refuse toute décision étrangère à la commande ;
  - I1 et I2 sont tenus par l'autorité ;
  - la valeur est fonction pure de la décision.
- Rechercher tout chemin d'ancrage qui contournerait `anchorOrderDecision`.
- Vérifier la distinction entre restriction applicative et permission Stripe (par ressource, Write inclut Read,
  POST = écriture), et la proposition de clé dédiée au moindre privilège.

### 9.4 Autres points nouveaux

- **D-V3-1 :** la course remboursement / attribution (6 manches sur PostgreSQL local). Une acceptation antérieure
  n'est jamais révoquée. Un refus pour remboursement intégral n'est jamais émis sans autorité joignable.
- **D-V3-3 :** l'absence de prélèvement n'est jamais déduite d'un échec technique (`paymentFacts`, liste de charges
  complète exigée). L'autorisation temporaire n'est jamais masquée.
- **Époques (R5) :** le scellement de 120 s suffit-il à exclure tout écrivain légitime ? Considérer les réessais du
  SDK Blobs sous échéance, et une requête déjà reçue par le serveur après l'abandon du client. Le cas de violation
  est détecté (`anomaly`, test sur l'émulateur).
- **Transition d'autorité :** l'interrupteur monotone lu `FOR SHARE` des deux côtés exclut-il toute fenêtre de double
  autorité ? Considérer l'isolement READ COMMITTED et une mise à jour concurrente de l'interrupteur.

### 9.5 Mutations ciblées de la préparation

12 mutations, toutes détectées après l'ajout d'un test de défense en profondeur (W7) :

| N° | Mutation | Tests en échec |
|---|---|---|
| W1 | Liaison commande retirée dans `anchorOrderDecision` | 1 |
| W2 | Liste de charges incomplète acceptée comme preuve | 1 |
| W3 | Remboursement intégral → attribution | 2 |
| W4 | Remboursement partiel → refus | 4 |
| W5 | Anomalie de sécurité rétrogradée en alerte | 2 |
| W6 | Opération reliée pendant le scellement | 1 |
| W7 | Rang au-delà d'une tête gelée lu comme décision | 1 |
| W8 | Échec de paiement affiché sans vérification | 1 |
| W9 | Témoin tiers qui recule | 1 |
| W10 | Autorisation temporaire masquée | 1 |
| W11 | Priorité d'alerte qui redescend | 1 |
| W12 | Drainage écourté | 1 |

Script : joint au rapport de préparation.

## 10. Finalisation isolée de la vague 4 : cinq arbitrages PO

Les §1 à §9 sont inchangés. Document de référence : `docs/hh1-v4-finalisation.md` ; contrat de récupération :
`docs/hh1-v4-recuperation.md`. Nouveaux éléments dans le périmètre :

- `hh1-recovery.ts` (nouveau) ; `anchorBinding` dans `stripe-anchor.ts` ;
- les modifications de `hh1-family-status.ts`, `hh1-unresolved.ts`, `hh1-escalation.ts` ;
- le modèle de bascule `hh1-transition.pg.test.ts` ;
- les délais explicites ajoutés à 20 tests d'E/S lourds (§7 du document de finalisation).

### 10.1 Points à examiner en priorité

- **Promesses des messages (arbitrages 1 et 4).** Chaque phrase affichée est-elle soutenue par un fait vérifié ?
  En particulier : `payment.authorization` exige `notificationAvailable` ; `resolutionNotice(…, promised)` notifie
  sur tout état clarifié et jamais sur un état incertain ; `refund.confirmed` exige un remboursement intégral
  **sans** remboursement en cours.
- **Remboursement partiel (arbitrage 3).** Vérifier qu'aucun chemin HH1 ne réduit un droit ou sa durée, et que
  l'équivalence avec un paiement confirmé est complète. Constater l'écart avec la règle du Chef 10
  (`refund_recorded`), à aligner avant bascule.
- **Bascule d'autorité.** Le défaut de la variante A est-il bien démontré, et la variante B suffit-elle sous READ
  COMMITTED ? Considérer une commande créée pendant la bascule, une reprise concurrente, et l'attente de la bascule
  derrière des `FOR SHARE` successifs.
- **Ancrage.** `anchorBinding` couvre-t-il toutes les formes d'écrasement ? Rechercher un verdict `bound` possible
  pour une autre commande.
- **Récupération.** Les domaines déclarés sont-ils complets ? Rechercher un domaine commun oublié (identité
  d'administration, identifiant Supabase du projet dédié, journaux). Le refus du projet applicatif est-il justifié ?
- **Délais de tests.** Confirmer qu'aucune assertion n'a été affaiblie et que les délais ne concernent que des
  tests mesurés lourds.

### 10.2 Mutations ciblées de la finalisation

| N° | Mutation | Attendu |
|---|---|---|
| F1 | `payment.authorization` sans exiger `notificationAvailable` | Détectée (1 test en échec) |
| F2 | `refund.confirmed` affiché avec un remboursement en cours (`refund_pending`) | Détectée (3 tests en échec) |
| F3 | Remboursement partiel → mode sûr (retour à l'ancienne règle) | Détectée (3 tests en échec) |
| F4 | `resolutionNotice` muet sur un paiement confirmé après promesse | Détectée (1 test en échec) |
| F5 | `anchorBinding` sans contrôle de l'opération dérivée | Détectée (1 test en échec) |
| F6 | `assertSeparated` qui ignore un domaine partagé | Détectée (1 test en échec) |
| F7 | `combineParts` sans vérification d'empreinte | Détectée (1 test en échec) |

7 mutations sur 7 détectées (passage exécuté le 20 décembre 2026, fichiers restaurés après chaque mutation).
