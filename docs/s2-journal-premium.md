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
| Composition | `runtime.ts` | `scheduledJournalRecovery` (étape destinée à `commerce-reconcile`, suspendue par `heritageTrafficAllowed`), `operatorFullRecovery` (étape 3 de la procédure Chef 15). **Non importée** |

Le verrou `no-runtime-import.test.ts` reste actif : aucun chemin exécuté par l'application n'importe le journal.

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

## 3. Dépendances restantes

1. **Migration Codex (lot 1)** : §5.1 à §5.5, type d'incident `premium_journal_anomaly` et point d'entrée service
   pour l'ouvrir (`commerce_open_incident_v2` n'est pas exécutable par `service_role`), traçage
   `restored_from_journal`, opérations `legacy` acceptées par `consume_activation_key_v2`.
2. **C4 (Chef 10)** : alignement de `commerce_payment_incompatibility_v1` (§12).
3. **Raccordement (lots 5 à 7)**, après le lot 1 : activation, conversion par clé, confirmation Stripe, actions admin,
   première publication (`journalTerm`), portail `heritageTrafficAllowed` sur ces chemins, étape « journal » dans
   `scheduledCommerceReconcile`, remontée des anomalies, export initial, levée du verrou.
4. **Qualification réelle (lot 8)** et missions QG nommées pour la migration distante et le déploiement (lot 9).
