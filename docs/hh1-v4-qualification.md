# HH1 — Protocole de qualification réelle et budget (B2.6, préparation vague 4)

**Statut :** protocole **préparé**. La qualification réelle fera l'objet d'une **mission distincte**, après
réception de la relecture indépendante. Aucun appel réel n'a été fait. Les campagnes T5-B1 déjà acquises (C1–C8 sur
Netlify Blobs) ne sont **pas** répétées : elles sont réutilisées.

## 1. Environnement requis (mission dédiée, rien n'est créé ici)

- Projet Netlify **dédié** de test, isolé de `hommages`, avec un store Blobs région + cohérence forte.
- Projet Supabase **de test** (jamais A, jamais B), avec les migrations HH1 et le brouillon S3 appliqués **dans ce
  projet seulement**.
- Stripe **mode test** : la clé restreinte du Chef 10 (lecture) et la clé d'ancrage dédiée (PaymentIntents :
  écriture), toutes deux de test.
- Clés HH1 de test générées par la cérémonie en mode test (`docs/hh1-v4-ceremonie.md`), jamais réutilisées en
  production.

## 2. Hypothèses à qualifier

| Hypothèse | Question | Mesure | Critère de succès | Si l'hypothèse échoue |
|---|---|---|---|---|
| H-SUPA | Latence réelle des RPC et des envois Storage (p50 / p99) | 1 000 appels de chaque, sur 3 plages horaires, depuis la région de la fonction | p99 RPC ≤ 450 ms et Storage ≤ 700 ms, hypothèses du modèle | Recalcul du modèle ; `trustAck` ou co-location requis |
| H-STOR | Envoi sur un chemin occupé, `upsert: false` | 50 doubles envois, dont 20 concurrents | HTTP 400 avec `statusCode: "409"`, contenu d'origine intact | Adapter `supabaseObjectStore` ; S2 en mode sûr jusqu'à correction |
| H-ANCHOR | Fusion des métadonnées, relecture immédiate | 200 ancrages, dont 50 rejeux et 20 écrivains **identiques** concurrents | Valeur unique et stable ; relecture immédiate cohérente ; aucune autre clé modifiée | Relecture différée, ou abandon de l'ancrage au profit du témoin tiers |
| H-ANCHOR (réserve Chef 10) | Écrivains de **valeurs différentes** | 20 paires concurrentes A/B, **sur des paiements de test dédiés**, hors chemin de production | **Constat attendu : le dernier écrivain l'emporte**, et l'écrivain écrasé peut avoir lu sa propre valeur. Ce n'est pas un échec : la preuve que l'unicité doit venir de l'amont. La continuité doit signaler `divergent` | — |
| H-KEY-HH1 | Périmètre réel de « PaymentIntents : écriture » | Tentatives : métadonnée (attendu : permis), remboursement, lecture client, session (attendu : refusés) | Seules les opérations PaymentIntent passent | Revoir la clé ; alternative du témoin tiers |
| H-REFUND | États de remboursement observés (`pending`, `succeeded`, `failed`) et leur reflet SQL | Remboursements de test intégraux et partiels, échec simulé si le mode test le permet | La correspondance de `hh1-payment-facts.ts` est vérifiée | Ajuster la correspondance avec le Chef 10 |
| H-HOLD | Autorisation non capturée visible (`captured: false`), puis levée | Cartes de test d'authentification et d'échec | `authorizationHold` puis `released` observés ; `payment.authorization` affiché seulement avec notification acheminable ; notification de clarification reçue une seule fois | Correspondance revue avec le Chef 10 (texte PO inchangé) |
| H-REFUND-MSG | Message de remboursement intégral | Remboursements de test intégraux, avant et après attribution | `refund.confirmed` seulement après `succeeded` ; variante « droits conservés » si attribué ; aucun droit révoqué | Ajuster la correspondance |
| H-PARTIAL | Remboursement partiel avant attribution | Remboursements partiels de test | Attribution intégrale, durée inchangée ; **après** alignement de la règle du Chef 10 | Bloqué tant que le commerce retient l'ordre |
| H-SWITCH | Bascule d'autorité sous trafic | Migration réelle (mission dédiée), 200 commandes traitées par les deux chemins pendant la bascule | Exactement une attribution par commande ; bascule achevée sous délai de verrou explicite | Revoir l'ordre des verrous |
| H-BINDING | Liaison ancrage ↔ commande | 50 paiements ancrés, dont 5 écrasés volontairement (paiements de test dédiés) | Les 5 sont `misbound` et lèvent une alerte P1 ; les 45 autres `bound` | — |
| CR-R5 | Séparation des parts de secours | Tentative de lecture de la part 1 avec les identifiants du projet dédié | Refus | Revoir les rôles avant tout partage |
| Co-location | Gain de latence fonction ↔ Blobs ↔ Supabase dans la même région | Mesure croisée | Écart documenté | — |
| `trustAck` | Comportement C2 sur le projet dédié | Reprise ciblée de C2, 200 écritures | Aucun acquittement trompeur | `trustAck` désactivé (option, déjà testée) |

## 3. Scénarios de bout en bout

1. 1 000 activations nominales, dont 30 % payées par Stripe. Mesures : p50, p99 et maximum du chemin utilisateur.
   Critère : **p99 < 10 s**, mesuré cette fois.
2. Interruptions réelles : arrêt de fonction aux frontières 7, 11, 12 et 13 (`docs/hh1-relecture-independante.md`
   §2), 20 fois chacune. Critère : aucune double attribution, et aucune confirmation sans S1, S2 et S3.
3. Indisponibilité simulée de S2, puis de S3, pendant 2 minutes. Critère : messages d'attente corrects, reprise
   automatique, alertes à 15 min si l'indisponibilité est prolongée en test accéléré.
4. Rotation d'époque complète : drainage, scellement, gel, reprise des restes. Critère : aucune `anomaly`.
5. Restauration simulée de la base de test (point dans le temps) avec S1 intact. Critère : `behind`, reconstruction,
   droits identiques.

## 4. Budget proposé (à autoriser par la PO, arbitrage 5)

| Poste | Hypothèse | Estimation |
|---|---|---|
| Calcul Netlify (projet dédié) | Environ 3 000 décisions et rejeux, 1 Go, environ 6,7 s chacune (modèle), plus les contrôles | Environ 60 à 80 crédits. Base : environ 21 crédits pour 1 000 décisions au modèle, plus 20 % de contrôles et de reprises |
| Blobs | Stockage et opérations | Aucun poste de crédit dans la grille actuelle (`docs/hh1-couts.md`) ; à surveiller |
| Supabase (projet de test) | Offre gratuite, si elle suffit au volume ; sinon le plus petit forfait payant, au prorata de la campagne | 0 à un mois du plus petit forfait. **Engagement soumis à la PO** |
| Stripe mode test | Aucun frais en mode test | 0 |
| Témoin tiers (si D-V4-2 est accordée) | Quelques centaines d'objets de moins de 200 octets | Quelques centimes |
| **Plafond proposé** | Arrêt automatique de la campagne au-delà | **100 crédits Netlify**, alerte à 50 % et à 80 % (`capacityAlerts`), aucune recharge automatique |

Les chiffres sont issus du modèle (`lib/blobs/testing/latency-model.ts`) et de la facture du banc T5-B1. Ce sont des
**estimations** à confirmer.

## 5. Livrables de la qualification

- Mesures brutes et résumé p50 / p99 / maximum par hypothèse.
- Pour chaque hypothèse : confirmée, infirmée (avec la correction appliquée), ou bloquée.
- Le constat de la réserve H-ANCHOR (dernier écrivain), joint au dossier de relecture.
- La consommation réelle comparée au budget.
