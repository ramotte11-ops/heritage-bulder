-- COR-02 — POSTFLIGHT, juste après la migration 20270102090000 (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.
-- Empreintes : md5(pg_proc.prosrc) du fichier relu.

select 'définitions' as bloc, 'guard_pending_uploads_v1' as controle, 'f9485282602cc16250c5d577286297b6' as attendu, v as constate, case when v = 'f9485282602cc16250c5d577286297b6' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.guard_pending_uploads_v1()')), 'absente'))::text as v) t
union all
select 'définitions' as bloc, 'guard_draft_size_v1' as controle, '0ef8a461104184424a4867b304b2f269' as attendu, v as constate, case when v = '0ef8a461104184424a4867b304b2f269' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.guard_draft_size_v1()')), 'absente'))::text as v) t
union all
select 'schéma' as bloc, 'deux déclencheurs actifs' as controle, '2' as attendu, v as constate, case when v = '2' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_trigger where tgname in ('media_guard_pending_uploads', 'memorial_drafts_zz_guard_size') and tgenabled = 'O')::text as v) t
union all
select 'réglages' as bloc, '60 envois non terminés, 1 000 000 octets' as controle, '60 / 1000000' as attendu, v as constate, case when v = '60 / 1000000' then 'OK' else 'ECHEC' end as verdict
  from (select (select pending_uploads_per_owner || ' / ' || draft_content_max_bytes from public.memorial_access_settings where id)::text as v) t
union all
select 'stockage' as bloc, 'plafond du bucket : 5 Mio' as controle, '5242880' as attendu, v as constate, case when v = '5242880' then 'OK' else 'ECHEC' end as verdict
  from (select (select file_size_limit from storage.buckets where id = 'memorial-media')::text as v) t
union all
select 'droits' as bloc, 'exécutables par aucun rôle' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['public.guard_pending_uploads_v1()', 'public.guard_draft_size_v1()']) f where has_function_privilege(r, f, 'EXECUTE'))::text as v) t
union all
select 'inventaire' as bloc, 'plus grand nombre d''envois non terminés pour un compte (plafond 60)' as controle, 'informatif' as attendu, (select coalesce(max(n), 0) from (select count(*) n from public.media where status = 'pending' and purpose in ('hero', 'gallery') group by owner_id) t)::text as constate, 'OK' as verdict
union all
select 'inventaire' as bloc, 'plus gros brouillon, en octets (plafond 1 000 000) ; conservé quel qu''il soit' as controle, 'informatif' as attendu, (select coalesce(max(octet_length(content::text)), 0) from public.memorial_drafts)::text as constate, 'OK' as verdict
union all
select 'inventaire' as bloc, 'plus gros fichier photo déjà accepté, en octets ; conservé quel qu''il soit' as controle, 'informatif' as attendu, (select coalesce(max(size_bytes), 0) from public.media where status = 'ready')::text as constate, 'OK' as verdict
union all
select 'inventaire' as bloc, 'hommages et brouillons : à comparer avant/après' as controle, 'informatif' as attendu, (select (select count(*) from public.memorials) || ' / ' || (select count(*) from public.memorial_drafts))::text as constate, 'OK' as verdict;
