-- Chef 10 — 10-B3-A+B : capacité photographique et album optimisé.
--
-- Migration ADDITIVE. Aucune fonction existante n'est redéfinie (contrats
-- 08-C, 10-B2, 11-B, 11-C et 11-D intacts) ; tout passe par des réglages,
-- une colonne nullable, une table d'intentions, trois déclencheurs et des
-- fonctions nouvelles.
--
-- Sérialisation (courrier Chef 11, Q1) : le verrou de l'hommage reste le
-- point de sérialisation. Les réservations le prennent en exclusif
-- (reserve_memorial_media_upload_v1, FOR UPDATE) ; toute écriture du
-- brouillon — RPC ou écriture directe autorisée — le prend en partage
-- NOWAIT (garde 11-C memorial_drafts_guard_permanent_deletion, rejouée ici
-- de façon idempotente). Les deux ne peuvent donc pas s'entrelacer, et
-- aucun ordre de verrou nouveau n'est introduit : hommage, puis enfants,
-- puis réclamations de nettoyage.
--
-- Codes d'erreur nouveaux, distincts des contrats historiques :
--   HD414  composition de galerie pleine (500 hors Hero)
--   HD415  capacité physique temporairement indisponible (1 100 lignes)
--   HD416  fichier préparé au-delà du plafond technique (2 / 4 Mio)

-- ---------------------------------------------------------------------
-- 1. Réglages
-- ---------------------------------------------------------------------
alter table public.memorial_access_settings
  add column complete_gallery_items_cap integer not null default 500,
  add column gallery_unclaimed_media_cap integer not null default 1100,
  add column gallery_file_max_bytes bigint not null default 2097152,
  add column hero_file_max_bytes bigint not null default 4194304,
  add column album_variant_max_bytes integer not null default 307200,
  add column gallery_replacement_intent_window interval not null default interval '10 minutes',
  add constraint memorial_access_settings_photo_capacity check (
    complete_gallery_items_cap > 0
    and gallery_unclaimed_media_cap >= 2 * complete_gallery_items_cap
    and gallery_file_max_bytes > 0
    and hero_file_max_bytes > 0
    and album_variant_max_bytes > 0
    and gallery_replacement_intent_window > interval '0'
  );

comment on column public.memorial_access_settings.complete_gallery_items_cap is
  '10-B3-A : places commerciales de galerie (hors Hero) dans la composition du brouillon, pour toute offre (arbitrage PO).';
comment on column public.memorial_access_settings.gallery_unclaimed_media_cap is
  '10-B3-A : garde-fou physique — lignes media de galerie encore présentes par hommage, réclamées pour nettoyage comprises. Hypothèse de dimensionnement, pas un plafond d''octets.';

-- ---------------------------------------------------------------------
-- 2. Variante d'album (fichier voisin album-960.webp, sans ligne media)
-- ---------------------------------------------------------------------
alter table public.media
  add column album_variant_bytes integer,
  add constraint media_album_variant_bytes_positive check (album_variant_bytes is null or album_variant_bytes > 0),
  add constraint media_album_variant_gallery_ready check (
    album_variant_bytes is null or (purpose = 'gallery' and status in ('ready', 'pending'))
  );

comment on column public.media.album_variant_bytes is
  '10-B3-B : poids de la variante d''album <hommage>/<média>/album-960.webp validée côté serveur. NULL = aucune variante servie (repli sur l''image principale). Écrite uniquement par record_media_album_variant_v1.';

-- ---------------------------------------------------------------------
-- 3. Intentions de remplacement (courrier Chef 11, Q3)
-- ---------------------------------------------------------------------
-- Une composition pleine n'admet une nouvelle réservation que si elle est
-- liée à une intention vérifiable : remplacer une photographie PRÉSENTE
-- dans le brouillon. Rien n'est retiré ni supprimé par l'intention : la
-- photographie remplacée reste dans le brouillon jusqu'à l'enregistrement
-- de l'échange, et la copie publique n'est jamais touchée.
create table public.gallery_replacement_intents (
  id uuid primary key default gen_random_uuid(),
  memorial_id uuid not null references public.memorials(id) on delete cascade,
  owner_id uuid not null references public.owners(id),
  replaced_media_id uuid not null references public.media(id) on delete cascade,
  reserved_media_id uuid unique references public.media(id) on delete cascade deferrable initially deferred,
  created_at timestamptz not null default clock_timestamp()
);
create unique index gallery_replacement_intents_one_free
  on public.gallery_replacement_intents(memorial_id, replaced_media_id) where reserved_media_id is null;
create index gallery_replacement_intents_memorial
  on public.gallery_replacement_intents(memorial_id, created_at);
alter table public.gallery_replacement_intents enable row level security;
revoke all on table public.gallery_replacement_intents from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 4. Lectures internes (aucun droit d'exécution accordé)
-- ---------------------------------------------------------------------
create function public.gallery_composition_count_v1(p_content jsonb)
returns integer language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(p_content #> '{gallery,items}') = 'array'
    then jsonb_array_length(p_content #> '{gallery,items}') else 0 end;
$$;

-- Réservations de galerie fraîches, non référencées, non réclamées et non
-- liées à une intention : elles occupent une place commerciale.
create function public.gallery_unbound_reservations_v1(p_memorial_id uuid, p_draft jsonb, p_window interval)
returns integer language sql stable set search_path = ''
as $$
  select count(*)::integer
    from public.media md
   where md.memorial_id = p_memorial_id
     and md.purpose = 'gallery'
     and md.status in ('pending', 'ready')
     and md.created_at > clock_timestamp() - p_window
     and not exists (select from public.memorial_photo_ids_v1(p_draft) d(id) where d.id = md.id::text)
     and not exists (select from public.memorial_published_snapshots s
                      where s.memorial_id = p_memorial_id
                        and public.memorial_content_references_media_v1(s.content, md.id))
     and not exists (select from public.pending_media_cleanup_claims c
                      where c.media_id = md.id and c.completed_at is null)
     and not exists (select from public.gallery_replacement_intents i
                      where i.reserved_media_id = md.id);
$$;

revoke all on function public.gallery_composition_count_v1(jsonb),
  public.gallery_unbound_reservations_v1(uuid, jsonb, interval)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 5. Composition du brouillon : toutes les écritures (RPC, directe, service)
-- ---------------------------------------------------------------------
-- Une composition ne peut CROÎTRE que si la composition nouvelle plus les
-- réservations non liées tiennent dans la capacité. Les réductions, les
-- réorganisations, les légendes et les remplacements à nombre égal restent
-- toujours permis, y compris pour un hommage historique au-delà du plafond.
create function public.guard_gallery_composition_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_old integer := case when tg_op = 'UPDATE' then public.gallery_composition_count_v1(old.content) else 0 end;
  v_new integer := public.gallery_composition_count_v1(new.content);
  v_settings public.memorial_access_settings%rowtype;
begin
  if v_new <= v_old then return new; end if;
  -- Même verrou, même mode et même NOWAIT que la garde 11-C : sans effet
  -- s'il est déjà tenu, et jamais un ordre inverse.
  perform 1 from public.memorials m where m.id = new.memorial_id for share nowait;
  select * into v_settings from public.memorial_access_settings where id;
  if not found then raise exception 'memorial access settings missing' using errcode = 'HD500'; end if;
  if v_new + public.gallery_unbound_reservations_v1(new.memorial_id, new.content, v_settings.pending_media_window)
       > v_settings.complete_gallery_items_cap then
    raise exception 'gallery composition full' using errcode = 'HD414';
  end if;
  return new;
end;
$$;
create trigger memorial_drafts_zz_guard_gallery_composition
before insert or update of content on public.memorial_drafts
for each row execute function public.guard_gallery_composition_v1();
revoke all on function public.guard_gallery_composition_v1() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 6. Admission d'une nouvelle ligne de galerie (réservation)
-- ---------------------------------------------------------------------
create function public.guard_gallery_capacity_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_settings public.memorial_access_settings%rowtype;
  v_draft jsonb;
  v_physical integer;
  v_intent uuid;
begin
  if new.purpose is distinct from 'gallery' then return new; end if;
  -- Hommage supprimé : la garde 11-C (23514) décide ; aucune exception ici.
  perform 1 from public.memorials m where m.id = new.memorial_id and m.permanently_deleted_at is null for update;
  if not found then return new; end if;
  select * into v_settings from public.memorial_access_settings where id;
  if not found then raise exception 'memorial access settings missing' using errcode = 'HD500'; end if;

  -- Garde-fou physique : TOUTES les lignes encore présentes, réclamées
  -- pour nettoyage comprises. Une place ne se libère qu'à la suppression.
  select count(*) into v_physical from public.media md
   where md.memorial_id = new.memorial_id and md.purpose = 'gallery';
  if v_physical >= v_settings.gallery_unclaimed_media_cap then
    raise exception 'gallery physical capacity temporarily unavailable' using errcode = 'HD415';
  end if;

  select d.content into v_draft from public.memorial_drafts d where d.memorial_id = new.memorial_id;
  if public.gallery_composition_count_v1(coalesce(v_draft, '{}'::jsonb))
       + public.gallery_unbound_reservations_v1(new.memorial_id, coalesce(v_draft, '{}'::jsonb), v_settings.pending_media_window)
       < v_settings.complete_gallery_items_cap then
    return new;
  end if;

  -- Composition pleine : seule une intention de remplacement fraîche, non
  -- consommée, portant sur une photographie ENCORE dans le brouillon,
  -- admet la réservation, qui lui est liée.
  select i.id into v_intent
    from public.gallery_replacement_intents i
   where i.memorial_id = new.memorial_id
     and i.reserved_media_id is null
     and i.created_at > clock_timestamp() - v_settings.gallery_replacement_intent_window
     and exists (select from public.memorial_photo_ids_v1(coalesce(v_draft, '{}'::jsonb)) d(id)
                  where d.id = i.replaced_media_id::text)
   order by i.created_at, i.id
   limit 1
   for update;
  if not found then
    raise exception 'gallery composition full' using errcode = 'HD414';
  end if;
  update public.gallery_replacement_intents set reserved_media_id = new.id where id = v_intent;
  return new;
end;
$$;
create trigger media_zz_guard_gallery_capacity
before insert on public.media
for each row execute function public.guard_gallery_capacity_v1();
revoke all on function public.guard_gallery_capacity_v1() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 7. Taille du fichier préparé, mesurée côté serveur, à la finalisation
-- ---------------------------------------------------------------------
-- Ne s'applique qu'au passage pending -> ready qui ÉTABLIT la taille
-- (size_bytes NULL -> valeur) : les lignes historiques, les réclamations
-- et les opérations internes de purge ou de réconciliation ne sont jamais
-- concernées.
create function public.guard_prepared_file_size_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_settings public.memorial_access_settings%rowtype;
  v_cap bigint;
begin
  if new.purpose not in ('hero', 'gallery') or old.size_bytes is not null or new.size_bytes is null then
    return new;
  end if;
  select * into v_settings from public.memorial_access_settings where id;
  if not found then raise exception 'memorial access settings missing' using errcode = 'HD500'; end if;
  v_cap := v_settings.gallery_file_max_bytes;
  if new.purpose = 'hero' then v_cap := v_settings.hero_file_max_bytes; end if;
  if new.size_bytes > v_cap then
    raise exception 'prepared file too large' using errcode = 'HD416';
  end if;
  return new;
end;
$$;
create trigger media_zz_guard_prepared_file_size
before update of status, size_bytes on public.media
for each row execute function public.guard_prepared_file_size_v1();
revoke all on function public.guard_prepared_file_size_v1() from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 8. Déclarer une intention de remplacement (service_role)
-- ---------------------------------------------------------------------
create function public.declare_gallery_replacement_v1(p_memorial_id uuid, p_owner_id uuid, p_replaced_media_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  v_memorial public.memorials%rowtype;
  v_settings public.memorial_access_settings%rowtype;
  v_intent uuid;
begin
  select * into v_memorial from public.memorials where id = p_memorial_id for update;
  if not found or v_memorial.owner_id is distinct from p_owner_id or v_memorial.permanently_deleted_at is not null then
    raise exception 'gallery replacement refused' using errcode = '42501';
  end if;
  if v_memorial.status = 'archived'
     or (v_memorial.first_published_at is null and v_memorial.status not in ('draft', 'ready'))
     or (v_memorial.first_published_at is not null and v_memorial.status not in ('published', 'editing')) then
    raise exception 'gallery replacement lifecycle refused' using errcode = '42501';
  end if;
  if not exists (
    select from public.memorial_drafts d
      join public.memorial_photo_ids_v1(d.content) ids(id) on ids.id = p_replaced_media_id::text
     where d.memorial_id = p_memorial_id
  ) or not exists (
    select from public.media md where md.id = p_replaced_media_id and md.memorial_id = p_memorial_id and md.purpose = 'gallery'
  ) then
    raise exception 'gallery replacement target not in composition' using errcode = '22023';
  end if;
  select * into v_settings from public.memorial_access_settings where id;
  -- Ménage borné des intentions libres expirées de cet hommage.
  delete from public.gallery_replacement_intents
   where memorial_id = p_memorial_id and reserved_media_id is null
     and created_at <= clock_timestamp() - v_settings.gallery_replacement_intent_window;
  insert into public.gallery_replacement_intents(memorial_id, owner_id, replaced_media_id)
  values (p_memorial_id, p_owner_id, p_replaced_media_id)
  on conflict (memorial_id, replaced_media_id) where reserved_media_id is null
  do update set created_at = clock_timestamp(), owner_id = excluded.owner_id
  returning id into v_intent;
  return v_intent;
end;
$$;
revoke all on function public.declare_gallery_replacement_v1(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.declare_gallery_replacement_v1(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------
-- 9. Variante d'album : délivrance, enregistrement, rejet (service_role)
-- ---------------------------------------------------------------------
-- La permission d'envoi de la variante n'est remise au navigateur que si
-- l'envoi est encore OUVERT après l'émission des permissions : hommage
-- non supprimé, média de galerie en attente, frais, sans réclamation.
create function public.gallery_media_upload_open_v1(p_memorial_id uuid, p_owner_id uuid, p_media_id uuid, p_max_age interval)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select from public.media md join public.memorials m on m.id = md.memorial_id
     where md.id = p_media_id and md.memorial_id = p_memorial_id
       and md.owner_id = p_owner_id and m.owner_id = p_owner_id
       and m.permanently_deleted_at is null
       and md.purpose = 'gallery' and md.status = 'pending' and md.size_bytes is null
       and md.created_at > clock_timestamp() - p_max_age
       and not exists (select from public.pending_media_cleanup_claims c
                        where c.media_id = md.id and c.completed_at is null));
$$;
revoke all on function public.gallery_media_upload_open_v1(uuid, uuid, uuid, interval) from public, anon, authenticated, service_role;
grant execute on function public.gallery_media_upload_open_v1(uuid, uuid, uuid, interval) to service_role;

-- Enregistre une variante validée côté serveur. Ordre : hommage, média,
-- réclamations. Jamais d'écrasement : une valeur déjà enregistrée est
-- rendue telle quelle (reprise idempotente), une valeur différente est
-- refusée.
create function public.record_media_album_variant_v1(p_memorial_id uuid, p_owner_id uuid, p_media_id uuid, p_bytes integer)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  v_memorial public.memorials%rowtype;
  v_media public.media%rowtype;
  v_max integer;
begin
  select * into v_memorial from public.memorials where id = p_memorial_id for update;
  if not found or v_memorial.owner_id is distinct from p_owner_id or v_memorial.permanently_deleted_at is not null
     or v_memorial.status = 'archived' then
    raise exception 'album variant refused' using errcode = '42501';
  end if;
  select * into v_media from public.media where id = p_media_id and memorial_id = p_memorial_id for update;
  if not found or v_media.owner_id is distinct from p_owner_id or v_media.purpose <> 'gallery' or v_media.status <> 'ready' then
    raise exception 'album variant refused' using errcode = '42501';
  end if;
  if exists (select from public.pending_media_cleanup_claims c where c.media_id = p_media_id and c.completed_at is null) then
    raise exception 'pending media cleanup already reserved' using errcode = '40001';
  end if;
  select album_variant_max_bytes into v_max from public.memorial_access_settings where id;
  if p_bytes is null or p_bytes <= 0 or p_bytes > v_max then
    raise exception 'album variant size refused' using errcode = '22023';
  end if;
  if v_media.album_variant_bytes is not null then
    if v_media.album_variant_bytes = p_bytes then return v_media.album_variant_bytes; end if;
    raise exception 'album variant already recorded' using errcode = '40001';
  end if;
  update public.media set album_variant_bytes = p_bytes where id = p_media_id;
  return p_bytes;
end;
$$;
revoke all on function public.record_media_album_variant_v1(uuid, uuid, uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.record_media_album_variant_v1(uuid, uuid, uuid, integer) to service_role;

-- Autorise la suppression d'UNE variante invalide : seulement tant
-- qu'aucune variante n'est enregistrée pour ce média. Une variante
-- valide n'est jamais supprimée par ce chemin.
create function public.album_variant_rejectable_v1(p_memorial_id uuid, p_owner_id uuid, p_media_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare v_recorded integer;
begin
  perform 1 from public.memorials where id = p_memorial_id and owner_id = p_owner_id for update;
  if not found then return false; end if;
  select album_variant_bytes into v_recorded from public.media
   where id = p_media_id and memorial_id = p_memorial_id and owner_id = p_owner_id and purpose = 'gallery' for update;
  return found and v_recorded is null;
end;
$$;
revoke all on function public.album_variant_rejectable_v1(uuid, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.album_variant_rejectable_v1(uuid, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------
-- 10. Lecture publique paginée de la galerie (service_role)
-- ---------------------------------------------------------------------
-- Un lot = au plus 100 identifiants demandés, INTERSECTÉS avec les
-- références de galerie de la copie publique (photos prêtes de cet
-- hommage seulement) : un identifiant privé, étranger ou d'une autre
-- version n'obtient rien. Chaque appel revérifie la visibilité exactement
-- comme read_public_memorial_v1 (publié, visible maintenant) : le curseur
-- (version, identifiants) n'est jamais une autorisation. La version est
-- l'horodatage de la copie publique ; une version différente rend
-- « stale » sans aucun élément, pour ne jamais mélanger deux copies.
create function public.read_public_gallery_lot_v1(p_slug text, p_version timestamptz, p_media_ids uuid[])
returns table (status text, version timestamptz, complete_until timestamptz, total integer, items jsonb)
language sql stable security definer set search_path = ''
as $$
  with visible as (
    select m.id, m.complete_until, s.published_at, s.content
      from public.memorials m
      join public.memorial_published_snapshots s on s.memorial_id = m.id
     where p_slug is not null and m.slug = p_slug and m.status = 'published'
       and public.memorial_publicly_visible_v1(m.id, now())
  ), entries as (
    select v.id as memorial_id, e.ordinality - 1 as idx, e.item ->> 'mediaId' as media_id
      from visible v,
           jsonb_array_elements(case when jsonb_typeof(v.content #> '{gallery,items}') = 'array'
             then v.content #> '{gallery,items}' else '[]'::jsonb end) with ordinality as e(item, ordinality)
  )
  select case when v.published_at = p_version and coalesce(cardinality(p_media_ids), 0) <= 100 then 'ok' else 'stale' end,
         v.published_at, v.complete_until,
         public.gallery_composition_count_v1(v.content),
         case when v.published_at is distinct from p_version or coalesce(cardinality(p_media_ids), 0) > 100
           then '[]'::jsonb else coalesce((
           select jsonb_agg(jsonb_build_object(
                    'index', e.idx, 'media_id', md.id, 'storage_path', md.storage_path,
                    'width', md.width, 'height', md.height, 'album_variant_bytes', md.album_variant_bytes)
                  order by e.idx)
             from entries e
             join public.media md on md.id::text = e.media_id and md.memorial_id = e.memorial_id
            where md.id = any(p_media_ids)
              and md.purpose = 'gallery' and md.status = 'ready'), '[]'::jsonb) end
    from visible v;
$$;
revoke all on function public.read_public_gallery_lot_v1(text, timestamptz, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.read_public_gallery_lot_v1(text, timestamptz, uuid[]) to service_role;

-- Lecture privée de la famille (Builder, aperçu) : poids des variantes
-- de SES médias de galerie prêts, propriété vérifiée.
create function public.read_owner_gallery_variants_v1(p_memorial_id uuid, p_owner_id uuid)
returns table (media_id uuid, album_variant_bytes integer)
language sql stable security definer set search_path = ''
as $$
  select md.id, md.album_variant_bytes
    from public.media md join public.memorials m on m.id = md.memorial_id
   where md.memorial_id = p_memorial_id and m.owner_id = p_owner_id and md.owner_id = p_owner_id
     and m.permanently_deleted_at is null
     and md.purpose = 'gallery' and md.status = 'ready' and md.album_variant_bytes is not null;
$$;
revoke all on function public.read_owner_gallery_variants_v1(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_owner_gallery_variants_v1(uuid, uuid) to service_role;

-- Visibilité, version et terme en une lecture : avant ET après chaque
-- signature groupée.
create function public.read_public_gallery_state_v1(p_slug text)
returns table (version timestamptz, complete_until timestamptz)
language sql stable security definer set search_path = ''
as $$
  select s.published_at, m.complete_until
    from public.memorials m
    join public.memorial_published_snapshots s on s.memorial_id = m.id
   where p_slug is not null and m.slug = p_slug and m.status = 'published'
     and public.memorial_publicly_visible_v1(m.id, statement_timestamp());
$$;
revoke all on function public.read_public_gallery_state_v1(text) from public, anon, authenticated, service_role;
grant execute on function public.read_public_gallery_state_v1(text) to service_role;

-- La lecture publique existante doit connaître la variante de chaque photo.
-- read_public_memorial_v1 (Chef 11) n'est PAS redéfinie : une lecture
-- complémentaire, aux mêmes conditions, rend les poids des variantes.
create function public.read_public_gallery_variants_v1(p_slug text)
returns table (media_id uuid, album_variant_bytes integer)
language sql stable security definer set search_path = ''
as $$
  select md.id, md.album_variant_bytes
    from public.memorials m
    join public.memorial_published_snapshots s on s.memorial_id = m.id
    join public.media md on md.memorial_id = m.id
   where p_slug is not null and m.slug = p_slug and m.status = 'published'
     and public.memorial_publicly_visible_v1(m.id, now())
     and md.purpose = 'gallery' and md.status = 'ready' and md.album_variant_bytes is not null
     and exists (select from public.memorial_photo_ids_v1(s.content) ids(id) where ids.id = md.id::text);
$$;
revoke all on function public.read_public_gallery_variants_v1(text) from public, anon, authenticated, service_role;
grant execute on function public.read_public_gallery_variants_v1(text) to service_role;

-- ---------------------------------------------------------------------
-- 11. Occupation physique (courrier Chef 11, § 10) — mesure, service_role
-- ---------------------------------------------------------------------
create function public.read_gallery_physical_occupancy_v1(p_memorial_id uuid)
returns table (
  composition integer, public_protected integer, reservations integer, detached_waiting integer,
  claimed_for_cleanup integer, gallery_rows integer, gallery_bytes bigint, variant_bytes bigint,
  hero_rows integer, hero_bytes bigint, owner_bytes bigint
) language sql stable security definer set search_path = ''
as $$
  with d as (select content from public.memorial_drafts where memorial_id = p_memorial_id),
       s as (select content from public.memorial_published_snapshots where memorial_id = p_memorial_id),
       g as (
         select md.*,
                exists (select from d, public.memorial_photo_ids_v1(d.content) x(id) where x.id = md.id::text) as in_draft,
                exists (select from s, public.memorial_photo_ids_v1(s.content) x(id) where x.id = md.id::text) as in_public,
                exists (select from public.pending_media_cleanup_claims c where c.media_id = md.id and c.completed_at is null) as claimed,
                exists (select from public.post_publication_photo_cleanup q where q.media_id = md.id) as queued
           from public.media md where md.memorial_id = p_memorial_id and md.purpose = 'gallery')
  select (select public.gallery_composition_count_v1(content) from d),
         (count(*) filter (where in_public and not in_draft))::integer,
         (count(*) filter (where not in_draft and not in_public and not claimed and not queued and size_bytes is null))::integer,
         (count(*) filter (where not in_draft and not in_public and not claimed and (queued or size_bytes is not null)))::integer,
         (count(*) filter (where claimed))::integer,
         count(*)::integer,
         coalesce(sum(size_bytes), 0)::bigint,
         coalesce(sum(album_variant_bytes), 0)::bigint,
         (select count(*)::integer from public.media h where h.memorial_id = p_memorial_id and h.purpose = 'hero'),
         (select coalesce(sum(h.size_bytes), 0)::bigint from public.media h where h.memorial_id = p_memorial_id and h.purpose = 'hero'),
         (select coalesce(sum(o.size_bytes), 0) + coalesce(sum(o.album_variant_bytes), 0)
            from public.media o where o.owner_id = (select owner_id from public.memorials where id = p_memorial_id))::bigint
    from g;
$$;
revoke all on function public.read_gallery_physical_occupancy_v1(uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_gallery_physical_occupancy_v1(uuid) to service_role;
