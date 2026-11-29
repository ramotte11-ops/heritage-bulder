# 05-R2-A — « La dernière page » : rendus de référence

Direction artistique du parcours de publication, **validée par la Product Owner et le QG
le 29 novembre 2026**. Référence pour l'intégration fonctionnelle à venir (autorisation
distincte du QG). Aucune intégration n'est faite ici : le parcours de production est inchangé.

## Contenu

| Élément | Emplacement |
| --- | --- |
| Banc de démonstration (page de développement) | `app/pilote/publication-design/` |
| Script de capture | `scripts/pilot/publication-05r2a-capture.mjs` |
| Rendus de référence (JPEG, 38) | `img/` |
| Planche de présentation montrée à la PO | `presentation.html` (ouvre `img/` en relatif) |
| Empreintes SHA-256 | `SHA256SUMS` (`sha256sum -c SHA256SUMS` dans ce dossier) |

Les quatre interfaces, en ambiances Light et Dark, Desktop (1440 × 900) et Mobile (390 × 844) :

- **A** — invitation à publier, sous la dernière rubrique de l'aperçu ;
- **B** — vérification de l'adresse e-mail (saisie du code, plus les états `start`,
  `sending`, `error`, `change`, `verified`) ;
- **C** — confirmation de l'hommage gratuit (sommaire public, 45 jours, privé, six photographies) ;
- **D** — confirmation de l'hommage complet (sommaire textuel, dix ans, frise des durées).

Les fichiers `*-full.jpg` montrent les compositions entières (scène déroulée).

## Le banc

`app/pilote/publication-design/page.dev.tsx` n'existe qu'en développement : l'extension
`.dev.tsx` n'est servie que hors production (`next.config.ts`, `pageExtensionsFor`) et la page
appelle en plus `notFound()` en production. Maquettes statiques : aucune Server Action,
aucune lecture, aucune écriture. Seule la vraie rubrique Offrandes est réutilisée, telle quelle,
pour montrer la fin de l'hommage au-dessus de l'invitation.

Paramètres : `?screen=a|b|c|d&theme=light|dark`, plus `&state=start|code|error|change|sending|verified`
pour B, `&photos=N` pour C (8 par défaut), `&warn=1` pour l'avertissement de compte.

Données fictives : « Éléonore Vasseur », adresse en `exemple.fr`, photographies de démonstration
HERITAGE (`public/assets/contributions/v1/demo/`), recadrées. Textes en français ; l'anglais et
l'espagnol seront composés à l'intégration. Les durées de l'offre complète (dix ans, trois mois,
douze mois) illustrent le contrat 06-F : aucune date n'est affichée.

## Reproduire les rendus

```bash
npx next dev -p 3110
```

```bash
node scripts/pilot/publication-05r2a-capture.mjs http://localhost:3110 ./05-r2a-renders 2
```

Le script produit des PNG à l'échelle 2 (Playwright et Chromium de l'environnement, aucune
dépendance ajoutée). Les rendus de référence sont ces PNG convertis en JPEG :

```bash
python3 -c "import sys,glob;from PIL import Image;[Image.open(f).convert('RGB').save(f[:-4]+'.jpg','JPEG',quality=86,optimize=True,progressive=True) for f in glob.glob(sys.argv[1]+'/*.png')]" ./05-r2a-renders
```

Contrôle au moment de la sauvegarde (base `main` à `1feeae4`) : 36 des 38 PNG
reproduits sont identiques au pixel près aux originaux. Les deux autres
(`b-state-sending-*`) ne diffèrent que dans la zone de 34 × 34 px de l'indicateur
de chargement animé.

## Rendus principaux — empreintes SHA-256

| Rendu | SHA-256 |
| --- | --- |
| `a-light-desktop.jpg` | `b4f6dc575198564a4a6c000070861e21208e95368db5868d81b38fa91fb00033` |
| `a-light-mobile.jpg` | `d96e37e5766b1b76d0e054b4ee63229c17018828680427c1cb793e25b2c8e0b3` |
| `a-dark-desktop.jpg` | `4222088d9461d8dd00dc5bb3568ca105fa59f20fea7c869211b7faf806d1fa1c` |
| `a-dark-mobile.jpg` | `3f8ba1dc2a934516a71dddc0439ad7da71fdd45f690208ff83c0a8bf07359d35` |
| `b-light-desktop.jpg` | `cb9becc3fb4e0b76fcdc992236c5b8cb377f7ba8145750880da1e3fea51cebe0` |
| `b-light-mobile.jpg` | `bfe1a92a55f161dd29dd4fc03b71b041bd5f572ed53abbbc0ff56697fb0dab07` |
| `b-dark-desktop.jpg` | `d6177cb9a1aebf630af4a1d15cedbc3194ab28ec4ff98fde6986d5fdd2c1b895` |
| `b-dark-mobile.jpg` | `01dd8d0cf3649c3252c1db3f281edfdb15fed749b0ee82bc6509c32bcc0e9b8c` |
| `c-light-desktop.jpg` | `e986f1eee5b16036d2860e70753dd091bcf6008f76d74619ba5fc67006461bf9` |
| `c-light-mobile.jpg` | `c1748526a425170549009819d269eb11c780d595f0389df6a41311a8d8820bf1` |
| `c-dark-desktop.jpg` | `a6739198c02f3b438102d85fe692b652a84c5c6a177cb664bb1b6b9d996dbbb0` |
| `c-dark-mobile.jpg` | `33d6774aad9c935dcae6e26e01821308355d34b83b365a0aeda461a7d90c886c` |
| `d-light-desktop.jpg` | `1c8efdb8d0c2e0b4b8d9d3a2d0bfa801146152f42fb95958dbe0c80c723bdcba` |
| `d-light-mobile.jpg` | `13ff37a29a312a92c1b11cd4be2894b159cc503a2922b8a580a8c4021188f97a` |
| `d-dark-desktop.jpg` | `ed77d0ba0cec9013dbe27464efd22644ad4ca2981cc307c81eddcb8b9535c8f2` |
| `d-dark-mobile.jpg` | `4e04836772a2cd3fd0f75f0affd2fd730caf0daa3e5c68eef1abfe56ef043481` |

Les 22 autres rendus (compositions entières et états de B) figurent dans `SHA256SUMS`.
