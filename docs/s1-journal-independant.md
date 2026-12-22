# S1 — Journal indépendant des droits Premium

Statut : **travail isolé**, branche `claude/s1-journal-droits`, issue de `main` (`a5fbdf8`, vérifié). Aucun
raccordement runtime (verrou `lib/premium-journal/no-runtime-import.test.ts`), aucune migration, aucune écriture
Supabase, aucune infrastructure, aucun secret, aucun nouveau fournisseur. La branche historique reste intacte au SHA
`1138a661724c7ca9ace231167d5c5536d67600c4`.

## 1. Réserve à résoudre

Une restauration de Supabase peut effacer une consommation de clé (ou une attribution) **avant** que le journal
Netlify Blobs l'ait enregistrée. La clé reparaît alors « disponible » en base. Règle du contrat : une clé dont la
consommation est incertaine n'est **jamais** considérée automatiquement comme disponible.

## 2. Solution retenue : réclamation préalable de la clé dans le journal

Avant toute consommation, la clé est **réclamée** dans Netlify Blobs, à un emplacement unique par clé
(`key/<entitlementId>`), avec un **identifiant d'opération stable** dérivé de la demande (clé, propriétaire, cible).

| Étape | Lieu | Garantie |
|---|---|---|
| 1. Index du jour (`day/<jour>/key/<clé>`), création seule | Blobs | Permet à la reprise de retrouver l'opération |
| 2. Réclamation `pending`, création seule ou remplacement d'une réclamation libérée (etag) | Blobs | Preuve durable **préalable** : à partir d'ici, la clé n'est plus disponible pour une autre demande |
| 3. Consommation par le moteur commun, idempotente par opération | Supabase | Seule autorité : éligibilité, consommation, conversion, date |
| 4. Solde de la réclamation : `consumed` (issue et **date du moteur**), `released` (refus définitif) ou `anomaly` | Blobs | Preuve indépendante de l'issue, avec la date d'origine |
| 5. Confirmation à la famille | — | Seulement si le solde est relu (relecture forte) |

**Pourquoi la clé n'est jamais disponible par erreur.** Toute demande commence par la lecture forte de la
réclamation. Une réclamation `pending`, `consumed` ou `anomaly` d'une autre opération bloque la demande (`blocked`),
quel que soit l'état de la base. Après une restauration, la base peut dire « disponible », mais le journal dit
« réclamée » ou « consommée ». Seul un refus **définitif** du moteur libère la clé (`released`).

**Ce n'est pas une seconde autorité.** La réclamation n'attribue aucun droit et ne juge pas l'éligibilité. Elle ne
fait que bloquer la réutilisation d'une consommation incertaine. Le moteur commun décide seul de l'issue, et le
journal recopie cette issue.

**Alternatives écartées :**

| Option | Raison |
|---|---|
| Réservation en base (opération T1 `reserved`) | Perdue par la même restauration |
| Journal écrit seulement après la base | C'est la fenêtre de la réserve |
| Plusieurs intentions par clé, retrouvées par liste | La liste Blobs n'offre pas de cohérence forte : elle ne peut pas fonder une décision |
| Autorité de décision dans Blobs (HH1) | Seconde autorité, retirée du périmètre V1 |

## 3. Attributions hors clé (Stripe, administration)

La preuve préalable existe déjà hors de Supabase : le paiement Stripe (identifiant stable de session) ou la décision
administrative tracée. Le moteur attribue, puis l'entrée immuable `grant/<source>/<empreinte de la référence>` est
créée avec la date du moteur. La famille n'est confirmée qu'après relecture. Une même référence journalisée avec
d'autres valeurs est une anomalie, jamais une confirmation. Une restauration avant l'entrée : le rapprochement Stripe
existant (Chef 10) représente le paiement, et le moteur l'attribue une seule fois grâce à la référence unique.

## 4. Reprise automatique (contrôle planifié)

`recoverJournal` parcourt les index des **35 derniers jours**. Cette fenêtre doit couvrir le point de restauration le
plus ancien possible de Supabase (sauvegardes quotidiennes : 7 à 30 jours selon l'offre).

| Entrée | Action |
|---|---|
| Réclamation `pending` | Menée à son solde, avec la date de la demande imposée (meilleure estimation de la date d'origine) |
| Réclamation `consumed` | Rejouée à l'identique : sans restauration, le moteur rend la consommation existante ; après restauration, il la réapplique à sa date d'origine exacte |
| Moteur en désaccord (refus, autre opération, autre date, autre hommage) | Anomalie P1 ; la clé reste indisponible |
| Entrée d'attribution | Rejouée par le moteur à sa date d'origine ; « déjà appliquée » sans restauration |
| Journal ou moteur injoignable | Entrée non résolue, reprise au passage suivant ; rien n'est libéré |

Deux passages successifs ou concurrents ne créent jamais un second droit : le moteur est idempotent par opération et
par référence externe. Aucune action humaine n'est nécessaire hors anomalie.

## 5. Contrat transactionnel commun (proposé au Chef 10)

Aucune modification de SQL dans cette mission. Ce qui est attendu du moteur commun, modélisé par
`lib/premium-journal/testing/fake-engine.ts` :

1. **`consume_activation_key_v2(p_operation_id, p_entitlement_id, p_key_hash, p_owner_id, p_target, p_at, p_memorial_id)`**
   (service seulement) :
   - même ordre de verrous qu'aujourd'hui (`entitlements` FOR UPDATE, puis `memorials` FOR UPDATE) ;
   - **idempotente par opération** : l'opération est enregistrée sur la consommation. Pour une conversion,
     `heritage_hh1.consumptions` porte déjà `attempt_id uuid unique`, réutilisable ; pour une activation
     (`redeem_entitlement`), la colonne est à ajouter. Une même opération rend toujours la même issue,
     **avec sa date d'origine** ;
   - une clé consommée par une autre opération rend `consumed_by_other`, jamais une erreur ambiguë ;
   - refus **définitifs** seulement, codes fermés : clé introuvable, remplacée, révoquée, expirée, cible
     inéligible. Toute autre erreur est une issue inconnue ;
   - `p_at` : date imposée lors d'une reprise, ramenée à l'horloge de la base si elle la dépasse. L'expiration de la
     clé est jugée à cette date ;
   - activation : l'hommage est créé avec `p_memorial_id`, dérivé de l'opération (`activationMemorialId`). Un rejeu
     recrée le même hommage, jamais un second ;
   - jamais de publication ni de republication.
2. **`replay_premium_grant_v1(p_memorial_id, p_owner_id, p_source, p_external_reference, p_at)`** : enveloppe de
   service autour de `premium_conversion_core_v1`, qui accepte déjà `p_at`. Elle rend `applied`, `already_applied`
   (même référence présente) ou `refused`.
3. **Retour de date** : `commerce_decide_grant_v1` et la consommation rendent la date effective appliquée.
4. **Chemins concurrents de la clé** : le remplacement et la révocation d'une clé vérifient d'abord la réclamation du
   journal (aucune `pending`, `consumed` ou `anomaly`).
5. **Droits gérés (T1).** La consommation passe par la fonction 1, sans décision d'une autorité HH1 indépendante.
   **C'est une modification du contrat de sécurité historique, à acter par le QG avant intégration.**

## 6. Risques résiduels

| Risque | Traitement |
|---|---|
| Netlify Blobs et Supabase perdus ensemble | Droits payés : rapprochement Stripe. Droits sur clé ou administratifs postérieurs à la dernière sauvegarde : perdus (résidu déjà accepté, R3-1) |
| Journal injoignable | Aucune consommation sans réclamation : la famille voit « nous vérifions », reprise automatique |
| Réclamation en attente sans nouvelle tentative de la famille | La reprise la termine (index du jour) |
| Accès en écriture au journal compromis (équipe Netlify) | Une réclamation forgée peut bloquer une clé (déni, alerte), jamais attribuer un droit : le moteur décide. Une date forgée pourrait être imposée lors d'une reprise : bornée par l'horloge de la base, accès restreint |
| Date d'une consommation jamais soldée | La date de la demande est imposée lors de la reprise (écart de quelques secondes, consommation jamais confirmée à la famille) |
| Empreinte de la clé dans le journal | SHA-256 d'une clé à forte entropie, déjà stockée en base ; la clé elle-même n'est jamais écrite |

## 7. Tests ciblés

`lib/premium-journal/premium-journal.test.ts` : vrai client `@netlify/blobs` contre le banc local qualifié
(atomicité, pertes de réponse), 13 tests. Ils couvrent :

- le cas nominal et le rejeu ;
- les pertes de réponse ;
- 10 demandes concurrentes ;
- le refus définitif ;
- la restauration avant le solde ;
- l'interruption avant la base ;
- la restauration après le solde (date exacte) ;
- l'activation restaurée (même hommage) ;
- l'hommage perdu ;
- la consommation par une autre opération ;
- le journal injoignable ;
- les attributions Stripe (restauration, double).

Mutations ciblées S1 à S8 : 8 sur 8 détectées.

## 8. Travaux strictement nécessaires pour S2

1. Chef 10 : fonctions 1 à 4 du §5 (migration append-only, mission dédiée).
2. QG : acter la modification du contrat de sécurité historique (§5, point 5).
3. Raccordement :
   - store `heritage-premium-journal-v1` de **site** (jamais de déploiement), dans le projet existant ;
   - activation, conversion par clé et confirmation Stripe passent par le journal ;
   - fonction planifiée de reprise ;
   - anomalies vers la file d'incidents du commerce.
4. Export initial des droits déjà acquis vers le journal.
5. Qualification réduite : restauration d'une base de test (rejeu, aucune double consommation), pertes de réponse
   réelles, Stripe en mode test.
