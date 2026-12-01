-- =====================================================================
-- HERITAGE HOMMAGE — Chef 10, 10-B2 — PREFLIGHT (LECTURE SEULE)
-- =====================================================================
--
-- À exécuter AVANT supabase/migrations/20261201090000_chef10_b2_durations_lifecycle.sql.
-- Vérifie que la base est exactement dans l'état V8 que la migration
-- attend. Ne modifie RIEN. Ne lit aucune donnée personnelle. UN SEUL
-- tableau ; verdicts OK ou ECHEC. Tout ECHEC = ne pas migrer.
--
-- Sauvegarde préalable recommandée (hors de ce fichier) : instantané
-- Supabase (PITR) ou export des colonnes d'échéance :
--   copy (select id, free_anchor_at, free_publish_until, free_draft_until,
--                free_draft_recovery_until, first_published_at,
--                free_public_until, free_private_until, updated_at
--           from public.memorials) to stdout with csv header;
-- Puis : supabase/verifications/chef10_b2_ambiguites.sql (TOTAL bloquant = 0,
-- sinon la migration sera refusée) et chef10_b2_rattrapage_simulation.sql.
-- =====================================================================

with s as (select * from public.memorial_access_settings where id)
select 'A. réglages V8' as bloc,
       'une seule ligne de réglages' as controle,
       '1' as attendu,
       (select count(*)::text from public.memorial_access_settings) as constate,
       case when (select count(*) from public.memorial_access_settings) = 1 then 'OK' else 'ECHEC' end as verdict

union all

select 'A. réglages V8', 'fenêtre gratuite / préparation / visibilité / récupération',
       '240:00:00|1080:00:00|1080:00:00|168:00:00',
       (select free_publish_window || '|' || free_draft_retention || '|' || free_public_duration || '|' || free_private_extension from s),
       case when (select free_publish_window = interval '240 hours'
                         and free_draft_retention = interval '1080 hours'
                         and free_public_duration = interval '1080 hours'
                         and free_private_extension = interval '168 hours' from s)
            then 'OK' else 'ECHEC' end

union all

select 'B. schéma', 'réglage distinct de récupération des brouillons encore absent',
       'absent',
       case when exists (select 1 from pg_attribute
                          where attrelid = 'public.memorial_access_settings'::regclass
                            and attname = 'free_draft_recovery_extension' and not attisdropped)
            then 'présent' else 'absent' end,
       case when exists (select 1 from pg_attribute
                          where attrelid = 'public.memorial_access_settings'::regclass
                            and attname = 'free_draft_recovery_extension' and not attisdropped)
            then 'ECHEC' else 'OK' end

union all

select 'B. schéma', 'durée propre des fenêtres encore absente (colonnes window_length, free_window_length_v1)',
       'absente',
       case when exists (select 1 from pg_attribute where attrelid = 'public.memorial_access_events'::regclass and attname = 'window_length' and not attisdropped)
              or exists (select 1 from pg_attribute where attrelid = 'public.free_publication_waivers'::regclass and attname = 'window_length' and not attisdropped)
              or to_regprocedure('public.free_window_length_v1(uuid,timestamptz)') is not null
            then 'présente' else 'absente' end,
       case when exists (select 1 from pg_attribute where attrelid = 'public.memorial_access_events'::regclass and attname = 'window_length' and not attisdropped)
              or exists (select 1 from pg_attribute where attrelid = 'public.free_publication_waivers'::regclass and attname = 'window_length' and not attisdropped)
              or to_regprocedure('public.free_window_length_v1(uuid,timestamptz)') is not null
            then 'ECHEC' else 'OK' end

union all

select 'B. schéma', 'fonctions de rattrapage et de garde-fou encore absentes',
       'absentes',
       case when to_regprocedure('public.chef10_b2_backfill_durations_v1()') is null
             and to_regprocedure('public.chef10_b2_ambiguities_v1()') is null then 'absentes' else 'présente(s)' end,
       case when to_regprocedure('public.chef10_b2_backfill_durations_v1()') is null
             and to_regprocedure('public.chef10_b2_ambiguities_v1()') is null then 'OK' else 'ECHEC' end

union all

select 'B. schéma', 'déclencheur de récupération présent et actif',
       'O',
       coalesce((select tgenabled::text from pg_trigger
                  where tgrelid = 'public.memorials'::regclass and tgname = 'memorials_derive_free_recovery'), '-'),
       case when (select tgenabled from pg_trigger
                   where tgrelid = 'public.memorials'::regclass and tgname = 'memorials_derive_free_recovery') = 'O'
            then 'OK' else 'ECHEC' end

union all

select 'B. schéma', 'déclencheur updated_at actif (le rattrapage le suspend puis le rétablit)',
       'O',
       coalesce((select tgenabled::text from pg_trigger
                  where tgrelid = 'public.memorials'::regclass and tgname = 'memorials_set_updated_at'), '-'),
       case when (select tgenabled from pg_trigger
                   where tgrelid = 'public.memorials'::regclass and tgname = 'memorials_set_updated_at') = 'O'
            then 'OK' else 'ECHEC' end

union all

select 'C. données', 'brouillons gratuits : récupération = fin de préparation + 168 h',
       '0 écart',
       (select count(*)::text || ' écart(s)' from public.memorials
         where free_draft_until is not null
           and free_draft_recovery_until is distinct from free_draft_until + interval '168 hours'),
       case when (select count(*) from public.memorials
                   where free_draft_until is not null
                     and free_draft_recovery_until is distinct from free_draft_until + interval '168 hours') = 0
            then 'OK' else 'ECHEC' end

union all

select 'C. données', 'aucun client ne peut lire ou écrire les réglages',
       'aucun droit',
       case when has_table_privilege('anon', 'public.memorial_access_settings', 'select,insert,update,delete')
              or has_table_privilege('authenticated', 'public.memorial_access_settings', 'select,insert,update,delete')
            then 'droit client' else 'aucun droit' end,
       case when has_table_privilege('anon', 'public.memorial_access_settings', 'select,insert,update,delete')
              or has_table_privilege('authenticated', 'public.memorial_access_settings', 'select,insert,update,delete')
            then 'ECHEC' else 'OK' end

order by 1, 2;
