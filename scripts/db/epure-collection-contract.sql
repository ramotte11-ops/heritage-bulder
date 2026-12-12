-- 13-L1 (Chef 13) — Épure collection foundation and D-B4 (private collection
-- distinct from the published one), exercised against the ordinary owner
-- RPCs on the disposable database, inside one transaction rolled back at
-- the end. Role-based checks (service_role / authenticated / anon), races
-- and the historical upgrade live in epure-collection-contract.sh.
begin;
do $contract$
declare
  auth_id uuid := gen_random_uuid();
  family uuid;
  intruder uuid;
  entitlement uuid;
  memorial uuid;
  cultural_entitlement uuid;
  cultural uuid;
  free_created record;
  transfer record;
  before_edit jsonb;
  basis jsonb;
  stale_basis jsonb;
  commercial jsonb;
  identity jsonb;
  first_at timestamptz;
  pub_slug text := 'e0e000000001';
  hero_photo uuid := gen_random_uuid();
  audit_before bigint;
begin
  -- Catalogue: the column, the seed and the CHECK accept exactly the five skins.
  assert (select count(*) from pg_constraint where conname in ('memorials_skin_id_check','memorial_published_snapshots_skin_id_check')
           and pg_get_constraintdef(oid) like '%''epure''::text%') = 2, 'epure accepted by both checks';
  begin
    insert into public.owners(auth_user_id,email) values(gen_random_uuid(),'13l1-bad@example.test') returning id into intruder;
    insert into public.entitlements(access_level,source,offer_id) values ('complet','direct','intemporel') returning id into entitlement;
    perform public.redeem_entitlement(entitlement,intruder,'person','minimaliste','light');
    raise exception 'unknown collection accepted';
  exception when check_violation then null;
  end;

  insert into public.owners(auth_user_id,email) values(auth_id,'13l1-family@example.test') returning id into family;
  perform public.record_owner_email_verification_v1(auth_id,'13l1-family@example.test','email_otp');
  insert into public.owners(auth_user_id,email) values(gen_random_uuid(),'13l1-intruder@example.test') returning id into intruder;

  -- Free creation: Épure is a valid collection of the free Intemporel offer;
  -- cultural skins stay out of the free path; the variant is kept as given.
  select * into free_created from public.create_free_memorial_v1(family,'epure','dark');
  assert free_created.outcome = 'created', 'free epure creation';
  assert (select skin_id || '/' || skin_variant from public.memorials where id = free_created.memorial_id) = 'epure/dark',
    'stored variant kept for a later return to Intemporel';
  begin
    perform public.create_free_memorial_v1(family,'musulman','light');
    raise exception 'cultural free creation accepted';
  exception when check_violation or invalid_parameter_value then null;
  end;
  update public.memorials set status='archived' where id = free_created.memorial_id;

  -- Guest transfer v2: null = Intemporel (v1 behaviour), epure carried, others refused.
  select * into transfer from public.begin_guest_draft_transfer_v2(family,gen_random_uuid()::text,0,'light','fr',null);
  assert transfer.outcome = 'created'
     and (select skin_id from public.memorials where id = transfer.memorial_id) = 'intemporel', 'v2 null -> intemporel';
  update public.memorials set status='archived' where id = transfer.memorial_id;
  select * into transfer from public.begin_guest_draft_transfer_v2(family,gen_random_uuid()::text,0,'light','fr','epure');
  assert transfer.outcome = 'created'
     and (select skin_id from public.memorials where id = transfer.memorial_id) = 'epure', 'v2 carries epure';
  update public.memorials set status='archived' where id = transfer.memorial_id;
  begin
    perform public.begin_guest_draft_transfer_v2(family,gen_random_uuid()::text,0,'light','fr','hindou');
    raise exception 'cultural transfer accepted';
  exception when invalid_parameter_value or check_violation then null;
  end;

  -- A complete Intemporel tribute, published in light.
  insert into public.entitlements(access_level,source,offer_id)
    values ('complet','direct','intemporel') returning id into entitlement;
  select memorial_id into memorial from public.redeem_entitlement(entitlement,family,'person','intemporel','dark');
  update public.memorials set status='ready',language='fr',slug=pub_slug,editorial_context='announcement' where id=memorial;
  insert into public.media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,created_at)
    values (hero_photo,memorial,family,memorial||'/'||hero_photo||'/original.webp','photo','hero','ready','image/webp',100,clock_timestamp()-interval '1 day');
  before_edit := jsonb_build_object('hero',jsonb_build_object('displayName','Camille Epure',
      'photo',jsonb_build_object('mediaId',hero_photo,'crop','{"focalX":0.5,"focalY":0.5,"zoom":1}'::jsonb)))
    || '{"guidedFlow":{"T08":{"status":"completed"}}}';
  update public.memorial_drafts set content=before_edit where memorial_id=memorial;
  perform public.commit_memorial_publication_v2(memorial,family,0,'ready',null,'fr','intemporel','dark',pub_slug,'complet',before_edit,before_edit);
  assert (select s.skin_id from public.memorial_published_snapshots s where s.memorial_id=memorial) = 'intemporel',
    'publication seeds the snapshot collection';
  select m.first_published_at,
         jsonb_build_array(m.access_level,m.slug,m.first_published_at,m.complete_until,m.complete_started_at,m.entitlement_id,m.owner_id),
         jsonb_build_array(m.id,m.memorial_type,m.editorial_context,m.language,m.created_at)
    into first_at, commercial, identity from public.memorials m where id=memorial;
  stale_basis := public.read_memorial_republication_v1(memorial,family);
  assert stale_basis ->> 'publishedSkin' = 'intemporel' and stale_basis ->> 'skin' = 'intemporel', 'basis exposes both collections';

  -- D-B4: the private collection changes; the public page does not.
  audit_before := (select count(*) from public.memorial_edit_audit_events where memorial_id=memorial);
  perform public.commit_memorial_configuration_edit_v1(memorial,family,'published',first_at,'skin','intemporel','epure',array['configuration.skin']);
  assert (select skin_id || '/' || skin_variant from public.memorials where id=memorial) = 'epure/dark', 'private epure, variant kept';
  assert (select r.skin || '/' || r.skin_variant from public.read_public_memorial_v1(pub_slug) r) = 'intemporel/dark',
    'public page still Intemporel before republication';
  assert (select operation || '|' || array_to_string(mutation_targets,',') from public.memorial_edit_audit_events
           where memorial_id=memorial order by created_at desc, id desc limit 1) = 'configuration.skin|configuration.skin', 'audited';
  assert (select count(*) from public.memorial_edit_audit_events where memorial_id=memorial) = audit_before + 1, 'one audit row';

  -- Stale expected value, foreign family, unknown collection: refused, nothing written.
  begin
    perform public.commit_memorial_configuration_edit_v1(memorial,family,'published',first_at,'skin','intemporel','epure',array['configuration.skin']);
    raise exception 'stale collection confirmation accepted';
  exception when serialization_failure then null;
  end;
  begin
    perform public.commit_memorial_configuration_edit_v1(memorial,intruder,'published',first_at,'skin','epure','intemporel',array['configuration.skin']);
    raise exception 'foreign family changed the collection';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.commit_memorial_configuration_edit_v1(memorial,family,'published',first_at,'skin','epure','juif',array['configuration.skin']);
    raise exception 'cultural collection accepted';
  exception when check_violation then null;
  end;
  assert (select skin_id from public.memorials where id=memorial) = 'epure', 'refusals wrote nothing';
  assert (select count(*) from public.memorial_edit_audit_events where memorial_id=memorial) = audit_before + 1, 'refusals audited nothing';

  -- A confirmation computed before the collection change is stale.
  begin
    perform public.commit_memorial_republication_v1(memorial,family,stale_basis,before_edit,'{}');
    raise exception 'stale republication accepted';
  exception when serialization_failure then null;
  end;

  -- Withdrawal: the private change never republishes itself; restore shows the snapshot.
  assert public.set_memorial_withdrawal_v1(memorial,family,auth_id,true,0)='confirmed';
  basis := public.read_memorial_republication_v1(memorial,family);
  begin
    perform public.commit_memorial_republication_v1(memorial,family,basis,before_edit,'{}');
    raise exception 'withdrawn tribute republished';
  exception when check_violation then null;
  end;
  assert public.set_memorial_withdrawal_v1(memorial,family,auth_id,false,1)='confirmed';
  assert (select r.skin from public.read_public_memorial_v1(pub_slug) r) = 'intemporel', 'restore = old public collection';

  -- Voluntary republication: only the collection changed; it is enough.
  basis := public.read_memorial_republication_v1(memorial,family);
  assert basis ->> 'skin' = 'epure' and basis ->> 'publishedSkin' = 'intemporel', 'basis sees the pending collection';
  perform public.commit_memorial_republication_v1(memorial,family,basis,before_edit,'{}');
  assert (select r.skin || '/' || r.skin_variant from public.read_public_memorial_v1(pub_slug) r) = 'epure/dark',
    'public page Épure; the stored variant travels unchanged (Épure renders light)';
  assert (select r.content from public.read_public_memorial_v1(pub_slug) r) = before_edit, 'content preserved';
  assert (select jsonb_build_array(m.access_level,m.slug,m.first_published_at,m.complete_until,m.complete_started_at,m.entitlement_id,m.owner_id)
            from public.memorials m where id=memorial) = commercial, 'rights, slug, dates preserved';
  assert (select jsonb_build_array(m.id,m.memorial_type,m.editorial_context,m.language,m.created_at)
            from public.memorials m where id=memorial) = identity, 'identity preserved';
  assert (select count(*) from public.entitlements where id=entitlement and offer_id='intemporel') = 1, 'entitlement untouched';

  -- Already current: nothing to republish.
  basis := public.read_memorial_republication_v1(memorial,family);
  begin
    perform public.commit_memorial_republication_v1(memorial,family,basis,before_edit,'{}');
    raise exception 'identical republication accepted';
  exception when serialization_failure then null;
  end;

  -- Symbolic offerings live on an Épure page.
  assert (select outcome from public.record_symbolic_offering_v1(pub_slug,'bougie',gen_random_uuid())) = 'recorded', 'offering on epure';

  -- Return to Intemporel: the stored variant is found again.
  first_at := (select first_published_at from public.memorials where id=memorial);
  perform public.commit_memorial_configuration_edit_v1(memorial,family,'published',first_at,'skin','epure','intemporel',array['configuration.skin']);
  basis := public.read_memorial_republication_v1(memorial,family);
  perform public.commit_memorial_republication_v1(memorial,family,basis,before_edit,'{}');
  assert (select r.skin || '/' || r.skin_variant from public.read_public_memorial_v1(pub_slug) r) = 'intemporel/dark', 'back to Intemporel dark';

  -- Expiry: the collection may change privately, but cannot be republished.
  perform public.commit_memorial_configuration_edit_v1(memorial,family,'published',first_at,'skin','intemporel','epure',array['configuration.skin']);
  perform set_config('session_replication_role','replica',true);
  update public.memorials set first_published_at=clock_timestamp()-interval '12 years',
    complete_started_at=clock_timestamp()-interval '10 years 1 day',
    complete_until=clock_timestamp()-interval '1 day',
    complete_recovery_until=clock_timestamp()+interval '2 months',
    complete_archive_until=clock_timestamp()+interval '14 months' where id=memorial;
  perform set_config('session_replication_role','origin',true);
  first_at := (select first_published_at from public.memorials where id=memorial);
  basis := public.read_memorial_republication_v1(memorial,family);
  assert basis is null or (basis ->> 'open') is distinct from 'true', 'expired tribute has no open republication';
  begin
    perform public.commit_memorial_republication_v1(memorial,family,stale_basis,before_edit,'{}');
    raise exception 'expired tribute republished';
  exception when check_violation or serialization_failure then null;
  end;
  assert (select s.skin_id from public.memorial_published_snapshots s where s.memorial_id=memorial) = 'intemporel', 'snapshot kept';

  -- Archived tribute: lifecycle closed to configuration edits.
  update public.memorials set status='archived' where id=memorial;
  begin
    perform public.commit_memorial_configuration_edit_v1(memorial,family,'archived',first_at,'skin','epure','intemporel',array['configuration.skin']);
    raise exception 'archived tribute edited';
  exception when serialization_failure then null;
  end;

  -- Cultural offers never change collection, before or after publication.
  insert into public.entitlements(access_level,source,offer_id)
    values ('complet','direct','musulman') returning id into cultural_entitlement;
  select memorial_id into cultural from public.redeem_entitlement(cultural_entitlement,family,'person','musulman','light');
  begin
    perform public.commit_memorial_configuration_edit_v1(cultural,family,'draft',null,'skin','musulman','epure',array['configuration.skin']);
    raise exception 'cultural tribute converted to epure';
  exception when check_violation then null;
  end;
  assert (select skin_id from public.memorials where id=cultural) = 'musulman', 'cultural skin untouched';
end;
$contract$;
rollback;
