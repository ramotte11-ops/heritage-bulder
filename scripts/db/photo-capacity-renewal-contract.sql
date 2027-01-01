-- 10-B3-A+B — renouvellement intégral, marge physique, reprise sans
-- publication forcée, hommages historiques, offre gratuite et hommage
-- supprimé. Base jetable ; tout est annulé à la fin.
begin;
do $contract$
declare
  family uuid;
  auth_id uuid := gen_random_uuid();
  entitlement uuid;
  memorial uuid;
  free_owner uuid;
  free_memorial uuid;
  ids uuid[];
  fresh uuid[] := '{}';
  y uuid;
  z uuid;
  k integer;
  claim uuid;
  v_content jsonb;
  occupancy record;
  v_slug text := 'b3ab00000002';
begin
  insert into public.owners(auth_user_id,email) values(auth_id,'b3ab-renewal@example.test') returning id into family;
  perform public.record_owner_email_verification_v1(auth_id,'b3ab-renewal@example.test','email_otp');
  insert into public.entitlements(access_level,source,offer_id) values ('complet','direct','intemporel') returning id into entitlement;
  select memorial_id into memorial from public.redeem_entitlement(entitlement,family,'person','intemporel','light');
  update public.memorials set status='ready',language='fr',slug=v_slug,editorial_context='announcement' where id=memorial;
  select array_agg(gen_random_uuid()) into ids from generate_series(1,500);
  insert into public.media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,width,height,created_at)
    select i, memorial, family, memorial||'/'||i||'/original.webp','photo','gallery','ready','image/webp',300000,1600,1067,
           clock_timestamp()-interval '1 day' from unnest(ids) i;
  update public.memorial_drafts set content = jsonb_build_object('gallery', jsonb_build_object('items',
    (select jsonb_agg(jsonb_build_object('mediaId',i,'caption',null) order by o) from unnest(ids) with ordinality t(i,o))))
   where memorial_id = memorial;
  select d.content into v_content from public.memorial_drafts d where d.memorial_id = memorial;
  perform public.commit_memorial_publication_v2(memorial,family,(select revision from public.memorial_drafts where memorial_id=memorial),
    'ready',null,'fr','intemporel','light',v_slug,'complet',v_content,v_content);

  -- C (courrier Chef 11). Copie publique de 500 et renouvellement intégral
  -- du brouillon, une photo à la fois, sans republication.
  for k in 1..500 loop
    perform public.declare_gallery_replacement_v1(memorial, family, ids[k]);
    y := gen_random_uuid();
    perform public.reserve_memorial_media_upload_v1(memorial,family,y,memorial||'/'||y||'/original.webp','gallery','image/webp');
    perform public.finalize_memorial_media_upload_v1(memorial,family,y,'gallery','image/webp',300000,1600,1067);
    update public.memorial_drafts d set content = jsonb_set(d.content, array['gallery','items',(k-1)::text], jsonb_build_object('mediaId',y,'caption',null))
     where d.memorial_id = memorial;
    fresh := fresh || y;
  end loop;
  select * into occupancy from public.read_gallery_physical_occupancy_v1(memorial);
  assert occupancy.composition = 500 and occupancy.public_protected = 500 and occupancy.gallery_rows = 1000,
    format('C: full renewal reaches 500 + 500 protected (%s)', row_to_json(occupancy));
  assert (select count(*) from public.media md join unnest(ids) i on i = md.id where md.status = 'ready') = 500,
    'C: every public photograph is still ready';
  assert (select count(*) from public.memorial_published_snapshots s, public.memorial_photo_ids_v1(s.content) x(id)
           where s.memorial_id = memorial and x.id = any(select unnest(ids)::text)) = 500,
    'C: the public copy is untouched until republication';

  -- D / marge. 100 remplacements abandonnés (réservés puis jamais
  -- finalisés) occupent la marge ; la 1 101e ligne est refusée, même avec
  -- une intention, sans rien supprimer.
  -- COR-02 : la limite par compte (60) arrêterait ces abandons avant ; elle
  -- est suspendue dans cette transaction pour atteindre le plafond physique.
  update public.memorial_access_settings set pending_uploads_per_owner = null where id;
  for k in 1..100 loop
    perform public.declare_gallery_replacement_v1(memorial, family, fresh[k]);
    y := gen_random_uuid();
    perform public.reserve_memorial_media_upload_v1(memorial,family,y,memorial||'/'||y||'/original.webp','gallery','image/webp');
  end loop;
  assert (select count(*) from public.media where memorial_id=memorial and purpose='gallery') = 1100;
  perform public.declare_gallery_replacement_v1(memorial, family, fresh[101]);
  y := gen_random_uuid();
  begin
    perform public.reserve_memorial_media_upload_v1(memorial,family,y,memorial||'/'||y||'/original.webp','gallery','image/webp');
    raise exception 'D: the 1101st physical row was admitted';
  exception when sqlstate 'HD415' then null; end;
  -- Ce qui réduit l'occupation reste toujours permis à saturation.
  update public.memorial_drafts d set content = jsonb_set(d.content,'{gallery,items,0,caption}','"Toujours possible"') where d.memorial_id = memorial;

  -- E. Reprise sans publication forcée. Les abandons sont réclamés : la
  -- place physique ne se libère qu'à la suppression effective.
  create temporary table b3ab_claims(memorial_id uuid, claim_id uuid) on commit drop;
  for y in select md.id from public.media md
            where md.memorial_id = memorial and md.status = 'pending' order by md.id limit 10 loop
    update public.media set created_at = clock_timestamp() - interval '4 hours' where id = y;
    insert into b3ab_claims select memorial, c.claim_id from public.reserve_pending_media_cleanup_v1(memorial, family, y, null) c;
  end loop;
  assert (select count(*) from b3ab_claims) = 10;
  -- Dix lignes réclamées mais pas encore supprimées : toujours saturé.
  perform public.declare_gallery_replacement_v1(memorial, family, fresh[150]);
  z := gen_random_uuid();
  begin
    perform public.reserve_memorial_media_upload_v1(memorial,family,z,memorial||'/'||z||'/original.webp','gallery','image/webp');
    raise exception 'E: claimed but undeleted rows freed physical capacity';
  exception when sqlstate 'HD415' then null; end;
  for claim in select claim_id from b3ab_claims loop
    perform public.finish_pending_media_cleanup_v1(memorial, family, claim);
  end loop;
  assert (select count(*) from public.media where memorial_id=memorial and purpose='gallery') = 1090, 'E: 10 rows really deleted';
  perform public.declare_gallery_replacement_v1(memorial, family, fresh[101]);
  y := gen_random_uuid();
  perform public.reserve_memorial_media_upload_v1(memorial,family,y,memorial||'/'||y||'/original.webp','gallery','image/webp');
  assert (select status from public.memorials where id = memorial) = 'published', 'E: no forced publication';

  -- F. Hommage historique au-delà du plafond (état antérieur simulé).
  alter table public.memorial_drafts disable trigger memorial_drafts_zz_guard_gallery_composition;
  update public.memorial_drafts d set content = jsonb_set(d.content,'{gallery,items}', d.content #> '{gallery,items}' ||
      (select jsonb_agg(jsonb_build_object('mediaId',i,'caption',null)) from unnest(ids[1:20]) i))
   where d.memorial_id = memorial;
  alter table public.memorial_drafts enable trigger memorial_drafts_zz_guard_gallery_composition;
  assert (select public.gallery_composition_count_v1(content) from public.memorial_drafts where memorial_id = memorial) = 520;
  -- Réorganiser, légender, retirer : permis ; croître : refusé.
  update public.memorial_drafts d set content = jsonb_set(d.content,'{gallery,items,519,caption}','"Ancienne"') where d.memorial_id = memorial;
  update public.memorial_drafts d set content = jsonb_set(d.content,'{gallery,items}',
      (select jsonb_agg(e order by o desc) from jsonb_array_elements(d.content #> '{gallery,items}') with ordinality t(e,o)))
   where d.memorial_id = memorial;
  update public.memorial_drafts d set content = jsonb_set(d.content,'{gallery,items}', (d.content #> '{gallery,items}') - 0)
   where d.memorial_id = memorial;
  begin
    update public.memorial_drafts d set content = jsonb_set(d.content,'{gallery,items}', d.content #> '{gallery,items}' ||
        jsonb_build_array(jsonb_build_object('mediaId',ids[30],'caption',null))) where d.memorial_id = memorial;
    raise exception 'F: a historical composition above the cap grew';
  exception when sqlstate 'HD414' then null; end;
  -- Aucune suppression rétroactive : toutes les lignes historiques demeurent.
  assert (select count(*) from public.media md join unnest(ids) i on i = md.id) = 500, 'F: no retroactive deletion';

  -- G. Offre gratuite : la même composition de 500 dès la préparation ;
  -- les quotas gratuits historiques restent ceux d'avant.
  insert into public.owners(auth_user_id,email) values(gen_random_uuid(),'b3ab-free@example.test') returning id into free_owner;
  select memorial_id into free_memorial from public.create_free_memorial_v1(free_owner,'intemporel','light');
  begin
    update public.memorial_drafts d set content = jsonb_build_object('gallery', jsonb_build_object('items',
        (select jsonb_agg(jsonb_build_object('mediaId',gen_random_uuid(),'caption',null)) from generate_series(1,501))))
     where d.memorial_id = free_memorial;
    raise exception 'G: a free draft prepared 501 photographs';
  exception when sqlstate 'HD414' then null; end;

  -- H. Hommage supprimé : aucune admission, aucune variante, aucune intention.
  update public.memorials set permanently_deleted_at = clock_timestamp(), status = 'archived' where id = memorial;
  z := gen_random_uuid();
  begin
    perform public.reserve_memorial_media_upload_v1(memorial,family,z,memorial||'/'||z||'/original.webp','gallery','image/webp');
    raise exception 'H: reservation on a deleted memorial';
  exception when sqlstate '42501' then null; when sqlstate '23514' then null; end;
  begin
    perform public.declare_gallery_replacement_v1(memorial, family, fresh[200]);
    raise exception 'H: intent on a deleted memorial';
  exception when sqlstate '42501' then null; end;
  begin
    perform public.record_media_album_variant_v1(memorial, family, fresh[200], 1000);
    raise exception 'H: variant on a deleted memorial';
  exception when sqlstate '42501' then null; end;
  assert not exists (select from public.read_public_gallery_state_v1(v_slug)), 'H: nothing public';

  raise notice '10-B3-A+B full renewal of 500, physical margin, recovery, historical compositions, free draft cap and deleted memorial passed';
end;
$contract$;
rollback;
