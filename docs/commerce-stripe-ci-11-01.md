# CI-11-01 — commerce Stripe et contrat de fermeture du Chef 11 : statut

**Statut : OUVERT — preuves locales complètes sur le candidat final 10-C.1-I-R1, sous les rôles réels. La décision de levée appartient au Chef 10 avec le Chef 11 ; la qualification opérationnelle réelle (réserves ci-dessous) reste requise.**

## 10-C.1-I-R1 — consolidation finale (candidat 10-C.1-I + correctif Chef 11 11-E.3-D)

- **Correctif intégré sans modification** : la migration Chef 11 `20261210100000_chef11_11e3d_cleanup_execute_grants.sql` (Codex, 11-E.3-D) rend à `service_role` le droit EXECUTE sur `finish_memorial_deletion_purge_v1` (constat F-I-01) et sur `reserve_scheduled_media_cleanup_v1` (constat F-I-02). Ces droits avaient été retirés par le déclencheur C3 lors des redéfinitions de 20261203100000 et 20261203104000. Le correctif ne change aucun corps de fonction, ni le déclencheur C3, ni la RLS, ni aucune migration historique. Il n'accorde rien à PUBLIC, `anon` ou `authenticated`, et aucune option d'octroi à `service_role`.
- **Ordre** : 82 migrations — historique Chef 11, puis commerce 20261210090000–20261210095000, puis 20261210100000. Aucune migration commerce ne redéfinit l'une des deux fonctions : aucune révocation ultérieure. Les privilèges effectifs, relevés après la dernière migration, sont joints à la livraison.
- **C.9 / C.10 sous le rôle réel** : le contournement superutilisateur de 10-C.1-I est retiré. La purge familiale est réclamée (`claim_memorial_deletion_purge_pass_v1`) **et clôturée** (`finish_memorial_deletion_purge_v1`) sous `service_role`, comme par le worker réel. Le contrôle C.9 vérifie le rôle effectif (`current_user = service_role`). Seule la préparation du banc (avancer l'échéance de la file) reste en superutilisateur ; elle est distincte de l'opération métier testée. Les attendus financiers sont inchangés.
- **Non-régression F-I-01 / F-I-02** : le contrat `purge-hardening-contract.sql` du Chef 11 couvre :
  - l'exécution réelle sous `service_role` et le refus sous `anon` et `authenticated` (42501) ;
  - l'absence d'exécution publique et de délégation ;
  - les préconditions métier, l'autre famille, la ressource partagée, le bail périmé, la pierre tombale et R7.

  Il est exécuté tel quel dans la recette PostgreSQL complète.


## 10-C.1-I — qualification sur le candidat combiné (main 0da0dba + commerce 10-C.1-B-R1)

Le contrat du Chef 11 (11-E.3-B.5/B.6, PR #156) est désormais intégré. L'opération historique `confirm` de `owner_memorial_deletion_v1` est **refusée**. Une fermeture définitive suit ce parcours :

1. **Préparation durable** : `prepare_memorial_deletion_v2`, sous le registre qualifié. Elle exécute le `confirm` du 11-C : l'hommage est masqué, la pierre tombale et `permanently_deleted_at` sont posés, l'identité est réservée.
2. **Fermeture des accès** : la même transaction retire l'hommage de toute lecture.
3. **Inscription au registre indépendant** : `claim_memorial_deletion_receipt_v2` attribue le rang, puis `seal_memorial_deletion_receipt_v1` scelle le reçu.
4. **Vérification du reçu** : `finish_memorial_deletion_receipt_v2` contrôle l'empreinte SHA-256 de l'enveloppe et le chaînage du rang.
5. **Finalisation** : la purge est armée.

**Conséquence pour le commerce.** Dès l'**état B** (étape 1), l'hommage est vu comme supprimé par toutes les fonctions commerce. Aucune fonction SQL commerce ni Chef 11 n'a été modifiée, et aucune migration n'a été ajoutée. Les recettes commerce passent désormais par les fonctions réelles du registre : la fixture du Chef 11 `confirm_memorial_deletion_fixture` et le banc `c1a_bench.finalize_deletion`. Rien ne contourne le registre.

### Les deux états

| État | Définition | Contrat vérifié |
|---|---|---|
| **A** | Intention ouverte, non finalisée | Un paiement gagnant accorde les droits. L'intention devenue périmée est refusée (`refused`) et la famille la renouvelle. |
| **B** | Préparation durable faite (`pending`), finalisée ou non | Aucun droit Premium (`refused_deleted`). Aucune URL, aucun rejeu, aucune réutilisation. Encaissement conservé et tracé. Remboursement signalé à la PO (incident P1 `refund_full_payment`), jamais automatique (l'adaptateur n'a aucun droit d'écriture sur les remboursements). Aucune résurrection. |

### Matrice des scénarios

Contrôles : `scripts/db/commerce-e2e/run.ts` (bloc 10-C.1-I) et `scripts/db/commerce-contract.sh` (section C1I).

| # | Scénario | Contrôles | Résultat |
|---|---|---|---|
| 1 | Paiement gagnant avant la préparation durable (A) | E2E C.1 ; SQL C1I C.1 (course réelle sur le verrou de l'hommage, la préparation attend) | Droits accordés, intention périmée `refused`, intention renouvelée → `pending` → `finalized` |
| 2 | Préparation durable gagnant avant le paiement (B) | E2E C.2 ; SQL C1I C.2 (le paiement attend le verrou) | `refused_deleted`, P1, aucun droit, aucun remboursement automatique, finalisation sans effet sur l'encaissement |
| 3 | Paiement reçu pendant l'état préparé, avant finalisation | E2E C.3 (notification perdue, trouvé par le rapprochement) | `refused_deleted`, P1, aucun droit |
| 4 | Création Stripe autorisée, encore en vol | E2E C.4 ; historique (1) | Aucune URL (`memorial_closed`), session expirée chez Stripe |
| 5 | Session découverte après la fermeture | E2E C.5 (état B) ; historique (2) | Enregistrée, expirée chez Stripe, jamais proposée |
| 6 | Rejeu refusé après la fermeture | E2E C.6 (état B) ; historique (5) | Aucun nouvel appel de création, `replay_refused` |
| 7 | Réutilisation Checkout refusée après la fermeture | E2E C.7 (état B) ; R1 (fermeture complète) | Aucune URL, session expirée |
| 8 | Paiement excédentaire après la fermeture | E2E C.8 (2 contrôles) | Rôle `excess`, tracé, incident de remboursement ouvert, droits et fermeture inchangés |
| 9 | Remboursement ou contestation après la purge familiale | E2E C.9 (purge réelle sous `service_role` : `claim_memorial_deletion_purge_pass_v1` puis `finish_memorial_deletion_purge_v1`, rôle effectif vérifié — 10-C.1-I-R1) | Le remboursement donne `refunded`, la contestation donne `disputed`, sur les traces conservées |
| 10 | Conservation des traces commerciales après la purge | E2E C.10 (après la purge sous `service_role`) ; historique (6) | Commande, paiements, objets financiers, écritures (`payment`, `refund`) et incidents conservés et indélébiles |
| 11 | Absence de réactivation par un événement Stripe ancien | E2E C.11 ; historique (7) | Aucun changement d'état, aucun `access.upgraded` |
| 12 | Compatibilité avec les protections de restauration | SQL C1I D (7 contrôles), proxy (503 sur le webhook pendant une restauration), tâche de rapprochement verrouillée | Voir ci-dessous |

### D — Restauration

**Démontré localement**, sur des bases jetables, avec la vraie procédure opérateur :
- une sauvegarde **antérieure** à une fermeture contient l'hommage vivant et sa session encore proposable ;
- la procédure opérateur s'applique dans l'ordre : gel du registre (aucune nouvelle préparation possible), rejeu vérifié des reçus (`restore_memorial_deletion_register_v1`), puis libération avec la seule preuve correspondante ;
- après le rejeu, l'hommage est **refermé**. Aucune session n'est réautorisée : `offerable` est faux et toute nouvelle commande est refusée ;
- un paiement de l'ancienne session retrouvé après le rejeu n'accorde **aucun droit** et fait **réapparaître l'obligation financière** : `refused_deleted`, incident P1, commande conservée ;
- le rejeu est idempotent, et la libération exige la preuve exacte.

**Barrière de trafic.** Entre la restauration de la base et la libération signée, `proxy.ts` (Chef 11) refuse tout trafic HTTP, y compris `/api/stripe/webhook` : 503, `no-store`, et Stripe réessaie. La tâche de rapprochement, qui ne passe pas par le proxy, est désormais verrouillée de la même façon (`scheduledCommerceReconcile` → `recovery_locked`), comme `media-sweep`. C'est l'unique correction applicative de 10-C.1-I. Sans elle, un rapprochement lancé pendant la restauration aurait pu appliquer un paiement à l'hommage encore vivant dans la sauvegarde.

**Non démontrable localement (qualification opérationnelle réelle requise) :**
- un encaissement postérieur à la sauvegarde **et** dont la commande n'existe pas dans la base restaurée. La commande et sa session ne sont retrouvées que par l'inventaire Stripe (les sessions orphelines de la fenêtre) ou par les événements renvoyés par Stripe : délai de renvoi, rétention des événements, couverture de l'inventaire, sous l'hypothèse H-INV ;
- la cohérence entre l'heure de coupure de la sauvegarde Supabase, le registre Netlify Blobs et l'historique Stripe ;
- les vraies sauvegardes Supabase, Storage, Mux et Netlify Blobs (réserves du Chef 11).

**La restauration financière n'est pas déclarée entièrement qualifiée.**

### E — Ordre des verrous

L'ordre reste : hommage → commande → encaissement → écritures et incidents. Les fonctions du Chef 11 prennent le registre **avant** l'hommage, et le commerce ne prend jamais le registre. Un contrôle statique (SQL C1I E) vérifie deux choses :
- aucune fonction commerce ne lit le registre, la file ou les rejeux ;
- aucune fonction de fermeture du Chef 11 ne lit les tables commerce.

Aucun appel réseau n'est fait sous verrou PostgreSQL : chaque RPC est sa propre transaction, et l'écriture Netlify Blobs du registre se fait entre la réclamation et la fin du reçu, hors transaction. Les deux courses réelles (C.1, C.2) n'ont produit aucun interblocage.

## Historique (10-C.1-B / 10-C.1-B-R1)

## Point d'adaptation unique

`public.commerce_checkout_offerable_v1(p_environment, p_order_id)` est consultée par le serveur avant de remettre une adresse de paiement.

| Réponse | Cas |
|---|---|
| `offerable: false`, `memorial_closed` | Hommage supprimé ou archivé |
| `offerable: false`, `already_complete` | Hommage déjà complet |
| `offerable: false`, `deletion_pending` | Intention de suppression en cours |
| `offerable: false`, `incident_open` | Incident financier bloquant |
| `offerable: false`, `not_open` / `unknown_order` | Commande pas ouverte ou inconnue |
| `offerable: true` + adresse | Sinon |

Si l'adresse est refusée, `checkout-service.ts` expire la session chez Stripe.

À la recette commune, les états B.5 s'y brancheront **sans toucher aux fonctions du Chef 11**, de deux façons :
- « préparé » / « accès fermé » → `deletion_pending` ou `memorial_closed` ;
- les mêmes états → `closed` dans `claim_checkout_orders_for_reconcile_v1`, ce qui pose `must_expire`.

## Les 7 cas

Les contrôles sont imprimés par `scripts/db/commerce-e2e/run.ts`. Ils tournent sur la vraie base jetable, avec l'orchestration réelle et un Stripe simulé.

| # | Cas | Scénario actuel | Résultat vérifié | Adaptation B.5 attendue |
|---|---|---|---|---|
| 1 | Création admise avant la fermeture, encore en vol | Intention ouverte **pendant** l'appel de création (`during("createCheckoutSession")`) | URL jamais remise (`refused: deletion_pending`), session expirée chez Stripe, commande `expired / not_applicable` | « préparé » doit répondre non proposable |
| 2 | Session retrouvée après la fermeture | Création à réponse perdue, puis suppression définitive, puis rapprochement : l'inventaire retrouve la session | Session enregistrée, puis expirée chez Stripe au passage suivant (`must_expire`). Aucun droit, hommage toujours supprimé | « accès fermé » doit compter comme `closed` dans la revendication |
| 3 | Paiement pendant l'état préparé | Paiement alors qu'une intention de suppression est ouverte | **Contrat 11-C actuel (C3 accepté)** : droits accordés, l'intention périmée est refusée et doit être renouvelée | **Décision Chef 11 / PO** : avec B.5, un paiement pendant « préparé » devra-t-il être `held` ? `commerce_decide_grant_v1` lit déjà l'état de l'hommage ; la règle devra lire l'état B.5 |
| 4 | Paiement avant la finalisation du registre | Paiement capturé chez Stripe, hommage supprimé, puis notification traitée | `refused_deleted`, incident P1 `refund_full_payment`, argent inscrit, aucune résurrection | Aucune, si « finalisé » ⇒ `permanently_deleted_at` |
| 5 | Rejeu refusé après la fermeture | Création ambiguë, suppression, puis rapprochement | Aucun nouvel appel de création chez Stripe ; `begin_checkout_replay_v1` répond `replay_refused` | « accès fermé » doit fermer le rejeu (`replay_open = false`) |
| 6 | Traces financières conservées | Après le cas 4 | Commande, paiement et écriture comptable présents ; suppression de la commande refusée | Aucune |
| 7 | Aucune résurrection | Notification rejouée et rapprochement après suppression | Hommages toujours supprimés, niveau `avis`, aucun `access.upgraded`, aucun `granted` | Aucune |

S'y ajoutent :
- un contrôle de l'expiration concurrente d'un paiement sur un hommage fermé ;
- les contrôles SQL `C1B CI-11-01` de `commerce-contract.sh` : proposable ou non selon l'intention, la confirmation et l'hommage complet.

## Clarification Chef 10 (10-C.1-B-R1) — deux états à ne pas confondre

**A — Intention de suppression non finalisée.** C'est le contrat historique, vérifié par le cas 3 : un paiement qui gagne la course peut accorder les droits. L'intention devient périmée, et la famille doit la renouveler. L'implémentation actuelle applique ce contrat.

**B — Préparation durable de la fermeture définitive (B.5).** Contrat **cible**, non intégré dans cette mission :
- aucun droit Premium ne doit être accordé ;
- le paiement est conservé, rapproché et signalé pour remboursement **après validation PO** ;
- aucune résurrection.

Le cas 3 décrit l'état A et ne vaut pas pour l'état B.

Points d'adaptation pour B, sans modifier les contrats du Chef 11 ni intégrer B.5 ou B.6 ici :
- `commerce_checkout_offerable_v1` : non proposable. R1 assure que ce contrôle précède **toute** remise d'URL, réutilisation comprise.
- La revendication du rapprochement : `must_expire`.
- Le rejeu : fermé.
- `commerce_decide_grant_v1` : `held` ou refus avec incident de remboursement, comme le cas 4, sans droit.

**CI-11-01 reste ouverte.**

## À trancher à la recette commune

1. **Cas 3** : l'état A garde le contrat actuel. Pour l'état B, la cible (aucun droit, paiement conservé, remboursement après validation PO) reste à implémenter au branchement de B.5.
2. Lequel des états B.5 vaut fermeture pour `offerable`, pour la revendication (`must_expire`) et pour le rejeu.
3. Fusion des scénarios dans `test-local.sh` avec les suites B.5 et B.6.
