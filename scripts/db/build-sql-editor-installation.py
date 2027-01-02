#!/usr/bin/env python3
"""HERITAGE HOMMAGE — M8-DB-02 : génère les blocs d'installation « SQL Editor ».

Pour chacune des cinq migrations Lot 2 + M8, produit un fichier à coller tel quel
dans le SQL Editor Supabase (aucune CLI) :

  * UNE seule instruction DO (donc tout ou rien, quel que soit le mode d'envoi
    de l'éditeur) qui :
      1. décode le texte de la migration, embarqué en base64 (ASCII pur :
         insensible aux fins de ligne CRLF, aux espaces, à l'indentation, à la
         normalisation Unicode et au retrait des commentaires « -- » que
         peuvent appliquer le presse-papiers ou l'éditeur — cause de l'arrêt
         M8-DB-02 1/5), puis vérifie son empreinte SHA-256 : le texte exécuté
         est le fichier GitHub à l'octet près, sinon STOP et rien n'est
         modifié ;
      2. vérifie la table d'historique, l'ordre (version précédente, nombre
         de lignes) et l'absence de double application ;
      3. vérifie qu'aucun objet de la migration n'existe déjà ;
      4. exécute le texte du fichier, à l'octet près, privé de ses seules
         lignes `begin;` / `commit;` (la transaction est celle du DO) ;
      5. inscrit la version dans supabase_migrations.schema_migrations
         (version, name, statements = texte exact du fichier) ;
  * puis un SELECT en lecture seule qui affiche le verdict.

Produit aussi les blocs de retour arrière (même principe, ordre inverse) et les
deux contrôles d'état en lecture seule (avant / après).

VID-10 : deux lots, chacun dans son dossier et avec son point de départ :
  * m8  : supabase/installation/m8-sql-editor/  (Lot 2 + M8, cinq étapes) ;
  * vid : supabase/installation/vid-sql-editor/ (VID-07, VID-08, VID-09).
Chaque lot ne considère que les migrations jusqu'à sa dernière étape : un
lot plus récent ne périme jamais les fichiers d'un lot plus ancien.

S2 (intégration) : lot s2, journal Premium (S2-B Codex puis S2-R1), SANS bloc de
retour arrière : le retour arrière S2 garde le schéma (docs/s2-journal-premium.md §6).

Administration V1 (Chef 12) : lot v1, notifications, surveillance et cadeaux.
Finalisation S2 (Chef 10) : lot s2f, garde de restauration, après le lot v1.
Univers artistiques (Chef 13) et code de conflit (Chef 14) : lot c13, cinq
migrations en UN SEUL fichier (tout ou rien), contrôles avant et après compris (`group_file`).

Usage : python3 scripts/db/build-sql-editor-installation.py [--check] [--lot m8|vid|t2|s2|v1|s2f|c13|mus|cor|inf]
  --check : n'écrit rien, échoue si les fichiers générés ne sont pas à jour.
  --lot   : un seul lot (par défaut : tous).
"""
import base64
import hashlib
import pathlib
import sys
import textwrap

ROOT = pathlib.Path(__file__).resolve().parents[2]
MIG = ROOT / "supabase" / "migrations"
RB = ROOT / "supabase" / "rollbacks"
VER = ROOT / "supabase" / "verifications"
OUT = ROOT / "supabase" / "installation" / "m8-sql-editor"   # remplacé par select_lot()

PROD = "nudqzbdfnjzlnyffllgs"
OLD = "pbgzyyqdbdrhgnkzmxyn"
HISTORY = "supabase_migrations.schema_migrations"
TXN_LINE = r"^(begin|commit);[ \t]*$"

# (version, nom, sentinelles "absent" avant installation, prérequis présents)
M8_STEPS = [
    ("20261116120000", "lot2_offering_signature",
     [("colonne", "public.symbolic_offerings.signature",
       "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'symbolic_offerings' and column_name = 'signature')"),
      ("fonction", "public.sign_symbolic_offering_v1(text,uuid,text)",
       "to_regprocedure('public.sign_symbolic_offering_v1(text,uuid,text)') is not null")],
     [("fonction", "public.record_symbolic_offering_v1(text,text,uuid)",
       "to_regprocedure('public.record_symbolic_offering_v1(text,text,uuid)') is not null"),
      ("fonction QG 017", "public.owner_free_publication_status_v1(uuid)",
       "to_regprocedure('public.owner_free_publication_status_v1(uuid)') is not null")]),
    ("20261119090000", "m8_e1_contributions",
     [("colonne", "public.messages.status",
       "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'messages' and column_name = 'status')"),
      ("table", "public.contribution_settings",
       "to_regclass('public.contribution_settings') is not null"),
      ("fonction", "public.submit_contribution_v1(text,text,text,text,uuid)",
       "to_regprocedure('public.submit_contribution_v1(text,text,text,text,uuid)') is not null")],
     [("fonction Lot 2", "public.sign_symbolic_offering_v1(text,uuid,text)",
       "to_regprocedure('public.sign_symbolic_offering_v1(text,uuid,text)') is not null"),
      ("fonction QG 017", "public.owner_free_storage_bytes_v1(uuid)",
       "to_regprocedure('public.owner_free_storage_bytes_v1(uuid)') is not null")]),
    ("20261120090000", "m8_e2_owner_contribution_settings",
     [("fonction", "public.read_owner_contribution_settings_v1(uuid,uuid)",
       "to_regprocedure('public.read_owner_contribution_settings_v1(uuid,uuid)') is not null")],
     [("fonction E1", "public.submit_contribution_v1(text,text,text,text,uuid)",
       "to_regprocedure('public.submit_contribution_v1(text,text,text,text,uuid)') is not null")]),
    ("20261121090000", "m8_e3_public_contributions_overview",
     [("fonction", "public.read_public_contributions_overview_v1(text)",
       "to_regprocedure('public.read_public_contributions_overview_v1(text)') is not null")],
     [("fonction E2", "public.read_owner_contribution_settings_v1(uuid,uuid)",
       "to_regprocedure('public.read_owner_contribution_settings_v1(uuid,uuid)') is not null")]),
    ("20261122090000", "m8_e4_public_contributions_reads",
     [("fonction", "public.read_public_contributions_v2(text,integer,timestamptz,uuid,text[])",
       "to_regprocedure('public.read_public_contributions_v2(text,integer,timestamp with time zone,uuid,text[])') is not null"),
      ("fonction", "public.read_public_contributions_by_ids_v1(text,uuid[])",
       "to_regprocedure('public.read_public_contributions_by_ids_v1(text,uuid[])') is not null")],
     [("fonction E3", "public.read_public_contributions_overview_v1(text)",
       "to_regprocedure('public.read_public_contributions_overview_v1(text)') is not null")]),
]

# VID-10 — rubrique vidéo. Point de départ attendu : le lot M8 installé
# (49 versions, dernière 20261122090000). Si la production diffère, le
# fichier 00 le montre et chaque étape s'arrête d'elle-même (STOP ordre).
VID_STEPS = [
    ("20261125090000", "vid07_memorial_videos",
     [("table", "public.memorial_videos",
       "to_regclass('public.memorial_videos') is not null"),
      ("table", "public.memorial_video_events",
       "to_regclass('public.memorial_video_events') is not null"),
      ("fonction", "public.reserve_memorial_video_upload_v1(uuid,uuid,text,integer)",
       "to_regprocedure('public.reserve_memorial_video_upload_v1(uuid,uuid,text,integer)') is not null")],
     [("fonction M8-E4", "public.read_public_contributions_by_ids_v1(text,uuid[])",
       "to_regprocedure('public.read_public_contributions_by_ids_v1(text,uuid[])') is not null"),
      ("fonction", "public.memorial_publicly_visible_v1(uuid,timestamptz)",
       "to_regprocedure('public.memorial_publicly_visible_v1(uuid,timestamp with time zone)') is not null"),
      ("fonction", "public.current_owner_id()",
       "to_regprocedure('public.current_owner_id()') is not null"),
      ("colonne", "public.memorials.access_level",
       "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memorials' and column_name = 'access_level')")]),
    ("20261125100000", "vid08_video_publication_reconcile",
     [("colonne", "public.memorial_videos.ready_at",
       "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memorial_videos' and column_name = 'ready_at')"),
      ("fonction", "public.claim_memorial_videos_for_reconcile_v1(uuid,timestamptz,integer,integer)",
       "to_regprocedure('public.claim_memorial_videos_for_reconcile_v1(uuid,timestamp with time zone,integer,integer)') is not null")],
     [("table VID-07", "public.memorial_videos",
       "to_regclass('public.memorial_videos') is not null")]),
    ("20261126090000", "vid09_published_replacement",
     [("fonction", "public.release_superseded_memorial_videos_v1(uuid,integer)",
       "to_regprocedure('public.release_superseded_memorial_videos_v1(uuid,integer)') is not null")],
     [("colonne VID-08", "public.memorial_videos.ready_at",
       "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memorial_videos' and column_name = 'ready_at')")]),
]

# Chef 14, 14-T2 — conversion Premium commune. Point de départ attendu : les
# 89 versions du dépôt (dernière 20261215090000, 13-L2 ; T1 HH1 compris). Si
# la production diffère, le fichier 00 le montre et l'étape s'arrête d'elle-même.
T2_STEPS = [
    ("20261216090000", "chef14_t2_premium_conversion",
     [("table", "heritage_hh1.consumptions",
       "to_regclass('heritage_hh1.consumptions') is not null"),
      ("fonction", "public.premium_conversion_core_v1(uuid,uuid,text,text,timestamptz)",
       "to_regprocedure('public.premium_conversion_core_v1(uuid,uuid,text,text,timestamptz)') is not null"),
      ("colonne", "public.memorials.conversion_kept_private_at",
       "exists (select 1 from pg_attribute where attrelid = 'public.memorials'::regclass"
       " and attname = 'conversion_kept_private_at' and not attisdropped)"),
      ("index", "heritage_hh1.hh1_pending_redeem_memorial",
       "to_regclass('heritage_hh1.hh1_pending_redeem_memorial') is not null"),
      ("fonction", "public.convert_memorial_with_activation_key_v1(uuid,uuid,uuid,text,uuid)",
       "to_regprocedure('public.convert_memorial_with_activation_key_v1(uuid,uuid,uuid,text,uuid)') is not null"),
      ("déclencheur", "memorials_t2_conversion_continuity",
       "exists (select 1 from pg_trigger where tgname = 'memorials_t2_conversion_continuity')")],
     [("table T1", "heritage_hh1.rights",
       "to_regclass('heritage_hh1.rights') is not null"),
      ("fonction T1", "heritage_hh1.project(uuid,integer,text,boolean,timestamptz,timestamptz)",
       "to_regprocedure('heritage_hh1.project(uuid,integer,text,boolean,timestamptz,timestamptz)') is not null"),
      ("fonction 11-B", "public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)",
       "to_regprocedure('public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)') is not null"),
      ("fonction 11-C", "public.lock_entitlement_memorial_for_deletion_v1(uuid)",
       "to_regprocedure('public.lock_entitlement_memorial_for_deletion_v1(uuid)') is not null"),
      ("fonction M1-A", "public.upgrade_memorial_access_v1(uuid,uuid,text,text)",
       "to_regprocedure('public.upgrade_memorial_access_v1(uuid,uuid,text,text)') is not null")]),
]

# S2 — journal Premium indépendant : S2-B (Chef 10, Codex) puis S2-R1 (Chef 14).
# Point de départ attendu : les 90 versions du dépôt (dernière 20261216090000,
# 14-T2). Aucun bloc de retour arrière : le retour arrière S2 révoque l'export
# et retire le drapeau, le schéma reste (droits et preuves conservés).
S2_STEPS = [
    ("20261221090000", "chef10_s2b_premium_journal",
     [("colonne", "public.entitlements.consumption_operation_id",
       "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'entitlements' and column_name = 'consumption_operation_id')"),
      ("colonne", "heritage_hh1.consumptions.journal_operation",
       "exists (select 1 from information_schema.columns where table_schema = 'heritage_hh1' and table_name = 'consumptions' and column_name = 'journal_operation')"),
      ("colonne", "public.memorial_access_events.recovery_incident",
       "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memorial_access_events' and column_name = 'recovery_incident')"),
      ("déclencheur", "entitlements_guard_journal_operation",
       "exists (select 1 from pg_trigger where tgname = 'entitlements_guard_journal_operation')"),
      ("fonction", "public.consume_activation_key_v2(uuid,uuid,text,uuid,text,uuid,text,text,text,timestamptz,uuid)",
       "to_regprocedure('public.consume_activation_key_v2(uuid,uuid,text,uuid,text,uuid,text,text,text,timestamp with time zone,uuid)') is not null"),
      ("fonction", "public.replay_premium_grant_v1(uuid,uuid,text,text,timestamptz,uuid)",
       "to_regprocedure('public.replay_premium_grant_v1(uuid,uuid,text,text,timestamp with time zone,uuid)') is not null"),
      ("fonction", "public.restore_premium_term_v1(uuid,timestamptz,timestamptz,timestamptz,uuid)",
       "to_regprocedure('public.restore_premium_term_v1(uuid,timestamp with time zone,timestamp with time zone,timestamp with time zone,uuid)') is not null"),
      ("fonction", "public.open_premium_journal_anomaly_v1(text,text,uuid)",
       "to_regprocedure('public.open_premium_journal_anomaly_v1(text,text,uuid)') is not null")],
     [("table T2", "heritage_hh1.consumptions",
       "to_regclass('heritage_hh1.consumptions') is not null"),
      ("fonction T2", "public.premium_conversion_core_v1(uuid,uuid,text,text,timestamptz)",
       "to_regprocedure('public.premium_conversion_core_v1(uuid,uuid,text,text,timestamp with time zone)') is not null"),
      ("fonction", "public.set_memorial_complete_term_v1()",
       "to_regprocedure('public.set_memorial_complete_term_v1()') is not null"),
      ("fonction", "public.commerce_payment_incompatibility_v1(uuid)",
       "to_regprocedure('public.commerce_payment_incompatibility_v1(uuid)') is not null"),
      ("fonction", "public.commerce_open_incident_v2(text,text,text,uuid,uuid,text,uuid)",
       "to_regprocedure('public.commerce_open_incident_v2(text,text,text,uuid,uuid,text,uuid)') is not null")]),
    ("20261221120000", "chef14_s2r1_premium_access_events_read",
     [("fonction", "public.list_premium_access_events_v1(timestamptz,timestamptz,uuid,integer)",
       "to_regprocedure('public.list_premium_access_events_v1(timestamp with time zone,timestamp with time zone,uuid,integer)') is not null"),
      ("index", "public.memorial_access_events_premium_page_idx",
       "to_regclass('public.memorial_access_events_premium_page_idx') is not null")],
     [("fonction S2-B", "public.read_premium_access_event_v1(text,text)",
       "to_regprocedure('public.read_premium_access_event_v1(text,text)') is not null")]),
]

# Administration V1 (Chef 12) : notifications, surveillance, cadeaux Premium.
# Point de départ attendu : 92 versions (dernière 20261221120000, S2-R1).
V1_STEPS = [
    ("20261225090000", "chef12_admin_notifications",
     [("table", "public.admin_notification_settings", "to_regclass('public.admin_notification_settings') is not null"),
      ("fonction", "public.admin_notifications_read_v1", "exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'admin_notifications_read_v1')")],
     [("table T2", "heritage_hh1.consumptions", "to_regclass('heritage_hh1.consumptions') is not null"),
      ("table", "public.commerce_orders", "to_regclass('public.commerce_orders') is not null")]),
    ("20261225100000", "chef12_technical_watch",
     [("fonction", "public.technical_watch_read_v1()", "to_regprocedure('public.technical_watch_read_v1()') is not null")],
     [("fonction", "public.admin_notifications_read_v1", "exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'admin_notifications_read_v1')")]),
    ("20261225110000", "chef12_premium_gifts",
     [("fonction", "public.admin_right_is_managed_v1(uuid)", "to_regprocedure('public.admin_right_is_managed_v1(uuid)') is not null")],
     [("fonction S2-B", "public.read_entitlement_journal_state_v1(uuid)", "to_regprocedure('public.read_entitlement_journal_state_v1(uuid)') is not null")]),
    ("20261225120000", "chef12_gifts_s2",
     [("fonction", "heritage_hh1.writes_open(text)", "to_regprocedure('heritage_hh1.writes_open(text)') is not null"),
      ("fonction", "heritage_hh1.require_open_recovery(uuid)", "to_regprocedure('heritage_hh1.require_open_recovery(uuid)') is not null"),
      ("fonction", "public.read_gift_issue_v1(uuid)", "to_regprocedure('public.read_gift_issue_v1(uuid)') is not null")],
     [("fonction", "public.admin_gifts_read_v1(integer,integer)", "to_regprocedure('public.admin_gifts_read_v1(integer,integer)') is not null"),
      ("table Chef 11", "public.memorial_deletion_recovery_replays", "to_regclass('public.memorial_deletion_recovery_replays') is not null")]),
]

# Finalisation S2 (Chef 10) : les trois fonctions historiques du journal exigent
# un incident prouvé. Point de départ attendu : 96 versions (lot v1 installé).
def _garde(name: str) -> str:
    return ("exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace"
            f" and proname = '{name}' and prosrc like '%heritage_hh1.require_open_recovery(p_recovery_incident)%')")


S2F_STEPS = [
    ("20261226090000", "chef10_s2_recovery_guard",
     [("garde de restauration", f"public.{name}", _garde(name))
      for name in ("consume_activation_key_v2", "replay_premium_grant_v1", "restore_premium_term_v1")],
     [("fonction", "heritage_hh1.require_open_recovery(uuid)", "to_regprocedure('heritage_hh1.require_open_recovery(uuid)') is not null"),
      ("fonction S2-B", "public.restore_premium_term_v1(uuid,timestamptz,timestamptz,timestamptz,uuid)",
       "to_regprocedure('public.restore_premium_term_v1(uuid,timestamp with time zone,timestamp with time zone,timestamp with time zone,uuid)') is not null")]),
]

# QG-QUAL-01 (Chef 14) — univers artistiques du Chef 13 : 13-B.02, UX-H, 13-B.06,
# 13-B.10, puis le code de conflit des écritures. Point de départ attendu : 97 versions (lot s2f installé). Le nom donné
# en quatrième position est celui de ses contrôles dans supabase/verifications/.
C13_STEPS = [
    ("20261226120000", "chef13_b02_artistic_identity",
     [("colonne", "public.memorials.artistic_universe",
       "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memorials' and column_name = 'artistic_universe')"),
      ("colonne", "public.memorial_published_snapshots.artistic_universe",
       "exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'memorial_published_snapshots' and column_name = 'artistic_universe')"),
      ("fonction", "public.commit_memorial_artistic_identity_v1",
       "exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'commit_memorial_artistic_identity_v1')"),
      ("fonction", "public.commit_memorial_publication_v5",
       "exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'commit_memorial_publication_v5')")],
     [], "chef13_b02"),
    ("20261226130000", "chef13_ux_h_artistic_confirmation",
     [("fonction", "public.commit_memorial_artistic_confirmation_v1",
       "exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'commit_memorial_artistic_confirmation_v1')")],
     [], "chef13_ux_h"),
    ("20261226140000", "chef13_b06_life_story_limit",
     [("déclencheur", "memorial_drafts_zz_guard_life_story_length",
       "exists (select 1 from pg_trigger where tgname = 'memorial_drafts_zz_guard_life_story_length')")],
     [], "chef13_b06"),
    ("20261227090000", "chef13_b10_cultural_gestures",
     [("fonction", "public.symbolic_gesture_offered_v1(text,text)",
       "to_regprocedure('public.symbolic_gesture_offered_v1(text,text)') is not null")],
     [], "chef13_b10"),
    ("20261228090000", "chef14_conflict_code",
     [("conflit annoncé en HA409", "public.commit_memorial_draft_edit_v1",
       "exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'commit_memorial_draft_edit_v1' and prosrc like '%HA409%')")],
     [], "chef14_conflits"),
]

# 07-MUSIQUE (Chef 07) — la chanson de sa vie. Point de départ : TOUTES les migrations
# du dépôt antérieures à la première étape (104 au 1er janvier 2027 ; 106 si INFLUENCE-01
# est intégrée avant). Un seul préflight avant les deux migrations, un seul postflight après.
MUS_STEPS = [
    ("20270101090000", "chef07_music",
     [("table", "public.memorial_music", "to_regclass('public.memorial_music') is not null"),
      ("table", "public.memorial_music_limits", "to_regclass('public.memorial_music_limits') is not null"),
      ("fonction", "public.issue_public_memorial_music_v1(text)", "to_regprocedure('public.issue_public_memorial_music_v1(text)') is not null")],
     [], ("chef07_music", None)),
    ("20270101100000", "chef07_music_notifications",
     [("marque « lue »", "admin_notification_reads, musique",
       "exists (select 1 from pg_constraint where conrelid = 'public.admin_notification_reads'::regclass"
       " and conname = 'admin_notification_reads_notification_id_check' and pg_get_constraintdef(oid) like '%music%')")],
     [], (None, "chef07_music")),
]

# COR-02/07 (Chef 15) — envois et brouillons bornés, demandes de connexion comptées.
# Point de départ : TOUTES les migrations du dépôt antérieures à la première étape
# (106 au 1er janvier 2027, musique comprise ; 108 si INFLUENCE-01 est intégrée avant).
COR_STEPS = [
    ("20270102090000", "cor02_bounded_uploads_and_drafts",
     [("déclencheur", "media_guard_pending_uploads", "exists (select 1 from pg_trigger where tgname = 'media_guard_pending_uploads')"),
      ("déclencheur", "memorial_drafts_zz_guard_size", "exists (select 1 from pg_trigger where tgname = 'memorial_drafts_zz_guard_size')")],
     [], "cor02"),
    ("20270102100000", "cor07_auth_request_limits",
     [("fonction", "public.take_auth_request_v1(text,text,text)", "to_regprocedure('public.take_auth_request_v1(text,text,text)') is not null")],
     [], "cor07"),
]

# INFLUENCE-01 (Chef 10) — programme de partenariats, livré fermé. Point de départ : TOUTES
# les migrations du dépôt antérieures à la première étape (108 au 2 janvier 2027). Un seul
# préflight avant les deux migrations, un seul postflight après.
INF_STEPS = [
    ("20270103090000", "chef10_influence01_partner_tables",
     [("table", "public.partners", "to_regclass('public.partners') is not null"),
      ("table", "public.partner_sales", "to_regclass('public.partner_sales') is not null"),
      ("table", "public.partner_payout_clearances", "to_regclass('public.partner_payout_clearances') is not null")],
     [], ("influence01", None)),
    ("20270103100000", "chef10_influence01_partner_functions",
     [("fonction", "public.begin_checkout_order_v3", "exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'begin_checkout_order_v3')"),
      ("déclencheur", "commerce_orders_partner_sync", "exists (select 1 from pg_trigger where tgname = 'commerce_orders_partner_sync')")],
     [], (None, "influence01")),
]

LOTS = {
    "m8": {"steps": M8_STEPS, "previous": "20261116100000", "base_count": 44, "folder": "m8-sql-editor"},
    "vid": {"steps": VID_STEPS, "previous": "20261122090000", "base_count": 49, "folder": "vid-sql-editor"},
    "t2": {"steps": T2_STEPS, "previous": "20261215090000", "base_count": 89, "folder": "t2-sql-editor"},
    "s2": {"steps": S2_STEPS, "previous": "20261216090000", "base_count": 90, "folder": "s2-sql-editor",
           "rollback": False},
    "v1": {"steps": V1_STEPS, "previous": "20261221120000", "base_count": 92, "folder": "v1-sql-editor"},
    "s2f": {"steps": S2F_STEPS, "previous": "20261225120000", "base_count": 96, "folder": "s2-final-sql-editor"},
    "c13": {"steps": C13_STEPS, "previous": "20261226090000", "base_count": 97, "folder": "c13-sql-editor",
            "grouped": True},
    "mus": {"steps": MUS_STEPS, "previous": None, "base_count": None, "folder": "musique-sql-editor", "grouped": True},
    "cor": {"steps": COR_STEPS, "previous": None, "base_count": None, "folder": "cor-sql-editor", "grouped": True},
    "inf": {"steps": INF_STEPS, "previous": None, "base_count": None, "folder": "influence01-sql-editor", "grouped": True,
            "kept": ["commerce_orders", "commerce_payments", "commerce_financial_objects", "commerce_ledger_entries",
                     "commerce_authorized_promotions", "memorial_access_events", "memorial_music"]},
}
LOT = "m8"
STEPS = M8_STEPS
PREVIOUS = "20261116100000"          # dernière version enregistrée en production (QG, M8-DB-02)
BASE_COUNT = 44                       # versions enregistrées avant l'étape 1
WORDS = {1: "UNE", 2: "DEUX", 3: "TROIS", 4: "QUATRE", 5: "CINQ"}


def select_lot(name: str) -> None:
    global LOT, STEPS, PREVIOUS, BASE_COUNT, OUT
    lot = LOTS[name]
    LOT, STEPS, PREVIOUS, BASE_COUNT = name, lot["steps"], lot["previous"], lot["base_count"]
    if PREVIOUS is None:
        before = sorted(p.name[:14] for p in MIG.glob("*.sql") if p.name[:14] < STEPS[0][0])
        PREVIOUS, BASE_COUNT = before[-1], len(before)
    OUT = ROOT / "supabase" / "installation" / lot["folder"]


def step_total() -> int:
    return len(STEPS)


def lot_migration_files() -> list[str]:
    """Les migrations du dépôt jusqu'à la dernière étape du lot (jamais au-delà)."""
    last = STEPS[-1][0]
    return sorted(p.name for p in MIG.glob("*.sql") if p.name[:14] <= last)


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def lit(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def source_block(tag: str, text: str) -> str:
    assert f"${tag}$" not in text, tag
    return f"${tag}${text}${tag}$"


def b64_literal(text: str) -> str:
    """Littéral SQL ASCII : base64 du texte UTF-8, par lignes de 76 caractères.

    decode(..., 'base64') ignore les fins de ligne, \\r, espaces et tabulations :
    le littéral survit à tout transport qui ne touche qu'aux blancs, et toute
    autre altération fait échouer le décodage ou l'empreinte (STOP).
    """
    b64 = base64.b64encode(text.encode("utf-8")).decode("ascii")
    return "'\n" + "\n".join(textwrap.wrap(b64, 76)) + "\n'"


def decode_block(version: str, what: str) -> str:
    return (
        "  -- 1. Décodage du texte (base64, ASCII pur), puis contrôle de son empreinte.\n"
        "  begin\n"
        "    c_source := convert_from(decode(c_payload, 'base64'), 'UTF8');\n"
        "  exception when others then\n"
        f"    raise exception 'STOP [{version}] : texte {what} illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.';\n"
        "  end;\n")


def header(title: str, lines: list[str]) -> str:
    body = "\n".join(f"-- {l}" if l else "--" for l in lines)
    return (
        "-- =====================================================================\n"
        f"-- HERITAGE HOMMAGE — {title}\n"
        "-- =====================================================================\n"
        f"{body}\n"
        "-- =====================================================================\n"
    )


COMMON = [
    f"Cible UNIQUE : {PROD} (HERITAGE HOMMAGE - PRODUCTION).",
    f"INTERDIT : {OLD} (projet historique « heritage hommage »).",
    "AVANT de coller : l'adresse du navigateur doit contenir",
    f"  supabase.com/dashboard/project/{PROD}/ . La référence prévaut sur le nom.",
    "Coller TOUT le fichier dans une requête vide du SQL Editor, sans rien",
    "sélectionner, puis « Run ». Une fenêtre peut avertir d'opérations",
    "destructives (drop, revoke) : c'est attendu pour ce fichier.",
    "Fichier généré par scripts/db/build-sql-editor-installation.py :",
    "NE PAS MODIFIER À LA MAIN.",
]


def install_file(n: int) -> str:
    version, name, absent, present = STEPS[n - 1][:4]
    fname = f"{version}_{name}.sql"
    text = (MIG / fname).read_text(encoding="utf-8")
    txn_lines = sum(1 for l in text.split("\n") if l.rstrip(" \t") in ("begin;", "commit;"))
    previous = PREVIOUS if n == 1 else STEPS[n - 2][0]
    before = BASE_COUNT + n - 1
    checks = []
    for kind, label, cond in present:
        checks.append(
            f"  if not ({cond}) then\n"
            f"    raise exception 'STOP [{version}] : prérequis absent ({kind} {label}). Rien n''a été modifié.';\n"
            f"  end if;")
    for kind, label, cond in absent:
        checks.append(
            f"  if {cond} then\n"
            f"    raise exception 'STOP [{version}] : {kind} {label} existe déjà alors que la version n''est pas enregistrée. Rien n''a été modifié ; prévenir le QG.';\n"
            f"  end if;")
    h = header(
        f"INSTALLATION {n}/{step_total()} — {version}_{name}",
        [f"Source : supabase/migrations/{fname}",
         f"SHA-256 du fichier : {sha(text)}",
         "",
         *COMMON,
         "",
         "Résultat attendu : une ligne « OK » (verdict). Toute erreur commençant",
         "par « STOP » ou toute autre erreur : RIEN n'a été modifié ; ne pas",
         "relancer, copier le message et prévenir le QG."])
    return f"""{h}
do $heritage_install$
declare
  c_version  constant text := {lit(version)};
  c_name     constant text := {lit(name)};
  c_previous constant text := {lit(previous)};
  c_count    constant integer := {before};
  c_sha256   constant text := {lit(sha(text))};
  c_txn      constant integer := {txn_lines};
  -- Texte exact de supabase/migrations/{fname}, encodé en base64.
  c_payload  constant text := {b64_literal(text)};
  c_source   text;
  v_lines    integer;
begin
{decode_block(version, 'de la migration')}  -- Le texte décodé est exactement le fichier de GitHub.
  if encode(sha256(convert_to(c_source, 'UTF8')), 'hex') <> c_sha256 then
    raise exception 'STOP [%] : texte de la migration altéré au copier-coller (empreinte différente). Rien n''a été modifié.', c_version;
  end if;
  select count(*) into v_lines from regexp_matches(c_source, '{TXN_LINE}', 'gn');
  if v_lines <> c_txn then
    raise exception 'STOP [%] : structure inattendue (lignes begin/commit). Rien n''a été modifié.', c_version;
  end if;

  -- 2. Historique : présent, à jour, dans l'ordre, sans double application.
  if to_regclass('{HISTORY}') is null then
    raise exception 'STOP [%] : table {HISTORY} absente. Rien n''a été modifié.', c_version;
  end if;
  if exists (select 1 from {HISTORY} where version = c_version) then
    raise exception 'STOP [%] : migration DÉJÀ INSTALLÉE (version présente dans l''historique). Rien n''a été modifié.', c_version;
  end if;
  if (select max(version) from {HISTORY}) is distinct from c_previous
     or (select count(*) from {HISTORY}) <> c_count then
    raise exception 'STOP [%] : ordre non respecté (attendu : dernière version %, % versions ; constaté : %, %). Rien n''a été modifié.',
      c_version, c_previous, c_count,
      (select max(version) from {HISTORY}), (select count(*) from {HISTORY});
  end if;

  -- 3. Prérequis présents, objets de cette migration absents.
{chr(10).join(checks)}

  -- 4. Application : le fichier lui-même, sans ses lignes begin; / commit;
  --    (la transaction est celle de ce DO : tout ou rien).
  execute regexp_replace(c_source, '{TXN_LINE}', '', 'gn');

  -- 5. Inscription dans l'historique, dans la même transaction.
  insert into {HISTORY} (version, name, statements)
  values (c_version, c_name, array[c_source]);
end
$heritage_install$;

select {lit(version)} as version,
       {lit(name)} as migration,
       (select count(*) from {HISTORY}) as versions_enregistrees,
       case when exists (select 1 from {HISTORY} h
                          where h.version = {lit(version)}
                            and encode(sha256(convert_to(h.statements[1], 'UTF8')), 'hex') = {lit(sha(text))})
             and (select count(*) from {HISTORY}) = {before + 1}
            then 'OK — étape {n}/{step_total()} installée et enregistrée'
            else 'ECHEC — prévenir le QG' end as verdict;
"""


# Tables dont chaque ligne doit rester identique pendant l'installation groupée ;
# la seule différence admise est la colonne ajoutée par 13-B.02.
KEPT_TABLES = ["owners", "entitlements", "memorials", "memorial_drafts", "memorial_published_snapshots",
               "media", "messages", "symbolic_offerings"]


def group_file() -> str:
    """Toutes les étapes du lot en UNE seule instruction DO, tout ou rien.

    Avant chaque migration, son préflight ; après elle, son postflight : une seule
    ligne qui n'est pas OK annule l'ensemble. Les lignes existantes des familles sont
    comparées avant et après, écritures suspendues le temps de l'installation.
    """
    total = step_total()
    texts = []
    kept = KEPT_TABLES + LOTS[LOT].get("kept", [])

    def check(name: str | None, kind: str) -> str:
        if name is None:
            return "select 'sans objet' as controle, '-' as attendu, '-' as constate, 'OK' as verdict;\n"
        return (VER / f"{name}_{kind}.sql").read_text(encoding="utf-8")

    for version, name, _absent, _present, ver in STEPS:
        before, after = ver if isinstance(ver, tuple) else (ver, ver)
        migration = (MIG / f"{version}_{name}.sql").read_text(encoding="utf-8")
        txn = sum(1 for l in migration.split("\n") if l.rstrip(" \t") in ("begin;", "commit;"))
        texts.append((version, name, txn, migration,
                      check(before, "preflight"), check(after, "postflight")))

    def array(values: list[str]) -> str:
        return "array[" + ", ".join(values) + "]"

    versions = array([lit(t[0]) for t in texts])
    payloads = [x for t in texts for x in t[3:6]]
    fingerprints = "\n    union all ".join(
        f"select {lit(t)} as t, count(*) as n, md5(coalesce(string_agg(md5((to_jsonb(x) - 'artistic_universe')::text), '' order by (to_jsonb(x) - 'artistic_universe')::text collate \"C\"), '')) as h from public.{t} x"
        for t in kept)
    fingerprint = f"select string_agg(t || ' ' || n || ' ' || h, ', ' order by t) from (\n              {fingerprints}) k"
    h = header(
        f"INSTALLATION GROUPÉE DES {WORDS[total]} MIGRATIONS",
        [*[line for t in texts for line in (f"{t[0]}_{t[1]}.sql", f"  SHA-256 : {sha(t[3])}")],
         "",
         *COMMON,
         "",
         "Un seul « Run », tout ou rien : chaque migration est précédée et suivie",
         "de ses contrôles, et les lignes existantes (hommages, brouillons, copies",
         "publiées, droits, médias, messages, gestes) sont comparées avant / après.",
         "",
         f"Résultat attendu : {total} lignes « OK ». Toute erreur commençant par « STOP » ou",
         "toute autre erreur : RIEN n'a été modifié ; copier le message et prévenir",
         "le QG. Seule l'erreur « un enregistrement était en cours » se relance."])
    return f"""{h}
do $heritage_install$
declare
  c_versions constant text[] := {versions};
  c_names    constant text[] := {array([lit(t[1]) for t in texts])};
  c_txn      constant integer[] := {array([str(t[2]) for t in texts])};
  c_previous constant text := {lit(PREVIOUS)};
  c_count    constant integer := {BASE_COUNT};
  -- Pour chaque migration : le fichier, son contrôle d'avant, son contrôle d'après.
  c_sha256   constant text[] := {array([lit(sha(x)) for x in payloads])};
  c_payload  constant text[] := array[{", ".join(b64_literal(x) for x in payloads)}];
  c_kept     constant text := {source_block('kept', fingerprint)};
  v_text     text[] := '{{}}';
  v_before   text;
  v_after    text;
  v_row      record;
begin
  -- 1. Chaque texte est exactement le fichier de GitHub (base64, empreinte SHA-256).
  for i in 1 .. cardinality(c_payload) loop
    begin
      v_text := v_text || convert_from(decode(c_payload[i], 'base64'), 'UTF8');
    exception when others then
      raise exception 'STOP [texte %] : illisible (copier-coller incomplet ou altéré). Rien n''a été modifié.', i;
    end;
    if encode(sha256(convert_to(v_text[i], 'UTF8')), 'hex') <> c_sha256[i] then
      raise exception 'STOP [texte %] : altéré au copier-coller (empreinte différente). Rien n''a été modifié.', i;
    end if;
  end loop;

  -- 2. Historique : présent, à jour, dans l'ordre, sans double application.
  if to_regclass('{HISTORY}') is null then
    raise exception 'STOP : table {HISTORY} absente. Rien n''a été modifié.';
  end if;
  if exists (select 1 from {HISTORY} where version = any (c_versions)) then
    raise exception 'STOP : migration DÉJÀ INSTALLÉE (version présente dans l''historique). Rien n''a été modifié.';
  end if;
  if (select max(version) from {HISTORY}) is distinct from c_previous
     or (select count(*) from {HISTORY}) <> c_count then
    raise exception 'STOP : ordre non respecté (attendu : dernière version %, % versions ; constaté : %, %). Rien n''a été modifié.',
      c_previous, c_count,
      (select max(version) from {HISTORY}), (select count(*) from {HISTORY});
  end if;

  -- 3. Écritures suspendues jusqu'à la fin (lectures permises jusqu'à la première
  --    modification), puis empreinte des lignes existantes.
  begin
    perform set_config('lock_timeout', '5s', true);
    lock table {", ".join("public." + t for t in kept)} in share row exclusive mode;
  exception when lock_not_available then
    raise exception 'STOP : un enregistrement était en cours sur le site. Rien n''a été modifié ; attendre une minute et relancer.';
  end;
  execute c_kept into v_before;

  -- 4. Chaque migration, entre ses deux contrôles, puis son inscription.
  for i in 1 .. cardinality(c_versions) loop
    for v_row in execute v_text[3 * i - 1] loop
      if v_row.verdict <> 'OK' then
        raise exception 'STOP [%] : contrôle d''avant « % » (attendu : % ; constaté : %). Rien n''a été modifié.',
          c_versions[i], v_row.controle, v_row.attendu, v_row.constate;
      end if;
    end loop;
    if (select count(*) from regexp_matches(v_text[3 * i - 2], '{TXN_LINE}', 'gn')) <> c_txn[i] then
      raise exception 'STOP [%] : structure inattendue (lignes begin/commit). Rien n''a été modifié.', c_versions[i];
    end if;
    execute regexp_replace(v_text[3 * i - 2], '{TXN_LINE}', '', 'gn');
    insert into {HISTORY} (version, name, statements)
    values (c_versions[i], c_names[i], array[v_text[3 * i - 2]]);
    for v_row in execute v_text[3 * i] loop
      if v_row.verdict <> 'OK' then
        raise exception 'STOP [%] : contrôle d''après « % » (attendu : % ; constaté : %). Rien n''a été modifié.',
          c_versions[i], v_row.controle, v_row.attendu, v_row.constate;
      end if;
    end loop;
  end loop;

  -- 5. Aucune ligne existante n'a changé.
  execute c_kept into v_after;
  if v_after is distinct from v_before then
    raise exception 'STOP : une donnée existante aurait changé. Rien n''a été modifié.';
  end if;
end
$heritage_install$;

select a.version, a.migration,
       case when encode(sha256(convert_to(h.statements[1], 'UTF8')), 'hex') = a.empreinte
             and (select count(*) from {HISTORY}) = {BASE_COUNT + total}
            then 'OK — étape ' || a.n || '/{total} installée, contrôlée et enregistrée'
            else 'ECHEC — prévenir le QG' end as verdict
  from (values
{("," + chr(10)).join(f"    ({i}, {lit(t[0])}, {lit(t[1])}, {lit(sha(t[3]))})" for i, t in enumerate(texts, 1))}
  ) as a(n, version, migration, empreinte)
  left join {HISTORY} h on h.version = a.version
 order by a.n;
"""


def reading_file() -> str:
    """Un seul collage pour tous les contrôles de recette : état de la base, chaque
    hommage, puis les contrôles commerce et journal existants, repris tels quels."""
    def body(name: str) -> str:
        text = (VER / name).read_text(encoding="utf-8")
        return "\n".join(l for l in text.split("\n") if not l.startswith("--")).strip().rstrip(";")

    last, total = STEPS[-1][0], BASE_COUNT + step_total()
    music_rows = "" if LOT not in ("mus", "cor", "inf") else f"""
  union all
  -- supabase/verifications/chef07_music_postflight.sql
  select '4. musique : ' || mu.bloc, mu.controle, mu.attendu, mu.constate, mu.verdict from (
{textwrap.indent(body("chef07_music_postflight.sql"), "    ")}
  ) mu
  union all
  select '4. musique : écoutes', 'site, ce mois | arrêt du mois | hommages musicaux | suspendus', 'information',
         coalesce((select t.issued from public.memorial_music_traffic t where t.memorial_id is null
           and t.day = date_trunc('month', now() at time zone 'utc')::date), 0) || ' | ' || (select monthly_max from public.memorial_music_limits)
           || ' | ' || (select count(*) from public.memorial_published_snapshots where content ? 'music')
           || ' | ' || (select count(*) from public.memorial_music_moderation), 'INFO'"""
    for stem in ("cor02", "cor07") if LOT in ("cor", "inf") else ():
        music_rows += f"""
  union all
  -- supabase/verifications/{stem}_postflight.sql
  select '5. {stem} : ' || {stem}.bloc, {stem}.controle, {stem}.attendu, {stem}.constate, {stem}.verdict from (
{textwrap.indent(body(f"{stem}_postflight.sql"), "    ")}
  ) {stem}"""
    if LOT == "inf":
        music_rows += f"""
  union all
  -- supabase/verifications/influence01_postflight.sql ; « programme vide » ne vaut qu'à l'installation.
  select '6. partenaires : ' || inf.bloc, inf.controle, case when inf.bloc = 'programme vide' then 'information' else inf.attendu end, inf.constate,
         case when inf.bloc = 'programme vide' then 'INFO' else inf.verdict end from (
{textwrap.indent(body("influence01_postflight.sql"), "    ")}
  ) inf"""
    h = header("LECTURE DE RECETTE (LECTURE SEULE)", [
        "Ne modifie RIEN : une seule requête SELECT. À coller après chaque séance, sur",
        "la production comme sur la copie, et à transmettre en une capture ou en CSV.",
        "Attendu : aucune ligne ECHEC. Les lignes INFO se comparent d'une lecture à",
        "l'autre. Aucun nom, aucun texte, aucune adresse de famille : des identifiants",
        "techniques, des dates et des empreintes."])
    return f"""{h}
select * from (
  select '0. base' as bloc, 'versions installées' as controle, '{total} | {last}' as attendu, v as constate,
         case when v = '{total} | {last}' then 'OK' else 'ECHEC' end as verdict
    from (select count(*) || ' | ' || max(version) as v from {HISTORY}) t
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
{textwrap.indent(body("chef10_r2_qualification_croisee.sql"), "    ")}
  ) r2
  union all
  -- supabase/verifications/chef14_s2_qualification.sql
  select '3. journal : ' || s2.bloc, s2.controle, s2.attendu, s2.constate, s2.verdict from (
{textwrap.indent(body("chef14_s2_qualification.sql"), "    ")}
  ) s2{music_rows}
) lecture
order by bloc, controle;
"""


def rollback_file(n: int) -> str:
    version, name = STEPS[n - 1][:2]
    fname = f"{version}_{name}.down.sql"
    text = (RB / fname).read_text(encoding="utf-8")
    txn_lines = sum(1 for l in text.split("\n") if l.rstrip(" \t") in ("begin;", "commit;"))
    after = BASE_COUNT + n
    extra_decl, extra_check, extra_note = "", "", []
    if LOT == "vid" and n == 1:
        extra_decl = "  c_assets_mux_supprimes constant boolean := false;  -- PO : passer à true SEULEMENT après suppression des assets Mux\n"
        extra_check = (
            "  if to_regclass('public.memorial_videos') is not null\n"
            "     and exists (select 1 from public.memorial_videos where status <> 'deleted')\n"
            "     and not c_assets_mux_supprimes then\n"
            f"    raise exception 'STOP [{version}] : des vidéos hébergées existent ; ce retour arrière SUPPRIME leurs lignes et rendrait leurs assets Mux orphelins (facturés). Supprimer d''abord les assets, puis décision PO (voir c_assets_mux_supprimes). Rien n''a été modifié.';\n"
            "  end if;\n")
        extra_note = ["", "ATTENTION : supprime les tables des vidéos hébergées.",
                      "Refuse tant que c_assets_mux_supprimes vaut false et qu'une",
                      "vidéo non supprimée existe."]
    if LOT == "vid" and n == 3:
        extra_note = ["", "Les anciennes versions encore gardées pour la page publique",
                      "passent en « suppression demandée » (aucune ligne effacée)."]
    if LOT == "m8" and n == 1:
        extra_decl = "  c_signatures_exportees constant boolean := false;  -- QG : passer à true SEULEMENT après export des signatures décidé\n"
        extra_check = (
            "  if exists (select 1 from public.symbolic_offerings where signature is not null)\n"
            "     and not c_signatures_exportees then\n"
            f"    raise exception 'STOP [{version}] : des signatures existent ; ce retour arrière les EFFACE DÉFINITIVEMENT. Export et décision QG requis (voir c_signatures_exportees). Rien n''a été modifié.';\n"
            "  end if;\n")
        extra_note = ["", "ATTENTION : efface définitivement les signatures reçues.",
                      "Refuse tant que c_signatures_exportees vaut false et qu'une",
                      "signature existe."]
    if LOT == "mus" and n == 1:
        extra_note = ["", "Le script du dépôt REFUSE lui-même dès qu'une chanson a été importée",
                      "(« rollback refused ») : rien n'est modifié. Le retour se fait alors",
                      "par l'application seule (ancienne publication Netlify)."]
    if LOT == "inf" and n == 1:
        extra_note = ["", "Le script du dépôt REFUSE lui-même dès qu'une vente ou un versement",
                      "partenaire existe (historique comptable) : rien n'est modifié."]
    if LOT == "inf" and n == 2:
        extra_note = ["", "AVANT : retirer HERITAGE_PARTNERS du site et publier. Retire seulement",
                      "le raccordement ; partenaires, ventes, commissions et versements restent."]
    if LOT == "m8" and n == 2:
        extra_note = ["", "Le script du dépôt REFUSE lui-même s'il existe des contributions",
                      "réelles (erreur « M8-E1 rollback refused ») : rien n'est modifié."]
    h = header(
        f"RETOUR ARRIÈRE {n}/{step_total()} — {version}_{name}",
        [f"Source : supabase/rollbacks/{fname}",
         f"SHA-256 du fichier : {sha(text)}",
         f"Uniquement sur décision du QG. Ordre inverse : {', '.join(str(i) for i in range(step_total(), 0, -1))}.",
         *extra_note,
         "",
         *COMMON])
    return f"""{h}
do $heritage_rollback$
declare
  c_version  constant text := {lit(version)};
  c_count    constant integer := {after};
  c_sha256   constant text := {lit(sha(text))};
  c_txn      constant integer := {txn_lines};
{extra_decl}  -- Texte exact de supabase/rollbacks/{fname}, encodé en base64.
  c_payload  constant text := {b64_literal(text)};
  c_source   text;
  v_lines    integer;
begin
{decode_block(version, 'du retour arrière')}  if encode(sha256(convert_to(c_source, 'UTF8')), 'hex') <> c_sha256 then
    raise exception 'STOP [%] : texte du retour arrière altéré au copier-coller. Rien n''a été modifié.', c_version;
  end if;
  select count(*) into v_lines from regexp_matches(c_source, '{TXN_LINE}', 'gn');
  if v_lines <> c_txn then
    raise exception 'STOP [%] : structure inattendue (lignes begin/commit). Rien n''a été modifié.', c_version;
  end if;
  if not exists (select 1 from {HISTORY} where version = c_version) then
    raise exception 'STOP [%] : cette migration n''est pas enregistrée comme installée. Rien n''a été modifié.', c_version;
  end if;
  if (select max(version) from {HISTORY}) <> c_version or (select count(*) from {HISTORY}) <> c_count then
    raise exception 'STOP [%] : une migration plus récente est encore installée ; retirer d''abord les plus récentes. Rien n''a été modifié.', c_version;
  end if;
{extra_check}
  execute regexp_replace(c_source, '{TXN_LINE}', '', 'gn');
  delete from {HISTORY} where version = c_version;
end
$heritage_rollback$;

select {lit(version)} as version,
       (select count(*) from {HISTORY}) as versions_enregistrees,
       case when not exists (select 1 from {HISTORY} where version = {lit(version)})
             and (select count(*) from {HISTORY}) = {after - 1}
            then 'OK — retour arrière {n}/{step_total()} effectué'
            else 'ECHEC — prévenir le QG' end as verdict;
"""


def state_file(after: bool) -> str:
    files = lot_migration_files()
    pending = {s[0] for s in STEPS}
    rows = []
    for f in files:
        v = f[:14]
        expected = "installee" if (after or v not in pending) else "a_installer"
        extra = ""
        if after and v in pending:
            extra = sha((MIG / f).read_text(encoding="utf-8"))
        rows.append(f"    ({lit(v)}, {lit(f[15:-4])}, {lit(expected)}, {lit(extra) if extra else 'null'})")
    total = len(files) if after else len(files) - len(pending)
    sentinels = []
    for version, name, absent, *_ in STEPS:
        for kind, label, cond in absent:
            want = "present" if after else "absent"
            sentinels.append(
                f"  select 'C. objet ' || {lit(kind + ' ' + label)}, {lit(want)},\n"
                f"         case when {cond} then 'present' else 'absent' end,\n"
                f"         case when ({cond}) = {'true' if after else 'false'} then 'OK' else 'ECHEC' end")
    title = "ÉTAT APRÈS INSTALLATION (LECTURE SEULE)" if after else "ÉTAT AVANT INSTALLATION (LECTURE SEULE)"
    h = header(title, [
        "Ne modifie RIEN : une seule requête SELECT. Ne lit aucune donnée de",
        "famille : seulement des numéros de version, des comptages et le catalogue.",
        f"Attendu : uniquement des lignes OK ({f'après les {step_total()} étapes' if after else 'avant l étape 1'}).",
        "Une seule ligne ECHEC : STOP, copier le tableau et prévenir le QG.",
        "",
        *COMMON[:4]])
    hash_rows = ""
    if after:
        hash_rows = f"""
  union all
  select 'B. texte enregistré ' || a.version, 'empreinte du fichier GitHub',
         coalesce(encode(sha256(convert_to(h.statements[1], 'UTF8')), 'hex'), 'absente'),
         case when encode(sha256(convert_to(h.statements[1], 'UTF8')), 'hex') = a.empreinte then 'OK' else 'ECHEC' end
    from attendu a join {HISTORY} h using (version)
   where a.empreinte is not null"""
    return f"""{h}
with attendu(version, nom, statut, empreinte) as (values
{("," + chr(10)).join(rows)}
),
enregistre as (select version::text as version, name::text as name, statements from {HISTORY})
select controle, attendu, constate, verdict from (
  select 'A. droits du rôle courant sur l''historique' as controle, 'insert et delete' as attendu,
         current_user || ' : insert=' || has_table_privilege('{HISTORY}', 'INSERT')
           || ' delete=' || has_table_privilege('{HISTORY}', 'DELETE') as constate,
         case when has_table_privilege('{HISTORY}', 'INSERT')
               and has_table_privilege('{HISTORY}', 'DELETE') then 'OK' else 'ECHEC' end as verdict
  union all
  select 'D. info : versions dont le nom enregistré diffère du dépôt', 'information',
         (select count(*)::text from enregistre e join attendu a using (version)
           where e.name is not null and e.name <> a.nom)
           || ' (sans nom : ' || (select count(*) from enregistre where name is null) || ')', 'INFO'
  union all
  select 'D. info : versions enregistrées sans texte (statements vide)', 'information',
         (select count(*)::text from enregistre where statements is null or cardinality(statements) = 0), 'INFO'
{info_rows()}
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
    from enregistre e where e.version not in (select version from attendu){hash_rows}
  union all
  select 'A. nombre de versions', '{total}', (select count(*)::text from enregistre),
         case when (select count(*) from enregistre) = {total} then 'OK' else 'ECHEC' end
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
{(chr(10) + '  union all' + chr(10)).join(sentinels)}
) t
order by controle;
"""


def info_rows() -> str:
    """Comptages seulement, aucune donnée de famille."""
    if LOT == "t2":
        items = [("hommages en offre complète (nombre)",
                  "select count(*)::text from public.memorials where access_level = 'complet'"),
                 ("droits HH1 (disponibles|révoqués|consommés)",
                  "select (select count(*) from heritage_hh1.rights where state = 'available') || '|' || "
                  "(select count(*) from heritage_hh1.rights where state = 'revoked') || '|' || "
                  "(select count(*) from heritage_hh1.rights where state not in ('available','revoked'))"),
                 ("clés historiques disponibles (nombre)",
                  "select count(*)::text from public.entitlements where status = 'available'")]
    elif LOT == "c13":
        items = [("hommages par collection et statut",
                  "select coalesce(string_agg(k || '=' || n, ', ' order by k), 'aucun') from "
                  "(select skin_id || '/' || status k, count(*) n from public.memorials group by 1) x"),
                 ("copies publiées (nombre)", "select count(*)::text from public.memorial_published_snapshots"),
                 ("gestes par nature",
                  "select coalesce(string_agg(k || '=' || n, ', ' order by k), 'aucun') from "
                  "(select kind k, count(*) n from public.symbolic_offerings group by 1) x"),
                 ("fonctions refusant en 40001 | en HA409 | empreinte des corps (dépôt, avant : 19|0|1cec1183 ; après : 0|22|ca8d35f1)",
                  "select count(*) filter (where prosrc like '%40001%') || '|' || count(*) filter (where prosrc like '%HA409%') || '|' || "
                  "left(md5(string_agg(proname || md5(prosrc), ',' order by proname collate \"C\") filter (where proname <> 'commit_memorial_artistic_confirmation_v1')), 8) "
                  "from pg_proc where pronamespace = 'public'::regnamespace and (prosrc like '%40001%' or prosrc like '%HA409%')")]
    elif LOT in ("s2", "v1"):
        items = [("hommages complets | gratuits",
                  "select count(*) filter (where access_level = 'complet') || '|' || count(*) filter (where access_level = 'avis') from public.memorials"),
                 ("clés historiques (disponibles|consommées)",
                  "select count(*) filter (where status = 'available') || '|' || count(*) filter (where status = 'redeemed') from public.entitlements"),
                 ("attributions Premium (access.upgraded)",
                  "select count(*)::text from public.memorial_access_events where event = 'access.upgraded'"),
                 ("incidents commerce (nombre)", "select count(*)::text from public.commerce_incidents")]
    elif LOT == "mus":
        items = [("hommages (nombre)", "select count(*)::text from public.memorials"),
                 ("copies publiées (nombre)", "select count(*)::text from public.memorial_published_snapshots"),
                 ("brouillons et copies publiées citant une chanson (0 avant l'installation)",
                  "select (select count(*) from public.memorial_drafts where content ? 'music') || '|' || "
                  "(select count(*) from public.memorial_published_snapshots where content ? 'music')"),
                 ("rangement memorial-media : types acceptés",
                  "select coalesce((select string_agg(x, ',' order by x) from storage.buckets b, unnest(b.allowed_mime_types) x where b.id = 'memorial-media'), 'tous')")]
    elif LOT == "cor":
        items = [("hommages | copies publiées | chansons rangées",
                  "select (select count(*) from public.memorials) || ' | ' || (select count(*) from public.memorial_published_snapshots) || ' | ' || "
                  "(select count(*) from public.memorial_music where status = 'ready')"),
                 ("rangement memorial-media : plafond d'un fichier, types acceptés",
                  "select file_size_limit || ' | ' || coalesce(array_to_string(allowed_mime_types, ','), 'tous') from storage.buckets where id = 'memorial-media'")]
    elif LOT == "inf":
        items = [("hommages | copies publiées | chansons rangées",
                  "select (select count(*) from public.memorials) || ' | ' || (select count(*) from public.memorial_published_snapshots) || ' | ' || "
                  "(select count(*) from public.memorial_music where status = 'ready')"),
                 ("commandes | dont Premium accordé | codes promotionnels autorisés",
                  "select count(*) || ' | ' || count(*) filter (where grant_state = 'granted') || ' | ' || "
                  "(select count(*) from public.commerce_authorized_promotions) from public.commerce_orders")]
    elif LOT == "m8":
        items = [("offrandes symboliques (nombre)", "select count(*)::text from public.symbolic_offerings"),
                 ("messages (nombre)", "select count(*)::text from public.messages"),
                 ("médias (nombre)", "select count(*)::text from public.media")]
    else:
        items = [("hommages (nombre)", "select count(*)::text from public.memorials"),
                 ("hommages publiés en offre complète (nombre)",
                  "select count(*)::text from public.memorials where status = 'published' and access_level = 'complet'"),
                 ("copies publiées (nombre)", "select count(*)::text from public.memorial_published_snapshots"),
                 ("vidéos hébergées (nombre, 0 avant l'étape 1)",
                  # Lecture différée (query_to_xml) : la table n'existe pas encore avant
                  # l'étape 1, et une référence directe ferait échouer toute la requête.
                  "select case when to_regclass('public.memorial_videos') is null then 'table absente' "
                  "else (xpath('/row/n/text()', query_to_xml('select count(*) as n from public.memorial_videos', false, true, '')))[1]::text end")]
    return "\n".join(
        f"""  union all
  select 'E. info : {label.replace("'", "''")}', 'information',
         ({query}), 'INFO'""" for label, query in items)


def diagnostic_file() -> str:
    """Lecture seule : ce que le SQL Editor transmet réellement à PostgreSQL.

    Embarque le fichier Lot 2 DEUX fois : en clair (comme l'ancien bloc 01, qui
    a été altéré) et en base64 (référence). Compare ligne à ligne et nomme la
    cause. Aucune écriture, aucune donnée de famille.
    """
    version, name = STEPS[0][0], STEPS[0][1]
    fname = f"{version}_{name}.sql"
    text = (MIG / fname).read_text(encoding="utf-8")
    h = sha(text)
    n_lines = len(text.split("\n"))
    n_comments = text.count("--")
    head = header("DIAGNOSTIC DU COPIER-COLLER (LECTURE SEULE)", [
        "Ne modifie RIEN : une seule requête SELECT, aucune donnée de famille.",
        f"Compare le texte de supabase/migrations/{fname} tel que le SQL Editor",
        "le transmet (en clair) avec sa référence exacte (en base64).",
        "Coller ce fichier EXACTEMENT comme le fichier 01 (même navigateur, même",
        "méthode), puis « Run ». Envoyer au QG une capture du tableau complet.",
        "",
        "Lecture : la colonne « verdict » nomme la cause. La dernière ligne",
        "(transport base64) doit être OK : elle prouve que la procédure corrigée",
        "fonctionne dans cet éditeur.",
        "",
        *COMMON[:4]])
    return f"""{head}
with
recu as (select {source_block('heritage_source', text)}::text as t),
reference as (select convert_from(decode({b64_literal(text)}, 'base64'), 'UTF8') as t),
lr as (select x.n, x.l from recu, regexp_split_to_table(recu.t, E'\\n') with ordinality as x(l, n)),
la as (select x.n, x.l from reference, regexp_split_to_table(reference.t, E'\\n') with ordinality as x(l, n)),
diff as (
  select coalesce(a.n, r.n) as n, a.l as la, r.l as lr
    from la a full join lr r using (n)
   where a.l is distinct from r.l),
pos as (
  select d.n, d.la, d.lr,
         (select min(i) from generate_series(1, greatest(coalesce(length(d.la), 0), coalesce(length(d.lr), 0)) + 1) as i
           where substr(coalesce(d.la, ''), i, 1) is distinct from substr(coalesce(d.lr, ''), i, 1)) as p
    from diff d),
m as (
  select r.t as recu, f.t as ref,
         encode(sha256(convert_to(r.t, 'UTF8')), 'hex') as h_recu,
         encode(sha256(convert_to(replace(r.t, E'\\r', ''), 'UTF8')), 'hex') as h_sans_cr,
         encode(sha256(convert_to(normalize(replace(r.t, E'\\r', ''), NFC), 'UTF8')), 'hex') as h_nfc,
         encode(sha256(convert_to(f.t, 'UTF8')), 'hex') as h_ref
    from recu r, reference f)
select ordre, controle, attendu, recu, verdict from (
  select 1 as ordre, 'texte reçu : octets' as controle, '{len(text.encode('utf-8'))}' as attendu,
         octet_length(convert_to(recu, 'UTF8'))::text as recu,
         case when octet_length(convert_to(recu, 'UTF8')) = {len(text.encode('utf-8'))} then 'OK' else 'ECART' end as verdict from m
  union all
  select 2, 'texte reçu : lignes', '{n_lines}', (select count(*)::text from lr),
         case when (select count(*) from lr) = {n_lines} then 'OK' else 'ECART' end from m
  union all
  select 3, 'texte reçu : retours chariot (\\r)', '0', (length(recu) - length(replace(recu, E'\\r', '')))::text,
         case when position(E'\\r' in recu) = 0 then 'OK' else 'ECART : fins de ligne Windows (CRLF)' end from m
  union all
  select 4, 'texte reçu : commentaires (double tiret)', '{n_comments}',
         ((length(recu) - length(replace(recu, chr(45) || chr(45), ''))) / 2)::text,
         case when (length(recu) - length(replace(recu, chr(45) || chr(45), ''))) / 2 = {n_comments} then 'OK'
              else 'ECART : commentaires retirés ou modifiés par l''éditeur' end from m
  union all
  select 5, 'texte reçu : forme Unicode NFC', 'oui', case when recu is nfc normalized then 'oui' else 'non' end,
         case when recu is nfc normalized then 'OK' else 'ECART : accents décomposés (Unicode NFD)' end from m
  union all
  select 6, 'empreinte du texte reçu', '{h[:16]}…', left(h_recu, 16) || '…',
         case when h_recu = '{h}' then 'OK : texte intact' else 'ECART' end from m
  union all
  select 7, 'empreinte après retrait des \\r', '{h[:16]}…', left(h_sans_cr, 16) || '…',
         case when h_recu = '{h}' then 'sans objet'
              when h_sans_cr = '{h}' then 'CAUSE : fins de ligne CRLF, seule altération'
              else 'non' end from m
  union all
  select 8, 'empreinte après retrait des \\r et NFC', '{h[:16]}…', left(h_nfc, 16) || '…',
         case when h_recu = '{h}' or h_sans_cr = '{h}' then 'sans objet'
              when h_nfc = '{h}' then 'CAUSE : normalisation Unicode (et/ou CRLF)'
              else 'non : autre altération (voir lignes 20 et suivantes)' end from m
  union all
  select 9, 'lignes différentes', '0', (select count(*)::text from diff),
         case when (select count(*) from diff) = 0 then 'OK' else 'ECART' end from m
  union all
  select * from (
    select 20 + row_number() over (order by p.n) as ordre,
           'ligne ' || p.n || ', caractère ' || p.p as controle,
           'longueur ' || coalesce(length(p.la), 0) || ', hex ' || coalesce(encode(convert_to(substr(p.la, p.p, 8), 'UTF8'), 'hex'), '-') as attendu,
           'longueur ' || coalesce(length(p.lr), 0) || ', hex ' || coalesce(encode(convert_to(substr(p.lr, p.p, 8), 'UTF8'), 'hex'), '-') as recu,
           'ECART' as verdict
      from pos p order by p.n limit 5) premiers
  union all
  select 99, 'transport base64 (procédure corrigée)', '{h[:16]}…', left(h_ref, 16) || '…',
         case when h_ref = '{h}' then 'OK : la procédure corrigée passera' else 'ECHEC : prévenir le QG' end from m
) t
order by ordre;
"""


def transport_file() -> str:
    """Lecture seule : les cinq textes en base64 arrivent intacts (taille comprise)."""
    rows = []
    for version, name, *_ in STEPS:
        text = (MIG / f"{version}_{name}.sql").read_text(encoding="utf-8")
        rows.append(f"  ({lit(version + '_' + name)}, {lit(sha(text))},\n   {b64_literal(text)})")
    n = step_total()
    biggest = " (y compris le plus gros, E1)" if LOT == "m8" else ""
    title = "TEST DE TRANSPORT DE LA MIGRATION" if n == 1 else f"TEST DE TRANSPORT DES {WORDS[n]} MIGRATIONS"
    what = ("que le texte, encodé comme dans le fichier 01," if n == 1
            else f"que les {WORDS[n].lower()} textes, encodés comme dans le fichier 01 (groupé)," if LOTS[LOT].get("grouped")
            else f"que les {WORDS[n].lower()} textes, encodés comme dans les fichiers 01 à {n:02d},")
    head = header(f"{title} (LECTURE SEULE)", [
        "Ne modifie RIEN : une seule requête SELECT, aucune donnée de famille.",
        f"Vérifie {what}",
        f"arrive{'' if n == 1 else 'nt'} intact{'' if n == 1 else 's'} dans PostgreSQL{biggest}.",
        f"Attendu : {n} lignes OK. Une ligne ECHEC ou une erreur : STOP, prévenir le QG.",
        "",
        *COMMON[:4]])
    return f"""{head}
select migration,
       left(empreinte, 16) || '…' as empreinte_attendue,
       verdict
  from (
    select migration, empreinte,
           case when encode(sha256(decode(texte, 'base64')), 'hex') = empreinte
                then 'OK' else 'ECHEC' end as verdict
      from (values
{("," + chr(10)).join(rows)}
      ) as v(migration, empreinte, texte)
  ) t
 order by migration;
"""


def lot_files() -> dict[str, str]:
    if LOTS[LOT].get("grouped"):
        files = {"00_etat_avant_installation.sql": state_file(False),
                 "01_installation_groupee.sql": group_file(),
                 "02_lecture_recette.sql": reading_file(),
                 "99_etat_apres_installation.sql": state_file(True),
                 **{f"R{n}_retour_arriere_{s[0]}_{s[1]}.sql": rollback_file(n) for n, s in enumerate(STEPS, 1)}}
        if LOT == "inf":
            # Le plus gros collage du dépôt (190 Ko) : son transport s'éprouve d'abord, sans rien écrire.
            files["00b_test_transport.sql"] = transport_file()
        if LOT == "mus":
            # R2 se joue seul, chansons gardées, tant que l'ancien site est en ligne : voici son inverse.
            files[f"R2_remettre_{STEPS[1][0]}_{STEPS[1][1]}.sql"] = install_file(2)
        return files
    files = {"00_etat_avant_installation.sql": state_file(False),
             "00b_test_transport.sql": transport_file(),
             "99_etat_apres_installation.sql": state_file(True)}
    if LOT == "m8":
        files["00a_diagnostic_copier_coller.sql"] = diagnostic_file()
    for n in range(1, step_total() + 1):
        v, name = STEPS[n - 1][0], STEPS[n - 1][1]
        files[f"{n:02d}_installation_{v}_{name}.sql"] = install_file(n)
        if LOTS[LOT].get("rollback", True):
            files[f"R{n}_retour_arriere_{v}_{name}.sql"] = rollback_file(n)
    return files


def main() -> int:
    check = "--check" in sys.argv
    lots = list(LOTS)
    if "--lot" in sys.argv:
        lots = [sys.argv[sys.argv.index("--lot") + 1]]
    stale = []
    written = 0
    for lot in lots:
        select_lot(lot)
        for fname, content in lot_files().items():
            p = OUT / fname
            if check:
                if not p.exists() or p.read_text(encoding="utf-8") != content:
                    stale.append(f"{OUT.name}/{fname}")
            else:
                OUT.mkdir(parents=True, exist_ok=True)
                p.write_text(content, encoding="utf-8")
                written += 1
    if check and stale:
        print("Fichiers générés absents ou périmés :", *stale, sep="\n  ")
        return 1
    if not check:
        print(f"{written} fichiers écrits ({', '.join(lots)})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
