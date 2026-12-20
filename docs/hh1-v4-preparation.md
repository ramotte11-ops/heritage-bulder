# HH1 — Travaux préparatoires de la vague 4 (T5-B2)

**Statut :** travaux préparatoires en isolé, autorisés par la réception officielle de la vague 3 et par le complément
contractuel du Chef 10 (20 décembre 2026). Rien n'est raccordé, déployé, migré ni créé.

## 0. Références

| Référence | Valeur | Rôle |
|---|---|---|
| Vague 3 réceptionnée | `0b0575ec8d0013dc7aba77a7ffb36ed7ba5b2a8b` | **Référence immuable.** Les travaux ci-dessous sont des commits **postérieurs**, préfixés « T5-B2 V4-prep » |
| `main` confirmé par le Chef 10 | `a5fbdf84cd5e8df209b3839735e7d4670fd9cc66` | Contient la PR #174 (Stripe Direct). Branche **non rebasée** (aucun rebase avant coordination) |
| Production Netlify | `f84911e4965397fc4adee2e17c9089c3727bfae3` | Inchangée |

Les documents de la vague 3 (`docs/hh1-t5b2-vague3.md`, `docs/hh1-relecture-independante.md` §1–§8) restent dans
leur état réceptionné. Quand ils divergent des documents de vague 4, **les documents de vague 4 prévalent**.

## 1. Modules de cette préparation

| Module | Objet |
|---|---|
| `lib/entitlement/hh1-payment-facts.ts` | Correspondance formelle Stripe → SQL commerce → HH1 ; absence de prélèvement et autorisation temporaire **vérifiées** |
| `lib/entitlement/hh1-unresolved.ts` (modifié) | Arbitrages D-V3-1 (remboursements) et D-V3-2 (incident à 1 h) |
| `lib/entitlement/hh1-family-status.ts` (modifié) | Arbitrage D-V3-3 : les trois formulations de la PO, en FR, EN et ES |
| `lib/entitlement/hh1-escalation.ts` | D-V3-2 : paliers 10 s, 15 min, 1 h, sécurité ; alertes dédupliquées et regroupées ; notification des familles |
| `lib/entitlement/hh1-epoch.ts` | Époques : plan de rotation sur événement, drainage, scellement, gel ; routage d'une opération entre époques |
| `lib/entitlement/hh1-sinks/third-party-witness.ts` | R3-1 : témoin de coupe chez un troisième fournisseur, en stockage inaltérable |
| `lib/entitlement/hh1-sinks/stripe-anchor.ts` (modifié) | Ancrage lié à la commande (`anchorOrderDecision`), clé d'idempotence, réserve du Chef 10 |

Tous ces modules sont sous le verrou anti-raccordement (`lib/blobs/no-runtime-import.test.ts`).

## 2. Arbitrages de la PO intégrés

### D-V3-1 — Remboursement avant attribution

| Situation (aucun droit acquis pour l'opération) | Action automatique |
|---|---|
| Remboursement **intégral** et **définitif** (`refunded`, aucun remboursement en cours) | **Aucun nouveau droit** : refus enregistré par l'autorité |
| Remboursement **partiel** | Mode sûr, décision humaine (alerte) |
| Remboursement **en cours** (`amount_refund_pending > 0`) | Attente : c'est une incertitude |
| **Litige** ouvert ou perdu | Mode sûr, décision humaine |
| Droit **déjà** attribué, quel que soit le remboursement | Re-projection seulement, **jamais de révocation** |

- **Contenu de l'hommage :** HH1 ne porte que le droit. Aucun chemin HH1 ne touche le contenu de l'hommage.
- **Course entre remboursement et attribution :** deux passages concurrents peuvent voir « payé », puis
  « remboursé ». Ils demandent l'un l'acceptation, l'autre le refus, sous la même exclusion (CAS). Une seule
  décision existe. Si l'acceptation a gagné, le droit reste acquis : le passage suivant le re-projette sans le
  révoquer, et le commerce trace l'incident (`refund_recorded`, P3). Test : 6 manches sur PostgreSQL local.
- **Définitif :** côté SQL Chef 10, `refunded` signifie montant remboursé ≥ montant encaissé, et
  `amount_refund_pending` compte à part les remboursements non aboutis. Réserve H-REFUND : un remboursement carte
  abouti peut exceptionnellement échouer plus tard (`refund.failed`, suivi par le Chef 10). Le paiement redevient
  alors encaissé sans droit. C'est un incident commerce, réparé par une nouvelle opération HH1 décidée par
  l'administration, jamais par une révocation ou un rétablissement automatique.

### D-V3-2 — Délais d'escalade

| Palier | Effet | Où |
|---|---|---|
| 10 s | Confirmation différée et message rassurant, **seulement** si la demande est enregistrée durablement et le suivi disponible | `ESCALATION.deferAfterMs`, `familyStatus` |
| 15 min | Alerte interne automatique (P2) | `escalationLevel` → `alert` |
| 1 h | Incident prioritaire (P1) ; politique : `escalate` | `escalationLevel` → `incident`, `DEFAULT_UNRESOLVED_POLICY` |
| Anomalie grave de sécurité | Alerte P1 immédiate | divergence de copies, chaîne au-delà d'un gel, paramètres changés |
| Mode sûr sans caractère de sécurité | Alerte immédiate (il n'aboutira pas seul), P1 à 1 h | remboursement partiel, litige, incohérence |
| Résolution | Notification automatique à la famille, une fois par opération | `resolutionNotice` |

**Alertes.** `foldAlerts` est pur et rejoué à chaque passage du réconciliateur. Il produit **une alerte par
situation** (retard, décision humaine, sécurité) qui regroupe toutes les opérations concernées. Une notification
n'est émise qu'à trois moments :

- à l'ouverture de l'alerte ;
- quand sa priorité monte ;
- à sa fermeture.

Rejouer un passage ne notifie rien. La priorité ne redescend pas tant que l'alerte reste ouverte. Les résumés sont
rédigés pour la PO, sans identifiant ni jargon. Exemple : « 2 activations Premium attendent depuis plus de
15 minutes. Le système réessaie automatiquement ; aucune action n'est demandée pour l'instant. » Aucune
surveillance manuelle n'est nécessaire.

### D-V3-3 — Messages relatifs au paiement

| Situation vérifiée | Message (FR, mot pour mot de la PO) | Clé |
|---|---|---|
| Paiement définitivement refusé **et** absence de prélèvement vérifiée | « Votre paiement n'a pas abouti » / « Aucun montant n'a été prélevé. Votre hommage est conservé. Vous pouvez réessayer lorsque vous le souhaitez. » | `payment.failed` |
| Paiement en vérification, échec non vérifié, état incertain ou contradictoire | « Encore un petit instant… » / « Nous vérifions votre paiement. Votre hommage est conservé. Pour le moment, vous n'avez aucune démarche supplémentaire à effectuer. » | `payment.verifying` |
| Paiement confirmé, activation en attente | « Votre paiement est bien confirmé » / « Nous finalisons l'activation de votre hommage Premium. Vous n'avez rien à refaire. » | `paid.pending.recording` |

Règles prouvées par les tests, sur toutes les combinaisons d'états :

- « Aucun montant n'a été prélevé » n'apparaît que si l'échec est définitif, l'absence de prélèvement vérifiée et
  aucune autorisation temporaire présente.
- **Vérifiée** signifie : commande terminée sans paiement, **et** liste complète des charges du PaymentIntent,
  **et** aucune charge encaissée ni en cours. Une session jamais créée vaut aussi preuve. Un échec technique ne
  prouve rien.
- « Paiement confirmé » n'apparaît que pour un paiement confirmé, et un paiement non soldé n'affiche jamais
  « nous finalisons l'activation ».
- **Autorisation bancaire temporaire** (charge autorisée, non capturée, non levée) : clé `payment.failed.hold`,
  avec ce texte **proposé** : « Votre paiement n'a pas abouti » / « Votre banque peut afficher temporairement une
  réservation du montant : ce n'est pas un prélèvement, elle sera levée. Votre hommage est conservé. » Il n'invite
  pas à réessayer, pour éviter une seconde réservation visible. Il est marqué `PROPOSED_FAMILY_STATUS` :
  **validation PO requise** (D-V4-1).
- Les variantes avec suivi (`paid.pending.durable`, `pending.durable`) ajoutent la phrase « Vous pouvez quitter
  cette page et retrouver le suivi… » de l'arbitrage 3, sous ses conditions.
- EN et ES ont les mêmes clés. Les dictionnaires runtime ne sont pas modifiés.

## 3. Contrat d'intégration administrative (pour le Chef 12)

À transmettre par le Chef 14. Aucune interface n'est construite ici.

| Champ | Contenu |
|---|---|
| `kind` | `activation_delayed`, `manual_review`, `security_anomaly` |
| `priority` | `P1` ou `P2`, la même échelle que les incidents commerce du Chef 10 |
| `operations` | Identifiants opaques HH1, sans donnée personnelle |
| `openedAt`, `updatedAt` | Horodatage |
| `summary` | Phrase lisible par la PO (`alertSummary`) |
| Événements | `opened`, `raised`, `resolved` : une notification chacun, jamais de répétition |

Besoins exprimés :

- une file d'incidents unique avec le commerce, triée par priorité ;
- un regroupement par situation ;
- l'accès en lecture au suivi d'une opération sans exposer de preuve cryptographique ;
- aucune action de forçage d'attribution (la décision humaine sur un mode sûr passera par un contrat dédié, à
  spécifier avec le Chef 10, comme `decide_held_commerce_order_v1`).

## 4. Époques et drainage avant gel (R5, R7)

**Rotation sur événement seulement.** `planEpoch` est rejoué par le contrôle planifié. Les événements sont :

- une rotation de clé demandée par la cérémonie automatisée ;
- une compromission ;
- une chaîne à 80 % du plafond de parcours (100 000 rangs). L'époque suivante se prépare dès 50 %.

Aucune rotation au calendrier.

| Phase | Écritures autorisées | Sortie |
|---|---|---|
| `active` | Nouvelles opérations | Rotation demandée et époque suivante prête → `draining` |
| `draining` | Opérations déjà liées seulement ; les nouvelles vont à l'époque suivante | Plus rien en cours, ou 15 min → `sealing` |
| `sealing` | **Aucune**, par personne | 60 s (durée de vie maximale d'une invocation) + 60 s de marge → gel |
| `frozen` | Aucune, définitivement (I4) | Opérations restées sans décision **reliées** à l'époque active |

Une compromission passe directement à `sealing`.

**R5 (gel en vol), désormais caractérisé par un test sur l'émulateur.** Si un écrivain viole le scellement, la
confirmation en vol pose une décision **au-delà de la tête gelée**. `epochStatus` la classe en `anomaly`, et le
routage répond `hold` (mode sûr) : jamais de redécision dans une autre époque. Le scellement rend ce cas impossible
pour les écrivains légitimes, puisque toute invocation est bornée à 60 s.

**Routage (`routeOperation`).** Une opération ne quitte son époque que si celle-ci est gelée **et** n'y détient
aucune décision. Les 4 états × 5 phases × 3 liaisons sont testés.

**R7, migration à préparer en mission dédiée.** Le lien opération → époque doit être porté par la projection :

- une colonne `epoch` sur `heritage_hh1.operations`, fixée par `reserve` ;
- une fonction `rebind_epoch(op, from, to)` qui ne change le lien que si `epoch = from`, une seule fois, sans
  décision appliquée ;
- le témoin de projection partitionné par époque.

C'est une **nouvelle** migration (append-only). Elle n'est pas écrite dans ces travaux, faute de mission migration.

## 5. R3-1 — protection réellement indépendante contre la perte simultanée

| Option | Indépendance | Automatique | Coût | Limites |
|---|---|---|---|---|
| **A. Témoin tiers en stockage inaltérable** (`Hh1ThirdPartyWitness`) : un objet par coupe, rétention en mode conformité, chez un fournisseur autre que Netlify, Supabase et Stripe | Totale vis-à-vis des trois | Oui (contrôle planifié) | Quelques centimes par mois : une écriture par coupe, objets de moins de 200 octets | Nouveau compte fournisseur : **engagement financier soumis à la PO** (D-V4-2) |
| B. Ancrages Stripe seulement | Stripe | Oui | Nul | Ne couvre pas les activations sans paiement Stripe ; permission d'écriture large (§6) |
| C. Journal public (dépôt Git) | GitHub | Oui | Nul | Dépôt public : publication d'empreintes ; écritures dans le dépôt ; rejeté |
| D. Envoi périodique à la PO | — | Non | Nul | Maintenance PO : **exclu** par l'arbitrage 4 |

**Recommandation : option A, en complément des ancrages Stripe.** Elle réduit R3-1 à la perte simultanée de trois
fournisseurs indépendants, dont un inaltérable. Le test « S1, le témoin Netlify et la base reviennent tous au
rang 2 » donne `gap` grâce au témoin tiers, pour une activation sans paiement. Le module est neutre vis-à-vis du
fournisseur : même port que S2 (`Hh1ObjectStore`). Aucun compte n'est créé.

## 6. Triple protection — clarification demandée par la PO

| Lieu | Rôle | Requis **avant** confirmation à la famille |
|---|---|---|
| S1, autorité (Netlify Blobs, projet dédié) | Décide, signe, chaîne | **Oui** : c'est la décision |
| S2, copie (Supabase Storage) | Copie | **Oui** |
| S3, copie (base Supabase, ajout seul) | Copie | **Oui** |
| Ancrage Stripe | Témoin | Non (asynchrone, paiements Stripe seulement) |
| Témoin de coupe Netlify, témoin tiers | Témoins | Non (contrôle planifié) |

**Le « seuil de deux copies » signifie : les deux copies S2 et S3, toutes les deux, en plus de l'autorité S1.**
Aucune confirmation n'est donnée avec une seule copie. `Hh1SecuredProjection` exige au moins deux copies
**configurées** et les écrit **toutes** avant tout effet. Une décision confirmée existe donc toujours en trois lieux.
La formulation « au moins deux copies en sécurité » de la synthèse de vague 3 est à lire ainsi.

| Une copie peut manquer quand… | Garantie restante | Réparation automatique |
|---|---|---|
| S2 ou S3 indisponible pendant l'écriture | Aucun effet ni confirmation ; la famille voit l'attente | Le réconciliateur reprend à l'identique |
| Restauration de la base B (S2 et S3 reculent **ensemble**) | S1 intact ; continuité `behind` | Reconstruction de S2 et S3 depuis S1, gel, rejeu (prouvé) |
| Perte de S1 | S2 et S3 ; témoins | Reconstruction seulement si la complétude est démontrée ; sinon `gap`, mode sûr |
| Objets S2 invisibles après restauration (métadonnées) | S3 et S1 | Recopie depuis S1 |

La doctrine validée par la PO n'est pas affaiblie : aucune réduction du nombre de copies requises.

## 7. Décisions produit révélées par ces travaux

- **D-V4-1 :** valider ou reformuler le message d'autorisation bancaire temporaire (`payment.failed.hold`), en FR,
  EN et ES.
- **D-V4-2 :** autoriser ou non un troisième fournisseur de stockage inaltérable pour le témoin tiers (option A,
  coût marginal).
- **D-V4-3 :** remboursement partiel ou litige **avant** attribution. Le défaut appliqué est la décision humaine,
  sans attribution ni refus automatique. Faut-il une règle automatique, par exemple attribuer si le montant restant
  encaissé couvre le prix ?
- **D-V4-4 :** message à la famille après un remboursement intégral sans attribution. Aujourd'hui, c'est
  `not_completed` (« L'activation n'a pas pu aboutir. Aucune modification n'a été apportée… »), une formulation de
  vague 3 non validée par la PO.
- **D-V4-5 :** détenteurs des deux parts du séquestre et recours éventuel à un service de clés du fournisseur
  (`docs/hh1-v4-ceremonie.md` §4).

## 8. État des réserves

| Réserve | État |
|---|---|
| R1 relecture indépendante | Ouverte. Dossier complété : priorités de la PO et réserve du Chef 10 (`docs/hh1-relecture-independante.md` §9) |
| R2 durée | Ouverte, au modèle ; protocole de qualification prêt (`docs/hh1-v4-qualification.md`) |
| R3 environnement de preuve | Ouverte ; H-STOR, H-ANCHOR, H-SUPA, H-REFUND au protocole |
| R3-1 perte simultanée | Ouverte ; option A implémentée en isolé, décision D-V4-2 |
| R4 | Inchangée |
| R5 gel en vol | Ouverte, **réduite** : scellement spécifié et testé (plan) ; violation détectée (`anomaly`) |
| R6 écriture Stripe | Ouverte. Contrat préparé : `docs/hh1-v4-transition-chef10.md` §2 ; avis favorable du Chef 10 sur le principe |
| R7 époque de la projection | Ouverte ; conception arrêtée (§4), migration à écrire en mission dédiée |
