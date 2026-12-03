# shellcheck shell=bash
# Chef 10 — 10-B3-C+D : capacité vidéo (6 vidéos, 1 200 s mesurées, garde-fou
# physique de 18 ressources), sur la base jetable de scripts/db/test-local.sh.
#
# Sourcé par test-local.sh APRÈS toutes les autres suites : réutilise
# $DB, $PSQL, $PGDATA_DIR, check, svc. Chaque étape est sa propre transaction
# (les horodatages de publication et de disponibilité doivent progresser
# comme en production). Aucun appel Mux : les événements sont construits.
#
# Scénarios du dossier de conception (S1–S18), amendés par le courrier du
# Chef 11 (S11-A / S11-B séparés, S18 croissance / remplacement), plus :
# renouvellement intégral, saturation à 18, ressources rejetées encore
# présentes, actif découvert tardivement, suppression interrompue,
# événement tardif après clôture, baisse pendant un envoi, reprise après
# libération effective, retrait puis remise en ligne sans purge, accès
# effectif aux vidéos 4 à 6, non-régression des vidéos historiques.

vc_q() { $DB -t -A -c "$*"; }
# Called inside command substitutions (sub-shells): the uniqueness comes from the database.
vc_slug() { vc_q "select 'b3cd' || substr(md5(gen_random_uuid()::text), 1, 8);"; }

vc_published() {
  # $1 tag -> id of a PUBLISHED « complet » memorial with a ready Hero and a
  # verified owner (republication and withdrawal need both).
  local auth owner ent mem hero slug
  slug=$(vc_slug)
  auth=$(vc_q "select gen_random_uuid();")
  owner=$(vc_q "insert into owners(auth_user_id,email) values('$auth','$1-$slug@example.test') returning id;")
  vc_q "select record_owner_email_verification_v1('$auth','$1-$slug@example.test','email_otp');" >/dev/null
  ent=$(vc_q "insert into entitlements(access_level,source,offer_id) values('complet','direct','intemporel') returning id;")
  mem=$(vc_q "select memorial_id from redeem_entitlement('$ent','$owner','person','intemporel','light');")
  hero=$(vc_q "select gen_random_uuid();")
  $DB -c "update memorials set status='ready', language='fr', slug='$slug', editorial_context='announcement' where id='$mem';
          insert into media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,width,height)
            values ('$hero','$mem','$owner','$mem/$hero/original.webp','photo','hero','ready','image/webp',600000,1600,2400);
          update memorial_drafts set content = jsonb_build_object('hero', jsonb_build_object('displayName','Camille Exemple',
            'photo', jsonb_build_object('mediaId','$hero','crop','{\"focalX\":0.5,\"focalY\":0.5,\"zoom\":1}'::jsonb)))
            || '{\"guidedFlow\":{\"T08\":{\"status\":\"completed\"}}}'::jsonb where memorial_id='$mem';" >/dev/null
  vc_q "select commit_memorial_publication_v2('$mem','$owner',(select revision from memorial_drafts where memorial_id='$mem'),
          'ready',null,'fr','intemporel','light','$slug','complet',
          (select content from memorial_drafts where memorial_id='$mem'),(select content from memorial_drafts where memorial_id='$mem'));" >/dev/null
  echo "$mem"
}
vc_unpublished() {
  # $1 tag -> id of an unpublished « complet » memorial (draft)
  local owner ent
  owner=$(vc_q "insert into owners(auth_user_id,email) values(gen_random_uuid(),'$1-'||substr(md5(gen_random_uuid()::text),1,8)||'@example.test') returning id;")
  ent=$(vc_q "insert into entitlements(access_level,source,offer_id) values('complet','direct','intemporel') returning id;")
  vc_q "select memorial_id from redeem_entitlement('$ent','$owner','person','intemporel','light');"
}
vc_owner() { vc_q "select owner_id from memorials where id='$1';"; }
vc_slug_of() { vc_q "select slug from memorials where id='$1';"; }
vc_res() {
  # $1 memorial, $2 slot, $3 declared ms (or null) -> outcome|video id
  vc_q "select outcome || '|' || coalesce(video_id::text,'-') from reserve_memorial_video_upload_v1('$(vc_owner "$1")','$1','$2',$3);"
}
vc_attach() { vc_q "select attach_memorial_video_upload_v1('$1','up-$1', ${2:-now() + interval '1 hour'});" >/dev/null; }
vc_ev() {
  # $1 type, $2 video id, $3 measured ms (or null), $4 event id (optional) -> outcome|asset_to_delete|superseded
  vc_q "select outcome || '|' || coalesce(asset_to_delete,'-') || '|' || coalesce(superseded_asset,'-')
          from apply_memorial_video_event_v1('${4:-ev-$(vc_q "select gen_random_uuid();")}','$1','$2',null,'as-$2','pb-$2',${3:-null});"
}
vc_ready() {
  # $1 memorial, $2 slot, $3 ms -> video id (reserved, uploaded, accepted)
  local r id
  r=$(vc_res "$1" "$2" "$3"); id="${r##*|}"
  vc_attach "$id"; vc_ev asset_ready "$id" "$3" >/dev/null
  echo "$id"
}
vc_status() { vc_q "select status || '|' || coalesce(failure_reason,'-') from memorial_videos where id='$1';"; }
vc_occ() {
  # $1 memorial -> local|provider|slots|ms|protected|awaiting
  vc_q "select local_rows||'|'||provider_resources||'|'||commercial_slots||'|'||commercial_verified_ms||'|'||protected_public_versions||'|'||awaiting_cleanup from read_memorial_video_occupancy_v1('$1');"
}
vc_public() { vc_q "select count(*) from read_public_memorial_videos_v1('$(vc_slug_of "$1")');"; }
vc_republish() {
  # $1 memorial : the draft lists every slot holding a ready version (slot
  # order), then the republication commits those versions.
  local owner
  owner=$(vc_owner "$1")
  $DB -c "update memorial_drafts d set content = jsonb_set(d.content, '{video}', jsonb_build_object('items',
            (select coalesce(jsonb_agg(jsonb_build_object('id',v.draft_video_id,'title',null,'durationSeconds',v.verified_duration_ms/1000)
                                       order by v.draft_video_id), '[]'::jsonb)
               from memorial_videos v where v.memorial_id='$1' and v.status='ready'))),
            revision = d.revision + 1 where d.memorial_id='$1';" >/dev/null
  vc_q "select commit_memorial_republication_v1('$1','$owner', read_memorial_republication_v1('$1','$owner'),
          (select content from memorial_drafts where memorial_id='$1'),
          (select coalesce(jsonb_object_agg(v.draft_video_id, v.id), '{}'::jsonb) from memorial_videos v
            where v.memorial_id='$1' and v.status='ready'));" >/dev/null
}
vc_settings() { $DB -c "update memorial_access_settings set $*;" >/dev/null; }
VC_DEFAULTS="complete_video_slots=6, complete_video_total_ms=1200000, video_physical_rows_cap=18, video_file_max_bytes=2000000000, video_late_asset_window=interval '24 hours', video_upload_timeout_seconds=21600"
# 10-B3-C+D-R1 : the provider-resource predicate of ONE row, with the in-force settings.
vc_holds() {
  vc_q "select count(*) from memorial_videos v, memorial_access_settings s where s.id and v.id='$1'
          and memorial_video_holds_provider_resource_v1(v.memorial_id,v.status,v.mux_asset_id,v.mux_upload_id,v.upload_expires_at,
                v.deleted_at,v.deletion_verified_at,v.updated_at,s.video_late_asset_window,make_interval(secs => s.video_upload_timeout_seconds));"
}
vc_exp() { vc_q "select coalesce(to_char(upload_expires_at at time zone 'UTC','YYYY-MM-DD HH24:MI:SS.US'),'-') from memorial_videos where id='$1';"; }
# 10-B3-C+D-R2 : claims ONE row for a known holder (same ordering trick).
VC_HOLDER=$(vc_q "select gen_random_uuid();")
vc_claim_as() {
  local stamp
  stamp=$(vc_q "select updated_at from memorial_videos where id='$2';")
  vc_q "update memorial_videos set updated_at=timestamptz '2000-01-01' where id='$2';" >/dev/null
  vc_q "select count(*) from claim_memorial_videos_for_reconcile_v1('$1', now(), 1, 600) c where c.video_id='$2';"
  vc_q "update memorial_videos set updated_at='$stamp' where id='$2';" >/dev/null
}
# Claims ONE row, put first in the claim order (updated_at in the past), and reports whether it was this row.
vc_claim_one() {
  vc_q "update memorial_videos set updated_at=timestamptz '2000-01-01' where id='$1';" >/dev/null
  vc_q "select count(*) from claim_memorial_videos_for_reconcile_v1(gen_random_uuid(), now(), 1, 600) c where c.video_id='$1';"
}

# --- S15. Settings: values, bounds, no administrative path ------------------
check "10-B3-C S15: settings 6 videos | 1 200 000 ms | 18 resources | 2 000 000 000 bytes (decimal) | 24 h | upload 21 600 s" "6|1200000|18|2000000000|24:00:00|21600" \
  "$(vc_q "select complete_video_slots||'|'||complete_video_total_ms||'|'||video_physical_rows_cap||'|'||video_file_max_bytes||'|'||video_late_asset_window||'|'||video_upload_timeout_seconds from memorial_access_settings;")"
check "10-B3-C+D-R1 S15: upload timeout outside the Mux range (59 s, 604 801 s) is refused" "refused|refused" \
  "$($DB -c "update memorial_access_settings set video_upload_timeout_seconds=59;" >/dev/null 2>&1 && echo accepted || echo refused)|$($DB -c "update memorial_access_settings set video_upload_timeout_seconds=604801;" >/dev/null 2>&1 && echo accepted || echo refused)"
check "10-B3-C S15: out-of-bounds settings are refused (0 slots; physical cap under twice the slots)" "refused|refused" \
  "$($DB -c "update memorial_access_settings set complete_video_slots=0;" >/dev/null 2>&1 && echo accepted || echo refused)|$($DB -c "update memorial_access_settings set video_physical_rows_cap=11;" >/dev/null 2>&1 && echo accepted || echo refused)"
check "10-B3-C S15: no client and not service_role may write the settings" "false|false|false" \
  "$(vc_q "select has_table_privilege('anon','public.memorial_access_settings','UPDATE')||'|'||has_table_privilege('authenticated','public.memorial_access_settings','UPDATE')||'|'||has_table_privilege('service_role','public.memorial_access_settings','UPDATE');")"

# --- S16 / S17. In-force bodies and privileges -------------------------------
check "10-B3-C S16: no capacity literal left in the in-force reservation and final acceptance" "f|f|f|f" \
  "$(vc_q "select pg_get_functiondef('public.reserve_memorial_video_upload_v1'::regproc) ~ '> 3\M'")|$(vc_q "select pg_get_functiondef('public.reserve_memorial_video_upload_v1'::regproc) like '%600000%'")|$(vc_q "select pg_get_functiondef('public.apply_memorial_video_event_v1'::regproc) ~ '> 3\M'")|$(vc_q "select pg_get_functiondef('public.apply_memorial_video_event_v1'::regproc) like '%600000%'")"
check "10-B3-C S16: the 11-C terminal closure and the 11-D late-asset branch are still in the final acceptance" "t|t|t" \
  "$(vc_q "select pg_get_functiondef('public.apply_memorial_video_event_v1'::regproc) like '%permanently_deleted_at is not null%'")|$(vc_q "select pg_get_functiondef('public.apply_memorial_video_event_v1'::regproc) like '%inventory_revision=inventory_revision+1%'")|$(vc_q "select pg_get_functiondef('public.apply_memorial_video_event_v1'::regproc) like '%v_outcome := ''delete_asset''%'")"
for fn in "public.reserve_memorial_video_upload_v1(uuid,uuid,text,integer)" "public.apply_memorial_video_event_v1(text,text,uuid,text,text,text,integer)" "public.read_memorial_video_occupancy_v1(uuid)" "public.claim_memorial_videos_for_reconcile_v1(uuid,timestamptz,integer,integer)"; do
  check "10-B3-C S17: $fn executable by service_role only, SECURITY DEFINER, empty search_path" "false|false|true|true|true" \
    "$(vc_q "select has_function_privilege('anon','$fn','EXECUTE')||'|'||has_function_privilege('authenticated','$fn','EXECUTE')||'|'||has_function_privilege('service_role','$fn','EXECUTE')||'|'||p.prosecdef||'|'||(p.proconfig @> array['search_path=\"\"']) from pg_proc p where p.oid='$fn'::regprocedure;")"
done
for fn in "public.read_memorial_video_mux_scan_v1(uuid,uuid)" "public.save_memorial_video_mux_scan_v1(uuid,uuid,jsonb)" "public.record_memorial_video_upload_v1(uuid,uuid,text)" "public.confirm_memorial_video_absent_v1(uuid,uuid)"; do
  check "10-B3-C+D-R2 S17: $fn executable by service_role only, SECURITY DEFINER, empty search_path" "false|false|true|true|true" \
    "$(vc_q "select has_function_privilege('anon','$fn','EXECUTE')||'|'||has_function_privilege('authenticated','$fn','EXECUTE')||'|'||has_function_privilege('service_role','$fn','EXECUTE')||'|'||p.prosecdef||'|'||(p.proconfig @> array['search_path=\"\"']) from pg_proc p where p.oid='$fn'::regprocedure;")"
done
check "10-B3-C+D-R2 S17: the inventory checkpoints are reachable by no role (RLS on, no privilege)" "t|false|false|false" \
  "$(vc_q "select relrowsecurity from pg_class where oid='public.memorial_video_mux_scans'::regclass;")|$(vc_q "select has_table_privilege('anon','public.memorial_video_mux_scans','SELECT')||'|'||has_table_privilege('authenticated','public.memorial_video_mux_scans','SELECT')||'|'||has_table_privilege('service_role','public.memorial_video_mux_scans','SELECT');")"
for fn in "public.memorial_video_holds_provider_resource_v1(uuid,text,text,text,timestamptz,timestamptz,timestamptz,timestamptz,interval,interval)" "public.guard_video_composition_v1()" "public.video_composition_count_v1(jsonb)" "public.memorial_video_ambiguous_claim_v1(uuid,uuid)"; do
  check "10-B3-C S17: internal $fn executable by no role" "false|false|false" \
    "$(vc_q "select has_function_privilege('anon','$fn','EXECUTE')||'|'||has_function_privilege('authenticated','$fn','EXECUTE')||'|'||has_function_privilege('service_role','$fn','EXECUTE');")"
done

# --- S13. Free offer: never a reservation, never a provider object ----------
VC_FREE_OWNER=$(q8_owner b3cd-free)
VC_FREE=$(q8_draft "$VC_FREE_OWNER")
check "10-B3-C S13: free offer -> refused_offer, no row (nothing can be sent to Mux)" "refused_offer|-|0" \
  "$(vc_q "select outcome||'|'||coalesce(video_id::text,'-') from reserve_memorial_video_upload_v1('$VC_FREE_OWNER','$VC_FREE','v-1',1000);")|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_FREE';")"

# --- S1 / S2 / S3. 1, 3, 4, 6 videos; 1 200 s exactly; the 7th refused -------
VC_P=$(vc_published b3cd-six)
vc_ready "$VC_P" v-1 200000 >/dev/null
check "10-B3-C S1: one video accepted" "1|200000" "$(vc_occ "$VC_P" | cut -d'|' -f3,4)"
vc_ready "$VC_P" v-2 200000 >/dev/null; vc_ready "$VC_P" v-3 200000 >/dev/null
check "10-B3-C S1: three videos accepted" "3|600000" "$(vc_occ "$VC_P" | cut -d'|' -f3,4)"
vc_ready "$VC_P" v-4 200000 >/dev/null
check "10-B3-C S1: a 4th video is now accepted (historical limit lifted)" "4|800000" "$(vc_occ "$VC_P" | cut -d'|' -f3,4)"
vc_ready "$VC_P" v-5 200000 >/dev/null
VC_P6=$(vc_ready "$VC_P" v-6 200000)
check "10-B3-C S1/S3: six videos, exactly 1 200 s measured -> all ready" "ready|-|6|1200000" \
  "$(vc_status "$VC_P6")|$(vc_occ "$VC_P" | cut -d'|' -f3,4)"
check "10-B3-C S2: a 7th video -> refused_too_many, no row written" "refused_too_many|-|6" \
  "$(vc_res "$VC_P" v-7 1000)|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_P';")"
vc_republish "$VC_P"
check "10-B3-C: six videos published -> the public read serves all six, videos 4 to 6 included" "6|v-4,v-5,v-6" \
  "$(vc_public "$VC_P")|$(vc_q "select string_agg(draft_video_id, ',' order by draft_video_id) from read_public_memorial_videos_v1('$(vc_slug_of "$VC_P")') where draft_video_id in ('v-4','v-5','v-6');")"

# --- S4 / S5. Duration: one ms over; measured duration differs ---------------
VC_D=$(vc_unpublished b3cd-duration)
for i in 1 2 3 4 5; do vc_ready "$VC_D" "v-$i" 200000 >/dev/null; done
check "10-B3-C S4: 1 000 s ready + 200 001 ms declared -> refused_duration; 200 000 ms -> reserved" "refused_duration|reserved" \
  "$(vc_res "$VC_D" v-6 200001 | cut -d'|' -f1)|$($DB -t -A -c "begin;" -c "select outcome from reserve_memorial_video_upload_v1('$(vc_owner "$VC_D")','$VC_D','v-6',200000);" -c "rollback;" | tail -1)"
VC_D6=$(vc_res "$VC_D" v-6 100000); VC_D6="${VC_D6##*|}"; vc_attach "$VC_D6"
check "10-B3-C S5: declared 100 s, Mux measures 250 s -> rejected (over_total_duration), asset handed for deletion, others intact" "rejected|as-$VC_D6|-|rejected|over_total_duration|5|1000000" \
  "$(vc_ev asset_ready "$VC_D6" 250000)|$(vc_status "$VC_D6")|$(vc_occ "$VC_D" | cut -d'|' -f3,4)"

# --- Rejected resources still present at Mux (physical vs commercial) -------
check "10-B3-C: the rejected video holds no commercial place but still counts as a provider resource until its deletion is confirmed" "6|6|5" \
  "$(vc_occ "$VC_D" | cut -d'|' -f1,2,3)"
vc_q "select confirm_memorial_video_deleted_v1('$VC_D6');" >/dev/null
check "10-B3-C: ... deletion confirmed -> the local row remains (family sees why) but the provider resource is released" "6|5|rejected|over_total_duration" \
  "$(vc_occ "$VC_D" | cut -d'|' -f1,2)|$(vc_status "$VC_D6")"

# --- S8 / S9 / S10. Replacement at 6/6 on the published memorial ------------
VC_OLD1=$(vc_q "select id from memorial_videos where memorial_id='$VC_P' and draft_video_id='v-1' and status='ready';")
VC_NEW1=$(vc_res "$VC_P" v-1 150000)
check "10-B3-C S8: replacement at 6/6 -> reserved (the slot is reused)" "reserved" "${VC_NEW1%%|*}"
VC_NEW1="${VC_NEW1##*|}"; vc_attach "$VC_NEW1"
check "10-B3-C S8: replacement accepted -> old version superseded and STILL the public one; no asset handed for deletion" "accepted|-|-|superseded|-|6|pb-$VC_OLD1" \
  "$(vc_ev asset_ready "$VC_NEW1" 150000)|$(vc_status "$VC_OLD1")|$(vc_public "$VC_P")|$(vc_q "select playback_id from read_public_memorial_videos_v1('$(vc_slug_of "$VC_P")') where draft_video_id='v-1';")"
vc_republish "$VC_P"
check "10-B3-C S10: republished -> the new version is public; the old one is released for deletion (never before)" "pb-$VC_NEW1|1|deletion_requested" \
  "$(vc_q "select playback_id from read_public_memorial_videos_v1('$(vc_slug_of "$VC_P")') where draft_video_id='v-1';")|$(vc_q "select count(*) from release_superseded_memorial_videos_v1('$VC_P', 50);")|$(vc_q "select status from memorial_videos where id='$VC_OLD1';")"
VC_X2=$(vc_res "$VC_P" v-2 100000); VC_X2="${VC_X2##*|}"; vc_attach "$VC_X2"
check "10-B3-C S9: a replacement that fails at Mux -> errored; the published version stays ready and public" "applied|as-$VC_X2|-|errored|asset_errored|ready" \
  "$(vc_ev asset_errored "$VC_X2")|$(vc_status "$VC_X2")|$(vc_q "select status from memorial_videos where memorial_id='$VC_P' and draft_video_id='v-2' and status='ready';")"
VC_X3=$(vc_res "$VC_P" v-3 100000); VC_X3="${VC_X3##*|}"; vc_attach "$VC_X3"
check "10-B3-C S9: a replacement abandoned by the family -> cancelled; still six places, still six public" "cancelled|6|6" \
  "$(vc_q "select outcome from cancel_memorial_video_upload_v1('$(vc_owner "$VC_P")','$VC_P','$VC_X3');")|$(vc_occ "$VC_P" | cut -d'|' -f3)|$(vc_public "$VC_P")"

# --- S12. Late event after cancellation; replayed event ----------------------
check "10-B3-C S12: an asset arriving for the cancelled replacement -> delete_asset, the row never comes back to life" "delete_asset|as-$VC_X3|-|cancelled|upload_cancelled" \
  "$(vc_ev upload_asset_created "$VC_X3" null "ev-late-$VC_X3")|$(vc_status "$VC_X3")"
check "10-B3-C S12: the same late event replayed -> duplicate, nothing changes" "duplicate|-|-|cancelled|upload_cancelled" \
  "$(vc_ev upload_asset_created "$VC_X3" null "ev-late-$VC_X3")|$(vc_status "$VC_X3")"

# --- Full renewal of the six videos, without forced publication -------------
VC_R=$(vc_published b3cd-renewal)
for i in 1 2 3 4 5 6; do vc_ready "$VC_R" "v-$i" 100000 >/dev/null; done
vc_republish "$VC_R"
for i in 1 2 3 4 5 6; do vc_ready "$VC_R" "v-$i" 120000 >/dev/null; done
check "10-B3-C renewal: six replacements accepted without republication -> 6 ready, 6 superseded, the six old ones still public" "6|6|6|12" \
  "$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_R' and status='ready';")|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_R' and status='superseded';")|$(vc_q "select count(*) from read_public_memorial_videos_v1('$(vc_slug_of "$VC_R")') p join memorial_videos v on v.mux_playback_id=p.playback_id where v.status='superseded';")|$(vc_occ "$VC_R" | cut -d'|' -f2)"
check "10-B3-C renewal: commercial occupancy stays 6 places, measured duration is the effective one (6 x 120 s)" "6|720000" \
  "$(vc_occ "$VC_R" | cut -d'|' -f3,4)"
# A second renewal: each unpublished ready version is retired as soon as its successor is accepted.
for i in 1 2 3 4 5 6; do vc_ready "$VC_R" "v-$i" 110000 >/dev/null; done
check "10-B3-C renewal x2: 6 ready + 6 superseded (public) + 6 awaiting deletion = 18 provider resources" "6|6|6|18" \
  "$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_R' and status='ready';")|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_R' and status='superseded';")|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_R' and status='deletion_requested';")|$(vc_occ "$VC_R" | cut -d'|' -f2)"

# --- Saturation at 18, interrupted deletion, recovery after effective release
check "10-B3-C saturation: a 19th resource is refused (refused_physical_cap), nothing is deleted to make room" "refused_physical_cap|-|18|6|6" \
  "$(vc_res "$VC_R" v-1 100000)|$(vc_occ "$VC_R" | cut -d'|' -f2)|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_R' and status='ready';")|$(vc_public "$VC_R")"
VC_DEL=$(vc_q "select string_agg(id::text, ' ' order by id) from memorial_videos where memorial_id='$VC_R' and status='deletion_requested';")
check "10-B3-C interrupted deletion: Mux deletion not confirmed -> the resource keeps counting; the reconciliation still lists it" "18|refused_physical_cap|6" \
  "$(vc_occ "$VC_R" | cut -d'|' -f2)|$(vc_res "$VC_R" v-2 100000 | cut -d'|' -f1)|$(vc_q "select count(*) from list_memorial_videos_to_reconcile_v1(now() + interval '1 day', 500) l join memorial_videos v on v.id=l.video_id where v.memorial_id='$VC_R';")"
VC_FIRST_DEL="${VC_DEL%% *}"
vc_q "select confirm_memorial_video_deleted_v1('$VC_FIRST_DEL');" >/dev/null
check "10-B3-C recovery: one deletion confirmed -> exactly one admission possible again" "17|reserved|refused_physical_cap" \
  "$(vc_occ "$VC_R" | cut -d'|' -f2)|$(vc_res "$VC_R" v-1 100000 | cut -d'|' -f1)|$(vc_res "$VC_R" v-2 100000 | cut -d'|' -f1)"

# --- 10-B3-C+D-R1. 6 h uploads, expiry, late assets: no release on time alone
VC_L=$(vc_unpublished b3cd-late)
VC_L1=$(vc_res "$VC_L" v-1 1000); VC_L1="${VC_L1##*|}"; vc_attach "$VC_L1" "now() + interval '5 hours'"   # 6 h upload, 1 h elapsed
VC_L2=$(vc_res "$VC_L" v-2 1000); VC_L2="${VC_L2##*|}"; vc_attach "$VC_L2" "now() + interval '1 hour'"    # 6 h upload, 5 h elapsed
VC_LH=$(vc_res "$VC_L" v-h 1000); VC_LH="${VC_LH##*|}"; vc_attach "$VC_LH" "now() + interval '20 minutes'" # HISTORICAL 1 h permission
VC_L1_EXP=$(vc_exp "$VC_L1"); VC_L2_EXP=$(vc_exp "$VC_L2"); VC_LH_EXP=$(vc_exp "$VC_LH")
vc_res "$VC_L" v-3 1000 >/dev/null   # runs the expiry sweep of this memorial
check "10-B3-C+D-R1: active 6 h uploads after 1 h and after 5 h survive the expiry sweep, deadlines untouched" "uploading|-|uploading|-|t|t" \
  "$(vc_status "$VC_L1")|$(vc_status "$VC_L2")|$([ "$VC_L1_EXP" = "$(vc_exp "$VC_L1")" ] && echo t || echo f)|$([ "$VC_L2_EXP" = "$(vc_exp "$VC_L2")" ] && echo t || echo f)"
check "10-B3-C+D-R1: a historical 1 h permission keeps its own deadline (never extended to 6 h) and stays usable until then" "uploading|-|t" \
  "$(vc_status "$VC_LH")|$([ "$VC_LH_EXP" = "$(vc_exp "$VC_LH")" ] && echo t || echo f)"
check "10-B3-C+D-R1: active uploads are counted as provider resources and as commercial places" "1|1|1|4|4" \
  "$(vc_holds "$VC_L1")|$(vc_holds "$VC_L2")|$(vc_holds "$VC_LH")|$(vc_occ "$VC_L" | cut -d'|' -f2)|$(vc_occ "$VC_L" | cut -d'|' -f3)"
vc_q "update memorial_videos set upload_expires_at = now() - interval '10 minutes' where id='$VC_LH';" >/dev/null   # its 1 h elapsed
VC_L4=$(vc_res "$VC_L" v-4 1000); VC_L4="${VC_L4##*|}"; vc_attach "$VC_L4" "now() - interval '1 minute'"   # 6 h elapsed
vc_res "$VC_L" v-5 1000 >/dev/null
check "10-B3-C+D-R1: expiry after 6 h (and of the historical 1 h permission) -> cancelled upload_expired; the active ones untouched" "cancelled|upload_expired|cancelled|upload_expired|uploading|-" \
  "$(vc_status "$VC_L4")|$(vc_status "$VC_LH")|$(vc_status "$VC_L1")"
check "10-B3-C+D-R1: an expired upload without proof of cleanup keeps counting (no release on the deadline alone)" "1|1" \
  "$(vc_holds "$VC_L4")|$(vc_holds "$VC_LH")"
VC_L6=$(vc_res "$VC_L" v-6 1000); VC_L6="${VC_L6##*|}"; vc_attach "$VC_L6" "now() + interval '5 hours'"
VC_L6_EXP=$(vc_exp "$VC_L6")
check "10-B3-C+D-R1: voluntary cancellation before expiry -> cancelled upload_cancelled, deadline unchanged, still counted until proof" "cancelled|cancelled|upload_cancelled|t|1" \
  "$(vc_q "select outcome from cancel_memorial_video_upload_v1('$(vc_owner "$VC_L")','$VC_L','$VC_L6');")|$(vc_status "$VC_L6")|$([ "$VC_L6_EXP" = "$(vc_exp "$VC_L6")" ] && echo t || echo f)|$(vc_holds "$VC_L6")"

# Reconciliation: terminal upload without asset -> claimed, verified at Mux (simulated), confirmed.
VC_L7=$(vc_res "$VC_L" v-7 1000); VC_L7="${VC_L7##*|}"; vc_attach "$VC_L7" "now() - interval '2 days'"
vc_res "$VC_L" v-8 1000 >/dev/null   # the expired upload is cancelled by this reservation
check "10-B3-C+D-R1: an upload expired 2 days ago (beyond the 24 h window) without proof still counts" "cancelled|upload_expired|1" \
  "$(vc_status "$VC_L7")|$(vc_holds "$VC_L7")"
check "10-B3-C+D-R1: the reconciliation claims the terminal upload-only row; a second claim during the lease does not" "1|0" \
  "$(vc_claim_one "$VC_L7")|$(vc_q "select count(*) from claim_memorial_videos_for_reconcile_v1(gen_random_uuid(), now(), 100, 600) c where c.video_id='$VC_L7';")"
check "10-B3-C+D-R1: the historical VID-07 reconciliation list offers the same row" "1" \
  "$(vc_q "select count(*) from list_memorial_videos_to_reconcile_v1(now() + interval '1 day', 200) l where l.video_id='$VC_L7';")"
vc_q "update memorial_videos set reconcile_claimed_until = now() - interval '1 second' where id='$VC_L7';" >/dev/null   # interrupted worker: lease over
check "10-B3-C+D-R1: interrupted reconciliation (lease expired, nothing confirmed) -> claimed again, still counted" "1|1" \
  "$(vc_claim_one "$VC_L7")|$(vc_holds "$VC_L7")"
vc_q "select confirm_memorial_video_deleted_v1('$VC_L7');" >/dev/null   # Mux upload verified timed_out/cancelled, no asset
vc_q "update memorial_videos set reconcile_claimed_until = null where id='$VC_L7';" >/dev/null
check "10-B3-C+D-R1: proof of cleanup AND window elapsed -> released, no longer claimed; the row stays (family sees why)" "0|0|cancelled|upload_expired" \
  "$(vc_holds "$VC_L7")|$(vc_claim_one "$VC_L7")|$(vc_status "$VC_L7")"
vc_q "select confirm_memorial_video_deleted_v1('$VC_L4');" >/dev/null
check "10-B3-C+D-R1: proof of cleanup but window NOT elapsed (expired 1 min ago) -> still counted (minimal surveillance)" "1" "$(vc_holds "$VC_L4")"
check "10-B3-C+D-R1: event AFTER the 24 h window on a released row -> delete_asset, no resurrection, counted and reconciled again" "delete_asset|as-$VC_L7|-|cancelled|upload_expired|1|1" \
  "$(vc_ev upload_asset_created "$VC_L7" null "reconcile:$VC_L7:asset_created")|$(vc_status "$VC_L7")|$(vc_holds "$VC_L7")|$(vc_claim_one "$VC_L7")"
vc_q "select confirm_memorial_video_deleted_v1('$VC_L7');" >/dev/null
check "10-B3-C+D-R1: ... the late asset's deletion confirmed -> released again; the same event replayed changes nothing" "0|duplicate|0" \
  "$(vc_holds "$VC_L7")|$(vc_ev upload_asset_created "$VC_L7" null "reconcile:$VC_L7:asset_created" | cut -d'|' -f1)|$(vc_holds "$VC_L7")"

# --- 10-B3-C+D-R2. Ambiguous creation (lost provider response): never released on time alone
VC_L9=$(vc_res "$VC_L" v-9 1000); VC_L9="${VC_L9##*|}"
vc_q "select fail_memorial_video_upload_v1('$VC_L9','hosting_unavailable');" >/dev/null
check "10-B3-C+D-R2: lost response (created at Mux, no id stored) -> errored, counted" "errored|hosting_unavailable|1" \
  "$(vc_status "$VC_L9")|$(vc_holds "$VC_L9")"
vc_q "update memorial_videos set updated_at = now() - interval '31 hours' where id='$VC_L9';" >/dev/null
check "10-B3-C+D-R2: ... STILL counted after 6 h + 24 h without reconciliation (30 h = minimal surveillance, never a proof)" "1" "$(vc_holds "$VC_L9")"
check "10-B3-C+D-R2: the ambiguous row is offered to the reconciliation by BOTH the claim and the historical list (symmetry)" "1|1" \
  "$(vc_q "select count(*) from list_memorial_videos_to_reconcile_v1(now() + interval '1 day', 200) l where l.video_id='$VC_L9';")|$(vc_claim_as "$VC_HOLDER" "$VC_L9")"
check "10-B3-C+D-R2: under lease -> ambiguous, no checkpoint yet; another holder -> not_claimed" "ambiguous||not_claimed" \
  "$(vc_q "select outcome||'|'||coalesce(checkpoint::text,'') from read_memorial_video_mux_scan_v1('$VC_HOLDER','$VC_L9');")|$(vc_q "select outcome from read_memorial_video_mux_scan_v1(gen_random_uuid(),'$VC_L9');")"
check "10-B3-C+D-R2: incomplete inventory -> checkpoint saved and read back, nothing confirmed, still counted" "saved|4|1|f" \
  "$(vc_q "select save_memorial_video_mux_scan_v1('$VC_HOLDER','$VC_L9','{\"page\":4}'::jsonb);")|$(vc_q "select checkpoint->>'page' from read_memorial_video_mux_scan_v1('$VC_HOLDER','$VC_L9');")|$(vc_holds "$VC_L9")|$(vc_q "select deleted_at is not null from memorial_videos where id='$VC_L9';")"
VC_L10=$(vc_res "$VC_L" v-10 1000); VC_L10="${VC_L10##*|}"; vc_attach "$VC_L10" "now() + interval '6 hours'"
check "10-B3-C+D-R2: an upload found by passthrough but already known to ANOTHER row -> conflict, nothing written" "conflict|-" \
  "$(vc_q "select record_memorial_video_upload_v1('$VC_HOLDER','$VC_L9','up-$VC_L10');")|$(vc_q "select coalesce(mux_upload_id,'-') from memorial_videos where id='$VC_L9';")"
check "10-B3-C+D-R2: malformed provider id -> invalid" "invalid" "$(vc_q "select record_memorial_video_upload_v1('$VC_HOLDER','$VC_L9','up/../x');")"
check "10-B3-C+D-R2: upload found and verified -> recorded (upper-bound deadline = failure + 6 h), status kept, checkpoint dropped, still counted" "recorded|up-found-$VC_L9|t|errored|hosting_unavailable|0|1" \
  "$(vc_q "select record_memorial_video_upload_v1('$VC_HOLDER','$VC_L9','up-found-$VC_L9');")|$(vc_q "select mux_upload_id from memorial_videos where id='$VC_L9';")|$(vc_q "select abs(extract(epoch from (upload_expires_at - (now() - interval '31 hours' + interval '6 hours')))) < 120 from memorial_videos where id='$VC_L9';")|$(vc_status "$VC_L9")|$(vc_q "select count(*) from memorial_video_mux_scans where video_id='$VC_L9';")|$(vc_holds "$VC_L9")"
check "10-B3-C+D-R2: ... the row is no longer ambiguous (absence can no longer be confirmed) and follows the ordinary path" "not_ambiguous|1" \
  "$(vc_q "select confirm_memorial_video_absent_v1('$VC_HOLDER','$VC_L9');")|$(vc_q "select count(*) from list_memorial_videos_to_reconcile_v1(now() + interval '1 day', 200) l where l.video_id='$VC_L9' and l.upload_id is not null;")"
vc_q "select confirm_memorial_video_deleted_v1('$VC_L9');" >/dev/null   # ordinary path: upload verified at Mux, no asset
check "10-B3-C+D-R2: ... cleanup proven and window after its last possible deadline elapsed -> released" "0" "$(vc_holds "$VC_L9")"

VC_A=$(vc_unpublished b3cd-ambiguous)   # a memorial of its own: VC_L is full (6 places)
VC_L11=$(vc_res "$VC_A" v-11 1000); VC_L11="${VC_L11##*|}"
vc_q "select cancel_memorial_video_upload_v1('$(vc_owner "$VC_A")','$VC_A','$VC_L11');" >/dev/null   # cancelled while the creation was in flight
vc_q "update memorial_videos set updated_at = now() - interval '31 hours' where id='$VC_L11';" >/dev/null
check "10-B3-C+D-R2: cancellation during an ambiguous creation -> cancelled, still counted after 31 h" "cancelled|upload_cancelled|1" \
  "$(vc_status "$VC_L11")|$(vc_holds "$VC_L11")"
check "10-B3-C+D-R2: absence cannot be confirmed without the lease" "not_claimed|1" \
  "$(vc_q "select confirm_memorial_video_absent_v1('$VC_HOLDER','$VC_L11');")|$(vc_holds "$VC_L11")"
vc_claim_as "$VC_HOLDER" "$VC_L11" >/dev/null
vc_q "update memorial_videos set reconcile_claimed_until = now() - interval '1 second' where id='$VC_L11';" >/dev/null
check "10-B3-C+D-R2: an EXPIRED lease proves nothing either (interrupted worker)" "not_claimed" \
  "$(vc_q "select confirm_memorial_video_absent_v1('$VC_HOLDER','$VC_L11');")"
vc_claim_as "$VC_HOLDER" "$VC_L11" >/dev/null
check "10-B3-C+D-R2: memorial permanently deleted meanwhile -> closed, nothing confirmed (left to the 11-C purge)" "closed" \
  "$($DB -t -A -c "begin;" -c "set local session_replication_role = replica;" -c "update memorials set status = 'archived', permanently_deleted_at = now() where id='$VC_A';" -c "set local session_replication_role = origin;" -c "select confirm_memorial_video_absent_v1('$VC_HOLDER','$VC_L11');" -c "rollback;" | grep -E '^(closed|confirmed|not_claimed|ambiguous)$')"
check "10-B3-C+D-R2: complete inventory without any upload -> absence confirmed (cancelled kept, deleted_at set), still counted during the minimal surveillance" "confirmed|cancelled|upload_cancelled|t|1" \
  "$(vc_q "select confirm_memorial_video_absent_v1('$VC_HOLDER','$VC_L11');")|$(vc_status "$VC_L11")|$(vc_q "select deleted_at is not null from memorial_videos where id='$VC_L11';")|$(vc_holds "$VC_L11")"
vc_q "update memorial_videos set updated_at = now() - interval '31 hours', reconcile_claimed_until = null where id='$VC_L11';" >/dev/null
check "10-B3-C+D-R2: proof AND surveillance elapsed -> released; no longer offered to the reconciliation" "0|0|0" \
  "$(vc_holds "$VC_L11")|$(vc_claim_one "$VC_L11")|$(vc_q "select count(*) from list_memorial_videos_to_reconcile_v1(now() + interval '1 day', 200) l where l.video_id='$VC_L11';")"
check "10-B3-C+D-R2: a late asset after the proof -> delete_asset, no resurrection, counted and reconciled again" "delete_asset|as-$VC_L11|-|cancelled|upload_cancelled|1|1" \
  "$(vc_ev upload_asset_created "$VC_L11" null)|$(vc_status "$VC_L11")|$(vc_holds "$VC_L11")|$(vc_claim_one "$VC_L11")"

VC_L12=$(vc_res "$VC_A" v-12 1000); VC_L12="${VC_L12##*|}"
VC_L12_REM=$(vc_q "select count(*) from request_memorial_video_removal_v1('$(vc_owner "$VC_A")','$VC_A','v-12');")
check "10-B3-C+D-R2: removal of a reservation whose creation is ambiguous (11-D marks it deleted WITHOUT any Mux check) -> still counted, reconciled even 31 h later" "1|deleted|t|f|1|1" \
  "$VC_L12_REM|$(vc_q "select status from memorial_videos where id='$VC_L12';")|$(vc_q "select deleted_at is not null from memorial_videos where id='$VC_L12';")|$(vc_q "select deletion_verified_at is not null from memorial_videos where id='$VC_L12';")|$(vc_q "update memorial_videos set updated_at = now() - interval '31 hours' where id='$VC_L12';" >/dev/null; vc_holds "$VC_L12")|$(vc_claim_as "$VC_HOLDER" "$VC_L12")"
check "10-B3-C+D-R2: ... absence verified -> confirmed, still deleted, released once the surveillance has elapsed" "confirmed|deleted|t|1|0" \
  "$(vc_q "select confirm_memorial_video_absent_v1('$VC_HOLDER','$VC_L12');")|$(vc_q "select status from memorial_videos where id='$VC_L12';")|$(vc_q "select deletion_verified_at is not null from memorial_videos where id='$VC_L12';")|$(vc_holds "$VC_L12")|$(vc_q "update memorial_videos set updated_at = now() - interval '31 hours' where id='$VC_L12';" >/dev/null; vc_holds "$VC_L12")"
VC_L13=$(vc_res "$VC_A" v-13 1000); VC_L13="${VC_L13##*|}"
vc_q "select count(*) from request_memorial_video_removal_v1('$(vc_owner "$VC_A")','$VC_A','v-13');" >/dev/null
vc_claim_as "$VC_HOLDER" "$VC_L13" >/dev/null
check "10-B3-C+D-R2: removed reservation whose upload IS found at Mux -> recorded, the unverified deletion is withdrawn (deletion_requested, deleted_at null), counted" "recorded|deletion_requested|f|1" \
  "$(vc_q "select record_memorial_video_upload_v1('$VC_HOLDER','$VC_L13','up-found-$VC_L13');")|$(vc_q "select status from memorial_videos where id='$VC_L13';")|$(vc_q "select deleted_at is not null from memorial_videos where id='$VC_L13';")|$(vc_holds "$VC_L13")"

# Saturation by expired uploads, effective release after proof.
VC_SAT=$(vc_unpublished b3cd-sat)
vc_settings "complete_video_slots=1, video_physical_rows_cap=2"
VC_S1=$(vc_res "$VC_SAT" v-1 1000); VC_S1="${VC_S1##*|}"; vc_attach "$VC_S1" "now() - interval '2 days'"
VC_S2=$(vc_res "$VC_SAT" v-1 1000); VC_S2="${VC_S2##*|}"; vc_attach "$VC_S2" "now() - interval '2 days'"
check "10-B3-C+D-R1 saturation: two expired uploads without proof fill the physical guard -> refused_physical_cap, nothing deleted" "refused_physical_cap|2|2" \
  "$(vc_res "$VC_SAT" v-1 1000 | cut -d'|' -f1)|$(vc_occ "$VC_SAT" | cut -d'|' -f2)|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_SAT';")"
vc_q "select confirm_memorial_video_deleted_v1('$VC_S1');" >/dev/null
check "10-B3-C+D-R1 saturation: one cleanup proven (window elapsed) -> exactly one admission possible again, the guard full again" "1|reserved|2" \
  "$(vc_occ "$VC_SAT" | cut -d'|' -f2)|$(vc_res "$VC_SAT" v-1 1000 | cut -d'|' -f1)|$(vc_occ "$VC_SAT" | cut -d'|' -f2)"
vc_settings "$VC_DEFAULTS"

# Saturation by ambiguous creations: time never frees a place; a proven absence does.
VC_SA=$(vc_unpublished b3cd-sat-amb)
vc_settings "complete_video_slots=1, video_physical_rows_cap=2"
for k in 1 2; do
  VC_SA_ID=$(vc_res "$VC_SA" v-1 1000); VC_SA_ID="${VC_SA_ID##*|}"
  vc_q "select fail_memorial_video_upload_v1('$VC_SA_ID','hosting_unavailable');" >/dev/null
  vc_q "update memorial_videos set updated_at = now() - interval '40 hours' where id='$VC_SA_ID';" >/dev/null
done
check "10-B3-C+D-R2 saturation: two ambiguous creations 40 h old fill the guard -> refused_physical_cap, nothing deleted" "refused_physical_cap|2|2" \
  "$(vc_res "$VC_SA" v-1 1000 | cut -d'|' -f1)|$(vc_occ "$VC_SA" | cut -d'|' -f2)|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_SA';")"
vc_claim_as "$VC_HOLDER" "$VC_SA_ID" >/dev/null
vc_q "select confirm_memorial_video_absent_v1('$VC_HOLDER','$VC_SA_ID');" >/dev/null
vc_q "update memorial_videos set updated_at = now() - interval '31 hours' where id='$VC_SA_ID';" >/dev/null
check "10-B3-C+D-R2 saturation: one absence proven (surveillance elapsed) -> exactly one admission again" "1|reserved|2" \
  "$(vc_occ "$VC_SA" | cut -d'|' -f2)|$(vc_res "$VC_SA" v-1 1000 | cut -d'|' -f1)|$(vc_occ "$VC_SA" | cut -d'|' -f2)"
vc_settings "$VC_DEFAULTS"

# --- S14. Draft composition guard (HD417) -------------------------------------
VC_G=$(vc_unpublished b3cd-draft)
VC_ITEMS() { vc_q "select jsonb_agg(jsonb_build_object('id','v-'||n,'title',null,'durationSeconds',60) order by n) from generate_series(1,$1) n;"; }
check "10-B3-C S14: a draft of 6 videos is accepted" "ok" \
  "$($DB -c "update memorial_drafts set content = content || jsonb_build_object('video', jsonb_build_object('items', '$(VC_ITEMS 6)'::jsonb)) where memorial_id='$VC_G';" >/dev/null 2>&1 && echo ok || echo refused)"
check "10-B3-C S14: growing the draft to 7 videos -> HD417, nothing written" "HD417|6" \
  "$($DB -v VERBOSITY=verbose -c "update memorial_drafts set content = content || jsonb_build_object('video', jsonb_build_object('items', '$(VC_ITEMS 7)'::jsonb)) where memorial_id='$VC_G';" 2>&1 | grep -o 'HD417' | head -1)|$(vc_q "select jsonb_array_length(content #> '{video,items}') from memorial_drafts where memorial_id='$VC_G';")"

# --- S18. Lowered settings: no retroactive effect, no-growth replacements ----
vc_settings "complete_video_slots=4, complete_video_total_ms=900000"
check "10-B3-C S18: settings lowered to 4 / 900 s -> nothing deleted, nothing unpublished (6 public, 6 ready)" "6|6" \
  "$(vc_public "$VC_P")|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_P' and status='ready';")"
check "10-B3-C S18: growth refused (a 7th or a new slot), even with free time" "refused_too_many|-" "$(vc_res "$VC_D" v-new 1000)"
VC_S18=$(vc_res "$VC_P" v-4 150000)
check "10-B3-C S18: a replacement at constant occupancy (same slot, not longer) is still reserved" "reserved" "${VC_S18%%|*}"
VC_S18="${VC_S18##*|}"; vc_attach "$VC_S18"
check "10-B3-C S18: ... and accepted on its MEASURED duration (150 s <= 200 s replaced)" "accepted|-|-|ready|-" \
  "$(vc_ev asset_ready "$VC_S18" 150000)|$(vc_status "$VC_S18")"
VC_S18B=$(vc_res "$VC_P" v-5 150000); VC_S18B="${VC_S18B##*|}"; vc_attach "$VC_S18B"
check "10-B3-C S18: a replacement that would GROW the total over the lowered cap (measured 250 s > 200 s) -> rejected" "rejected|as-$VC_S18B|-|rejected|over_total_duration" \
  "$(vc_ev asset_ready "$VC_S18B" 250000)|$(vc_status "$VC_S18B")"
check "10-B3-C S18: a replacement declared longer than the slot, over the lowered cap -> refused_duration before any upload" "refused_duration" \
  "$(vc_res "$VC_P" v-6 400000 | cut -d'|' -f1)"
check "10-B3-C S18: the historical draft of 6 videos may still be reordered and reduced (never declared corrupt)" "ok|ok|5" \
  "$($DB -c "update memorial_drafts set content = jsonb_set(content, '{video,items}', (select jsonb_agg(e order by e->>'id' desc) from jsonb_array_elements(content #> '{video,items}') e)) where memorial_id='$VC_G';" >/dev/null 2>&1 && echo ok || echo refused)|$($DB -c "update memorial_drafts set content = content || jsonb_build_object('video', jsonb_build_object('items', '$(VC_ITEMS 5)'::jsonb)) where memorial_id='$VC_G';" >/dev/null 2>&1 && echo ok || echo refused)|$(vc_q "select jsonb_array_length(content #> '{video,items}') from memorial_drafts where memorial_id='$VC_G';")"
check "10-B3-C S18: ... but may not grow back above the lowered cap (5 -> 6 refused, HD417)" "HD417" \
  "$($DB -v VERBOSITY=verbose -c "update memorial_drafts set content = content || jsonb_build_object('video', jsonb_build_object('items', '$(VC_ITEMS 6)'::jsonb)) where memorial_id='$VC_G';" 2>&1 | grep -o 'HD417' | head -1)"
vc_settings "$VC_DEFAULTS"

# --- Lowered settings between reservation and asset_ready --------------------
VC_B=$(vc_unpublished b3cd-between)
for i in 1 2 3 4; do vc_ready "$VC_B" "v-$i" 100000 >/dev/null; done
VC_B5=$(vc_res "$VC_B" v-5 100000); VC_B5="${VC_B5##*|}"; vc_attach "$VC_B5"
VC_B1=$(vc_res "$VC_B" v-1 90000); VC_B1="${VC_B1##*|}"; vc_attach "$VC_B1"
vc_settings "complete_video_slots=4"
check "10-B3-C decrease during upload: a NEW slot reserved under 6, ready after the cap fell to 4 -> rejected (too_many_videos), asset deleted" "rejected|as-$VC_B5|-|rejected|too_many_videos" \
  "$(vc_ev asset_ready "$VC_B5" 100000)|$(vc_status "$VC_B5")"
check "10-B3-C decrease during upload: a REPLACEMENT reserved before the decrease -> accepted (no growth); the unpublished old version is retired" "accepted|-|4" \
  "$(vc_ev asset_ready "$VC_B1" 90000 | cut -d'|' -f1,2)|$(vc_occ "$VC_B" | cut -d'|' -f3)"
vc_settings "$VC_DEFAULTS"
check "10-B3-C: settings restored -> the 5th slot can be reserved again (recovery after the decrease)" "reserved" \
  "$(vc_res "$VC_B" v-5 100000 | cut -d'|' -f1)"

# --- Historical memorial (3 videos under the former limits) -----------------
VC_H=$(vc_published b3cd-historic)
vc_settings "complete_video_slots=3, complete_video_total_ms=600000"
for i in 1 2 3; do vc_ready "$VC_H" "v-$i" 200000 >/dev/null; done
check "10-B3-C historical: under the former settings 3 / 600 s a 4th video is refused, as before" "refused_too_many" \
  "$(vc_res "$VC_H" v-4 1000 | cut -d'|' -f1)"
vc_republish "$VC_H"
vc_settings "$VC_DEFAULTS"
check "10-B3-C historical: after the extension the same memorial keeps its 3 public videos and may add 3 more" "3|reserved" \
  "$(vc_public "$VC_H")|$(vc_res "$VC_H" v-4 200000 | cut -d'|' -f1)"

# --- S11-A. Voluntary withdrawal then restoration, no purge ------------------
VC_W=$(vc_published b3cd-withdraw)
for i in 1 2 3 4 5 6; do vc_ready "$VC_W" "v-$i" 100000 >/dev/null; done
vc_republish "$VC_W"
VC_W_AUTH=$(vc_q "select o.auth_user_id from owners o join memorials m on m.owner_id=o.id where m.id='$VC_W';")
VC_W_REV=$(vc_q "select publication_visibility_revision from memorials where id='$VC_W';")
VC_W_ROWS=$(vc_q "select md5(string_agg(to_jsonb(v)::text, ',' order by v.id)) from memorial_videos v where v.memorial_id='$VC_W';")
check "10-B3-C S11-A: voluntary withdrawal -> confirmed; public access closed (0 video served)" "confirmed|0" \
  "$(vc_q "select set_memorial_withdrawal_v1('$VC_W','$(vc_owner "$VC_W")','$VC_W_AUTH',true,$VC_W_REV);")|$(vc_public "$VC_W")"
check "10-B3-C S11-A: ... the six videos are untouched (rows identical), no purge queued, nothing to delete at Mux" "t|0|0|6" \
  "$([ "$VC_W_ROWS" = "$(vc_q "select md5(string_agg(to_jsonb(v)::text, ',' order by v.id)) from memorial_videos v where v.memorial_id='$VC_W';")" ] && echo t || echo f)|$(vc_q "select count(*) from memorial_deletion_queue where memorial_id='$VC_W';")|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_W' and (status in ('deletion_requested','deleted') or deletion_requested_at is not null);")|$(vc_occ "$VC_W" | cut -d'|' -f3)"
check "10-B3-C S11-A: restoration -> the last authorised snapshot is public again, with its six videos" "confirmed|6" \
  "$(vc_q "select set_memorial_withdrawal_v1('$VC_W','$(vc_owner "$VC_W")','$VC_W_AUTH',false,$((VC_W_REV + 1)));")|$(vc_public "$VC_W")"

# --- S11-B. Permanent deletion: closure, inventory, purge, late events -------
VC_X=$(vc_unpublished b3cd-delete)
for i in 1 2 3 4 5 6; do vc_ready "$VC_X" "v-$i" 100000 >/dev/null; done
VC_XP=$(vc_res "$VC_X" v-1 100000); VC_XP="${VC_XP##*|}"; vc_attach "$VC_XP" "now() + interval '6 hours'"   # a 6 h upload still in flight
VC_XR=$(vc_res "$VC_X" v-2 100000); VC_XR="${VC_XR##*|}"   # reserved; its Mux upload will answer after the closure
VC_X_OWNER=$(vc_owner "$VC_X"); VC_X_AUTH=$(vc_q "select auth_user_id from owners where id='$VC_X_OWNER';")
VC_X_INTENT=$(vc_q "select (owner_memorial_deletion_v1('$VC_X','$VC_X_OWNER','$VC_X_AUTH','open','draft')->>'intent');")
check "10-B3-C S11-B: permanent deletion -> terminal closure" "closed" \
  "$(vc_q "select owner_memorial_deletion_v1('$VC_X','$VC_X_OWNER','$VC_X_AUTH','confirm','draft','$VC_X_INTENT')->>'outcome';")"
check "10-B3-C S11-B: closed -> no new reservation; the 8 provider resources stay counted until the purge is verified" "refused_archived|8" \
  "$(vc_res "$VC_X" v-9 1000 | cut -d'|' -f1)|$(vc_occ "$VC_X" | cut -d'|' -f2)"
check "10-B3-C+D-R1 S11-B: an upload created during the closure -> not_reserved (no address handed out), upload id kept for the purge, counted" "not_reserved|up-$VC_XR|1|0" \
  "$(vc_q "select attach_memorial_video_upload_v1('$VC_XR','up-$VC_XR', now() + interval '6 hours');")|$(vc_q "select mux_upload_id from memorial_videos where id='$VC_XR';")|$(vc_holds "$VC_XR")|$(vc_claim_one "$VC_XR")"
# Isolation: other suites leave purges queued in the same database; this
# memorial is put first in the claim order (next_attempt_at in the past)
# without touching any other row.
vc_q "update memorial_deletion_queue set storage_check_after=clock_timestamp()-interval '1 second', next_attempt_at=timestamptz '2000-01-01' where memorial_id='$VC_X';" >/dev/null
VC_CLAIM=$(vc_q "select claim_memorial_deletion_purge_v1()::text;")
check "10-B3-C S11-B: inventory -> the purge claim lists the provider objects of this memorial (in batches)" "$VC_X|4|true" \
  "$(echo "$VC_CLAIM" | python3 -c 'import json,sys; c=json.load(sys.stdin); print(c["memorial_id"]+"|"+str(len(c["videos"]))+"|"+str(c["videos_more"]).lower())')"
check "10-B3-C S11-B: interrupted purge (Mux unavailable) -> nothing marked verified, all still counted" "t|8" \
  "$(vc_q "select finish_memorial_deletion_purge_v1('$VC_X',($(printf "'%s'" "$VC_CLAIM")::jsonb->>'claim')::uuid,$(vc_q "select inventory_revision from memorial_deletion_queue where memorial_id='$VC_X';"),'mux_unavailable');")|$(vc_occ "$VC_X" | cut -d'|' -f2)"
check "10-B3-C S11-B: a late asset_ready after closure -> ignored; the video never comes back to life; inventory reopened" "ignored|-|-|uploading|t" \
  "$(vc_ev asset_ready "$VC_XP" 100000)|$(vc_q "select status from memorial_videos where id='$VC_XP';")|$(vc_q "select completed_at is null from memorial_deletion_queue where memorial_id='$VC_X';")"
vc_q "update memorial_deletion_queue set next_attempt_at=timestamptz '2000-01-01', claim_id=null, claim_until=null where memorial_id='$VC_X';" >/dev/null
for k in 1 2 3 4 5; do
  VC_CLAIM=$(vc_q "select coalesce(claim_memorial_deletion_purge_v1()::text,'null');")
  [ "$VC_CLAIM" = "null" ] && break
  VC_REV=$(vc_q "select inventory_revision from memorial_deletion_queue where memorial_id='$VC_X';")
  vc_q "select finish_memorial_deletion_purge_v1('$VC_X',($(printf "'%s'" "$VC_CLAIM")::jsonb->>'claim')::uuid,$VC_REV,'finished');" >/dev/null
  vc_q "update memorial_deletion_queue set next_attempt_at=timestamptz '2000-01-01' where memorial_id='$VC_X';" >/dev/null
done
check "10-B3-C S11-B: purge resumed to completion -> every provider object verified; only the upload created during the closure (6 h deadline + 24 h surveillance) still counted; no video playable" "1|1|0|0|t" \
  "$(vc_occ "$VC_X" | cut -d'|' -f2)|$(vc_holds "$VC_XR")|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_X' and deletion_verified_at is null;")|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_X' and status in ('ready','superseded');")|$(vc_q "select completed_at is not null from memorial_deletion_queue where memorial_id='$VC_X';")"
vc_q "update memorial_videos set upload_expires_at = now() - interval '25 hours' where id='$VC_XR';" >/dev/null   # its last deadline + 24 h elapsed
check "10-B3-C+D-R1 S11-B: purge verified AND surveillance elapsed -> nothing left counted" "0" "$(vc_occ "$VC_X" | cut -d'|' -f2)"
check "10-B3-C S11-B: an event after the completed purge -> ignored; no resurrection" "ignored|0" \
  "$(vc_ev asset_ready "$VC_XP" 100000 | cut -d'|' -f1)|$(vc_q "select count(*) from memorial_videos where memorial_id='$VC_X' and status in ('ready','superseded');")"

# --- S6 / S7. Concurrency (two sessions) --------------------------------------
VC_C=$(vc_unpublished b3cd-race)
for i in 1 2 3 4 5; do vc_ready "$VC_C" "v-$i" 100000 >/dev/null; done
VC_C_OWNER=$(vc_owner "$VC_C")
( vc_q "select pg_sleep(0.2); select outcome from reserve_memorial_video_upload_v1('$VC_C_OWNER','$VC_C','v-6a',1000);" | tail -1 > "$PGDATA_DIR/vc_r1" ) &
( vc_q "select pg_sleep(0.2); select outcome from reserve_memorial_video_upload_v1('$VC_C_OWNER','$VC_C','v-6b',1000);" | tail -1 > "$PGDATA_DIR/vc_r2" ) &
wait
check "10-B3-C S6: two simultaneous reservations for the 6th place -> exactly one reserved" "refused_too_many,reserved" \
  "$(sort "$PGDATA_DIR/vc_r1" "$PGDATA_DIR/vc_r2" | paste -sd, -)"
VC_C2=$(vc_unpublished b3cd-race2)
for i in 1 2 3 4; do vc_ready "$VC_C2" "v-$i" 200000 >/dev/null; done
VC_C2A=$(vc_res "$VC_C2" v-5 100000); VC_C2A="${VC_C2A##*|}"; vc_attach "$VC_C2A"
VC_C2B=$(vc_res "$VC_C2" v-6 100000); VC_C2B="${VC_C2B##*|}"; vc_attach "$VC_C2B"
( vc_q "select pg_sleep(0.2); select outcome from apply_memorial_video_event_v1('ev-race-a-$VC_C2A','asset_ready','$VC_C2A',null,'as-$VC_C2A','pb-$VC_C2A',300000);" | tail -1 > "$PGDATA_DIR/vc_a1" ) &
( vc_q "select pg_sleep(0.2); select outcome from apply_memorial_video_event_v1('ev-race-b-$VC_C2B','asset_ready','$VC_C2B',null,'as-$VC_C2B','pb-$VC_C2B',300000);" | tail -1 > "$PGDATA_DIR/vc_a2" ) &
wait
check "10-B3-C S7: two simultaneous final acceptances that together exceed 1 200 s measured -> one accepted, one rejected" "accepted,rejected|1100000" \
  "$(sort "$PGDATA_DIR/vc_a1" "$PGDATA_DIR/vc_a2" | paste -sd, -)|$(vc_occ "$VC_C2" | cut -d'|' -f4)"
