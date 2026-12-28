-- HERITAGE HOMMAGE — QG-QUAL-01 : RETOUR ARRIÈRE du code de conflit.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : jamais appliqué automatiquement,
-- uniquement sur décision explicite du QG. Rend aux 21 fonctions leur code 40001,
-- donc le rejeu sans fin sous un PostgREST antérieur à 16 : à n'employer que pour
-- retirer ensuite les migrations du lot. Aucune donnée touchée. La confirmation
-- UX-H, qui sort en HA409 depuis toujours, n'est pas dans la liste.
begin;

do $conflits$
declare
  c_fonctions constant text[] := array[
    'commit_memorial_artistic_identity_v1', 'commit_memorial_configuration_edit_v1', 'commit_memorial_draft_edit_v1',
    'commit_memorial_publication_v1', 'commit_memorial_publication_v2', 'commit_memorial_publication_v3',
    'commit_memorial_publication_v4', 'commit_memorial_publication_v5', 'commit_memorial_republication_v1',
    'finalize_memorial_media_upload_v1', 'finish_gallery_media_retirement_v1', 'finish_hero_media_retirement_v1',
    'finish_pending_media_cleanup_v1', 'finish_scheduled_media_cleanup_v1', 'guard_new_memorial_photo_references_v1',
    'guard_publishing_pending_hero_cleanup_v1', 'guard_retiring_media_references_v1', 'record_media_album_variant_v1',
    'reserve_gallery_media_retirement_v1', 'reserve_hero_media_retirement_v1', 'reserve_pending_media_cleanup_v1'];
  c_ancien  constant text := '(errcode\s*=\s*)''HA409''';
  c_nouveau constant text := '\1''40001''';
  v_faites integer := 0;
  v_droit record;
  v_apres pg_catalog.pg_proc%rowtype;
  f record;
begin
  for f in
    select p.oid, p.oid::regprocedure::text as nom, p.proowner, p.prosrc,
           coalesce(p.proacl, acldefault('f', p.proowner)) as droits,
           -- proargdefaults garde une position de lecture interne : les arguments se comparent en clair.
           to_jsonb(p) - 'prosrc' - 'proacl' - 'proargdefaults' as fiche, pg_get_function_arguments(p.oid) as arguments
      from pg_catalog.pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname = any (c_fonctions) and p.prosrc ~ c_ancien
     order by 2
  loop
    execute regexp_replace(pg_get_functiondef(f.oid), c_ancien, c_nouveau, 'g');
    for v_droit in
      select a.grantee::regrole::text as role from aclexplode(f.droits) a
       where a.grantee not in (0, f.proowner) and a.privilege_type = 'EXECUTE'
    loop
      execute format('grant execute on function %s to %s', f.nom, v_droit.role);
    end loop;

    select * into strict v_apres from pg_catalog.pg_proc where oid = f.oid;
    if v_apres.prosrc is distinct from regexp_replace(f.prosrc, c_ancien, c_nouveau, 'g')
       or to_jsonb(v_apres) - 'prosrc' - 'proacl' - 'proargdefaults' is distinct from f.fiche
       or pg_get_function_arguments(f.oid) is distinct from f.arguments
       or (select array_agg(a::text order by a::text) from unnest(v_apres.proacl) a)
          is distinct from (select array_agg(a::text order by a::text) from unnest(f.droits) a) then
      raise exception 'conflits : % aurait changé au-delà de son code de conflit', f.nom;
    end if;
    v_faites := v_faites + 1;
  end loop;

  if v_faites <> cardinality(c_fonctions) then
    raise exception 'conflits : % fonctions trouvées, % attendues', v_faites, cardinality(c_fonctions);
  end if;
end
$conflits$;

commit;
