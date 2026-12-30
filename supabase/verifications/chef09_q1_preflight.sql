-- Chef 09, 09-Q (1/2) — PRÉFLIGHT, avant la migration (LECTURE SEULE). Un seul tableau, verdicts OK ou ECHEC ;
-- tout ECHEC = arrêt et rapport. Aucune donnée personnelle. Empreinte : md5(pg_proc.prosrc).

select 'prérequis' as bloc, 'memorial_publicly_visible_v1' as controle, 'présente' as attendu, v as constate, case when v = 'présente' then 'OK' else 'ECHEC' end as verdict
  from (select (select case when to_regprocedure('public.memorial_publicly_visible_v1(uuid,timestamptz)') is null then 'absente' else 'présente' end)::text as v) t
union all
select 'prérequis' as bloc, 'owner_email_verified_v1' as controle, 'présente' as attendu, v as constate, case when v = 'présente' then 'OK' else 'ECHEC' end as verdict
  from (select (select case when to_regprocedure('public.owner_email_verified_v1(uuid)') is null then 'absente' else 'présente' end)::text as v) t
union all
select 'absence' as bloc, 'family_mail_settings' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce(to_regclass('public.family_mail_settings')::text, 'absente'))::text as v) t
union all
select 'absence' as bloc, 'publication_confirmation_mails' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce(to_regclass('public.publication_confirmation_mails')::text, 'absente'))::text as v) t
union all
select 'absence' as bloc, 'claim_publication_confirmations_v1' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.claim_publication_confirmations_v1(timestamptz,uuid,integer)')), 'absente'))::text as v) t
union all
select 'absence' as bloc, 'mark_publication_confirmation_v1' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.mark_publication_confirmation_v1(uuid,uuid,text,text)')), 'absente'))::text as v) t;
