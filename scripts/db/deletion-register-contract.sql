begin;
do $test$
declare
  epoch constant uuid := '9b1df332-5e14-4bf1-8c30-2a9619af9905';
  subject uuid := gen_random_uuid();
  other_subject uuid := gen_random_uuid();
  family uuid;
  other_family uuid;
  memorial uuid;
  other_memorial uuid;
  absent uuid := gen_random_uuid();
  incident uuid := gen_random_uuid();
  intent uuid;
  claimed jsonb;
  second jsonb;
  third jsonb;
  sealed text;
  digest text;
  last_digest text;
  cut jsonb;
  receipts jsonb;
begin
  assert not has_function_privilege('service_role','public.owner_memorial_deletion_11c_internal(uuid,uuid,uuid,text,text,uuid,text,integer)','execute');
  assert not has_function_privilege('authenticated','public.claim_memorial_deletion_receipt_v1(uuid)','execute');
  assert not has_function_privilege('service_role','public.freeze_memorial_deletion_register_v1(uuid)','execute');
  assert not has_function_privilege('service_role','public.release_memorial_deletion_register_v1(uuid,uuid,bigint,text)','execute');
  insert into public.owners(auth_user_id,email) values(subject,'b5-test@example.test') returning id into family;
  insert into public.owners(auth_user_id,email) values(other_subject,'b5-other@example.test') returning id into other_family;
  select memorial_id into memorial from public.begin_guest_draft_transfer_v1(family,gen_random_uuid()::text,0,'light','fr');
  select memorial_id into other_memorial from public.begin_guest_draft_transfer_v1(other_family,gen_random_uuid()::text,0,'light','fr');
  intent := (public.owner_memorial_deletion_v1(memorial,family,subject,'open','draft')->>'intent')::uuid;
  assert public.owner_memorial_deletion_v1(memorial,family,subject,'confirm','draft',intent)->>'outcome'='refused';
  assert (select permanently_deleted_at is null from public.memorials where id=memorial);
  assert public.owner_memorial_deletion_v1(memorial,family,subject,'prepare','draft',intent)->>'outcome'='pending';
  assert public.owner_memorial_deletion_v1(memorial,family,subject,'prepare','draft',intent)->>'outcome'='pending';
  assert public.owner_memorial_deletion_v1(memorial,other_family,other_subject,'prepare','draft',intent)->>'outcome'='refused';
  assert exists(select from public.memorial_deletion_tombstones where memorial_id=memorial);
  assert not exists(select from public.memorial_deletion_queue where memorial_id=memorial);
  assert not public.claim_memorial_deletion_family_notice_v1(family,subject,intent);
  assert (select permanently_deleted_at is null from public.memorials where id=other_memorial);
  assert public.claim_memorial_deletion_receipt_v1(gen_random_uuid()) is null;
  claimed := public.claim_memorial_deletion_receipt_v1(epoch);
  assert claimed=public.claim_memorial_deletion_receipt_v1(epoch);
  assert (claimed->>'rank')::bigint=1;
  sealed := public.seal_memorial_deletion_receipt_v1(intent,'fixture:first');
  assert sealed=public.seal_memorial_deletion_receipt_v1(intent,'fixture:must-not-replace');
  digest := encode(sha256(convert_to(sealed,'UTF8')),'hex');
  assert not public.finish_memorial_deletion_receipt_v1(epoch,intent,repeat('0',64));
  begin
    perform public.freeze_memorial_deletion_register_v1(epoch);
    raise exception 'test: freeze accepted an unresolved receipt' using errcode='22000';
  exception when raise_exception then
    assert sqlerrm='memorial deletion register freeze unavailable';
  end;
  assert public.finish_memorial_deletion_receipt_v1(epoch,intent,digest);
  assert public.finish_memorial_deletion_receipt_v1(epoch,intent,digest);
  assert public.owner_memorial_deletion_v1(memorial,family,subject,'prepare','draft',intent)->>'outcome'='closed';
  assert not public.claim_memorial_deletion_family_notice_v1(other_family,other_subject,intent);
  assert public.claim_memorial_deletion_family_notice_v1(family,subject,intent);
  assert not public.claim_memorial_deletion_family_notice_v1(family,subject,intent);
  assert (select count(*)=1 from public.memorial_deletion_queue where memorial_id=memorial);
  cut := public.freeze_memorial_deletion_register_v1(epoch);
  assert (cut->>'rank')::bigint=1 and cut->>'digest'=digest;
  assert public.claim_memorial_deletion_receipt_v1(epoch) is null;

  -- Simulated authenticated suffix preserved outside the older restored DB.
  second := jsonb_build_object('rank',2,'id',gen_random_uuid(),'memorialId',other_memorial,
    'slug',null,'deletedAt',clock_timestamp(),'envelope','fixture:second','previousDigest',digest);
  last_digest := encode(sha256(convert_to(second->>'envelope','UTF8')),'hex');
  third := jsonb_build_object('rank',3,'id',gen_random_uuid(),'memorialId',absent,
    'slug','b5retired001','deletedAt',clock_timestamp(),'envelope','fixture:third','previousDigest',last_digest);
  last_digest := encode(sha256(convert_to(third->>'envelope','UTF8')),'hex');
  receipts := jsonb_build_array(claimed||jsonb_build_object('envelope',sealed),second,third);
  assert not public.release_memorial_deletion_register_v1(incident,epoch,3,last_digest);
  begin
    perform public.restore_memorial_deletion_register_v1(incident,epoch,3,repeat('f',64),receipts);
    raise exception 'test: invalid cut was accepted' using errcode='22000';
  exception when raise_exception then
    assert sqlerrm='incomplete restoration proof';
  end;
  assert (select permanently_deleted_at is null from public.memorials where id=other_memorial);
  perform public.restore_memorial_deletion_register_v1(incident,epoch,3,last_digest,receipts);
  perform public.restore_memorial_deletion_register_v1(incident,epoch,3,last_digest,receipts);
  assert (select permanently_deleted_at is not null from public.memorials where id=other_memorial);
  assert (select inventory_revision=0 from public.memorial_deletion_queue where memorial_id=other_memorial);
  assert not exists(select from public.memorials where id=absent);
  assert exists(select from public.memorial_deletion_tombstones where memorial_id=absent and slug='b5retired001');
  assert not exists(select from public.memorial_deletion_queue where memorial_id=absent);
  assert public.release_memorial_deletion_register_v1(incident,epoch,3,last_digest);
  raise notice '11-E.3-B.5: terminal preparation, legacy denial, receipt and replay contracts passed';
end;
$test$;
rollback;
