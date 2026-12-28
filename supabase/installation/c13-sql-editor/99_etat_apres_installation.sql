-- =====================================================================
-- HERITAGE HOMMAGE — ÉTAT APRÈS INSTALLATION (LECTURE SEULE)
-- =====================================================================
-- Ne modifie RIEN : une seule requête SELECT. Ne lit aucune donnée de
-- famille : seulement des numéros de version, des comptages et le catalogue.
-- Attendu : uniquement des lignes OK (après les 5 étapes).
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
    ('20261221090000', 'chef10_s2b_premium_journal', 'installee', null),
    ('20261221120000', 'chef14_s2r1_premium_access_events_read', 'installee', null),
    ('20261225090000', 'chef12_admin_notifications', 'installee', null),
    ('20261225100000', 'chef12_technical_watch', 'installee', null),
    ('20261225110000', 'chef12_premium_gifts', 'installee', null),
    ('20261225120000', 'chef12_gifts_s2', 'installee', null),
    ('20261226090000', 'chef10_s2_recovery_guard', 'installee', null),
    ('20261226120000', 'chef13_b02_artistic_identity', 'installee', 'b2c5fdd5249675817274a950807a2485b6d50d882a1a14ab9a50604ff6b588b4'),
    ('20261226130000', 'chef13_ux_h_artistic_confirmation', 'installee', '5854a97c140ef6cf5ab8d8f201b31a7ea16bb6ccf69a581583c442ec385cf92e'),
    ('20261226140000', 'chef13_b06_life_story_limit', 'installee', '9cdee91bd04cdc549aa884f55530d48b2c6822e2e7961ef05a4805c941684a2d'),
    ('20261227090000', 'chef13_b10_cultural_gestures', 'installee', '92edad7a60b38b18c4b9d616165b56b778d20674b6b068f080b53e192c18a97f'),
    ('20261228090000', 'chef14_conflict_code', 'installee', 'aefb14853314705db28fd93e3a34e555f9f714ed4177252e428ae0e0ed0a7670')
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
  select 'E. info : hommages par collection et statut', 'information',
         (select coalesce(string_agg(k || '=' || n, ', ' order by k), 'aucun') from (select skin_id || '/' || status k, count(*) n from public.memorials group by 1) x), 'INFO'
  union all
  select 'E. info : copies publiées (nombre)', 'information',
         (select count(*)::text from public.memorial_published_snapshots), 'INFO'
  union all
  select 'E. info : gestes par nature', 'information',
         (select coalesce(string_agg(k || '=' || n, ', ' order by k), 'aucun') from (select kind k, count(*) n from public.symbolic_offerings group by 1) x), 'INFO'
  union all
  select 'E. info : fonctions refusant en 40001 | en HA409 | empreinte des corps (dépôt, avant : 19|0|1cec1183 ; après : 0|22|ca8d35f1)', 'information',
         (select count(*) filter (where prosrc like '%40001%') || '|' || count(*) filter (where prosrc like '%HA409%') || '|' || left(md5(string_agg(proname || md5(prosrc), ',' order by proname collate "C") filter (where proname <> 'commit_memorial_artistic_confirmation_v1')), 8) from pg_proc where pronamespace = 'public'::regnamespace and (prosrc like '%40001%' or prosrc like '%HA409%')), 'INFO'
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
  select 'A. nombre de versions', '102', (select count(*)::text from enregistre),
         case when (select count(*) from enregistre) = 102 then 'OK' else 'ECHEC' end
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
  select 'C. objet ' || 'colonne public.memorials.artistic_universe', 'present',
         case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memorials' and column_name = 'artistic_universe') then 'present' else 'absent' end,
         case when (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memorials' and column_name = 'artistic_universe')) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'colonne public.memorial_published_snapshots.artistic_universe', 'present',
         case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memorial_published_snapshots' and column_name = 'artistic_universe') then 'present' else 'absent' end,
         case when (exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memorial_published_snapshots' and column_name = 'artistic_universe')) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'fonction public.commit_memorial_artistic_identity_v1', 'present',
         case when exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'commit_memorial_artistic_identity_v1') then 'present' else 'absent' end,
         case when (exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'commit_memorial_artistic_identity_v1')) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'fonction public.commit_memorial_publication_v5', 'present',
         case when exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'commit_memorial_publication_v5') then 'present' else 'absent' end,
         case when (exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'commit_memorial_publication_v5')) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'fonction public.commit_memorial_artistic_confirmation_v1', 'present',
         case when exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'commit_memorial_artistic_confirmation_v1') then 'present' else 'absent' end,
         case when (exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'commit_memorial_artistic_confirmation_v1')) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'déclencheur memorial_drafts_zz_guard_life_story_length', 'present',
         case when exists (select 1 from pg_trigger where tgname = 'memorial_drafts_zz_guard_life_story_length') then 'present' else 'absent' end,
         case when (exists (select 1 from pg_trigger where tgname = 'memorial_drafts_zz_guard_life_story_length')) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'fonction public.symbolic_gesture_offered_v1(text,text)', 'present',
         case when to_regprocedure('public.symbolic_gesture_offered_v1(text,text)') is not null then 'present' else 'absent' end,
         case when (to_regprocedure('public.symbolic_gesture_offered_v1(text,text)') is not null) = true then 'OK' else 'ECHEC' end
  union all
  select 'C. objet ' || 'conflit annoncé en HA409 public.commit_memorial_draft_edit_v1', 'present',
         case when exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'commit_memorial_draft_edit_v1' and prosrc like '%HA409%') then 'present' else 'absent' end,
         case when (exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'commit_memorial_draft_edit_v1' and prosrc like '%HA409%')) = true then 'OK' else 'ECHEC' end
) t
order by controle;
