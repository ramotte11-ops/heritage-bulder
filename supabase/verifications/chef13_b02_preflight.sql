-- 13-B.02 (Chef 13-B) — PRÉFLIGHT, avant la migration (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.
-- Empreintes : md5(pg_proc.prosrc) des fichiers relus.

select 'schéma' as bloc, 'colonnes artistic_universe absentes' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_attribute where attname = 'artistic_universe' and not attisdropped and attrelid in ('public.memorials'::regclass, 'public.memorial_published_snapshots'::regclass))::text as v) t
union all
select 'définitions' as bloc, 'read_public_memorial_v1' as controle, 'a91cfffdaed954015a735f0dfd9c1846' as attendu, v as constate, case when v = 'a91cfffdaed954015a735f0dfd9c1846' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_public_memorial_v1(text)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'read_memorial_republication_v1' as controle, 'e5bf1e62ad71c2a0469bd50a7ee1ba0c' as attendu, v as constate, case when v = 'e5bf1e62ad71c2a0469bd50a7ee1ba0c' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_memorial_republication_v1(uuid,uuid)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'commit_memorial_republication_v1' as controle, '50074a39844a3c0577535198f2a67287' as attendu, v as constate, case when v = '50074a39844a3c0577535198f2a67287' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'commit_memorial_artistic_identity_v1 absente' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce(to_regprocedure('public.commit_memorial_artistic_identity_v1(uuid,uuid,text,timestamptz,text,text,text,text,text,text)')::text, 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'begin_guest_draft_transfer_v3 absente' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce(to_regprocedure('public.begin_guest_draft_transfer_v3(uuid,text,bigint,text,text,text,text)')::text, 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'commit_memorial_publication_v5 absente' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce(to_regprocedure('public.commit_memorial_publication_v5(uuid,uuid,bigint,text,text,text,text,text,jsonb,jsonb,text)')::text, 'absente'))::text as v) t
union all
select 'sécurité' as bloc, 'déclencheur C3 actif' as controle, 'O' as attendu, v as constate, case when v = 'O' then 'OK' else 'ECHEC' end as verdict
  from (select (select evtenabled from pg_event_trigger where evtname = 'heritage_c3_close_public_function_acl')::text as v) t
union all
select 'inventaire' as bloc, 'mémoriaux par (skin_id, skin_variant, statut) : à comparer avant/après' as controle, 'informatif' as attendu, coalesce((select string_agg(k || '=' || n, ', ' order by k) from (select skin_id || '/' || skin_variant || '/' || status k, count(*) n from public.memorials group by 1) t), 'aucun') as constate, 'OK' as verdict;
