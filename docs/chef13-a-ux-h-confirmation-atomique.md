# UX-H / 13-B — Proposition : confirmation atomique

Statut : **proposition soumise au Chef 13-A pour coordination avec le Chef 13-B.** Rien n'est versé dans
`supabase/migrations`, rien n'est appliqué, le contrat 13-B n'est pas modifié.

## 1. Le problème

« Choisir cette création » peut écrire deux choses : l'identité (`memorials`) et du contenu (`memorial_drafts` :
cadrage ajusté, fin de « Son portrait »). 13-B.02 n'offre qu'une fonction par table, donc deux transactions. Si la
seconde échoue, UX-H remet l'identité ; si cette remise échoue aussi, ou si le serveur s'arrête entre les deux,
l'identité reste changée sans son cadrage.

Un style choisi seul, et tout le parcours invité, n'ont pas ce défaut : une seule écriture chacun.

## 2. Ce qui a été écarté

| Piste | Pourquoi elle ne garantit rien |
|---|---|
| Réessayer, ou remettre plus longtemps | un arrêt du serveur interrompt aussi le réessai |
| Écrire le contenu avant l'identité | le même défaut, inversé |
| Noter une intention dans le brouillon, la terminer à la lecture | change la source de vérité du style pour l'aperçu, la publication et la republication : contrat 13-B modifié, plus largement |
| Retirer « Ajuster la photo » de l'essai | contraire à UX-H05, et la fin de « Son portrait » reste une seconde écriture |
| Une fonction SQL existante | aucune n'écrit les deux tables (publication et republication n'écrivent que la copie publiée) |

Une cohérence durable demande une seule transaction, donc **une nouvelle migration**.

## 3. La proposition

Une fonction de plus, qui appelle les deux existantes telles quelles, comme `commit_memorial_publication_v5` appelle
la v4. Aucune table, colonne ou donnée touchée ; aucune fonction redéfinie. Retour arrière : supprimer la fonction.

```sql
-- PROPOSITION UX-H / 13-B, NON VERSÉE dans supabase/migrations, NON APPLIQUÉE.
-- Une confirmation = identité ET contenu, ou rien : une seule transaction.
-- Les deux contrats existants sont appelés tels quels (même ordre de verrous :
-- memorials puis memorial_drafts, mêmes contrôles, mêmes erreurs, même audit).
create function public.commit_memorial_artistic_confirmation_v1(
  p_memorial_id uuid,
  p_owner_id uuid,
  p_expected_status text,
  p_expected_first_published_at timestamptz,
  p_expected_skin text,
  p_expected_artistic_universe text,
  p_expected_skin_variant text,
  p_skin text,
  p_artistic_universe text,
  p_skin_variant text,
  p_expected_revision bigint,
  p_content jsonb,
  p_mutation_targets text[]
)
returns table (updated_at timestamptz, revision bigint)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.commit_memorial_artistic_identity_v1(
    p_memorial_id, p_owner_id, p_expected_status, p_expected_first_published_at,
    p_expected_skin, p_expected_artistic_universe, p_expected_skin_variant,
    p_skin, p_artistic_universe, p_skin_variant);
  return query
    select d.updated_at, d.revision
      from public.commit_memorial_draft_edit_v1(
        p_memorial_id, p_owner_id, p_expected_revision, p_expected_status,
        p_expected_first_published_at, p_content, 'content.saved', p_mutation_targets) d;
end;
$$;
revoke all on function public.commit_memorial_artistic_confirmation_v1(
  uuid, uuid, text, timestamptz, text, text, text, text, text, text, bigint, jsonb, text[])
  from public, anon, authenticated, service_role;
grant execute on function public.commit_memorial_artistic_confirmation_v1(
  uuid, uuid, text, timestamptz, text, text, text, text, text, text, bigint, jsonb, text[])
  to service_role;
```

Côté application, après accord :
- `commitAuthorizedArtisticIdentity` et `commitAuthorizedDraftEdit` (13-B, partagé) gardent leurs contrôles ; une
  troisième entrée les enchaîne, puis appelle cette fonction ;
- `confirmArtisticTrialAction` l'utilise dès qu'il y a du contenu à écrire et perd sa remise en arrière ;
- déploiement : la migration d'abord, le code ensuite, comme 13-B.02.

## 4. Preuve sur base locale jetable

Fonction créée puis retirée, sur PostgreSQL 17 avec toutes les migrations du dépôt : **17 contrôles sur 17**.
Révision périmée, identité changée ailleurs, autre famille, univers inconnu, panne pendant la seconde écriture,
**connexion tuée entre les deux écritures** : l'état est chaque fois identique à l'état de départ. Succès : une seule
révision. Même demande rejouée après une réponse perdue : conflit, jamais de double écriture. Quatre confirmations
simultanées : une seule passe. Exécutable par `service_role` seul.

## 5. En attendant : l'interface ne ment plus

Sans toucher au contrat 13-B, UX-H n'affirme plus un échec qu'elle n'a pas vérifié. Après une confirmation sans
réponse sûre, elle relit le style et la révision du brouillon :

| État relu | Ce que dit l'écran |
|---|---|
| Identique au départ | « Votre choix n'a pas pu être enregistré » ; réessai possible |
| Différent, ou illisible | « Nous n'avons pas pu confirmer l'enregistrement de votre choix » ; seule commande : vérifier |

La vérification rouvre l'atelier sur l'état réellement enregistré.

**Ce que cela ne règle pas :** après un double échec, le style peut toujours être enregistré sans son cadrage. L'écran
ne le cache plus, mais seule la transaction unique l'empêche. Et une demande encore en route au moment de la relecture
peut aboutir juste après : un réessai reçoit alors un conflit, qui recharge l'état réel.

## 6. Décision demandée

1. Accord du Chef 13-B sur la fonction et sur l'entrée partagée dans `lib/memorial/persist-edit.ts`.
2. Migration distincte, ou ajout au lot 13-B.02 tant qu'il n'est pas appliqué (`supabase/migrations` reste en ajout
   seul : ce serait un fichier de plus dans le même lot).
3. Tant que la décision n'est pas prise, ne pas mettre UX-H en service.
