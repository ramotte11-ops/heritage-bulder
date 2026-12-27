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
| `commerce-reconcile` | `netlify/functions/commerce-reconcile.mts` → `scheduledJournalRecovery` | Production publiée seulement, indépendamment de l'environnement commercial, isolée (try/catch) : reprise de routine + balayage 35 jours (`runJournalPass`) + anomalies vers `open_premium_journal_anomaly_v1` ; portail fermé : 503 ; durée bornée et ligne `premium_journal` à chaque passage (§4.1) |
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
Depuis CI-01, le job CI « PostgreSQL jetable » exécute ce script à chaque PR et sur `main`, avec les suites HH1
(`lib/entitlement/hh1-*.test.ts`). `scripts/ci/test-report-guard.mjs` refuse tout test ignoré non déclaré, et le job
requis « Build » échoue si le job PostgreSQL n'a pas réussi.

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

### 4.1 Durée d'un passage et fausse anomalie (QG-QUAL-01, 27 décembre 2026)

**Cause des interruptions de `commerce-reconcile`.** La reprise lisait les 35 index quotidiens un par un, puis chaque
entrée l'une après l'autre : 10,7 s le 22 décembre avec un journal presque vide (§7.3, étape 6), 14,4 s le 27. De plus,
chaque échéance déjà journalisée était réinscrite chaque jour dans l'index du jour : le passage s'allongeait tout seul.
Netlify coupe l'appel planifié à 15 s, sans ligne de journal, puis le rejoue jusqu'à trois fois.

**Correction**, sans changement du moteur, des entrées ni de leur format :

- douze entrées traitées à la fois en routine (`bounded-work.ts`) ; une restauration garde son ordre strict ;
- une échéance déjà journalisée est comparée, jamais réécrite ;
- arrêt à 9,5 s, deux secondes pour remonter les anomalies, réponse 500 à 13 s si une étape se fige ;
- jours récents d'abord, puis un tour de trois jours, puis le reste (contrat §7.1) ;
- le rapprochement commercial tourne en même temps que le journal et s'arrête à 11 s au plus.

Mesure sur horloge simulée, aux délais relevés en production (liste 300 ms, lecture 120 ms, écriture 160 ms, base 80 ms) :

| Ventes par jour | Avant | Après |
| --- | --- | --- |
| 0 | 10,7 s | 2,1 s, 35 jours |
| 1 | 54 s | 4,7 s, 35 jours |
| 3 | 141 s | 6,9 s, 35 jours |
| 10 à 30 | 446 s et plus | 9,5 s ; 35 jours couverts en 55 minutes |
| 40 et plus | — | 500 et `premium_journal_sweep_incomplete` : le volume dépasse un passage |

Chaque passage écrit une ligne `{"event":"premium_journal","status":"done","days":36,"window":36,…,"ms":…}` : des
nombres seulement. C'est elle qui donne la durée réelle après publication.

**Fausse anomalie P1 corrigée.** Un hommage payé avant sa première publication est journalisé sans échéance. Un
événement Stripe relu après la publication (remboursement, répétition) présentait la même attribution avec son
échéance : le journal concluait à une « référence journalisée avec d'autres valeurs » et ouvrait un incident bloquant.
Seules les valeurs de l'attribution (hommage, propriétaire, date) sont désormais comparées, comme le fait déjà le
balayage.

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
  indisponible. » et les tâches planifiées `recovery_locked`. **Fermer** = modifier la valeur de production de
  `HERITAGE_RECOVERY_INCIDENT` (un seul caractère ; la libération, secrète et non consultable, n'est jamais touchée)
  puis redéployer ; **rouvrir** = recoller la valeur d'origine exacte puis redéployer (procédure exécutée le
  22 décembre 2026, §7.3). Aucune consommation n'est possible portail fermé ; Stripe rejoue ses webhooks à la réouverture.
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

### 7.3 Chemin court exécuté (22 décembre 2026)

HERITAGE est en construction, sans client ni historique de vente, Stripe Live fermé. Seules restent les contraintes
techniques : export portail fermé (exigé par le code de mise en service), une publication pour fermer et une pour
rouvrir (Netlify ne lit une variable modifiée qu'au déploiement suivant), préflight et postflight, export hors
Netlify. Abandonnés : fermeture pendant les migrations (compatibilité du runtime publié avec le schéma migré
prouvée), publication intermédiaire drapeau éteint, fichiers `00`, `00b` et `99`, répétition d'un retour arrière réel.

**Procédure réellement exécutée**

| # | Site | Opération | Résultat constaté |
| --- | --- | --- | --- |
| 1 | ouvert | SQL Editor, projet B : préflight, `01`, `02`, postflight | 92 migrations ; postflight 36 OK, aucune anomalie |
| 2 | ouvert | Fusion de la PR #177 (squash) | `main` = `db8650d` (arbre identique à `7d2c7cc`) |
| 3 | **fermé** | `HERITAGE_RECOVERY_INCIDENT` (production) : dernier caractère modifié, valeur d'origine sauvegardée ; `HERITAGE_RECOVERY_RELEASE` intact ; déploiement `6b2aa0fd…` publié (16 h 12 UTC), verrouillé | — |
| 4 | fermé | Sondes externes (agent) : `/`, `/activate`, `/owner/cle`, `/admin`, `/login`, `POST /api/stripe/webhook`, `POST /api/mux/webhook`, `/api/etsy/callback`, action serveur | 503 « Service temporairement indisponible. » partout |
| 5a | fermé | Export local (PowerShell, poste PO) avec la clé JWT `service_role` | `6333c8d7-…` : quatre énumérations `incomplete` (B a désactivé les clés legacy : 401) ; archivé, non activable |
| 5b | fermé | Même commande avec la clé **`sb_secret_` existante** de B (aucune création, rotation ni réactivation) | `f58b780f-…` : énumérations complètes, aucune anomalie, neuf exceptions « redeemed without an activation key » |
| 5c | fermé | Script de décisions (contrôle : exactement neuf exceptions de cette nature) : « Donnee de test, aucun droit commercial (decision PO, marketplaces abandonnees), droit conserve » | **`f4c07835-240a-43ed-a345-1d77e1ab90f9` activable** |
| 6 | **ouvert** | `HERITAGE_RECOVERY_INCIDENT` restauré ; `HERITAGE_PREMIUM_JOURNAL=enabled` et `HERITAGE_PREMIUM_JOURNAL_EXPORT=f4c07835-…` (production seulement) ; déploiement `6b2aafea…` publié (17 h 18 UTC), verrouillé | pages en 200 ; `commerce-reconcile` 17 h 20 : 204 en 10,7 s (journal en service, balayage complet), aucune erreur |
| 7 | ouvert | Révocation des jetons temporaires, nettoyage de la session PowerShell | confirmé par la PO |
| 8 | ouvert | Qualification réelle par clé de test (§7.5), 23 décembre | **réussie** après contournement exceptionnel du défaut D-S2-1 (§7.5) |

Les exports `6333c8d7-…` et `f58b780f-…` restent archivés, non activables, sans effet. Contrôle Stripe test reporté
à la qualification commerciale (Chef 10) : en production, le webhook répond 503 `{"ok":false}` (configuration
commerce absente, refus voulu). Page racine `app.herelys.com` : page de fondation technique, antérieure à S2 ;
redirection confiée au Chef 10.

### 7.4 Export local (étape 5)

Pourquoi local : le jeton Netlify personnel n'a pas de portée limitée au site (il agit pour tout le compte ;
seule une date d'expiration se choisit) ; enregistré dans l'environnement de l'agent, il y resterait jusqu'à
suppression manuelle, tout comme la clé service_role, dont la révocation imposerait de la renouveler aussi en
production. En local, les deux valeurs ne vivent que dans le terminal, sans fichier ni historique. Aucun coût.

Prérequis : Node 24, Git. Netlify : User settings → Applications → Personal access tokens → nouveau jeton,
expiration la plus courte proposée. Supabase B : Project Settings → API Keys → **clé secrète `sb_secret_…`
existante** (les clés legacy JWT sont désactivées sur B ; la ranger dans `SUPABASE_SERVICE_ROLE_KEY`, que
`@supabase/supabase-js` 2.112 envoie dans l'en-tête `apikey`). Exécuté le 22 décembre sous PowerShell : variables
`$env:…` équivalentes aux commandes ci-dessous ; fichier de décisions écrit en UTF-8 **sans BOM**.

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

### 7.5 Qualification réelle par clé de test (étape 8)

0. Aucun droit disponible sur B (préflight) : en créer **un seul**, neuf, sans clé, sans propriétaire, sans toucher
   aucun droit existant. SQL Editor B (une instruction ; noter l'identifiant renvoyé) :

   ```sql
   insert into public.entitlements (source, external_order_id, offer_id, access_level)
   values ('direct', 'recette-s2-cle-test-20261222', 'intemporel', 'complet')
   returning id, status, access_level;
   ```

   Attendu : une ligne `available | complet`. Le libellé `external_order_id` le désigne comme donnée de recette ;
   relancer l'instruction échoue (unicité `source, external_order_id`), elle ne peut pas créer de doublon. Répété en
   base jetable migrée (92 versions) : insertion acceptée par les gardes HH1 et journal, puis remplacement de clé
   `replaced`.
   **Défaut D-S2-1 (constaté en recette le 23 décembre)** : « Remplacer la clé » sur un droit **sans clé** répond
   une erreur serveur (500, requête Netlify `01MAHW0FXQKMD62CCW5YDWKZK3`, 16:33:35 UTC). Le chemin journalisé
   (`journaledAdminEntitlementRepository`, `lib/premium-journal/wiring.ts`) répond `noActivationKey` dès que
   l'empreinte courante est nulle, réponse que `replaceEntitlementActivationKeyAsAdmin`
   (`lib/admin/admin-mutations.ts`) ne prévoit pas pour un remplacement et transforme en exception. Aucune écriture
   (exception levée avant le journal et avant la base ; reproduit en local). Avant S2, la fonction SQL
   `admin_mutate_activation_key` acceptait ce cas ; la répétition en base jetable l'appelait directement, sans le
   journal, d'où le défaut non vu.

   **Contournement exceptionnel (autorisé par la PO, appliqué une fois au droit `091fd3be-…`)** : empreinte
   provisoire aléatoire, à laquelle aucune clé ne correspond, puis remplacement normal (audité et journalisé) :

   ```sql
   update public.entitlements
      set activation_key_hash = encode(sha256(convert_to(gen_random_uuid()::text || clock_timestamp()::text, 'UTF8')), 'hex')
    where id = '<identifiant>'
      and status = 'available' and activation_key_hash is null and owner_id is null
   returning status, length(activation_key_hash);
   ```

   Correctif logiciel **obligatoire avant ouverture commerciale** (réserve R-1, §7.6).
1. Administration → recherche « ID de droit (entitlement) » → identifiant noté → « Remplacer la clé » (clé affichée
   une fois ; action admin journalisée).
2. Compte famille de test → `/activate` → saisie de la clé → hommage Premium créé.
3. Ressaisie de la même clé (même compte puis un autre hommage) → refus, rien consommé.
4. SQL Editor B : `chef14_s2_qualification.sql` → bloc A : 5 OK ; relevé : la clé de l'essai en `redeemed`,
   « journal oui », date de consommation à la microseconde ; noter son identifiant.
5. Preuve directe, sans jeton : interface Netlify → projet `hommages` → Blobs → store
   `heritage-premium-journal-v1` → entrée `key/<identifiant du droit>` : `state: "consumed"` (l'état `rekeyed`
   laissé par l'étape 1 a été remplacé), `outcome.at` identique à la date du relevé, `outcome.memorialId` = hommage
   créé ; aucune entrée nouvelle pour les tentatives refusées de l'étape 3. Sans vue Blobs : `inspect key <identifiant>` (§7.4, nouveau jeton révoqué après).

### 7.6 Réserves et ce qui n'est pas rejoué en réel

- **R-1 — état au 24 décembre 2026 : corrigé et vérifié en local, non publié** (`docs/r2-qualification-stripe-hh1.md`
  §1). Énoncé d'origine — défaut D-S2-1, correctif obligatoire avant ouverture commerciale : le chemin journalisé doit accepter
  le remplacement de clé d'un droit disponible sans clé (comme `admin_mutate_activation_key`), avec un test passant
  par `journaledAdminEntitlementRepository`. D'ici là, aucun droit ne doit être créé sans clé hors recette ; le
  contournement du §7.5 reste exceptionnel et soumis à l'accord de la PO.
- **R-2 — Stripe/HH1** (préparée, `docs/r2-qualification-stripe-hh1.md`) : qualification croisée en réel maintenue dans le chantier commercial (Chef 10), avant
  ouverture commerciale ; en production le webhook répond 503 (configuration commerce absente, refus voulu).
- **R-3 — corrigée, à publier** : la page racine `app.herelys.com` mène à l'espace famille (`/owner`), qui demande la
  connexion. La surveillance du site l'accepte ; la fermeture du portail répond toujours 503 à cette adresse.
- **R-4 — corrigée** : `export`, `settle` et `recover` nomment chaque accès refusé par la base (« entitlements : HTTP
  401 »), sans adresse ni secret.

- **Restauration de B** : aucune restauration réelle (destructive pour la production, coût). La récupération des
  droits après restauration est qualifiée sur base jetable : `sql-integration.test.ts` (recréation de la base depuis
  une copie, rejeu du journal) et banc Codex (rejeu daté, échéance, suppression non ressuscitée).
- **HH1 géré** : la porte HH1 est fermée en production ; croisement Stripe/HH1 qualifié par le banc Codex
  (« courses Stripe/HH1 et clé historique ») et `db:test`.
- **Retour arrière** : non répété en production ; procédure du §6 inchangée (nouvelle fermeture, `settle`,
  `revoke`, nouveau jeton d'intervention).
- **Fermeture et réouverture** : exécutées le 22 décembre par modification puis restauration de
  `HERITAGE_RECOVERY_INCIDENT` ; qualifiées par les sondes de l'étape 4 et les contrôles de l'étape 6.
- **Activation du journal** : preuve directe obtenue à l'étape 8 (§7.7).
- **Commandes sous Windows** : équivalents PowerShell au §8.

### 7.7 Recette réelle du 23 décembre 2026 et verdict S2

Droit de recette `091fd3be-bac6-472c-ba60-17884aca875c` (créé `available | complet`, sans clé), résultats PO :

| Contrôle | Résultat |
| --- | --- |
| Empreinte provisoire (contournement D-S2-1) | réussie |
| « Remplacer la clé » | réussi (clé affichée une fois) |
| Activation `/activate` | hommage Premium créé |
| Seconde utilisation de la clé | retour au Builder, aucun nouvel hommage |
| Journal (interface Blobs Netlify, `key/091fd3be-…`) | `state: "consumed"`, `result: "converted"`, `term: null` |
| Supabase B | `redeemed` |
| Propriétaire | identique dans le journal et en base |
| Date de consommation | strictement identique : `2026-12-23T16:49:08.677305Z` |

**Unicité de l'attribution** : une seule entrée de consommation pour ce droit, un seul hommage rattaché ; la seconde
utilisation n'a produit ni hommage ni consommation (même demande reconnue, renvoi vers l'existant). `term: null` est
attendu : l'échéance naît à la première publication de l'hommage et sera journalisée à ce moment ou par le
balayage de routine.

**Verdict S2 : CLÔTURÉ**, sous les réserves R-1 à R-4 et celles listées ci-dessus (restauration de B et retour
arrière non rejoués en réel). Livré en production : migrations S2-B et S2-R1 (B, 92 versions, postflight 36 OK),
code `db8650d` publié et verrouillé, export activable `f4c07835-240a-43ed-a345-1d77e1ab90f9`, journal en service
avec preuve directe, données et hommages existants conservés. **Ouverture commerciale subordonnée à R-1 et R-2.**

## 8. Finalisation du 25 décembre 2026

### 8.1 Ce qui change

- **Preuve d'incident en base** (`20261226090000`) : `consume_activation_key_v2`, `replay_premium_grant_v1` et
  `restore_premium_term_v1` refusent (`HH423`) un incident inventé, jamais rejoué, clos ou périmé. Même contrôle que
  les cadeaux. Une libération attend la restitution en cours. Le fonctionnement ordinaire ne change pas.
- **Ordre de restitution** : les clés retenues ou interrompues passent après les paiements et attributions. Avant,
  une clé retenue après un paiement prenait sa place à la restauration : paiement refusé, date Premium changée.
- **Commande `recover`** : la récupération complète existait sans moyen de la lancer.

### 8.2 Récupérer les droits après une restauration

Place dans la procédure `docs/11e-3-b-5-restauration.md` : **après** `replay`, **avant** `release`, site fermé.

1. Base restaurée : appliquer les migrations manquantes, puis `deletion-recovery.mjs replay`.
2. Lancer `recover` (ci-dessous). Les hommages supprimés viennent de la borne signée et des reçus, jamais d'une saisie.
3. Code 0 et `"clean": true` : poursuivre. Sinon **ne pas libérer** :
   - `unresolved` : accès ou réponse perdue. Relancer la même commande, elle reprend où elle s'est arrêtée ;
   - `anomalies` : décision au cas par cas. Une clé retenue dont le paiement manque au journal se traite depuis Stripe.
     Une anomalie reste au bilan de cet incident, même une fois traitée : la décision est à consigner au dossier.
4. Poursuivre `inventory`, `qualify`, `release`.

Sous PowerShell, dans le dossier du dépôt (`npm ci` fait). Les secrets sont saisis masqués et ne vivent que dans ce
terminal :

```powershell
function Lire($n) { [Net.NetworkCredential]::new('', (Read-Host $n -AsSecureString)).Password }
$env:HERITAGE_RECOVERY_BLOBS_TOKEN = Lire 'Jeton Netlify'
$env:SUPABASE_SERVICE_ROLE_KEY = Lire 'Cle sb_secret de la base'
$env:HERITAGE_DELETION_BLOBS_SITE = '1a37a8ff-e8ca-4bf5-bb42-573319239635'
$env:NEXT_PUBLIC_SUPABASE_URL = 'https://nudqzbdfnjzlnyffllgs.supabase.co'
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY = 'inutilise'
$env:HERITAGE_PREMIUM_JOURNAL_PRODUCTION_URL = 'https://app.herelys.com'
```

Ces variables suffisent à `export`, `settle` et `inspect`. `recover` demande en plus :

```powershell
$env:HERITAGE_DELETION_RECEIPT_KEY = Lire 'Cle des recus de suppression'
$env:HERITAGE_RECOVERY_INCIDENT = Read-Host 'Identifiant de l incident'
$env:HERITAGE_RECOVERY_CUT_FILE = Read-Host 'Chemin du fichier incident.cut'
$env:HERITAGE_RECOVERY_OPERATOR_PUBLIC_KEY = Get-Content -Raw (Read-Host 'Chemin de la cle publique operateur')
```

```powershell
node --import ./scripts/premium-journal/register.mjs scripts/premium-journal/journal-operator.mjs recover
```

Si la base a été restaurée dans un autre projet Supabase, mettre son adresse dans `NEXT_PUBLIC_SUPABASE_URL` : la borne
signée doit la désigner, sinon refus. Sous Windows PowerShell, `>` écrit en UTF-16, illisible
ici : produire la borne et le permis avec `| Out-File -Encoding ascii <fichier>`. Ensuite, révoquer le jeton et fermer le terminal. Commandes PowerShell non
exécutées sous Windows à ce jour.

### 8.3 Preuves (base jetable, 97 versions)

| Preuve | Commande |
| --- | --- |
| Sept appels refusés dans six états, rien d'écrit ; incident ouvert accepté ; libération concurrente. Le même banc **échoue** sans la migration | `scripts/db/premium-journal-integration.sh` |
| Paiement puis clé retenue, activation interrompue puis paiement : restauration identique. **En échec** avant le correctif d'ordre | même commande, « S2 final » |
| Installation complète 92 → 97, refus, retour arrière exact, réinstallation | `scripts/db/test-s2f-sql-editor-installation.sh` |
| Répétition sur une copie : dates identiques, univers et cadrages conservés, production sans aucune écriture (101 versions) | `scripts/db/premium-journal-integration.sh`, « QG-QUAL-01 » |

### 8.4 Répéter une restauration sans toucher à la production

`recover` écrit dans le journal, et `cut` gèle la base source : aucun des deux ne convient à un essai. La répétition
(QG-QUAL-01) lit une fois le journal et le registre des suppressions de production, les garde en mémoire et les rejoue
sur une **copie** de la base. Aucun site Netlify temporaire, aucune fermeture, aucune écriture en production. Elle
refuse l'adresse de la production et celle de l'ancien projet.

1. Supabase, projet de production, *Database > Backups > Restore to a new project* : créer la copie, noter son adresse.
   Si la sauvegarde précède les migrations du Chef 13, coller d'abord
   `supabase/installation/c13-sql-editor/01_installation_groupee.sql` dans la copie.
2. Dans le terminal PowerShell du § 8.2, **avec l'adresse et la clé `sb_secret` de la copie** :

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL = Read-Host 'Adresse de la COPIE'
$env:SUPABASE_SERVICE_ROLE_KEY = Lire 'Cle sb_secret de la COPIE'
$env:HERITAGE_DELETION_REGISTER_EPOCH = Read-Host 'Epoque du registre'
$env:HERITAGE_DELETION_RECEIPT_KEY = Lire 'Cle des recus de suppression'
```

```powershell
node --import ./scripts/premium-journal/register.mjs scripts/premium-journal/restore-rehearsal.mjs
```

3. La commande donne un texte à coller dans le SQL Editor de la copie. Collé dans une autre base, il s'arrête sans rien
   modifier. Une fois la ligne `OK` affichée, taper `oui`.
4. Attendu : `"reussie": true`, zéro anomalie, zéro entrée non résolue. Faire ensuite les contrôles qui ont besoin de la
   copie, puis seulement la supprimer, avec le jeton Netlify.

La répétition prouve aussi que la clé des reçus conservée hors de Netlify ouvre bien le registre. Elle ne prouve pas la
connexion directe de `deletion-recovery.mjs` ni la réouverture d'un site.

**Ce qui revient (REST-ART-01).** La base restaurée garde l'univers, l'ambiance, le cadrage par collection et la version
publiée de chaque hommage qu'elle contient ; le journal rend le droit sans y toucher. Un hommage créé **après** la
sauvegarde revient avec son droit, sa date et sa collection, mais sans contenu et en univers universel : la famille choisit
à nouveau son univers. Le journal ne porte volontairement ni identité artistique ni contenu.

### 8.5 Ce qui demande l'environnement officiel

- Installation des cinq migrations sur B et leurs contrôles.
- Registre des suppressions initialisé sur B (ligne INFO) : sans lui, aucune restitution n'est possible.
- Recette administrative, puis recette Stripe TEST (R-1, R-2).
- Restauration réelle d'une sauvegarde de B : jamais rejouée. À faire sur une copie, par la répétition du § 8.4,
  décision séparée (coût de la copie, affiché par Supabase avant confirmation).
