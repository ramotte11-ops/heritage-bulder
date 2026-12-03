-- 11-C runs after the 10-B2 and 11-B migrations on the disposable database.
begin;
set local time zone 'UTC';
do $test$
declare
  auth_id uuid := gen_random_uuid();
  owner_id_test uuid;
  other_owner uuid;
  draft_id uuid;
  published_id uuid;
  entitlement uuid;
  hero uuid := gen_random_uuid();
  video uuid := gen_random_uuid();
  slug_test text := '11c000000001';
  guest_key text := gen_random_uuid()::text;
  intent uuid;
  attempt integer;
  opened jsonb;
  contents jsonb;
  q jsonb;
  next_claim jsonb;
  count_before integer;
  draft_terms jsonb;
  published_terms jsonb;
  discard uuid;
  restored_id uuid;
  another_draft uuid;
  reusable_entitlement uuid;
  retired_slug text := '11c000000002';
  deletion_time timestamptz;
  scenario text;
  variant integer := 0;
  variant_email text;
  register_epoch constant uuid := '9b1df332-5e14-4bf1-8c30-2a9619af9905';
  register_fingerprint constant text := repeat('a',64);
begin
  assert not has_function_privilege('authenticated','public.owner_memorial_deletion_v1(uuid,uuid,uuid,text,text,uuid,text,integer)','execute');
  assert not has_function_privilege('anon','public.finish_memorial_deletion_purge_v1(uuid,uuid,bigint,text)','execute');
  assert has_function_privilege('service_role','public.owner_memorial_deletion_v1(uuid,uuid,uuid,text,text,uuid,text,integer)','execute');
  assert not has_table_privilege('authenticated','public.memorials','delete');
  insert into public.owners(auth_user_id,email) values (auth_id,'11c-owner@example.test') returning id into owner_id_test;
  insert into public.owners(auth_user_id,email) values (gen_random_uuid(),'11c-other@example.test') returning id into other_owner;
  perform public.record_owner_email_verification_v1(auth_id,'11c-owner@example.test','email_otp');
  select memorial_id into draft_id from public.begin_guest_draft_transfer_v1(owner_id_test,guest_key,0,'light','fr');
  assert draft_id is not null;
  select active_free_drafts into count_before from public.owner_free_publication_status_v1(owner_id_test);
  select jsonb_build_array(free_anchor_at,free_publish_until,free_draft_until,free_draft_recovery_until)
    into draft_terms from public.memorials where id=draft_id;
  assert public.owner_memorial_deletion_v1(draft_id,other_owner,auth_id,'open','draft')->>'outcome'='refused';
  assert public.owner_memorial_deletion_v1(draft_id,owner_id_test,null,'open','draft')->>'outcome'='refused';
  opened := public.owner_memorial_deletion_v1(draft_id,owner_id_test,auth_id,'open','draft');
  intent := (opened->>'intent')::uuid;
  assert intent is not null;
  update public.memorial_drafts set revision=revision+1 where memorial_id=draft_id;
  assert public.prepare_memorial_deletion_v2(draft_id,owner_id_test,auth_id,'draft',intent,null,register_epoch,register_fingerprint)->>'outcome'='refused', 'stale autosave';
  intent := (public.owner_memorial_deletion_v1(draft_id,owner_id_test,auth_id,'open','draft')->>'intent')::uuid;
  update public.memorial_deletion_intents set expires_at=clock_timestamp()-interval '1 second' where id=intent;
  assert public.prepare_memorial_deletion_v2(draft_id,owner_id_test,auth_id,'draft',intent,null,register_epoch,register_fingerprint)->>'outcome'='refused', 'expired intention';
  opened := public.owner_memorial_deletion_v1(draft_id,owner_id_test,auth_id,'open','draft');
  intent := (opened->>'intent')::uuid;
  assert public.confirm_memorial_deletion_fixture(draft_id,owner_id_test,auth_id,'draft',intent)->>'outcome'='closed';
  assert public.owner_memorial_deletion_v1(draft_id,owner_id_test,auth_id,'confirm','draft',intent)->>'outcome'='refused', 'consumed intention';
  assert (select active_free_drafts from public.owner_free_publication_status_v1(owner_id_test))=count_before-1;
  assert (select jsonb_build_array(free_anchor_at,free_publish_until,free_draft_until,free_draft_recovery_until) from public.memorials where id=draft_id)=draft_terms;
  assert (select outcome from public.begin_guest_draft_transfer_v1(owner_id_test,guest_key,0,'light','fr'))='refused';
  assert (select outcome from public.preview_free_draft_save_v1(owner_id_test,guest_key))='refused';
  assert not exists (select from public.find_guest_draft_transfer_v1(owner_id_test,guest_key));
  assert (select outcome from public.complete_guest_draft_transfer_v1(owner_id_test,guest_key))='refused';
  begin
    update public.memorials set permanently_deleted_at=null,status='draft' where id=draft_id;
    raise exception 'terminal memorial reopened';
  exception when check_violation then null;
  end;
  assert (select outcome from public.upgrade_memorial_access_v1(draft_id,owner_id_test,'direct_payment','11c-refused'))='refused';
  q := public.claim_memorial_deletion_purge_v1();
  assert (q->>'memorial_id')::uuid=draft_id and (q->>'storage_due')::boolean=false;
  assert public.claim_memorial_deletion_purge_v1() is null, 'exclusive purge claim';
  assert not public.finish_memorial_deletion_purge_v1(draft_id,(q->>'claim')::uuid,0,'finished'), 'late-upload window';
  assert public.finish_memorial_deletion_purge_v1(draft_id,(q->>'claim')::uuid,0,'storage_pending');
  update public.memorial_deletion_queue set storage_check_after=clock_timestamp()-interval '1 second',
    next_attempt_at=clock_timestamp()-interval '1 second' where memorial_id=draft_id;
  q := public.claim_memorial_deletion_purge_v1();
  assert public.finish_memorial_deletion_purge_v1(draft_id,(q->>'claim')::uuid,0,'storage_unavailable');
  assert exists (select from public.memorial_drafts where memorial_id=draft_id), 'incomplete purge';
  update public.memorial_deletion_queue set next_attempt_at=clock_timestamp()-interval '1 second' where memorial_id=draft_id;
  q := public.claim_memorial_deletion_purge_v1();
  update public.memorial_deletion_queue set claim_until=clock_timestamp()-interval '1 second' where memorial_id=draft_id;
  next_claim := public.claim_memorial_deletion_purge_v1();
  assert (next_claim->>'claim') is distinct from (q->>'claim'), 'interrupted worker is replaced after lease expiry';
  assert not public.finish_memorial_deletion_purge_v1(draft_id,(q->>'claim')::uuid,0,'finished'), 'old interrupted worker cannot finish';
  assert public.finish_memorial_deletion_purge_v1(draft_id,(next_claim->>'claim')::uuid,0,'finished');
  assert not exists (select from public.memorial_drafts where memorial_id=draft_id);
  assert exists (select from public.guest_draft_transfers where memorial_id=draft_id and transfer_key=guest_key and media_map='{}');

  insert into public.entitlements(access_level,source,offer_id) values ('complet','direct','intemporel') returning id into entitlement;
  select memorial_id into published_id from public.redeem_entitlement(entitlement,owner_id_test,'person','intemporel','dark');
  update public.memorials set language='fr',slug=slug_test,status='ready' where id=published_id;
  insert into public.media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes)
  values (hero,published_id,owner_id_test,published_id||'/'||hero||'/original.webp','photo','hero','ready','image/webp',100);
  contents:=jsonb_build_object('hero',jsonb_build_object('displayName','11-C fixture','photo',jsonb_build_object('mediaId',hero,
    'crop','{"focalX":0.5,"focalY":0.5,"zoom":1}'::jsonb)))||'{"guidedFlow":{"T08":{"status":"completed"}}}';
  update public.memorial_drafts set content=contents where memorial_id=published_id;
  perform public.commit_memorial_publication_v2(published_id,owner_id_test,0,'ready',null,'fr','intemporel','dark',slug_test,'complet',contents,contents);
  insert into public.memorial_videos(id,memorial_id,owner_id,draft_video_id)
    values(video,published_id,owner_id_test,'v-11c-reservation');
  select jsonb_build_array(first_published_at,complete_started_at,complete_until,slug)
    into published_terms from public.memorials where id=published_id;
  assert exists (select from public.read_public_memorial_v1(slug_test));
  assert public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'open','draft')->>'outcome'='refused';
  assert public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'open','published',null,'wrong@example.test')->>'outcome'='refused';
  opened := public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'open','published',null,'11c-owner@example.test');
  intent := (opened->>'intent')::uuid;
  assert intent is not null;
  assert public.prepare_memorial_deletion_v2(published_id,owner_id_test,auth_id,'published',intent,'11c-owner@example.test',register_epoch,register_fingerprint)->>'outcome'='refused';
  assert public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'send','published',intent,'11c-owner@example.test')->>'outcome'='send';
  assert public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'send','published',intent,'11c-owner@example.test')->>'outcome'='limited';
  attempt := (public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'check','published',intent,'11c-owner@example.test')->>'attempt')::integer;
  assert public.owner_memorial_deletion_v1(published_id,owner_id_test,gen_random_uuid(),'prove','published',intent,'11c-owner@example.test',attempt)->>'outcome'='refused';
  assert public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'prove','published',intent,'11c-owner@example.test',attempt)->>'outcome'='verified';
  assert exists (select from public.read_public_memorial_v1(slug_test)), 'OTP alone never deletes';
  update public.memorial_deletion_intents set proof_at=clock_timestamp()-interval '5 minutes' where id=intent;
  assert public.prepare_memorial_deletion_v2(published_id,owner_id_test,auth_id,'published',intent,'11c-owner@example.test',register_epoch,register_fingerprint)->>'outcome'='refused', 'expired proof';
  update public.memorial_deletion_intents set proof_at=null where id=intent;
  attempt := (public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'check','published',intent,'11c-owner@example.test')->>'attempt')::integer;
  assert public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'prove','published',intent,'11c-owner@example.test',attempt)->>'outcome'='verified';
  assert public.confirm_memorial_deletion_fixture(published_id,owner_id_test,auth_id,'published',intent,'11c-owner@example.test')->>'outcome'='closed';
  assert not exists (select from public.read_public_memorial_v1(slug_test));
  assert not exists (select from public.read_public_media_term_v1(slug_test));
  assert (select outcome from public.record_symbolic_offering_v1(slug_test,'lys',gen_random_uuid()))='refused';
  assert public.set_memorial_withdrawal_v1(published_id,owner_id_test,auth_id,false,0)='refused';
  assert (select jsonb_build_array(first_published_at,complete_started_at,complete_until,slug) from public.memorials where id=published_id)=published_terms;
  perform set_config('request.jwt.claim.sub',auth_id::text,true);
  set local role authenticated;
  assert not exists (select from public.memorials where id=published_id), 'owner or Builder RLS';
  assert not exists (select from public.memorial_drafts where memorial_id=published_id), 'owner draft RLS';
  reset role;
  begin
    select memorial_id into discard from public.redeem_entitlement(entitlement,owner_id_test,'person','intemporel','dark');
    raise exception 'a redeemed entitlement was replayed after deletion';
  exception when sqlstate 'HH409' then null;
  end;
  assert (select status from public.entitlements where id=entitlement)='redeemed';

  -- The old queue revision cannot finish after a signed late asset event.
  update public.memorial_deletion_queue set storage_check_after=clock_timestamp()-interval '1 second' where memorial_id=published_id;
  q := public.claim_memorial_deletion_purge_v1();
  assert (q->>'memorial_id')::uuid=published_id;
  assert (select outcome from public.apply_memorial_video_event_v1('11c-event','upload_asset_created',video,
    '11c-upload','11c-asset',null,null))='ignored';
  assert not public.finish_memorial_deletion_purge_v1(published_id,(q->>'claim')::uuid,0,'finished');
  q := public.claim_memorial_deletion_purge_v1();
  assert q #>> '{videos,0,asset_id}'='11c-asset';
  assert public.finish_memorial_deletion_purge_v1(published_id,(q->>'claim')::uuid,1,'finished');
  assert not exists (select from public.media where memorial_id=published_id);
  assert not exists (select from public.memorial_published_snapshots where memorial_id=published_id);
  assert exists (select from public.memorial_videos where id=video and status='deleted' and mux_playback_id is null);
  assert (select slug from public.memorials where id=published_id)=slug_test;

  -- Simulate a backup that retained a destination but predates its deletion.
  insert into public.entitlements(access_level,source,offer_id) values ('complet','direct','intemporel')
    returning id into reusable_entitlement;
  insert into public.memorials(owner_id,entitlement_id,memorial_type,skin_id,skin_variant)
    values(owner_id_test,reusable_entitlement,'person','intemporel','light') returning id into restored_id;
  deletion_time := clock_timestamp()-interval '1 day';
  perform public.replay_memorial_deletion_tombstone_v1(restored_id,retired_slug,deletion_time);
  assert (select permanently_deleted_at from public.memorials where id=restored_id)=deletion_time;
  assert exists (select from public.memorial_deletion_queue where memorial_id=restored_id and completed_at is null);
  begin
    perform public.redeem_entitlement(reusable_entitlement,owner_id_test,'person','intemporel','light');
    raise exception 'late activation consumed a key for a deleted destination';
  exception when sqlstate 'HH409' then null;
  end;
  assert (select status from public.entitlements where id=reusable_entitlement)='available';
  select memorial_id into another_draft from public.create_free_memorial_v1(owner_id_test,'intemporel','light');
  assert another_draft is not null;
  begin
    update public.memorials set slug=retired_slug where id=another_draft;
    raise exception 'retired slug was reused';
  exception when check_violation then null;
  end;

  foreach scenario in array array['withdrawn','expired'] loop
    variant := variant+1;
    slug_test := '11c00000000'||(variant+2)::text;
    variant_email := '11c-'||scenario||'@example.test';
    auth_id := gen_random_uuid();
    insert into public.owners(auth_user_id,email) values(auth_id,variant_email) returning id into owner_id_test;
    perform public.record_owner_email_verification_v1(auth_id,variant_email,'email_otp');
    select memorial_id into published_id from public.create_free_memorial_v1(owner_id_test,'intemporel','light');
    perform public.anchor_free_memorial_v1(published_id,owner_id_test);
    contents := '{"hero":{"displayName":"11-C recovery fixture"}}';
    update public.memorials set language='fr',slug=slug_test,status='ready' where id=published_id;
    update public.memorial_drafts set content=contents where memorial_id=published_id;
    perform public.commit_memorial_publication_v2(published_id,owner_id_test,0,'ready',null,'fr','intemporel','light',slug_test,'avis',contents,contents);
    if scenario='withdrawn' then
      assert public.set_memorial_withdrawal_v1(published_id,owner_id_test,auth_id,true,0)='confirmed';
    else
      perform set_config('session_replication_role','replica',true);
      update public.memorials set first_published_at=clock_timestamp()-interval '46 days',
        free_public_until=clock_timestamp()-interval '1 day',
        free_private_until=clock_timestamp()+interval '44 days' where id=published_id;
      perform set_config('session_replication_role','origin',true);
    end if;
    assert not exists (select from public.read_public_memorial_v1(slug_test)), scenario;
    assert exists (select from public.memorial_published_snapshots where memorial_id=published_id), scenario;
    intent := (public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'open','published',null,variant_email)->>'intent')::uuid;
    assert intent is not null, scenario;
    assert public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'send','published',intent,variant_email)->>'outcome'='send';
    attempt := (public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'check','published',intent,variant_email)->>'attempt')::integer;
    assert public.owner_memorial_deletion_v1(published_id,owner_id_test,auth_id,'prove','published',intent,variant_email,attempt)->>'outcome'='verified';
    assert public.confirm_memorial_deletion_fixture(published_id,owner_id_test,auth_id,'published',intent,variant_email)->>'outcome'='closed';
    assert (select count(*) from public.memorials where owner_id=owner_id_test and permanently_deleted_at is null)=0, 'last tribute';
    assert exists (select from public.owners where id=owner_id_test), 'owner account stays';
  end loop;
  assert exists (select from public.memorials where id=another_draft and permanently_deleted_at is null);
  raise notice '11-C security, all four lifecycle states, preserved rights, terminal access, lease takeover, late Mux and isolated restore passed';
end
$test$;
rollback;

begin;
do $volume$
declare
  auth_id uuid := gen_random_uuid();
  owner_id_test uuid;
  memorial uuid;
  intent uuid;
  claim jsonb;
begin
  insert into public.owners(auth_user_id,email) values(auth_id,'11c-video-volume@example.test') returning id into owner_id_test;
  select memorial_id into memorial from public.create_free_memorial_v1(owner_id_test,'intemporel','light');
  insert into public.memorial_videos(memorial_id,owner_id,draft_video_id)
    select memorial,owner_id_test,'v-volume-fixture-'||n from generate_series(1,6) n;
  intent := (public.owner_memorial_deletion_v1(memorial,owner_id_test,auth_id,'open','draft')->>'intent')::uuid;
  assert public.confirm_memorial_deletion_fixture(memorial,owner_id_test,auth_id,'draft',intent)->>'outcome'='closed';
  update public.memorial_deletion_queue set storage_check_after=clock_timestamp()-interval '1 second'
    where memorial_id=memorial;
  claim := public.claim_memorial_deletion_purge_v1();
  assert jsonb_array_length(claim->'videos')=4 and (claim->>'videos_more')::boolean;
  assert public.finish_memorial_deletion_purge_v1(memorial,(claim->>'claim')::uuid,0,'finished');
  assert exists (select from public.memorial_deletion_queue where memorial_id=memorial
    and completed_at is null and last_result='mux_batch');
  claim := public.claim_memorial_deletion_purge_v1();
  assert jsonb_array_length(claim->'videos')=2 and not (claim->>'videos_more')::boolean;
  assert public.finish_memorial_deletion_purge_v1(memorial,(claim->>'claim')::uuid,0,'finished');
  assert (select count(*) from public.memorial_videos where memorial_id=memorial and status='deleted')=6;
  raise notice '11-C volume: all six video references processed in two claims';
end
$volume$;
rollback;
