-- Chef 09, 09-Q (2/2) — POSTFLIGHT, juste après la migration (LECTURE SEULE). Un seul tableau, verdicts OK ou ECHEC ;
-- tout ECHEC = arrêt et rapport. Aucune donnée personnelle. Empreinte : md5(pg_proc.prosrc).

select 'définitions' as bloc, 'read_family_digest_rhythm_v1' as controle, 'c9fbf32ee630ebc82143cc94fbd64d2b' as attendu, v as constate, case when v = 'c9fbf32ee630ebc82143cc94fbd64d2b' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_family_digest_rhythm_v1(uuid)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'set_family_digest_rhythm_v1' as controle, 'bb1707fd9be9507c98505c37a5ba78d5' as attendu, v as constate, case when v = 'bb1707fd9be9507c98505c37a5ba78d5' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.set_family_digest_rhythm_v1(uuid,text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'claim_family_digests_v1' as controle, 'd5efb10b66c944e30baee6fa1f8f640b' as attendu, v as constate, case when v = 'd5efb10b66c944e30baee6fa1f8f640b' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.claim_family_digests_v1(timestamptz,integer)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'mark_family_digest_v1' as controle, '29de4af708490752e887e8af652aac62' as attendu, v as constate, case when v = '29de4af708490752e887e8af652aac62' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.mark_family_digest_v1(uuid,uuid,text,text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'set_contributions_digest_preference_v1' as controle, '54cebe41b31e12893dbff71b45c4b923' as attendu, v as constate, case when v = '54cebe41b31e12893dbff71b45c4b923' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.set_contributions_digest_preference_v1(uuid,boolean)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'claim_contributions_digests_v1 (M8-E1) inchangée' as controle, '1a78212468769829b90617e63a471516' as attendu, v as constate, case when v = '1a78212468769829b90617e63a471516' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.claim_contributions_digests_v1(timestamptz,integer)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'mark_contributions_digest_v1 (M8-E1) inchangée' as controle, '078769447fd4fd07a2e776f9691fbfc6' as attendu, v as constate, case when v = '078769447fd4fd07a2e776f9691fbfc6' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.mark_contributions_digest_v1(uuid,text,text)')), 'absente'))::text as v) t
union all
select 'droits' as bloc, 'read_family_digest_rhythm_v1 : service_role seul' as controle, 'anon=false authenticated=false service_role=true' as attendu, v as constate, case when v = 'anon=false authenticated=false service_role=true' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(r || '=' || has_function_privilege(r, 'public.read_family_digest_rhythm_v1(uuid)', 'EXECUTE')::text, ' ' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r)::text as v) t
union all
select 'droits' as bloc, 'set_family_digest_rhythm_v1 : service_role seul' as controle, 'anon=false authenticated=false service_role=true' as attendu, v as constate, case when v = 'anon=false authenticated=false service_role=true' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(r || '=' || has_function_privilege(r, 'public.set_family_digest_rhythm_v1(uuid,text)', 'EXECUTE')::text, ' ' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r)::text as v) t
union all
select 'droits' as bloc, 'claim_family_digests_v1 : service_role seul' as controle, 'anon=false authenticated=false service_role=true' as attendu, v as constate, case when v = 'anon=false authenticated=false service_role=true' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(r || '=' || has_function_privilege(r, 'public.claim_family_digests_v1(timestamptz,integer)', 'EXECUTE')::text, ' ' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r)::text as v) t
union all
select 'droits' as bloc, 'mark_family_digest_v1 : service_role seul' as controle, 'anon=false authenticated=false service_role=true' as attendu, v as constate, case when v = 'anon=false authenticated=false service_role=true' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(r || '=' || has_function_privilege(r, 'public.mark_family_digest_v1(uuid,uuid,text,text)', 'EXECUTE')::text, ' ' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r)::text as v) t
union all
select 'droits' as bloc, 'set_contributions_digest_preference_v1 : service_role seul' as controle, 'anon=false authenticated=false service_role=true' as attendu, v as constate, case when v = 'anon=false authenticated=false service_role=true' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(r || '=' || has_function_privilege(r, 'public.set_contributions_digest_preference_v1(uuid,boolean)', 'EXECUTE')::text, ' ' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r)::text as v) t
union all
select 'schéma' as bloc, 'digest_rhythm' as controle, 'text' as attendu, v as constate, case when v = 'text' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select format_type(atttypid, atttypmod) from pg_attribute where attrelid = to_regclass('public.owner_notification_preferences') and attname = 'digest_rhythm' and not attisdropped), 'absente'))::text as v) t
union all
select 'schéma' as bloc, 'digest_resumed_at' as controle, 'timestamp with time zone' as attendu, v as constate, case when v = 'timestamp with time zone' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select format_type(atttypid, atttypmod) from pg_attribute where attrelid = to_regclass('public.owner_notification_preferences') and attname = 'digest_resumed_at' and not attisdropped), 'absente'))::text as v) t
union all
select 'schéma' as bloc, 'mail_key' as controle, 'uuid' as attendu, v as constate, case when v = 'uuid' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select format_type(atttypid, atttypmod) from pg_attribute where attrelid = to_regclass('public.contributions_digest_log') and attname = 'mail_key' and not attisdropped), 'absente'))::text as v) t
union all
select 'droits' as bloc, 'préférences : aucun accès direct' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p where has_table_privilege(r, 'public.owner_notification_preferences', p))::text as v) t
union all
select 'droits' as bloc, 'journal : aucun accès direct' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p where has_table_privilege(r, 'public.contributions_digest_log', p))::text as v) t
union all
select 'état' as bloc, 'aucun envoi en service' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from public.family_mail_settings where digests_from is not null)::text as v) t;
