-- 10-B3-A+B-R1 — publication puis republication de 500 photographies sur
-- la base jetable : la transaction reste la seule autorité ; un échec
-- (base périmée, double demande) laisse l'ancienne version publique et les
-- échéances commerciales strictement intactes. Tout est annulé à la fin.
begin;
do $contract$
declare
  family uuid;
  auth_id uuid := gen_random_uuid();
  entitlement uuid;
  memorial uuid;
  hero uuid := gen_random_uuid();
  old_ids uuid[];
  new_ids uuid[] := '{}';
  y uuid;
  k integer;
  v_content jsonb;
  basis jsonb;
  stale_basis jsonb;
  terms_before jsonb;
  public_before jsonb;
  v_slug text := 'b3ab00000500';
  terms_of jsonb;
begin
  insert into public.owners(auth_user_id,email) values(auth_id,'b3ab-r1@example.test') returning id into family;
  perform public.record_owner_email_verification_v1(auth_id,'b3ab-r1@example.test','email_otp');
  insert into public.entitlements(access_level,source,offer_id) values ('complet','direct','intemporel') returning id into entitlement;
  select memorial_id into memorial from public.redeem_entitlement(entitlement,family,'person','intemporel','light');
  update public.memorials set status='ready',language='fr',slug=v_slug,editorial_context='announcement' where id=memorial;
  select array_agg(gen_random_uuid()) into old_ids from generate_series(1,500);
  insert into public.media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,width,height,created_at)
    select i, memorial, family, memorial||'/'||i||'/original.webp','photo','gallery','ready','image/webp',300000,1600,1067,clock_timestamp()-interval '1 day'
      from unnest(old_ids) i
    union all
    select hero, memorial, family, memorial||'/'||hero||'/original.webp','photo','hero','ready','image/webp',600000,1600,2400,clock_timestamp()-interval '1 day';
  update public.memorial_drafts set content = jsonb_build_object(
      'hero', jsonb_build_object('displayName','Camille Exemple','photo',jsonb_build_object('mediaId',hero)),
      'gallery', jsonb_build_object('items',(select jsonb_agg(jsonb_build_object('mediaId',i,'caption',null) order by o) from unnest(old_ids) with ordinality t(i,o))))
   where memorial_id = memorial;

  -- 1. Première publication complète de 500 photographies.
  select d.content into v_content from public.memorial_drafts d where d.memorial_id = memorial;
  perform public.commit_memorial_publication_v2(memorial,family,(select revision from public.memorial_drafts where memorial_id=memorial),
    'ready',null,'fr','intemporel','light',v_slug,'complet',v_content,v_content);
  assert (select status from public.memorials where id=memorial) = 'published', 'R1: first publication';
  assert (select jsonb_array_length(content #> '{gallery,items}') from public.memorial_published_snapshots where memorial_id=memorial) = 500,
    'R1: 500 photographs published';
  terms_of := null;
  select jsonb_build_object('first',first_published_at,'started',complete_started_at,'until',complete_until,
      'recovery',complete_recovery_until,'archive',complete_archive_until,'access',access_level)
    into terms_before from public.memorials where id = memorial;
  assert terms_before ->> 'until' is not null, 'R1: complete term set at first publication';

  -- 2. Renouvellement intégral du brouillon (intentions), sans republier.
  for k in 1..500 loop
    perform public.declare_gallery_replacement_v1(memorial, family, old_ids[k]);
    y := gen_random_uuid();
    perform public.reserve_memorial_media_upload_v1(memorial,family,y,memorial||'/'||y||'/original.webp','gallery','image/webp');
    perform public.finalize_memorial_media_upload_v1(memorial,family,y,'gallery','image/webp',300000,1600,1067);
    update public.memorial_drafts d set content = jsonb_set(d.content, array['gallery','items',(k-1)::text], jsonb_build_object('mediaId',y,'caption',null))
     where d.memorial_id = memorial;
    new_ids := new_ids || y;
  end loop;
  select to_jsonb(s) - 'updated_at' into public_before from public.memorial_published_snapshots s where s.memorial_id = memorial;

  -- 3. Base périmée (modification concurrente du brouillon) : refus, et
  -- l'ancienne version publique comme les échéances restent intactes.
  stale_basis := public.read_memorial_republication_v1(memorial, family);
  update public.memorial_drafts d set revision = d.revision + 1,
         content = jsonb_set(d.content,'{gallery,items,0,caption}','"Modifiée entre-temps"') where d.memorial_id = memorial;
  select d.content into v_content from public.memorial_drafts d where d.memorial_id = memorial;
  begin
    perform public.commit_memorial_republication_v1(memorial, family, stale_basis, v_content, '{}');
    raise exception 'R1: a stale republication was committed';
  exception when sqlstate '40001' then null; end;
  assert (select to_jsonb(s) - 'updated_at' from public.memorial_published_snapshots s where s.memorial_id = memorial) = public_before,
    'R1: the old public version survives a failed republication';
  assert (select jsonb_build_object('first',first_published_at,'started',complete_started_at,'until',complete_until,
      'recovery',complete_recovery_until,'archive',complete_archive_until,'access',access_level) from public.memorials where id = memorial) = terms_before,
    'R1: no deadline moved by a failed republication';

  -- 4. Republication valide de 500 photographies.
  basis := public.read_memorial_republication_v1(memorial, family);
  perform public.commit_memorial_republication_v1(memorial, family, basis, v_content, '{}');
  assert (select count(*) from public.memorial_published_snapshots s, public.memorial_photo_ids_v1(s.content) x(id)
           where s.memorial_id = memorial and x.id = any(select unnest(new_ids)::text)) = 500, 'R1: 500 new photographs republished';
  assert (select jsonb_build_object('first',first_published_at,'started',complete_started_at,'until',complete_until,
      'recovery',complete_recovery_until,'archive',complete_archive_until,'access',access_level) from public.memorials where id = memorial) = terms_before,
    'R1: republication moves no commercial deadline';
  -- Les anciennes photographies ne sont pas supprimées dans la transaction :
  -- elles entrent dans la file 11-D (nettoyage différé).
  assert (select count(*) from public.media where id = any(old_ids) and status = 'ready') = 500, 'R1: no deletion inside the publication';
  assert (select count(*) from public.post_publication_photo_cleanup where media_id = any(old_ids)) = 500, 'R1: old photographs queued for 11-D cleanup';

  -- 5. Double demande avec la même base : refus, rien ne bouge.
  select to_jsonb(s) - 'updated_at' into public_before from public.memorial_published_snapshots s where s.memorial_id = memorial;
  begin
    perform public.commit_memorial_republication_v1(memorial, family, basis, v_content, '{}');
    raise exception 'R1: a double republication was committed twice';
  exception when sqlstate '40001' then null; end;
  assert (select to_jsonb(s) - 'updated_at' from public.memorial_published_snapshots s where s.memorial_id = memorial) = public_before,
    'R1: a double request changes nothing';

  raise notice '10-B3-A+B-R1 publication and republication of 500 photographs, stale basis, double request, preserved public version and deadlines passed';
end;
$contract$;
rollback;
