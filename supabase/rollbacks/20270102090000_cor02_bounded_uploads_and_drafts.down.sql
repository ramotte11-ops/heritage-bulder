-- HERITAGE HOMMAGE — COR-02 : RETOUR ARRIÈRE des envois non terminés et de la
-- taille des brouillons.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : jamais appliqué automatiquement,
-- uniquement sur décision explicite du QG. Aucune donnée n'est touchée.
-- Pour suspendre une seule règle, vider son réglage suffit :
--   update public.memorial_access_settings set pending_uploads_per_owner = null where id;
begin;
drop trigger media_guard_pending_uploads on public.media;
drop function public.guard_pending_uploads_v1();
drop trigger memorial_drafts_zz_guard_size on public.memorial_drafts;
drop function public.guard_draft_size_v1();
drop index public.media_owner_pending_idx;
alter table public.memorial_access_settings
  drop column pending_uploads_per_owner,
  drop column draft_content_max_bytes;
update storage.buckets set file_size_limit = 15728640 where id = 'memorial-media';
commit;
