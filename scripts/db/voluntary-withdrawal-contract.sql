-- Executed on a disposable database with 10-B2 and 11-B applied.
begin;
set local time zone 'UTC';
do $test$
declare
  auth_id uuid := gen_random_uuid();
  owner_id_test uuid;
  other_owner uuid;
  memorial uuid;
  slug_test text := '11b000000001';
  hero uuid := gen_random_uuid();
  photo uuid := gen_random_uuid();
  offering uuid := gen_random_uuid();
  message uuid;
  content_test jsonb;
  snapshot_before jsonb;
  memorial_before jsonb;
  draft_before jsonb;
  media_before jsonb;
  events_before jsonb;
  offering_before jsonb;
  basis jsonb;
  withdrawn_at timestamptz;
  outcome_test text;
  term_before jsonb;
  photo_path text;
  video uuid;
  video_before jsonb;
begin
  assert not has_function_privilege('anon', 'public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)', 'execute');
  assert not has_function_privilege('authenticated', 'public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)', 'execute');
  assert has_function_privilege('service_role', 'public.set_memorial_withdrawal_v1(uuid,uuid,uuid,boolean,bigint)', 'execute');
  assert not has_column_privilege('authenticated', 'public.memorials', 'voluntarily_withdrawn_at', 'update');
  assert not has_column_privilege('authenticated', 'public.memorials', 'publication_visibility_revision', 'update');

  insert into public.owners (auth_user_id,email) values (auth_id,'11b-free@example.test') returning id into owner_id_test;
  insert into public.owners (auth_user_id,email) values (gen_random_uuid(),'11b-other@example.test') returning id into other_owner;
  perform public.record_owner_email_verification_v1(auth_id,'11b-free@example.test','email_otp');
  select memorial_id into memorial from public.create_free_memorial_v1(owner_id_test,'intemporel','light');
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,true,0) = 'refused', 'unpublished';
  perform public.anchor_free_memorial_v1(memorial,owner_id_test);
  update public.memorials set language='fr',slug=slug_test,status='ready' where id=memorial;
  insert into public.media (id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes)
  values (hero,memorial,owner_id_test,memorial||'/'||hero||'/original.webp','photo','hero','ready','image/webp',100);
  content_test := jsonb_build_object('hero',jsonb_build_object('displayName','Camille Dupont','photo',
    jsonb_build_object('mediaId',hero,'crop','{"focalX":0.5,"focalY":0.4,"zoom":1}'::jsonb)))
    || '{"guidedFlow":{"T08":{"status":"completed"}},"contributions":{"features":{"condolences":true,"stories":true,"photos":true}}}';
  update public.memorial_drafts set content=content_test where memorial_id=memorial;
  perform public.commit_memorial_publication_v2(memorial,owner_id_test,0,'ready',null,'fr','intemporel','light',slug_test,'avis',content_test,content_test);
  assert (select content from public.read_public_memorial_v1(slug_test)) = content_test, 'published snapshot fixture';
  assert (select count(*) from public.read_public_media_term_v1(slug_test)) = 1, 'photo release fixture';
  assert (select count(*) from public.read_public_contributions_overview_v1(slug_test)) = 1, 'A15 fixture';
  select outcome, contribution_id into outcome_test, message
    from public.submit_contribution_v1(slug_test,'condolence','Un proche','En souvenir de Camille',gen_random_uuid());
  assert outcome_test = 'published', 'existing public contribution';
  photo_path := memorial||'/'||photo||'/original.webp';
  assert (select outcome from public.reserve_contribution_photo_v1(slug_test,photo,photo_path,'image/webp')) = 'reserved', 'pending photo fixture';
  assert (select outcome from public.record_symbolic_offering_v1(slug_test,'lys',offering)) = 'recorded', 'offering fixture';
  select to_jsonb(o) into offering_before from public.symbolic_offerings o where o.memorial_id=memorial;
  select to_jsonb(m) - array['updated_at','voluntarily_withdrawn_at','publication_visibility_revision']
    into memorial_before from public.memorials m where m.id=memorial;
  select to_jsonb(s) into snapshot_before from public.memorial_published_snapshots s where s.memorial_id=memorial;
  select to_jsonb(d) into draft_before from public.memorial_drafts d where d.memorial_id=memorial;
  select jsonb_agg(to_jsonb(md) order by md.id) into media_before from public.media md where md.memorial_id=memorial;
  select jsonb_agg(to_jsonb(e) order by e.id) into events_before from public.memorial_access_events e where e.owner_id=owner_id_test;
  basis := public.read_memorial_republication_v1(memorial,owner_id_test);
  assert basis ->> 'open' = 'true', 'open 08-C preview';
  assert public.set_memorial_withdrawal_v1(memorial,other_owner,auth_id,true,0) = 'refused', 'different owner';
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,gen_random_uuid(),true,0) = 'refused', 'different identity';
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,null,true,0) = 'refused', 'no identity';
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,true,0) = 'confirmed', 'withdraw free';
  select voluntarily_withdrawn_at into withdrawn_at from public.memorials where id=memorial;
  assert withdrawn_at is not null;
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,true,0) = 'confirmed', 'double click is idempotent';
  assert (select publication_visibility_revision = 1 and voluntarily_withdrawn_at = withdrawn_at from public.memorials where id=memorial);

  assert not exists (select from public.read_public_memorial_v1(slug_test)), 'page, gallery and public archives';
  assert not exists (select from public.read_public_media_term_v1(slug_test)), 'public photo issue and renewal gate';
  assert not exists (select from public.read_public_contributions_overview_v1(slug_test)), 'A15 overview and opening';
  assert not exists (select from public.read_public_contributions_v2(slug_test,24,clock_timestamp(),message,null)), 'A15 pagination';
  assert not exists (select from public.read_public_contributions_by_ids_v1(slug_test,array[message])), 'A15 lookup by id';
  assert (select outcome from public.submit_contribution_v1(slug_test,'condolence','Ancien formulaire','Doit être refusé',gen_random_uuid())) = 'refused';
  assert (select outcome from public.reserve_contribution_photo_v1(slug_test,hero,memorial||'/'||hero||'/original.webp','image/webp')) = 'refused';
  assert (select outcome from public.finalize_contribution_photo_v1(slug_test,photo,'Un proche',null,gen_random_uuid(),'image/webp',100,10,10)) = 'withdrawn';
  assert (select outcome from public.record_symbolic_offering_v1(slug_test,'lys',gen_random_uuid())) = 'refused';
  assert (select outcome from public.sign_symbolic_offering_v1(slug_test,offering,'Un proche')) = 'refused';
  begin
    perform public.commit_memorial_republication_v1(memorial,owner_id_test,basis,content_test || '{"personWords":{"text":"Ancien aperçu"}}','{}');
    raise exception 'stale 08-C preview was accepted';
  exception when check_violation then
    assert sqlerrm = 'memorial republication window closed';
  end;
  assert (select to_jsonb(m) - array['updated_at','voluntarily_withdrawn_at','publication_visibility_revision'] from public.memorials m where m.id=memorial) = memorial_before;
  assert (select to_jsonb(s) from public.memorial_published_snapshots s where s.memorial_id=memorial) = snapshot_before;
  assert (select to_jsonb(d) from public.memorial_drafts d where d.memorial_id=memorial) = draft_before;
  assert (select jsonb_agg(to_jsonb(md) order by md.id) from public.media md where md.memorial_id=memorial) = media_before;
  assert (select jsonb_agg(to_jsonb(e) order by e.id) from public.memorial_access_events e where e.owner_id=owner_id_test) = events_before;
  assert (select to_jsonb(o) from public.symbolic_offerings o where o.memorial_id=memorial) = offering_before;
  assert exists (select from public.messages where id=message and status='published');

  -- The family may prepare changes privately. Restore returns the original snapshot.
  update public.memorial_drafts set content=content || '{"personWords":{"text":"Brouillon privé"}}', revision=revision+1 where memorial_id=memorial;
  update public.media set status='pending' where id=hero;
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,false,1) = 'refused', 'missing public Hero';
  update public.media set status='ready' where id=hero;
  begin
    update public.memorial_published_snapshots set content=content #- '{hero,photo,crop}' where memorial_id=memorial;
    assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,false,1) = 'refused', 'incomplete public Hero';
    raise sqlstate 'HV011';
  exception when sqlstate 'HV011' then null;
  end;
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,false,1) = 'confirmed', 'restore free';
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,true,0) = 'refused', 'stale command after a full cycle';
  assert (select content from public.read_public_memorial_v1(slug_test)) = content_test;
  assert exists (select from public.read_public_contributions_by_ids_v1(slug_test,array[message]));
  assert (select to_jsonb(m) - array['updated_at','voluntarily_withdrawn_at','publication_visibility_revision'] from public.memorials m where m.id=memorial) = memorial_before;

  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,true,2) = 'confirmed';
  -- Advance only the disposable fixture's commercial clock.
  perform set_config('session_replication_role','replica',true);
  update public.memorials set first_published_at=clock_timestamp()-interval '46 days',
    free_public_until=clock_timestamp()-interval '1 day',
    free_private_until=clock_timestamp()+interval '44 days' where id=memorial;
  perform set_config('session_replication_role','origin',true);
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,false,3) = 'expired', 'free deadline passes during withdrawal';
  select voluntarily_withdrawn_at into withdrawn_at from public.memorials where id=memorial;
  assert (select outcome from public.upgrade_memorial_access_v1(memorial,owner_id_test,'direct_payment','11b-fixture-conversion')) = 'upgraded';
  assert (select voluntarily_withdrawn_at = withdrawn_at and publication_visibility_revision = 3
    and complete_started_at = access_level_changed_at
    and complete_until = complete_started_at + interval '10 years' from public.memorials where id=memorial);
  assert not exists (select from public.read_public_memorial_v1(slug_test)), 'conversion keeps the tribute private';
  select to_jsonb(m) - array['updated_at','voluntarily_withdrawn_at','publication_visibility_revision']
    into term_before from public.memorials m where m.id=memorial;
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,false,3) = 'confirmed', 'restore after conversion';
  insert into public.memorial_videos (memorial_id,owner_id,draft_video_id,status,verified_duration_ms,mux_asset_id,mux_playback_id)
  values (memorial,owner_id_test,'v-11b-fixture','ready',12000,'11b-dummy-asset','11b-fixture-playback') returning id into video;
  content_test := content_test || '{"video":{"items":[{"id":"v-11b-fixture","title":"Souvenir","durationSeconds":12}]}}';
  update public.memorial_drafts set content=content || jsonb_build_object('video',content_test -> 'video'),
    revision=revision+1 where memorial_id=memorial;
  basis := public.read_memorial_republication_v1(memorial,owner_id_test);
  perform public.commit_memorial_republication_v1(memorial,owner_id_test,basis,content_test,jsonb_build_object('v-11b-fixture',video));
  assert (select playback_id from public.read_public_memorial_videos_v1(slug_test)) = '11b-fixture-playback', 'Mux fixture initially readable';
  select to_jsonb(v) into video_before from public.memorial_videos v where v.id=video;
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,true,4) = 'confirmed', 'withdraw Premium';
  assert not exists (select from public.read_public_memorial_videos_v1(slug_test)), 'public Mux lookup';
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,false,5) = 'confirmed', 'restore Premium';
  assert (select playback_id from public.read_public_memorial_videos_v1(slug_test)) = '11b-fixture-playback';
  assert (select to_jsonb(v) from public.memorial_videos v where v.id=video) = video_before;
  assert (select to_jsonb(m) - array['updated_at','voluntarily_withdrawn_at','publication_visibility_revision']
    from public.memorials m where m.id=memorial) = term_before;
  assert (select content from public.read_public_memorial_v1(slug_test)) = content_test;
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,true,6) = 'confirmed';
  perform set_config('session_replication_role','replica',true);
  update public.memorials set first_published_at=clock_timestamp()-interval '12 years',
    complete_started_at=clock_timestamp()-interval '10 years 1 day',
    complete_until=clock_timestamp()-interval '1 day',
    complete_recovery_until=clock_timestamp()+interval '2 months',
    complete_archive_until=clock_timestamp()+interval '14 months' where id=memorial;
  perform set_config('session_replication_role','origin',true);
  assert public.set_memorial_withdrawal_v1(memorial,owner_id_test,auth_id,false,7) = 'expired', 'Premium deadline passes during withdrawal';
  raise notice '11-B: ACL, free and Premium, idempotency, public gates, preservation and conversion passed';
end
$test$;
rollback;
