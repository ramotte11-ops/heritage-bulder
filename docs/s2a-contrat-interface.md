# S2-A — Contrat d'interface technique du raccordement du journal indépendant

Exécutants : Codex (moteur transactionnel, SQL) et Opus (journal, raccordement TypeScript). Document de conception :
aucun code, aucune migration.

**Références (amendement final, 20 décembre 2026).**

| Référence | SHA |
|---|---|
| Livraison S1 | `fb4b78c` sur `claude/s1-journal-droits` |
| Contrat S2-A réceptionné | `1951e74` |
| `main` le plus récent | `27e1126` (Chef 10, UX-14-C) |

Entre `a5fbdf8` et `27e1126`, aucune migration ni fonction citée ici n'a changé. Il n'y a **aucune incompatibilité
réelle**. La seule incohérence relevée est interne aux livrables : elle concerne le lieu du journal et est traitée au
§11.

Légende : **[EXISTE]** utilisable tel quel · **[ADAPTER]** existe, petite évolution · **[À FAIRE]** nouveau.

## 1. Principes

- Le moteur commun (Supabase) est la **seule** autorité : éligibilité, consommation, attribution, dates.
- Le journal (Netlify Blobs) est la preuve indépendante. Il ne décide jamais. Il bloque seulement la réutilisation
  d'une clé dont l'état est incertain, ou d'une clé neutralisée.
- Sur une clé, toute action commence par une **lecture forte de l'enregistrement de la clé** dans le journal :
  consommation, remplacement, invalidation ou révocation.
- La famille ou l'administrateur n'est confirmé qu'après relecture de la preuve journalisée.
- **Horloge du moteur** en fonctionnement normal. Une date imposée n'est admise que lors d'une récupération autorisée
  et prouvée (§5.0).

## 2. Enregistrement unique par clé : `key/<entitlementId>`

Un seul objet par droit. Toute transition passe par une écriture conditionnelle : création si l'objet est absent,
remplacement sur l'etag lu.

| État | Sens | Écrit par | Consommation possible ? | Action admin possible ? |
|---|---|---|---|---|
| *(absent)* | Le journal ne connaît pas la clé | — | Oui (création `pending`) | Oui (création `maintenance`) |
| `pending{op}` | Consommation en cours | Consommation | Non (`blocked`), sauf reprise de **la même** opération | Non (`key_in_use`) |
| `consumed{op, outcome, at, term}` | Consommée, date et échéance du moteur — **final** | Solde | Non (`blocked`) | Non (`already_consumed`) |
| `released{op, reason}` | Refus définitif, rien consommé | Solde | Oui, avec une **autre** opération (§3.0) | Oui |
| `maintenance{adminOp, action, expectedKeyHash, nextKeyHash?}` | Action admin en cours | Admin | Non (`blocked`) | Seulement la même `adminOp` |
| `rekeyed{adminOp, keyHash, at}` | Clé remplacée (`keyHash` non nul) ou invalidée (`keyHash` nul) | Solde admin | Seulement avec `keyHash` (§3.0) | Oui |
| `revoked{adminOp, at}` | Droit révoqué — **final** | Solde admin | Non | Non (`already_revoked`) |
| `anomaly{reason}` | Incohérence — **final** sans décision humaine | Solde ou reprise | Non | Non |

Un marqueur complète cet enregistrement : `neutralized/<operationId>`, en création seule. Il désigne une opération
libérée et ne s'efface jamais.

**[ADAPTER]** S1 implémente `pending`, `consumed`, `released` et `anomaly`. Sont à ajouter, sur le même modèle :

- les états `maintenance`, `rekeyed` et `revoked` ;
- le champ `term` ;
- le marqueur `neutralized`.

## 3. Protection et coordination des clés

### 3.0 Garanties de protection (avant toute réclamation et tout appel au moteur)

1. **Authentification et validation d'abord.** Aucune réclamation, donc aucun blocage, n'est écrite tant que la
   demande n'a pas passé, dans l'ordre :
   - la session de la famille et la correspondance propriétaire / session ;
   - la forme de la clé et de la cible ;
   - le plafond de tentatives existant (`record_heritage_activation_attempt`) [EXISTE] ;
   - la prévisualisation en lecture seule existante (`preview_memorial_key_conversion_v1` pour une conversion, la
     résolution de clé existante pour une activation) [EXISTE].

   Une demande refusée à ce stade ne laisse **aucune** trace bloquante.
2. **Comparaison de l'empreinte journalisée.** Si l'enregistrement est `rekeyed`, l'empreinte présentée doit être
   égale à `keyHash` ; sinon la demande est refusée `activation_key_superseded`, **sans appel au moteur**. Si
   l'enregistrement est `maintenance` ou `revoked`, elle est refusée de même. Une ancienne clé remplacée ou
   invalidée reste donc inutilisable même si une restauration la remet en base.
3. **Neutralisation définitive.** Une opération libérée reçoit le marqueur `neutralized/<op>` **avant** le solde
   `released`. Toute demande dont l'identifiant porte ce marqueur est refusée avec le motif d'origine, sans appel au
   moteur. Cela vaut aussi après une restauration et après qu'une autre opération a remplacé l'enregistrement. Une
   même demande refusée ne peut donc jamais être appliquée plus tard ; une demande **différente** produit une autre
   opération.

### 3.1 Consommation [EXISTE en S1, ADAPTER pour §3.0]

1. Validation (§3.0, point 1).
2. Lecture forte de l'enregistrement de la clé et du marqueur de neutralisation.
3. Contrôle d'empreinte (§3.0, point 2).
4. Index du jour, puis `pending{op}`.
5. Moteur, avec l'horloge du moteur.
6. Solde : `consumed`, `neutralized` + `released`, ou `anomaly`.
7. Confirmation après relecture.

### 3.2 Remplacement, invalidation, révocation (administration) [À FAIRE, côté TypeScript seulement]

1. L'administrateur est authentifié par la garde admin existante. L'interface génère `adminOp` (uuid), **stable**
   pour les nouvelles tentatives de la même action.
2. Lecture forte de `key/<entitlementId>`. Refus immédiat, sans appel au moteur, si l'état est :
   - `pending` : clé en cours d'utilisation ;
   - `consumed` : déjà consommée ;
   - `revoked` : déjà révoquée ;
   - `anomaly` : anomalie ouverte ;
   - `maintenance` d'une autre action.

   Si l'état est `rekeyed`, l'empreinte attendue est `keyHash`.
3. Index du jour, puis `maintenance{adminOp, action, expectedKeyHash, nextKeyHash?, requestedAt}`.
4. Fonction admin **existante** : `admin_mutate_activation_key` ou `admin_revoke_entitlement` [EXISTE].
5. Solde :
   - succès : `rekeyed{keyHash, at}` ou `revoked{at}` ;
   - le moteur répond que le droit est déjà consommé en base : `anomaly` ;
   - autre refus définitif : retour à l'état antérieur sur etag ;
   - issue inconnue : `maintenance` est conservé et la reprise le termine. L'état déjà appliqué est reconnu par la
     lecture §5.2.

En fonctionnement normal, le verrou de ligne de `entitlements`, déjà pris par les trois chemins en base, sérialise
consommation et remplacement. Le journal protège après une restauration : un remplacement ou une révocation effacé
en base reste écrit dans l'enregistrement de la clé, bloque toute consommation, puis est réappliqué par la reprise.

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

2. **Réponse prouvant l'absence de consommation.** La réponse garantit que la clé n'est **pas** consommée en base.
3. **Neutralisation puis solde sur etag.** Le marqueur `neutralized/<op>` est écrit, puis le solde est écrit sur
   l'etag de la réclamation lue.

**Jamais de libération** pour :

- une erreur, une échéance dépassée ou une réponse perdue ;
- un code inconnu ;
- `consumed_by_other` (qui mène à `anomaly`) ;
- `operation_mismatch` (qui mène à `anomaly`, voir §5.1) ;
- une issue `held` (qui mène à `consumed`) ;
- un enregistrement `consumed`, `revoked` ou `anomaly`.

Aucune durée n'expire une réclamation.

## 5. Fonctions du moteur transactionnel (Codex, une migration append-only)

Toutes en `security definer`, `search_path = ''`, exécutables par `service_role` seulement. Ordre de verrous
inchangé : `entitlements` (FOR UPDATE), puis `memorials` (FOR UPDATE).

### 5.0 Règle des dates (commune à toutes les fonctions)

| Contexte | `p_at` | `p_recovery_incident` |
|---|---|---|
| Fonctionnement normal : première demande, nouvelle tentative, reprise planifiée d'une interruption | **null** : horloge du moteur, prise sous verrou | null |
| Récupération autorisée : incident de restauration ouvert (§7) | Date **journalisée** : `consumed.at`, `grant.at`, échéance `term` | identifiant de l'incident (`HERITAGE_RECOVERY_INCIDENT`) |

Règles :

- `p_at` non nul sans `p_recovery_incident` : exception.
- `p_recovery_incident` non nul (migration `20261226090000`) : la base vérifie elle-même que l'incident est ouvert,
  c'est-à-dire registre des suppressions rejoué pour lui et encore gelé. Sinon `HH423`, avant toute lecture ou écriture.
- `p_at` est ramené à l'horloge de la base s'il la dépasse.
- Toute réapplication datée est tracée dans `memorial_access_events` : incident et mention `restored_from_journal`.
- Une réclamation jamais soldée n'a pas de date prouvée : même en récupération, elle est appliquée à l'horloge du
  moteur. Elle n'avait jamais été confirmée à la famille.
- Une opération encore présente en base rend **toujours sa date d'origine**, jamais `p_at`.

**[ADAPTER S1]** Aujourd'hui `advanceClaim` impose `requestedAt` lors d'une nouvelle tentative. Il doit passer null
hors récupération autorisée. La reprise doit recevoir un mode `{ incident }`.

### 5.1 `consume_activation_key_v2` [À FAIRE]

```sql
consume_activation_key_v2(
  p_operation_id        uuid,        -- keyOperationId(request), stable
  p_entitlement_id      uuid,
  p_key_hash            text,        -- ^[0-9a-f]{64}$
  p_owner_id            uuid,
  p_target              text,        -- 'activate' | 'convert'
  p_memorial_id         uuid,        -- convert : hommage visé ; activate : activationMemorialId(op), imposé à la création
  p_memorial_type       text,        -- activate seulement
  p_skin_id             text,        -- activate seulement
  p_skin_variant        text,        -- activate seulement (redeem_entitlement actuel l'exige)
  p_at                  timestamptz, -- §5.0
  p_recovery_incident   uuid         -- §5.0
) returns jsonb
-- {"kind":"consumed","result":"converted"|"held","operation":{…identité complète…},
--  "memorial_id":…,"at":…,"first_published_at":…,"complete_started_at":…,"complete_until":…}
-- {"kind":"refused","reason":<code fermé §4>}        -- garantit : clé NON consommée
-- {"kind":"consumed_by_other"}
-- {"kind":"operation_mismatch"}                        -- même opération, paramètres différents
-- toute autre situation : exception (issue inconnue côté appelant)
```

Règles :

- **Idempotence et identité complète.** L'opération est enregistrée avec tous ses paramètres :
  - conversion : `heritage_hh1.consumptions.attempt_id` [EXISTE], complété des paramètres ;
  - activation : `consumption_operation_id` et paramètres sur `entitlements` [À FAIRE].

  Un rejeu dont un seul paramètre diffère rend `operation_mismatch`. L'appelant compare aussi l'identité rendue à la
  réclamation : toute divergence de paramètre, d'hommage, de date ou d'échéance est une **anomalie**.
- **Délégation** sans réécriture de la logique métier :
  - `activate` : à `redeem_entitlement_with_activation_key` / `redeem_entitlement` [EXISTE], plus l'identifiant
    d'hommage imposé [ADAPTER] ;
  - `convert` : au cœur de `convert_memorial_with_activation_key_v1` [EXISTE], sans le contrôle de session, qui est
    fait au §3.0.
- **Échéance** : le déclencheur `set_memorial_complete_term_v1` [EXISTE] calcule l'échéance comme aujourd'hui (dix
  années calendaires UTC depuis la première publication, ou depuis la conversion d'un hommage déjà publié). La
  fonction **rend** `first_published_at`, `complete_started_at` et `complete_until`, qui sont journalisés dans
  `consumed.term`.
- **Expiration** jugée à la date effective.
- **Jamais** de publication, de republication ni de modification de visibilité.
- **Droits gérés.** Plus de décision T1. Les contraintes `heritage_hh1.consumptions` sont à faire évoluer par
  contrainte nouvelle. C'est l'architecture V1 validée par le QG ; à citer dans la migration.

### 5.2 `read_entitlement_journal_state_v1` [À FAIRE, lecture seule]

```sql
read_entitlement_journal_state_v1(p_entitlement_id uuid)
returns table (status text, activation_key_hash text, consumption_operation_id uuid, memorial_id uuid,
               consumed_at timestamptz, memorial_permanently_deleted_at timestamptz)
```

### 5.3 `read_premium_access_event_v1` [À FAIRE, lecture seule]

```sql
read_premium_access_event_v1(p_source text, p_external_reference text)
returns table (memorial_id uuid, owner_id uuid, at timestamptz,
               first_published_at timestamptz, complete_started_at timestamptz, complete_until timestamptz)
```

### 5.4 `replay_premium_grant_v1` [À FAIRE, enveloppe]

```sql
replay_premium_grant_v1(p_memorial_id uuid, p_owner_id uuid, p_source text, p_external_reference text,
                        p_at timestamptz, p_recovery_incident uuid)
returns text   -- 'applied' | 'already_applied' (même référence, même hommage) | 'refused' | 'operation_mismatch'
```

Elle enveloppe `premium_conversion_core_v1(…, p_at)` [EXISTE] et applique la règle §5.0. Elle **restitue** un droit
journalisé sous sa référence d'origine. Elle ne crée jamais de nouvelle commande ni de nouvelle référence.

### 5.5 `restore_premium_term_v1` [À FAIRE]

```sql
restore_premium_term_v1(p_memorial_id uuid, p_first_published_at timestamptz, p_complete_started_at timestamptz,
                        p_complete_until timestamptz, p_recovery_incident uuid)
returns text   -- 'restored' | 'already_equal' | 'refused' | 'divergent'
```

Elle rétablit la date de première publication et l'échéance **d'origine** d'un hommage complet, par le chemin
serveur du déclencheur d'échéance. Elle ne change **ni** le statut **ni** la visibilité : aucune republication. Elle
exige un incident de récupération. Une échéance déjà présente et différente donne `divergent`, donc une anomalie.

Ces dates sont alimentées par l'entrée de journal `term/<memorialId>`, en création seule. Elle est écrite au moment
où l'échéance commence :

- à la conversion d'un hommage publié, par le champ `consumed.term` ;
- à la première publication d'un hommage complet, au point de publication existant (`commit_memorial_publication_v4`
  côté application) [À FAIRE, raccordement].

### 5.6 Réutilisées sans changement [EXISTE]

- `admin_mutate_activation_key`, `admin_revoke_entitlement`.
- `upgrade_memorial_access_v1` (source `admin`) et `commerce_decide_grant_v1` (Stripe).
- `decide_held_commerce_order_v1`, `commerce_payment_incompatibility_v1` : contrat C4 (§8).
- `claim_checkout_orders_for_reconcile_v1` et `netlify/functions/commerce-reconcile.mts`.
- `commerce_open_incident_v2` : anomalies du journal. Type `premium_journal_anomaly` à ajouter [ADAPTER].

## 6. Preuve indépendante des attributions administratives

1. Administrateur authentifié par la garde admin existante. `adminOp` (uuid) sert de référence externe :
   `'admin:' || adminOp`.
2. **Intention** `grant-intent/admin/<adminOp>`, en création seule : mémorial, propriétaire, identifiant de
   l'administrateur (uuid, sans donnée personnelle), motif codifié, `requestedAt`.
3. `upgrade_memorial_access_v1(memorial, owner, 'admin', 'admin:'||adminOp)`, idempotent par référence [EXISTE].
4. Lecture §5.3, puis entrée `grant/admin/<empreinte>` avec la date et l'échéance (`journalGrant`) [EXISTE en S1,
   ADAPTER pour l'échéance].
5. Confirmation après relecture.

Reprise :

- **planifiée** : une intention sans entrée est rejouée à l'horloge du moteur, car rien n'a été confirmé ;
- **récupération autorisée** : une entrée est restituée à sa date (`replay_premium_grant_v1`).

Stripe : aucune intention, car le paiement est la preuve préalable. L'entrée est écrite après `commerce_decide_grant_v1`
et la lecture §5.3.

## 7. Récupération

### 7.1 Reprise planifiée (fonctionnement normal) [ADAPTER]

Elle est **intégrée à `commerce-reconcile`** [EXISTE], qui tourne toutes les 5 minutes, en production publiée
seulement, et rend déjà `recovery_locked` pendant une restauration. Une étape « journal » parcourt les 35 derniers
jours et :

- termine les réclamations, intentions et actions admin interrompues, à l'horloge du moteur ;
- vérifie les entrées soldées **en lecture** (§5.2, §5.3) ;
- traite toute absence ou divergence comme une **anomalie**, sans réapplication datée hors incident.

Il n'y a pas de nouvelle fonction planifiée.

**Durée (QG-QUAL-01, 27 décembre 2026).** Netlify coupe l'appel planifié à 15 s. Un passage s'arrête donc de
lui-même à 9,5 s et traite douze entrées à la fois. Il vérifie d'abord les trois derniers jours, puis un tour de trois
jours, puis tout le reste. Tant que le volume le permet, les 35 jours sont vus à chaque passage ; au-delà, onze
passages (55 minutes) les couvrent. Jours récents ou tour inachevés, ou énumération en échec : 500, jamais un passage
réussi. Une restauration garde son ordre strict, une entrée après l'autre, sans limite de durée.

### 7.2 Restauration exceptionnelle (au-delà de 35 jours, ou toute restauration de la base)

La procédure de restauration existante (Chef 15) est **réutilisée** et non dupliquée :

| Élément | Contrat |
|---|---|
| Suspension | Le portail existant `heritageTrafficAllowed` [EXISTE] bloque les opérations sensibles tant qu'aucune preuve de libération signée n'existe pour l'incident (`HERITAGE_RECOVERY_INCIDENT`, `HERITAGE_RECOVERY_RELEASE`). Les chemins de consommation, de remplacement, de révocation et d'attribution admin raccordés en S2 le consultent [ADAPTER] ; `commerce-reconcile` rend `recovery_locked` [EXISTE] |
| Ordre | 1) restauration de la base ; 2) vérification du registre des suppressions (`verifyDeletionRestore`) [EXISTE] ; 3) récupération du journal (`journal-operator.mjs recover`) : cadeaux émis, clés soldées, attributions, intentions, clés interrompues, clés retenues, échéances ; 4) preuve de libération ; 5) reprise du trafic |
| Parcours | `recoverJournalFull` [À FAIRE] parcourt de façon **exhaustive, paginée et reprenable** les préfixes `key/`, `grant-intent/`, `grant/` et `term/`. Le curseur est stocké dans `recovery/<incident>/page/<n>`, en création seule par page traitée |
| Dates | Dates journalisées, avec `p_recovery_incident` (§5.0). L'expiration est jugée à ces dates |
| Verrous | Ceux du moteur, inchangés (`entitlements`, `memorials`). Aucun verrou applicatif ni en mémoire ; l'idempotence par opération et par référence rend les passes concurrentes sûres |
| Registre des suppressions | Un hommage présent dans les reçus vérifiés n'est **jamais** recréé (activation), converti ni restitué. Le droit associé reste `consumed` dans le journal, et le cas est rapporté `deleted` comme information, sans anomalie. Le moteur refuse aussi un hommage `permanently_deleted_at` [EXISTE] |
| Publication | Aucune republication : seuls le droit et l'échéance d'origine sont restitués (§5.4, §5.5). La famille republie elle-même |
| Restitution, pas attribution | Les droits reviennent sous leur référence et leur opération d'origine, jamais sous une nouvelle commande, clé ou référence |
| Rapport | `RecoveryReport` archivé dans `recovery/<incident>/report`. Les anomalies vont à la file d'incidents |

**Export initial [À FAIRE, une fois, avant la mise en service].** Il écrit dans le journal, avec leurs dates et
échéances d'origine :

- les clés consommées, en `consumed` avec une opération `legacy` dérivée du droit ;
- les attributions passées, en entrées `grant/…` ;
- les échéances, en entrées `term/…`.

`decodeClaim` doit accepter les opérations `legacy` [ADAPTER].

## 8. Contrat C4 (remboursements) et journal

Le journal n'enregistre que des droits **appliqués** par le moteur. Il ne réduit et ne révoque jamais rien.

| Situation | Moteur / commerce (Chef 10) | Journal |
|---|---|---|
| Remboursement partiel | Aucune réduction automatique du droit ni de sa durée. Alignement de `commerce_payment_incompatibility_v1` requis (§12) | Entrée inchangée |
| Remboursement intégral confirmé **avant** attribution | Aucune nouvelle attribution | Aucune entrée |
| Remboursement **après** attribution | Droit acquis préservé, information sans action sur le droit | Entrée inchangée ; restituée en récupération |
| Incertitude, remboursement en cours, litige | Commande retenue (`held`) ; décision contrôlée par `decide_held_commerce_order_v1` [EXISTE] | Entrée seulement si une attribution est décidée |
| Récupération historique | `replay_premium_grant_v1` : restitution sous la référence d'origine | Source de la restitution, jamais d'une nouvelle attribution |

## 9. Composants directement réutilisables

| Composant | Statut | Usage |
|---|---|---|
| `lib/blobs/write-decision.ts`, `lib/blobs/testing/blobs-emulator.ts`, `deadline-fetch.ts` | [EXISTE] S1, qualifiés T5-B1 | Toutes les écritures du journal |
| `lib/premium-journal/*` | [EXISTE] S1, [ADAPTER] §2, §3.0, §5.0 | Consommation, attributions, reprise |
| `lib/owner/netlify-deletion-register.ts` | [EXISTE] | Modèle d'accès Blobs en production : contexte d'exécution vérifié, région `eu-central-1`, cohérence forte, délai par requête, écriture réservée au déploiement publié, accès opérateur ponctuel révoqué ensuite |
| `lib/owner/deletion-ledger.ts` (`verifyDeletionRestore`), `lib/owner/deletion-recovery-gate.ts` (`heritageTrafficAllowed`) | [EXISTE] | Registre des suppressions et suspension pendant une restauration |
| `netlify/functions/commerce-reconcile.mts`, `scheduledCommerceReconcile` | [EXISTE], [ADAPTER] | Hôte de la reprise planifiée |
| Fonctions SQL du §5.6, déclencheur `set_memorial_complete_term_v1` | [EXISTE] | Sans modification |
| Textes famille (`activate-texts`, conversion par clé) | [EXISTE] | `verifying` et `blocked` correspondent aux messages d'attente et de clé déjà utilisée existants |

## 10. Ordre minimal de raccordement

| # | Lot | Qui | Dépend de |
|---|---|---|---|
| 0 | Arbitrage PO du modèle d'isolation (§11) | PO | — |
| 1 | Migration : §5.1 à §5.5, colonnes d'opération, contraintes `consumptions`, type d'incident, traçage des réapplications | Codex | — |
| 2 | Journal : états admin, `term`, neutralisation, contrôle d'empreinte, règle des dates, intentions admin, `legacy`, `recoverJournalFull` | Opus | — (en parallèle de 1) |
| 3 | Adaptateur moteur TypeScript (port `PremiumEngine`) sur le lot 1, testé sur base locale | Opus | 1, 2 |
| 4 | Adaptateur Blobs de production selon le modèle arbitré | Opus | 0, 2 |
| 5 | Raccordement : activation, conversion par clé, confirmation Stripe, actions admin, première publication (`term`), portail `heritageTrafficAllowed` | Opus | 3, 4 |
| 6 | Étape « journal » dans `commerce-reconcile` ; anomalies vers les incidents ; levée du verrou anti-branchement | Opus | 5 |
| 7 | Export initial des droits acquis | Opus | 3, 4 |
| 8 | Qualification réduite : restauration d'une base de test avec la procédure Chef 15, pertes de réponse réelles, Stripe en mode test, action admin pendant une consommation | Opus et Codex | 6, 7 |
| 9 | Migration distante, déploiement : missions QG nommées | QG | 8 |

## 11. Modèle d'isolation du journal Blobs : décision PO à confirmer

**Décision PO en vigueur (arbitrage 1, vagues HH1) :** un projet Netlify **dédié**, isolé de `hommages`, pour le
stockage HH1. Elle était motivée par l'isolement des clés de signature, retirées en V1. **Cette décision n'est pas
modifiée ici.**

**Incohérence à corriger :** le document S1 (`docs/s1-journal-independant.md` §8) mentionnait « dans le projet
existant ». Cette mention est **remplacée** par le présent paragraphe.

| | A. Projet dédié (décision en vigueur) | B. Store de site dans `hommages` |
|---|---|---|
| Accès | Natif seulement depuis les fonctions du projet dédié. `hommages` y accède par un relais HTTPS interne du projet dédié, qui expose uniquement les opérations `set` conditionnel, lecture forte et `list`, authentifié par un secret partagé en variable secrète des deux projets. Ni jeton personnel ni expiration programmée ; rotation seulement sur compromission | Natif, par le contexte injecté, comme le registre des suppressions (précédent Chef 15) |
| Indépendance vis-à-vis de Supabase | Identique | Identique |
| Protection contre la suppression ou l'erreur de configuration du site `hommages` | **Oui** | Non : supprimer le site supprime le store |
| Protection contre une compromission de `hommages` | Faible : le secret du relais y est présent | Nulle |
| Complexité | Un relais, un secret, un projet à déployer ; disponibilité du projet dédié sur le chemin de confirmation (panne : la famille voit « nous vérifions ») | Aucune pièce nouvelle |
| Coût | Invocations du relais (faibles) | Nul |

Le port `JournalStore` est identique dans les deux cas : seul l'adaptateur de production (lot 4) change. Les lots 1
à 3 ne dépendent pas du choix.

**Proposition soumise à la PO, sans effet tant qu'elle n'est pas arbitrée :** l'option B suffit à la garantie
recherchée (indépendance vis-à-vis de Supabase) et elle suit le précédent du registre des suppressions. L'option A
ajoute une protection contre la perte du site `hommages`, au prix d'un relais. À défaut d'arbitrage, l'option A
s'applique.

## 12. Réserves résiduelles

- **Alignement C4 côté Chef 10** : `commerce_payment_incompatibility_v1` retient encore un remboursement partiel
  avant attribution. C'est à corriger dans le lot 1, ou par le Chef 10, pour respecter « aucune réduction
  automatique ».
- **Perte simultanée de Netlify Blobs et de Supabase** : droits payés restitués par le rapprochement Stripe ; droits
  sur clé ou administratifs postérieurs à la dernière sauvegarde perdus (résidu accepté).
- **Accès en écriture au journal compromis** : il permet un blocage de clé (déni de service, alerte), jamais une
  attribution. Une date forgée n'est utilisable qu'en récupération, pendant un incident de restauration ouvert
  par la procédure Chef 15 (vérifié en base depuis `20261226090000`), et elle est tracée.
- **Première publication perdue avec la base** : l'échéance d'origine est restaurée par §5.5. La publication
  elle-même n'est pas refaite : la famille republie.
