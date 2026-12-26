-- 13-B.06 (Chef 13-B) — POSTFLIGHT, juste après la migration (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.
-- Empreinte : md5(pg_proc.prosrc) du fichier relu.

select 'définitions' as bloc, 'guard_life_story_length_v1' as controle, '203ab5cb5ca01f0bad73bc1720e02105' as attendu, v as constate, case when v = '203ab5cb5ca01f0bad73bc1720e02105' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.guard_life_story_length_v1()')), 'absente'))::text as v) t
union all
select 'schéma' as bloc, 'déclencheur actif' as controle, '1' as attendu, v as constate, case when v = '1' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_trigger where tgrelid = 'public.memorial_drafts'::regclass and tgenabled = 'O' and tgname = 'memorial_drafts_zz_guard_life_story_length')::text as v) t
union all
select 'droits' as bloc, 'exécutable par aucun rôle' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'public.guard_life_story_length_v1()', 'EXECUTE'))::text as v) t
union all
select 'inventaire' as bloc, 'chapitres de plus de 3 000 caractères (brouillons), conservés : à comparer avant/après' as controle, 'informatif' as attendu, (select count(*) from public.memorial_drafts d, unnest(array['personWords', 'lovedThings', 'legacy']) k where char_length(d.content #>> array[k, 'text']) > 3000)::text as constate, 'OK' as verdict;
