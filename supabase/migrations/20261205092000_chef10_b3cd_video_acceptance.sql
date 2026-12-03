-- Chef 10 — 10-B3-C+D (3/4) : acceptation finale paramétrée.
--
-- Redéfinition CIBLÉE de apply_memorial_video_event_v1, propriété du
-- Chef 11 (11-D), sur DÉLÉGATION écrite du Chef 11 limitée à l'intégration
-- des réglages de capacité vidéo (courrier de coordination 10-B3-C+D /
-- 11-E.3, § 1). Corps de départ : celui EN VIGUEUR, défini par
-- 20261202130000_chef11_11d_post_publication_media.sql, recopié à
-- l'identique. Seules différences, toutes dans la branche d'acceptation
-- finale « asset_ready » :
--  * 3 → complete_video_slots, 600000 → complete_video_total_ms, lus sous
--    le verrou de l'hommage déjà pris en tête de fonction ;
--  * un remplacement sans croissance (même créneau, durée mesurée au plus
--    égale à celle de la version qu'il remplace) n'est jamais rejeté pour
--    capacité, y compris après une baisse des réglages ;
--  * (R1) branche « asset arrivé pour une vidéo qui n'est plus voulue » :
--    un asset NOUVEAU sur une ligne refusée, en échec ou annulée remet
--    deleted_at à nul (la preuve de nettoyage ne vaut plus) — la ressource
--    recompte et la réconciliation la reprend jusqu'à suppression confirmée.
-- Intacts : journal d'idempotence, fermeture terminale 11-C (événements
-- tardifs ignorés et inventaire de purge rouvert), conservation des
-- anciennes versions publiques (VID-09), suppression des assets arrivés
-- après annulation, signature, droits (service_role seul).

create or replace function public.apply_memorial_video_event_v1(
  p_event_id text,
  p_event_type text,
  p_video_id uuid,
  p_upload_id text,
  p_asset_id text,
  p_playback_id text,
  p_duration_ms integer
)
returns table (outcome text, video_id uuid, asset_to_delete text, superseded_asset text)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_row public.memorial_videos;
  v_found boolean := false;
  v_outcome text;
  v_slots integer;
  v_total bigint;
  v_old public.memorial_videos;
  v_to_delete text;
  v_superseded text;
  v_settings public.memorial_access_settings%rowtype;
  v_replacing boolean;
  v_old_ms bigint;
  v_too_many boolean;
begin
  if p_event_id is null or char_length(p_event_id) not between 1 and 200
     or p_event_type not in ('upload_asset_created', 'upload_cancelled', 'upload_errored', 'upload_expired',
                             'asset_ready', 'asset_errored', 'asset_deleted') then
    return query select 'invalid'::text, null::uuid, null::text, null::text;
    return;
  end if;

  if exists (select 1 from public.memorial_video_events e where e.event_id = p_event_id) then
    return query select 'duplicate'::text, null::uuid, null::text, null::text;
    return;
  end if;

  -- Retrouver la vidéo, puis verrouiller son hommage (ordre : memorials, puis vidéo).
  if p_video_id is not null then
    select * into v_row from public.memorial_videos v where v.id = p_video_id;
    v_found := found;
  end if;
  if not v_found and p_upload_id is not null then
    select * into v_row from public.memorial_videos v where v.mux_upload_id = p_upload_id;
    v_found := found;
  end if;
  if not v_found and p_asset_id is not null then
    select * into v_row from public.memorial_videos v where v.mux_asset_id = p_asset_id;
    v_found := found;
  end if;
  if not v_found then
    insert into public.memorial_video_events (event_id, event_type, video_id, outcome)
    values (p_event_id, p_event_type, null, 'unknown')
    on conflict (event_id) do nothing;
    return query select 'unknown'::text, null::uuid, null::text, null::text;
    return;
  end if;

  perform 1 from public.memorials m where m.id = v_row.memorial_id for update;
  select * into v_row from public.memorial_videos v where v.id = v_row.id for update;

  -- Un même événement livré deux fois en parallèle : le second attend le
  -- verrou, puis voit le journal.
  if exists (select 1 from public.memorial_video_events e where e.event_id = p_event_id) then
    return query select 'duplicate'::text, null::uuid, null::text, null::text;
    return;
  end if;

  if exists (select 1 from public.memorials m where m.id=v_row.memorial_id and m.permanently_deleted_at is not null) then
    if p_event_type in ('upload_asset_created','asset_ready','asset_errored')
       and p_asset_id is not null
       and (v_row.mux_asset_id is null or v_row.mux_asset_id=p_asset_id)
       and (p_upload_id is null or v_row.mux_upload_id is null or v_row.mux_upload_id=p_upload_id)
       and not exists (select 1 from public.memorial_videos other
          where other.id<>v_row.id and (other.mux_asset_id=p_asset_id or other.mux_upload_id=p_upload_id)) then
      update public.memorial_videos set mux_asset_id=p_asset_id,mux_upload_id=coalesce(mux_upload_id,p_upload_id),
        deletion_verified_at=null
        where id=v_row.id;
      update public.memorial_deletion_queue set inventory_revision=inventory_revision+1,
        completed_at=null,next_attempt_at=clock_timestamp() where memorial_id=v_row.memorial_id;
    end if;
    insert into public.memorial_video_events(event_id,event_type,video_id,outcome)
      values(p_event_id,p_event_type,v_row.id,'ignored') on conflict(event_id) do nothing;
    return query select 'ignored'::text,v_row.id,null::text,null::text;
    return;
  end if;

  -- Un asset ne peut pas changer de vidéo.
  if p_asset_id is not null and v_row.mux_asset_id is not null and v_row.mux_asset_id <> p_asset_id then
    v_outcome := 'ignored';

  elsif p_event_type = 'asset_deleted' then
    -- Une vidéo refusée ou en échec garde son état (la famille voit
    -- pourquoi) ; seul le fait que l'asset n'existe plus est noté.
    update public.memorial_videos v
       set status = case when v.status in ('rejected', 'errored', 'cancelled') then v.status else 'deleted' end,
           deleted_at = coalesce(v.deleted_at, now()), updated_at = now()
     where v.id = v_row.id and v.status <> 'deleted';
    v_outcome := 'applied';

  elsif v_row.status = 'superseded' then
    -- VID-09 : ancienne version gardée pour la page publique ; aucun
    -- événement ne la fait revivre ni ne la remplace (seule la libération
    -- après republication, ou un retrait, la fait sortir).
    v_outcome := 'ignored';

  elsif v_row.status in ('cancelled', 'rejected', 'errored', 'deletion_requested', 'deleted') then
    -- Vidéo qui n'est plus voulue : un asset qui arrive doit être supprimé.
    if p_event_type in ('upload_asset_created', 'asset_ready') and p_asset_id is not null
       and (v_row.status <> 'deleted' or (v_row.mux_asset_id is null
         and v_row.mux_upload_id is not null and (p_upload_id=v_row.mux_upload_id or p_video_id=v_row.id)))
       and not exists (select from public.memorial_videos other
         where other.id<>v_row.id and other.mux_asset_id=p_asset_id) then
      update public.memorial_videos v
         set mux_asset_id = coalesce(v.mux_asset_id, p_asset_id),
             status = case when v.status='deleted' then 'deletion_requested' else v.status end,
             -- 10-B3-C+D-R1 : un asset NOUVEAU sur une ligne terminale annule la
             -- preuve de nettoyage (deleted_at) : la ressource recompte et la
             -- réconciliation la reprend tant que sa suppression n'est pas confirmée.
             deleted_at = case when v.status='deleted' or v.mux_asset_id is null then null else v.deleted_at end,
             -- 10-B3-C+D-R2 : une absence vérifiée ne vaut plus pour cet asset nouveau.
             deletion_verified_at = case when v.mux_asset_id is null then null else v.deletion_verified_at end,
             updated_at = now()
       where v.id = v_row.id;
      v_outcome := 'delete_asset';
      v_to_delete := p_asset_id;
    else
      v_outcome := 'ignored';
    end if;

  elsif p_event_type = 'upload_asset_created' then
    if v_row.status in ('reserved', 'uploading') then
      update public.memorial_videos v
         set status = 'processing', mux_asset_id = coalesce(p_asset_id, v.mux_asset_id), updated_at = now()
       where v.id = v_row.id;
      v_outcome := 'applied';
    else
      update public.memorial_videos v
         set mux_asset_id = coalesce(v.mux_asset_id, p_asset_id), updated_at = now()
       where v.id = v_row.id and v.mux_asset_id is null;
      v_outcome := 'ignored';
    end if;

  elsif p_event_type in ('upload_cancelled', 'upload_expired') then
    if v_row.status in ('reserved', 'uploading') then
      update public.memorial_videos v
         set status = 'cancelled',
             failure_reason = case when p_event_type = 'upload_expired' then 'upload_expired' else 'upload_cancelled' end,
             updated_at = now()
       where v.id = v_row.id;
      v_outcome := 'applied';
    else
      v_outcome := 'ignored';
    end if;

  elsif p_event_type in ('upload_errored', 'asset_errored') then
    if v_row.status in ('reserved', 'uploading', 'processing') then
      update public.memorial_videos v
         set status = 'errored',
             failure_reason = case when p_event_type = 'upload_errored' then 'upload_failed' else 'asset_errored' end,
             mux_asset_id = coalesce(v.mux_asset_id, p_asset_id),
             updated_at = now()
       where v.id = v_row.id;
      v_outcome := 'applied';
      v_to_delete := coalesce(v_row.mux_asset_id, p_asset_id);
    else
      v_outcome := 'ignored';
    end if;

  elsif p_event_type = 'asset_ready' then
    if v_row.status = 'ready' then
      v_outcome := 'ignored';
    elsif p_asset_id is null or p_playback_id is null or p_duration_ms is null or p_duration_ms <= 0 then
      update public.memorial_videos v
         set status = 'rejected', failure_reason = 'duration_unavailable',
             mux_asset_id = coalesce(v.mux_asset_id, p_asset_id), updated_at = now()
       where v.id = v_row.id;
      v_outcome := 'rejected';
      v_to_delete := p_asset_id;
    else
      -- Acceptation finale : la version EFFECTIVE de chaque autre créneau
      -- compte, avec sa durée mesurée : la version prête, ou, à défaut,
      -- l'ancienne version encore publique (VID-09). Jamais un créneau de trop.
      select count(distinct v.draft_video_id), coalesce(sum(v.verified_duration_ms), 0)
        into v_slots, v_total
        from public.memorial_videos v
       where v.memorial_id = v_row.memorial_id
         and (v.status = 'ready'
              or (v.status = 'superseded' and not exists (
                    select 1 from public.memorial_videos r
                     where r.memorial_id = v.memorial_id and r.draft_video_id = v.draft_video_id and r.status = 'ready')))
         and v.draft_video_id <> v_row.draft_video_id;
      -- 10-B3-C : capacité lue sous le verrou de l'hommage ; un remplacement
      -- réutilise son créneau et n'est jamais refusé s'il ne fait pas croître
      -- l'occupation (même politique que la réservation, même après une
      -- baisse des réglages). La durée comparée est toujours la durée MESURÉE.
      select * into v_settings from public.memorial_access_settings where id;
      if not found then raise exception 'memorial access settings missing' using errcode = 'HD500'; end if;
      select count(*) > 0, coalesce(max(v.verified_duration_ms), 0)
        into v_replacing, v_old_ms
        from public.memorial_videos v
       where v.memorial_id = v_row.memorial_id and v.draft_video_id = v_row.draft_video_id and v.id <> v_row.id
         and (v.status = 'ready'
              or (v.status = 'superseded' and not exists (
                    select 1 from public.memorial_videos r
                     where r.memorial_id = v.memorial_id and r.draft_video_id = v.draft_video_id and r.status = 'ready')));
      v_too_many := v_slots + 1 > v_settings.complete_video_slots and not v_replacing;
      if v_too_many
         or (v_total + p_duration_ms > v_settings.complete_video_total_ms
             and not (v_replacing and p_duration_ms <= v_old_ms)) then
        update public.memorial_videos v
           set status = 'rejected',
               failure_reason = case when v_too_many then 'too_many_videos' else 'over_total_duration' end,
               mux_asset_id = p_asset_id, verified_duration_ms = p_duration_ms, updated_at = now()
         where v.id = v_row.id;
        v_outcome := 'rejected';
        v_to_delete := p_asset_id;
      else
        -- Remplacement (VID-09) : si l'ancienne version prête est celle de
        -- la copie PUBLIÉE, elle est gardée (`superseded`) et reste servie
        -- aux visiteurs jusqu'à la republication ; sinon elle est retirée au
        -- moment où la nouvelle est acceptée, dans la même transaction.
        select * into v_old from public.memorial_videos v
         where v.memorial_id = v_row.memorial_id and v.draft_video_id = v_row.draft_video_id
           and v.status = 'ready' and v.id <> v_row.id
         for update;
        if found then
          if public.memorial_video_version_published_v1(v_old.memorial_id, v_old.draft_video_id, v_old.ready_at) then
            update public.memorial_videos v
               set status = 'superseded', updated_at = now()
             where v.id = v_old.id;
          else
            update public.memorial_videos v
               set status = 'deletion_requested', deletion_requested_at = now(), updated_at = now()
             where v.id = v_old.id;
            v_superseded := v_old.mux_asset_id;
          end if;
        end if;
        update public.memorial_videos v
           set status = 'ready', mux_asset_id = p_asset_id, mux_playback_id = p_playback_id,
               verified_duration_ms = p_duration_ms, failure_reason = null, updated_at = now()
         where v.id = v_row.id;
        v_outcome := 'accepted';
      end if;
    end if;
  else
    v_outcome := 'ignored';
  end if;

  insert into public.memorial_video_events (event_id, event_type, video_id, outcome)
  values (p_event_id, p_event_type, v_row.id, v_outcome);

  return query select v_outcome, v_row.id, v_to_delete, v_superseded;
end;
$$;

revoke all on function public.apply_memorial_video_event_v1(text,text,uuid,text,text,text,integer) from public, anon, authenticated, service_role;
grant execute on function public.apply_memorial_video_event_v1(text,text,uuid,text,text,text,integer) to service_role;
