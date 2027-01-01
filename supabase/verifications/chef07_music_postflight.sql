-- 07-MUSIQUE (Chef 07) — POSTFLIGHT, juste après les deux migrations (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.
-- Empreinte : md5(pg_proc.prosrc) du fichier relu.

select 'définitions' as bloc, 'admin_music_moderate_v1' as controle, 'b5644fc62edc140618796e3b5fbb19f9' as attendu, v as constate, case when v = 'b5644fc62edc140618796e3b5fbb19f9' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.admin_music_moderate_v1(uuid,uuid,text,uuid,text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'admin_music_read_v1' as controle, 'c583dbe0bb7c34ba436c330976f74060' as attendu, v as constate, case when v = 'c583dbe0bb7c34ba436c330976f74060' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.admin_music_read_v1(text,integer,integer)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'admin_notification_facts_v1' as controle, 'db2f1efda2ae6444bbeb8230e0785c30' as attendu, v as constate, case when v = 'db2f1efda2ae6444bbeb8230e0785c30' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.admin_notification_facts_v1(timestamptz,timestamptz,text,integer)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'begin_memorial_music_v1' as controle, 'd0a256ac79eb700502798fb374296627' as attendu, v as constate, case when v = 'd0a256ac79eb700502798fb374296627' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.begin_memorial_music_v1(uuid,uuid,text,integer,integer,text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'claim_memorial_music_cleanup_v1' as controle, '4592d162b9cbc91ce45e0e196c60fa62' as attendu, v as constate, case when v = '4592d162b9cbc91ce45e0e196c60fa62' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.claim_memorial_music_cleanup_v1(uuid,integer)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'complete_memorial_music_v1' as controle, 'a8afe4dbaeaa1f5f7b26ca1e92b5c104' as attendu, v as constate, case when v = 'a8afe4dbaeaa1f5f7b26ca1e92b5c104' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.complete_memorial_music_v1(uuid,uuid,uuid,uuid,text,text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'finish_memorial_music_cleanup_v1' as controle, '2ca601736cde6e3659bfa53688835231' as attendu, v as constate, case when v = '2ca601736cde6e3659bfa53688835231' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.finish_memorial_music_cleanup_v1(uuid,uuid,boolean)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'guard_memorial_music_reference_v1' as controle, '4691b3367b3f347b7a6672671e5f4278' as attendu, v as constate, case when v = '4691b3367b3f347b7a6672671e5f4278' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.guard_memorial_music_reference_v1()')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'issue_public_memorial_music_v1' as controle, '6953630e1a0e793824569f6251a841de' as attendu, v as constate, case when v = '6953630e1a0e793824569f6251a841de' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.issue_public_memorial_music_v1(text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'keep_memorial_music_declaration_v1' as controle, 'd5b2b92b845d1240f15287624f739c6a' as attendu, v as constate, case when v = 'd5b2b92b845d1240f15287624f739c6a' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.keep_memorial_music_declaration_v1()')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'memorial_content_music_v1' as controle, '67fec4a3568e08d74db32fed5d754231' as attendu, v as constate, case when v = '67fec4a3568e08d74db32fed5d754231' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.memorial_content_music_v1(jsonb)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'memorial_music_within_limits_v1' as controle, 'a899eba9c522c3498672782a0807c885' as attendu, v as constate, case when v = 'a899eba9c522c3498672782a0807c885' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.memorial_music_within_limits_v1(uuid)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'purge_memorial_music_v1' as controle, 'afd44c1084fc0fb8b13897121d761d65' as attendu, v as constate, case when v = 'afd44c1084fc0fb8b13897121d761d65' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.purge_memorial_music_v1()')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'read_memorial_music_v1' as controle, '36846033f49800449d6d70aa9341e71a' as attendu, v as constate, case when v = '36846033f49800449d6d70aa9341e71a' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_memorial_music_v1(uuid,uuid)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'read_public_memorial_music_v1' as controle, 'ec13d08950838d47beefc580d096257c' as attendu, v as constate, case when v = 'ec13d08950838d47beefc580d096257c' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_public_memorial_music_v1(text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'report_memorial_music_v1' as controle, '5ce18d45842bd0ea23586d31bedada0a' as attendu, v as constate, case when v = '5ce18d45842bd0ea23586d31bedada0a' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.report_memorial_music_v1(text,text,text,text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'retire_detached_memorial_music_v1' as controle, '6980991123118957420e2e3d0ea983a0' as attendu, v as constate, case when v = '6980991123118957420e2e3d0ea983a0' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.retire_detached_memorial_music_v1()')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'moteurs de publication, de droits et de suppression : inchangés' as controle, '10 f5a7e595a263e4267ececcf528ad6dbc' as attendu, v as constate, case when v = '10 f5a7e595a263e4267ececcf528ad6dbc' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) || ' ' || md5(string_agg(md5(prosrc), '' order by proname, md5(prosrc))) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('commit_memorial_draft_edit_v1', 'commit_memorial_publication_v5', 'commit_memorial_republication_v1', 'read_memorial_republication_v1', 'read_public_memorial_v1', 'read_public_media_term_v1', 'upgrade_memorial_access_v1', 'consume_activation_key_v2', 'claim_memorial_deletion_purge_v1', 'finish_memorial_deletion_purge_v1'))::text as v) t
union all
select 'schéma' as bloc, 'six tables, sécurité par ligne active, aucune politique' as controle, '6 / 6 / 0' as attendu, v as constate, case when v = '6 / 6 / 0' then 'OK' else 'ECHEC' end as verdict
  from (select (select (select count(*) from unnest(array['public.memorial_music', 'public.memorial_music_declarations', 'public.memorial_music_moderation', 'public.memorial_music_reports', 'public.memorial_music_traffic', 'public.memorial_music_limits']) t where to_regclass(t) is not null) || ' / ' || (select count(*) from unnest(array['public.memorial_music', 'public.memorial_music_declarations', 'public.memorial_music_moderation', 'public.memorial_music_reports', 'public.memorial_music_traffic', 'public.memorial_music_limits']) t join pg_class c on c.oid = to_regclass(t) where c.relrowsecurity) || ' / ' || (select count(*) from pg_policy p join unnest(array['public.memorial_music', 'public.memorial_music_declarations', 'public.memorial_music_moderation', 'public.memorial_music_reports', 'public.memorial_music_traffic', 'public.memorial_music_limits']) t on p.polrelid = to_regclass(t)))::text as v) t
union all
select 'schéma' as bloc, 'déclencheurs musicaux actifs' as controle, '8' as attendu, v as constate, case when v = '8' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_trigger where not tgisinternal and tgenabled = 'O' and tgname in ('memorial_music_declarations_permanent', 'memorial_music_guard_permanent_deletion', 'memorial_music_reports_guard_permanent_deletion', 'memorial_drafts_zz_guard_music', 'memorial_snapshots_zz_guard_music', 'memorial_drafts_retire_music', 'memorial_snapshots_retire_music', 'memorial_deletion_queue_purge_music'))::text as v) t
union all
select 'schéma' as bloc, 'marques « lue » : la musique signalée en plus' as controle, 'CHECK ((notification_id ~ ''^(created|key|published|purchase|conversion|vigilance|incident|closed|music|listens|ceiling):[0-9a-f-]{36}$''::text))' as attendu, v as constate, case when v = 'CHECK ((notification_id ~ ''^(created|key|published|purchase|conversion|vigilance|incident|closed|music|listens|ceiling):[0-9a-f-]{36}$''::text))' then 'OK' else 'ECHEC' end as verdict
  from (select (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.admin_notification_reads'::regclass and conname = 'admin_notification_reads_notification_id_check')::text as v) t
union all
select 'droits' as bloc, 'tables : aucun rôle ne lit ni n''écrit' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from unnest(array['public.memorial_music', 'public.memorial_music_declarations', 'public.memorial_music_moderation', 'public.memorial_music_reports', 'public.memorial_music_traffic', 'public.memorial_music_limits']) t, unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p where has_table_privilege(r, t, p))::text as v) t
union all
select 'droits' as bloc, 'fonctions : service_role seul, et seulement les dix appelées' as controle, 'anon=0 authenticated=0 service_role=10' as attendu, v as constate, case when v = 'anon=0 authenticated=0 service_role=10' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(r || '=' || n, ' ' order by r) from (select r, (select count(*) from pg_proc f where f.pronamespace = 'public'::regnamespace and f.proname like '%music%' and has_function_privilege(r, f.oid, 'EXECUTE')) as n from unnest(array['anon', 'authenticated', 'service_role']) r) x)::text as v) t
union all
select 'stockage' as bloc, 'memorial-media : privé, MP3 accepté' as controle, 'false / true' as attendu, v as constate, case when v = 'false / true' then 'OK' else 'ECHEC' end as verdict
  from (select (select b.public::text || ' / ' || coalesce('audio/mpeg' = any (b.allowed_mime_types), true)::text from storage.buckets b where b.id = 'memorial-media')::text as v) t
union all
select 'offre' as bloc, 'la copie publiée gratuite ne peut pas porter la musique' as controle, 'false' as attendu, v as constate, case when v = 'false' then 'OK' else 'ECHEC' end as verdict
  from (select (select ('music' = any (avis_snapshot_keys))::text from public.memorial_access_settings)::text as v) t
union all
select 'inventaire' as bloc, 'écoutes, réglables : attention et arrêt, par hommage et par jour, puis pour le site et par mois' as controle, 'informatif' as attendu, (select coalesce((select daily_watch || ' / ' || daily_max || ' / ' || monthly_watch || ' / ' || monthly_max from public.memorial_music_limits), 'aucune ligne'))::text as constate, 'OK' as verdict
union all
select 'sécurité' as bloc, 'déclencheur C3 actif' as controle, 'O' as attendu, v as constate, case when v = 'O' then 'OK' else 'ECHEC' end as verdict
  from (select (select evtenabled from pg_event_trigger where evtname = 'heritage_c3_close_public_function_acl')::text as v) t
union all
select 'inventaire' as bloc, 'références musicales : brouillons et copies publiées' as controle, 'informatif' as attendu, (select (select count(*) from public.memorial_drafts where content ? 'music') || ' brouillon(s), ' || (select count(*) from public.memorial_published_snapshots where content ? 'music') || ' copie(s) publiée(s)')::text as constate, 'OK' as verdict
union all
select 'inventaire' as bloc, 'fichiers par état' as controle, 'informatif' as attendu, (select coalesce(string_agg(status || '=' || n, ' ' order by status), 'aucun') from (select status, count(*) as n from public.memorial_music group by status) g)::text as constate, 'OK' as verdict;
