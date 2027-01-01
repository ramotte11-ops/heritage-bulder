-- COR-02 — envois non terminés et taille des brouillons.
--
-- Migration ADDITIVE : deux réglages, deux fonctions, deux déclencheurs et le
-- plafond par fichier du bucket. Aucune fonction, aucune ligne et aucun fichier
-- existants ne sont modifiés ou supprimés.
--
-- Codes d'erreur :
--   HD415  (existant) capacité physique momentanément indisponible : trop
--          d'envois non terminés pour ce compte
--   HD419  (nouveau) brouillon plus gros que le plafond technique
--
-- 1. Envois non terminés. Une réservation compte tant que sa ligne existe,
--    c'est-à-dire jusqu'au passage du nettoyage planifié, réclamée ou non : ses
--    octets peuvent encore être dans le stockage. Une photo finalisée ne compte
--    plus. Les envois des proches gardent leurs propres limites.
--    Au-delà de sept jours, un envoi ne compte plus : un nettoyage arrêté ne
--    bloquerait jamais une famille durablement.
-- 2. Bucket : 5 Mio par fichier au lieu de 15. Le plus gros fichier accepté à la
--    finalisation pèse 4 Mio (Hero) ; les fichiers déjà stockés ne sont pas
--    concernés.
-- 3. Brouillons : 1 Mo au plus une fois écrits en texte, la limite qu'une Server
--    Action applique déjà. Un brouillon déjà plus gros reste intact, peut être
--    enregistré tel quel ou réduit ; il ne peut pas grossir. Rien n'est coupé.
-- Un réglage vidé (NULL) désactive la règle correspondante, sans migration.

alter table public.memorial_access_settings
  add column pending_uploads_per_owner integer default 60
    constraint memorial_access_settings_pending_uploads_check check (pending_uploads_per_owner > 0),
  add column draft_content_max_bytes integer default 1000000
    constraint memorial_access_settings_draft_bytes_check check (draft_content_max_bytes >= 500000);

create index media_owner_pending_idx on public.media (owner_id)
  where status = 'pending' and purpose in ('hero', 'gallery');

create function public.guard_pending_uploads_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_cap integer;
begin
  if new.status is distinct from 'pending' or new.purpose not in ('hero', 'gallery') then
    return new;
  end if;
  select s.pending_uploads_per_owner into v_cap from public.memorial_access_settings s where s.id;
  if v_cap is null then return new; end if;
  -- Même verrou que le budget de stockage gratuit : les réservations
  -- simultanées d'un compte passent l'une après l'autre.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('heritage-owner-storage:' || new.owner_id::text, 0));
  if (select count(*) from public.media md
       where md.owner_id = new.owner_id and md.status = 'pending' and md.purpose in ('hero', 'gallery')
         and md.created_at > now() - interval '7 days') >= v_cap then
    raise exception 'too many unfinished uploads' using errcode = 'HD415';
  end if;
  return new;
end;
$$;
create trigger media_guard_pending_uploads
before insert on public.media
for each row execute function public.guard_pending_uploads_v1();

create function public.guard_draft_size_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_cap integer;
  v_size integer := octet_length(new.content::text);
begin
  select s.draft_content_max_bytes into v_cap from public.memorial_access_settings s where s.id;
  if v_cap is not null and v_size > v_cap
    and (tg_op = 'INSERT' or v_size > coalesce(octet_length(old.content::text), 0)) then
    raise exception 'draft too large' using errcode = 'HD419';
  end if;
  return new;
end;
$$;
create trigger memorial_drafts_zz_guard_size
before insert or update of content on public.memorial_drafts
for each row execute function public.guard_draft_size_v1();

revoke all on function public.guard_pending_uploads_v1(), public.guard_draft_size_v1()
  from public, anon, authenticated, service_role;

update storage.buckets set file_size_limit = 5242880 where id = 'memorial-media';
