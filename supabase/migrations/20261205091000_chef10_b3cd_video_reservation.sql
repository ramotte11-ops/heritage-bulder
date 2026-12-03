-- Chef 10 — 10-B3-C+D (2/4) : réservation d'envoi vidéo paramétrée.
--
-- Redéfinition CIBLÉE de reserve_memorial_video_upload_v1 (propriété Chef 10,
-- VID-09). Corps de départ : celui EN VIGUEUR, défini par
-- 20261126090000_vid09_published_replacement.sql (aucune migration
-- ultérieure ne le redéfinit), recopié à l'identique. Seules différences :
--  * la capacité est lue dans memorial_access_settings (1/4), sous le
--    verrou de l'hommage déjà pris par memorial_video_guard_v1 ;
--  * 3 → complete_video_slots, 600000 → complete_video_total_ms ;
--  * un remplacement (créneau déjà acquis : version prête ou ancienne
--    version publique) n'est jamais refusé s'il ne fait pas CROÎTRE
--    l'occupation, même après une baisse des réglages ;
--  * garde-fou physique : refus 'refused_physical_cap' quand les
--    ressources présumées présentes chez Mux atteignent
--    video_physical_rows_cap. Aucune suppression.
-- Signature, codes de retour historiques, ordre des verrous (hommage,
-- puis vidéos) et droits (service_role seul) inchangés.

create or replace function public.reserve_memorial_video_upload_v1(
  p_owner_id uuid,
  p_memorial_id uuid,
  p_draft_video_id text,
  p_declared_duration_ms integer
)
returns table (outcome text, video_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_guard text;
  v_slots integer;
  v_known_ms bigint;
  v_unknown integer;
  v_new_id uuid;
  v_settings public.memorial_access_settings%rowtype;
  v_replacing boolean;
  v_current_ms bigint;
  v_physical integer;
begin
  if p_owner_id is null or p_memorial_id is null or p_draft_video_id is null
     or p_draft_video_id !~ '^v-[A-Za-z0-9-]{1,64}$'
     or (p_declared_duration_ms is not null and p_declared_duration_ms <= 0) then
    return query select 'invalid'::text, null::uuid;
    return;
  end if;

  v_guard := public.memorial_video_guard_v1(p_owner_id, p_memorial_id);
  if v_guard is not null then
    return query select v_guard, null::uuid;
    return;
  end if;
  -- 10-B3-C : capacité lue sous le verrou de l'hommage pris par le guard.
  select * into v_settings from public.memorial_access_settings where id;
  if not found then raise exception 'memorial access settings missing' using errcode = 'HD500'; end if;

  -- Un envoi expiré ne bloque pas une nouvelle tentative.
  update public.memorial_videos v
     set status = 'cancelled', failure_reason = 'upload_expired', updated_at = now()
   where v.memorial_id = p_memorial_id
     and v.status in ('reserved', 'uploading')
     and v.upload_expires_at is not null
     and v.upload_expires_at < now();

  if exists (select 1 from public.memorial_videos v
              where v.memorial_id = p_memorial_id and v.draft_video_id = p_draft_video_id
                and v.status in ('reserved', 'uploading', 'processing')) then
    return query select 'refused_in_progress'::text, null::uuid;
    return;
  end if;

  -- 10-B3-C : un remplacement réutilise un créneau déjà acquis (sans croissance).
  v_replacing := exists (select 1 from public.memorial_videos v
                          where v.memorial_id = p_memorial_id and v.draft_video_id = p_draft_video_id
                            and v.status in ('ready', 'superseded'));

  -- Créneaux vivants après cette demande (un remplacement réutilise le sien).
  select count(distinct v.draft_video_id) into v_slots
    from public.memorial_videos v
   where v.memorial_id = p_memorial_id
     and (v.status in ('reserved', 'uploading', 'processing', 'ready')
               or (v.status = 'superseded' and not exists (
                     select 1 from public.memorial_videos r
                      where r.memorial_id = v.memorial_id and r.draft_video_id = v.draft_video_id and r.status = 'ready')))
     and v.draft_video_id <> p_draft_video_id;
  if v_slots + 1 > v_settings.complete_video_slots and not v_replacing then
    return query select 'refused_too_many'::text, null::uuid;
    return;
  end if;

  -- Durée de chaque AUTRE créneau : la plus grande connue de ses lignes
  -- vivantes ; un créneau dont une ligne vivante n'a aucune durée connue
  -- est « inconnu » (jamais compté comme zéro).
  -- Le créneau remplacé compte pour la plus grande de ses deux durées
  -- (l'ancienne vidéo reste valide tant que la nouvelle n'est pas acceptée).
  with slot as (
    select v.draft_video_id,
           max(coalesce(v.verified_duration_ms, v.declared_duration_ms)) as known_ms,
           bool_or(coalesce(v.verified_duration_ms, v.declared_duration_ms) is null) as has_unknown
      from public.memorial_videos v
     where v.memorial_id = p_memorial_id
       and (v.status in ('reserved', 'uploading', 'processing', 'ready')
                 or (v.status = 'superseded' and not exists (
                       select 1 from public.memorial_videos r
                        where r.memorial_id = v.memorial_id and r.draft_video_id = v.draft_video_id and r.status = 'ready')))
     group by v.draft_video_id
  )
  select coalesce(sum(case when s.draft_video_id = p_draft_video_id
                           then greatest(s.known_ms, coalesce(p_declared_duration_ms, 0))
                           else s.known_ms end), 0),
         count(*) filter (where s.has_unknown),
         coalesce(sum(s.known_ms), 0)
    into v_known_ms, v_unknown, v_current_ms
    from slot s;
  if not v_replacing then
    v_known_ms := v_known_ms + coalesce(p_declared_duration_ms, 0);
  end if;

  if p_declared_duration_ms is null then
    if v_known_ms >= v_settings.complete_video_total_ms then
      return query select 'refused_duration'::text, null::uuid;
      return;
    end if;
    if v_unknown > 0 then
      return query select 'refused_unknown_pending'::text, null::uuid;
      return;
    end if;
  elsif v_known_ms > v_settings.complete_video_total_ms
        and not (v_replacing and v_known_ms <= v_current_ms) then
    return query select 'refused_duration'::text, null::uuid;
    return;
  end if;

  -- 10-B3-C : garde-fou PHYSIQUE (ressources présumées présentes chez Mux,
  -- remplacements compris). Il refuse l'admission, ne supprime jamais rien.
  select count(*) into v_physical
    from public.memorial_videos v
   where v.memorial_id = p_memorial_id
     and public.memorial_video_holds_provider_resource_v1(v.memorial_id, v.status, v.mux_asset_id, v.mux_upload_id,
           v.upload_expires_at, v.deleted_at, v.deletion_verified_at, v.updated_at,
           v_settings.video_late_asset_window, make_interval(secs => v_settings.video_upload_timeout_seconds));
  if v_physical + 1 > v_settings.video_physical_rows_cap then
    return query select 'refused_physical_cap'::text, null::uuid;
    return;
  end if;

  insert into public.memorial_videos (memorial_id, owner_id, draft_video_id, status, declared_duration_ms)
  values (p_memorial_id, p_owner_id, p_draft_video_id, 'reserved', p_declared_duration_ms)
  returning id into v_new_id;

  return query select 'reserved'::text, v_new_id;
end;
$$;

revoke all on function public.reserve_memorial_video_upload_v1(uuid, uuid, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.reserve_memorial_video_upload_v1(uuid, uuid, text, integer) to service_role;
