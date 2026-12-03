-- 11-E.3-A. Execute on a disposable migrated cluster only.
begin;
set local time zone 'UTC';
do $test$
declare
  subject uuid := gen_random_uuid();
  family uuid;
  other_family uuid;
  memorial uuid;
  other_memorial uuid;
  photo uuid := gen_random_uuid();
  waiting_photo uuid := gen_random_uuid();
  video uuid := gen_random_uuid();
  other_video uuid := gen_random_uuid();
  intent uuid;
  lease jsonb;
  resumed jsonb;
  photo_claim uuid;
  marker jsonb := '{"page":4}'::jsonb;
  safety_cutoff timestamptz := clock_timestamp() - interval '3 hours 15 minutes';
begin
  -- The complete harness also leaves synthetic terminal jobs from prior
  -- concurrency contracts. Defer those jobs only in this rolled-back fixture.
  update public.memorial_deletion_queue set next_attempt_at='infinity' where completed_at is null;
  assert not has_function_privilege('authenticated','public.memorial_deletion_storage_is_shared_v1(uuid)','execute');
  assert not has_function_privilege('authenticated','public.reserve_scheduled_media_cleanup_v1(uuid,uuid,uuid,timestamptz,boolean)','execute');
  assert not has_function_privilege('anon','public.request_memorial_deletion_mux_reconciliation_v1(uuid,bigint)','execute');
  assert has_function_privilege('service_role','public.verify_memorial_deletion_mux_identity_v1(uuid,uuid,bigint,uuid,text,text)','execute');
  insert into public.owners(auth_user_id,email) values(subject,'11e3a-family@example.test') returning id into family;
  insert into public.owners(auth_user_id,email) values(gen_random_uuid(),'11e3a-other@example.test') returning id into other_family;
  perform public.record_owner_email_verification_v1(subject,'11e3a-family@example.test','email_otp');
  select memorial_id into memorial from public.begin_guest_draft_transfer_v1(family,gen_random_uuid()::text,0,'light','fr');
  select memorial_id into other_memorial from public.begin_guest_draft_transfer_v1(other_family,gen_random_uuid()::text,0,'light','fr');
  insert into public.media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,created_at)
  values
    (photo,memorial,family,memorial||'/'||photo||'/original.webp','photo','gallery','ready','image/webp',100,clock_timestamp()-interval '1 day'),
    (waiting_photo,memorial,family,memorial||'/'||waiting_photo||'/original.webp','photo','hero','pending','image/webp',null,clock_timestamp()-interval '1 day');
  insert into public.memorial_videos(id,memorial_id,owner_id,draft_video_id)
    values(video,memorial,family,'v-test-video');
  insert into public.memorial_videos(id,memorial_id,owner_id,draft_video_id,mux_upload_id,mux_asset_id)
    values(other_video,other_memorial,other_family,'v-other-video','other-upload','other-asset');

  assert not public.scheduled_media_cleanup_prefix_is_safe_v1(memorial, waiting_photo), 'requires a durable cleanup claim';
  assert not exists (select from public.reserve_scheduled_media_cleanup_v1(memorial,family,photo,safety_cutoff,true)),
    'already finalized before publication stays outside abandoned reservation cleanup';

  -- Disposable legacy data fixtures. The normal writers keep their guards.
  perform set_config('session_replication_role','replica',true);
  update public.memorial_drafts set content=jsonb_build_object('legacy',jsonb_build_array(jsonb_build_object('photo',upper(waiting_photo::text))))
    where memorial_id=other_memorial;
  perform set_config('session_replication_role','origin',true);
  assert not exists (select from public.reserve_scheduled_media_cleanup_v1(memorial,family,waiting_photo,safety_cutoff,true)),
    'foreign draft preserves the pending photo and does not acquire a claim';
  assert not exists (select from public.pending_media_cleanup_claims where media_id=waiting_photo);
  update public.memorial_drafts set content='{}' where memorial_id=other_memorial;
  select claim_id into photo_claim
  from public.reserve_scheduled_media_cleanup_v1(memorial,family,waiting_photo,safety_cutoff,true);
  assert photo_claim is not null;
  assert public.scheduled_media_cleanup_prefix_is_safe_v1(memorial,waiting_photo);
  assert not public.scheduled_media_cleanup_prefix_is_safe_v1(other_memorial,waiting_photo);
  perform set_config('session_replication_role','replica',true);
  update public.memorial_drafts set content=jsonb_build_object('legacy',waiting_photo) where memorial_id=other_memorial;
  perform set_config('session_replication_role','origin',true);
  begin
    perform public.finish_scheduled_media_cleanup_v1(memorial,family,photo_claim);
    raise exception 'ambiguous photo cleanup was finalized';
  exception when serialization_failure then null;
  end;
  assert exists (select from public.pending_media_cleanup_claims where id=photo_claim and completed_at is null);
  update public.memorial_drafts set content='{}' where memorial_id=other_memorial;

  intent := (public.owner_memorial_deletion_v1(memorial,family,subject,'open','draft')->>'intent')::uuid;
  assert public.owner_memorial_deletion_v1(memorial,family,subject,'confirm','draft',intent)->>'outcome'='closed';
  update public.memorial_deletion_queue set storage_check_after=clock_timestamp()-interval '1 minute' where memorial_id=memorial;
  assert not public.scheduled_media_cleanup_prefix_is_safe_v1(memorial,waiting_photo), 'terminal worker owns the prefix now';

  perform set_config('session_replication_role','replica',true);
  insert into public.memorial_published_snapshots(memorial_id,content)
    values(other_memorial,jsonb_build_object('legacy',jsonb_build_array('https://example.invalid/'||memorial||'/'||photo||'/album-960.webp')));
  insert into public.messages(memorial_id,message_type,author_name,content,media_id)
    values(other_memorial,'photo','fixture',null,photo);
  perform set_config('session_replication_role','origin',true);
  lease := public.claim_memorial_deletion_purge_v1();
  assert (lease->>'storage_shared')::boolean, 'legacy published path and foreign contribution protect the prefix';
  assert not public.finish_memorial_deletion_purge_v1(memorial,(lease->>'claim')::uuid,(lease->>'revision')::bigint,'finished');
  assert (select last_result='storage_shared' and completed_at is null from public.memorial_deletion_queue where memorial_id=memorial);
  assert exists (select from public.media where id=photo);
  delete from public.messages where memorial_id=other_memorial;
  assert public.memorial_deletion_storage_is_shared_v1(memorial), 'legacy path alone protects the prefix';
  delete from public.memorial_published_snapshots where memorial_id=other_memorial;
  assert not public.memorial_deletion_storage_is_shared_v1(memorial), 'reconciliation can remove the obstruction';

  update public.memorial_deletion_queue set next_attempt_at=clock_timestamp()-interval '1 minute' where memorial_id=memorial;
  lease := public.claim_memorial_deletion_purge_v1();
  assert not (lease->>'storage_shared')::boolean;
  assert public.verify_memorial_deletion_mux_identity_v1(memorial,(lease->>'claim')::uuid,0,video,'our-upload',null);
  assert not public.verify_memorial_deletion_mux_identity_v1(memorial,(lease->>'claim')::uuid,0,video,'other-upload',null);
  assert not public.verify_memorial_deletion_mux_identity_v1(memorial,(lease->>'claim')::uuid,0,video,null,'other-asset');
  assert not public.verify_memorial_deletion_mux_identity_v1(memorial,(lease->>'claim')::uuid,0,other_video,null,'another');
  assert public.save_memorial_deletion_mux_scan_v1(memorial,(lease->>'claim')::uuid,0,marker);
  assert not public.request_memorial_deletion_mux_reconciliation_v1(memorial,0), 'active lease protected';
  update public.memorial_deletion_queue set claim_until=clock_timestamp()-interval '1 minute' where memorial_id=memorial;
  assert not public.save_memorial_deletion_mux_scan_v1(memorial,(lease->>'claim')::uuid,0,'{}');
  resumed := public.claim_memorial_deletion_purge_v1();
  assert resumed->>'claim' is distinct from lease->>'claim';
  assert public.read_memorial_deletion_mux_scan_v1(memorial,(resumed->>'claim')::uuid,0)->'checkpoint' = marker;
  assert public.finish_memorial_deletion_purge_v1(memorial,(resumed->>'claim')::uuid,0,'mux_inventory_incomplete');
  assert not public.request_memorial_deletion_mux_reconciliation_v1(memorial,1), 'operator request has a revision fence';
  assert public.request_memorial_deletion_mux_reconciliation_v1(memorial,0), 'operator can requeue after reconciling inventory';
  assert (select mux_scan is null and completed_at is null from public.memorial_deletion_queue where memorial_id=memorial);
  assert not public.request_memorial_deletion_mux_reconciliation_v1(other_memorial,0), 'active family never enters terminal reconciliation';
end
$test$;
rollback;
