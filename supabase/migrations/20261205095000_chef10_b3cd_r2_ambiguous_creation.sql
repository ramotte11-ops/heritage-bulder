-- Chef 10 — 10-B3-C+D-R2 (6/6) : créations ambiguës chez Mux.
--
-- Réserve R3 du Chef 11 levée : une ligne terminale SANS adresse d'envoi
-- ni asset connus (réponse de Mux perdue, rattachement manqué, retrait ou
-- annulation pendant la création) ne libère plus JAMAIS la capacité
-- physique par le seul temps écoulé. Les 30 h (délai d'envoi + surveillance
-- minimale) restent une durée MINIMALE, jamais une preuve.
--
-- Libération seulement après rapprochement chez Mux, fait par la
-- réconciliation globale (sous bail de revendication) :
--  * inventaire des envois par passthrough (= identifiant de la ligne),
--    mécanisme de la PR #154 (findUnknownUploads, double parcours,
--    reprise par point de contrôle) ;
--  * un envoi trouvé et vérifié (passthrough identique, aucune autre ligne
--    ne le connaît, aucun asset connu d'HERITAGE) est INSCRIT sur la ligne
--    (record_memorial_video_upload_v1) : la ligne rejoint le chemin
--    ordinaire et prouvé (lecture, annulation, suppression de l'asset,
--    confirmation) ;
--  * un inventaire COMPLET sans aucun envoi pour cette ligne est la preuve
--    vérifiable d'absence (confirm_memorial_video_absent_v1) ;
--  * inventaire incomplet, erreur, correspondance ambiguë : RIEN n'est
--    confirmé, la ligne reste comptée.
--
-- Preuve : deletion_verified_at (« disparition vérifiée chez le
-- fournisseur », sens 11-C), posé seulement par la purge 11-C vérifiée ou
-- par confirm_memorial_video_absent_v1. deleted_at seul NE suffit PLUS pour
-- une ligne sans identifiant : le retrait d'une réservation (11-D) le pose
-- sans aucune vérification chez Mux.
--
-- Hommage définitivement supprimé : jamais traité ici (revendication et
-- fonctions l'excluent) ; la purge terminale 11-C / PR #154 garde la main.
--
-- Migration ADDITIVE : une table de reprise (point de contrôle par ligne,
-- supprimé à la résolution ; aucun inventaire global permanent), quatre
-- fonctions nouvelles, et trois redéfinitions minimales de fonctions du lot
-- 10-B3-C+D (prédicat, revendication, liste historique), chacune reprise de
-- son corps en vigueur avec la seule règle R2.

-- ---------------------------------------------------------------------
-- 1. Point de contrôle d'inventaire, par ligne ambiguë
-- ---------------------------------------------------------------------
-- Sans clé étrangère, volontairement : le retour arrière historique de
-- VID-07 supprime memorial_videos sans cascade (contrat test-local.sh). Les
-- lignes ne sont écrites et effacées que par les fonctions sous bail
-- ci-dessous ; une ligne résiduelle (vidéo disparue) ne donne accès à rien.
create table public.memorial_video_mux_scans (
  video_id uuid primary key,
  checkpoint jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.memorial_video_mux_scans enable row level security;
revoke all on table public.memorial_video_mux_scans from public, anon, authenticated, service_role;
comment on table public.memorial_video_mux_scans is
  '10-B3-C+D-R2 : reprise de l''inventaire Mux par passthrough d''une ligne à création ambiguë. Transitoire : supprimée à la résolution. Aucun accès direct (fonctions sous bail seulement).';

-- ---------------------------------------------------------------------
-- 2. Prédicat : la création ambiguë ne se libère plus avec le temps seul
-- ---------------------------------------------------------------------
-- Corps en vigueur (20261205090000, R1) ; seule la branche « sans asset ni
-- adresse » change : il faut la PREUVE vérifiée (deletion_verified_at, avec
-- deleted_at) ET la surveillance minimale écoulée.
create or replace function public.memorial_video_holds_provider_resource_v1(
  p_memorial_id uuid, p_status text, p_asset_id text, p_upload_id text,
  p_upload_expires_at timestamptz, p_deleted_at timestamptz,
  p_deletion_verified_at timestamptz, p_updated_at timestamptz,
  p_late_window interval, p_upload_timeout interval
)
returns boolean language sql stable set search_path = ''
as $$
  select p_status in ('reserved', 'uploading', 'processing', 'ready', 'superseded', 'deletion_requested')
      or (p_status in ('rejected', 'errored', 'cancelled', 'deleted') and p_deleted_at is null
          and p_asset_id is not null)
      or (p_status in ('rejected', 'errored', 'cancelled', 'deleted')
          and p_asset_id is null and p_upload_id is not null
          and (p_deleted_at is null or p_upload_expires_at is null
               or p_upload_expires_at + p_late_window > now()))
      or (p_status in ('rejected', 'errored', 'cancelled', 'deleted')
          and p_asset_id is null and p_upload_id is null
          and (p_deleted_at is null or p_deletion_verified_at is null or p_updated_at is null
               or p_updated_at + p_upload_timeout + p_late_window > now()))
      or (p_deletion_verified_at is null and (p_asset_id is not null or p_upload_id is not null)
          and exists (select 1 from public.memorials m
                       where m.id = p_memorial_id and m.permanently_deleted_at is not null));
$$;
revoke all on function public.memorial_video_holds_provider_resource_v1(uuid, text, text, text, timestamptz, timestamptz, timestamptz, timestamptz, interval, interval)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Revendication et liste historique : même candidat ajouté (symétrie)
-- ---------------------------------------------------------------------
-- Corps en vigueur : 20261205094000 (R1). Candidat R2 : ligne refusée, en
-- échec, annulée ou supprimée, sans asset ni adresse, sans disparition
-- vérifiée. (Une ligne en suppression demandée l'est déjà par son statut.)
create or replace function public.claim_memorial_videos_for_reconcile_v1(
  p_holder uuid,
  p_stale_before timestamptz,
  p_limit integer,
  p_claim_seconds integer default 600
)
returns table (video_id uuid, memorial_id uuid, status text, upload_id text, asset_id text, upload_expires_at timestamptz, attempts integer)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if p_holder is null or p_stale_before is null then
    return;
  end if;
  return query
    with candidates as (
      select v.id
        from public.memorial_videos v
       where (v.status in ('reserved', 'uploading', 'processing', 'deletion_requested')
              or (v.status in ('rejected', 'errored', 'cancelled') and v.mux_asset_id is not null and v.deleted_at is null)
              -- 10-B3-C+D-R1 : adresse délivrée, aucun asset connu, nettoyage non prouvé.
              or (v.status in ('rejected', 'errored', 'cancelled') and v.mux_asset_id is null
                  and v.mux_upload_id is not null and v.deleted_at is null)
              -- 10-B3-C+D-R2 : création ambiguë (ni adresse ni asset connus), absence non prouvée.
              or (v.status in ('rejected', 'errored', 'cancelled', 'deleted') and v.mux_asset_id is null
                  and v.mux_upload_id is null and v.deletion_verified_at is null))
         and not exists (select 1 from public.memorials m where m.id=v.memorial_id and m.permanently_deleted_at is not null)
         and v.updated_at < p_stale_before
         and (v.reconcile_claimed_until is null or v.reconcile_claimed_until < now())
         and (v.reconcile_next_at is null or v.reconcile_next_at <= now())
       order by v.updated_at, v.id
       limit least(greatest(coalesce(p_limit, 25), 1), 100)
       for update skip locked
    )
    update public.memorial_videos v
       set reconcile_claimed_by = p_holder,
           reconcile_claimed_until = now() + make_interval(secs => least(greatest(coalesce(p_claim_seconds, 600), 30), 3600))
      from candidates c
     where v.id = c.id
    returning v.id, v.memorial_id, v.status, v.mux_upload_id, v.mux_asset_id, v.upload_expires_at, v.reconcile_attempts;
end;
$$;
revoke all on function public.claim_memorial_videos_for_reconcile_v1(uuid,timestamptz,integer,integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_memorial_videos_for_reconcile_v1(uuid,timestamptz,integer,integer) to service_role;

create or replace function public.list_memorial_videos_to_reconcile_v1(p_stale_before timestamptz, p_limit integer)
returns table (video_id uuid, memorial_id uuid, status text, upload_id text, asset_id text, upload_expires_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select v.id, v.memorial_id, v.status, v.mux_upload_id, v.mux_asset_id, v.upload_expires_at
    from public.memorial_videos v
   where (v.status in ('reserved', 'uploading', 'processing', 'deletion_requested')
          or (v.status in ('rejected', 'errored', 'cancelled') and v.mux_asset_id is not null and v.deleted_at is null)
          -- 10-B3-C+D-R1 : adresse délivrée, aucun asset connu, nettoyage non prouvé.
          or (v.status in ('rejected', 'errored', 'cancelled') and v.mux_asset_id is null
              and v.mux_upload_id is not null and v.deleted_at is null)
          -- 10-B3-C+D-R2 : création ambiguë (ni adresse ni asset connus), absence non prouvée.
          or (v.status in ('rejected', 'errored', 'cancelled', 'deleted') and v.mux_asset_id is null
              and v.mux_upload_id is null and v.deletion_verified_at is null))
     and v.updated_at < p_stale_before
   order by v.updated_at
   limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;
revoke all on function public.list_memorial_videos_to_reconcile_v1(timestamptz, integer) from public, anon, authenticated, service_role;
grant execute on function public.list_memorial_videos_to_reconcile_v1(timestamptz, integer) to service_role;

-- ---------------------------------------------------------------------
-- 4. Fonctions sous bail de revendication (service_role seul)
-- ---------------------------------------------------------------------
-- Ligne ambiguë : refusée, en échec, annulée, en suppression demandée ou
-- supprimée, sans asset ni adresse, sans disparition vérifiée. Chaque fonction verrouille l'hommage
-- (même ordre que les autres RPC vidéo), exige le bail EN COURS du
-- détenteur et refuse un hommage définitivement supprimé (purge 11-C).
create function public.memorial_video_ambiguous_claim_v1(p_holder uuid, p_video_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.memorial_videos;
begin
  if p_holder is null or p_video_id is null then return 'invalid'; end if;
  select * into v_row from public.memorial_videos v where v.id = p_video_id;
  if not found then return 'not_found'; end if;
  perform 1 from public.memorials m where m.id = v_row.memorial_id for update;
  select * into v_row from public.memorial_videos v where v.id = p_video_id for update;
  if v_row.reconcile_claimed_by is distinct from p_holder
     or v_row.reconcile_claimed_until is null or v_row.reconcile_claimed_until <= now() then
    return 'not_claimed';
  end if;
  if exists (select 1 from public.memorials m where m.id = v_row.memorial_id and m.permanently_deleted_at is not null) then
    return 'closed';
  end if;
  if v_row.status not in ('rejected', 'errored', 'cancelled', 'deletion_requested', 'deleted')
     or v_row.mux_asset_id is not null or v_row.mux_upload_id is not null or v_row.deletion_verified_at is not null then
    return 'not_ambiguous';
  end if;
  return 'ambiguous';
end;
$$;
revoke all on function public.memorial_video_ambiguous_claim_v1(uuid, uuid) from public, anon, authenticated, service_role;

-- Lecture du point de contrôle (null : nouvel inventaire).
create function public.read_memorial_video_mux_scan_v1(p_holder uuid, p_video_id uuid)
returns table (outcome text, checkpoint jsonb)
language plpgsql security definer set search_path = ''
as $$
declare
  v_outcome text := public.memorial_video_ambiguous_claim_v1(p_holder, p_video_id);
begin
  return query select v_outcome,
    case when v_outcome = 'ambiguous'
         then (select s.checkpoint from public.memorial_video_mux_scans s where s.video_id = p_video_id) end;
end;
$$;
revoke all on function public.read_memorial_video_mux_scan_v1(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_memorial_video_mux_scan_v1(uuid, uuid) to service_role;

-- Sauvegarde (ou effacement, p_checkpoint null) du point de contrôle.
create function public.save_memorial_video_mux_scan_v1(p_holder uuid, p_video_id uuid, p_checkpoint jsonb)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_outcome text := public.memorial_video_ambiguous_claim_v1(p_holder, p_video_id);
begin
  if v_outcome <> 'ambiguous' then return v_outcome; end if;
  if p_checkpoint is null or jsonb_typeof(p_checkpoint) <> 'object' then
    delete from public.memorial_video_mux_scans s where s.video_id = p_video_id;
  else
    insert into public.memorial_video_mux_scans as s (video_id, checkpoint, updated_at)
    values (p_video_id, p_checkpoint, now())
    on conflict (video_id) do update set checkpoint = excluded.checkpoint, updated_at = now();
  end if;
  return 'saved';
end;
$$;
revoke all on function public.save_memorial_video_mux_scan_v1(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_memorial_video_mux_scan_v1(uuid, uuid, jsonb) to service_role;

-- Envoi retrouvé par passthrough et vérifié chez Mux : inscrit sur la ligne.
-- Aucune autre ligne ne doit connaître cet envoi. L'échéance inscrite est
-- une borne HAUTE : création au plus tard à la dernière modification de la
-- ligne, délai demandé au plus video_upload_timeout_seconds. Toute
-- suppression non vérifiée est annulée (deleted_at nul ; « supprimée »
-- redevient « suppression demandée ») : la ligne reste comptée jusqu'à la
-- preuve du chemin ordinaire. Jamais de résurrection (aucun statut vivant).
create function public.record_memorial_video_upload_v1(p_holder uuid, p_video_id uuid, p_upload_id text)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_outcome text;
  v_timeout integer;
begin
  if p_upload_id is null or p_upload_id !~ '^[a-zA-Z0-9_-]{1,200}$' then return 'invalid'; end if;
  v_outcome := public.memorial_video_ambiguous_claim_v1(p_holder, p_video_id);
  if v_outcome <> 'ambiguous' then return v_outcome; end if;
  if exists (select 1 from public.memorial_videos o where o.mux_upload_id = p_upload_id and o.id <> p_video_id) then
    return 'conflict';
  end if;
  select s.video_upload_timeout_seconds into v_timeout from public.memorial_access_settings s where s.id;
  update public.memorial_videos v
     set mux_upload_id = p_upload_id,
         upload_expires_at = coalesce(v.upload_expires_at, v.updated_at + make_interval(secs => coalesce(v_timeout, 604800))),
         status = case when v.status = 'deleted' then 'deletion_requested' else v.status end,
         deleted_at = null,
         updated_at = now()
   where v.id = p_video_id;
  delete from public.memorial_video_mux_scans s where s.video_id = p_video_id;
  return 'recorded';
end;
$$;
revoke all on function public.record_memorial_video_upload_v1(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.record_memorial_video_upload_v1(uuid, uuid, text) to service_role;

-- Inventaire COMPLET sans aucun envoi pour cette ligne : preuve d'absence.
-- Pose deletion_verified_at et deleted_at (et « supprimée » pour une
-- suppression demandée) ; la
-- surveillance minimale court encore (prédicat) et tout événement tardif
-- reste traité (asset nouveau → deleted_at remis à nul, sans résurrection).
create function public.confirm_memorial_video_absent_v1(p_holder uuid, p_video_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_outcome text := public.memorial_video_ambiguous_claim_v1(p_holder, p_video_id);
begin
  if v_outcome <> 'ambiguous' then return v_outcome; end if;
  update public.memorial_videos v
     set status = case when v.status = 'deletion_requested' then 'deleted' else v.status end,
         deleted_at = coalesce(v.deleted_at, now()), deletion_verified_at = now(), updated_at = now()
   where v.id = p_video_id;
  delete from public.memorial_video_mux_scans s where s.video_id = p_video_id;
  return 'confirmed';
end;
$$;
revoke all on function public.confirm_memorial_video_absent_v1(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.confirm_memorial_video_absent_v1(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
