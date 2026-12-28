# 13-B.14, complément — Composition de secours des Contributions

Arbitrage PO du 27 décembre 2026. Base : `ae63a6146531ea98a76cf150bfae1155200f4403`, même branche.
Complète `docs/chef13-b14-fluidite-contributions.md`. Aucune migration, aucun asset, aucune offre
ni aucun droit modifié. Preuves **locales** et **simulées** ; rien n'a été vérifié sur Netlify ni
sur un téléphone.

## 1. Résultat

**Une rubrique qui a des contributions publiées en montre toujours.** Les 169 suites
sans composition trouvées par le recensement gardent **toutes** leurs contributions à l'écran :
aucune n'a eu besoin de passer de quatre à trois cartes.

Les compositions déjà valables n'ont pas changé (§ 4).

## 2. Ce qui bloquait

Recensement de 4 278 scènes : 713 suites de 1 à 4 contributions, douze rapports de photo, sur
Desktop et Mobile, en Intemporel Light, Intemporel Dark et Épure.

| | 1 ou 2 contributions | 3 contributions | 4 contributions |
|---|---|---|---|
| Intemporel Desktop, Light et Dark (chacun) | 0 | 27 sur 271 | 54 sur 232 |
| Intemporel Mobile, Light et Dark (chacun) | 0 | 0 | 3 sur 232 |
| Épure Desktop | 0 | 0 | 0 |
| Épure Mobile | 0 | 0 | 1 sur 232 |

- **Desktop** : une photo très haute (9:16, capture de téléphone, parfois 2:3) placée au centre
  touche le titre ou les boutons, même réduite à 85 %, limite du moteur.
- **Mobile** : deux photos hautes au-dessus de deux photos larges se recouvrent trop.
- **Univers culturels** : ils changent le décor, pas la géométrie. Mêmes cas, même remède.
- **Album des proches** : 907 Albums aux rapports quelconques et 3 486 planches, aucun blocage.
- **Album de la famille** : 620 séries de 1 à 30 photos, aucun blocage.

La scène restait aussi sans cartes quand le moteur tombait en erreur ou dépassait 25 s.

## 3. La solution

Le moteur artistique cherche d'abord, comme avant. **Seulement s'il ne trouve rien** :

1. toutes les photos sont réduites **ensemble**, d'une même proportion : 90 %, puis 85, 80, 75
   et 70 % ; la première qui convient est gardée ;
2. si rien ne convient, la scène montre une contribution de moins, la dernière. « Voir tous les
   messages » apparaît alors, et l'Album les montre toutes.

Ancrages, inclinaisons, profondeurs, ordre, zones réservées et règles de recouvrement restent
ceux des Masters. Les cartes de texte gardent leur taille. Les photos restent entières, à leur
rapport naturel. C'est la première passe du moteur existant, pas un second moteur : le secours
garde donc le dessin d'une scène ordinaire.

| Réduction retenue | Suites, sur 169 |
|---|---|
| 90 % | 1 |
| 85 % | 2 |
| 80 % | 166 |

**Pourquoi pas une réduction photo par photo ?** Elle a été essayée : plus de dix fois plus
longue, et des photos de tailles inégales dans une même scène.

**Moteur en erreur ou trop long** : la page compose elle-même ce secours, par petites tranches.
C'est surtout ici que le nombre de cartes peut baisser, pour des suites de textes que seule la
recherche complète sait placer. Sur 16 800 scènes au hasard confiées au secours seul : jamais
vide, toutes les contributions posées dans 96 % des cas, sinon une ou deux de moins.

**Réserve et Worker** : le secours est calculé au même endroit que les autres compositions, puis
gardé et relu de la même façon, sans donnée personnelle. La version passe de 1 à 2 : les anciens
constats d'impossibilité ne seront plus relus. Chaque forme déjà gardée sera donc recalculée une
fois.

Code : `lib/memorial/contributions/contributions-rescue.ts`.

## 4. Non-régression

| Comparaison | Résultat |
|---|---|
| Moteur, contre `cc9ff48` (avant 13-B.14) : scènes, planches, Albums de famille | 2 692 cas, **0 écart** |
| Moteur, contre `ae63a61` : tout le recensement | 4 278 scènes, **0 écart** |
| Page affichée dans Chromium, contre `ae63a61`, élément par élément, six univers, Album compris | 96 affichages, **0 écart** |
| Captures de sept de ces pages, Intemporel et Épure, Desktop et Mobile | Identiques **au pixel près** |
| Rapports de photo quelconques | 3 609 scènes, dont 152 au secours : toutes complètes |

Les empreintes gardées dans les tests sont inchangées. Un test vérifie en plus qu'une composition
trouvée par le moteur est rendue telle quelle.

## 5. Coût

Calcul seul, sans ralentissement, sur 158 des suites concernées :

| | Médiane | 95 % sous | Maximum |
|---|---|---|---|
| Recherche normale, avant de renoncer (inchangée) | 36 ms | 251 ms | 1 168 ms |
| **Secours ajouté** | **3 ms** | **19 ms** | **363 ms** |

Page réelle, processeur ralenti 4 fois (simulé). « Première visite » : un seul passage par cas,
le serveur connaît ensuite la forme. « Visite suivante » : médiane de 3.

| Cas, sans aucune carte auparavant | Cartes, première visite | Cartes, visite suivante | Plus longue tâche, première puis suivante |
|---|---|---|---|
| Intemporel Light Desktop, 4 photos 9:16 | 2 094 ms | 1 258 ms | 257 ms, 378 ms |
| Intemporel Dark Desktop, 3:4 + 9:16 + 16:9 | 1 787 ms | 1 351 ms | 341 ms, 389 ms |
| Intemporel Light Mobile, 2 × 9:16 + 2 × 16:9 | 3 334 ms | 1 284 ms | 407 ms, 365 ms |
| Épure Mobile, 2 × 9:16 + 2 × 4:3 | 1 818 ms | 1 143 ms | 312 ms, 388 ms |

Ces tâches sont celles de toute la page (rapport principal, § 1) : une scène ordinaire en a de
381 ms avec ce code et de 384 ms avant lui. Aucun décalage de mise en page.

Moteur forcé en erreur, processeur ×4, quatre pages : cartes posées 125 à 236 ms après l'erreur,
plus longue tâche de 68 ms. Avant : aucune carte.

## 6. À savoir

- **Trois cartes sur Desktop** : la scène laisse de l'air à droite, et la ligne d'ornement peut
  passer derrière une photo. Les compositions déjà validées font de même ; le secours les suit.
- **Album, moteur en panne complète** : l'Album se referme toujours sur la scène, qui garde
  désormais ses cartes. Comportement antérieur, non modifié.
- **À constater en recette** : ajouter au protocole du rapport principal (§ 9) un hommage à quatre
  photos 9:16, sur ordinateur et sur téléphone.

## 7. Validations

Exécutées sur le code final, Node 22.

| Validation | Résultat |
|---|---|
| `npm ci`, `npm run lint`, `npx next typegen`, `npx tsc --noEmit`, `npm run build` | `exit 0` ; 7 avertissements de lint, tous antérieurs à la mission |
| `npm test` | `exit 0` ; 10 075 réussis, 31 ignorés (10 047 et 31 avant ce complément) |
| `npm run db:test` | 2 952 réussis, 0 échec |
| Assets, migrations, `supabase/checks` | Aucun fichier modifié |
