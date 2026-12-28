-- HERITAGE HOMMAGE — UX-H (Chef 13-A, accord 13-B, GO QG du 26 décembre 2026) :
-- confirmation artistique atomique.
--
-- STATUT : NON APPLIQUÉE. Qualifiée sur PostgreSQL jetable uniquement.
-- Application distante réservée à une mission QG distincte. ORDRE :
-- 20261226120000_chef13_b02 d'abord, cette migration ensuite, le code en dernier.
--
-- « Choisir cette création » peut écrire l'identité (memorials) ET du contenu
-- (memorial_drafts : cadrage ajusté, fin de « Son portrait »). Ici, les deux ou
-- rien : une seule transaction. Les deux contrats existants sont appelés tels
-- quels, donc mêmes contrôles, mêmes erreurs, même audit, et même ordre de
-- verrous que toutes les écritures de l'atelier : memorials, puis memorial_drafts.
--
-- Un conflit (40001 dans ces deux contrats) ressort en HA409 : PostgREST rejoue
-- de lui-même, sans fin avant sa version 16, toute transaction refusée en 40001
-- (PostgREST #3673). Ce conflit-ci est définitif : la famille doit l'apprendre.
--
-- Additive : aucune table, colonne, donnée ni fonction existante modifiée.
-- C3 retire tout EXECUTE à chaque CREATE FUNCTION : droits réaffirmés.
begin;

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
exception when serialization_failure then
  raise exception '%', sqlerrm using errcode = 'HA409';
end;
$$;
revoke all on function public.commit_memorial_artistic_confirmation_v1(
  uuid, uuid, text, timestamptz, text, text, text, text, text, text, bigint, jsonb, text[])
  from public, anon, authenticated, service_role;
grant execute on function public.commit_memorial_artistic_confirmation_v1(
  uuid, uuid, text, timestamptz, text, text, text, text, text, text, bigint, jsonb, text[])
  to service_role;
comment on function public.commit_memorial_artistic_confirmation_v1(
  uuid, uuid, text, timestamptz, text, text, text, text, text, text, bigint, jsonb, text[])
  is 'UX-H : identité artistique et contenu du brouillon, ensemble ou pas du tout.';

commit;
