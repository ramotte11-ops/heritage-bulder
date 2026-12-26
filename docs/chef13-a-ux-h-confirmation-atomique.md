# UX-H / 13-B — Confirmation artistique atomique

Statut : **développée et qualifiée localement**, selon l'accord de principe du Chef 13-B et le GO QG du 26 décembre
2026. **Appliquée nulle part à distance.**

## 1. Ce qu'elle garantit

« Choisir cette création » peut écrire deux choses : l'identité (`memorials`) et du contenu (`memorial_drafts` :
cadrage ajusté, fin de « Son portrait »). Les deux sont enregistrées dans **une seule transaction PostgreSQL, ou aucune**.
La remise en arrière que faisait l'application a été supprimée : la base annule elle-même.

| Confirmation | Chemin |
|---|---|
| Style seul | `commit_memorial_artistic_identity_v1` (13-B.02), inchangé |
| Style et contenu, ou contenu seul | `commit_memorial_artistic_confirmation_v1`, nouveau |
| Invité | une écriture locale, inchangée |

## 2. La migration

`supabase/migrations/20261226130000_chef13_ux_h_artistic_confirmation.sql`, distincte de 13-B.02 et placée après elle.
Une seule fonction, qui appelle telles quelles celles de l'identité et du brouillon. Aucune table, colonne ou donnée ;
aucune fonction existante redéfinie. Les contrôles, l'audit et l'ordre des verrous (`memorials`, puis
`memorial_drafts`) sont donc ceux de toutes les écritures de l'atelier. Exécutable par `service_role` seul.

**Un conflit ressort en `HA409`, pas en `40001`.** Avant sa version 16, PostgREST rejoue de lui-même, sans fin, toute
transaction refusée en `40001` (PostgREST #3673, corrigé le 7 août 2026). Constaté ici avec PostgREST 13.0.4 : la famille
n'avait jamais de réponse, et la requête continuait après son départ en verrouillant l'hommage. Le conflit de cette
fonction est définitif ; il sort sous un code que PostgREST transmet aussitôt.

> **Réserve ouverte, antérieure à UX-H et hors de son périmètre.** Les fonctions existantes qui refusent en `40001`
> (sauvegarde du brouillon, identité seule, publication, republication…) ont ce même comportement derrière un PostgREST
> antérieur à 16. L'application compare presque toujours la révision avant d'écrire, ce qui le rend rare : il faut deux
> écritures au même instant. **À vérifier dans l'environnement de réception : la version de PostgREST du projet Supabase.**

## 3. Côté application

- `lib/memorial/persist-edit.ts` : les contrôles de l'identité et ceux du contenu sont nommés et partagés
  (`authorizeArtisticIdentity`, `authorizeDraftContent`) ; `commitAuthorizedArtisticConfirmation` les exécute **tous les
  deux**, puis fait une seule écriture. Les deux entrées 13-B gardent leur comportement.
- `artistic-trial-actions.ts` : un seul appel, plus aucune compensation.
- `StyleStudio.tsx` : « n'a pas pu être enregistré » n'est dit que si rien n'est parti, ou si le serveur a répondu par un
  refus **et** que la relecture montre l'état de départ. Sans réponse, l'écriture peut encore aboutir : l'écran le dit et
  n'offre que « Vérifier l'enregistrement », qui rouvre l'atelier sur l'état réel.

## 4. Mise en service (aucune étape n'est autorisée à ce jour)

| Ordre | Étape | Condition pour continuer |
|---|---|---|
| 1 | `supabase/verifications/chef13_b02_preflight.sql`, migration `20261226120000`, son postflight | zéro ECHEC |
| 2 | `supabase/verifications/chef13_ux_h_preflight.sql`, migration `20261226130000`, son postflight | zéro ECHEC |
| 3 | Code UX-H | étapes 1 et 2 terminées |
| 4 | Recette intégrée, PostgREST réel compris | avant toute ouverture d'univers |

- Entre 2 et 3, le code en service continue de fonctionner : rien de ce qu'il appelle ne change.
- Le code sans la migration 2 : les confirmations avec contenu échouent, sans rien écrire. Le code sans la migration 1 ne
  fonctionne pas : c'est la condition 13-B.02, inchangée.
- Fusionner le code ne doit pas précéder les migrations si la fusion déclenche une mise en ligne.

**Retour arrière, dans l'ordre inverse** : le code ; puis
`supabase/rollbacks/20261226130000_chef13_ux_h_artistic_confirmation.down.sql`, toujours possible car aucune donnée n'en
dépend ; puis seulement, si besoin, celui de 13-B.02, qui se refuse dès qu'un univers est enregistré.

## 5. Preuves reproductibles

| Preuve | Où |
|---|---|
| Atomicité, refus, panne pendant la seconde écriture, connexion tuée, réponse perdue, courses, instantané public, droits, retour arrière | `scripts/db/artistic-confirmation-contract.sh`, dans `npm run db:test` |
| Contrôles serveur des deux écritures, aucune écriture au moindre refus | `lib/memorial/artistic-persistence.test.tsx` |
| Câblage, conflit nommé, rejeu sans double écriture | `artistic-trial-actions.test.ts`, `memorial-edit-repository.test.ts` |
| Annonce honnête selon la réponse reçue | `components/builder/style/StyleStudio.test.tsx` |
