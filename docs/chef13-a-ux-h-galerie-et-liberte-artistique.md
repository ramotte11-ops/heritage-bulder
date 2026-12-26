# UX-H — Galerie et liberté artistique (Chef 13-A)

« Choisir librement, essayer sans risque, changer sans rien perdre. »

Socle : Phase 1.5 et contrat de persistance 13-B.02 (`b0befad`). Aucune migration, aucun asset, aucune
dépendance ajoutés. Ce document décrit ce que le code fait et ce qui reste à recetter ; il n'ouvre aucun univers.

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
  « Son portrait » sont du contenu : préparés et contrôlés avant, écrits sous la révision du brouillon juste après
  l'identité. Si cette seconde écriture échoue, l'identité précédente est remise. **Ce sont deux
  transactions : le double échec reste ouvert**, voir `chef13-a-ux-h-confirmation-atomique.md`. L'écran relit l'état
  enregistré avant d'affirmer un échec.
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
- Migration 13-B.02 impérativement appliquée avant la mise en ligne du code. UX-H n'en ajoute aucune.
- Réception d'UX-G en production avant la fusion des HEROES culturels.
- REST-ART-01 : identité artistique après restauration (Chefs 10 et 14).
- Confirmation atomique : décision 13-A / 13-B attendue avant toute mise en service.
- Miniatures des univers : leur conception définitive revient au Chef 13-B (décision PO). L'organisation est validée.
- Téléphone : un HERO est aussi haut que l'écran. Il se voit en entier en faisant défiler, les actions restant
  visibles ; jamais entièrement d'un seul regard, comme sur la page publique.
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

## 6. Complément de qualification

| Contrôle | Résultat |
|---|---|
| Échec simple, double échec, réseau coupé, réponse perdue, reprise, sur la vraie base | 9 sur 9 |
| « Mon style » sur toutes les rubriques, dont cérémonie (6 écrans), identité et fiche personnelle | 20 écrans, retour exact partout |
| HERO parcouru en entier, portrait et essai, de 320 × 568 à 844 × 390 | 100 % visible par défilement |
| Actions de l'essai pendant tout le défilement, paysage compris | toujours visibles, au moins 44 px |
| Nom calculé par le navigateur | bouton « Mon style », ouvre un dialogue nommé |

Les suites complètes rejouées sur le SHA définitif figurent dans le rapport de livraison, jamais ici : un résultat ne
peut pas être inscrit dans le commit qu'il qualifie.
