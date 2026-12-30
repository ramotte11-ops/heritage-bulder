-- Chef 09, 09-Q (2/2) — PRÉFLIGHT, avant la migration (LECTURE SEULE). Un seul tableau, verdicts OK ou ECHEC ;
-- tout ECHEC = arrêt et rapport. Aucune donnée personnelle. Empreinte : md5(pg_proc.prosrc).

select 'prérequis' as bloc, 'memorial_publicly_visible_v1' as controle, 'présente' as attendu, v as constate, case when v = 'présente' then 'OK' else 'ECHEC' end as verdict
  from (select (select case when to_regprocedure('public.memorial_publicly_visible_v1(uuid,timestamptz)') is null then 'absente' else 'présente' end)::text as v) t
union all
select 'prérequis' as bloc, 'owner_email_verified_v1' as controle, 'présente' as attendu, v as constate, case when v = 'présente' then 'OK' else 'ECHEC' end as verdict
  from (select (select case when to_regprocedure('public.owner_email_verified_v1(uuid)') is null then 'absente' else 'présente' end)::text as v) t
union all
select 'prérequis' as bloc, 'contributions_rubric_public_v1' as controle, 'présente' as attendu, v as constate, case when v = 'présente' then 'OK' else 'ECHEC' end as verdict
  from (select (select case when to_regprocedure('public.contributions_rubric_public_v1(uuid,timestamptz)') is null then 'absente' else 'présente' end)::text as v) t
union all
select 'prérequis' as bloc, 'contribution_categories_in_effect_v1' as controle, 'présente' as attendu, v as constate, case when v = 'présente' then 'OK' else 'ECHEC' end as verdict
  from (select (select case when to_regprocedure('public.contribution_categories_in_effect_v1(uuid)') is null then 'absente' else 'présente' end)::text as v) t
union all
select 'prérequis' as bloc, 'migration 1/2 en place' as controle, 'family_mail_settings' as attendu, v as constate, case when v = 'family_mail_settings' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce(to_regclass('public.family_mail_settings')::text, 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'set_contributions_digest_preference_v1 (M8-E1)' as controle, 'c381cf05c4924014db7d949cb910e756' as attendu, v as constate, case when v = 'c381cf05c4924014db7d949cb910e756' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.set_contributions_digest_preference_v1(uuid,boolean)')), 'absente'))::text as v) t
union all
select 'absence' as bloc, 'digest_rhythm' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select format_type(atttypid, atttypmod) from pg_attribute where attrelid = to_regclass('public.owner_notification_preferences') and attname = 'digest_rhythm' and not attisdropped), 'absente'))::text as v) t
union all
select 'absence' as bloc, 'mail_key' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select format_type(atttypid, atttypmod) from pg_attribute where attrelid = to_regclass('public.contributions_digest_log') and attname = 'mail_key' and not attisdropped), 'absente'))::text as v) t
union all
select 'absence' as bloc, 'read_family_digest_rhythm_v1' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_family_digest_rhythm_v1(uuid)')), 'absente'))::text as v) t
union all
select 'absence' as bloc, 'set_family_digest_rhythm_v1' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.set_family_digest_rhythm_v1(uuid,text)')), 'absente'))::text as v) t
union all
select 'absence' as bloc, 'claim_family_digests_v1' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.claim_family_digests_v1(timestamptz,integer)')), 'absente'))::text as v) t
union all
select 'absence' as bloc, 'mark_family_digest_v1' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.mark_family_digest_v1(uuid,uuid,text,text)')), 'absente'))::text as v) t;
