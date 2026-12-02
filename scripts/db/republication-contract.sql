-- Runs after a fresh local schema install, including in an isolated
-- production-shaped install without the two 06-F migrations.
begin;
do $test$
declare
  owner_id_test uuid;
  auth_test uuid := gen_random_uuid();
  mem uuid;
  ent uuid;
  hero uuid := gen_random_uuid();
  new_photo uuid := gen_random_uuid();
  first_video uuid;
  next_video uuid;
  msg uuid;
  basis jsonb;
  original jsonb;
  edit jsonb;
  version jsonb;
  row_before jsonb;
  msg_before jsonb;
  categories_before jsonb;
  public_at timestamptz;
  free_mem uuid;
  free_owner uuid;
  free_auth uuid := gen_random_uuid();
  free_hero uuid := gen_random_uuid();
  free_content jsonb;
begin
  assert not has_function_privilege('anon', 'public.read_memorial_republication_v1(uuid,uuid)', 'EXECUTE'), 'anonymous read ACL';
  assert not has_function_privilege('authenticated', 'public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)', 'EXECUTE'), 'authenticated write ACL';
  assert has_function_privilege('service_role', 'public.commit_memorial_republication_v1(uuid,uuid,jsonb,jsonb,jsonb)', 'EXECUTE'), 'service write ACL';

  insert into public.owners (auth_user_id, email) values (auth_test, '08c-complete@example.test') returning id into owner_id_test;
  perform public.record_owner_email_verification_v1(auth_test, '08c-complete@example.test', 'email_otp');
  insert into public.entitlements (access_level, source, offer_id) values ('complet','direct','intemporel') returning id into ent;
  insert into public.memorials (owner_id, entitlement_id, memorial_type, editorial_context, skin_id, skin_variant, language, status, slug)
  values (owner_id_test, ent, 'person', 'announcement', 'intemporel', 'light', 'fr', 'ready', '08c-complete')
  returning id into mem;
  insert into public.media (id, memorial_id, owner_id, storage_path, media_type, purpose, status, mime_type, size_bytes)
  values (hero, mem, owner_id_test, mem||'/'||hero||'/original.webp', 'photo','hero','ready','image/webp',100),
    (new_photo, mem, owner_id_test, mem||'/'||new_photo||'/original.webp', 'photo','gallery','ready','image/webp',100);

  original := jsonb_build_object('hero',jsonb_build_object('photo',jsonb_build_object('mediaId',hero))) ||
    '{"deathNotice":{"announcementText":"Avis initial"},"ceremony":{"date":"2026-10-02"},"guidedFlow":{"A00":{"status":"completed","answer":"yes"}},"personWords":{"text":"Ancien"},"contributions":{"features":{"condolences":true,"stories":true,"photos":true}},"video":{"items":[{"id":"v-one","title":"Vidéo","durationSeconds":12}]}}';
  update public.memorial_drafts set content = original where memorial_id = mem;
  insert into public.memorial_videos (memorial_id, owner_id, draft_video_id, status, verified_duration_ms, mux_asset_id, mux_playback_id)
  values (mem, owner_id_test, 'v-one', 'ready', 12000, '08c-asset-old', '08c-play-old') returning id into first_video;
  perform public.commit_memorial_publication_v2(mem, owner_id_test, 0, 'ready', null, 'fr', 'intemporel', 'light', '08c-complete', 'complet', original, original);

  select to_jsonb(m) into row_before from public.memorials m where m.id = mem;
  select published_at into public_at from public.memorial_published_snapshots where memorial_id = mem;
  assert (select playback_id from public.read_public_memorial_videos_v1('08c-complete')) = '08c-play-old', 'initial public video';
  insert into public.messages (memorial_id, message_type, author_name, content, status, visible, published_at)
    values (mem,'testimonial','Un proche','Souvenir conservé','published',true,clock_timestamp()) returning id into msg;
  perform public.set_contribution_categories_v1(owner_id_test, mem, true, false, true, 0);
  select to_jsonb(c) into categories_before from public.memorial_contribution_categories c where c.memorial_id = mem;
  select to_jsonb(m) into msg_before from public.messages m where m.id = msg;
  edit := original || '{"personWords":{"text":"Nouveau"},"deathNotice":{"announcementText":"Avis corrigé"},"traditions":{"entries":[{"id":"t-one","text":"Un souvenir"}]}}' ||
    jsonb_build_object('gallery', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('mediaId',new_photo,'caption','Légende'))));
  update public.memorial_drafts
     set content = edit || jsonb_build_object('contributions', content -> 'contributions'), revision = revision + 1
   where memorial_id = mem;

  basis := public.read_memorial_republication_v1(mem, owner_id_test);
  assert public.read_memorial_republication_v1(mem, gen_random_uuid()) is null;
  begin
    perform public.commit_memorial_republication_v1(mem, gen_random_uuid(), basis, edit, jsonb_build_object('v-one', first_video));
    raise exception 'wrong owner was accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.commit_memorial_republication_v1(mem, owner_id_test, basis,
      jsonb_set(edit,'{ceremony,date}','"2030-01-01"'),jsonb_build_object('v-one',first_video));
    raise exception 'locked content was accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.commit_memorial_republication_v1(mem, owner_id_test,basis,
      jsonb_set(edit,'{gallery,items,0,mediaId}',to_jsonb(hero)),jsonb_build_object('v-one',first_video));
    raise exception 'wrong media purpose was accepted';
  exception when check_violation then null;
  end;
  begin
    delete from public.owner_email_verifications where owner_id = owner_id_test;
    perform public.commit_memorial_republication_v1(mem, owner_id_test,basis,edit,jsonb_build_object('v-one',first_video));
    raise exception 'unverified actor was accepted';
  exception when sqlstate 'HV403' then null;
  end;

  insert into public.memorial_videos (memorial_id,owner_id,draft_video_id,status,created_at)
    values (mem,owner_id_test,'v-one','processing',clock_timestamp()) returning id into next_video;
  basis := public.read_memorial_republication_v1(mem,owner_id_test);
  begin
    perform public.commit_memorial_republication_v1(mem,owner_id_test,basis,edit,jsonb_build_object('v-one',next_video));
    raise exception 'pending video was accepted';
  exception when serialization_failure then null;
  end;
  assert (select playback_id from public.read_public_memorial_videos_v1('08c-complete')) = '08c-play-old';
  assert (select content from public.read_public_memorial_v1('08c-complete')) = original;
  assert (select published_at from public.memorial_published_snapshots where memorial_id = mem) = public_at;

  update public.memorial_videos set status = 'superseded' where id = first_video;
  update public.memorial_videos set status = 'ready', verified_duration_ms = 12000,
    mux_asset_id = '08c-asset-new', mux_playback_id = '08c-play-new' where id = next_video;
  assert (select playback_id from public.read_public_memorial_videos_v1('08c-complete')) = '08c-play-old';
  begin
    perform public.commit_memorial_republication_v1(mem,owner_id_test,basis,edit,jsonb_build_object('v-one',next_video));
    raise exception 'stale host version was accepted';
  exception when serialization_failure then null;
  end;
  basis := public.read_memorial_republication_v1(mem,owner_id_test);
  version := jsonb_build_object('v-one',next_video);
  perform public.commit_memorial_republication_v1(mem,owner_id_test,basis,edit,version);
  assert (select content from public.read_public_memorial_v1('08c-complete')) = edit;
  assert (select playback_id from public.read_public_memorial_videos_v1('08c-complete')) = '08c-play-new';
  assert (select to_jsonb(m) from public.memorials m where m.id = mem) = row_before;
  assert (select to_jsonb(m) from public.messages m where m.id = msg) = msg_before;
  assert (select to_jsonb(c) from public.memorial_contribution_categories c where c.memorial_id = mem) = categories_before;
  begin
    perform public.commit_memorial_republication_v1(mem,owner_id_test,basis,edit,version);
    raise exception 'stale snapshot was accepted';
  exception when serialization_failure then null;
  end;
  if row_before ? 'complete_until' then
    perform set_config('session_replication_role','replica',true);
    execute 'update public.memorials set first_published_at=now()-interval ''12 years'',
      complete_started_at=now()-interval ''10 years 1 month'', complete_until=now()-interval ''1 month'',
      complete_recovery_until=now()+interval ''2 months'', complete_archive_until=now()+interval ''14 months''
      where id=$1' using mem;
    perform set_config('session_replication_role','origin',true);
    basis := public.read_memorial_republication_v1(mem,owner_id_test);
    assert basis ->> 'open' = 'false';
    begin
      perform public.commit_memorial_republication_v1(mem,owner_id_test,basis,original,version);
      raise exception 'expired complete tribute was accepted';
    exception when check_violation then null;
    end;
  end if;

  insert into public.owners (auth_user_id,email) values (free_auth,'08c-free@example.test') returning id into free_owner;
  perform public.record_owner_email_verification_v1(free_auth,'08c-free@example.test','email_otp');
  select memorial_id into free_mem from public.create_free_memorial_v1(free_owner,'intemporel','light');
  perform public.anchor_free_memorial_v1(free_mem,free_owner);
  update public.memorials set language='fr', slug='08c-free', status='ready' where id = free_mem;
  insert into public.media (id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes)
    values (free_hero,free_mem,free_owner,free_mem||'/'||free_hero||'/original.webp','photo','hero','ready','image/webp',100);
  free_content := jsonb_build_object('hero',jsonb_build_object('photo',jsonb_build_object('mediaId',free_hero)));
  update public.memorial_drafts set content=free_content where memorial_id=free_mem;
  perform public.commit_memorial_publication_v2(free_mem,free_owner,0,'ready',null,'fr','intemporel','light','08c-free','avis',free_content,free_content);
  select to_jsonb(m) into row_before from public.memorials m where m.id=free_mem;
  basis := public.read_memorial_republication_v1(free_mem,free_owner);
  begin
    perform public.commit_memorial_republication_v1(free_mem,free_owner,basis,
      free_content || '{"gallery":{"items":[{},{},{},{},{},{},{}]}}','{}');
    raise exception 'seven gallery photos were accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.commit_memorial_republication_v1(free_mem,free_owner,basis,free_content || '{"video":{"items":[]}}','{}');
    raise exception 'free video was accepted';
  exception when check_violation then null;
  end;
  edit := free_content || '{"personWords":{"text":"Avis enrichi"}}';
  perform public.commit_memorial_republication_v1(free_mem,free_owner,basis,edit,'{}');
  assert (select to_jsonb(m) from public.memorials m where m.id=free_mem) = row_before;
  assert (select content from public.read_public_memorial_v1('08c-free')) = edit;
  perform set_config('session_replication_role','replica',true);
  update public.memorials set first_published_at=now()-interval '50 days',
    free_public_until=now()-interval '5 days', free_private_until=now()+interval '2 days' where id=free_mem;
  perform set_config('session_replication_role','origin',true);
  basis := public.read_memorial_republication_v1(free_mem,free_owner);
  assert basis ->> 'open' = 'false';
  begin
    perform public.commit_memorial_republication_v1(free_mem,free_owner,basis,free_content,'{}');
    raise exception 'expired free tribute was accepted';
  exception when check_violation then null;
  end;
  raise notice '08-C: republication contract passed';
end
$test$;
rollback;
