-- 10-B3-A+B — contrats de capacité photographique, de variantes d'album et
-- de lecture publique paginée, sur la base jetable. Tout est annulé à la fin.
begin;
do $contract$
declare
  auth_id uuid := gen_random_uuid();
  family uuid;
  entitlement uuid;
  memorial uuid;
  stranger uuid;
  ids uuid[];
  extra uuid[];
  y uuid;
  z uuid;
  x uuid;
  intent uuid;
  claim uuid;
  items jsonb;
  v_content jsonb;
  basis jsonb;
  n integer;
  v integer;
  ok boolean;
  state text;
  v_version timestamptz;
  lot record;
  v_slug text := 'b3ab00000001';
  settings public.memorial_access_settings%rowtype;
begin
  -- -----------------------------------------------------------------
  -- Privilèges : rien pour anon / authenticated ; service_role sur les
  -- seuls points d'entrée ; aucune table nouvelle exposée.
  -- -----------------------------------------------------------------
  foreach state in array array[
    'public.declare_gallery_replacement_v1(uuid,uuid,uuid)',
    'public.record_media_album_variant_v1(uuid,uuid,uuid,integer)',
    'public.album_variant_rejectable_v1(uuid,uuid,uuid)',
    'public.gallery_media_upload_open_v1(uuid,uuid,uuid,interval)',
    'public.read_public_gallery_lot_v1(text,timestamptz,uuid[])',
    'public.read_owner_gallery_variants_v1(uuid,uuid)',
    'public.read_public_gallery_state_v1(text)',
    'public.read_public_gallery_variants_v1(text)',
    'public.read_gallery_physical_occupancy_v1(uuid)'] loop
    assert not has_function_privilege('anon', state, 'execute'), 'anon: ' || state;
    assert not has_function_privilege('authenticated', state, 'execute'), 'authenticated: ' || state;
    assert has_function_privilege('service_role', state, 'execute'), 'service_role: ' || state;
  end loop;
  foreach state in array array[
    'public.guard_gallery_composition_v1()', 'public.guard_gallery_capacity_v1()',
    'public.guard_prepared_file_size_v1()', 'public.gallery_composition_count_v1(jsonb)',
    'public.gallery_unbound_reservations_v1(uuid,jsonb,interval)'] loop
    assert not has_function_privilege('service_role', state, 'execute'), 'internal: ' || state;
    assert not has_function_privilege('authenticated', state, 'execute'), 'internal: ' || state;
  end loop;
  assert not has_table_privilege('authenticated', 'public.gallery_replacement_intents', 'select');
  assert not has_table_privilege('service_role', 'public.gallery_replacement_intents', 'select');
  assert not has_column_privilege('authenticated', 'public.media', 'album_variant_bytes', 'update');
  select * into settings from public.memorial_access_settings where id;
  assert settings.complete_gallery_items_cap = 500 and settings.gallery_unclaimed_media_cap = 1100
     and settings.gallery_file_max_bytes = 2097152 and settings.hero_file_max_bytes = 4194304
     and settings.album_variant_max_bytes = 307200, 'default settings';

  -- -----------------------------------------------------------------
  -- Hommage complet, 499 photos composées (lignes anciennes, hors fenêtre).
  -- -----------------------------------------------------------------
  insert into public.owners(auth_user_id,email) values(auth_id,'b3ab-family@example.test') returning id into family;
  perform public.record_owner_email_verification_v1(auth_id,'b3ab-family@example.test','email_otp');
  insert into public.owners(auth_user_id,email) values(gen_random_uuid(),'b3ab-stranger@example.test') returning id into stranger;
  insert into public.entitlements(access_level,source,offer_id) values ('complet','direct','intemporel') returning id into entitlement;
  select memorial_id into memorial from public.redeem_entitlement(entitlement,family,'person','intemporel','light');
  update public.memorials set status='ready',language='fr',slug=v_slug,editorial_context='announcement' where id=memorial;
  select array_agg(gen_random_uuid()) into ids from generate_series(1,499);
  insert into public.media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,width,height,created_at)
    select i, memorial, family, memorial||'/'||i||'/original.webp','photo','gallery','ready','image/webp',300000,1600,1067,
           clock_timestamp()-interval '1 day'
      from unnest(ids) i;
  items := (select jsonb_agg(jsonb_build_object('mediaId',i,'caption',null) order by o) from unnest(ids) with ordinality t(i,o));
  update public.memorial_drafts set content = jsonb_build_object('gallery', jsonb_build_object('items', items)) where memorial_id=memorial;
  assert (select public.gallery_composition_count_v1(content) from public.memorial_drafts where memorial_id=memorial) = 499;

  -- A. 499 composées : une réservation passe, la suivante est refusée.
  y := gen_random_uuid();
  perform public.reserve_memorial_media_upload_v1(memorial,family,y,memorial||'/'||y||'/original.webp','gallery','image/webp');
  z := gen_random_uuid();
  begin
    perform public.reserve_memorial_media_upload_v1(memorial,family,z,memorial||'/'||z||'/original.webp','gallery','image/webp');
    raise exception 'A: the 501st place was admitted';
  exception when sqlstate 'HD414' then null; end;
  assert not exists (select from public.media where id=z), 'A: refused reservation leaves no row';

  -- Une réservation abandonnée hors fenêtre ne bloque plus la place
  -- commerciale (elle reste comptée physiquement jusqu'au nettoyage).
  update public.media set created_at = clock_timestamp()-interval '4 hours' where id=y;
  perform public.reserve_memorial_media_upload_v1(memorial,family,z,memorial||'/'||z||'/original.webp','gallery','image/webp');
  assert (select count(*) from public.media where memorial_id=memorial and purpose='gallery') = 501, 'abandoned rows stay physical';
  update public.media set created_at = clock_timestamp()-interval '4 hours' where id=z;

  -- B. Finalisation et 500e place.
  y := gen_random_uuid();
  perform public.reserve_memorial_media_upload_v1(memorial,family,y,memorial||'/'||y||'/original.webp','gallery','image/webp');
  perform public.finalize_memorial_media_upload_v1(memorial,family,y,'gallery','image/webp',300000,1600,1067);
  update public.memorial_drafts set content = jsonb_set(content,'{gallery,items}', content #> '{gallery,items}' || jsonb_build_array(jsonb_build_object('mediaId',y,'caption',null)))
   where memorial_id=memorial;
  assert (select public.gallery_composition_count_v1(content) from public.memorial_drafts where memorial_id=memorial) = 500;
  -- 501e par écriture directe du brouillon (photo existante non référencée) : refusée.
  begin
    update public.memorial_drafts set content = jsonb_set(content,'{gallery,items}', content #> '{gallery,items}' || jsonb_build_array(jsonb_build_object('mediaId',z,'caption',null)))
     where memorial_id=memorial;
    raise exception 'B: a 501st composed photograph was saved';
  exception when sqlstate 'HD414' then null; end;
  -- 501e par réservation : refusée sans intention.
  x := gen_random_uuid();
  begin
    perform public.reserve_memorial_media_upload_v1(memorial,family,x,memorial||'/'||x||'/original.webp','gallery','image/webp');
    raise exception 'B: reservation admitted at 500';
  exception when sqlstate 'HD414' then null; end;

  -- Réductions, réorganisations, légendes : toujours permises à 500.
  update public.memorial_drafts set content = jsonb_set(content,'{gallery,items,0,caption}','"Souvenir"') where memorial_id=memorial;
  update public.memorial_drafts set content = jsonb_set(content,'{gallery,items}',
      (select jsonb_agg(e order by o desc) from jsonb_array_elements(content #> '{gallery,items}') with ordinality t(e,o)))
   where memorial_id=memorial;

  -- C. Remplacement à 500 : intention vérifiable, réservation liée, échange à nombre égal.
  begin
    perform public.declare_gallery_replacement_v1(memorial,family,gen_random_uuid());
    raise exception 'C: an intent on a photograph outside the composition was accepted';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.declare_gallery_replacement_v1(memorial,stranger,ids[1]);
    raise exception 'C: a stranger declared an intent';
  exception when sqlstate '42501' then null; end;
  intent := public.declare_gallery_replacement_v1(memorial,family,ids[1]);
  assert public.declare_gallery_replacement_v1(memorial,family,ids[1]) = intent, 'C: one free intent per replaced photograph';
  perform public.reserve_memorial_media_upload_v1(memorial,family,x,memorial||'/'||x||'/original.webp','gallery','image/webp');
  assert (select reserved_media_id from public.gallery_replacement_intents where id=intent) = x, 'C: reservation bound to the intent';
  z := gen_random_uuid();
  begin
    perform public.reserve_memorial_media_upload_v1(memorial,family,z,memorial||'/'||z||'/original.webp','gallery','image/webp');
    raise exception 'C: one intent admitted two reservations';
  exception when sqlstate 'HD414' then null; end;
  perform public.finalize_memorial_media_upload_v1(memorial,family,x,'gallery','image/webp',300000,1600,1067);
  -- Le média lié ne peut pas servir à AJOUTER (501).
  begin
    update public.memorial_drafts set content = jsonb_set(content,'{gallery,items}', content #> '{gallery,items}' || jsonb_build_array(jsonb_build_object('mediaId',x,'caption',null)))
     where memorial_id=memorial;
    raise exception 'C: a bound reservation was used to grow the composition';
  exception when sqlstate 'HD414' then null; end;
  -- Échange à nombre égal : permis ; l'ancienne photo n'est pas supprimée.
  update public.memorial_drafts set content = jsonb_build_object('gallery', jsonb_build_object('items',
      (select jsonb_agg(case when e ->> 'mediaId' = ids[1]::text then jsonb_build_object('mediaId',x,'caption',null) else e end order by o)
         from jsonb_array_elements(content #> '{gallery,items}') with ordinality t(e,o))))
   where memorial_id=memorial;
  assert (select status from public.media where id=ids[1]) = 'ready', 'C: no anticipated deletion of the replaced photograph';
  assert (select public.gallery_composition_count_v1(content) from public.memorial_drafts where memorial_id=memorial) = 500;

  -- D. Intention expirée : sans effet.
  intent := public.declare_gallery_replacement_v1(memorial,family,ids[2]);
  update public.gallery_replacement_intents set created_at = clock_timestamp()-interval '11 minutes' where id=intent;
  begin
    perform public.reserve_memorial_media_upload_v1(memorial,family,z,memorial||'/'||z||'/original.webp','gallery','image/webp');
    raise exception 'D: an expired intent admitted a reservation';
  exception when sqlstate 'HD414' then null; end;
  -- Intention sur une photo retirée entre-temps du brouillon : sans effet.
  intent := public.declare_gallery_replacement_v1(memorial,family,ids[3]);
  update public.memorial_drafts set content = jsonb_set(content,'{gallery,items}',
      (select jsonb_agg(e order by o) from jsonb_array_elements(content #> '{gallery,items}') with ordinality t(e,o) where e ->> 'mediaId' <> ids[3]::text))
   where memorial_id=memorial;
  update public.memorial_drafts set content = jsonb_set(content,'{gallery,items}', content #> '{gallery,items}' || jsonb_build_array(jsonb_build_object('mediaId',ids[3],'caption',null)))
   where memorial_id=memorial;
  update public.memorial_drafts set content = jsonb_set(content,'{gallery,items}',
      (select jsonb_agg(e order by o) from jsonb_array_elements(content #> '{gallery,items}') with ordinality t(e,o) where e ->> 'mediaId' <> ids[3]::text))
   where memorial_id=memorial;
  begin
    perform public.reserve_memorial_media_upload_v1(memorial,family,z,memorial||'/'||z||'/original.webp','gallery','image/webp');
    -- 499 composées : la place libérée admet la réservation SANS l'intention.
    assert (select reserved_media_id from public.gallery_replacement_intents where id=intent) is null, 'D: free place used first';
  end;
  update public.media set created_at = clock_timestamp()-interval '4 hours' where id=z;
  update public.memorial_drafts set content = jsonb_set(content,'{gallery,items}', content #> '{gallery,items}' || jsonb_build_array(jsonb_build_object('mediaId',ids[3],'caption',null)))
   where memorial_id=memorial;

  -- E. Taille du fichier préparé (mesurée par le serveur).
  y := gen_random_uuid();
  update public.memorial_drafts set content = jsonb_set(content,'{gallery,items}',
      (select jsonb_agg(e order by o) from jsonb_array_elements(content #> '{gallery,items}') with ordinality t(e,o) where e ->> 'mediaId' <> ids[4]::text))
   where memorial_id=memorial;
  perform public.reserve_memorial_media_upload_v1(memorial,family,y,memorial||'/'||y||'/original.webp','gallery','image/webp');
  begin
    perform public.finalize_memorial_media_upload_v1(memorial,family,y,'gallery','image/webp',2097153,1600,1067);
    raise exception 'E: a gallery file above 2 MiB was finalized';
  exception when sqlstate 'HD416' then null; end;
  assert (select status from public.media where id=y) = 'pending', 'E: refused finalization leaves the reservation pending';
  perform public.finalize_memorial_media_upload_v1(memorial,family,y,'gallery','image/webp',2097152,1600,1067);
  -- Ligne historique au-delà du plafond : réclamation puis relâche sans refus.
  update public.media set size_bytes = 9000000 where id = ids[5];
  update public.media set status = 'pending' where id = ids[5];
  update public.media set status = 'ready' where id = ids[5];
  assert (select size_bytes from public.media where id=ids[5]) = 9000000, 'E: historical size untouched';

  -- F. Variantes d'album.
  assert public.gallery_media_upload_open_v1(memorial,family,y,interval '5 minutes') = false, 'F: ready media is closed';
  z := gen_random_uuid();
  update public.memorial_drafts set content = jsonb_set(content,'{gallery,items}',
      (select jsonb_agg(e order by o) from jsonb_array_elements(content #> '{gallery,items}') with ordinality t(e,o) where e ->> 'mediaId' <> ids[6]::text))
   where memorial_id=memorial;
  perform public.reserve_memorial_media_upload_v1(memorial,family,z,memorial||'/'||z||'/original.webp','gallery','image/webp');
  assert public.gallery_media_upload_open_v1(memorial,family,z,interval '5 minutes'), 'F: fresh pending is open';
  assert not public.gallery_media_upload_open_v1(memorial,stranger,z,interval '5 minutes'), 'F: stranger closed';
  update public.media set created_at = clock_timestamp()-interval '6 minutes' where id=z;
  assert not public.gallery_media_upload_open_v1(memorial,family,z,interval '5 minutes'), 'F: stale reservation closed';
  update public.media set created_at = clock_timestamp() where id=z;
  begin
    perform public.record_media_album_variant_v1(memorial,family,z,120000);
    raise exception 'F: variant recorded on a pending media';
  exception when sqlstate '42501' then null; end;
  perform public.finalize_memorial_media_upload_v1(memorial,family,z,'gallery','image/webp',300000,1600,1067);
  begin
    perform public.record_media_album_variant_v1(memorial,family,z,307201);
    raise exception 'F: oversized variant recorded';
  exception when sqlstate '22023' then null; end;
  begin
    perform public.record_media_album_variant_v1(memorial,stranger,z,120000);
    raise exception 'F: stranger recorded a variant';
  exception when sqlstate '42501' then null; end;
  assert public.album_variant_rejectable_v1(memorial,family,z), 'F: unrecorded variant rejectable';
  assert public.record_media_album_variant_v1(memorial,family,z,120000) = 120000;
  assert public.record_media_album_variant_v1(memorial,family,z,120000) = 120000, 'F: idempotent resume';
  begin
    perform public.record_media_album_variant_v1(memorial,family,z,120001);
    raise exception 'F: a recorded variant was overwritten';
  exception when sqlstate '40001' then null; end;
  assert not public.album_variant_rejectable_v1(memorial,family,z), 'F: a recorded variant is never rejectable';
  -- Variante sur un Hero : refusée par la fonction et par contrainte.
  x := gen_random_uuid();
  insert into public.media(id,memorial_id,owner_id,storage_path,media_type,purpose,status,mime_type,size_bytes,width,height)
    values (x,memorial,family,memorial||'/'||x||'/original.webp','photo','hero','ready','image/webp',100,10,10);
  begin
    perform public.record_media_album_variant_v1(memorial,family,x,1);
    raise exception 'F: a Hero variant was recorded';
  exception when sqlstate '42501' then null; end;
  begin
    update public.media set album_variant_bytes = 10 where id = x;
    raise exception 'F: a Hero received an album variant';
  exception when check_violation then null; end;
  delete from public.media where id = x;
  -- Réclamation de nettoyage : plus d'enregistrement possible.
  update public.media set created_at = clock_timestamp()-interval '1 day' where id = y;
  update public.memorial_drafts set content = jsonb_set(content,'{gallery,items}', content #> '{gallery,items}' || jsonb_build_array(jsonb_build_object('mediaId',z,'caption',null)))
   where memorial_id=memorial;

  -- G. Publication puis lecture paginée.
  select d.content into v_content from public.memorial_drafts d where memorial_id=memorial;
  perform public.commit_memorial_publication_v2(memorial,family,(select revision from public.memorial_drafts where memorial_id=memorial),
    'ready',null,'fr','intemporel','light',v_slug,'complet',v_content,v_content);
  select published_at into v_version from public.memorial_published_snapshots where memorial_id=memorial;
  -- Premier lot : les 60 premiers identifiants de la copie publique.
  select array_agg((e ->> 'mediaId')::uuid order by o) into extra
    from public.memorial_published_snapshots s, jsonb_array_elements(s.content #> '{gallery,items}') with ordinality t(e,o)
   where s.memorial_id = memorial and o <= 60;
  select * into lot from public.read_public_gallery_lot_v1(v_slug, v_version, extra);
  assert lot.status = 'ok' and lot.total = 499 and jsonb_array_length(lot.items) = 60, 'G: first lot (499 composed after E and F)';
  assert (lot.items -> 0 ->> 'index')::int = 0 and (lot.items -> 59 ->> 'index')::int = 59, 'G: lot in the family order';
  assert (lot.items -> 0 ->> 'storage_path') is not null, 'G: server-side path for the signer';
  -- Un identifiant hors copie publique (photo détachée, inconnue, autre hommage) n'obtient rien.
  select * into lot from public.read_public_gallery_lot_v1(v_slug, v_version, array[ids[4], ids[6], gen_random_uuid()]);
  assert lot.status = 'ok' and jsonb_array_length(lot.items) = 0, 'G: ids outside the public copy yield nothing';
  -- Lot surdimensionné : refusé en bloc.
  select * into lot from public.read_public_gallery_lot_v1(v_slug, v_version, (select array_agg(gen_random_uuid()) from generate_series(1,101)));
  assert lot.status = 'stale' and jsonb_array_length(lot.items) = 0, 'G: more than 100 ids are refused';
  select * into lot from public.read_public_gallery_lot_v1(v_slug, v_version - interval '1 second', extra);
  assert lot.status = 'stale' and jsonb_array_length(lot.items) = 0, 'G: an old cursor never yields items';
  assert (select count(*) from public.read_owner_gallery_variants_v1(memorial, family)) = 1, 'G: owner variant read';
  assert (select count(*) from public.read_owner_gallery_variants_v1(memorial, stranger)) = 0, 'G: stranger reads nothing';
  assert (select count(*) from public.read_public_gallery_variants_v1(v_slug)) = 1, 'G: one recorded variant visible';
  assert (select version from public.read_public_gallery_state_v1(v_slug)) = v_version, 'G: state';
  assert not exists (select from public.read_public_gallery_lot_v1('b3ab0000ffff', v_version, extra)), 'G: unknown slug';
  -- Expiration commerciale : plus rien n'est lisible.
  -- Visibilité fermée (hommage qui n'est plus publié) : un curseur valide
  -- n'obtient plus rien, ni lot, ni état, ni variante.
  update public.memorials set status = 'editing' where id = memorial;
  assert not public.memorial_publicly_visible_v1(memorial, now()), 'G: fixture closed';
  assert not exists (select from public.read_public_gallery_lot_v1(v_slug, v_version, extra)), 'G: closed visibility closes the lot';
  assert not exists (select from public.read_public_gallery_state_v1(v_slug)), 'G: closed visibility closes the state';
  assert not exists (select from public.read_public_gallery_variants_v1(v_slug)), 'G: closed visibility closes the variants';

  raise notice '10-B3-A+B capacity, replacement intents, prepared size, album variants and paginated public reads passed';
end;
$contract$;
rollback;
