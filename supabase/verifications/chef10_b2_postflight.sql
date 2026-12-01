-- =====================================================================
-- HERITAGE HOMMAGE — Chef 10, 10-B2 — POSTFLIGHT (LECTURE SEULE)
-- =====================================================================
--
-- À exécuter APRÈS supabase/migrations/20261201090000_chef10_b2_durations_lifecycle.sql.
-- Remplace, pour les durées, les contrôles de qg008_lot1_postflight.sql
-- (qui grade l'état V8 et signale donc, à raison, les valeurs changées
-- par 10-B2). Grade l'état 10-B2 complet (structure ET paramètres) ;
-- après un retour arrière des paramètres seul, les lignes « réglages »
-- signalent à raison les valeurs V8 rétablies.
--
-- Ne modifie RIEN. Ne lit aucune donnée personnelle. UN SEUL tableau ;
-- verdicts OK ou ECHEC.
-- =====================================================================

with s as (select * from public.memorial_access_settings where id)
select 'A. réglages 10-B2' as bloc,
       'fenêtre gratuite / préparation / visibilité / conservation privée / récupération brouillon' as controle,
       '360:00:00|1080:00:00|1080:00:00|1080:00:00|168:00:00' as attendu,
       (select free_publish_window || '|' || free_draft_retention || '|' || free_public_duration || '|'
               || free_private_extension || '|' || free_draft_recovery_extension from s) as constate,
       case when (select free_publish_window = interval '360 hours'
                         and free_draft_retention = interval '1080 hours'
                         and free_public_duration = interval '1080 hours'
                         and free_private_extension = interval '1080 hours'
                         and free_draft_recovery_extension = interval '168 hours' from s)
            then 'OK' else 'ECHEC' end as verdict

union all

select 'A. réglages 10-B2', 'quota 1 publication / 12 mois, cycle 12 mois, 6 photos publiées : inchangés',
       '1|1 year|1 year|6',
       (select free_publications_per_owner || '|' || free_publication_quota_window || '|' || free_window_cycle || '|' || avis_gallery_limit from s),
       case when (select free_publications_per_owner = 1 and free_publication_quota_window = interval '12 months'
                         and free_window_cycle = interval '12 months' and avis_gallery_limit = 6 from s)
            then 'OK' else 'ECHEC' end

union all

select 'B. schéma', 'réglage distinct : obligatoire et strictement positif',
       'NOT NULL|contrainte',
       (select case when attnotnull then 'NOT NULL' else 'NULL' end from pg_attribute
         where attrelid = 'public.memorial_access_settings'::regclass and attname = 'free_draft_recovery_extension')
       || '|' || case when exists (select 1 from pg_constraint where conname = 'memorial_access_settings_draft_recovery_positive')
                     then 'contrainte' else 'aucune' end,
       case when (select attnotnull from pg_attribute
                   where attrelid = 'public.memorial_access_settings'::regclass and attname = 'free_draft_recovery_extension')
                 and exists (select 1 from pg_constraint where conname = 'memorial_access_settings_draft_recovery_positive')
            then 'OK' else 'ECHEC' end

union all

select 'B. schéma', 'le déclencheur de récupération lit le réglage distinct (plus free_private_extension)',
       'free_draft_recovery_extension',
       case when pg_get_functiondef('public.memorials_derive_free_recovery_v1()'::regprocedure) like '%free_draft_recovery_extension%'
                 and pg_get_functiondef('public.memorials_derive_free_recovery_v1()'::regprocedure) not like '%free_private_extension%'
            then 'free_draft_recovery_extension' else 'autre' end,
       case when pg_get_functiondef('public.memorials_derive_free_recovery_v1()'::regprocedure) like '%free_draft_recovery_extension%'
                 and pg_get_functiondef('public.memorials_derive_free_recovery_v1()'::regprocedure) not like '%free_private_extension%'
            then 'OK' else 'ECHEC' end

union all

select 'B. schéma', 'déclencheurs updated_at et récupération actifs',
       'O|O',
       coalesce((select tgenabled::text from pg_trigger where tgrelid = 'public.memorials'::regclass and tgname = 'memorials_set_updated_at'), '-')
       || '|' || coalesce((select tgenabled::text from pg_trigger where tgrelid = 'public.memorials'::regclass and tgname = 'memorials_derive_free_recovery'), '-'),
       case when (select tgenabled from pg_trigger where tgrelid = 'public.memorials'::regclass and tgname = 'memorials_set_updated_at') = 'O'
                 and (select tgenabled from pg_trigger where tgrelid = 'public.memorials'::regclass and tgname = 'memorials_derive_free_recovery') = 'O'
            then 'OK' else 'ECHEC' end

union all

select 'B. schéma', 'durée propre des fenêtres : colonnes window_length et contraintes',
       '2 colonnes|2 contraintes',
       (select count(*) from pg_attribute where attname = 'window_length' and not attisdropped
           and attrelid in ('public.memorial_access_events'::regclass, 'public.free_publication_waivers'::regclass))::text || ' colonnes|'
       || (select count(*) from pg_constraint where conname in ('memorial_access_events_window_length_coherent', 'free_publication_waivers_window_length_coherent'))::text || ' contraintes',
       case when (select count(*) from pg_attribute where attname = 'window_length' and not attisdropped
                   and attrelid in ('public.memorial_access_events'::regclass, 'public.free_publication_waivers'::regclass)) = 2
                 and (select count(*) from pg_constraint where conname in ('memorial_access_events_window_length_coherent', 'free_publication_waivers_window_length_coherent')) = 2
            then 'OK' else 'ECHEC' end

union all

select 'B. schéma', 'déclencheurs d''enregistrement de la durée actifs (journal, dérogations)',
       'O|O',
       coalesce((select tgenabled::text from pg_trigger where tgrelid = 'public.memorial_access_events'::regclass and tgname = 'memorial_access_events_record_window_length'), '-')
       || '|' || coalesce((select tgenabled::text from pg_trigger where tgrelid = 'public.free_publication_waivers'::regclass and tgname = 'free_publication_waivers_record_window_length'), '-'),
       case when (select tgenabled from pg_trigger where tgrelid = 'public.memorial_access_events'::regclass and tgname = 'memorial_access_events_record_window_length') = 'O'
                 and (select tgenabled from pg_trigger where tgrelid = 'public.free_publication_waivers'::regclass and tgname = 'free_publication_waivers_record_window_length') = 'O'
            then 'OK' else 'ECHEC' end

union all

select 'B. schéma', 'les quatre fonctions d''éligibilité lisent la durée propre de la fenêtre',
       '4',
       (select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public'
           and p.proname in ('free_window_status_v1', 'anchor_free_memorial_v1', 'owner_free_publication_status_v1', 'preview_free_draft_save_v1')
           and p.prosrc like '%free_window_length_v1%' and p.prosrc not like '%v_settings.free_publish_window%'),
       case when (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                   where n.nspname = 'public'
                     and p.proname in ('free_window_status_v1', 'anchor_free_memorial_v1', 'owner_free_publication_status_v1', 'preview_free_draft_save_v1')
                     and p.prosrc like '%free_window_length_v1%' and p.prosrc not like '%v_settings.free_publish_window%') = 4
            then 'OK' else 'ECHEC' end

union all

select 'C. droits', 'free_window_length_v1, record_free_window_length_v1 et chef10_b2_ambiguities_v1 : aucun rôle client ni service_role',
       'aucun',
       case when has_function_privilege('anon', 'public.free_window_length_v1(uuid,timestamptz)', 'execute')
              or has_function_privilege('authenticated', 'public.free_window_length_v1(uuid,timestamptz)', 'execute')
              or has_function_privilege('service_role', 'public.free_window_length_v1(uuid,timestamptz)', 'execute')
              or has_function_privilege('anon', 'public.record_free_window_length_v1()', 'execute')
              or has_function_privilege('authenticated', 'public.record_free_window_length_v1()', 'execute')
              or has_function_privilege('service_role', 'public.record_free_window_length_v1()', 'execute')
              or has_function_privilege('anon', 'public.chef10_b2_ambiguities_v1()', 'execute')
              or has_function_privilege('authenticated', 'public.chef10_b2_ambiguities_v1()', 'execute')
              or has_function_privilege('service_role', 'public.chef10_b2_ambiguities_v1()', 'execute')
            then 'exécutable' else 'aucun' end,
       case when has_function_privilege('anon', 'public.free_window_length_v1(uuid,timestamptz)', 'execute')
              or has_function_privilege('authenticated', 'public.free_window_length_v1(uuid,timestamptz)', 'execute')
              or has_function_privilege('service_role', 'public.free_window_length_v1(uuid,timestamptz)', 'execute')
              or has_function_privilege('anon', 'public.record_free_window_length_v1()', 'execute')
              or has_function_privilege('authenticated', 'public.record_free_window_length_v1()', 'execute')
              or has_function_privilege('service_role', 'public.record_free_window_length_v1()', 'execute')
              or has_function_privilege('anon', 'public.chef10_b2_ambiguities_v1()', 'execute')
              or has_function_privilege('authenticated', 'public.chef10_b2_ambiguities_v1()', 'execute')
              or has_function_privilege('service_role', 'public.chef10_b2_ambiguities_v1()', 'execute')
            then 'ECHEC' else 'OK' end

union all

select 'C. droits', 'fonctions d''éligibilité remplacées : droits V8 à l''identique (3 points d''entrée service_role seul ; free_window_status_v1 et récupération : aucun)',
       'anon:0 authenticated:0 service_role:3',
       (select 'anon:' || count(*) filter (where has_function_privilege('anon', f, 'execute'))
               || ' authenticated:' || count(*) filter (where has_function_privilege('authenticated', f, 'execute'))
               || ' service_role:' || count(*) filter (where has_function_privilege('service_role', f, 'execute'))
          from unnest(array['public.free_window_status_v1(uuid,timestamptz)', 'public.anchor_free_memorial_v1(uuid,uuid)',
                            'public.owner_free_publication_status_v1(uuid)', 'public.preview_free_draft_save_v1(uuid,text)',
                            'public.memorials_derive_free_recovery_v1()']) f),
       case when (select count(*) filter (where has_function_privilege('anon', f, 'execute')) = 0
                         and count(*) filter (where has_function_privilege('authenticated', f, 'execute')) = 0
                         and count(*) filter (where has_function_privilege('service_role', f, 'execute')
                                              and f in ('public.anchor_free_memorial_v1(uuid,uuid)',
                                                        'public.owner_free_publication_status_v1(uuid)',
                                                        'public.preview_free_draft_save_v1(uuid,text)')) = 3
                         and count(*) filter (where has_function_privilege('service_role', f, 'execute')) = 3
                    from unnest(array['public.free_window_status_v1(uuid,timestamptz)', 'public.anchor_free_memorial_v1(uuid,uuid)',
                                      'public.owner_free_publication_status_v1(uuid)', 'public.preview_free_draft_save_v1(uuid,text)',
                                      'public.memorials_derive_free_recovery_v1()']) f)
            then 'OK' else 'ECHEC' end

union all

select 'C. droits', 'fonction de rattrapage : aucun rôle client ni service_role',
       'aucun',
       case when has_function_privilege('anon', 'public.chef10_b2_backfill_durations_v1()', 'execute')
              or has_function_privilege('authenticated', 'public.chef10_b2_backfill_durations_v1()', 'execute')
              or has_function_privilege('service_role', 'public.chef10_b2_backfill_durations_v1()', 'execute')
            then 'exécutable' else 'aucun' end,
       case when has_function_privilege('anon', 'public.chef10_b2_backfill_durations_v1()', 'execute')
              or has_function_privilege('authenticated', 'public.chef10_b2_backfill_durations_v1()', 'execute')
              or has_function_privilege('service_role', 'public.chef10_b2_backfill_durations_v1()', 'execute')
            then 'ECHEC' else 'OK' end

union all

select 'C. droits', 'réglages : aucun droit client',
       'aucun droit',
       case when has_table_privilege('anon', 'public.memorial_access_settings', 'select,insert,update,delete')
              or has_table_privilege('authenticated', 'public.memorial_access_settings', 'select,insert,update,delete')
            then 'droit client' else 'aucun droit' end,
       case when has_table_privilege('anon', 'public.memorial_access_settings', 'select,insert,update,delete')
              or has_table_privilege('authenticated', 'public.memorial_access_settings', 'select,insert,update,delete')
            then 'ECHEC' else 'OK' end

union all

select 'D. rattrapage', 'aucune fenêtre encore dans ses 15 j sans durée établie (journal, dérogations actives ; jamais attribuée)',
       '0',
       ((select count(*) from public.memorial_access_events e
          where e.event = 'free.window_opened' and e.window_length is null
            and e.created_at + interval '360 hours' > now())
        + (select count(*) from public.free_publication_waivers w
            where w.window_opened_at is not null and w.window_length is null
              and w.consumed_at is null and w.revoked_at is null
              and w.window_opened_at + interval '360 hours' > now()))::text,
       case when (select count(*) from public.memorial_access_events e
                   where e.event = 'free.window_opened' and e.window_length is null
                     and e.created_at + interval '360 hours' > now())
               + (select count(*) from public.free_publication_waivers w
                   where w.window_opened_at is not null and w.window_length is null
                     and w.consumed_at is null and w.revoked_at is null
                     and w.window_opened_at + interval '360 hours' > now()) = 0
            then 'OK' else 'ECHEC' end

union all

select 'D. garde-fou', 'aucune ambiguïté bloquante A1 à A5 (chef10_b2_ambiguities_v1)',
       '0',
       (select coalesce(sum(a.nombre), 0)::text from public.chef10_b2_ambiguities_v1() a where a.bloquant),
       case when (select coalesce(sum(a.nombre), 0) from public.chef10_b2_ambiguities_v1() a where a.bloquant) = 0
            then 'OK' else 'ECHEC' end

union all

select 'D. rattrapage', 'aucune fenêtre de 10 j encore dans ses 15 j (journal et dérogations actives)',
       '0',
       ((select count(*) from public.memorial_access_events e
          where e.event = 'free.window_opened' and e.window_length = interval '240 hours'
            and e.created_at + interval '360 hours' > now())
        + (select count(*) from public.free_publication_waivers w
            where w.window_length = interval '240 hours' and w.consumed_at is null and w.revoked_at is null
              and w.window_opened_at + interval '360 hours' > now()))::text,
       case when (select count(*) from public.memorial_access_events e
                   where e.event = 'free.window_opened' and e.window_length = interval '240 hours'
                     and e.created_at + interval '360 hours' > now())
               + (select count(*) from public.free_publication_waivers w
                   where w.window_length = interval '240 hours' and w.consumed_at is null and w.revoked_at is null
                     and w.window_opened_at + interval '360 hours' > now()) = 0
            then 'OK' else 'ECHEC' end

union all

select 'D. cohérence', 'brouillon ouvert : échéance enregistrée = ouverture de sa fenêtre + durée enregistrée',
       '0 écart',
       (select count(*)::text || ' écart(s)' from public.memorials m
         where m.access_level = 'avis' and m.first_published_at is null and m.status <> 'archived'
           and m.free_anchor_at is not null and m.free_publish_until > m.free_anchor_at and m.free_publish_until > now()
           and not exists (select 1 from public.memorial_access_events e
                            where e.owner_id = m.owner_id and e.event = 'free.window_opened'
                              and e.created_at + e.window_length = m.free_publish_until)
           and not exists (select 1 from public.free_publication_waivers w
                            where w.owner_id = m.owner_id and w.window_opened_at + w.window_length = m.free_publish_until)),
       case when (select count(*) from public.memorials m
                   where m.access_level = 'avis' and m.first_published_at is null and m.status <> 'archived'
                     and m.free_anchor_at is not null and m.free_publish_until > m.free_anchor_at and m.free_publish_until > now()
                     and not exists (select 1 from public.memorial_access_events e
                                      where e.owner_id = m.owner_id and e.event = 'free.window_opened'
                                        and e.created_at + e.window_length = m.free_publish_until)
                     and not exists (select 1 from public.free_publication_waivers w
                                      where w.owner_id = m.owner_id and w.window_opened_at + w.window_length = m.free_publish_until)) = 0
            then 'OK' else 'ECHEC' end

union all

select 'D. rattrapage', 'aucun brouillon au format V8 dont la nouvelle échéance (ancre + 15 j) court encore',
       '0',
       (select count(*)::text from public.memorials m
         where m.access_level = 'avis' and m.first_published_at is null and m.status <> 'archived'
           and m.free_anchor_at is not null and m.free_publish_until > m.free_anchor_at
           and m.free_publish_until - interval '240 hours' + interval '360 hours' > now()
           and (m.free_publish_until - interval '240 hours' = m.free_anchor_at
                or exists (select 1 from public.memorial_access_events ev
                            where ev.owner_id = m.owner_id and ev.event = 'free.window_opened'
                              and ev.created_at = m.free_publish_until - interval '240 hours')
                or exists (select 1 from public.free_publication_waivers w
                            where w.owner_id = m.owner_id
                              and w.window_opened_at = m.free_publish_until - interval '240 hours'))),
       case when (select count(*) from public.memorials m
                   where m.access_level = 'avis' and m.first_published_at is null and m.status <> 'archived'
                     and m.free_anchor_at is not null and m.free_publish_until > m.free_anchor_at
                     and m.free_publish_until - interval '240 hours' + interval '360 hours' > now()
                     and (m.free_publish_until - interval '240 hours' = m.free_anchor_at
                          or exists (select 1 from public.memorial_access_events ev
                                      where ev.owner_id = m.owner_id and ev.event = 'free.window_opened'
                                        and ev.created_at = m.free_publish_until - interval '240 hours')
                          or exists (select 1 from public.free_publication_waivers w
                                      where w.owner_id = m.owner_id
                                        and w.window_opened_at = m.free_publish_until - interval '240 hours'))) = 0
            then 'OK' else 'ECHEC' end

union all

select 'D. rattrapage', 'aucun hommage gratuit publié avec 7 j de conservation dont la fin publique + 45 j court encore',
       '0',
       (select count(*)::text from public.memorials m
         where m.access_level = 'avis' and m.first_published_at is not null and m.status <> 'archived'
           and m.free_private_until = m.free_public_until + interval '168 hours'
           and m.free_public_until + interval '1080 hours' > now()),
       case when (select count(*) from public.memorials m
                   where m.access_level = 'avis' and m.first_published_at is not null and m.status <> 'archived'
                     and m.free_private_until = m.free_public_until + interval '168 hours'
                     and m.free_public_until + interval '1080 hours' > now()) = 0
            then 'OK' else 'ECHEC' end

union all

select 'D. rattrapage', 'conservation privée jamais calculée depuis la migration : toujours fin publique + 168 h ou + 1 080 h',
       '0 écart',
       (select count(*)::text || ' écart(s)' from public.memorials m
         where m.free_public_until is not null
           and m.free_private_until not in (m.free_public_until + interval '168 hours', m.free_public_until + interval '1080 hours')),
       case when (select count(*) from public.memorials m
                   where m.free_public_until is not null
                     and m.free_private_until not in (m.free_public_until + interval '168 hours', m.free_public_until + interval '1080 hours')) = 0
            then 'OK' else 'ECHEC' end

union all

select 'D. rattrapage', 'récupération des brouillons inchangée : fin de préparation + 168 h',
       '0 écart',
       (select count(*)::text || ' écart(s)' from public.memorials
         where free_draft_until is not null
           and free_draft_recovery_until is distinct from free_draft_until + interval '168 hours'),
       case when (select count(*) from public.memorials
                   where free_draft_until is not null
                     and free_draft_recovery_until is distinct from free_draft_until + interval '168 hours') = 0
            then 'OK' else 'ECHEC' end

order by 1, 2;
