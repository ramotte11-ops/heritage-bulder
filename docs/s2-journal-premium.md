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
| Export initial | `operatorInitialExport` (`journal-export.ts`, `supabase-read-model.ts`) | Création seule : consommations antérieures (`legacy`, jamais par-dessus un enregistrement ; une conversion n'est journalisée que prouvée par son événement `activation_key`), attributions Stripe et admin historiques à leur date exacte (RPC S2-R1), échéances des hommages non supprimés ; droits sans clé (Etsy historique) et conversions non prouvables signalés `unrecoverable`, jamais inventés. `succeeded` seulement si toutes les énumérations sont complètes, sans anomalie ni entrée incertaine |

**Drapeau.** Tout le raccordement est inerte tant que `HERITAGE_PREMIUM_JOURNAL` ≠ `enabled` (comportement antérieur
inchangé). Ordre de mise en service : (1) migration Codex appliquée à B par mission QG ; (2) déploiement ;
(3) `operatorInitialExport` rejoué jusqu'à `unresolved` vide ; (4) drapeau posé. Le drapeau posé, sans journal
inscriptible ou portail fermé, aucune clé n'est consommée.

**Verrou anti-branchement.** `no-runtime-import.test.ts` n'autorise plus que six points de raccordement nommés,
et seulement les façades `runtime`, `wiring`, `supabase-read-model` ; le reste du journal, `lib/blobs` et les doubles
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
- Aucune interface d'attribution admin (`adminGrant` prêt, non appelé).
- Consommation `legacy` : non rejouable (anomalie en mode incident, restitution manuelle).

## 5. Dépendances restantes

1. Relecture Chef 10 de la migration S2-R1.
2. Missions QG nommées : migration distante sur B, déploiement, export initial, pose du drapeau.
3. Qualification en conditions réelles (Blobs de production `hommages`, PostgREST, Stripe test).
