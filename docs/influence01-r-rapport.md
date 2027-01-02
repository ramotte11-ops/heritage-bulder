# INFLUENCE-01-R — Rapport de raccordement

2 janvier 2027. Destinataires : PO, Chef 10, Chef 14. Remplace, pour l'état
courant, le [rapport de consolidation](influence01-rapport.md) du 31 décembre.

## 1. Verdict d'intégrabilité

**Intégrable, programme fermé.** Le candidat est raccordé à la version actuelle
sans conflit ni régression constatée, avec trois défauts corrigés.

| Niveau | État |
| --- | --- |
| Réception locale | Acquise |
| Intégrabilité, programme fermé | **Oui**, sur GO de Chef 14 |
| Qualification distante (Stripe TEST, Supabase réel, courriel) | **Non faite** |
| Autorisation commerciale | **Non**. Fiscalité et contrat non validés |

Trois décisions sont attendues, en fin de section 15 : l'ordre avec COR-03, les
commandes postérieures à une sauvegarde, le lieu de la recette.

## 2. Référentiel distant vérifié

Lecture seule, 2 janvier 2027.

| Élément | Attendu | Constaté |
| --- | --- | --- |
| `main` | `c9ba5ade16121697499731cc42cd0fa2ebc0700f` | Identique, CI verte |
| PR #206 | Brouillon, fusionnable, `0c407e8…` | Identique |
| Migrations du dépôt | 108 | 108, dernière `20270102100000` |
| Netlify | Production verrouillée | Déploiement `6b38ac6444c231ffabc85975`, commit `c9ba5ad…`, verrouillé ; aucune adresse partenaire servie |
| Supabase B | 108 migrations | **Non vérifié par nous** : déclaré par Chef 14, aucun accès utilisé |
| COR-03 | En cours | PR #211, brouillon, commit `dcd69eb0…`, publiée pendant la mission : aucune migration, aucun conflit |

Aucune divergence significative.

## 3. Résultat du raccordement

| Interaction | Résultat |
| --- | --- |
| Fusion de `main` | Aucun conflit |
| Ordre des migrations | **Corrigé** : numéros devenus antérieurs à ceux de `main` |
| Moteur commercial | 353 fonctions existantes identiques, texte et droits. Extension, pas de second moteur |
| COR-07, limites de connexion | **Corrigé** : l'espace partenaire les contournait |
| COR-07, liens non préchargés | **Corrigé** sur les écrans du programme |
| COR-01, COR-02, musique | Aucun écart ; leurs bancs passent avec le programme installé |
| Journal Premium (S2) | Même écriture, avec ou sans code |
| COR-03 (PR #211) | Fusion d'essai sans conflit, 88 tests ciblés réussis, 13 tables sauvegardées et rendues à l'identique |
| Contrat Premium | Un code ne change **que le prix** : dix contrôles dédiés |
| Programme fermé | Prix 119 €, aucune adresse, aucun calcul, aucune vente |

**Un code partenaire ne modifie aucun droit** : ni photos, ni vidéos, ni durée,
ni identités artistiques, ni chanson, ni conservation de l'adresse et des
contenus au passage en Premium.

## 4. Branche, PR, SHA

- Branche `claude/confident-mccarthy-y0gba1`,
  [PR #206](https://github.com/ramotte11-ops/heritage-bulder/pull/206), **en
  brouillon**. Même PR : l'historique et la traçabilité sont conservés.
- Candidat d'origine, intact dans l'historique :
  `0c407e8433332da36ab0ef6a2cce105384226f0c` ; code qualifié alors :
  `3bb3ca29699d5ea7fd6b44f0daf90f62effe9a90`.
- Version de `main` fusionnée : `c9ba5ade16121697499731cc42cd0fa2ebc0700f`.
- SHA final et résultat de CI : description de la PR. Un document ne peut pas
  contenir le SHA du commit qui le porte.

## 5. Modifications

### Défauts corrigés

| N° | Cause | Impact | Correction | Test de non-régression |
| --- | --- | --- | --- | --- |
| 1 | Connexion partenaire écrite avant COR-07 | Un tiers pouvait faire partir des codes sans limite, et essayer des codes sans limite | Mêmes compteurs que les familles | Quatre tests, plus navigateur : 7ᵉ demande refusée, 6 codes partis |
| 2 | Liens écrits avant COR-07 | Pages chargées sans clic, donc consommation inutile | Liens sans préchargement | Le test de COR-07 couvre désormais ces dossiers |
| 3 | Numéros de migration antérieurs à ceux de `main` | L'installation aurait refusé les deux fichiers | Renumérotés `20270103090000` et `20270103100000` ; contenu SQL inchangé | Installation groupée, 21 contrôles |

Un défaut de **test**, sans effet sur le produit : une date de versement figée au
31 décembre faisait échouer un contrôle dès le 2 janvier. Elle suit maintenant le
jour courant.

### Ajouts sans effet sur le produit

- Lot d'installation à coller, avec contrôles avant, après et retour arrière.
- Douze contrôles qui répètent la recette PO dans l'ordre.
- Dix contrôles du contrat Premium, trois sur les commandes perdues.
- Le banc général accepte qu'une migration future, comme COR-03, modifie une
  fonction existante sans accuser INFLUENCE-01.

### Correction d'une affirmation précédente

Le rapport du 31 décembre disait les commissions « récupérables
automatiquement ». **C'est vrai si la commande est dans la sauvegarde, faux si
elle lui est postérieure.** Comportement du moteur commercial existant, désormais
testé et écrit partout. Détail dans l'annexe COR-03.

## 6. Qualification des migrations

Sur PostgreSQL 16 jetable, de 108 à **110**. Aucune migration distante.

| Contrôle | Résultat |
| --- | --- |
| Ordre, collisions | Aucune, sur `main` et les 41 branches publiques |
| Données existantes | 78 tables, 997 lignes identiques |
| Droits, RLS, politiques, contraintes, déclencheurs existants | 974 objets identiques |
| Fonctions existantes | 353 identiques |
| 54 commandes historiques, dont 51 payées | Aucune vente partenaire créée |
| Nouveaux objets | RLS sur les 13 tables, aucun droit client |
| Retour à 108 | Base identique à l'origine |
| Installation en un collage | 21 contrôles réussis |

Le déclenchement s'ajoute à deux tables commerciales. Toute erreur du programme
y est absorbée : elle ne bloque jamais un paiement.

## 7. Tests et CI

Exécutés sur l'arbre final, le 2 janvier 2027.

| Contrôle | Résultat | Avant raccordement |
| --- | --- | --- |
| Vitest | **10 713** réussis, 32 ignorés, 0 échec | 10 351 |
| PostgreSQL, suite complète | **3 117** réussis, 0 échec | 3 001 |
| INFLUENCE-01, en plus des précédents | **250** réussis | 225 |
| Installation groupée | 21 réussis ; lots COR et musique revérifiés, 19 et 26 | — |
| Navigateur, parcours complet | **24** réussis | 23 |
| Accessibilité, axe-core | 18 écrans × 2, aucune anomalie, aucun débordement | Identique |
| Journal Premium (S2) | Réussi | Réussi |
| Lint, types, construction | Réussis | Réussis |
| CI GitHub | Voir la description de la PR | Verte |

Les 32 tests ignorés sont les mêmes qu'avant.

**Test instable hors périmètre.** `MusicStep.test.tsx` (musique) échoue parfois sur
une machine chargée, sur `main` aussi. Il a fait rougir un passage de CI de cette
PR, seul échec sur 10 745 tests. Cause et correction sont déjà décrites sur la
[PR #210](https://github.com/ramotte11-ops/heritage-bulder/pull/210) ; non corrigé
ici, le chantier musique n'étant pas à modifier.

Non couverts ici : Stripe réel, Supabase réel, courriel réel, téléphone réel,
lecteur d'écran.

## 8. Aperçus actualisés

Quinze écrans, téléphone et ordinateur, régénérés après raccordement :
[`docs/validation/influence-01/`](validation/influence-01/). Données fictives.

| Pour qui | Aperçus |
| --- | --- |
| Administration | `admin`, `fiche`, `fiche-brouillon`, `fiche-dette`, `nouveau`, `reglages`, `admin-ferme`, `reglages-ferme` |
| Partenaire | `connexion`, `invitation`, `espace`, `vide`, `report` |
| Famille | `lien`, `offre-remise` |

## 9. Annexe COR-03

[Annexe autonome](influence01-annexe-cor03.md). À retenir :

- versements **refusés** après restauration, jusqu'au rapprochement bancaire ;
- commissions recalculées seules, sans doublon, pour toute commande retrouvée ;
- commandes créées après la sauvegarde : COR-03 les nomme, sans les recréer ;
- trois gestes à ajouter à sa procédure, aucun code à modifier.

## 10. Carnet cumulatif

17 réserves conservées, R13 levée, **16 ouvertes**. Aucune autre ne se ferme.

| N° | Réserve | État après raccordement |
| --- | --- | --- |
| R1 | Coupons et codes Stripe TEST réels | Ouverte |
| R2 | Privilèges de la clé restreinte | Ouverte |
| R3 | Connexion réelle des partenaires, courriel | Ouverte ; limites COR-07 ajoutées |
| R4 | Franchise de TVA **non confirmée** | Ouverte, activation verrouillée |
| R5 | TVA internationale, contrat | Ouverte |
| R6 | Restauration réelle des données financières | Ouverte, **précisée** : commandes postérieures à la sauvegarde |
| R7 | Restauration hors procédure Chef 11 | Ouverte |
| R8 | Changer un taux avec le même code l'interrompt brièvement | Ouverte, acceptée |
| R9 | Espace partenaire en français seulement | Ouverte |
| R10 | Appareils réels, lecteurs d'écran | Ouverte |
| R11 | Conservation et confidentialité des données partenaires | Ouverte |
| R12 | Contrat, cookie, textes juridiques | Ouverte |
| R13 | Roadmap V10.0 | **Levée** le 31 décembre 2026 |
| R14 | Références distantes | Ouverte : Supabase B toujours non vérifié par nous |
| R15 | Réserves S2 | Ouverte |
| R16 | Libellé « TTC » en franchise | Ouverte |
| R17 | Aucun écran ne clôt un incident commercial | Ouverte |

**Fiscal** : DAS2, TVA internationale et franchise restent non validées. Le
démarrage avec des partenaires établis en France est une **recommandation, pas un
arbitrage**.

**Réserves commerciales historiques**, hors INFLUENCE-01, toutes reconduites :
R1 documentaire ; R2-7 et R2-7bis ; refus intercomptes d'une clé cadeau
consommée ; remboursement réel TEST ; TERM ; restauration et retour arrière
effectifs ; S2 ; qualifications distantes.

## 11. Recette PO

[Recette pas à pas](influence01-recette-po.md) : quatorze étapes, une heure, sans
terme technique. Les trente jours se simulent par un réglage prévu, sans toucher
à l'horloge ni aux données.

## 12. Intégration

[Procédure complète](influence01-integration.md) : la base d'abord, le site
ensuite, programme fermé, puis recette, puis ouverture. Cinq fichiers à coller,
tout ou rien.

Coût : **zéro** programme fermé. Ouvert, environ 5 crédits Netlify par mois
(estimation, non mesurée). Aucun service ni abonnement.

## 13. Retour arrière

Quatre niveaux, du retrait d'une variable au retrait des tables
([détail](influence01-integration.md#8-retour-arrière)). Le dernier est **refusé
par la base** dès qu'une vente ou un versement existe.

## 14. Dossier de preuves

[`docs/validation/influence-01/`](validation/influence-01/) : aperçus, journaux
des contrôles et manifeste. Vérification, depuis la racine du dépôt :

```bash
sha256sum -c docs/validation/influence-01/SHA256SUMS
```

Le manifeste couvre les migrations, le lot d'installation, les documents, les
aperçus et les journaux. Données fictives, aucun secret, aucune information
fiscale personnelle.

## 15. Respect des interdictions

Aucune fusion dans `main`, aucun déploiement, aucune migration distante, aucune
activation commerciale ou Stripe LIVE, aucune fonction Stripe réactivée, aucun
coupon distant, aucun courriel réel, aucune notification ni surveillance
réactivée, aucun versement, aucune confirmation fiscale, aucune modification de
COR-03 ou d'un autre chantier, aucune souscription, aucune dépense. Commits
marqués `[skip netlify]`.

### Décisions attendues

| N° | Question | Recommandation | Qui |
| --- | --- | --- | --- |
| 1 | INFLUENCE-01 avant ou après COR-03 ? | Ordre libre pour la fusion. COR-03 en service avant l'ouverture commerciale | Chef 14 |
| 2 | Commandes postérieures à une sauvegarde : restaurées ou traitées à la main ? | À la main, comme le prévoit COR-03 | Chef 14, Chef 15 |
| 3 | Recette sur une base séparée ? | Oui, après GO de dépense | PO, Chef 14 |
