# 13-B.10 — Gestes symboliques culturels

Vingt compositions (cinq univers × deux collections × Mobile / Desktop) pour
l'**unique** moteur A15. Rien n'est appliqué à distance : la migration est
qualifiée sur une base locale jetable.

## Trois gestes par univers publié

| Univers | Geste propre | Identité enregistrée |
| --- | --- | --- |
| Universel, Chrétien | Allumer une bougie | `bougie` |
| Musulman | Faire une Douaa | `douaa` |
| Juif | Déposer une pierre | `pierre` |
| Indien | Allumer une diya | `diya` |
| Africain | Déposer une graine | `graine` |

« Déposer une fleur » (`lys`) et « Offrir un cœur » (`coeur`) sont communs. La
graine est un geste proposé par HERITAGE ; elle ne représente aucune tradition
commune aux cultures africaines. La confirmation de la Douaa parle d'une
**intention** déposée : elle n'accomplit aucune prière à la place du visiteur.

Le catalogue est `config/symbolic-gestures.ts` ; la base applique le même
(`symbolic_gesture_offered_v1`), un test compare les deux.

## Un seul moteur

`SymbolicOfferingsV1` reçoit une prop facultative `composition` : des données
(`config/symbolic-offerings-compositions/`), sans état ni règle. Sans elle, le
rendu universel est celui d'avant. Le chemin est celui des autres rubriques :
`symbolicOfferingsCompositionOf(identité)` → contexte d'assemblage → adaptateur
→ rubrique. Une composition d'une autre collection est ignorée.

- Bougie et diya : objet **éteint**, flamme et halo indépendants, même
  chorégraphie. La phrase ne paraît qu'une fois l'enregistrement confirmé.
- Graine : le récipient vide, puis la graine s'y dépose.
- Pierre : elle descend et se pose. Misbaha : elle paraît lentement.
- `prefers-reduced-motion` : état final immédiat.
- Seul le format affiché télécharge ses objets.

## Base de données

`supabase/migrations/20261227090000_chef13_b10_cultural_gestures.sql`, additive :

1. la contrainte `kind` accepte quatre valeurs de plus ; aucune ligne touchée ;
2. `symbolic_gesture_offered_v1`, exécutable par aucun rôle client ;
3. `record_symbolic_offering_v1` : même signature, mêmes droits, mêmes
   protections. L'univers est lu dans l'**instantané publié**. Un geste non
   proposé répond `refused`, après le contrôle d'idempotence (un geste déjà
   enregistré reste acquis) et avant tout compteur.

Le retour arrière (`supabase/rollbacks/`) **refuse** de s'appliquer si un geste
culturel existe : aucun geste n'est supprimé ni converti pour revenir en arrière.

**Ordre de mise en service** : 13-B.02 puis 13-B.10 en base AVANT le code.
L'espace famille lit `memorials.artistic_universe` (colonne de 13-B.02).

## Gestes d'un ancien univers

Un changement d'univers ne supprime, ne convertit et ne réinterprète rien.

- Le carnet des attentions liste chaque geste avec son nom et son icône.
- Les compteurs montrent le cœur, le geste de l'univers actuel et la fleur,
  **puis** tout autre geste déjà reçu. Exemple, indien devenu africain :
  « Cœurs 1 · Graines 3 · Fleurs 0 · Diyas 2 ».
- L'univers universel garde exactement ses trois compteurs.
- La page publique n'affichait et n'affiche aucun geste reçu.

Un changement non encore republié est privé : l'univers publié continue de
décider des gestes proposés et acceptés.

## Écarts assumés avec les maquettes

- « HOMMAGE INTEMPOREL » n'apparaît pas en Épure : le logo officiel dit
  « HOMMAGE ».
- Polices officielles des collections, donc graisses et manuscrites différentes
  de celles des maquettes ; tailles réglées pour retrouver leurs largeurs.
- Cadres Intemporel : l'angle le plus net de la maquette sert aux quatre coins.
- Scènes Intemporel de la fleur, du cœur et de la bougie : objets HD universels.
  Le lys indien Mobile garde un feuillage olive.
- Petit trait sous « honorer » (Intemporel chrétien Mobile) non repris.

## Contrôle

`scripts/db/cultural-gestures-contract.sh` (dans `npm run db:test`),
`supabase/verifications/chef13_b10_{preflight,postflight}.sql`, et le banc
`/pilote/offrandes?c=epure-indien&nu=1` en développement seulement.
