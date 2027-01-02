-- =====================================================================
-- HERITAGE HOMMAGE — LECTURE DE RECETTE (LECTURE SEULE)
-- =====================================================================
-- Ne modifie RIEN : une seule requête SELECT. À coller après chaque séance, sur
-- la production comme sur la copie, et à transmettre en une capture ou en CSV.
-- Attendu : aucune ligne ECHEC. Les lignes INFO se comparent d'une lecture à
-- l'autre. Aucun nom, aucun texte, aucune adresse de famille : des identifiants
-- techniques, des dates et des empreintes.
-- =====================================================================

select * from (
  select '0. base' as bloc, 'versions installées' as controle, '110 | 20270103100000' as attendu, v as constate,
         case when v = '110 | 20270103100000' then 'OK' else 'ECHEC' end as verdict
    from (select count(*) || ' | ' || max(version) as v from supabase_migrations.schema_migrations) t
  union all
  select '0. base', 'comptes | hommages | brouillons | copies publiées | droits', 'information',
         (select count(*) from auth.users) || ' | ' || (select count(*) from public.memorials) || ' | ' || (select count(*) from public.memorial_drafts)
           || ' | ' || (select count(*) from public.memorial_published_snapshots) || ' | ' || (select count(*) from public.entitlements), 'INFO'
  union all
  select '1. hommages', left(m.id::text, 8) || ' ' || m.status || ' ' || m.access_level, 'information',
         concat_ws(' | ', 'publié ' || coalesce(to_char(m.first_published_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US'), '-'),
           'échéance ' || coalesce(to_char(coalesce(m.complete_until, m.free_public_until) at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.US'), '-'),
           'atelier ' || m.skin_id || '/' || m.skin_variant || '/' || coalesce(m.artistic_universe, 'universel'),
           'page ' || coalesce(s.skin_id || '/' || s.skin_variant || '/' || coalesce(s.artistic_universe, 'universel'), '-'),
           'contenus ' || coalesce(left(md5(d.content::text), 8), '-') || '/' || coalesce(left(md5(s.content::text), 8), '-'),
           'gestes ' || (select count(*) from public.symbolic_offerings o where o.memorial_id = m.id),
           'messages ' || (select count(*) from public.messages x where x.memorial_id = m.id),
           'photographies ' || (select count(*) from public.media y where y.memorial_id = m.id and y.status = 'ready')), 'INFO'
    from public.memorials m
    left join public.memorial_drafts d on d.memorial_id = m.id
    left join public.memorial_published_snapshots s on s.memorial_id = m.id
   where m.permanently_deleted_at is null
  union all
  -- supabase/verifications/chef10_r2_qualification_croisee.sql
  select '2. paiements et clés : ' || r2.bloc, r2.controle, r2.attendu, r2.constate, r2.verdict from (
    with c(bloc, controle, attendu, constate) as (
      select 'A. unicité', 'A1 hommages ayant plus d''une attribution (access.upgraded)', '0',
             (select count(*)::text from (select memorial_id from public.memorial_access_events
               where event = 'access.upgraded' group by memorial_id having count(*) > 1) d)
      union all
      select 'A. unicité', 'A2 hommages créés Premium par un droit ET attribués une seconde fois', '0',
             (select count(*)::text from public.memorials m join public.entitlements e on e.id = m.entitlement_id
               where e.access_level = 'complet' and exists (select 1 from public.memorial_access_events ev
                 where ev.memorial_id = m.id and ev.event = 'access.upgraded'))
      union all
      select 'A. unicité', 'A3 droits ayant servi à la fois à créer et à convertir un hommage', '0',
             (select count(*)::text from heritage_hh1.consumptions k join public.memorials m on m.entitlement_id = k.entitlement_id)
      union all
      select 'A. unicité', 'A4 hommages ayant plus d''une commande attribuée', '0',
             (select count(*)::text from (select memorial_id from public.commerce_orders
               where grant_state = 'granted' group by memorial_id having count(*) > 1) d)
      union all
      select 'A. cohérence', 'A5 commandes attribuées sans événement Stripe correspondant sur le même hommage', '0',
             (select count(*)::text from public.commerce_orders o where o.grant_state = 'granted'
               and not exists (select 1 from public.memorial_access_events ev where ev.event = 'access.upgraded'
                 and ev.source = 'direct_payment' and ev.external_reference = 'stripe:' || o.checkout_session_id
                 and ev.memorial_id = o.memorial_id))
      union all
      select 'A. cohérence', 'A6 attributions Stripe sans commande attribuée correspondante', '0',
             (select count(*)::text from public.memorial_access_events ev where ev.event = 'access.upgraded'
               and ev.source = 'direct_payment' and ev.external_reference like 'stripe:%'
               and not exists (select 1 from public.commerce_orders o where o.grant_state = 'granted'
                 and 'stripe:' || o.checkout_session_id = ev.external_reference and o.memorial_id = ev.memorial_id))
      union all
      select 'A. cohérence', 'A7 clés converties sans événement correspondant sur le même hommage', '0',
             (select count(*)::text from heritage_hh1.consumptions k where k.outcome = 'converted'
               and not exists (select 1 from public.memorial_access_events ev where ev.event = 'access.upgraded'
                 and ev.source = 'activation_key' and ev.external_reference = 'key:' || k.entitlement_id
                 and ev.memorial_id = k.memorial_id))
      union all
      select 'A. cohérence', 'A8 clés consommées dont le droit n''est pas redeemed', '0',
             (select count(*)::text from heritage_hh1.consumptions k join public.entitlements e on e.id = k.entitlement_id
               where e.status <> 'redeemed')
      union all
      select 'A. cohérence', 'A9 paiements en doublon refusés sans incident', '0',
             (select count(*)::text from public.commerce_orders o where o.grant_state = 'refused_duplicate'
               and not exists (select 1 from public.commerce_incidents i
                 where i.order_id = o.id and i.incident_type = 'duplicate_payment'))
      union all
      select 'A. cohérence', 'A10 hommages Premium sans aucune origine (ni droit, ni attribution)', '0',
             (select count(*)::text from public.memorials m where m.access_level = 'complet' and m.entitlement_id is null
               and m.permanently_deleted_at is null and not exists (select 1 from public.memorial_access_events ev
                 where ev.memorial_id = m.id and ev.event = 'access.upgraded'))
      union all
      select 'B. portes', 'environnement commerce de la base', 'information',
             coalesce((select environment from public.commerce_settings), 'non configuré')
      union all
      select 'B. portes', 'tarif actif', 'information',
             coalesce((select string_agg(v.environment || ' ' || v.amount_cents || ' centimes', ', ' order by v.environment)
               from public.commerce_price_versions v where v.state = 'active'), 'aucun')
      union all
      select 'B. portes', 'porte HH1 / droits gérés', 'information',
             (select case when enabled then 'OUVERTE' else 'fermée' end from heritage_hh1.gate)
               || ' / ' || (select count(*)::text from heritage_hh1.rights)
      union all
      select 'B. portes', 'droits disponibles : avec clé / sans clé', 'information',
             (select count(*) filter (where activation_key_hash is not null) || ' / ' ||
                     count(*) filter (where activation_key_hash is null) from public.entitlements where status = 'available')
      union all
      select 'B. portes', 'incidents commerce ouverts', 'information',
             coalesce((select string_agg(incident_type || ' x' || n, ', ' order by incident_type) from
               (select incident_type, count(*) as n from public.commerce_incidents
                 where state in ('open', 'awaiting_po') group by incident_type) i), 'aucun')
      union all
      select 'C. relevé', 'commande ' || o.id::text, 'information',
             'hommage ' || o.memorial_id::text || ' | ' || o.payment_state || ' / ' || o.grant_state || ' / ' || o.financial_state
               || ' | ' || coalesce(o.checkout_session_id, '-')
        from (select * from public.commerce_orders order by create_started_at desc limit 10) o
      union all
      select 'C. relevé', 'clé ' || e.id::text, 'information',
             e.status || ' | ' || case when k.entitlement_id is not null
                 then 'conversion ' || k.outcome || case when k.managed then ' (gérée HH1)' else '' end
               when m.id is not null then 'activation' else 'non consommée' end
               || ' | hommage ' || coalesce(k.memorial_id, m.id)::text || ' | le '
               || to_char(coalesce(k.consumed_at, e.redeemed_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
               || ' | journal ' || case when coalesce(e.consumption_operation_id::text, k.journal_operation::text) is null
                 then 'non' else 'oui' end
        from (select * from public.entitlements where redeemed_at is not null order by redeemed_at desc limit 10) e
        left join heritage_hh1.consumptions k on k.entitlement_id = e.id
        left join public.memorials m on m.entitlement_id = e.id
      union all
      select 'C. relevé', 'attribution ' || ev.source || ' ' || ev.external_reference, 'information',
             'hommage ' || ev.memorial_id::text || ' | le ' || to_char(ev.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        from (select * from public.memorial_access_events where event = 'access.upgraded' order by created_at desc limit 10) ev
    )
    select bloc, controle, attendu, coalesce(constate, '-') as constate,
           case when attendu = 'information' then 'INFO' when constate = attendu then 'OK' else 'ECHEC' end as verdict
      from c
     order by bloc, controle
  ) r2
  union all
  -- supabase/verifications/chef14_s2_qualification.sql
  select '3. journal : ' || s2.bloc, s2.controle, s2.attendu, s2.constate, s2.verdict from (
    with c(bloc, controle, attendu, constate) as (
      select 'A. unicité', 'hommages ayant plus d''une attribution Premium (access.upgraded)', '0',
             (select count(*)::text from (select memorial_id from public.memorial_access_events
               where event = 'access.upgraded' group by memorial_id having count(*) > 1) d)
      union all
      select 'A. unicité', 'clés consommées rattachées à plus d''un hommage (consommations HH1)', '0',
             (select count(*)::text from (select entitlement_id from heritage_hh1.consumptions
               group by entitlement_id having count(distinct memorial_id) > 1) d)
      union all
      select 'A. unicité', 'opérations de consommation par le journal réutilisées', '0',
             (select (count(consumption_operation_id) - count(distinct consumption_operation_id))::text from public.entitlements)
      union all
      select 'A. cohérence', 'clés consommées par le journal sans statut redeemed', '0',
             (select count(*)::text from public.entitlements where consumption_operation_id is not null and status <> 'redeemed')
      union all
      select 'A. cohérence', 'hommages supprimés définitivement redevenus complets après suppression', '0',
             (select count(*)::text from public.memorials where permanently_deleted_at is not null
                and complete_started_at is not null and complete_started_at > permanently_deleted_at)
      union all
      select 'B. relevé', 'clé ' || e.id::text, 'information',
             e.status || ' | consommée le ' || coalesce(to_char(e.redeemed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '-')
               || ' | journal ' || case when e.consumption_operation_id is null then 'non' else 'oui' end
        from (select * from public.entitlements where redeemed_at is not null order by redeemed_at desc limit 10) e
      union all
      select 'B. relevé', 'attribution ' || ev.source || ' ' || ev.external_reference, 'information',
             'hommage ' || ev.memorial_id::text || ' | le ' || to_char(ev.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        from (select * from public.memorial_access_events where event = 'access.upgraded' order by created_at desc limit 10) ev
      union all
      select 'B. relevé', 'échéance hommage ' || m.id::text, 'information',
             m.access_level || ' | 1re publication ' || coalesce(to_char(m.first_published_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '-')
               || ' | complet du ' || coalesce(to_char(m.complete_started_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '-')
               || ' au ' || coalesce(to_char(m.complete_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), '-')
        from (select * from public.memorials where access_level = 'complet' and permanently_deleted_at is null
               order by coalesce(complete_started_at, created_at) desc limit 10) m
    )
    select bloc, controle, attendu, constate,
           case when attendu = 'information' then 'INFO' when constate = attendu then 'OK' else 'ECHEC' end as verdict
      from c
     order by bloc, controle
  ) s2
  union all
  -- supabase/verifications/chef07_music_postflight.sql
  select '4. musique : ' || mu.bloc, mu.controle, mu.attendu, mu.constate, mu.verdict from (
    select 'définitions' as bloc, 'admin_music_moderate_v1' as controle, 'b5644fc62edc140618796e3b5fbb19f9' as attendu, v as constate, case when v = 'b5644fc62edc140618796e3b5fbb19f9' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.admin_music_moderate_v1(uuid,uuid,text,uuid,text)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'admin_music_read_v1' as controle, 'c583dbe0bb7c34ba436c330976f74060' as attendu, v as constate, case when v = 'c583dbe0bb7c34ba436c330976f74060' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.admin_music_read_v1(text,integer,integer)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'admin_notification_facts_v1' as controle, 'db2f1efda2ae6444bbeb8230e0785c30' as attendu, v as constate, case when v = 'db2f1efda2ae6444bbeb8230e0785c30' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.admin_notification_facts_v1(timestamptz,timestamptz,text,integer)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'begin_memorial_music_v1' as controle, 'd0a256ac79eb700502798fb374296627' as attendu, v as constate, case when v = 'd0a256ac79eb700502798fb374296627' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.begin_memorial_music_v1(uuid,uuid,text,integer,integer,text)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'claim_memorial_music_cleanup_v1' as controle, '4592d162b9cbc91ce45e0e196c60fa62' as attendu, v as constate, case when v = '4592d162b9cbc91ce45e0e196c60fa62' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.claim_memorial_music_cleanup_v1(uuid,integer)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'complete_memorial_music_v1' as controle, 'a8afe4dbaeaa1f5f7b26ca1e92b5c104' as attendu, v as constate, case when v = 'a8afe4dbaeaa1f5f7b26ca1e92b5c104' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.complete_memorial_music_v1(uuid,uuid,uuid,uuid,text,text)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'finish_memorial_music_cleanup_v1' as controle, '2ca601736cde6e3659bfa53688835231' as attendu, v as constate, case when v = '2ca601736cde6e3659bfa53688835231' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.finish_memorial_music_cleanup_v1(uuid,uuid,boolean)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'guard_memorial_music_reference_v1' as controle, '4691b3367b3f347b7a6672671e5f4278' as attendu, v as constate, case when v = '4691b3367b3f347b7a6672671e5f4278' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.guard_memorial_music_reference_v1()')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'issue_public_memorial_music_v1' as controle, '6953630e1a0e793824569f6251a841de' as attendu, v as constate, case when v = '6953630e1a0e793824569f6251a841de' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.issue_public_memorial_music_v1(text)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'keep_memorial_music_declaration_v1' as controle, 'd5b2b92b845d1240f15287624f739c6a' as attendu, v as constate, case when v = 'd5b2b92b845d1240f15287624f739c6a' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.keep_memorial_music_declaration_v1()')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'memorial_content_music_v1' as controle, '67fec4a3568e08d74db32fed5d754231' as attendu, v as constate, case when v = '67fec4a3568e08d74db32fed5d754231' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.memorial_content_music_v1(jsonb)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'memorial_music_within_limits_v1' as controle, 'a899eba9c522c3498672782a0807c885' as attendu, v as constate, case when v = 'a899eba9c522c3498672782a0807c885' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.memorial_music_within_limits_v1(uuid)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'purge_memorial_music_v1' as controle, 'afd44c1084fc0fb8b13897121d761d65' as attendu, v as constate, case when v = 'afd44c1084fc0fb8b13897121d761d65' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.purge_memorial_music_v1()')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'read_memorial_music_v1' as controle, '36846033f49800449d6d70aa9341e71a' as attendu, v as constate, case when v = '36846033f49800449d6d70aa9341e71a' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_memorial_music_v1(uuid,uuid)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'read_public_memorial_music_v1' as controle, 'ec13d08950838d47beefc580d096257c' as attendu, v as constate, case when v = 'ec13d08950838d47beefc580d096257c' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.read_public_memorial_music_v1(text)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'report_memorial_music_v1' as controle, '5ce18d45842bd0ea23586d31bedada0a' as attendu, v as constate, case when v = '5ce18d45842bd0ea23586d31bedada0a' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.report_memorial_music_v1(text,text,text,text)')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'retire_detached_memorial_music_v1' as controle, '6980991123118957420e2e3d0ea983a0' as attendu, v as constate, case when v = '6980991123118957420e2e3d0ea983a0' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.retire_detached_memorial_music_v1()')), 'absente'))::text as v) t
    union all
    select 'définitions' as bloc, 'moteurs de publication, de droits et de suppression : inchangés' as controle, '10 f5a7e595a263e4267ececcf528ad6dbc' as attendu, v as constate, case when v = '10 f5a7e595a263e4267ececcf528ad6dbc' then 'OK' else 'ECHEC' end as verdict
      from (select (select count(*) || ' ' || md5(string_agg(md5(prosrc), '' order by proname, md5(prosrc))) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('commit_memorial_draft_edit_v1', 'commit_memorial_publication_v5', 'commit_memorial_republication_v1', 'read_memorial_republication_v1', 'read_public_memorial_v1', 'read_public_media_term_v1', 'upgrade_memorial_access_v1', 'consume_activation_key_v2', 'claim_memorial_deletion_purge_v1', 'finish_memorial_deletion_purge_v1'))::text as v) t
    union all
    select 'schéma' as bloc, 'six tables, sécurité par ligne active, aucune politique' as controle, '6 / 6 / 0' as attendu, v as constate, case when v = '6 / 6 / 0' then 'OK' else 'ECHEC' end as verdict
      from (select (select (select count(*) from unnest(array['public.memorial_music', 'public.memorial_music_declarations', 'public.memorial_music_moderation', 'public.memorial_music_reports', 'public.memorial_music_traffic', 'public.memorial_music_limits']) t where to_regclass(t) is not null) || ' / ' || (select count(*) from unnest(array['public.memorial_music', 'public.memorial_music_declarations', 'public.memorial_music_moderation', 'public.memorial_music_reports', 'public.memorial_music_traffic', 'public.memorial_music_limits']) t join pg_class c on c.oid = to_regclass(t) where c.relrowsecurity) || ' / ' || (select count(*) from pg_policy p join unnest(array['public.memorial_music', 'public.memorial_music_declarations', 'public.memorial_music_moderation', 'public.memorial_music_reports', 'public.memorial_music_traffic', 'public.memorial_music_limits']) t on p.polrelid = to_regclass(t)))::text as v) t
    union all
    select 'schéma' as bloc, 'déclencheurs musicaux actifs' as controle, '8' as attendu, v as constate, case when v = '8' then 'OK' else 'ECHEC' end as verdict
      from (select (select count(*) from pg_trigger where not tgisinternal and tgenabled = 'O' and tgname in ('memorial_music_declarations_permanent', 'memorial_music_guard_permanent_deletion', 'memorial_music_reports_guard_permanent_deletion', 'memorial_drafts_zz_guard_music', 'memorial_snapshots_zz_guard_music', 'memorial_drafts_retire_music', 'memorial_snapshots_retire_music', 'memorial_deletion_queue_purge_music'))::text as v) t
    union all
    select 'schéma' as bloc, 'marques « lue » : la musique signalée en plus' as controle, 'CHECK ((notification_id ~ ''^(created|key|published|purchase|conversion|vigilance|incident|closed|music|listens|ceiling):[0-9a-f-]{36}$''::text))' as attendu, v as constate, case when v = 'CHECK ((notification_id ~ ''^(created|key|published|purchase|conversion|vigilance|incident|closed|music|listens|ceiling):[0-9a-f-]{36}$''::text))' then 'OK' else 'ECHEC' end as verdict
      from (select (select pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.admin_notification_reads'::regclass and conname = 'admin_notification_reads_notification_id_check')::text as v) t
    union all
    select 'droits' as bloc, 'tables : aucun rôle ne lit ni n''écrit' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
      from (select (select count(*) from unnest(array['public.memorial_music', 'public.memorial_music_declarations', 'public.memorial_music_moderation', 'public.memorial_music_reports', 'public.memorial_music_traffic', 'public.memorial_music_limits']) t, unnest(array['anon', 'authenticated', 'service_role']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p where has_table_privilege(r, t, p))::text as v) t
    union all
    select 'droits' as bloc, 'fonctions : service_role seul, et seulement les dix appelées' as controle, 'anon=0 authenticated=0 service_role=10' as attendu, v as constate, case when v = 'anon=0 authenticated=0 service_role=10' then 'OK' else 'ECHEC' end as verdict
      from (select (select string_agg(r || '=' || n, ' ' order by r) from (select r, (select count(*) from pg_proc f where f.pronamespace = 'public'::regnamespace and f.proname like '%music%' and has_function_privilege(r, f.oid, 'EXECUTE')) as n from unnest(array['anon', 'authenticated', 'service_role']) r) x)::text as v) t
    union all
    select 'stockage' as bloc, 'memorial-media : privé, MP3 accepté' as controle, 'false / true' as attendu, v as constate, case when v = 'false / true' then 'OK' else 'ECHEC' end as verdict
      from (select (select b.public::text || ' / ' || coalesce('audio/mpeg' = any (b.allowed_mime_types), true)::text from storage.buckets b where b.id = 'memorial-media')::text as v) t
    union all
    select 'offre' as bloc, 'la copie publiée gratuite ne peut pas porter la musique' as controle, 'false' as attendu, v as constate, case when v = 'false' then 'OK' else 'ECHEC' end as verdict
      from (select (select ('music' = any (avis_snapshot_keys))::text from public.memorial_access_settings)::text as v) t
    union all
    select 'inventaire' as bloc, 'écoutes, réglables : attention et arrêt, par hommage et par jour, puis pour le site et par mois' as controle, 'informatif' as attendu, (select coalesce((select daily_watch || ' / ' || daily_max || ' / ' || monthly_watch || ' / ' || monthly_max from public.memorial_music_limits), 'aucune ligne'))::text as constate, 'OK' as verdict
    union all
    select 'sécurité' as bloc, 'déclencheur C3 actif' as controle, 'O' as attendu, v as constate, case when v = 'O' then 'OK' else 'ECHEC' end as verdict
      from (select (select evtenabled from pg_event_trigger where evtname = 'heritage_c3_close_public_function_acl')::text as v) t
    union all
    select 'inventaire' as bloc, 'références musicales : brouillons et copies publiées' as controle, 'informatif' as attendu, (select (select count(*) from public.memorial_drafts where content ? 'music') || ' brouillon(s), ' || (select count(*) from public.memorial_published_snapshots where content ? 'music') || ' copie(s) publiée(s)')::text as constate, 'OK' as verdict
    union all
    select 'inventaire' as bloc, 'fichiers par état' as controle, 'informatif' as attendu, (select coalesce(string_agg(status || '=' || n, ' ' order by status), 'aucun') from (select status, count(*) as n from public.memorial_music group by status) g)::text as constate, 'OK' as verdict
  ) mu
  union all
  select '4. musique : écoutes', 'site, ce mois | arrêt du mois | hommages musicaux | suspendus', 'information',
         coalesce((select t.issued from public.memorial_music_traffic t where t.memorial_id is null
           and t.day = date_trunc('month', now() at time zone 'utc')::date), 0) || ' | ' || (select monthly_max from public.memorial_music_limits)
           || ' | ' || (select count(*) from public.memorial_published_snapshots where content ? 'music')
           || ' | ' || (select count(*) from public.memorial_music_moderation), 'INFO'
  union all
  -- supabase/verifications/cor02_postflight.sql
  select '5. cor02 : ' || cor02.bloc, cor02.controle, cor02.attendu, cor02.constate, cor02.verdict from (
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
    select 'inventaire' as bloc, 'hommages et brouillons : à comparer avant/après' as controle, 'informatif' as attendu, (select (select count(*) from public.memorials) || ' / ' || (select count(*) from public.memorial_drafts))::text as constate, 'OK' as verdict
  ) cor02
  union all
  -- supabase/verifications/cor07_postflight.sql
  select '5. cor07 : ' || cor07.bloc, cor07.controle, cor07.attendu, cor07.constate, cor07.verdict from (
    select 'définitions' as bloc, 'take_auth_request_v1' as controle, 'd39b56d4a692d3eec49e53f3814fd724' as attendu, v as constate, case when v = 'd39b56d4a692d3eec49e53f3814fd724' then 'OK' else 'ECHEC' end as verdict
      from (select (select coalesce((select md5(prosrc) from pg_proc where oid = to_regprocedure('public.take_auth_request_v1(text,text,text)')), 'absente'))::text as v) t
    union all
    select 'droits' as bloc, 'exécutable par le serveur seul' as controle, 'service_role' as attendu, v as constate, case when v = 'service_role' then 'OK' else 'ECHEC' end as verdict
      from (select (select string_agg(r, ',') from unnest(array['anon', 'authenticated', 'service_role']) r where has_function_privilege(r, 'public.take_auth_request_v1(text,text,text)', 'EXECUTE'))::text as v) t
    union all
    select 'droits' as bloc, 'table lisible par aucun rôle' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
      from (select (select count(*) from unnest(array['anon', 'authenticated', 'service_role']) r where has_table_privilege(r, 'public.auth_request_limits', 'SELECT,INSERT,UPDATE,DELETE'))::text as v) t
    union all
    select 'sécurité' as bloc, 'RLS active' as controle, 'true' as attendu, v as constate, case when v = 'true' then 'OK' else 'ECHEC' end as verdict
      from (select (select relrowsecurity from pg_class where oid = 'public.auth_request_limits'::regclass)::text as v) t
  ) cor07
  union all
  -- supabase/verifications/influence01_postflight.sql ; « programme vide » ne vaut qu'à l'installation.
  select '6. partenaires : ' || inf.bloc, inf.controle, case when inf.bloc = 'programme vide' then 'information' else inf.attendu end, inf.constate,
         case when inf.bloc = 'programme vide' then 'INFO' else inf.verdict end from (
    select 'définitions' as bloc, 'tables du programme' as controle, '13' as attendu, v as constate, case when v = '13' then 'OK' else 'ECHEC' end as verdict
      from (select (select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname ~ '^partner')::text as v) t
    union all
    select 'définitions' as bloc, 'fonctions du programme : nombre et empreinte' as controle, '47 995b7662e2024f375e60402e523b9d73' as attendu, v as constate, case when v = '47 995b7662e2024f375e60402e523b9d73' then 'OK' else 'ECHEC' end as verdict
      from (select (select count(*) || ' ' || md5(string_agg(p.proname || md5(p.prosrc), ',' order by p.proname collate "C", pg_get_function_identity_arguments(p.oid) collate "C")) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname ~ 'partner' or p.proname = 'begin_checkout_order_v3'))::text as v) t
    union all
    select 'définitions' as bloc, 'déclencheurs de raccordement actifs' as controle, '3' as attendu, v as constate, case when v = '3' then 'OK' else 'ECHEC' end as verdict
      from (select (select count(*) from pg_trigger where not tgisinternal and tgname in ('commerce_orders_partner_discount', 'commerce_orders_partner_sync', 'commerce_financial_objects_partner_sync') and tgenabled = 'O')::text as v) t
    union all
    select 'existant' as bloc, 'moteur commercial, Premium et journal inchangés' as controle, '116 6c61f1860f78add6832a47a0ce4342e8' as attendu, v as constate, case when v = '116 6c61f1860f78add6832a47a0ce4342e8' then 'OK' else 'ECHEC' end as verdict
      from (select (select count(*) || ' ' || md5(string_agg(n.nspname || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' || md5(p.prosrc), ',' order by n.nspname, p.proname collate "C", pg_get_function_identity_arguments(p.oid) collate "C"))
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.prokind = 'f' and p.proname !~ 'partner' and p.proname <> 'begin_checkout_order_v3'
          and (n.nspname = 'heritage_hh1' or (n.nspname = 'public' and p.proname ~ '(commerce|checkout|premium|entitlement|activation_key|upgrade_memorial|memorial_complete|stripe|gift)')))::text as v) t
    union all
    select 'droits' as bloc, 'fonctions ouvertes à un visiteur ou à un compte' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
      from (select (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname ~ 'partner' or p.proname = 'begin_checkout_order_v3') and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')))::text as v) t
    union all
    select 'droits' as bloc, 'fonctions ouvertes au serveur' as controle, '29' as attendu, v as constate, case when v = '29' then 'OK' else 'ECHEC' end as verdict
      from (select (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and (p.proname ~ 'partner' or p.proname = 'begin_checkout_order_v3') and has_function_privilege('service_role', p.oid, 'EXECUTE'))::text as v) t
    union all
    select 'droits' as bloc, 'tables lisibles ou modifiables par un rôle client ou serveur' as controle, '0' as attendu, v as constate, case when v = '0' then 'OK' else 'ECHEC' end as verdict
      from (select (select count(*) from pg_class c, unnest(array['anon', 'authenticated', 'service_role']) r where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname ~ '^partner' and has_table_privilege(r, c.oid, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'))::text as v) t
    union all
    select 'sécurité' as bloc, 'tables sous RLS, sans aucune politique' as controle, '13 | 0' as attendu, v as constate, case when v = '13 | 0' then 'OK' else 'ECHEC' end as verdict
      from (select (select count(*) filter (where c.relrowsecurity) || ' | ' || (select count(*) from pg_policies where schemaname = 'public' and tablename ~ '^partner') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname ~ '^partner')::text as v) t
    union all
    select 'réglages' as bloc, 'remise | commission | délai | seuil | régime préparé | conservation' as controle, '1000 | 2000 | 30 | 5000 | 0 | 90' as attendu, v as constate, case when v = '1000 | 2000 | 30 | 5000 | 0 | 90' then 'OK' else 'ECHEC' end as verdict
      from (select (select default_discount_basis_points || ' | ' || default_commission_basis_points || ' | ' || validation_delay_days || ' | ' || payout_threshold_cents || ' | ' || planned_vat_basis_points || ' | ' || referral_days from public.partner_settings)::text as v) t
    union all
    select 'programme vide' as bloc, 'partenaires | ventes | versements' as controle, '0 | 0 | 0' as attendu, v as constate, case when v = '0 | 0 | 0' then 'OK' else 'ECHEC' end as verdict
      from (select (select (select count(*) from public.partners) || ' | ' || (select count(*) from public.partner_sales) || ' | ' || (select count(*) from public.partner_payouts))::text as v) t
    union all
    select 'programme vide' as bloc, 'confirmations fiscales | réouvertures de versements (verrous fermés)' as controle, '0 | 0' as attendu, v as constate, case when v = '0 | 0' then 'OK' else 'ECHEC' end as verdict
      from (select (select (select count(*) from public.partner_vat_regimes) || ' | ' || (select count(*) from public.partner_payout_clearances))::text as v) t
  ) inf
) lecture
order by bloc, controle;
