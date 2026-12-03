-- Chef 10 — 10-B3-C+D-R1 (5/5) : réconciliation des adresses d'envoi
-- terminales sans asset connu.
--
-- Contexte (délégation Chef 11, PO) : les nouvelles adresses d'envoi direct
-- durent 6 h et video_late_asset_window (24 h) n'est plus qu'une
-- surveillance MINIMALE. Une ligne refusée, en échec ou annulée qui porte une
-- adresse délivrée (mux_upload_id) mais aucun asset connu ne libère plus la
-- capacité physique par la seule échéance : elle attend la PREUVE de
-- nettoyage (deleted_at, posé par confirm_memorial_video_deleted_v1).
--
-- Cette preuve existe déjà côté serveur (retireVideoObject, inchangé) :
-- lecture de l'envoi chez Mux, annulation s'il attend encore, suppression de
-- l'asset éventuellement créé, recherche des assets issus de l'envoi si Mux
-- ne le connaît plus ; un envoi encore en attente ou d'état inconnu ne
-- confirme RIEN. Il manquait seulement de SÉLECTIONNER ces lignes.
--
-- Redéfinition minimale : corps en vigueur repris à l'identique de
-- 20261202100000_chef11_11c_permanent_deletion.sql (aucune redéfinition
-- ultérieure, vérifié sur 2dad223), avec UN candidat de plus. Signature,
-- bail technique (p_claim_seconds, 30 à 3 600 s, distinct du délai d'envoi),
-- ordre, plafond, verrouillage, exclusion des hommages définitivement
-- supprimés (purge 11-C) et droits sont inchangés.
--
-- Aucune ligne n'est jamais rendue vivante : confirm_memorial_video_deleted_v1
-- ne pose que deleted_at sur une ligne terminale ; un asset découvert plus
-- tard reste traité par apply_memorial_video_event_v1 (suppression, sans
-- résurrection).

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
                  and v.mux_upload_id is not null and v.deleted_at is null))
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

-- Même candidat dans la liste historique VID-07 (passage de réconciliation
-- par lot de hosted-video-service.reconcile) : corps en vigueur repris à
-- l'identique de 20261125090000_vid07_memorial_videos.sql (jamais
-- redéfini depuis), un candidat de plus. VID-08 exige que la revendication
-- et cette liste couvrent les mêmes lignes.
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
              and v.mux_upload_id is not null and v.deleted_at is null))
     and v.updated_at < p_stale_before
   order by v.updated_at
   limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;
revoke all on function public.list_memorial_videos_to_reconcile_v1(timestamptz, integer) from public, anon, authenticated, service_role;
grant execute on function public.list_memorial_videos_to_reconcile_v1(timestamptz, integer) to service_role;

notify pgrst, 'reload schema';
