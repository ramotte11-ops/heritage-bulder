# INFLUENCE-01 — Rapport de consolidation

> **Document historique** (31 décembre 2026). L'état à jour, raccordé à `main`
> `c9ba5ad`, est dans le [rapport INFLUENCE-01-R](influence01-r-rapport.md).

31 décembre 2026. Code qualifié : `3bb3ca29699d5ea7fd6b44f0daf90f62effe9a90`,
réceptionné favorablement par Chef 10. Depuis ce SHA, **seule la documentation a
changé** (arbitrage INF-A07 et comparaison avec la Roadmap V10.0). `main` :
`10513142027a087663ca244ba47abb443eb16dae` (104 migrations).

**Rien n'est en ligne.** Programme fermé par défaut, migrations appliquées à
aucun projet, PR ni fusionnée ni déployée.

## 1. Conformité aux sept arbitrages

| Arbitrage | Appliqué | Preuve principale |
| --- | --- | --- |
| **A01** Franchise envisagée | 107,10 € encaissés → **21,42 €**, reste 85,68 €. Franchise préparée, **non confirmée** : activation refusée tant qu'aucune confirmation fiscale n'est enregistrée. À 20 % : 17,85 €. Changement sans développement, jamais rétroactif | P E U |
| **A02** Validation à 30 jours | Automatique, par la tâche existante. Ventes litigieuses ou incohérentes retenues. Rattrapage après interruption. Décision manuelle toujours motivée | P E U |
| **A03** Versement mensuel, 50 € | Refus de la base sous le seuil net, report sans perte, règlement final sans seuil. Liste « À rémunérer » | P E U |
| **A04** Professionnels déclarés | Identité professionnelle complète et vérification manuelle de la PO exigées avant activation | P E U |
| **A05** Solde négatif récupérable | Déduit, conservé après la fin, renonciation motivée. Rien n'est effacé | P E U |
| **A06** 90 jours | Même durée pour le lien et l'hommage ; un rattachement ne prolonge pas ; code fermé sans remise | P U N |
| **A07** TVA du partenaire | Commission = total dû, TVA éventuelle comprise : 21,42 € dans tous les cas (17,85 € + 3,57 € pour un partenaire à 20 %). **Déjà respecté, aucun code modifié** | Lecture du code ; refus d'un montant différent : P |

P : PostgreSQL jetable. E : bout en bout, Stripe simulé. U : tests unitaires et
de composants. N : navigateur, authentification simulée.

**Pourquoi INF-A07 ne demande aucun développement.** Le programme ne calcule
qu'un montant, la commission. Le virement enregistré doit lui être exactement
égal, sinon la base le refuse. Rien n'ajoute de TVA au partenaire, ni à l'écran,
ni dans l'export, ni en base. Son régime n'apparaît que sur sa facture. Détail :
[règles, section 1](influence01-regles-commission.md#la-tva-du-partenaire-inf-a07).

Quatre points **à faire valider** avant l'ouverture : confirmation de la
franchise, clause de solde négatif, conservation de 90 jours, contrat.

## 2. Modifications

- **Migrations** (les deux mêmes, consolidées car non appliquées) : 13 tables,
  29 fonctions réservées au serveur. Total après application : 106.
- **Administration** : « À rémunérer », vérification professionnelle,
  confirmation fiscale, solde négatif, suspension et ouverture des versements,
  ressaisie d'un ancien virement.
- **Espace partenaire** : chaque commission en attente dit pourquoi et jusqu'à
  quand ; le solde dit s'il sera versé ou reporté, et combien il manque.
- **Libellés selon le régime** : « du montant encaissé » en franchise, « hors
  TVA » sinon. Plus aucune mention « TTC » ou « HT » dans le programme.
- **Présentation française** : montants à virgule, dates JJ/MM/AAAA dans
  l'export. Les champs de date suivent la **langue du navigateur** : les
  anciens aperçus montraient un format américain, propre au navigateur de test.
- **Moteur commercial** : aucune fonction SQL existante redéfinie.

## 3. Contrat Premium

Comparé à la **Roadmap maître V10.0** (29 décembre 2026, § 2), transmise par la
PO, puis au code et aux migrations. **Aucune divergence du moteur. Aucune limite
modifiée.**

| Règle V10.0 | HERITAGE | Constat |
| --- | --- | --- |
| 119 € TTC, paiement unique | 119,00 €, « TTC · paiement unique » | Conforme ; tarif actif distant non vérifié |
| 10 années calendaires | 10 ans, en années calendaires | Conforme |
| Début : première publication Premium, ou conversion d'un gratuit publié | Identique | Conforme ; recette « TERM » toujours ouverte |
| 500 photographies hors Hero ; 6 en gratuit | 500 et 6, hors photographie principale | Conforme |
| 6 vidéos, 20 minutes cumulées ; aucune en gratuit | Identique | Conforme ; recette Mux réelle ouverte |
| 12 identités, sans supplément | Catalogue de 12 | Conforme |
| Gratuit : 45 jours publics, puis 45 jours privés | Identique | Conforme |
| Brouillon : 45 jours, publication sous 15 jours, récupération 7 jours, 3 actifs | Identique | Conforme |
| Cadeaux fondateur 12 mois ; clés payantes et B2B 24 mois | Identique | Conforme |
| Affiliation : − 10 %, puis 20 % du HT encaissé après remise | Identique | Conforme, précisé par INF-A07 |

La V10.0 se présente comme une « proposition de référentiel », contenu à
confirmer. Elle n'est pas versée au dépôt, qui est public.

Détail des textes montrés :

| Élément | Limite effective | Texte montré | Constat |
| --- | --- | --- | --- |
| Photographies | 500, **hors photographie principale** | « jusqu'à 500 photographies » | Conforme ; précision à ajouter si souhaité |
| Vidéos | 6, 20 minutes au total | Identique | Conforme |
| Durée, hommage jamais publié | 10 ans dès la première publication | « à compter de la première publication » | Conforme |
| Durée, hommage déjà publié | 10 ans dès l'activation | « à compter de l'activation » | Conforme |
| Photographies, formule gratuite | 6 | Identique | Conforme |

- Les 500 photographies de l'aperçu mobile sont donc exactes. Leur source est
  `GALLERY_COMPOSITION_CAP`, la même valeur que la limite en base.
- L'ancien lot 10-B1 annonçait 50 photographies et 3 vidéos. Il a été remplacé
  par le lot 10-C ; il subsiste dans un jeu de test et une note historique.

## 4. Restauration financière

Détail : [règles, section 8](influence01-regles-commission.md#8-après-une-restauration).

| Question | Réponse |
| --- | --- |
| 1. Récupérable automatiquement | Commissions, régularisations, échéances, validations à 30 jours, **pour les commandes présentes dans la sauvegarde** (précision du 2 janvier 2027) |
| 2. Depuis les preuves commerciales | Partenaire et taux créés après la sauvegarde : inscrits sur le coupon Stripe |
| 3. Preuve externe nécessaire | Versements (relevé bancaire), renonciations, confirmation fiscale, vérifications, ventes écartées |
| 4. Risque de double versement | Réel : les commissions reviennent seules, le virement déjà parti non |
| 5. Suspension | Versements refusés **par la base** après chaque restauration, jusqu'au rapprochement attesté |

- La suspension s'appuie sur la **garde Chef 11** existante : l'identifiant
  d'incident vit hors de la base, une base restaurée ne peut pas s'autoriser.
- Une seconde barrière demande, à chaque versement, de comparer avec le relevé
  bancaire.
- L'export mensuel aide mais **ne garantit rien** pour les virements postérieurs.
- **Second S2 : non justifié.** Le relevé bancaire est déjà une preuve
  indépendante et complète des virements.
- **Risque résiduel** : une restauration faite hors procédure Chef 11 **et** une
  case cochée sans vérification.

## 5. Coûts d'exploitation

Aucune nouvelle tâche, aucun service, aucune souscription.

| Situation | Crédits Netlify par mois |
| --- | --- |
| Programme fermé | 0 |
| Programme ouvert, estimation majorée (+ 0,2 s par passage) | environ 5 |
| Pire cas théorique (5 s à chaque passage) | environ 120 |

- Base : `commerce-reconcile` toutes les 5 minutes, soit 8 640 passages par
  mois, fonction de 1 Go, 10 crédits par Go-heure
  ([barème Netlify](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/)),
  relu ce jour. Ce sont des calculs, pas des mesures en production.
- L'étape partenaires tourne **en parallèle** du rapprochement commercial : le
  surcoût réel attendu est proche de zéro.
- Chaque passage ne lit que ce qui attend, jamais tout l'historique.
- La tâche planifiée distante n'a **pas** été réactivée. Son coût propre,
  antérieur à cette mission, reviendra avec elle.
- Autres coûts, inchangés : frais Stripe par vente.

## 6. Aperçus actualisés

Données fictives. Dossier `docs/validation/influence-01/`.

| Écran | Mobile | Desktop |
| --- | --- | --- |
| Espace, seuil atteint | [voir](validation/influence-01/espace-mobile.png) | [voir](validation/influence-01/espace-desktop.png) |
| Espace, solde reporté | [voir](validation/influence-01/report-mobile.png) | [voir](validation/influence-01/report-desktop.png) |
| Espace, premier jour | [voir](validation/influence-01/vide-mobile.png) | [voir](validation/influence-01/vide-desktop.png) |
| Invitation | [voir](validation/influence-01/invitation-mobile.png) | [voir](validation/influence-01/invitation-desktop.png) |
| Connexion | [voir](validation/influence-01/connexion-mobile.png) | [voir](validation/influence-01/connexion-desktop.png) |
| Admin, « À rémunérer » | [voir](validation/influence-01/admin-mobile.png) | [voir](validation/influence-01/admin-desktop.png) |
| Admin, versements suspendus | [voir](validation/influence-01/admin-ferme-mobile.png) | [voir](validation/influence-01/admin-ferme-desktop.png) |
| Fiche | [voir](validation/influence-01/fiche-mobile.png) | [voir](validation/influence-01/fiche-desktop.png) |
| Fiche, activation verrouillée | [voir](validation/influence-01/fiche-brouillon-mobile.png) | [voir](validation/influence-01/fiche-brouillon-desktop.png) |
| Fiche, solde négatif | [voir](validation/influence-01/fiche-dette-mobile.png) | [voir](validation/influence-01/fiche-dette-desktop.png) |
| Nouveau partenaire | [voir](validation/influence-01/nouveau-mobile.png) | [voir](validation/influence-01/nouveau-desktop.png) |
| Réglages, non confirmés | [voir](validation/influence-01/reglages-ferme-mobile.png) | [voir](validation/influence-01/reglages-ferme-desktop.png) |
| Réglages, confirmés (exemple) | [voir](validation/influence-01/reglages-mobile.png) | [voir](validation/influence-01/reglages-desktop.png) |
| Page du lien (famille) | [voir](validation/influence-01/lien-mobile.png) | [voir](validation/influence-01/lien-desktop.png) |
| Offre avec remise (famille) | [voir](validation/influence-01/offre-remise-mobile.png) | [voir](validation/influence-01/offre-remise-desktop.png) |

## 7. Qualifications

### Tests demandés

| Cas | Preuve | Résultat |
| --- | --- | --- |
| 21,42 € en franchise ; 17,85 € à 20 % | P E | Réussi |
| Régime non confirmé, activation interdite | P U | Réussi |
| Changement de régime non rétroactif | P | Réussi |
| Validation à 30 jours ; rien au 29e jour | P | Réussi |
| Rattrapage après interruption | P U | Réussi |
| Contestation, remboursement en cours, anomalie, auto-achat, vente écartée | P | Réussi |
| Remboursement partiel avant validation | P | Réussi |
| Régularisation après validation et versement | P E | Réussi |
| Seuil de 50 €, report, règlement final | P E U | Réussi |
| Solde négatif, compensation, renonciation motivée | P E U | Réussi |
| Partenaire non vérifié | P U | Réussi |
| Code expiré à 90 jours | P U | Réussi |
| Aucun double versement après restauration | P E U | Réussi, restauration **simulée** |
| Programme fermé inchangé | P U N | Réussi |

Courses parallèles réussies : huit enregistrements du même virement, six
renonciations, quatre validations simultanées, remboursement pendant un
versement.

### Suites complètes

Exécutées en session, Node 24, sur le code livré.

| Contrôle | Résultat |
| --- | --- |
| `npm ci`, `npm run lint` | Réussis ; 0 erreur, 7 avertissements antérieurs |
| `npm test` | 10 351 réussis, 32 ignorés déclarés, 0 échec |
| `npx next typegen`, `npx tsc --noEmit` | Réussis |
| `npm run build` | Réussi |
| `npm run db:test` | 3 001 réussis, 0 échec, plus 225 contrôles INFLUENCE-01 |
| `scripts/db/premium-journal-integration.sh` (S2, HH1) | Réussi |
| Parcours navigateur | 23 contrôles réussis |
| Accessibilité (axe-core, WCAG 2.2 A et AA) | 18 écrans × 2 largeurs, 0 anomalie |

**Aucune recette réelle** : ni Stripe TEST distant, ni Supabase B, ni courriel.
Le parcours navigateur est un outil de session, non livré.

## 8. Guide PO

[influence01-guide-po.md](influence01-guide-po.md). Compléments :
[règles](influence01-regles-commission.md) et
[cadre contractuel et fiscal](influence01-cadre-contractuel-fiscal.md).

## 9. Branche et PR

Branche `claude/confident-mccarthy-y0gba1`,
[PR #206](https://github.com/ramotte11-ops/heritage-bulder/pull/206), brouillon.
Le SHA final est celui de la tête de la PR, repris dans sa description.

## 10. CI

Quatre contrôles réussis sur `3bb3ca29699d5ea7fd6b44f0daf90f62effe9a90` :
lint, tests et types ; PostgreSQL jetable et sécurité ; build ; protection des
assets. GitHub les rejoue de lui-même après le commit documentaire : l'état
affiché sur la PR fait foi.

## 11. Carnet cumulatif des réserves

Les 17 réserves sont conservées. Seule R13 est levée, sur preuve. Aucune autre
ne l'est. Les réserves commerciales et S2 du § 4 de la Roadmap V10.0 restent
ouvertes ; la recette distante est mutualisée avec Chef 14.

| N° | Réserve | Levée par |
| --- | --- | --- |
| R1 | Coupons et codes Stripe TEST réels jamais sollicités | Recette Stripe TEST |
| R2 | Privilèges de la clé restreinte (coupons, codes promotionnels) | PO, avant ouverture |
| R3 | Authentification réelle des partenaires, envoi du code à 6 chiffres | Recette, GO courriel |
| R4 | Franchise de TVA **non confirmée** ; activation verrouillée | Confirmation de l'administration, enregistrée par la PO |
| R5 | TVA internationale : ventes à l'étranger, et TVA que HERITAGE pourrait devoir à l'État pour un partenaire étranger. TVA d'un partenaire français : arbitrée par INF-A07, à écrire au contrat | Confirmation de l'administration, contrat |
| R6 | Restauration effective des données financières : simulée seulement. Un régime de TVA changé après la sauvegarde est à réinscrire **avant** la reprise | Exercice distant |
| R7 | Restauration hors procédure Chef 11 : seule la seconde barrière protège | Discipline d'exploitation |
| R8 | Changer un taux avec le même code l'interrompt très brièvement | Acceptée ; heure creuse |
| R9 | Espace partenaire en français seulement | Lot ultérieur |
| R10 | Appareils réels et lecteurs d'écran | Recette PO |
| R11 | Conservation et suppression des données partenaires non automatisées | Décision PO, avocat |
| R12 | Contrat, clause de solde négatif, cookie de 90 jours, textes juridiques | Avocat |
| R13 | Roadmap V10.0 absente du dépôt | **Levée le 31 décembre 2026** : document transmis et comparé, section 3 |
| R14 | Références techniques distantes non vérifiées (Supabase B, Stripe, alertes) | Contrôle avant application |
| R15 | Réserves S2 historiques : inchangées, **aucune close** | Chantier S2 |
| R16 | Libellé « TTC » de l'offre familiale en cas de franchise : non modifié, un seul libellé par langue | Régime confirmé, puis PO |
| R17 | Aucun écran ne clôt un incident commercial ; une vente bloquée se débloque par une décision motivée | Lot commerce ultérieur |

## 12. Respect des interdictions

Aucune fusion, aucune migration appliquée à Supabase B, aucun déploiement
Netlify, programme non activé, Stripe distant et Stripe LIVE non activés, aucun
courriel, notifications familles et surveillance non réactivées, aucun virement,
aucune dépense. Les commits portent `[skip netlify]`.
