-- 13-B.06 (Chef 13-B) — PRÉFLIGHT, avant la migration (LECTURE SEULE). Un seul tableau, verdicts OK ou
-- ECHEC ; tout ECHEC = arrêt et rapport au QG. Comptes agrégés seulement.
-- Empreinte : md5(pg_proc.prosrc) du fichier relu.

select 'définitions' as bloc, 'guard_life_story_length_v1 absente' as controle, 'absente' as attendu, v as constate, case when v = 'absente' then 'OK' else 'ECHEC' end as verdict
  from (select (select coalesce(to_regprocedure('public.guard_life_story_length_v1()')::text, 'absente'))::text as v) t
union all
select 'schéma' as bloc, 'déclencheur absent' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
  from (select (select count(*) from pg_trigger where tgrelid = 'public.memorial_drafts'::regclass and tgname = 'memorial_drafts_zz_guard_life_story_length')::text as v) t
union all
select 'sécurité' as bloc, 'déclencheur C3 actif' as controle, 'O' as attendu, v as constate, case when v = 'O' then 'OK' else 'ECHEC' end as verdict
  from (select (select evtenabled from pg_event_trigger where evtname = 'heritage_c3_close_public_function_acl')::text as v) t
union all
select 'inventaire' as bloc, 'chapitres de plus de 3 000 caractères (brouillons), conservés : à comparer avant/après' as controle, 'informatif' as attendu, (select count(*) from public.memorial_drafts d, unnest(array['personWords', 'lovedThings', 'legacy']) k where char_length(d.content #>> array[k, 'text']) > 3000)::text as constate, 'OK' as verdict;
