# S2-A — Contrat d'interface technique du raccordement du journal indépendant

Exécutants : Codex (moteur transactionnel, SQL) et Opus (journal, raccordement TypeScript). Base : livraison S1
(`claude/s1-journal-droits`, `fb4b78c`) et moteur commun de `main` (`a5fbdf8`). Document de conception : aucun code,
aucune migration.

Légende : **[EXISTE]** utilisable tel quel · **[ADAPTER]** existe, petite évolution · **[À FAIRE]** nouveau.

## 1. Principes (rappel, inchangés)

- Le moteur commun (Supabase) est la **seule** autorité : éligibilité, consommation, attribution, dates.
- Le journal (Netlify Blobs) est la preuve indépendante. Il ne décide jamais. Il bloque seulement la réutilisation
  d'une clé dont l'état est incertain.
- Sur une clé, toute action commence par une **lecture forte de l'enregistrement de la clé** dans le journal :
  consommation, remplacement, invalidation ou révocation.
- La famille ou l'administrateur n'est confirmé qu'après relecture de la preuve journalisée.

## 2. Enregistrement unique par clé : `key/<entitlementId>`

Un seul objet par droit. Toute transition passe par une écriture conditionnelle : création si l'objet est absent,
remplacement sur l'etag lu.

| État | Sens | Écrit par | Consommation possible ? | Action admin possible ? |
|---|---|---|---|---|
| *(absent)* | Le journal ne connaît pas la clé | — | Oui (création `pending`) | Oui (création `maintenance`) |
| `pending{op}` | Consommation en cours | Consommation | Non (`blocked`), sauf reprise de **la même** opération | Non (`key_in_use`) |
| `consumed{op, outcome, at}` | Consommée, date du moteur — **final** | Solde | Non (`blocked`) | Non (`already_consumed`) |
| `released{op, reason}` | Refus définitif, rien consommé | Solde | Oui (remplacement `pending`) | Oui |
| `maintenance{adminOp, action, nextKeyHash?}` | Action admin en cours | Admin | Non (`blocked`) | Seulement la même `adminOp` |
| `rekeyed{adminOp, keyHash, at}` | Clé remplacée (`keyHash` non nul) ou invalidée (`keyHash` nul) | Solde admin | Oui (le moteur refuse une ancienne clé) | Oui |
| `revoked{adminOp, at}` | Droit révoqué — **final** | Solde admin | Non | Non (`already_revoked`) |
| `anomaly{reason}` | Incohérence — **final** sans décision humaine | Solde ou reprise | Non | Non |

**[ADAPTER]** S1 implémente `pending`, `consumed`, `released` et `anomaly`. `maintenance`, `rekeyed` et `revoked`
sont à ajouter, sur le même modèle (`lib/premium-journal/premium-journal.ts`).

## 3. Coordination consommation / remplacement / révocation

### 3.1 Consommation [EXISTE en S1]

Index du jour, puis `pending{op}`, puis moteur, puis solde `consumed`, `released` ou `anomaly`, puis confirmation
après relecture (`consumeKeyWithJournal`).

### 3.2 Remplacement, invalidation, révocation (administration) [À FAIRE, côté TypeScript seulement]

1. L'interface admin génère `adminOp` (uuid). Il est **stable** pour les nouvelles tentatives de la même action.
2. Lecture forte de `key/<entitlementId>`. Refus immédiat, sans appel au moteur, si l'état est :
   - `pending` : clé en cours d'utilisation, réessayer plus tard ;
   - `consumed` : déjà consommée ;
   - `revoked` : déjà révoquée ;
   - `anomaly` : anomalie ouverte ;
   - `maintenance` d'une autre action.
3. Index du jour, puis écriture `maintenance{adminOp, action, nextKeyHash?, expectedKeyHash, requestedAt}` (création
   ou remplacement sur etag).
4. Appel de la fonction admin **existante** :
   - `admin_mutate_activation_key` pour remplacer ou invalider ;
   - `admin_revoke_entitlement` pour révoquer.
5. Solde :
   - succès : `rekeyed{keyHash, at}` ou `revoked{at}` ;
   - refus métier du moteur parce que le droit est déjà consommé en base : `anomaly` (le journal l'ignorait) ;
   - autre refus définitif : retour à l'état antérieur, par remplacement sur etag (`released` ou `rekeyed`) ;
   - issue inconnue : `maintenance` est conservé et la reprise le termine.

**Pourquoi c'est suffisant.** En fonctionnement normal, le verrou de ligne de `entitlements`, déjà pris par les trois
chemins en base, sérialise consommation et remplacement :

- un remplacement validé d'abord fait refuser la consommation (`activation_key_superseded`) ;
- une consommation validée d'abord fait refuser le remplacement.

Le journal ne sert qu'après une restauration. Une révocation ou un remplacement effacé en base reste écrit dans
l'enregistrement de la clé. La reprise le réapplique, et entre-temps aucune consommation n'est possible. Le journal
ne prend aucun verrou : chaque écriture reste conditionnelle.

## 4. Conditions exactes de libération d'une réclamation

Une réclamation `pending{op}` devient `released` **si et seulement si** les trois conditions suivantes sont réunies :

1. **Code de refus fermé.** Le moteur répond, pour **cette** opération, par un code de cette liste :

   | Code | Sens |
   |---|---|
   | `entitlement_not_found` | Droit introuvable |
   | `activation_key_superseded` | Clé remplacée ou invalidée |
   | `entitlement_not_available:revoked` | Droit révoqué |
   | `activation_key_expired` | Clé expirée, jugée à la date effective |
   | `target_not_eligible` | Hommage absent, d'un autre propriétaire, archivé, supprimé définitivement ou non récupérable |
   | `target_already_complete` | Clé historique sur un hommage déjà complet, clé laissée intacte |

2. **Réponse prouvant l'absence de consommation.** La réponse garantit que la clé n'est **pas** consommée en base
   (contrat du moteur, §5.1).
3. **Etag inchangé.** Le solde est écrit sur l'etag de la réclamation lue.

**Jamais de libération** pour :

- une erreur, une échéance dépassée ou une réponse perdue ;
- un code inconnu ;
- `consumed_by_other` (qui mène à `anomaly`) ;
- une issue `held` (qui mène à `consumed`) ;
- un enregistrement `consumed`, `revoked` ou `anomaly`.

Aucune durée n'expire une réclamation : une réclamation `pending` est menée à son terme par la reprise.

Une libération après restauration est légitime. Le moteur constate que l'opération ne peut pas être appliquée, et
elle n'avait jamais été confirmée à la famille (une confirmation exige `consumed` relu).

## 5. Fonctions du moteur transactionnel (Codex, une migration append-only)

Toutes en `security definer`, `search_path = ''`, exécutables par `service_role` seulement. Ordre de verrous
inchangé : `entitlements` (FOR UPDATE), puis `memorials` (FOR UPDATE).

### 5.1 `consume_activation_key_v2` [À FAIRE]

```sql
consume_activation_key_v2(
  p_operation_id  uuid,        -- keyOperationId(request), stable
  p_entitlement_id uuid,
  p_key_hash      text,        -- ^[0-9a-f]{64}$
  p_owner_id      uuid,
  p_target        text,        -- 'activate' | 'convert'
  p_memorial_id   uuid,        -- convert : hommage visé ; activate : activationMemorialId(op), imposé à la création
  p_memorial_type text,        -- activate seulement
  p_skin_id       text,        -- activate seulement
  p_skin_variant  text,        -- activate seulement (redeem_entitlement actuel l'exige)
  p_at            timestamptz  -- null : horloge ; sinon least(p_at, clock_timestamp())
) returns jsonb
-- {"kind":"consumed","result":"converted"|"held","memorial_id":…,"at":…}
-- {"kind":"refused","reason":<code fermé §4>}           -- garantit : clé NON consommée
-- {"kind":"consumed_by_other"}
-- toute autre situation : exception (issue inconnue côté appelant)
```

Règles :

- **Idempotence par `p_operation_id`.** L'opération est enregistrée sur la consommation, et un rejeu rend la même
  issue **avec la date d'origine**, jamais `p_at`.
  - Conversion : réutiliser `heritage_hh1.consumptions.attempt_id`, qui est unique ;
  - Activation : colonne `consumption_operation_id uuid unique` sur `entitlements` [À FAIRE].
- **Délégation** sans réécriture de la logique métier :
  - `activate` : à `redeem_entitlement_with_activation_key` / `redeem_entitlement` [EXISTE], plus imposition de
    l'identifiant d'hommage et de la date [ADAPTER] ;
  - `convert` : au cœur de `convert_memorial_with_activation_key_v1` [EXISTE], sans le contrôle de session, qui est
    fait par l'application avant la réclamation, et avec `p_at`.
- **Expiration** jugée à la date effective.
- **Jamais** de publication, de republication ni de modification de visibilité.
- **Droits gérés.** La consommation n'exige plus de décision T1 (`heritage_hh1.reserve/project`). Les contraintes
  `heritage_hh1.consumptions` qui lient `managed` à `operation_id` sont à faire évoluer par contrainte nouvelle
  (append-only). Modification du contrat de sécurité historique **validée par le QG** (architecture V1) ; à citer
  dans la migration.

### 5.2 `read_entitlement_journal_state_v1` [À FAIRE, lecture seule]

```sql
read_entitlement_journal_state_v1(p_entitlement_id uuid)
returns table (status text, activation_key_hash text, consumption_operation_id uuid, memorial_id uuid, consumed_at timestamptz)
```

Elle sert à la reprise des actions admin (savoir si un remplacement ou une révocation est déjà appliqué) et à la
vérification sans écriture.

### 5.3 `read_premium_access_event_v1` [À FAIRE, lecture seule]

```sql
read_premium_access_event_v1(p_source text, p_external_reference text)
returns table (memorial_id uuid, owner_id uuid, at timestamptz)   -- memorial_access_events
```

Elle donne la date effective d'une attribution Stripe ou admin, pour l'entrée du journal. Avec elle, il n'est pas
nécessaire de modifier `commerce_decide_grant_v1` ni `upgrade_memorial_access_v1`.

### 5.4 `replay_premium_grant_v1` [À FAIRE, enveloppe]

```sql
replay_premium_grant_v1(p_memorial_id uuid, p_owner_id uuid, p_source text, p_external_reference text, p_at timestamptz)
returns text   -- 'applied' | 'already_applied' (même référence présente) | 'refused'
```

Elle enveloppe `premium_conversion_core_v1(…, p_at)` [EXISTE].

### 5.5 Réutilisées sans changement [EXISTE]

- `admin_mutate_activation_key`, `admin_revoke_entitlement` : déjà sérialisées par le verrou de ligne et rejouables.
  Un rejeu est reconnu par `read_entitlement_journal_state_v1`.
- `upgrade_memorial_access_v1` (source `admin`) et `commerce_decide_grant_v1` (Stripe).
- `claim_checkout_orders_for_reconcile_v1` et `netlify/functions/commerce-reconcile.mts` : rapprochement Stripe.
- `commerce_open_incident_v2` : file d'incidents pour les anomalies du journal. Un type `premium_journal_anomaly`
  est à ajouter à la liste des types [ADAPTER].

## 6. Preuve indépendante des attributions administratives

Le journal d'audit admin vit dans Supabase : il ne survit pas à une restauration. La décision admin n'a pas de
preuve préalable externe, contrairement à Stripe. Elle suit donc le même schéma que la clé, sans exclusivité.

1. L'interface admin génère `adminOp`, qui sert aussi de référence externe : `p_external_reference = 'admin:' ||
   adminOp`.
2. **Intention** `grant-intent/admin/<adminOp>`, en création seule : mémorial, propriétaire, identifiant de
   l'administrateur (uuid, sans donnée personnelle), motif codifié, `requestedAt`.
3. `upgrade_memorial_access_v1(memorial, owner, 'admin', 'admin:'||adminOp)`, idempotent par référence [EXISTE].
4. Lecture de la date (§5.3), puis entrée `grant/admin/<empreinte>` (`journalGrant`) [EXISTE en S1].
5. Confirmation à l'administrateur après relecture.

Reprise : une intention sans entrée est rejouée par `replay_premium_grant_v1`, avec `p_at = requestedAt` [ADAPTER :
ajout du type `grant-intent` à `recoverJournal`].

Stripe : aucune intention, car le paiement est la preuve préalable. L'entrée `grant/direct_payment/…` est écrite
après `commerce_decide_grant_v1` et la lecture de la date.

## 7. Récupération exceptionnelle au-delà de 35 jours

Elle concerne une restauration plus ancienne que la fenêtre : sauvegarde Supabase ancienne, ou perte totale de la
base. Le journal est en ajout seul et conservé sans limite : il contient tout depuis l'export initial.

| Élément | Contrat |
|---|---|
| Déclenchement | Exceptionnel, par mission QG nommée. Jamais automatique |
| Parcours | `recoverJournalFull` [À FAIRE] parcourt **les préfixes** `key/`, `grant-intent/` et `grant/` (liste paginée), et non les index par jour. Il est **reprenable** : un curseur est conservé dans `recovery/<runId>` (création seule par page traitée) |
| Actions | Les mêmes que la reprise courante (§4 S1), avec les dates d'origine du journal. L'expiration est jugée à ces dates |
| Pendant l'exécution | Aucune suspension : les enregistrements de clé bloquent toute réutilisation ; les attributions sont idempotentes par référence |
| Limites | Les hommages eux-mêmes (contenu) ne sont pas recréés, sauf l'hommage vide d'une activation (identifiant dérivé). Une conversion dont l'hommage n'existe plus est une anomalie, avec décision humaine |
| Rapport | `RecoveryReport` complet, archivé dans `recovery/<runId>/report` |

**Export initial [À FAIRE, une fois, avant la mise en service].** Il écrit dans le journal les droits déjà acquis :

- les clés consommées deviennent `consumed`, avec un identifiant d'opération `legacy` dérivé du droit ;
- les attributions passées deviennent des entrées `grant/…`.

`decodeClaim` doit accepter les opérations `legacy` [ADAPTER]. Sans cet export, la récupération exceptionnelle ne
couvre que les opérations postérieures à la mise en service.

## 8. Composants directement réutilisables

| Composant | Statut | Usage |
|---|---|---|
| `lib/blobs/write-decision.ts`, banc `lib/blobs/testing/blobs-emulator.ts`, `deadline-fetch.ts` | [EXISTE] S1, qualifiés T5-B1 | Toutes les écritures du journal |
| `lib/premium-journal/*` | [EXISTE] S1 | Consommation, attributions, reprise |
| `lib/owner/netlify-deletion-register.ts` | [EXISTE] main | **Modèle d'accès Blobs en production** à reproduire : contexte runtime vérifié, région `eu-central-1`, cohérence forte, délai par requête, écriture réservée au déploiement publié, accès opérateur pour l'exceptionnel |
| `netlify/functions/commerce-reconcile.mts` | [EXISTE] main | Modèle de fonction planifiée ; la reprise du journal peut s'y ajouter ou suivre le même modèle |
| Fonctions SQL citées au §5.5 | [EXISTE] main | Sans modification |
| `heritage_hh1.consumptions.attempt_id` | [EXISTE] main | Idempotence des conversions |
| Textes famille (`activate-texts`, conversion par clé) | [EXISTE] main | `verifying` et `blocked` correspondent aux messages d'attente et de clé déjà utilisée existants |

## 9. Ordre minimal de raccordement

| # | Lot | Qui | Dépend de |
|---|---|---|---|
| 1 | Migration : §5.1 à §5.4, colonne d'opération d'activation, contraintes `consumptions`, type d'incident | Codex | — |
| 2 | Journal : états admin (§2), intentions admin (§6), `legacy`, `recoverJournalFull`, adaptateur Blobs de production (modèle du registre des suppressions) | Opus | — (en parallèle de 1) |
| 3 | Adaptateur moteur TypeScript (port `PremiumEngine`) sur les fonctions du lot 1, testé sur base locale | Opus | 1, 2 |
| 4 | Raccordement des chemins : activation (`redeem-with-activation-key`), conversion par clé (`premium-key-conversion`), confirmation Stripe (après `commerce_decide_grant_v1`), actions admin (clé, attribution) | Opus | 3 |
| 5 | Reprise planifiée (35 jours) et anomalies vers les incidents ; levée du verrou anti-branchement | Opus | 4 |
| 6 | Export initial des droits acquis | Opus | 2, 3 |
| 7 | Qualification réduite : restauration d'une base de test, pertes de réponse réelles, Stripe en mode test, action admin pendant une consommation | Opus et Codex | 5, 6 |
| 8 | Migration distante, déploiement : missions QG nommées | QG | 7 |

Les lots 1 et 2 sont indépendants et peuvent avancer séparément.
