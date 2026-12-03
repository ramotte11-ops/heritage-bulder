begin;
do $test$
declare
  epoch constant uuid := '9b1df332-5e14-4bf1-8c30-2a9619af9905';
  fingerprint constant text := repeat('a',64);
  first_auth uuid := gen_random_uuid();
  second_auth uuid := gen_random_uuid();
  third_auth uuid := gen_random_uuid();
  first_owner uuid;
  second_owner uuid;
  third_owner uuid;
  first_memorial uuid;
  second_memorial uuid;
  third_memorial uuid;
  video uuid := gen_random_uuid();
  first_intent uuid;
  second_intent uuid;
  third_intent uuid;
  storage_refs text[];
  mux_refs text[] := array['fixture-mux-resource'];
  storage_execution uuid;
  mux_execution uuid;
  snapshot jsonb;
begin
  assert not has_function_privilege('service_role','public.finish_ordinary_memorial_cleanup_v1(uuid)','execute');
  assert not has_function_privilege('service_role','public.resolve_ordinary_memorial_cleanup_v1(uuid,text,text[],text,text)','execute');
  assert not has_function_privilege('authenticated','public.begin_ordinary_memorial_cleanup_v2(uuid,uuid,text,text[])','execute');
  assert not has_table_privilege('service_role','public.memorial_ordinary_cleanup_executions','select');

  insert into public.owners(auth_user_id,email) values(first_auth,'r7-storage@example.test') returning id into first_owner;
  insert into public.owners(auth_user_id,email) values(second_auth,'r7-mux@example.test') returning id into second_owner;
  insert into public.owners(auth_user_id,email) values(third_auth,'r7-other@example.test') returning id into third_owner;
  select memorial_id into first_memorial from public.begin_guest_draft_transfer_v1(first_owner,gen_random_uuid()::text,0,'light','fr');
  select memorial_id into second_memorial from public.begin_guest_draft_transfer_v1(second_owner,gen_random_uuid()::text,0,'light','fr');
  select memorial_id into third_memorial from public.begin_guest_draft_transfer_v1(third_owner,gen_random_uuid()::text,0,'light','fr');
  insert into public.memorial_videos(id,memorial_id,owner_id,draft_video_id)
    values(video,second_memorial,second_owner,'v-r7-admission');
  first_intent := (public.owner_memorial_deletion_v1(first_memorial,first_owner,first_auth,'open','draft')->>'intent')::uuid;
  second_intent := (public.owner_memorial_deletion_v1(second_memorial,second_owner,second_auth,'open','draft')->>'intent')::uuid;
  third_intent := (public.owner_memorial_deletion_v1(third_memorial,third_owner,third_auth,'open','draft')->>'intent')::uuid;
  storage_refs := array[first_memorial||'/'||gen_random_uuid()||'/original.webp'];

  storage_execution := public.begin_ordinary_memorial_cleanup_v2(first_memorial,null,'storage-remove',storage_refs);
  mux_execution := public.begin_ordinary_memorial_cleanup_v2(null,video,'mux-delete-asset',mux_refs);
  assert storage_execution is not null and mux_execution is not null;
  assert public.begin_ordinary_memorial_cleanup_v2(first_memorial,null,'storage-remove',storage_refs) is null;
  perform public.mark_ordinary_memorial_cleanup_uncertain_v1(storage_execution);
  -- The second worker died before it could record the uncertainty.
  update public.memorial_ordinary_cleanup_executions set started_at=clock_timestamp()-interval '30 days' where id=mux_execution;
  assert not public.finish_ordinary_memorial_cleanup_v2(storage_execution);
  assert public.prepare_memorial_deletion_v2(first_memorial,first_owner,first_auth,'draft',first_intent,null,epoch,fingerprint)->>'outcome'='unavailable';
  assert public.prepare_memorial_deletion_v2(second_memorial,second_owner,second_auth,'draft',second_intent,null,epoch,fingerprint)->>'outcome'='unavailable';
  assert public.prepare_memorial_deletion_v2(third_memorial,third_owner,third_auth,'draft',third_intent,null,epoch,fingerprint)->>'outcome'='pending';
  assert not exists(select from public.memorial_deletion_tombstones where memorial_id in (first_memorial,second_memorial));

  snapshot := public.read_memorial_deletion_register_status_v1(epoch,fingerprint);
  assert (snapshot->>'ordinaryCleanupRunning')::integer=2 and (snapshot->>'ordinaryCleanupUncertain')::integer=1;
  assert (snapshot->>'oldestOrdinaryCleanupAt')::timestamptz < clock_timestamp()-interval '29 days';
  assert snapshot::text not like '%'||storage_execution||'%' and snapshot::text not like '%'||mux_refs[1]||'%';
  assert not public.resolve_ordinary_memorial_cleanup_v1(storage_execution,'storage-remove',storage_refs,'terminal',null);
  assert not public.resolve_ordinary_memorial_cleanup_v1(storage_execution,'storage-remove',storage_refs,'uncertain',repeat('c',64));
  assert not public.resolve_ordinary_memorial_cleanup_v1(storage_execution,'storage-remove',mux_refs,'terminal',repeat('c',64));
  assert public.resolve_ordinary_memorial_cleanup_v1(storage_execution,'storage-remove',storage_refs,'terminal',repeat('c',64));
  assert public.prepare_memorial_deletion_v2(first_memorial,first_owner,first_auth,'draft',first_intent,null,epoch,fingerprint)->>'outcome'='pending';
  assert public.prepare_memorial_deletion_v2(second_memorial,second_owner,second_auth,'draft',second_intent,null,epoch,fingerprint)->>'outcome'='unavailable';
  assert public.resolve_ordinary_memorial_cleanup_v1(mux_execution,'mux-delete-asset',mux_refs,'refused',repeat('c',64));
  assert public.prepare_memorial_deletion_v2(second_memorial,second_owner,second_auth,'draft',second_intent,null,epoch,fingerprint)->>'outcome'='pending';
  assert not exists(select from public.memorial_deletion_queue where memorial_id in (first_memorial,second_memorial,third_memorial));
  assert not exists(select from public.memorial_ordinary_cleanup_executions);
  raise notice 'B.7-R1: per-memorial admission, restart, owner closure fence, operator proof scope and privacy passed';
end;
$test$;
rollback;
