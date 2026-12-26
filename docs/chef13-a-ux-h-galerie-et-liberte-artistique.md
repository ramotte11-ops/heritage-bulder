# UX-H — Galerie et liberté artistique (Chef 13-A)

« Choisir librement, essayer sans risque, changer sans rien perdre. »

Socle : Phase 1.5 et contrat de persistance 13-B.02 (`b0befad`). Une migration additive
(`chef13-a-ux-h-confirmation-atomique.md`), aucun asset, aucune dépendance ajoutés. Ce document décrit ce que le code fait et ce qui reste à recetter ; il n'ouvre aucun univers.

## 1. Architecture : un seul studio

```
components/builder/style/
  StyleStudio.tsx            l'état : vues, essai, confirmation, retour, cadrages
  style-studio-context.ts    le port donné par l'hôte, la poignée lue par les écrans
  StyleDialog.tsx            le cadre (dialogue, focus, Échap)
  StyleGallery.tsx           univers, puis créations
  StyleTrial.tsx             essai personnalisé, « Ajuster la photo »
  StyleMenu.tsx, StyleEntry.tsx, StyleOptions.tsx    « Mon style »
  use-reveal-invitation.ts   le moment de l'invitation
components/builder/HeroGlance.tsx   le HERO entier d'un regard, et « Agrandir »
```

`BuilderPreviewHost` rend le studio **autour** de l'écran courant, qui n'est jamais démonté : il devient seulement
inerte. Saisie, défilement et rubrique sont retrouvés tels quels.

| Besoin | Mécanisme existant réutilisé |
|---|---|
| Univers, créations, ambiances, vignettes | `config/artistic-catalogue.ts`, `offeredArtisticIdentities` (serveur) |
| Essai en mémoire, confirmation unique | `lib/memorial/artistic-trial.ts` |
| Écriture atomique de l'identité, conflit | `saveArtisticIdentityAction` (13-B.02) |
| Rendu | `ArtisticHero`, celui de la page publique |
| Cadrage | `HeroCropTool` de T07, exporté tel quel |
| Invitation flottante | `FloatingInvitation` (UX-D3) |
| Saisie en cours, révision, conflit de contenu | `PreviewFlushRegistry`, `DraftRevisionProvider`, `DraftConflictNotice` |

Les deux hôtes ne diffèrent que par leur port (`lib/memorial/artistic-trial-port.ts`) : `load()` lit sans écrire,
`confirm()` est la seule écriture.

- **Connecté** : `artistic-trial-actions.ts`. Un style seul n'écrit que l'identité. Un cadrage ajusté ou la fin de
  « Son portrait » sont du contenu : les deux sont écrits ensemble, dans une seule transaction, ou pas du tout
  (`chef13-a-ux-h-confirmation-atomique.md`).
- **Invité** : `confirmGuestArtisticTrial`, une seule écriture locale.

## 2. Décisions

1. **Moment de l'invitation.** Images et polices du HERO réellement arrivées, puis 3 s de contemplation, puis la fin du
   HERO vue pendant 800 ms (la respiration d'UX-D3). Une seule fois par hommage et par appareil, au premier dévoilement.
   Un HERO qui n'est pas arrivé n'invite à rien. Rappel permanent sous le portrait : « Un hommage qui lui ressemble ».
2. **« Continuer mon hommage » ferme l'invitation**, sans rien confirmer : le « Continuer » de l'écran reste l'étape.
3. **Un seul univers ouvert : ni invitation ni galerie.** C'est l'état actuel de la production ; l'invitation promettrait
   ce qui n'existe pas encore. « Mon style » reste offert pour Intemporel, Épure et l'ambiance. Dès qu'un second univers
   est ouvert dans le catalogue, tout apparaît sans autre développement.
4. **Une création choisie depuis le premier dévoilement termine « Son portrait »** et mène à la question suivante.
5. **Même création, rien d'ajusté** : « Choisir » ferme sans écrire.
6. **Seul le cadrage de la création choisie est enregistré** ; un ajustement fait sur l'autre pendant l'essai est oublié.
7. **Cadrage confirmé depuis une rubrique.** Cette rubrique enregistre tout le contenu qu'elle a ouvert ; sans
   précaution elle remettrait l'ancien cadrage. `hero-crop-adoption.ts` remplace, dans ses envois, un cadrage resté
   l'ancien ; un cadrage changé par l'écran lui-même n'est jamais touché.
8. **« Ajuster la photo » absent** au-dessus des écrans « photo » et « cadrage », qui font déjà ce travail.
9. **Ambiance** : proposée seulement si le catalogue en offre plusieurs. Sous Épure, l'ambiance Intemporel enregistrée est
   conservée (règle 13-B).
10. **« Changer de style » (Sommaire) et la comparaison de l'aperçu** sont conservés (validé par la PO).

11. **Le HERO entier d'emblée** (option A, décision PO), agrandissement facultatif : voir § 7.

## 3. Qualifier les six univers sur un poste

```bash
HERITAGE_LOCAL_UNIVERSES=1 npx next dev
```

`next dev` seul remplace alors `config/artistic-qualification.ts` (toujours `null`) par
`artistic-qualification.local.ts`, qui ouvre les pilotes et donne aux huit identités non réalisées le HERO et la
vignette **universels** de leur collection, comme simple emplacement. Ce ne sont pas des créations culturelles.

Un build n'a jamais cet alias, même si la variable est posée ; `config/artistic-qualification.test.ts` le verrouille.
`isOpenToFamilies` reste la seule porte, relue par le serveur à chaque écriture.

**Ouvrir un univers** (décision QG) : qualifier ses deux identités dans le catalogue. Rien à changer dans UX-H.

## 4. Réserves conservées

- Validation qualifiée de la calligraphie arabe.
- Recette Safari et appareils réels (iOS, Android, lecteur d'écran).
- Migrations 13-B.02 puis UX-H impérativement appliquées, dans cet ordre, avant la mise en ligne du code.
- PostgREST antérieur à 16 : les refus `40001` des fonctions existantes y sont rejoués sans fin. Antérieur à UX-H ; version
  à vérifier en réception (`chef13-a-ux-h-confirmation-atomique.md`, § 2).
- Recette intégrée dans l'environnement de réception.
- Réception d'UX-G en production avant la fusion des HEROES culturels.
- REST-ART-01 : identité artistique après restauration (Chefs 10 et 14).
- Miniatures des univers : leur conception définitive revient au Chef 13-B (décision PO). L'organisation est validée.
- Les directives V9.0-A06, A07 et A08 citées par l'ordre de mission ne sont pas dans le dépôt : seul l'ordre a fait foi.

## 5. Qualification locale du 26 décembre 2026

Première livraison (`d652925`). Le complément, mesuré sur le SHA définitif, est au § 6.

Chromium, Next.js réel, Supabase local complet (PostgreSQL 17, Auth, PostgREST, Storage, toutes les migrations du
dépôt). Aucun service distant.

| Contrôle | Résultat |
|---|---|
| Tests applicatifs | 8 706 réussis, 31 ignorés déclarés, 0 anomalie CI-01 (socle : 8 660 et 31) |
| `npm run db:test` | 2 856 réussis, 0 échec |
| Journal Premium et HH1 | 33 réussis |
| Parcours invité, galerie des six univers | 25 sur 25 |
| Parcours connecté sur la vraie base (pannes, conflits, cadrages) | 17 sur 17 |
| Publication puis republication | 6 sur 6 : page publique inchangée avant, adresse et droits conservés |
| Build de production : univers fermés, requête falsifiée refusée | 7 sur 7 |
| 320 × 568 à 1440 × 900, paysage compris | aucun débordement, actions de l'invitation visibles sans défiler |
| HEROES universels avant/après, Mobile et Desktop | identiques au pixel près |

Performance : `/creer` passe de 528 à 537 Ko de JavaScript transféré. La galerie ne charge que des vignettes (20 à
31 Ko chacune), jamais un Master ; l'essai charge le seul Master affiché (249 Ko pour Musulman Épure sur téléphone,
complet en 2,7 s à 1,6 Mbit/s). Mesures faites sur poste, à refaire sur appareils réels.

La cible tactile du curseur de zoom (17 px de haut) est celle de l'outil T07 existant, laissé inchangé ; les flèches et
le geste sur la photo restent disponibles.

## 6. Complément de qualification (`30210b6`)

| Contrôle | Résultat |
|---|---|
| Échec simple, double échec, réseau coupé, réponse perdue, reprise, sur la vraie base | 9 sur 9 |
| « Mon style » sur toutes les rubriques, dont cérémonie (6 écrans), identité et fiche personnelle | 20 écrans, retour exact partout |
| HERO parcouru en entier, portrait et essai, de 320 × 568 à 844 × 390 | 100 % visible par défilement |
| Actions de l'essai pendant tout le défilement, paysage compris | toujours visibles, au moins 44 px |
| Nom calculé par le navigateur | bouton « Mon style », ouvre un dialogue nommé |

Les suites complètes rejouées sur le SHA définitif figurent dans le rapport de livraison, jamais ici : un résultat ne
peut pas être inscrit dans le commit qu'il qualifie.

## 7. Le HERO entier d'un regard

« Son portrait » et l'essai, d'où qu'il vienne, montrent le HERO complet dès l'ouverture, sans défiler, avec les
commandes principales. `HeroGlance` lui donne toute la place que l'écran laisse. Les moteurs publics ne sont pas
modifiés :

- **Mobile** : toutes les mesures d'un HERO suivent sa largeur ; un HERO plus étroit est le même HERO.
- **Desktop** : certains textes ont une taille fixe ; la mise en page pleine largeur est réduite d'un bloc.
- **Téléphone couché** : le HERO à gauche sur toute la hauteur, titre et commandes à droite.

« Agrandir » ouvre le même HERO à la pleine largeur de l'écran, avec défilement. « Voir en entier », Échap ou le Retour du
navigateur ramènent à l'essai intact. Rien n'est écrit.

Sur « Son portrait », titre et ambiance partagent une ligne, « Continuer » suit le HERO, et l'écran s'ouvre en haut.
L'invitation reste seconde : elle attend que le HERO soit arrivé, puis contemplé.

| Écran | HERO, Son portrait | HERO, essai |
|---|---|---|
| 320 × 568 | 165 × 293 | 205 × 365 |
| 360 × 640 | 205 × 365 | 246 × 437 |
| 375 × 667 | 221 × 392 | 261 × 464 |
| 390 × 844 | 320 × 569 | 350 × 622 |
| 568 × 320 | 180 × 320 | 180 × 320 |
| 667 × 375 | 211 × 375 | 211 × 375 |
| 844 × 390 | 219 × 390 | 219 × 390 |
| 1280 × 720 | 914 × 514 | 988 × 556 |
| 1440 × 900 | 1234 × 694 | 1308 × 736 |

Le ratio est identique à celui du HERO en grand. La place de chaque élément s'écarte d'au plus 1,5 % de la largeur du HERO,
sur les plus petits téléphones : le moteur du nom arrondit sa taille au pixel.
