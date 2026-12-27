# 13-B.13 — Consolidation des collections artistiques

Base : `79c66fc60076b25d76ae86d9cde9e6cdc85821c8`, branche `claude/hopeful-turing-b803ps`.
Aucune migration nouvelle, aucun asset modifié, aucun statut `validated` changé, aucun
univers ouvert commercialement.

Trois niveaux de preuve, à ne pas confondre :

- **Local** : tests, PostgreSQL jetable, Chromium sur les pages pilotes.
- **Simulé** : le serveur ou Mux est remplacé par un double. Ne vaut pas qualification.
- **Réel** : Supabase, Mux, Safari, appareils. **Rien n'a été fait à ce niveau.**

## 1. Décisions définitives de la PO

HERO actuels conservés ; deux collections, six univers ; 6 vidéos et 1 200 s cumulées en
Premium ; boutons Contributions aux couleurs des univers ; phrase finale et cœur
Intemporel ; carte centrale de l'état vide Intemporel.

## 2. Corrections

| Rubrique | Correction | Code |
|---|---|---|
| Contributions | Une signature longue se réduit jusqu'à 70 %, puis se termine par « … » ; le nom complet reste accessible. Une signature qui tenait déjà ne change pas. | `ContributionsSceneDesktop.tsx` |
| Contributions | « Laisser un message » est centré quand il est seul. | idem |
| Contributions | La largeur lue est celle de la mise en page, et non celle d'une carte en cours d'animation : la version Mobile ne se charge plus sur Desktop. | `ContributionsSection.tsx` |
| Contributions | Calcul de placement plus court, à résultat identique : 1 260 scènes comparées, 0 différence. Quatre condoléances sur Desktop figeaient la page environ 4 s dans Chromium (serveur de développement), 1,4 s désormais. | `gallery-v2.ts`, `dynamic-polaroid-qa.ts`, `contributions-scene.ts` |
| Galerie | Une légende cachée ou une photographie masquée à plus de 35 % est dégagée, par l'ordre de superposition puis par un glissement borné. Ni taille, ni angle, ni ordre des photos modifiés. Une composition sans défaut est rendue telle quelle. | `lib/memorial/gallery/print-stacking.ts` |
| Album | Même engagement : une photo descend juste assez pour découvrir la légende qu'elle cachait, et la page s'allonge. Même colonne, même taille, même angle, même ordre. | `lib/memorial/album/album-descents.ts` |
| Récit de vie | De 600 à 1 023 px, un halo discret sous le texte clair. Contraste minimal : 4,48 → 4,76. Master, téléphones et Desktop inchangés. | `RecitDeVieV2.module.css`, jeton `halo` |
| Builder | Les aperçus Vidéo et Contributions portent l'identité choisie, avec les compositions et le moteur existants. | `components/builder/step-preview-identity.ts` |

L'Album et la durée de calcul des Contributions sont deux défauts découverts pendant cette mission. Album : dans les états mesurés, 7 légendes
sur 9 et 12 sur 14 étaient au moins en partie cachées sur Mobile, 4 sur 9 et 8 sur 14 sur
Desktop. L'Album corrigé est plus long, d'environ 15 à 50 % selon les photos.

## 3. Matrice cumulative des réserves

### Corrigées dans cette mission

| Origine | Réserve |
|---|---|
| B06 | Contraste 4,48:1 du Récit universel |
| B08 | Légendes et photographies recouvertes dans la Galerie ; même défaut dans l'Album |
| B11, B12 | Aperçus génériques des étapes Vidéo et Contributions |
| B12 | Signatures longues, bouton seul décalé, images Mobile chargées sur Desktop |

### Levées par preuve ou par décision

| Origine | Réserve | Preuve |
|---|---|---|
| B10 | Cadre Mobile des Offrandes vu à 1 024 px | Ne survient que de 1 024 à 1 038 px, quand la barre de défilement ramène la largeur utile sous 1 024 px. 6 Ko en jeu. Comportement normal. |
| B11 | Capacité vidéo à arbitrer | Décision PO. Code, base, textes et sous-titre de l'étape concordent. |
| B12 | Boutons, phrase finale, cœur, état vide Intemporel | Décisions PO |
| UX-H | Miniatures des univers à concevoir | Présentes au catalogue (`config/artistic-catalogue.ts`) |

### Restante, à traiter avant l'ouverture

**Contributions, Épure Mobile, trois ou quatre photographies.** La recherche de placement
occupe encore la page de 1,7 à 6 s dans les cas les plus lourds, mesurés sur le poste de
développement ; un téléphone sera plus lent. Défaut antérieur, divisé par deux environ.
Aller plus loin demande de calculer hors du fil principal, donc de décider ce que la
famille voit pendant ce temps, ou de changer les placements validés. À arbitrer.

### Restantes, mineures, sans correction proposée

| Origine | Réserve | Pourquoi |
|---|---|---|
| B08 | Quelques ordres de photos très particuliers gardent une photographie masquée de 36 à 46 % (320 px à 4 photos ; Desktop à 4, 5, 6 ou 8) | Seuil dépassé de peu, légendes toutes lisibles ; aller plus loin modifierait la composition |
| B08 | Album Intemporel Mobile : le bouton « Retour » touche le filet gauche du décor | Décor validé ; antérieur |
| B08 | Visionneuse Intemporel indien, Mobile : fine moulure visible au bord gauche | Décor validé ; antérieur |
| B11 | Titres vidéo très longs terminés par « … » | Nom accessible complet |
| B11 | Sous-titre vidéo africain à 3,87:1 | Grand texte (seuil 3:1) ; correction Desktop conservée |
| B11, B12 | Commandes de 41 à 42 px aux largeurs extrêmes | Cartes gelées ; supérieur au minimum WCAG 2.2 AA (24 px) |
| B11 | Maquettes musulmanes Épure agrandies | Source fournie |
| B02 | Le journal Premium ne connaît pas l'univers ; l'administration ne l'affiche pas | Hors mandat, voir REST-ART-01 |

### Transférées

| Destinataire | Réserve |
|---|---|
| Chefs 10 et 14 | **REST-ART-01** : identité artistique après une restauration. Prouvé localement par QG-QUAL-01 (`docs/s2-journal-premium.md` § 8.4) ; reste la lecture sur une vraie copie de la base |
| Socle technique / QG | **PostgREST antérieur à 16** : les refus `40001` des fonctions historiques y sont rejoués sans fin. Lire la version réelle avant l'ouverture. UX-H (`HA409`) et la limite du Récit (`HD418`) n'y sont pas exposés. Mesuré par QG-QUAL-01 avec les vrais serveurs : 14.18 exécute 20 141 fois en 3 s, continue après le départ du visiteur, et trois refus bloquent même une simple lecture ; 16.0, 16.8 et 18.0 exécutent une seule fois et répondent en 3 ms. **Seuil : 16.0.** En dessous, mise à niveau du projet Supabase, sans développement. |
| Chef 13-A | UX-G à recevoir en production avant toute fusion des HERO culturels |
| Chef 13-A | L'aperçu de l'étape Contributions n'est dessiné qu'en français, avec un message ailleurs : à arbitrer |
| PO et relecteurs | Inscriptions du § 6 |

## 4. Migrations locales en attente

Quatre migrations, absentes de `origin/main`, jamais appliquées à distance par ce chantier :

| Ordre | Migration | Dépend de | Effet |
|---|---|---|---|
| 1 | `20261226120000_chef13_b02_artistic_identity` | 13-L1 (`20261214090000`) | Univers privé et publié ; fonctions d'identité et de publication |
| 2 | `20261226130000_chef13_ux_h_artistic_confirmation` | n° 1 (elle appelle sa fonction) | Identité et brouillon confirmés ensemble |
| 3 | `20261226140000_chef13_b06_life_story_limit` | aucune des autres | 3 000 caractères par chapitre, `HD418` |
| 4 | `20261227090000_chef13_b10_cultural_gestures` | n° 1 (elle lit l'univers publié) | Quatre gestes, catalogue par univers |

`origin/main` contient aussi des migrations d'autres chefs, dont
`20261226090000_chef10_s2_recovery_guard`. Leur état à distance n'est pas connu ici : le
relever d'abord, sans les appliquer au titre de cette mission.

## 5. Protocole de qualification finale

À exécuter seulement sur mission QG explicite, d'abord dans un environnement de recette.

1. **Avant.** Sauvegarde vérifiée. Version de PostgREST. Liste des migrations appliquées.
   Aucun trafic d'écriture pendant l'application.
2. **Installation regroupée (voie normale).** Trois collages dans le SQL Editor, dossier
   `supabase/installation/c13-sql-editor/` : `00_etat_avant_installation.sql` (aucun
   `ECHEC`), `01_installation_groupee.sql` (attendu : quatre lignes `OK`),
   `99_etat_apres_installation.sql` (aucun `ECHEC`). Le second vérifie l'empreinte des
   douze textes, suspend les écritures, exécute contrôles et migrations, inscrit les quatre
   versions et compare toutes les lignes existantes avant et après. Un seul refus annule
   tout. « Un enregistrement était en cours » : relancer. Ensuite,
   `02_lecture_recette.sql` donne en une lecture l'état de la base, de chaque hommage,
   des paiements, des clés et du journal. Banc : `scripts/db/test-c13-sql-editor-installation.sh`.

   À défaut, **pour chaque migration, dans l'ordre 1 à 4** : `chef13_<nom>_preflight.sql`, zéro
   `ECHEC` ; la migration ; `chef13_<nom>_postflight.sql`, zéro `ECHEC`. Noms : `b02`,
   `ux_h`, `b06`, `b10` (`supabase/verifications/`). Au premier `ECHEC`, arrêt.
3. **Le code ensuite, jamais avant.** Le code antérieur fonctionne sur la base migrée ;
   le code nouveau ne fonctionne pas sur l'ancienne base.
4. **Recette réelle** du § 7, avec les univers toujours fermés à la vente.
5. **Relectures** du § 6, puis décision PO sur `validated`.
6. L'ouverture commerciale est une décision distincte.

### Retour arrière

D'abord le code, ensuite la base, dans l'ordre inverse : **4, 3, 2, 1**
(`R4` à `R1` du dossier d'installation, qui portent `supabase/rollbacks/*.down.sql`).

| Migration | Condition ou limite |
|---|---|
| 4 `b10` | Refusé dès qu'un geste culturel a été déposé |
| 3 `b06` | Toujours possible ; l'application garde sa limite tant que son code est en service |
| 2 `ux_h` | Toujours possible, mais impérativement avant la n° 1 |
| 1 `b02` | Refusé dès qu'un univers est enregistré |

Après le premier choix d'univers ou le premier geste culturel, le retour de la base n'est
donc plus possible : on revient au code antérieur et on garde la base migrée. Aucun retour
arrière ne supprime ni ne convertit une donnée de famille.

## 6. Inscriptions à faire relire

| Univers | Texte | Relecture attendue |
|---|---|---|
| Musulman | سَلَامٌ قَوْلًا مِنْ رَبٍّ رَحِيمٍ | Arabe : texte, vocalisation, calligraphie |
| Juif | לְזֵכֶר עוֹלָם | Hébreu : vocalisation ; formule neutre ou deux variantes |
| Indien | ॐ शान्तिः | Sanskrit |
| Chrétien | Pax tecum | Accord PO |
| Africain | Ubuntu | Accord PO ; mot nguni et motifs non rattachés à une tradition précise |

Les cinq restent `validated: false`.

## 7. Contrôles restant à conduire

| Moyen | Contrôles |
|---|---|
| **Supabase réel** | Choix d'identité, aperçu, publication, republication, changement d'univers ; dépôt, photo et modération des Contributions ; gestes culturels ; `HD418` et `HA409` à travers PostgREST ; transfert d'un brouillon invité |
| **Mux réel** | Envoi, encodage, lecture, remplacement ; six vidéos et 1 200 s ; affiche et sous-titre dans chaque identité |
| **Page réelle** | Un hommage réellement publié, par univers et par collection |
| **Safari** | macOS, iPhone, iPad : masques et AVIF Épure, photo projetée Intemporel, requêtes de conteneur, dialogues, retour du focus, photo HEIC |
| **Appareils** | Android d'entrée de gamme ; rotation ; mémoire et fluidité ; Album de 30 photos |
| **Lecteurs d'écran** | VoiceOver, TalkBack, NVDA : inscriptions, Album, dialogues, dépôt |
| **CI distante** | Constater la CI sur le SHA final si une PR est décidée |

## 8. Qualification locale du 27 décembre 2026

Chromium, pages pilotes, contenus d'essai hors dépôt ; PostgreSQL jetable.

| Contrôle | Résultat |
|---|---|
| Base de données (`npm run db:test`), migrations et retours arrière compris | 2 952 réussis, 0 échec |
| Galerie : 12 identités, 320 à 1 920 px, 2 à 8 photos, 4 ordres | Aucune légende cachée |
| Album : 320 à 1 440 px, 7 à 14 photos | Mobile : aucune ; Desktop : au pire 3 % d'une ligne effleurée |
| Galerie sans légende, avant/après | Identique sur Mobile ; sur Desktop, 2 et 6 photos identiques, compositions de 3, 4, 5 et 8 photos dégagées |
| Contributions : lecture, dialogues, clavier, focus, dépôt | 240 contrôles, 0 échec |
| Contributions et Vidéo, avant/après | 16 et 24 comparaisons, 0 écart |
| Récit : extraits, feuillets, 240 et 3 000 caractères, trois langues | Aucune anomalie ; 4,76 est mesuré halo compris |
| Chargement à 390, 1 440 et 1 920 px | Un seul univers, un seul format |
| Assets et migrations | Aucun fichier modifié |
| Six validations du dépôt | Toutes en `exit 0` ; 9 993 tests réussis, 31 ignorés |

Les tests de `app/builder/[memorialId]/page.test.tsx` qui inventorient les lectures de
l'identité ont été complétés des deux lectures ajoutées, destinées à l'affichage seul.
