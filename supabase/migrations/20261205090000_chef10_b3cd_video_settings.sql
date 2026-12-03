-- Chef 10 — 10-B3-C+D (1/4) : réglages communs de la capacité vidéo.
--
-- Migration ADDITIVE. Aucune fonction existante n'est redéfinie ici ; les
-- réglages sont créés AVANT les fonctions qui en dépendent (2/4 réservation,
-- 3/4 acceptation finale, 4/4 garde du brouillon).
--
-- Plage réservée par le Chef 10 au lot vidéo : 20261205090000 à
-- 20261205099999, postérieure aux migrations 11-E.3-A réservées par le
-- Chef 11 (20261203100000, 20261203101000, 20261203102000) et laissant
-- libres les jours 20261203 et 20261204 pour 11-E.3-A.2.
--
-- Décisions PO (offre complète à 119 € TTC) : 6 vidéos, 20 minutes
-- cumulées (1 200 000 ms, durée MESURÉE par Mux), 2 Go DÉCIMAUX par fichier
-- (2 000 000 000 octets, sous réserve de recette), garde-fou physique
-- expérimental de 18 ressources fournisseur par hommage.
--
-- 10-B3-C+D-R1 (délégation Chef 11, PO) : délai des NOUVELLES adresses
-- d'envoi direct porté à 21 600 s (6 h ; Mux accepte 60 à 604 800 s). La
-- durée effectivement renvoyée par Mux reste la seule source de
-- upload_expires_at ; une adresse déjà délivrée (1 h) n'est jamais
-- prolongée. Ce délai est distinct du bail technique de réconciliation
-- (reconcile_claimed_until), qui ne change pas.
--
-- Source de vérité : ces colonnes. TypeScript en est un miroir figé
-- (lib/memorial/video/video-capacity.ts), dont l'égalité avec les valeurs
-- par défaut ci-dessous est vérifiée par un test. AUCUNE interface
-- d'administration ne peut les modifier à ce stade : une modification ne
-- serait propagée ni au Builder, ni à l'offre, ni aux messages (courrier
-- Chef 11, § 6). Toute évolution passe par une migration revue.

-- ---------------------------------------------------------------------
-- 1. Réglages
-- ---------------------------------------------------------------------
alter table public.memorial_access_settings
  add column complete_video_slots integer not null default 6,
  add column complete_video_total_ms integer not null default 1200000,
  add column video_physical_rows_cap integer not null default 18,
  add column video_file_max_bytes bigint not null default 2000000000,
  add column video_late_asset_window interval not null default interval '24 hours',
  add column video_upload_timeout_seconds integer not null default 21600,
  add constraint memorial_access_settings_video_capacity check (
    complete_video_slots between 1 and 20
    and complete_video_total_ms between 60000 and 7200000
    and video_physical_rows_cap >= 2 * complete_video_slots
    and video_file_max_bytes > 0
    and video_late_asset_window >= interval '1 hour'
    and video_upload_timeout_seconds between 60 and 604800
  );

comment on column public.memorial_access_settings.complete_video_slots is
  '10-B3-C : capacité COMMERCIALE — créneaux vidéo vivants par hommage en offre complète. Une baisse ne retire rien : elle refuse seulement les nouvelles croissances.';
comment on column public.memorial_access_settings.complete_video_total_ms is
  '10-B3-C : capacité COMMERCIALE — durée cumulée des créneaux, mesurée par Mux à l''acceptation finale (la durée déclarée ne sert qu''à la pré-admission).';
comment on column public.memorial_access_settings.video_physical_rows_cap is
  '10-B3-C : garde-fou PHYSIQUE expérimental — ressources présumées présentes chez Mux par hommage (voir memorial_video_holds_provider_resource_v1). Refuse les nouvelles admissions, ne supprime jamais rien.';
comment on column public.memorial_access_settings.video_file_max_bytes is
  '10-B3-C : plafond par fichier, en octets DÉCIMAUX (2 Go = 2 000 000 000). Contrôlé sur la taille DÉCLARÉE (navigateur, puis serveur) : Mux n''offre aucun plafond d''envoi ni ne restitue la taille reçue ; ce n''est donc pas une borne physique inviolable.';
comment on column public.memorial_access_settings.video_late_asset_window is
  '10-B3-C+D-R1 : surveillance MINIMALE comptée depuis la DERNIÈRE expiration possible d''une adresse d''envoi. Jamais une preuve de disparition : une adresse délivrée ne libère la capacité physique qu''avec une preuve de nettoyage (deleted_at) ET cette fenêtre écoulée ; un événement plus tardif est toujours traité.';
comment on column public.memorial_access_settings.video_upload_timeout_seconds is
  '10-B3-C+D-R1 : délai demandé à Mux pour une NOUVELLE adresse d''envoi direct (21 600 s = 6 h). upload_expires_at reste la durée renvoyée par Mux ; une adresse déjà délivrée n''est jamais prolongée. Distinct du bail de réconciliation (reconcile_claimed_until).';

-- ---------------------------------------------------------------------
-- 2. Ressource fournisseur présumée (lignes locales ≠ ressources Mux)
-- ---------------------------------------------------------------------
-- Une ligne locale de memorial_videos n'est pas une ressource Mux, et une
-- ligne terminale ne prouve pas l'absence de ressource. Une ligne compte
-- comme ressource PRÉSUMÉE PRÉSENTE (ou pouvant apparaître) tant que :
--  * elle est vivante, protégée ou en suppression non confirmée
--    (reserved, uploading, processing, ready, superseded, deletion_requested) ;
--  * elle est refusée, en échec ou annulée avec un asset connu dont la
--    suppression n'est pas confirmée (deleted_at nul) ;
--  * (R1) elle est terminale, sans asset connu, avec une adresse d'envoi
--    DÉLIVRÉE : jusqu'à la PREUVE de nettoyage (deleted_at, posé par
--    confirm_memorial_video_deleted_v1 après vérification de l'envoi chez
--    Mux par la réconciliation) ET la fin de la surveillance minimale
--    (dernière expiration de l'adresse + video_late_asset_window). Le temps
--    seul ne libère jamais rien ; une adresse sans échéance connue compte
--    jusqu'à la preuve ;
--  * (R1) elle est terminale sans asset ni adresse connus (création
--    ambiguë : réponse de Mux perdue, rattachement manqué). L'adresse n'a
--    alors JAMAIS été remise à quiconque : aucun envoi ne peut avoir lieu ;
--    l'objet d'envoi éventuel expire chez Mux au plus tard
--    video_upload_timeout_seconds après la tentative. La ligne compte
--    pendant ce délai PLUS la surveillance minimale, comptés depuis sa
--    dernière modification (borne haute de la tentative) ;
--  * son hommage est définitivement supprimé et la purge 11-C n'a pas
--    vérifié sa disparition (deletion_verified_at nul).
-- Une ligne ne libère donc la capacité physique qu'après le contrat de
-- nettoyage correspondant (confirm_memorial_video_deleted_v1, asset_deleted,
-- purge 11-C vérifiée). Un asset découvert tardivement (notification ou
-- réconciliation), même après la fenêtre, réinscrit mux_asset_id : la
-- ligne recompte aussitôt, sans jamais revivre.
-- Arguments scalaires (et non le type ligne memorial_videos) : aucune
-- dépendance de type n'est créée, les retours arrière historiques de VID-07
-- et VID-09 restent applicables tels quels.
create function public.memorial_video_holds_provider_resource_v1(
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
          and p_asset_id is null and p_upload_id is null and p_deleted_at is null
          and (p_updated_at is null or p_updated_at + p_upload_timeout + p_late_window > now()))
      or (p_deletion_verified_at is null and (p_asset_id is not null or p_upload_id is not null)
          and exists (select 1 from public.memorials m
                       where m.id = p_memorial_id and m.permanently_deleted_at is not null));
$$;
revoke all on function public.memorial_video_holds_provider_resource_v1(uuid, text, text, text, timestamptz, timestamptz, timestamptz, timestamptz, interval, interval)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Occupation d'un hommage — mesure seule (service_role)
-- ---------------------------------------------------------------------
-- Distingue explicitement : lignes locales, ressources fournisseur
-- présumées, créneaux commerciaux et durée commerciale mesurée, versions
-- publiques protégées et lignes en attente de nettoyage.
create function public.read_memorial_video_occupancy_v1(p_memorial_id uuid)
returns table (
  local_rows integer,
  provider_resources integer,
  commercial_slots integer,
  commercial_verified_ms bigint,
  protected_public_versions integer,
  awaiting_cleanup integer,
  slots_cap integer,
  total_ms_cap integer,
  physical_cap integer
) language sql stable security definer set search_path = ''
as $$
  with s as (select * from public.memorial_access_settings where id),
       v as (select x.*, public.memorial_video_holds_provider_resource_v1(x.memorial_id, x.status, x.mux_asset_id, x.mux_upload_id,
                 x.upload_expires_at, x.deleted_at, x.deletion_verified_at, x.updated_at,
                 (select video_late_asset_window from s),
                 (select make_interval(secs => video_upload_timeout_seconds) from s)) as holds
               from public.memorial_videos x where x.memorial_id = p_memorial_id),
       effective as (
         select v.draft_video_id, v.verified_duration_ms from v
          where v.status = 'ready'
             or (v.status = 'superseded' and not exists (
                   select 1 from v r where r.draft_video_id = v.draft_video_id and r.status = 'ready')))
  select (select count(*) from v)::integer,
         (select count(*) from v where v.holds)::integer,
         (select count(distinct v.draft_video_id) from v
           where v.status in ('reserved', 'uploading', 'processing', 'ready')
              or (v.status = 'superseded' and not exists (
                    select 1 from v r where r.draft_video_id = v.draft_video_id and r.status = 'ready')))::integer,
         (select coalesce(sum(e.verified_duration_ms), 0) from effective e)::bigint,
         (select count(*) from v where v.status = 'superseded')::integer,
         (select count(*) from v where v.holds and v.status not in ('reserved', 'uploading', 'processing', 'ready', 'superseded'))::integer,
         (select complete_video_slots from s),
         (select complete_video_total_ms from s),
         (select video_physical_rows_cap from s);
$$;
revoke all on function public.read_memorial_video_occupancy_v1(uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_memorial_video_occupancy_v1(uuid) to service_role;
