-- COR-02 — PRÉFLIGHT, avant la migration 20270102090000 (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.

select 'définitions' as bloc, 'guard_pending_uploads_v1 absente' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce(to_regprocedure('public.guard_pending_uploads_v1()')::text, 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'guard_draft_size_v1 absente' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce(to_regprocedure('public.guard_draft_size_v1()')::text, 'absente'))::text as v) t
union all
select 'schéma' as bloc, 'réglages absents' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'memorial_access_settings' and column_name in ('pending_uploads_per_owner', 'draft_content_max_bytes'))::text as v) t
union all
select 'stockage' as bloc, 'plafond du bucket avant la migration : 15 Mio' as controle, '15728640' as attendu, v as constate, case when v = '15728640' then 'OK' else 'ECHEC' end as verdict
  from (select (select file_size_limit from storage.buckets where id = 'memorial-media')::text as v) t
union all
select 'sécurité' as bloc, 'déclencheur C3 actif' as controle, 'O' as attendu, v as constate, case when v = 'O' then 'OK' else 'ECHEC' end as verdict
  from (select (select evtenabled from pg_event_trigger where evtname = 'heritage_c3_close_public_function_acl')::text as v) t
union all
select 'inventaire' as bloc, 'plus grand nombre d''envois non terminés pour un compte (plafond 60)' as controle, 'informatif' as attendu, (select coalesce(max(n), 0) from (select count(*) n from public.media where status = 'pending' and purpose in ('hero', 'gallery') group by owner_id) t)::text as constate, 'OK' as verdict
union all
select 'inventaire' as bloc, 'envois non terminés de plus de 24 heures : s''il y en a, vérifier que HERITAGE_MEDIA_SWEEP_MODE vaut apply' as controle, 'informatif' as attendu, (select count(*) from public.media where status = 'pending' and created_at < now() - interval '24 hours')::text as constate, 'OK' as verdict
union all
select 'inventaire' as bloc, 'plus gros brouillon, en octets (plafond 1 000 000) ; conservé quel qu''il soit' as controle, 'informatif' as attendu, (select coalesce(max(octet_length(content::text)), 0) from public.memorial_drafts)::text as constate, 'OK' as verdict
union all
select 'inventaire' as bloc, 'plus gros fichier photo déjà accepté, en octets ; conservé quel qu''il soit' as controle, 'informatif' as attendu, (select coalesce(max(size_bytes), 0) from public.media where status = 'ready')::text as constate, 'OK' as verdict
union all
select 'inventaire' as bloc, 'hommages et brouillons : à comparer avant/après' as controle, 'informatif' as attendu, (select (select count(*) from public.memorials) || ' / ' || (select count(*) from public.memorial_drafts))::text as constate, 'OK' as verdict;
