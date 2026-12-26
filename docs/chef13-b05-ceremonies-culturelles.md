# Chef 13 — 13-B.05 · Cérémonie, généralisation culturelle

Départ : `15c95fa`. Aucune migration, aucune ouverture commerciale : les dix
identités culturelles restent au stade `pilot`.

## Principe

L'identité artistique confirmée avec le HERO (`skin` + `artistic_universe`)
détermine la Cérémonie, comme elle détermine déjà l'Avis de décès. Aucun choix
par rubrique, aucune donnée nouvelle, aucun champ nouveau.

- `config/ceremony-compositions/` : dix compositions, en données seules
  (papiers, encres, sprite d'ornements) ; `layout.ts` porte la géométrie, une
  fois par collection et par format.
- `ceremonyCompositionOf(identity)` (catalogue) : même clé que le HERO.
- `assemble-memorial` → `renderer-adapters` : la composition n'est transmise
  qu'au renderer de sa collection. Page publique et aperçu privé passent par les
  mêmes composants.
- `ceremony/sheet/CeremonySheet` : le corps commun (textes, encadrés, règles de
  présence, lien de carte, papier extensible), extrait de `CeremonyEpure` sans
  changer son DOM ni son CSS.
- `ceremony/cultural/` : l'habillage des dix compositions.

Sans composition, `CeremonyV2` et `CeremonyEpure` rendent la Cérémonie
universelle à l'identique.

## Contrat fonctionnel : inchangé

Un encadré n'existe que si l'un de ses champs est renseigné ; le lien « Voir sur
la carte » n'existe qu'avec une adresse. Les quatre zones des maquettes ne
rendent rien obligatoire. Un contenu long agrandit son encadré, puis le papier :
rien n'est tronqué ni réduit. Seul l'interlettrage d'un intitulé HERITAGE peut se
resserrer pour tenir sur une ligne, comme en Épure universel.

## Le pictogramme du lieu est un décor

Mosquée, synagogue, église, temple, maison ou baobab illustrent l'univers choisi.
Ils sont `aria-hidden` et ne décrivent jamais le lieu réel, qui est toujours
celui que la famille a écrit. Aucun lieu ni rite n'est déduit de l'univers.

## Assets

`public/assets/ceremony/{intemporel,epure}/cultures/<univers>/`, et leurs copies
empreintées servies en production. Par composition et format : Master
(941 × 1671/1672 ou 1670/1671 × 941) et bande d'extension en AVIF et WebP,
ornements en un WebP sans perte avec transparence. Le navigateur ne charge que
le format et la culture affichés.

Les encadrés sont dessinés en CSS et non dans le décor : leur nombre et leur
hauteur dépendent des informations de la famille.

## Écarts assumés avec les maquettes

- Trait décoratif sous la phrase finale (Chrétien · Intemporel · Desktop) et T
  orné de quelques maquettes : non repris, la phrase est un texte traduit.
- Points de la chronologie alignés sur chaque moment (la maquette les décale).
- En-tête Mobile Intemporel centré sur la page (décalé de 20 px à gauche sur les
  maquettes).
- Africain · Intemporel · Mobile : baobab, là où les trois autres formats portent
  une maison. Conforme à la maquette reçue.

Aucune inscription culturelle : les maquettes n'en portent pas.

## Banc d'essai

`/pilote/ceremonies?identity=epure-juif&case=long` (développement seulement).
