# HH1 — Conformité à la directive V9.0-A08 (autonomie opérationnelle)

**Statut :** revue documentaire de la préparation de vague 4, réceptionnée favorablement sur `c738598` sous réserve
de qualification et de relecture indépendante. Ce document **complète** les dossiers de vague 4, sans les modifier.
Aucune infrastructure, migration, installation de secret, fusion ou publication.

## 1. Rappel de la directive (17 décembre 2026, rappel consolidé du Chef 14)

HERITAGE doit fonctionner normalement sans intervention technique manuelle récurrente de sa fondatrice, et sans
dépendre de la disponibilité de Codex, d'Opus ou des chefs de projet IA. Les règles :

- **(a)** mécanismes natifs, automatiques et administrés par les fournisseurs ;
- **(b)** réutiliser l'existant avant de construire ;
- **(c)** aucun jeton personnel, certificat à renouvellement manuel ni autorisation temporaire indispensable au
  fonctionnement courant, sans arbitrage explicite de la PO ;
- **(d)** annoncer avant développement toute nouvelle contrainte de maintenance récurrente ;
- **(e)** documenter coûts, dépendances, risques d'expiration et interventions humaines ;
- **(f)** simplicité d'exploitation, maintenabilité, autonomie, récupération.

A08 complète A06 et A07. Leur texte n'est pas reproduit ici.

**Distinction rappelée par le Chef 14 :** l'autonomie opérationnelle porte sur le **fonctionnement courant**. Un
sinistre exceptionnel peut exiger une intervention humaine guidée : compromission, perte totale, anomalie de sécurité.
Ce n'est pas une contrainte récurrente.

## 2. Revue des composants HH1

| Composant | Fonctionnement courant | Intervention humaine | Dépendances et expiration | Coût |
|---|---|---|---|---|
| Autorité S1 (Netlify Blobs, projet dédié) | Automatique | Aucune | Netlify ; aucun jeton personnel (accès natif depuis les fonctions du projet) | Calcul proportionnel (environ 21 crédits pour 1 000 décisions, au modèle) |
| Copies S2 et S3 (Supabase) | Automatique | Aucune | Clé de service du projet (secret de projet, sans expiration programmée) | Inclus dans le forfait Supabase |
| Réconciliateur, contrôle planifié | Automatique (fonctions planifiées natives) | Aucune | Netlify | Inclus ci-dessus |
| Alertes D-V3-2 | Automatiques, dédupliquées | **Exceptionnelle :** incident à 1 h, anomalie de sécurité | File d'incidents administrative (Chef 12) | Nul |
| Modes sûrs « décision humaine » (remboursement partiel, litige, incohérence) | Détection automatique | **Récurrente si les cas sont fréquents** (voir §3, point 1) | Administration commerce (Chef 10, Chef 12) | Nul |
| Époques (rotation à 80 % de la chaîne) | Automatique **à condition** que la racine signe sans geste humain (voir §3, point 2) | Aucune, si la condition est remplie | Service de clés du fournisseur | Selon le service retenu (D-V4-5) |
| Cérémonie d'installation | Unique, guidée | Une fois : déclencher, confirmer | — | Nul |
| Séquestre (deux parts) | Non utilisé | **Sinistre seulement :** perte totale | Deux personnes désignées par la PO | Nul |
| Clé d'ancrage Stripe dédiée | Automatique | Rotation sur événement seulement | Clé restreinte Stripe, sans expiration sauf si on en fixe une ; aucune restriction d'IP possible sans IP de sortie stable | Nul |
| Témoin tiers (option, D-V4-2) | Automatique | Aucune en régime courant | Nouveau compte fournisseur, facturation, identifiant technique (§4) | Quelques centimes par mois |

## 3. Contraintes à annoncer (règle d)

1. **Décisions humaines sur les modes sûrs financiers.** Le défaut D-V4-3 (remboursement partiel ou litige avant
   attribution, décidé par l'équipe) crée une intervention **par cas**. Elle sera récurrente si ces cas sont
   fréquents. Deux leviers sont soumis à la PO :
   - une règle automatique (D-V4-3) ;
   - la réutilisation du circuit existant du Chef 10 (`decide_held_commerce_order_v1`) plutôt qu'un circuit HH1
     nouveau (règle b).
2. **Racine et rotation d'époque.** La spécification de vague 1 (`docs/hh1-cles.md` §2) place la racine « hors
   ligne, détenue par la PO ». Avec la rotation automatique à 80 % de la chaîne, **chaque rotation exigerait alors un
   geste de la PO**. C'est rare, mais contraire à A08. La procédure de vague 4 (`docs/hh1-v4-ceremonie.md` §2)
   corrige déjà ce point :
   - racine dans un **service de clés du fournisseur**, non exportable ;
   - signature automatisée des certificats d'époque ;
   - geste humain réservé à la confirmation d'une révocation pour compromission, qui est un sinistre.

   **Arbitrage D-V4-5 :** retenir ce service natif. À défaut, la contrainte récurrente « signature humaine à chaque
   rotation » doit être acceptée explicitement par la PO.
3. **Confirmation de révocation.** C'est un bouton pour le Chef 14 ou la PO, en cas de compromission seulement :
   intervention de sinistre, non récurrente.
4. **Aucune autre contrainte récurrente** n'est introduite : ni rotation au calendrier, ni tâche quotidienne, ni
   script, ni jeton personnel, ni certificat à renouveler à la main.

## 4. Troisième fournisseur (D-V4-2) : avantages et risques

| Avantages | Risques et dépendances |
|---|---|
| Seule protection **indépendante** de Netlify, Supabase et Stripe pour les activations sans paiement Stripe (R3-1) | Nouveau compte, nouvelle facturation : un moyen de paiement qui expire peut suspendre le service. Effet : le témoin cesse d'avancer, la confirmation des familles n'est **pas** bloquée, une alerte est levée (capacité ou témoin en retard) |
| Rétention inaltérable gérée par le fournisseur (mécanisme natif, règle a) : ni HERITAGE ni un attaquant ne peut effacer les coupes | Un identifiant technique d'accès est nécessaire. Il doit être un compte de service, jamais un jeton personnel, et **sans expiration programmée**, sinon la rotation devient une maintenance (règle c) |
| Coût marginal : une écriture par coupe, quelques centimes par mois ; aucun engagement de volume | Une rétention mal réglée (trop longue ou en mode conformité définitif) ne peut plus être raccourcie. Elle se règle une fois, à l'installation, sur une durée arbitrée |
| Même port que S2 (`Hh1ObjectStore`), donc composant réutilisé (règle b) | Un fournisseur de plus à surveiller et à documenter (règle e) ; sa disparition fait revenir R3-1 à l'état actuel, sans perte de données HH1 |
| Peut remplacer l'écriture Stripe si les permissions de la clé d'ancrage sont refusées | Juridiction et conformité des données : seules des empreintes et des rangs y sont stockés, aucune donnée personnelle |

**Recommandation inchangée :** option A, si la PO accepte un compte de plus. Un refus laisse R3-1 ouverte et
documentée.

## 5. Réserves maintenues (points de vigilance du Chef 14)

- **R-PG, exécution parallèle.** Un passage de la suite PostgreSQL, lancé en même temps que `npm test` complet, a
  donné 2 échecs dans `hh1-authority-blobs.pg.test.ts`, un fichier non modifié. Relancé seul : 5/5. Suite relancée
  sans charge concurrente : 43/43. Cause **probable**, non démontrée : contention sur les délais des tests.
  - **À faire en mission dédiée :** reproduire sous charge contrôlée ;
  - distinguer un délai de test trop court d'un défaut de concurrence réel ;
  - ne pas masquer le constat en allongeant simplement les délais.
- **Permissions Stripe (R6).**
  - « PaymentIntents : écriture » couvre toute écriture sur les paiements, sans restriction par champ ;
  - la restriction à une seule métadonnée est applicative ;
  - réserve maintenue jusqu'à la qualification H-KEY-HH1 et à l'accord du Chef 10 ;
  - alternative : le témoin tiers, sans écriture Stripe.
- **Autorité unique HH1.** L'interrupteur monotone (`docs/hh1-v4-transition-chef10.md` §3) reste la seule bascule
  prévue. Aucune coexistence, aucun mode « double attribution » transitoire.
- **R1 à R7, R3-1 :** inchangées (`docs/hh1-v4-preparation.md` §8).
