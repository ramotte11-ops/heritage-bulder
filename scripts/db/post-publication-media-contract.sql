-- 11-D is exercised against the ordinary owner RPCs on the disposable database.
begin;
do $contract$
declare
  auth_id uuid := gen_random_uuid();
  family uuid;
  entitlement uuid;
  memorial uuid;
  other_memorial uuid;
  other_entitlement uuid;
  hero_old uuid := gen_random_uuid();
  hero_new uuid := gen_random_uuid();
  gallery_old uuid := gen_random_uuid();
  temporary_photo uuid := gen_random_uuid();
  video_old uuid;
  late_video uuid;
  before_edit jsonb;
  changes jsonb;
  basis jsonb;
  stale_basis jsonb;
  commercial jsonb;
  revision bigint;
  first_at timestamptz;
  claim uuid;
  slug text := '11d000000001';
begin
  assert not has_function_privilege('authenticated','public.list_post_publication_photos_v1(integer)','execute');
  assert has_function_privilege('service_role','public.list_post_publication_photos_v1(integer)','execute');
  -- The discovery batch is bounded. Isolate this fixture from the candidates
  -- queued by earlier contracts and restore their rows on rollback.
  delete from public.post_publication_photo_cleanup;

  insert into public.owners(auth_user_id,email) values(auth_id,'11d-family@example.test') returning id into family;
  perform public.record_owner_email_verification_v1(auth_id,'11d-family@example.test','email_otp');
  insert into public.entitlements(access_level,source,offer_id)
    values ('complet','direct','intemporel') returning id into entitlement;
  select memorial_id into memorial from public.redeem_entitlement(entitlement,family,'person','intemporel','light');
  update public.memorials set status='ready',language='fr',slug='11d000000001',editorial_context='announcement' where id=memorial;
  insert into public.media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,created_at)
    values (hero_old,memorial,family,memorial||'/'||hero_old||'/original.webp','photo','hero','ready','image/webp',100,clock_timestamp()-interval '1 day'),
           (gallery_old,memorial,family,memorial||'/'||gallery_old||'/original.webp','photo','gallery','ready','image/webp',100,clock_timestamp()-interval '1 day');
  insert into public.memorial_videos(memorial_id,owner_id,draft_video_id,status,verified_duration_ms,mux_asset_id,mux_playback_id)
    values (memorial,family,'v-11d-public','ready',11000,'asset-11d-old','play-11d-old') returning id into video_old;
  before_edit := jsonb_build_object(
    'hero',jsonb_build_object('displayName','Camille Exemple','shortPhrase','Ancienne phrase',
      'photo',jsonb_build_object('mediaId',hero_old,'crop','{"focalX":0.5,"focalY":0.5,"zoom":1}'::jsonb)),
    'gallery',jsonb_build_object('items',jsonb_build_array(jsonb_build_object('mediaId',gallery_old,'caption','Souvenir')))
  ) || '{
    "guidedFlow":{"T08":{"status":"completed"},"A04":{"status":"completed","answer":"yes"}},
    "ceremony":{"date":"2026-10-02","venueName":"Chapelle","note":"Entrée principale"},
    "video":{"items":[{"id":"v-11d-public","title":"Souvenir","durationSeconds":11}]}
  }';
  update public.memorial_drafts set content=before_edit where memorial_id=memorial;
  perform public.commit_memorial_publication_v2(memorial,family,0,'ready',null,'fr','intemporel','light',slug,'complet',before_edit,before_edit);
  select m.first_published_at,jsonb_build_array(m.access_level,m.slug,m.first_published_at,m.complete_until,
    m.complete_started_at,m.entitlement_id) into first_at,commercial from public.memorials m where id=memorial;
  assert public.memorial_announced_ceremony_v1(memorial,family), 'announced ceremony';
  assert not public.memorial_announced_ceremony_v1(memorial,gen_random_uuid()), 'private ceremony flag';
  stale_basis := public.read_memorial_republication_v1(memorial,family);

  perform public.reserve_memorial_media_upload_v1(memorial,family,hero_new,memorial||'/'||hero_new||'/original.webp','hero','image/webp');
  perform public.finalize_memorial_media_upload_v1(memorial,family,hero_new,'hero','image/webp',100,100,100);
  perform public.reserve_memorial_media_upload_v1(memorial,family,temporary_photo,
    memorial||'/'||temporary_photo||'/original.webp','gallery','image/webp');
  assert not exists (select from public.list_post_publication_photos_v1(25) where id=temporary_photo);
  update public.media set created_at=clock_timestamp()-interval '1 day' where id=temporary_photo;
  update public.post_publication_photo_cleanup set eligible_after=clock_timestamp()-interval '1 second'
    where media_id=temporary_photo;
  assert exists (select from public.list_post_publication_photos_v1(25) where id=temporary_photo);
  select claim_id into claim from public.reserve_pending_media_cleanup_v1(memorial,family,temporary_photo,
    clock_timestamp()-interval '3 hours 15 minutes');
  perform public.finish_pending_media_cleanup_v1(memorial,family,claim);
  assert not exists (select from public.media where id=temporary_photo);
  perform public.commit_memorial_configuration_edit_v1(memorial,family,'published',first_at,'skinVariant','light','dark',array['configuration.skinVariant']);
  assert (select r.skin_variant from public.read_public_memorial_v1(slug) r)='light', 'private ambiance';
  begin
    perform public.commit_memorial_configuration_edit_v1(memorial,family,'published',first_at,'language','fr','en',array['configuration.language']);
    raise exception 'language mutation accepted';
  exception when check_violation then null;
  end;
  select d.revision into revision from public.memorial_drafts d where d.memorial_id=memorial;
  changes := jsonb_set(before_edit - array['gallery','video'],'{hero,photo}',
    jsonb_build_object('mediaId',hero_new,'crop','{"focalX":0.25,"focalY":0.5,"zoom":1.2}'::jsonb));
  changes := jsonb_set(changes #- '{hero,shortPhrase}','{ceremony,date}','"2026-10-03"');
  begin
    perform public.commit_memorial_draft_edit_v1(memorial,family,revision,'published',first_at,
      jsonb_set(changes,'{hero,displayName}','"Autre nom"'),'content.saved',array['content.hero.shortPhrase']);
    raise exception 'locked identity edited';
  exception when check_violation then null;
  end;
  begin
    perform public.commit_memorial_draft_edit_v1(memorial,gen_random_uuid(),revision,'published',first_at,
      changes,'content.saved',array['content.hero.photo.mediaId']);
    raise exception 'wrong owner edited';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.commit_memorial_draft_edit_v1(memorial,family,revision,'published',first_at,
      changes || '{"deathNotice":{"announcementText":"Ajout interdit"}}','content.saved',array['content.ceremony.date']);
    raise exception 'absent death notice was created';
  exception when check_violation then null;
  end;
  begin
    perform public.commit_memorial_draft_edit_v1(memorial,family,revision,'published',first_at,
      jsonb_set(changes,'{ceremony,date}','"2026-02-31"'),'content.saved',array['content.ceremony.date']);
    raise exception 'invalid calendar date accepted';
  exception when check_violation then null;
  end;
  assert not exists (select from public.request_memorial_video_removal_v1(family,memorial,'v-11d-public'));
  perform public.commit_memorial_draft_edit_v1(memorial,family,revision,'published',first_at,
    changes,'content.saved',array['content.hero.photo.mediaId','content.ceremony.date','content.video.items']);
  assert (select r.content from public.read_public_memorial_v1(slug) r)=before_edit, 'private draft separation';
  assert (select playback_id from public.read_public_memorial_videos_v1(slug))='play-11d-old';
  assert not exists (select from public.release_superseded_memorial_videos_v1(memorial,25)), 'public video retained';
  update public.post_publication_photo_cleanup set eligible_after=clock_timestamp()-interval '1 second'
    where media_id in (hero_old,gallery_old);
  assert not exists (select from public.list_post_publication_photos_v1(25) where id in (hero_old,gallery_old));
  begin
    perform public.commit_memorial_republication_v1(memorial,family,stale_basis,changes,'{}');
    raise exception 'stale confirmation accepted';
  exception when serialization_failure then null;
  end;

  assert public.set_memorial_withdrawal_v1(memorial,family,auth_id,true,0)='confirmed';
  basis := public.read_memorial_republication_v1(memorial,family);
  begin
    perform public.commit_memorial_republication_v1(memorial,family,basis,changes,'{}');
    raise exception 'withdrawn tribute republished';
  exception when check_violation then null;
  end;
  assert public.set_memorial_withdrawal_v1(memorial,family,auth_id,false,1)='confirmed';
  assert (select r.content from public.read_public_memorial_v1(slug) r)=before_edit, 'restore uses old public snapshot';

  basis := public.read_memorial_republication_v1(memorial,family);
  perform public.commit_memorial_republication_v1(memorial,family,basis,changes,'{}');
  assert (select r.skin_variant from public.read_public_memorial_v1(slug) r)='dark', 'published ambiance';
  assert (select r.content from public.read_public_memorial_v1(slug) r)=changes;
  assert not exists (select from public.read_public_memorial_videos_v1(slug));
  assert (select v.video_id from public.release_superseded_memorial_videos_v1(memorial,25) v)=video_old;
  assert (select status from public.memorial_videos where id=video_old)='deletion_requested';
  assert (select jsonb_build_array(m.access_level,m.slug,m.first_published_at,m.complete_until,
    m.complete_started_at,m.entitlement_id) from public.memorials m where id=memorial)=commercial;

  insert into public.entitlements(access_level,source,offer_id)
    values ('complet','direct','intemporel') returning id into other_entitlement;
  select memorial_id into other_memorial
    from public.redeem_entitlement(other_entitlement,family,'person','intemporel','light');
  update public.post_publication_photo_cleanup set eligible_after=clock_timestamp()-interval '1 second' where media_id=gallery_old;
  -- Model a shared legacy reference predating the new reference guard.
  perform set_config('session_replication_role','replica',true);
  update public.memorial_drafts set content=jsonb_build_object('gallery',before_edit -> 'gallery')
    where memorial_id=other_memorial;
  perform set_config('session_replication_role','origin',true);
  assert not exists (select from public.list_post_publication_photos_v1(25) where id=gallery_old);
  select d.revision into revision from public.memorial_drafts d where d.memorial_id=memorial;
  begin
    perform public.reserve_gallery_media_retirement_v1(memorial,family,gallery_old,revision);
    raise exception 'shared photograph was retired interactively';
  exception when check_violation then null;
  end;
  begin
    perform public.reserve_pending_media_cleanup_v1(memorial,family,gallery_old,null);
    raise exception 'shared photograph was claimed';
  exception when serialization_failure then null;
  end;
  update public.memorial_drafts set content='{}' where memorial_id=other_memorial;
  assert exists (select from public.list_post_publication_photos_v1(25) where id=gallery_old);

  -- A queued image restored to the draft is protected, even with a stale
  -- application-side snapshot of the sweep list.
  update public.post_publication_photo_cleanup set eligible_after=clock_timestamp()-interval '1 second' where media_id=hero_old;
  update public.memorial_drafts set content=jsonb_set(changes,'{hero,photo}',before_edit #> '{hero,photo}')
    where memorial_id=memorial;
  begin
    perform public.reserve_pending_media_cleanup_v1(memorial,family,hero_old,null);
    raise exception 'obsolete cleanup claimed a restored draft reference';
  exception when serialization_failure then null;
  end;
  update public.memorial_drafts set content=changes where memorial_id=memorial;
  update public.post_publication_photo_cleanup set eligible_after=clock_timestamp()-interval '1 second' where media_id=hero_old;
  select claim_id into claim from public.reserve_pending_media_cleanup_v1(memorial,family,hero_old,null);
  assert claim is not null;
  assert (select claim_id from public.reserve_pending_media_cleanup_v1(memorial,family,hero_old,null))=claim;
  begin
    update public.memorial_drafts set content=jsonb_set(changes,'{hero,photo}',before_edit #> '{hero,photo}')
      where memorial_id=memorial;
    raise exception 'active cleanup was bypassed';
  exception when serialization_failure then null;
  end;
  perform public.finish_pending_media_cleanup_v1(memorial,family,claim);
  assert not exists (select from public.media where id=hero_old);
  assert exists (select from public.media where id=hero_new);

  insert into public.memorial_videos(memorial_id,owner_id,draft_video_id,status,mux_upload_id)
    values (memorial,family,'v-11d-late','deleted','upload-11d-late') returning id into late_video;
  assert (select outcome from public.apply_memorial_video_event_v1('event-11d-late','upload_asset_created',
    late_video,'upload-11d-late','asset-11d-late',null,null))='delete_asset';
  assert (select status from public.memorial_videos where id=late_video)='deletion_requested';
  assert not exists (select from public.read_public_memorial_videos_v1(slug));
  raise notice '11-D private ambiance, Hero, ceremony, terminal snapshot and restartable photo and video safeguards passed';
end
$contract$;
rollback;
