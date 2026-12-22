-- =====================================================================
-- HERITAGE HOMMAGE — ÉTAT APRÈS INSTALLATION (LECTURE SEULE)
-- =====================================================================
-- Ne modifie RIEN : une seule requête SELECT. Ne lit aucune donnée de
-- famille : seulement des numéros de version, des comptages et le catalogue.
-- Attendu : uniquement des lignes OK (après les 2 étapes).
-- Une seule ligne ECHEC : STOP, copier le tableau et prévenir le QG.
--
-- Cible UNIQUE : nudqzbdfnjzlnyffllgs (HERITAGE HOMMAGE - PRODUCTION).
-- INTERDIT : pbgzyyqdbdrhgnkzmxyn (projet historique « heritage hommage »).
-- AVANT de coller : l'adresse du navigateur doit contenir
--   supabase.com/dashboard/project/nudqzbdfnjzlnyffllgs/ . La référence prévaut sur le nom.
-- =====================================================================

with attendu(version, nom, statut, empreinte) as (values
    ('20260829150000', 'extensions', 'installee', null),
    ('20260829151000', 'helpers', 'installee', null),
    ('20260829152000', 'owners', 'installee', null),
    ('20260829153000', 'entitlements', 'installee', null),
    ('20260829154000', 'memorials', 'installee', null),
    ('20260829155000', 'memorial_content', 'installee', null),
    ('20260829156000', 'media', 'installee', null),
    ('20260829157000', 'messages', 'installee', null),
    ('20260831160000', 'entitlement_offer_model', 'installee', null),
    ('20260901120000', 'redeem_entitlement', 'installee', null),
    ('20260901180000', 'activation_keys', 'installee', null),
    ('20260901190000', 'privilege_model', 'installee', null),
    ('20260904100000', 'admin_audit_and_mutations', 'installee', null),
    ('20260905100000', 'activation_rate_limit', 'installee', null),
    ('20260905160000', 'builder_owner_access', 'installee', null),
    ('20260906120000', 'builder_language_access', 'installee', null),
    ('20260906130000', 'builder_context_access', 'installee', null),
    ('20260907120000', 'etsy_seller_credential', 'installee', null),
    ('20260908100000', 'v1_segmentation_correction', 'installee', null),
    ('20260909120000', 'media_storage', 'installee', null),
    ('20260909130000', 'memorial_skin_variant', 'installee', null),
    ('20260910100000', 'builder_skin_variant_access', 'installee', null),
    ('20261018140637', 'memorial_edit_persistence_v1', 'installee', null),
    ('20261019061847', 'security_v1_publication_foundation', 'installee', null),
    ('20261019120000', 'security_v1_media_operations', 'installee', null),
    ('20261019130000', 'security_v1_pending_media_cleanup_claims', 'installee', null),
    ('20261019140000', 'security_v1_deferred_media_cleanup', 'installee', null),
    ('20261022123332', 'grant_service_role_memorial_draft_revision_read', 'installee', null),
    ('20261023160000', 'symbolic_offerings_v1', 'installee', null),
    ('20261024180000', 'heritage_direct_access_foundation', 'installee', null),
    ('20261024190000', 'heritage_direct_free_window_per_email', 'installee', null),
    ('20261024200000', 'heritage_direct_access_level_required', 'installee', null),
    ('20261031120000', 'qg008_free_offer_v8_alignment', 'installee', null),
    ('20261101090000', 'qg008_lot2_guest_draft_transfer', 'installee', null),
    ('20261102090000', 'qg008_lot3_publication_from_preview', 'installee', null),
    ('20261102100000', 'qg008_lot3_v3_publication_identity', 'installee', null),
    ('20261103090000', 'qg008_lot3_v4_publication_slug', 'installee', null),
    ('20261104090000', 'qg016_m1_read_public_memorial', 'installee', null),
    ('20261105090000', 'qg016_offerings_open_at_publication', 'installee', null),
    ('20261111100000', 'c3_secure_public_acl', 'installee', null),
    ('20261114120000', 'qg004b_owner_email_verification', 'installee', null),
    ('20261114130000', 'qg004b_owner_email_correction', 'installee', null),
    ('20261116090000', 'qg017_multi_hommages', 'installee', null),
    ('20261116100000', 'qg017_a2_free_publication_status', 'installee', null),
    ('20261116120000', 'lot2_offering_signature', 'installee', null),
    ('20261119090000', 'm8_e1_contributions', 'installee', null),
    ('20261120090000', 'm8_e2_owner_contribution_settings', 'installee', null),
    ('20261121090000', 'm8_e3_public_contributions_overview', 'installee', null),
    ('20261122090000', 'm8_e4_public_contributions_reads', 'installee', null),
    ('20261125090000', 'vid07_memorial_videos', 'installee', null),
    ('20261125100000', 'vid08_video_publication_reconcile', 'installee', null),
    ('20261126090000', 'vid09_published_replacement', 'installee', null),
    ('20261127214203', 'premium_term_foundation', 'installee', null),
    ('20261128074114', 'premium_media_and_contribution_recovery', 'installee', null),
    ('20261129150409', 'memorial_republication', 'installee', null),
    ('20261201090000', 'chef10_b2_durations_lifecycle', 'installee', null),
    ('20261201100000', 'chef11_11b_voluntary_withdrawal', 'installee', null),
    ('20261202100000', 'chef11_11c_permanent_deletion', 'installee', null),
    ('20261202130000', 'chef11_11d_post_publication_media', 'installee', null),
    ('20261203090000', 'chef10_b3ab_photo_capacity_album', 'installee', null),
    ('20261203100000', 'chef11_11e3a_cross_reference_purge', 'installee', null),
    ('20261203101000', 'chef11_11e3a_scheduled_photo_cleanup', 'installee', null),
    ('20261203102000', 'chef11_11e3a_mux_reconciliation', 'installee', null),
    ('20261203103000', 'chef11_11e3a2_terminal_purge_batch', 'installee', null),
    ('20261203104000', 'chef11_11e3a2_prepublication_detachment', 'installee', null),
    ('20261205090000', 'chef10_b3cd_video_settings', 'installee', null),
    ('20261205091000', 'chef10_b3cd_video_reservation', 'installee', null),
    ('20261205092000', 'chef10_b3cd_video_acceptance', 'installee', null),
    ('20261205093000', 'chef10_b3cd_video_draft_guard', 'installee', null),
    ('20261205094000', 'chef10_b3cd_r1_upload_reconcile', 'installee', null),
    ('20261205095000', 'chef10_b3cd_r2_ambiguous_creation', 'installee', null),
    ('20261205100000', 'chef11_11e3b5_deletion_register', 'installee', null),
    ('20261205101000', 'chef11_11e3b5_verified_recovery', 'installee', null),
    ('20261205102000', 'chef11_11e3b6_deletion_consolidation', 'installee', null),
    ('20261205103000', 'chef11_11e3b7_r7_cleanup_acknowledgement', 'installee', null),
    ('20261210090000', 'chef10_c1a_commerce_tables', 'installee', null),
    ('20261210091000', 'chef10_c1a_checkout_functions', 'installee', null),
    ('20261210092000', 'chef10_c1a_events_ledger_functions', 'installee', null),
    ('20261210093000', 'chef10_c1a_r1_financial_consolidation', 'installee', null),
    ('20261210094000', 'chef10_c1b_stripe_adapter_contract', 'installee', null),
    ('20261210095000', 'chef10_c1b_r1_financial_observations', 'installee', null),
    ('20261210100000', 'chef11_11e3d_cleanup_execute_grants', 'installee', null),
    ('20261211090000', 'chef10_c1c_family_commerce_reads', 'installee', null),
    ('20261212090000', 'chef10_c1k_admin_commerce_reads', 'installee', null),
    ('20261213090000', 'chef10_c2_price_registry', 'installee', null),
    ('20261214090000', 'chef13_l1_epure_collection_foundation', 'installee', null),
    ('20261214100000', 'chef10_c4b_refund_core_candidate', 'installee', null),
    ('20261214110000', 'chef14_t1_hh1_foundation', 'installee', null),
    ('20261215090000', 'chef13_l2_hero_crops_by_skin', 'installee', null),
    ('20261216090000', 'chef14_t2_premium_conversion', 'installee', null),
    ('20261221090000', 'chef10_s2b_premium_journal', 'installee', 'cfa6497d969fdb0066ff34cf391839fbd08744b06da71430f45ddf2a69745f81'),
    ('20261221120000', 'chef14_s2r1_premium_access_events_read', 'installee', 'cd0406a43404cec97dad9be919a3e742a9390f4768467fd4088b6608c9322ee1')
),
enregistre as (select version::text as version, name::text as name, statements from supabase_migrations.schema_migrations)
select controle, attendu, constate, verdict from (
  select 'A. droits du rôle courant sur l''historique' as controle, 'insert et delete' as attendu,
         current_user || ' : insert=' || has_table_privilege('supabase_migrations.schema_migrations', 'INSERT')
           || ' delete=' || has_table_privilege('supabase_migrations.schema_migrations', 'DELETE') as constate,
         case when has_table_privilege('supabase_migrations.schema_migrations', 'INSERT')
               and has_table_privilege('supabase_migrations.schema_migrations', 'DELETE') then 'OK' else 'ECHEC' end as verdict
  union all
  select 'D. info : versions dont le nom enregistré diffère du dépôt', 'information',
         (select count(*)::text from enregistre e join attendu a using (version)
           where e.name is not null and e.name <> a.nom)
           || ' (sans nom : ' || (select count(*) from enregistre where name is null) || ')', 'INFO'
  union all
  select 'D. info : versions enregistrées sans texte (statements vide)', 'information',
         (select count(*)::text from enregistre where statements is null or cardinality(statements) = 0), 'INFO'
  union all
  select 'E. info : hommages complets | gratuits', 'information',
         (select count(*) filter (where access_level = 'complet') || '|' || count(*) filter (where access_level = 'avis') from public.memorials), 'INFO'
  union all
  select 'E. info : clés historiques (disponibles|consommées)', 'information',
         (select count(*) filter (where status = 'available') || '|' || count(*) filter (where status = 'redeemed') from public.entitlements), 'INFO'
  union all
  select 'E. info : attributions Premium (access.upgraded)', 'information',
         (select count(*)::text from public.memorial_access_events where event = 'access.upgraded'), 'INFO'
  union all
  select 'E. info : incidents commerce (nombre)', 'information',
         (select count(*)::text from public.commerce_incidents), 'INFO'
  union all
  select 'E. info : avis_snapshot_keys (réglage de l''offre gratuite)', 'information',
         (select coalesce(array_to_string(avis_snapshot_keys, ','), '(vide)') from public.memorial_access_settings limit 1), 'INFO'
  union all
  select 'A. version ' || a.version || ' ' || a.nom as controle, a.statut as attendu,
         case when e.version is null then 'absente' else 'installee' end as constate,
         case when (a.statut = 'installee') = (e.version is not null) then 'OK' else 'ECHEC' end as verdict
    from attendu a left join enregistre e using (version)
  union all
  select 'A. version inconnue du dépôt ' || e.version, 'aucune', 'installee', 'ECHEC'
    from enregistre e where e.version not in (select version from attendu)
  union all
  select 'B. texte enregistré ' || a.version, 'empreinte du fichier GitHub',
         coalesce(encode(sha256(convert_to(h.statements[1], 'UTF8')), 'hex'), 'absente'),
         case when encode(sha256(convert_to(h.statements[1], 'UTF8')), 'hex') = a.empreinte then 'OK' else 'ECHEC' end
    from attendu a join supabase_migrations.schema_migrations h using (version)
   where a.empreinte is not null
  union all
  select 'A. nombre de versions', '92', (select count(*)::text from enregistre),
         case when (select count(*) from enregistre) = 92 then 'OK' else 'ECHEC' end
  union all
  select 'A. colonnes de l''historique', 'version text, name text, statements text[]',
         (select string_agg(column_name || ' ' || data_type, ', ' order by column_name)
            from information_schema.columns
           where table_schema = 'supabase_migrations' and table_name = 'schema_migrations'
             and column_name in ('version', 'name', 'statements')),
         case when (select count(*) from information_schema.columns
                     where table_schema = 'supabase_migrations' and table_name = 'schema_migrations'
                       and ((column_name = 'version' and data_type = 'text')
                         or (column_name = 'name' and data_type = 'text')
                         or (column_name = 'statements' and data_type = 'ARRAY'))) = 3
              then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'colonne public.entitlements.consumption_operation_id', 'present',
         case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'entitlements' and column_name = 'consumption_operation_id') then 'present' else 'absent' end,
         case when (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'entitlements' and column_name = 'consumption_operation_id')) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'colonne heritage_hh1.consumptions.journal_operation', 'present',
         case when exists (select 1 from information_schema.columns where table_schema = 'heritage_hh1' and table_name = 'consumptions' and column_name = 'journal_operation') then 'present' else 'absent' end,
         case when (exists (select 1 from information_schema.columns where table_schema = 'heritage_hh1' and table_name = 'consumptions' and column_name = 'journal_operation')) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'colonne public.memorial_access_events.recovery_incident', 'present',
         case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memorial_access_events' and column_name = 'recovery_incident') then 'present' else 'absent' end,
         case when (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memorial_access_events' and column_name = 'recovery_incident')) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'déclencheur entitlements_guard_journal_operation', 'present',
         case when exists (select 1 from pg_trigger where tgname = 'entitlements_guard_journal_operation') then 'present' else 'absent' end,
         case when (exists (select 1 from pg_trigger where tgname = 'entitlements_guard_journal_operation')) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'fonction public.consume_activation_key_v2(uuid,uuid,text,uuid,text,uuid,text,text,text,timestamptz,uuid)', 'present',
         case when to_regprocedure('public.consume_activation_key_v2(uuid,uuid,text,uuid,text,uuid,text,text,text,timestamp with time zone,uuid)') is not null then 'present' else 'absent' end,
         case when (to_regprocedure('public.consume_activation_key_v2(uuid,uuid,text,uuid,text,uuid,text,text,text,timestamp with time zone,uuid)') is not null) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'fonction public.replay_premium_grant_v1(uuid,uuid,text,text,timestamptz,uuid)', 'present',
         case when to_regprocedure('public.replay_premium_grant_v1(uuid,uuid,text,text,timestamp with time zone,uuid)') is not null then 'present' else 'absent' end,
         case when (to_regprocedure('public.replay_premium_grant_v1(uuid,uuid,text,text,timestamp with time zone,uuid)') is not null) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'fonction public.restore_premium_term_v1(uuid,timestamptz,timestamptz,timestamptz,uuid)', 'present',
         case when to_regprocedure('public.restore_premium_term_v1(uuid,timestamp with time zone,timestamp with time zone,timestamp with time zone,uuid)') is not null then 'present' else 'absent' end,
         case when (to_regprocedure('public.restore_premium_term_v1(uuid,timestamp with time zone,timestamp with time zone,timestamp with time zone,uuid)') is not null) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'fonction public.open_premium_journal_anomaly_v1(text,text,uuid)', 'present',
         case when to_regprocedure('public.open_premium_journal_anomaly_v1(text,text,uuid)') is not null then 'present' else 'absent' end,
         case when (to_regprocedure('public.open_premium_journal_anomaly_v1(text,text,uuid)') is not null) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'fonction public.list_premium_access_events_v1(timestamptz,timestamptz,uuid,integer)', 'present',
         case when to_regprocedure('public.list_premium_access_events_v1(timestamp with time zone,timestamp with time zone,uuid,integer)') is not null then 'present' else 'absent' end,
         case when (to_regprocedure('public.list_premium_access_events_v1(timestamp with time zone,timestamp with time zone,uuid,integer)') is not null) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'index public.memorial_access_events_premium_page_idx', 'present',
         case when to_regclass('public.memorial_access_events_premium_page_idx') is not null then 'present' else 'absent' end,
         case when (to_regclass('public.memorial_access_events_premium_page_idx') is not null) = true then 'OK' else 'ECHEC' end
) t
order by controle;
