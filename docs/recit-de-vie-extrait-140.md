# Récit de vie — textes libres et extrait de 140 caractères

Décision PO définitive (UX-F, F07). Remplace la limite de saisie de 240
caractères, supprimée avec son compteur.

Concerne les trois chapitres saisis dans « Quelques mots sur la personne » :
A10 « Son histoire, sa personnalité », A11 « Ses petits bonheurs », A12 « Son
empreinte dans nos vies ».

## Saisie et données

- Aucune limite, aucun compteur : ce que la famille écrit ou colle est accepté.
- Le texte est enregistré, transféré, publié et republié **en entier**. Aucune
  de ces étapes n'impose de longueur (ni validation, ni base de données).
- Rien n'est raccourci dans les données : l'extrait n'est qu'un affichage.

## Dans l'hommage

- Jusqu'à 140 caractères : le texte entier, sans autre commande.
- Au-delà : un extrait de 140 caractères au plus, points de suspension
  compris, coupé entre deux mots, puis « Voir plus » (« Read more »,
  « Ver más »).
- Seule exception : un premier mot plus long que l'extrait à lui seul. Aucun
  mot entier ne tient ; il est alors montré jusqu'à la place disponible.
- « Voir plus » ouvre une page de lecture : titre du chapitre, texte intégral,
  alinéas de la famille conservés. « Retour à l'hommage » ou Échap la ferment ;
  l'hommage est retrouvé à la même position.

On compte des points de code Unicode sur le texte normalisé (NFC, blancs réunis).

Code : `lib/memorial/life-story-excerpt.ts`,
`components/memorial/life-story/LifeStoryChapterText.tsx` (commun à toutes les
collections), page secondaire `components/memorial/secondary-page`.

## Champs vides

Les textes de secours HERITAGE restent affichés pour un chapitre vide ; ils ne
sont jamais écrits dans les données.
