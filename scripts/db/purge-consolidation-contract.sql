-- Combined 10-B3 and 11-E.3-A.2 contract on the disposable cluster.
begin;
set local time zone 'UTC';
do $contract$
declare
  subject uuid := gen_random_uuid();
  other_subject uuid := gen_random_uuid();
  family uuid;
  other_family uuid;
  memorial uuid;
  other_memorial uuid;
  detached uuid := gen_random_uuid();
  unattached uuid := gen_random_uuid();
  old_photo uuid := gen_random_uuid();
  reserved uuid := gen_random_uuid();
  fresh uuid := gen_random_uuid();
  intent uuid;
  cleanup uuid;
  q_a jsonb;
  q_b jsonb;
  photos jsonb;
  occupancy integer;
begin
  -- Isolate the fixture from queues left by other synthetic scenarios.
  update public.memorial_deletion_queue set next_attempt_at='infinity' where completed_at is null;
  update public.post_publication_photo_cleanup set eligible_after='infinity';
  assert not has_function_privilege('authenticated','public.list_prepublication_detached_photos_v1(integer)','execute');
  assert not has_function_privilege('anon','public.claim_memorial_deletion_purge_pass_v1(uuid[])','execute');
  assert has_function_privilege('service_role','public.check_memorial_deletion_storage_claim_v1(uuid,uuid,bigint)','execute');
  insert into public.owners(auth_user_id,email) values(subject,'11e3a2-family@example.test') returning id into family;
  insert into public.owners(auth_user_id,email) values(other_subject,'11e3a2-other@example.test') returning id into other_family;
  perform public.record_owner_email_verification_v1(subject,'11e3a2-family@example.test','email_otp');
  perform public.record_owner_email_verification_v1(other_subject,'11e3a2-other@example.test','email_otp');
  select memorial_id into memorial from public.begin_guest_draft_transfer_v1(family,gen_random_uuid()::text,0,'light','fr');
  select memorial_id into other_memorial from public.begin_guest_draft_transfer_v1(other_family,gen_random_uuid()::text,0,'light','fr');
  insert into public.media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,created_at,updated_at)
    select id,memorial,family,memorial||'/'||id||'/original.webp','photo','gallery','ready','image/webp',100,
      clock_timestamp()-interval '1 day',clock_timestamp()-interval '1 day'
      from unnest(array[detached,unattached,old_photo,reserved]) id;
  insert into public.media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes)
    values(fresh,memorial,family,memorial||'/'||fresh||'/original.webp','photo','hero','pending','image/webp',null);
  photos := jsonb_build_object('gallery',jsonb_build_object('items',jsonb_build_array(
    jsonb_build_object('mediaId',detached),jsonb_build_object('mediaId',old_photo))));
  update public.memorial_drafts set content=photos where memorial_id=memorial;
  intent := public.declare_gallery_replacement_v1(memorial,family,old_photo);
  update public.gallery_replacement_intents set reserved_media_id=reserved where id=intent;
  update public.memorial_drafts set content=jsonb_set(photos,'{gallery,items}','[]') where memorial_id=memorial;
  assert (select eligible_after>clock_timestamp() from public.post_publication_photo_cleanup where media_id=detached),
    'saved removal starts a safety grace';
  assert not exists (select from public.post_publication_photo_cleanup where media_id in (reserved,unattached)),
    'unattached work is not evidence of detachment';
  update public.post_publication_photo_cleanup set eligible_after=statement_timestamp()-interval '1 minute'
    where media_id in (detached,old_photo);
  assert exists (select from public.list_prepublication_detached_photos_v1(25) where id=detached);
  assert not exists (select from public.list_prepublication_detached_photos_v1(25) where id in (old_photo,reserved,unattached));
  assert not exists (select from public.reserve_scheduled_media_cleanup_v1(memorial,family,old_photo,clock_timestamp(),true));
  assert not exists (select from public.reserve_scheduled_media_cleanup_v1(memorial,family,reserved,clock_timestamp(),true));
  assert not exists (select from public.reserve_scheduled_media_cleanup_v1(memorial,family,fresh,clock_timestamp()+interval '1 day',true)),
    'an optimistic caller cannot bypass the safety window';
  update public.memorial_drafts set content=photos where memorial_id=memorial;
  assert not exists (select from public.list_prepublication_detached_photos_v1(25) where id=detached),
    'reattachment survives a stale queued cleanup';
  update public.memorial_drafts set content=jsonb_set(photos,'{gallery,items}','[]') where memorial_id=memorial;
  update public.post_publication_photo_cleanup set eligible_after=statement_timestamp()-interval '1 minute' where media_id=detached;
  select gallery_rows into occupancy from public.read_gallery_physical_occupancy_v1(memorial);
  select claim_id into cleanup from public.reserve_scheduled_media_cleanup_v1(memorial,family,detached,clock_timestamp(),true);
  assert cleanup is not null, 'the persistently detached, mature photo is claimable after a new saved removal';
  assert (select gallery_rows from public.read_gallery_physical_occupancy_v1(memorial))=occupancy,
    'logical removal does not release physical capacity';
  assert public.scheduled_media_cleanup_prefix_is_safe_v1(memorial,detached);
  -- The local caller supplies simulated proof of physical absence here.
  perform public.finish_scheduled_media_cleanup_v1(memorial,family,cleanup);
  assert (select gallery_rows from public.read_gallery_physical_occupancy_v1(memorial))=occupancy-1;
  assert (select first_published_at is null from public.memorials where id=memorial);

  intent := (public.owner_memorial_deletion_v1(memorial,family,subject,'open','draft')->>'intent')::uuid;
  assert public.owner_memorial_deletion_v1(memorial,family,subject,'confirm','draft',intent)->>'outcome'='closed';
  intent := (public.owner_memorial_deletion_v1(other_memorial,other_family,other_subject,'open','draft')->>'intent')::uuid;
  assert public.owner_memorial_deletion_v1(other_memorial,other_family,other_subject,'confirm','draft',intent)->>'outcome'='closed';
  update public.memorial_deletion_queue set next_attempt_at=clock_timestamp()-interval '2 minutes',
    storage_check_after=clock_timestamp()-interval '2 minutes' where memorial_id=memorial;
  update public.memorial_deletion_queue set next_attempt_at=clock_timestamp()-interval '1 minute',
    storage_check_after=clock_timestamp()-interval '1 minute' where memorial_id=other_memorial;
  q_a := public.claim_memorial_deletion_purge_pass_v1(array[]::uuid[]);
  assert (q_a->>'memorial_id')::uuid=memorial;
  assert public.check_memorial_deletion_storage_claim_v1(memorial,(q_a->>'claim')::uuid,(q_a->>'revision')::bigint);
  assert not public.check_memorial_deletion_storage_claim_v1(other_memorial,(q_a->>'claim')::uuid,(q_a->>'revision')::bigint);
  perform public.finish_memorial_deletion_purge_v1(memorial,(q_a->>'claim')::uuid,(q_a->>'revision')::bigint,'mux_batch');
  q_b := public.claim_memorial_deletion_purge_pass_v1(array[memorial]);
  assert (q_b->>'memorial_id')::uuid=other_memorial, 'an immediately due prior dossier cannot monopolize the same pass';
  assert public.claim_memorial_deletion_purge_pass_v1(array[memorial,other_memorial]) is null;
  assert not public.check_memorial_deletion_storage_claim_v1(memorial,(q_a->>'claim')::uuid,(q_a->>'revision')::bigint),
    'closed lease cannot authorize Storage removal';
end
$contract$;
rollback;
