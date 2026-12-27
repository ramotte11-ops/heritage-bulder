# 13-B.14 — Fluidité du moteur de Contributions

Base : `cc9ff487f8410b08873b8422059e240910afda3a` (13-B.13), branche `claude/hopeful-turing-b803ps`.
Aucune migration, aucun asset modifié, aucun changement d'offre, de droit ou de composition.

Trois niveaux de preuve :

- **Local** : tests, comparaison des moteurs, PostgreSQL jetable.
- **Simulé** : la vraie page `/hommage/[slug]`, construite en mode production, dans Chromium,
  avec un faux Supabase et l'émulateur officiel de Netlify Blobs.
- **Réel** : Netlify, téléphones, Safari. **Rien n'a été fait à ce niveau.** Voir le § 9.

## 1. Résultat

Page réelle, processeur ralenti 4 fois, médiane de 3 passages (simulé). « Première visite » :
le navigateur calcule lui-même ; « visite suivante » : le serveur connaît déjà la composition.

| Cas | Cartes affichées : avant | première visite | visite suivante | Plus longue tâche : avant | première visite | visite suivante |
|---|---|---|---|---|---|---|
| Épure Mobile, 4 photos 3:4 | 4 215 ms | 1 638 ms | 1 204 ms | 3 342 ms | 336 ms | 374 ms |
| Épure Mobile, 4 photos 4:3 | 11 604 ms | 1 839 ms | 1 412 ms | 10 644 ms | 385 ms | 443 ms |
| Épure Desktop, 3 photos 16:9 | 22 467 ms | 3 282 ms | 1 294 ms | 21 313 ms | 445 ms | 368 ms |
| Intemporel Light Mobile, 3 photos 16:9 | 26 475 ms | 3 141 ms | 1 265 ms | 25 192 ms | 408 ms | 407 ms |
| Intemporel Dark Desktop, 4 condoléances | 4 957 ms | 1 776 ms | 1 283 ms | 3 907 ms | 392 ms | 403 ms |
| Intemporel Light Desktop, liste mêlée | 1 839 ms | 1 691 ms | 1 462 ms | 737 ms | 406 ms | 562 ms |
| Épure Mobile, 6 contributions mêlées | 1 559 ms | 1 725 ms | 1 518 ms | 591 ms | 452 ms | 462 ms |
| **Témoin : aucune contribution** | — | — | — | 310 ms | 345 ms | 376 ms |

**Il reste des tâches de 300 à 450 ms, et elles ne viennent pas du placement.** La page sans
aucune contribution en a autant : c'est la mise en route de tout l'hommage par React, à ce
ralentissement. Le profileur attribue au moteur de placement, sur le fil de la page, 13 à
17 ms au total par visite à processeur ×4 (3 000 à 24 000 ms avant). L'objectif « aucune
tâche de plus de 50 ms due au placement » est tenu ; « aucune tâche de plus de 50 ms » tout
court ne l'est pas et relève d'un autre chantier.

Quand le placement était déjà court (dernière ligne avant le témoin), la première visite
affiche ses cartes environ 0,2 s plus tard qu'avant : le temps de lancer le Worker.

## 2. Pourquoi certaines compositions coûtaient si cher

**Le coût vient des essais condamnés, pas de la collection.** Pour chaque scène, le moteur
essaie des compositions de départ dans un ordre fixe, jusqu'à la première valable. Un essai
valable coûte quelques millisecondes. Un essai sans solution n'est abandonné qu'après avoir
épuisé son budget : jusqu'à 28 000 évaluations en première passe, davantage en dernière, et
environ 74 000 positions par carte quand aucune ne convient. Chaque évaluation mesurait des
recouvrements de polygones, avec beaucoup de petits objets créés puis jetés.

**Épure n'est pas plus lente en général.** Sur 266 suites de contributions identiques (mêmes
types, rapports et ordre ; Desktop et Mobile additionnés), moteur de 13-B.13, sans
ralentissement :

| | Moyenne | Médiane | 99 % sous | Maximum |
|---|---|---|---|---|
| Intemporel Light | 1 922 ms | 955 ms | 10 872 ms | 11 103 ms |
| Intemporel Dark | 1 758 ms | 804 ms | 9 655 ms | 11 110 ms |
| Épure | 348 ms | 94 ms | 2 531 ms | 6 893 ms |

L'écart déclaré est réel, mais propre à certains cas, dans les deux sens :

| Contributions strictement identiques | Intemporel Light | Épure |
|---|---|---|
| Desktop, 3 photos 16:9 | 30 ms, 1 essai | 4 203 ms, 28 essais |
| Desktop, 3 photos 3:4 | 1 283 ms, 7 essais | 30 ms, 1 essai |
| Mobile, 4 photos 4:3 | 841 ms, 5 essais | 2 959 ms, 7 essais |
| Mobile, 4 photos 3:4 | 687 ms, 5 essais | 2 470 ms, 8 essais |

**Le paramètre responsable**, trouvé en remplaçant un par un ceux d'Épure par ceux
d'Intemporel :

| Cas | Ce qui change tout | Ce qui ne change presque rien |
|---|---|---|
| Desktop, 3 × 16:9 | Les centres des ancrages : 4 203 → 3 ms avec ceux d'Intemporel ; et 30 → 3 971 ms si l'on donne à Intemporel ceux d'Épure | Formats, profondeurs, bande |
| Mobile, 4 × 4:3 | Les centres (2 959 → 145 ms), puis les formats (592 ms) et la bande (967 ms) | Inclinaisons |
| Mobile, 4 × 3:4 | Les formats (2 470 → 481 ms), puis la bande (1 165 ms) et les profondeurs (1 272 ms) | Centres, inclinaisons |

Les ancrages d'Épure sont plus rapprochés (367 à 390 unités sur Desktop, 379 à 413 pour
Intemporel) et ses papiers Mobile plus hauts : davantage de compositions de départ sont
condamnées. Sa bande est aussi plus large : chaque essai condamné y parcourt plus de
positions. Ce sont des choix artistiques validés : **ils n'ont pas été touchés**.

**Origine.** Mêmes scènes, mesurées sur d'anciennes versions :

| Version | Desktop Épure 3 × 16:9 | Mobile Light 3 × 16:9 | Mobile Épure 4 × 4:3 |
|---|---|---|---|
| `0c5cb64`, 15 décembre : arrivée d'Épure | 5 367 ms | 10 534 ms | 13 472 ms |
| `692370d`, 22 décembre | 5 509 ms | 10 893 ms | 13 456 ms |
| `cc9ff48`, 27 décembre (13-B.13) | 4 625 ms | 6 068 ms | 3 048 ms |
| 13-B.14 | 782 ms | 629 ms | 93 ms |

Le nombre d'essais est le même partout (28, 51 et 7). Le défaut existe donc depuis que le
moteur sert les Contributions ; il précède les univers culturels, qui n'y sont pour rien.
13-B.13 l'avait déjà réduit sans changer la recherche.

## 3. Ce qui a changé

**Le moteur fait le même travail, sans le refaire.** Mêmes candidats, même ordre, mêmes
règles, mêmes budgets :

1. l'ordre des positions possibles d'une carte est écrit une fois et partagé ;
2. les mesures de polygones travaillent sur des nombres, sans créer d'objets, et rendent la
   même valeur au bit près (`lib/memorial/gallery/convex-numeric.ts`) ;
3. l'effet d'une carte sur une autre, à deux positions données, est mesuré une seule fois ;
4. une réparation dont les cartes immobiles enfreignent déjà une règle n'est pas parcourue.

| Desktop + Mobile, 266 suites | Moyenne avant → après | Maximum avant → après |
|---|---|---|
| Intemporel Light | 1 922 → 126 ms | 11 103 → 871 ms |
| Intemporel Dark | 1 758 → 101 ms | 11 110 → 726 ms |
| Épure | 348 → 54 ms | 6 893 → 1 741 ms |

**Le calcul est réutilisé.** Le serveur garde les compositions dans Netlify Blobs. La page en
lit une sans l'attendre ; si elle manque, elle est calculée après l'envoi de la page, une
fois, pour les visiteurs suivants.

**Ce qui reste à calculer quitte le fil de la page.** Un Worker compose la scène, l'Album des
proches et l'Album de la famille. Une forme déjà connue n'est jamais recalculée pendant la
visite : lien de photo renouvelé, retour au premier format, lot de photos suivant.

**Pendant l'attente**, le décor, le titre et les boutons sont là tout de suite, à leur hauteur
définitive : rien ne saute. Trois points discrets n'apparaissent qu'après 0,6 s.

## 4. La réserve de compositions

Une entrée contient une suite de formes (`C,R,P3:4`), un thème et des coordonnées. **Ni nom,
ni texte, ni image, ni identifiant, ni lien, ni hommage.** La même entrée sert à toutes les
familles.

- **Clé** : version du moteur, empreinte de toute la géométrie, thème, suite de formes.
  Modifier la géométrie change la clé d'elle-même : rien à invalider.
- **Jamais une source de vérité** : la base rend et filtre les contributions à chaque visite,
  avant. Une contribution retirée n'est plus dans la liste ; aucune composition ne peut la
  ramener. Une composition relue est vérifiée, et refaite au moindre doute.
- **Visites simultanées** : une seule instance calcule, les autres laissent faire. Une
  réservation abandonnée expire après 2 minutes.
- **Réserve en panne, muette ou vide** : le navigateur calcule. La page n'attend jamais la
  réserve plus de 0,4 s, et son premier affichage ne l'attend pas.
- **Aucun visiteur ne peut la remplir** : seules des contributions déjà publiées donnent lieu à
  un calcul, et une forme connue n'est jamais recalculée.
- **Aperçus de déploiement** : leur propre réserve, jamais celle de la production.

**Pourquoi Netlify Blobs et non le cache de Next.js.** L'adaptateur Netlify range le cache de
Next.js dans une réserve propre à chaque déploiement : il se vide à chaque mise en ligne.
Netlify Blobs est déjà employé par le projet, persiste entre instances et déploiements, et ne
demande ni service, ni abonnement, ni migration. Une table Supabase aurait demandé une
migration pour un simple secours de vitesse.

**Pas de calcul à la publication.** La première visite calcule de toute façon hors du fil de
la page ; ajouter un calcul au dépôt ou à la modération lierait ces parcours sensibles à une
optimisation.

Aperçus privés : même moteur et même Worker, mais sans la réserve du serveur.

## 5. Coût d'exploitation (estimation)

Barème Netlify lu le 27 décembre 2026 : fonctions 10 crédits par Go-heure, trafic
20 crédits par Go, 1 Go de mémoire par fonction. Aucune ligne tarifaire trouvée pour Netlify Blobs.

Un calcul n'est nécessaire que si **la forme des quatre contributions affichées** est
nouvelle pour tout le site. Une visite, un rafraîchissement ou un lien renouvelé n'en
demande pas. Les suites sans photo ne sont que 30 par thème, 90 en tout.

| Visites par mois | Calculs supposés | Calculs | Lecture | Trafic ajouté | Total, crédits par mois | Réserve |
|---|---|---|---|---|---|---|
| 1 000 | 50 | 0,1 à 1,7 | 0,1 à 1,1 | 0,1 à 0,2 | 0,3 à 3 | < 1 Mo |
| 10 000 | 300 | 0,8 à 10 | 0,8 à 11 | 0,6 à 1,8 | 2 à 23 | 3 Mo |
| 100 000 | 2 000 | 6 à 67 | 8 à 111 | 6 à 18 | 20 à 196 | 18 Mo |

Bas de fourchette : calcul de 1 s, lecture de 30 ms, 3 Ko compressés. Haut : calcul de 12 s
et lecture allant toujours à sa limite de 0,4 s, ce qui n'est pas attendu. Le nombre de
calculs est une **hypothèse** : le journal du serveur en écrit un par calcul
(`Contributions: placements composed`), à rapprocher des visites réelles. Repère : l'offre
Pro commence à 3 000 crédits par mois.

La réserve n'a pas de durée de vie : elle grossit lentement, d'environ 9 Ko par forme.

## 6. Preuves d'identité des compositions

| Comparaison avec `cc9ff48` | Résultat |
|---|---|
| Moteur : scènes de 1 à 4 cartes, rapports tirés au hasard, planches d'Album, Albums de famille | 2 692 cas, **0 écart** |
| Album de la famille avec légendes, Desktop et Mobile | 180 Albums, 2 955 légendes, **0 écart** |
| Page affichée dans Chromium, élément par élément : six univers dans chacun des trois thèmes, Desktop et Mobile, 1 à 12 contributions, Album compris | 96 affichages sans réserve, puis 96 avec, **0 écart** |
| Mesures numériques contre les mesures d'origine | Égalité stricte, testée |

Les empreintes de 34 suites × 6 repères, calculées par le moteur de référence, sont gardées
dans les tests : une modification future du moteur qui changerait une composition échouera,
et obligera à changer la version de la réserve.

## 7. Situations vérifiées dans Chromium (simulé)

| Situation | Avant | Après |
|---|---|---|
| Défiler pendant le chargement, Épure Mobile, 4 × 4:3, ×4 : plus longue image figée | 4,6 à 6,6 s | 0,23 à 0,33 s |
| Ouvrir l'Album des proches, 30 contributions, ×4 : plus longue tâche | Mobile 432 ms, Desktop 387 ms | 138 ms, 154 ms (rendu ; moteur : 0 ms) |
| Ouvrir l'Album de la famille, 30 photos, ×4 : plus longue tâche | Mobile 373 ms, Desktop 320 ms | 73 à 147 ms, 90 à 109 ms (rendu) |
| Passer de Mobile à Desktop, ×4 | non mesuré | 93 à 118 ms (rendu) ; au retour, mêmes cartes |
| HERO et premier affichage, ×4 (plus grand élément affiché) | 516 à 820 ms | 596 à 824 ms ; 404 à 476 ms à la visite suivante |
| Liens de photos expirés | — | 4 images refusées, 1 renouvellement, cartes immobiles, **aucune demande au moteur** |
| Contribution retirée, réserve déjà remplie | — | Absente de toute la page |
| 20 visites simultanées, formes nouvelles | — | Toutes servies en moins de 0,7 s, un seul calcul |
| Réserve fermée, réserve muette | — | Page et cartes affichées, sans erreur |

Les premières visites « après » se font sur un serveur à peine démarré ; leur premier
affichage varie de ± 0,2 s d'un passage à l'autre, pour des raisons étrangères au placement.
Couverts par les tests seulement, et non dans le navigateur : ajout d'une contribution, Worker
perdu ou en erreur, délai dépassé, résultat arrivé trop tard, navigateur sans Worker.

Décalage de mise en page identique avant et après. Aucune erreur de page.

## 8. Matrice des réserves, mise à jour

Elle complète `docs/chef13-b13-consolidation.md`, § 3 ; les réserves non citées sont inchangées.

| Réserve | État |
|---|---|
| 13-B.13 : placement des Contributions, Épure Mobile | **Levée en simulation.** Blocage supprimé, compositions identiques. À confirmer sur Netlify et sur téléphones (§ 9). |
| Albums lourds (20 à 30 photos) | **Levée en simulation** |
| **Nouvelle, à décider par RANI** : Intemporel Desktop, certaines suites avec des photos 9:16 n'ont aucune composition valable | Défaut antérieur : la rubrique **disparaissait entièrement**. Elle garde désormais son décor, son titre et ses boutons, et « Voir tous les messages » ouvre l'Album. Les cartes manquent toujours dans la scène. Les poser demande de changer les règles de composition. |
| **Nouvelle** : tâches de 300 à 450 ms au chargement, processeur ×4 | Mise en route de tout l'hommage, sans lien avec les Contributions. Hors mission. |
| Aperçus privés | Couverts par les tests des composants, pas par une session réelle dans le navigateur |
| **Nouvelle, transférée à S2** : un test du journal Premium dépasse parfois sa limite de 5 s | `lib/premium-journal/wiring.test.ts`, « plus d'une page, instants identiques ». Voir § 11. Fichier non modifié. |
| Hauteur de l'Album de la famille | Inconnue tant que la composition n'est pas arrivée ; l'Album s'ouvre dès qu'elle l'est, ou après 0,3 s avec le signe d'attente |

## 9. Protocole de qualification réelle

Sur mission QG explicite, dans un environnement de recette.

**Netlify**

1. Déployer en recette. Ouvrir un hommage à quatre photographies jamais vues : la page
   s'affiche, puis les cartes. Le journal contient **un** `placements composed`.
2. Recharger cinq fois, puis depuis un autre appareil : aucun nouveau calcul.
3. Redéployer sans rien changer, recharger : aucun nouveau calcul (persistance).
4. Ouvrir vingt fois en même temps un hommage aux formes nouvelles : un seul calcul attendu,
   deux au pire. L'arbitrage simultané n'est pas reproduit par l'émulateur, il se vérifie ici.
5. Relever la durée des calculs dans le journal et la comparer au § 5.
6. Retirer une contribution affichée : absente dès la visite suivante.
7. Laisser la page ouverte au-delà de la durée des liens, puis ouvrir l'Album : les photos
   reviennent, aucune carte ne bouge.

**Appareils** : un Android d'entrée de gamme, un iPhone, un iPad, un Mac avec Safari.

1. Défiler et toucher dès l'apparition du HERO, première visite puis visite suivante.
2. Tourner l'appareil sur la rubrique, puis dans l'Album.
3. Ouvrir un Album de 30 contributions et un Album de 30 photographies.
4. Relever le délai des cartes en première visite : le Worker est plus lent sur un téléphone
   que sur le poste de mesure, où il n'est pas ralenti.

**Retour arrière** : revenir au code antérieur suffit. La réserve peut rester ou être vidée.

## 10. Limites des mesures

- Le ralentissement ×4 porte sur le fil de la page, pas sur le Worker. Sur un téléphone, les
  cartes d'une première visite arriveront donc plus tard que dans le § 1, sans bloquer la page.
- Le banc signe, pour la seule adresse locale et le temps d'un lancement, une attestation de
  reprise : sans elle, le mode production refuse tout trafic. La clé n'est écrite nulle part.
- L'émulateur Blobs n'arbitre pas deux écritures simultanées : cette règle est testée avec un
  double en mémoire, et reste à constater sur Netlify.

Banc : `scripts/perf/contributions/README.md`.

## 11. Validations

Exécutées sur le code final, Node 22.

| Validation | Résultat |
|---|---|
| `npm ci`, `npm run lint`, `npx next typegen`, `npx tsc --noEmit`, `npm run build` | `exit 0` ; un avertissement de lint antérieur |
| `npm test` | `exit 0` ; 10 047 réussis, 31 ignorés (9 993 et 31 à la base) |
| `npm run db:test` | 2 952 réussis, 0 échec |
| Assets, migrations, `supabase/checks` | Aucun fichier modifié |

**Une instabilité à connaître.** La suite complète a été lancée trois fois. Les deux premières
ont échoué sur le test S2 cité au § 8, au-delà de sa limite de 5 s ; la première, aussi sur un
contrôle de la page publique, corrigé depuis. La troisième est entièrement verte ; ce test y a
pris 4,6 s. La suite de référence a passé deux fois (3,5 s mesurées à la seconde). Seul, il
dure 3,2 s sur les deux versions ; sous une même charge artificielle, environ 6,5 s sur les
deux. Il ne lit aucun fichier de cette mission. Il peut donc faire échouer une CI chargée :
relever sa limite est du ressort de S2.
