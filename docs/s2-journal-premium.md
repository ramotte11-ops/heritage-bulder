# S2 — Journal Premium : réalisation locale

Référence : contrat S2-A (`docs/s2a-contrat-interface.md`, `99797bd`). Référentiel commun : `main` `27e1126`.
Arbitrage PO : store de site du projet **`hommages`** existant (option B du §11), qui prévaut sur la règle par
défaut du §11. Aucun projet, relais, fournisseur ni abonnement nouveau.

## 1. Réalisé (lots 2, 3 et 4 du §10, sans raccordement)

| Contrat | Module | Contenu |
|---|---|---|
| §2, §3.0, §4 | `lib/premium-journal/premium-journal.ts`, `key-consumption.ts` | États `maintenance`, `rekeyed`, `revoked` ; garde d'empreinte héritée par les états de consommation ; marqueur `neutralized/<op>` écrit avant toute libération et vérifié avant toute réclamation ; libération sur les six codes fermés seulement ; `operation_mismatch`, `consumed_by_other`, code inconnu et identité divergente → `anomaly` ; `skinVariant` ; opérations `legacy` |
| §5.0 | `key-consumption.ts`, `recovery.ts` | Horloge du moteur partout (`p_at` null) ; date journalisée seulement en mode incident, avec l'identifiant d'incident ; réclamation jamais soldée toujours à l'horloge du moteur |
| §5.1, §5.5 | `key-consumption.ts` | Échéance d'origine dans `consumed.term` et `term/<memorialId>` (création seule, divergence → anomalie) |
| §3.2 | `admin-actions.ts` | Remplacement, invalidation, révocation : `maintenance` → fonction admin existante → `rekeyed`/`revoked` ; réponse perdue reconnue par la lecture §5.2 ; refus → état antérieur |
| §6 | `admin-actions.ts` | Intention `grant-intent/admin/<adminOp>` avant le moteur, référence `admin:<adminOp>`, entrée après lecture §5.3 ; refus neutralisé, jamais rejoué. Stripe : entrée après lecture §5.3 |
| §7.1 | `recovery.ts` (`recoverJournal`, mode routine) | Termine les opérations interrompues à l'horloge du moteur ; vérifie les entrées soldées en lecture ; absence ou divergence → anomalie, jamais de réapplication datée |
| §7.2 | `recovery.ts` (`recoverJournalFull`, mode incident) | Parcours exhaustif `key/`, `grant-intent/`, `grant/`, `term/` ; pages `recovery/<incident>/page/<n>` en création seule, marquées seulement sans entrée incertaine ; reprise à la première page non marquée ; rapport `recovery/<incident>/report`. Les hommages des reçus de suppression vérifiés ne sont ni recréés, ni convertis, ni restitués (`deleted`) |
| Lot 3 | `supabase-engine.ts` | Port `PremiumEngine` sur les signatures exactes §5.1–§5.5 et sur les fonctions admin existantes ; toute réponse hors contrat lève (issue inconnue) |
| Lot 4 | `blobs-store.ts` | Store `heritage-premium-journal-v1` dans `hommages`, accès `runtimeDeletionRegisterAccess` (site et production vérifiés), `eu-central-1`, cohérence forte, 3 s par requête ; écriture réservée au déploiement publié ; accès opérateur ponctuel pour la restauration |
| Composition | `runtime.ts` | `scheduledJournalRecovery` (étape destinée à `commerce-reconcile`, suspendue par `heritageTrafficAllowed`), `operatorFullRecovery` (étape 3 de la procédure Chef 15), `operatorInitialExport` ; importée par les points de raccordement (§3) |

Le verrou `no-runtime-import.test.ts` a été levé par le raccordement S2, pour une liste fermée de points (§3).

## 2. Forme attendue de `operation` (§5.1), à confirmer par Codex

Le contrat dit « identité complète » sans la détailler. L'adaptateur attend les noms des paramètres sans le
préfixe `p_` :

```json
{"operation_id":…,"entitlement_id":…,"key_hash":…,"owner_id":…,"target":"activate"|"convert",
 "memorial_id":…,"memorial_type":…|null,"skin_id":…|null,"skin_variant":…|null}
```

Les colonnes d'échéance absentes sont rendues `null` ; une échéance partielle est une réponse hors contrat.

**Dates à la microseconde (réserve Chef 10).** Toute date du moteur est lue, conservée et comparée à la précision de
`timestamptz` : forme canonique UTC à six décimales (`canonicalTimestamp`), comparaison en microsecondes entières
(`timestampMicros`, `sameInstant`, `sameTerm`). `Date` n'est jamais utilisé pour une date du moteur. Une date
journalisée est renvoyée telle quelle (`p_at`, §5.5) ; une représentation différente du même instant n'est pas une
divergence, un écart d'une microseconde en est une.

## 3. Raccordement local (S2, branche `claude/s2-raccordement`)

Base : livraison Codex `codex/chef10-s2-b` `370dfb61` (migration `20261221090000_chef10_s2b_premium_journal.sql`,
SHA-256 `cfa6497d…5f81`, non modifiée) fusionnée localement avec le journal `6eaa1b6`.

| Chemin | Point de raccordement | Comportement |
|---|---|---|
| Activation `/activate` | `lib/entitlement/activation-session.ts` → `journaledEntitlementRepository` | Seule `redeemWithActivationKey` passe par le journal (réclamation durable, `consume_activation_key_v2`, solde relu, confirmation). Issue incertaine, portail fermé ou journal non inscriptible : `pendingConfirmation` (« Nous vérifions votre accès… »), rien n'est consommé |
| Conversion « J'ai une clé » | `app/owner/hommages/[memorialId]/cle/actions.ts` → `journaledKeyConversionPort` | La prévisualisation existante reste le contrôle préalable (`eligible` ou `authority_required`) ; une conversion déjà soldée (réponse perdue) est confirmée sans nouvelle prévisualisation ; issue incertaine : erreur « indisponible » existante |
| Administration des clés | `lib/admin/admin-session.ts` → `journaledAdminEntitlementRepository` | `maintenance` → fonctions admin existantes → `rekeyed`/`revoked` ; opération admin dérivée (`derivedAdminOp`) ; une maintenance journalisée de la même action est reprise avant toute relecture (sinon une réponse perdue se lirait « même clé ») |
| Stripe | `payment-sync.syncSession` (`afterGrant`), câblé par `stripe/runtime.ts` pour le webhook, le paiement et le rapprochement | Session décidée `granted` : lecture `read_premium_access_event_v1` puis entrée `grant/direct_payment/<sha256(stripe:cs_…)>` ; non confirmée : `retry journal_unconfirmed`, l'événement est repris |
| Première publication | `lib/memorial/server-publication.ts` → `journalPublicationTerm` | Échéance d'origine journalisée au mieux après `published` ; rattrapée par le balayage sinon |
| `commerce-reconcile` | `netlify/functions/commerce-reconcile.mts` → `scheduledJournalRecovery` | Production publiée seulement, indépendamment de l'environnement commercial, isolée (try/catch) : reprise de routine + balayage 35 jours (`sweepRecentJournal`) + anomalies vers `open_premium_journal_anomaly_v1` ; portail fermé : 503 |
| Export initial | `scripts/premium-journal/journal-operator.mjs export` → `operator.ts` (`journal-export.ts`, `supabase-read-model.ts`, attestation `activation.ts`, §6) | Création seule : consommations antérieures (`legacy`, jamais par-dessus un enregistrement ; une conversion n'est journalisée que prouvée par son événement `activation_key`), attributions Stripe et admin historiques à leur date exacte (RPC S2-R1), échéances des hommages non supprimés ; droits sans clé (Etsy historique) et conversions non prouvables signalés `unrecoverable`, jamais inventés. `succeeded` seulement si toutes les énumérations sont complètes, sans anomalie ni entrée incertaine |

**Drapeau et attestation.** Tout le raccordement est inerte tant que `HERITAGE_PREMIUM_JOURNAL` ≠ `enabled`
(comportement antérieur inchangé). Le drapeau seul ne suffit plus : le journal n'est en service que si
`HERITAGE_PREMIUM_JOURNAL_EXPORT` désigne un export attesté activable et non révoqué (§6). Drapeau posé sans
attestation valable, journal non inscriptible ou portail fermé : aucune clé n'est consommée (« nous vérifions »),
aucune action admin, aucune attribution Stripe confirmée (le webhook est rejoué), `commerce-reconcile` répond 500
(`premium_journal_not_activated`).

**Verrou anti-branchement.** `no-runtime-import.test.ts` n'autorise plus que six points de raccordement nommés,
et seulement les façades `runtime`, `wiring`, `supabase-read-model`, plus l'outil opérateur
`scripts/premium-journal/journal-operator.mjs`, limité à la façade `operator` ; le reste du journal, `lib/blobs` et les doubles
restent interdits hors tests.

**Qualification croisée.** `scripts/db/premium-journal-integration.sh` : grappe PostgreSQL jetable, doublures de
`test-local.sh`, toutes les migrations, banc Codex (`premium-journal-contract.sql`/`.sh`), puis
`lib/premium-journal/sql-integration.test.ts` (adaptateurs et décorateurs contre le moteur réel, appels sous
`service_role`, restauration simulée par recréation de la base depuis une copie).

## 4. Anomalies et réserves du raccordement

- **S2-R1 — corrigée** par la migration distincte `20261221120000_chef14_s2r1_premium_access_events_read.sql`
  (la migration Codex n'est pas modifiée) : `list_premium_access_events_v1(p_since, p_after_created_at, p_after_id,
  p_limit ≤ 500)`, `security definer`, `search_path` vide, exécutable par `service_role` seul ; six colonnes (id,
  source, référence, hommage, propriétaire, date) ; toutes les attributions `access.upgraded` `direct_payment`/`admin` ;
  ordre total `(created_at, id)` et curseur strict ; aucune table ni permission financière ouverte. Côté journal, une
  lecture en échec, une page trop longue ou un curseur non croissant rend l'énumération `incomplete` : l'export n'est
  pas `succeeded`, le balayage planifié répond 500 (`premium_journal_sweep_incomplete`) et sera rejoué. Une attribution
  validée après le passage du curseur est lue au passage suivant (balayage glissant ; export rejoué).
- Rédemption Etsy sans clé (`redeem`) : parcours inchangé, non journalisée ; signalée `unrecoverable` par l'export.
  Arbitrage PO (finalisation) : HERITAGE n'a jamais été commercialisé, Etsy et les marketplaces sont abandonnés ;
  aucune récupération commerciale historique n'est développée. Toute exception de l'export se décide explicitement (§6).
- Aucune interface d'attribution admin (`adminGrant` prêt, non appelé).
- Consommation `legacy` : non rejouable (anomalie en mode incident, restitution manuelle).

## 5. Dépendances restantes

1. Missions QG nommées : migrations distantes sur B (Codex S2-B puis S2-R1), déploiement, export initial, mise en
   service (§6).
2. Qualification en conditions réelles (Blobs de production `hommages`, PostgREST, Stripe test, fermeture et
   réouverture du portail).

## 6. Mise en service et retour arrière (finalisation S2)

### Principe

- **Portail de suspension réutilisé** (`heritageTrafficAllowed`, `proxy.ts`) : en production, le trafic exige la
  libération signée `HERITAGE_RECOVERY_RELEASE` valable pour `HERITAGE_RECOVERY_INCIDENT` et la base active. Sans
  elle, toutes les routes (pages, actions, `/activate`, webhook Stripe) répondent 503 « Service temporairement
  indisponible. » et les tâches planifiées `recovery_locked`. **Fermer** = retirer `HERITAGE_RECOVERY_RELEASE` puis
  redéployer ; **rouvrir** = remettre la même libération (toujours valable : même incident, même base) puis
  redéployer. Aucune consommation n'est possible portail fermé ; Stripe rejoue ses webhooks à la réouverture.
- **Export attesté** (`journal-operator.mjs export`) : sonde le portail sur l'URL de production (fermé = 503 et
  texte exact), refuse s'il est ouvert, exporte, sonde à nouveau, applique le fichier de décisions, puis conserve
  le rapport dans le journal (`export/<exportId>/report`, création seule, jamais remplacé, relu pour confirmation).
  Chaque passage laisse son rapport, activable ou non.
- **Activable** seulement si : toutes les énumérations sont complètes, sans anomalie ni entrée incertaine
  (`report.succeeded`) ; portail fermé avant ET après ; chaque exception (`unrecoverable`) porte une décision
  explicite. Une décision pour une référence absente du rapport fait rejeter tout le fichier (rapport conservé,
  non activable). L'exécution revérifie ces conditions à chaque lecture (cache positif ≤ 5 min).
- **Révocation** (`revoke`) : `export/<exportId>/revoked`, création seule, définitive. L'export ne peut plus jamais
  mettre le journal en service ; une réactivation exige un nouvel export.
- **Rien n'est détruit** : ni migration, ni enregistrement du journal, ni droit en base. Les hommages de test
  restent en place ; leurs exceptions éventuelles se décident « donnée de test ».

### Préalables (poste opérateur, Node 24)

Variables, pour la seule intervention, jamais dans l'hébergement : `HERITAGE_DELETION_BLOBS_SITE`,
`HERITAGE_RECOVERY_BLOBS_TOKEN` (créé pour l'intervention puis révoqué), `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (base B), `HERITAGE_PREMIUM_JOURNAL_PRODUCTION_URL`
(URL https publique du site). Commande :

```bash
node --import ./scripts/premium-journal/register.mjs scripts/premium-journal/journal-operator.mjs <commande>
```

Codes de sortie : 0 réussite ; 1 résultat non conforme (non activable, solde incomplet…) ; 2 refus (configuration
absente, portail ouvert, fichier de décisions illisible). Rien de secret n'est imprimé.

### Séquence de mise en service (chaque étape sur mission QG nommée)

1. **Fermer le portail** : retirer `HERITAGE_RECOVERY_RELEASE` du site `hommages` (production) et redéployer.
   Contrôle : la page d'accueil de production répond 503 « Service temporairement indisponible. ».
2. **Migrations distantes sur B** : `20261221090000_chef10_s2b_premium_journal.sql` puis
   `20261221120000_chef14_s2r1_premium_access_events_read.sql`, par le paquet SQL Editor du §7.2 (empreintes
   vérifiées par chaque bloc).
3. **Déployer le code S2** avec `HERITAGE_PREMIUM_JOURNAL` non posé (portail toujours fermé).
4. **Export** : `export` sans fichier. Lire le résumé : `succeeded`, `anomalies`, `unresolved`, `exceptions`.
   - `unresolved` non vide ou énumération `incomplete` : relancer `export` (idempotent).
   - `anomalies` : décision humaine avant toute suite (rien n'est corrigé automatiquement).
   - `exceptions` : rédiger `decisions.json` `{ "<ref>": "<décision>" }` (3 à 200 caractères ; par exemple
     « donnée de test, aucun droit commercial »), puis `export decisions.json` jusqu'au code 0 (`activatable: true`).
   Noter l'`exportId` imprimé ; `status <exportId>` doit répondre `active`.
5. **Mise en service** : poser `HERITAGE_PREMIUM_JOURNAL=enabled` et `HERITAGE_PREMIUM_JOURNAL_EXPORT=<exportId>`,
   remettre `HERITAGE_RECOVERY_RELEASE` (même valeur), redéployer. Aucune consommation n'a pu avoir lieu entre
   l'export et cette étape : le portail est resté fermé.
6. **Contrôles** : site servi (200) ; `commerce-reconcile` au prochain passage : 200 sans
   `premium_journal_not_activated` ni `premium_journal_sweep_incomplete` ; première activation de clé de test
   journalisée (`key/<droit>` consommé).

### Retour arrière (sans perte de droit ni de preuve)

1. **Fermer le portail** (comme l'étape 1) : plus aucune nouvelle opération.
2. **Solder** : `settle` jusqu'au code 0 (aucune opération incertaine ni anomalie dans la fenêtre de 35 jours).
3. **Révoquer** : `revoke <exportId> "<motif>"` ; `status <exportId>` répond `export_revoked`.
4. Retirer `HERITAGE_PREMIUM_JOURNAL` et `HERITAGE_PREMIUM_JOURNAL_EXPORT` ; **conserver** migrations et journal.
5. **Rouvrir** : remettre `HERITAGE_RECOVERY_RELEASE`, redéployer. Les parcours antérieurs reprennent ; les droits
   consommés par le journal restent consommés en base, les preuves restent dans le journal.
6. **Réactivation** ultérieure : reprendre la séquence de mise en service à l'étape 1 avec un **nouvel** export.
   Une réclamation de clé libérée dans le journal mais consommée entre-temps par un parcours antérieur est signalée
   comme exception à décider, jamais réécrite.

### Réserves

- La fermeture et la réouverture par retrait puis remise de la libération n'ont pas été exécutées en conditions
  réelles ; elles reposent sur le comportement qualifié de `heritageTrafficAllowed` et de `proxy.ts`.
- La sonde vérifie la page d'accueil publique ; elle ne prouve pas l'absence d'un autre point d'entrée hors
  `proxy.ts` (les tâches planifiées vérifient elles-mêmes le portail).
- Chaque intervention exige un jeton Blobs d'opérateur créé puis révoqué (aucune maintenance récurrente).

## 7. Intégration et qualification opérationnelle (GO QG du 21 décembre 2026)

### 7.1 Intégration GitHub

PR `claude/s2-raccordement` → `main` (avance rapide depuis `27e1126`). Contrôles obligatoires : job CI
« Lint · Test · Types » et « PostgreSQL jetable » (`db:test`, toutes les migrations dont S2). La fusion relève de
l'autorisation PO. Le déploiement publié de `hommages` est **verrouillé** (`locked`, publication automatique
arrêtée) : la fusion construit un déploiement de `main` sans le publier.

### 7.2 Paquet SQL Editor B (`supabase/installation/s2-sql-editor/`)

| Fichier | Rôle | Attendu |
| --- | --- | --- |
| `00_etat_avant_installation.sql` | état de l'historique (lecture seule) | uniquement OK |
| `00b_test_transport.sql` | les deux textes arrivent intacts | 2 OK |
| `supabase/verifications/chef14_s2_preflight.sql` | départ 90 versions, corps et contraintes remplacés identiques au dépôt, données compatibles | 12 OK, 4 INFO (à noter) |
| `01_installation_20261221090000_chef10_s2b_premium_journal.sql` | S2-B, tout ou rien | « OK — étape 1/2 » |
| `02_installation_20261221120000_chef14_s2r1_premium_access_events_read.sql` | S2-R1, tout ou rien | « OK — étape 2/2 » |
| `supabase/verifications/chef14_s2_postflight.sql` | corps, sécurité, droits par rôle, contraintes, index, aucune donnée réécrite | 36 OK, 4 INFO **identiques** au préflight |
| `99_etat_apres_installation.sql` | historique et empreintes enregistrées | uniquement OK |

Chemin court (§7.3) : seuls le préflight, `01`, `02` et le postflight sont requis ; `00`, `00b` et `99` restent
disponibles en cas de doute. Aucun bloc de retour arrière : le retour arrière S2 garde le schéma (§6). Générés par
`scripts/db/build-sql-editor-installation.py --lot s2` ; essai local : `bash scripts/db/test-s2-sql-editor-installation.sh`
(refus ordre, double application, texte altéré, objet présent, corps divergent ; équivalence stricte avec `psql -f`,
droits compris ; données existantes intactes). Compatibilité du runtime publié `27e1126` avec le schéma migré :
sa suite `db:test` complète rejouée avec les deux migrations ajoutées (retour au déploiement précédent possible).

### 7.3 Chemin court retenu (Chef 14, 22 décembre 2026)

HERITAGE est en construction, sans client ni historique de vente, Stripe Live fermé. Seules restent les contraintes
techniques : export portail fermé (exigé par le code de mise en service), une publication pour fermer et une pour
rouvrir (Netlify ne lit une variable modifiée qu'au déploiement suivant), préflight et postflight (un corps de
production divergent serait écrasé sans être vu), export hors Netlify. Abandonnés : fermeture pendant les
migrations (compatibilité du runtime publié avec le schéma migré prouvée), publication intermédiaire drapeau éteint,
fichiers `00`, `00b` et `99` (redondants avec les contrôles de chaque bloc et le pré/postflight), répétition d'un
retour arrière réel (mécanisme testé localement, procédure du §6 conservée).

**Ordre définitif des opérations**

| # | Site | Opération | Qui | Attendu |
| --- | --- | --- | --- | --- |
| 1 | ouvert | SQL Editor, projet B : `chef14_s2_preflight.sql`, `01_…`, `02_…`, `chef14_s2_postflight.sql` | PO | 12 OK + 4 INFO ; « OK — étape 1/2 » ; « OK — étape 2/2 » ; 36 OK + 4 INFO identiques |
| 2 | ouvert | Fusion de la PR #177 (le déploiement construit n'est pas publié : publication verrouillée) | PO | CI verte |
| 3 | **fermé** | Netlify `hommages` : copier en lieu sûr puis retirer `HERITAGE_RECOVERY_RELEASE` ; « Trigger deploy » ; publier ce déploiement | PO | accueil en 503 |
| 4 | fermé | Sondes 503 : `/`, `/activate`, `/owner/cle`, `/admin`, `POST /api/stripe/webhook`, `POST /api/mux/webhook`, `/api/etsy/callback` | agent | 503 partout |
| 5 | fermé | Export local (§7.4) ; s'il reste des exceptions, l'agent rédige `decisions.json` et l'export est relancé | PO (poste) | code 0, `activatable: true`, `exportId` |
| 6 | **ouvert** | Netlify : `HERITAGE_PREMIUM_JOURNAL=enabled`, `HERITAGE_PREMIUM_JOURNAL_EXPORT=<exportId>`, remettre `HERITAGE_RECOVERY_RELEASE` (même valeur) ; « Trigger deploy » ; publier | PO | site en 200 |
| 7 | ouvert | Révoquer le jeton Netlify de l'étape 5 ; fermer le terminal | PO | — |
| 8 | ouvert | Recette : clé de test activée, ressaisie refusée, paiement Stripe **test** ; `chef14_s2_qualification.sql` | PO + agent | 5 OK ; dates identiques au journal |

La fenêtre de fermeture ne couvre que les étapes 3 à 6. L'étape 8 utilise `inspect` (étape 5 relancée avec un
nouveau jeton seulement si l'agent ne peut pas conclure avec la requête de qualification).

### 7.4 Export local (étape 5)

Pourquoi local : le jeton Netlify personnel n'a pas de portée limitée au site (il agit pour tout le compte ;
seule une date d'expiration se choisit) ; enregistré dans l'environnement de l'agent, il y resterait jusqu'à
suppression manuelle, tout comme la clé service_role, dont la révocation imposerait de la renouveler aussi en
production. En local, les deux valeurs ne vivent que dans le terminal, sans fichier ni historique. Aucun coût.

Prérequis : Node 24, Git. Netlify : User settings → Applications → Personal access tokens → nouveau jeton,
expiration la plus courte proposée. Supabase B : Project Settings → API → clé `service_role`.

```bash
git clone https://github.com/ramotte11-ops/heritage-bulder.git && cd heritage-bulder && npm ci
```

```bash
read -rsp "Jeton Netlify : " HERITAGE_RECOVERY_BLOBS_TOKEN && echo && export HERITAGE_RECOVERY_BLOBS_TOKEN
```

```bash
read -rsp "Clé service_role B : " SUPABASE_SERVICE_ROLE_KEY && echo && export SUPABASE_SERVICE_ROLE_KEY
```

```bash
export HERITAGE_DELETION_BLOBS_SITE=1a37a8ff-e8ca-4bf5-bb42-573319239635 NEXT_PUBLIC_SUPABASE_URL=https://nudqzbdfnjzlnyffllgs.supabase.co NEXT_PUBLIC_SUPABASE_ANON_KEY=inutilise HERITAGE_PREMIUM_JOURNAL_PRODUCTION_URL=https://app.herelys.com
```

```bash
node --import ./scripts/premium-journal/register.mjs scripts/premium-journal/journal-operator.mjs export
```

Transmettre le résumé imprimé (aucun secret). Avec exceptions : enregistrer `decisions.json` fourni par l'agent
dans le dossier, puis relancer la dernière commande suivie de ` decisions.json`. Ensuite : révoquer le jeton
(étape 7) et fermer le terminal. `NEXT_PUBLIC_SUPABASE_ANON_KEY` est exigée au chargement mais jamais envoyée.

### 7.5 Réserves et ce qui n'est pas rejoué en réel

- **Restauration de B** : aucune restauration réelle (destructive pour la production, coût). La récupération des
  droits après restauration est qualifiée sur base jetable : `sql-integration.test.ts` (recréation de la base depuis
  une copie, rejeu du journal) et banc Codex (rejeu daté, échéance, suppression non ressuscitée).
- **HH1 géré** : la porte HH1 est fermée en production ; croisement Stripe/HH1 qualifié par le banc Codex
  (« courses Stripe/HH1 et clé historique ») et `db:test`.
- **Retour arrière** : non répété en production ; procédure du §6 inchangée (nouvelle fermeture, `settle`,
  `revoke`, nouveau jeton d'intervention).
- **Fermeture et réouverture par la libération** : exécutées pour la première fois aux étapes 3 et 6 ; les sondes
  de l'étape 4 et le contrôle de l'étape 6 en tiennent lieu de qualification.
- **Commande d'export** : rédigée pour macOS ou Linux ; sous Windows, utiliser WSL ou demander l'équivalent.
