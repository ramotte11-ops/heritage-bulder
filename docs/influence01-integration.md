# INFLUENCE-01 — Intégration et retour arrière

Procédure **préparée, non exécutée**. Chaque étape demande un GO nommé. Chef 14
arbitre l'ordre définitif.

## 1. Ordre proposé

| N° | Étape | Fait par | GO |
| --- | --- | --- | --- |
| 1 | Revue de la PR #206, CI verte sur le SHA retenu | Chef 14 | — |
| 2 | Décision sur l'ordre avec COR-03 (section 3) | Chef 14 | — |
| 3 | Fusion dans `main` | Chef 14 | Fusion |
| 4 | Installation des deux migrations sur une copie, puis sur Supabase B | PO, guidée | Migration |
| 5 | Publication du site, `HERITAGE_PARTNERS` **absente** | Chef 14 | Déploiement |
| 6 | Contrôle : rien n'a changé pour les familles | Chef 14 | — |
| 7 | Recette Stripe TEST | PO | Recette |
| 8 | Ouverture commerciale | PO | Activation, après levée des réserves R1 à R5 et R12 |

**La base d'abord, le site ensuite.** Chacun supporte l'absence de l'autre tant
que le programme est fermé.

Les étapes 3 à 6 installent un programme **fermé**. Elles n'engagent ni vente, ni
fiscalité, ni contrat.

## 2. Prérequis

- Base officielle à **108** versions, dernière `20270102100000`. Sinon le fichier
  d'installation s'arrête sans rien modifier.
- Sauvegarde du jour vérifiée.
- Publication automatique Netlify toujours verrouillée.
- Aucune autre migration en cours.

## 3. Cohérence avec COR-03

COR-03 est publiée en brouillon (PR #211, commit `dcd69eb0…`). Elle n'ajoute
**aucune migration** et fusionne sans conflit avec INFLUENCE-01.

| Cas | Conséquence |
| --- | --- |
| INFLUENCE-01 d'abord, ou COR-03 d'abord | Identique, rien à changer |
| COR-03 ajoute finalement des migrations avant | Deux fichiers à renuméroter, lot d'installation à régénérer |

Recommandation : COR-03 **en service avant l'ouverture commerciale**, car elle
protège alors aussi les ventes et versements partenaires. Ce n'est pas nécessaire
avant la fusion : le programme fermé ne crée aucune donnée financière.

L'[annexe](influence01-annexe-cor03.md) donne trois gestes à ajouter à sa
procédure. Aucun code de COR-03 n'est à modifier.

Les numéros `20270103090000` et `20270103100000` sont libres sur toutes les
branches publiques au 2 janvier 2027.

## 4. Installer les migrations

Dossier `supabase/installation/influence01-sql-editor/`. Projet
`nudqzbdfnjzlnyffllgs` uniquement.

| Ordre | Fichier | Effet | Attendu |
| --- | --- | --- | --- |
| 1 | `00_etat_avant_installation.sql` | Lecture | Aucun `ECHEC` |
| 2 | `00b_test_transport.sql` | Lecture | 2 lignes `OK` |
| 3 | `01_installation_groupee.sql` | **Tout ou rien** | 2 lignes `OK` |
| 4 | `99_etat_apres_installation.sql` | Lecture | Aucun `ECHEC` |
| 5 | `02_lecture_recette.sql` | Lecture | Aucun `ECHEC` |

Le fichier 3 pèse 190 Ko, le plus gros collage à ce jour : le fichier 2 vérifie
avant qu'il arrive intact. Toute erreur `STOP` : rien n'a été modifié.

Le fichier 3 suspend les écritures quelques secondes, compare chaque hommage,
brouillon, droit, commande et paiement avant et après, et annule tout au moindre
écart.

## 5. Variables

| Variable | À l'intégration | À l'ouverture |
| --- | --- | --- |
| `HERITAGE_PARTNERS` | **Absente** | `enabled` |
| `HERITAGE_COMMERCE_ENVIRONMENT` | Inchangée | Inchangée par ce programme |
| `STRIPE_RESTRICTED_KEY` | Inchangée | Écriture ajoutée sur coupons et codes promotionnels |
| `HERITAGE_RECOVERY_INCIDENT` | Inchangée | Inchangée |

Aucune nouvelle clé, aucun nouveau service.

## 6. Protections Stripe

- Une clé TEST est refusée en réel, et l'inverse, par le code et par la base.
- HERITAGE ne crée un coupon ou un code qu'à l'activation d'un partenaire. Rien
  n'est créé par l'installation.
- Un code existant dans le compte Stripe n'est jamais adopté.
- Le prix du tarif actif n'est jamais modifié : la remise est un coupon.

## 7. Contrôle après publication, programme fermé

- [ ] `/partenaire`, `/avec/TEST10` : introuvables.
- [ ] Offre Premium : 119 €, aucune mention de code.
- [ ] Administration › Partenaires : indisponible, sans erreur.
- [ ] Tâche `commerce-reconcile` : verte, durée inchangée.

## 8. Retour arrière

Du plus léger au plus lourd. **S'arrêter dès que le problème est réglé.**

| Niveau | Geste | Effet | Données |
| --- | --- | --- | --- |
| **1. Neutraliser** | Retirer `HERITAGE_PARTNERS`, publier | Liens, espace et remises disparaissent. Les familles paient 119 € | Toutes conservées |
| **2. Revenir au site d'avant** | Republier l'ancien déploiement Netlify | Idem. Compatible avec la base à 110 | Toutes conservées |
| **3. Débrancher** | `R2_retour_arriere_…functions.sql` | Plus aucun calcul ; paiements familiaux inchangés | Ventes, commissions et versements conservés |
| **4. Retirer les tables** | `R1_retour_arriere_…tables.sql` | Base identique à celle d'avant | **Refusé dès qu'une vente ou un versement existe** |

- Après un niveau 1 ou 2, désactiver dans Stripe les codes encore actifs.
  Jusque-là, le raccordement en base continue d'enregistrer les ventes : aucune
  commission due n'est perdue.
- Avant le niveau 3 : niveau 1 obligatoire, puis export comptable.
- Un client engagé dans un paiement garde sa remise et son Premium à tous les
  niveaux.

**Migrations additives.** Elles n'ont modifié aucune fonction existante : rien
n'est à restituer. Laisser les tables en place est toujours sûr. Le retour à 108
n'a d'intérêt que si rien n'a encore été vendu.

**Données financières.** Ventes, commissions et versements sont des pièces
comptables. Aucun niveau ne les efface.

## 9. Ce que l'essai local a prouvé

`bash scripts/db/test-influence01-sql-editor-installation.sh` : 21 contrôles.
Refus d'un texte altéré, d'une base au mauvais niveau ou déjà équipée ;
installation, réinstallation ; retour arrière exact ; refus d'effacer
l'historique. Jamais joué sur un vrai projet Supabase.
