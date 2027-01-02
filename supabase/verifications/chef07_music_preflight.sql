-- 07-MUSIQUE (Chef 07) — PRÉFLIGHT, avant les deux migrations (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.
-- Empreinte : md5(pg_proc.prosrc) du fichier relu.

select 'définitions' as bloc, 'aucune fonction musicale présente' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname like '%music%')::text as v) t
union all
select 'définitions' as bloc, 'admin_notification_facts_v1 (12-C.4-B)' as controle, 'f92bcf9b7d9aee284930a29ec3babb6d' as attendu, v as constate, case when v = 'f92bcf9b7d9aee284930a29ec3babb6d' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.admin_notification_facts_v1(timestamptz,timestamptz,text,integer)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'moteurs de publication, de droits et de suppression : ne changent pas' as controle, '10 f5a7e595a263e4267ececcf528ad6dbc' as attendu, v as constate, case when v = '10 f5a7e595a263e4267ececcf528ad6dbc' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) || ' ' || md5(string_agg(md5(prosrc), '' order by proname, md5(prosrc))) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('commit_memorial_draft_edit_v1', 'commit_memorial_publication_v5', 'commit_memorial_republication_v1', 'read_memorial_republication_v1', 'read_public_memorial_v1', 'read_public_media_term_v1', 'upgrade_memorial_access_v1', 'consume_activation_key_v2', 'claim_memorial_deletion_purge_v1', 'finish_memorial_deletion_purge_v1'))::text as v) t
union all
select 'schéma' as bloc, 'aucune table musicale présente' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from unnest(array['public.memorial_music', 'public.memorial_music_declarations', 'public.memorial_music_moderation', 'public.memorial_music_reports', 'public.memorial_music_traffic', 'public.memorial_music_limits']) t where to_regclass(t) is not null)::text as v) t
union all
select 'schéma' as bloc, 'marques « lue » : natures connues' as controle, 'CHECK ((notification_id ~ ''^(created|key|published|purchase|conversion|vigilance|incident|closed):[0-9a-f-]{36}$''::text))' as attendu, v as constate, case when v = 'CHECK ((notification_id ~ ''^(created|key|published|purchase|conversion|vigilance|incident|closed):[0-9a-f-]{36}$''::text))' then 'OK' else 'ECHEC' end as verdict
  from (select (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.admin_notification_reads'::regclass and conname = 'admin_notification_reads_notification_id_check')::text as v) t
union all
select 'schéma' as bloc, 'garde de contenu après effacement définitif (11-C)' as controle, '1' as attendu, v as constate, case when v = '1' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_proc where oid = to_regprocedure('public.guard_deleted_memorial_content_v1()'))::text as v) t
union all
select 'contenu' as bloc, 'aucune référence musicale avant la fonctionnalité' as controle, '0 brouillon(s), 0 copie(s) publiée(s)' as attendu, v as constate, case when v = '0 brouillon(s), 0 copie(s) publiée(s)' then 'OK' else 'ECHEC' end as verdict
  from (select (select (select count(*) from public.memorial_drafts where content ? 'music') || ' brouillon(s), ' || (select count(*) from public.memorial_published_snapshots where content ? 'music') || ' copie(s) publiée(s)')::text as v) t
union all
select 'stockage' as bloc, 'memorial-media : privé' as controle, 'false' as attendu, v as constate, case when v = 'false' then 'OK' else 'ECHEC' end as verdict
  from (select (select b.public::text from storage.buckets b where b.id = 'memorial-media')::text as v) t
union all
select 'offre' as bloc, 'la copie publiée gratuite ne peut pas porter la musique' as controle, 'false' as attendu, v as constate, case when v = 'false' then 'OK' else 'ECHEC' end as verdict
  from (select (select ('music' = any (avis_snapshot_keys))::text from public.memorial_access_settings)::text as v) t
union all
select 'sécurité' as bloc, 'déclencheur C3 actif' as controle, 'O' as attendu, v as constate, case when v = 'O' then 'OK' else 'ECHEC' end as verdict
  from (select (select evtenabled from pg_event_trigger where evtname = 'heritage_c3_close_public_function_acl')::text as v) t
union all
select 'inventaire' as bloc, 'memorial-media : types acceptés' as controle, 'informatif' as attendu, (select coalesce(string_agg(x, ',' order by x), 'sans liste') from storage.buckets b, unnest(b.allowed_mime_types) x where b.id = 'memorial-media')::text as constate, 'OK' as verdict;
