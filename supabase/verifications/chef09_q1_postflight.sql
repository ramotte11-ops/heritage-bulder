-- Chef 09, 09-Q (1/2) — POSTFLIGHT, juste après la migration (LECTURE SEULE). Un seul tableau, verdicts OK ou ECHEC ;
-- tout ECHEC = arrêt et rapport. Aucune donnée personnelle. Empreinte : md5(pg_proc.prosrc).

select 'définitions' as bloc, 'claim_publication_confirmations_v1' as controle, '4e1dd764a91a917437e9833dfbc0d494' as attendu, v as constate, case when v = '4e1dd764a91a917437e9833dfbc0d494' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.claim_publication_confirmations_v1(timestamptz,uuid,integer)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'mark_publication_confirmation_v1' as controle, 'f6ba6b83a909261da5e654003cbbefd5' as attendu, v as constate, case when v = 'f6ba6b83a909261da5e654003cbbefd5' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.mark_publication_confirmation_v1(uuid,uuid,text,text)')), 'absente'))::text as v) t
union all
select 'droits' as bloc, 'claim_publication_confirmations_v1 : service_role seul' as controle, 'anon=false authenticated=false service_role=true' as attendu, v as constate, case when v = 'anon=false authenticated=false service_role=true' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(r || '=' || has_function_privilege(r, 'public.claim_publication_confirmations_v1(timestamptz,uuid,integer)', 'EXECUTE')::text, ' ' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r)::text as v) t
union all
select 'droits' as bloc, 'mark_publication_confirmation_v1 : service_role seul' as controle, 'anon=false authenticated=false service_role=true' as attendu, v as constate, case when v = 'anon=false authenticated=false service_role=true' then 'OK' else 'ECHEC' end as verdict
  from (select (select string_agg(r || '=' || has_function_privilege(r, 'public.mark_publication_confirmation_v1(uuid,uuid,text,text)', 'EXECUTE')::text, ' ' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r)::text as v) t
union all
select 'droits' as bloc, 'family_mail_settings : aucun accès direct' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p where has_table_privilege(r, 'public.family_mail_settings', p))::text as v) t
union all
select 'droits' as bloc, 'publication_confirmation_mails : aucun accès direct' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p where has_table_privilege(r, 'public.publication_confirmation_mails', p))::text as v) t
union all
select 'droits' as bloc, 'family_mail_settings : RLS' as controle, 'true' as attendu, v as constate, case when v = 'true' then 'OK' else 'ECHEC' end as verdict
  from (select (select relrowsecurity from pg_class where oid = 'public.family_mail_settings'::regclass)::text as v) t
union all
select 'droits' as bloc, 'publication_confirmation_mails : RLS' as controle, 'true' as attendu, v as constate, case when v = 'true' then 'OK' else 'ECHEC' end as verdict
  from (select (select relrowsecurity from pg_class where oid = 'public.publication_confirmation_mails'::regclass)::text as v) t
union all
select 'état' as bloc, 'aucun envoi en service' as controle, '1 / 0 / 0' as attendu, v as constate, case when v = '1 / 0 / 0' then 'OK' else 'ECHEC' end as verdict
  from (select (select (select count(*) from public.family_mail_settings) || ' / ' || (select count(*) from public.family_mail_settings where confirmations_from is not null or digests_from is not null) || ' / ' || (select count(*) from public.publication_confirmation_mails))::text as v) t;
