# HH1 — Finalisation isolée de la vague 4 : intégration des cinq arbitrages PO

Statut : **travail isolé**. Aucun raccordement runtime, aucune migration distante, aucune écriture dans Supabase A
ou B, aucune infrastructure créée, aucun secret réel, aucun nouveau fournisseur, aucune fusion dans `main`, aucun
déploiement, aucune ouverture commerciale.

## 0. Références préservées

| Référence | SHA |
|---|---|
| Vague 3 réceptionnée (immuable) | `0b0575ec8d0013dc7aba77a7ffb36ed7ba5b2a8b` |
| Préparation vague 4 (code, docs) | `48b72ed`, `c738598` |
| Rappel A08 | `f01b2a99e54b87c2518e29be2cea9289970759bd` |
| `main` de référence (Chef 10) | `a5fbdf84cd5e8df209b3839735e7d4670fd9cc66` |
| Production Netlify | `f84911e4965397fc4adee2e17c9089c3727bfae3` |

Toutes restent ancêtres de la branche ; aucun historique réécrit.

## 1. Arbitrage n° 1 — Autorisation bancaire temporaire

- Clé `payment.authorization` (remplace la proposition `payment.failed.hold`), texte FR **mot pour mot**, EN et ES
  fidèles (`hh1-family-status.ts`, liste `PO_VALIDATED_FAMILY_STATUS`).
- **Chaque promesse du texte est tenue avant affichage** :
  - « Votre hommage est conservé » : vrai par construction (HH1 ne porte que le droit) ;
  - « Nous vous informerons » : affiché **seulement** si la demande est enregistrée durablement, le suivi
    disponible **et** la notification réellement acheminable (fait nouveau `notificationAvailable`) ; sinon
    `payment.verifying` ;
  - la notification promise est émise sur **tout** état clarifié (activation, échec vérifié, remboursement confirmé,
    paiement confirmé), jamais sur un état incertain : `resolutionNotice(…, promised)`, clé d'idempotence unique par
    opération ;
  - « pas besoin de renouveler votre paiement » : aucun message n'invite à payer de nouveau (test lexical).
- Une autorisation présente n'est **jamais** masquée par « Aucun montant n'a été prélevé ».
- Le suivi durable s'appuie sur l'opération réservée dans la projection (relue) et sur l'escalade 10 s / 15 min /
  1 h existante : aucune surveillance manuelle.

## 2. Arbitrage n° 2 — Aucun fournisseur supplémentaire : meilleure protection avec l'existant

### 2.1 Mécanismes natifs étudiés

| Mécanisme | Disponible sans nouvel abonnement | Apport | Limite |
|---|---|---|---|
| Sauvegardes quotidiennes Supabase | Selon l'offre du projet B (Pro : 7 jours) — **offre réelle à vérifier en qualification** | Restaure S2 (métadonnées) et S3 après une erreur | Même fournisseur que S2 et S3 ; restaure **en arrière** (c'est le cas `behind`, déjà couvert depuis S1) ; ne contient pas les objets Storage |
| PITR Supabase | Non (option payante) | — | **Exclu** (nouvel abonnement) |
| Versionnement ou immuabilité Storage | Non documenté | — | — |
| Versionnement ou immuabilité Netlify Blobs | Non documenté | — | Les stores de déploiement sont supprimés avec les déploiements : HH1 utilise des stores de **site** |
| Projets Netlify séparés (autorité, témoin de coupe) | Oui | Isolent une erreur applicative ou un secret d'un projet | **Pas** un domaine de défaillance indépendant : même équipe, même fournisseur |
| Ancrages Stripe | Oui | Témoin hors Netlify et Supabase ; par chaînage, un ancrage au rang `r` engage tout le préfixe `1..r`, opérations non payées comprises | Seulement à chaque paiement ; permission d'écriture large (R6) |

**Copies chez un même fournisseur.** S2 et S3 vivent toutes deux dans Supabase B : contre la perte de Supabase,
elles forment **un seul** domaine. Le témoin de coupe Netlify partage le domaine de S1. Ces copies protègent contre
les erreurs, les pertes partielles et les restaurations ; elles ne sont **pas** présentées comme indépendantes.

### 2.2 Triple protection maintenue

Inchangée : S1 **et** S2 **et** S3 écrites avant toute confirmation (`Hh1SecuredProjection`). Stripe reste un
témoin complémentaire, jamais une condition de confirmation.

### 2.3 Exposition résiduelle chiffrée (perte simultanée Netlify + Supabase)

Avec la seule existence des ancrages Stripe, la perte simultanée n'est **détectable** que jusqu'au dernier rang
ancré. Les décisions postérieures sont **indétectables**. Avec une part payée `p` des décisions (hypothèse de
qualification : 30 %), et un ancrage par paiement, le nombre de décisions non couvertes en fin de chaîne suit une
loi géométrique :

| Mesure | Valeur pour p = 0,3 |
|---|---|
| Moyenne de décisions non couvertes | (1 − p) / p ≈ 2,3 |
| Probabilité d'au moins 10 décisions non couvertes | 0,7^10 ≈ 2,8 % |
| Probabilité d'au moins 20 | 0,7^20 ≈ 0,08 % |

Hypothèses : ancrage effectivement posé (asynchrone, peut être en retard), décisions indépendantes. En période sans
paiement (nuit, gratuité), l'exposition croît sans borne.

### 2.4 Amélioration possible sans nouveau fournisseur (proposition soumise au Chef 10, non implémentée)

**Témoin de coupe porté par Stripe**, sur un objet Stripe **dédié** à HERITAGE (et non sur un paiement), mis à jour
par le seul contrôle planifié avec `{environnement, époque, rang, digest}` de la tête. Effet : l'exposition ne
dépend plus des paiements mais de la période du contrôle planifié.

| Avantage | Risque ou condition |
|---|---|
| Fournisseur existant, distinct de Netlify et Supabase | Permission d'écriture sur une ressource de plus pour la clé restreinte : à qualifier (H-KEY-HH1) et à accorder par le Chef 10 |
| Couvre les activations sans paiement | Pas d'écriture conditionnelle : un seul écrivain (contrôle planifié) et règle « ne recule jamais » côté lecteur |
| Coût nul | Mélange d'un témoin HH1 avec le compte commercial ; aucune donnée personnelle (empreintes et rangs) |

Si le Chef 10 refuse, R3-1 reste documentée à l'état du §2.3.

### 2.5 Tableau des risques résiduels

| Sinistre | Protection restante | Issue |
|---|---|---|
| Perte ou recul de Netlify (S1 + témoin Netlify) | S2, S3 | Reconstruction de S1 (prouvée, B2.4) |
| Perte ou recul de Supabase B (S2 + S3 + projection) | S1 | Reconstruction de S2 et S3, gel, rejeu (prouvé) |
| Netlify **et** Supabase reculent ensemble | Ancrages Stripe (préfixe payé) ; témoin Stripe si adopté | Écart détecté jusqu'au dernier rang témoin : mode sûr. Au-delà : **indétectable** ; les paiements Stripe restants sont représentés par le rapprochement et réattribués (identifiants dérivés) ; les opérations non payées postérieures sont perdues avec leur effet |
| Compromission simultanée des administrations Netlify et Supabase | Stripe seul | Réécriture détectée jusqu'au dernier rang témoin seulement |
| Compromission des trois fournisseurs | Aucune | Hors de portée sans fournisseur indépendant |

Le module `Hh1ThirdPartyWitness` est conservé (aucun déploiement, aucun compte) : il ne serait proposé de nouveau à
la PO que si un sinistre du type « Netlify et Supabase ensemble » devenait une exigence démontrée.

## 3. Arbitrage n° 3 — Remboursement partiel

- `partially_refunded` est traité **exactement** comme un paiement confirmé (test d'équivalence sur toutes les
  combinaisons) : attribution achevée, jamais annulée ; mode sûr seulement si l'achèvement est impossible.
- Aucune réduction de droit ni de durée : HH1 n'a aucun chemin de réduction.
- Message famille : parcours normal, aucune affirmation sur le paiement ni sur le remboursement.
- **Écart avec le Chef 10** : `commerce_payment_incompatibility_v1` retient aujourd'hui l'ordre (`refund_recorded`)
  dès `amount_refunded > 0`. À aligner avant bascule (`docs/hh1-v4-transition-chef10.md` §3).

## 4. Arbitrage n° 4 — Remboursement intégral

- `refund.confirmed` (texte PO mot pour mot, EN et ES) affiché **seulement** si `payment === "refunded"` : montant
  remboursé ≥ encaissé et **aucun remboursement en cours** (correspondance `hh1-payment-facts.ts`).
- Droit déjà acquis (`outcome === "applied"`) : variante `refund.confirmed.premium_kept`, **adaptation proposée à
  la relecture de la PO** (`PROPOSED_FAMILY_STATUS`) : « Votre hommage, tous vos souvenirs et les droits Premium déjà
  acquis sont conservés dans votre espace famille. » La phrase « Vous pourrez choisir de poursuivre » est retirée,
  car le droit est déjà acquis.
- Aucune révocation automatique : une décision existante est seulement re-projetée (D-V3-1 inchangé).
- « activé » n'est plus affiché après un remboursement intégral confirmé : c'est le message de remboursement qui
  prévaut, avec la mention du droit conservé.

## 5. Arbitrage n° 5 — Clés de secours

Contrat : `docs/hh1-v4-recuperation.md`. Points saillants :

- aucun KMS non exportable chez Netlify ou Supabase ;
- partage 2 sur 2 en domaines disjoints, vérifié par le code avant tout partage ; projet applicatif refusé comme
  emplacement (il détient la clé `service_role` de Supabase B) ;
- aucun exécutant courant n'accède aux deux parts ; reconstitution par geste exceptionnel autorisé par mission QG ;
- rotation courante sans racine par certification de relais : **spécifiée, non implémentée, prérequise** au
  raccordement ;
- limite déclarée : la perte d'une part rend la racine irrécupérable ; mécanisme exceptionnel : nouvelle racine
  publiée par PR relue.

## 6. Réserves de concurrence et d'ancrage Stripe

### 6.1 Transition d'autorité (modèle PostgreSQL)

`lib/entitlement/hh1-transition.pg.test.ts`, schéma jetable sur base locale :

| Variante | Résultat |
|---|---|
| A. Interrupteur seul (`FOR SHARE`) | **Défaut démontré** : une commande attribuée par le commerce avant la bascule l'est de nouveau par HH1 après |
| B. Verrou de commande `FOR UPDATE`, puis interrupteur, puis état | Jamais deux attributions ; 40 commandes traitées par les deux chemins pendant une bascule, puis reprise : exactement une chacune |
| Garde monotone | Retour `hh1` → `commerce` refusé |

Le verrou est en base, jamais en mémoire. La migration réelle reste à écrire en mission dédiée.

### 6.2 Ancrage Stripe : détection de l'écrasement

Stripe n'offre aucune écriture conditionnelle : l'écrasement ne peut être **empêché**, il est **détecté**.
`anchorBinding(valeur, copie au rang, commande)` renvoie `bound`, `misbound` (alerte P1 : ancrage d'une autre
commande, contenu différent de la copie, refus ancré, environnement étranger, valeur illisible) ou `unverifiable`
(aucune copie au rang : la continuité tranche). Test : le paiement de A portant l'ancrage de B est `misbound`.

## 7. Diagnostic ciblé des deux échecs PostgreSQL en exécution parallèle

**Reproduction.** Suite HH1 + PostgreSQL lancée en même temps que `npx vitest run` complet (double charge).

**Constat.** Tous les échecs observés, sur trois passages, sont `Test timed out in 5000ms` (délai par défaut de
Vitest). **Aucune assertion n'a échoué.** Les tests en cause sont tous des tests d'E/S lourds (PostgreSQL réel,
émulateur Blobs, 20 instances concurrentes, restaurations).

| Test | Durée sans charge | Sous double charge |
|---|---|---|
| `hh1-authority-blobs.pg` exigence 3 | 3 316 ms | 10 923 ms, 14 666 ms |
| `hh1-authority-blobs.pg` exigence 4 | 2 767 ms | 6 599 ms, 8 180 ms |
| `hh1-authority-blobs` 20 instances | 1 099 à 1 495 ms | > 5 000 ms (échec par délai, deux passages) |
| `hh1-redeem` rejeu après restauration | 2 934 ms | > 5 000 ms (échec par délai, deux passages) |

Facteur de ralentissement mesuré : 2,6 à 4,4.

**Cause.** Défaut de configuration des tests : délai par défaut de 5 s appliqué à des tests mesurés entre 1 et 3,3 s
sans charge. Ce n'est **pas** un défaut de concurrence : les invariants vérifiés (rang unique, décision unique,
octets identiques, projection concordante) ont tenu dans tous les passages, y compris les plus lents.

**Correction.** Délai explicite (60 s, ou 120 s pour PostgreSQL) sur **20** tests d'E/S lourds HH1 : ceux mesurés
à plus d'une seconde sans charge, plus les autres tests du fichier PostgreSQL en cause et les deux autres tests
concurrents à 20 instances ou 30 manches de `hh1-authority-blobs.test.ts`. Aucun délai global n'est modifié. Ce n'est pas un masquage : un délai ne change aucune assertion, et un
blocage réel (interblocage) échoue toujours, à 60 ou 120 s.

**Confirmation.** Passage sous double charge après correction : 501 tests sur 501 réussis (HH1 + PostgreSQL), sans
aucune expiration.

## 8. Ce qui reste hors de cette finalisation

- certification de relais (`hh1-keys.ts`) : relecture indépendante préalable ;
- migration réelle de la bascule et alignement du remboursement partiel avec le Chef 10 ;
- témoin de coupe Stripe : accord Chef 10 et qualification ;
- tout raccordement, toute infrastructure, toute qualification réelle : missions QG nommées.
