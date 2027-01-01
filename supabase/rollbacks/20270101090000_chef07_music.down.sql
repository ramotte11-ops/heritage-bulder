-- HERITAGE HOMMAGE — 07-MUSIQUE : RETOUR ARRIÈRE.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : jamais appliqué automatiquement,
-- uniquement sur décision explicite du QG, après retrait du code applicatif.
--
-- REFUSE de s'appliquer tant qu'une musique a été importée : ses fichiers, les
-- déclarations des familles et les signalements seraient perdus sans trace.
begin;
lock table public.memorial_music in access exclusive mode;
do $$
begin
  if exists (select from public.memorial_music)
     or exists (select from public.memorial_music_moderation)
     or exists (select from public.memorial_drafts where content ? 'music')
     or exists (select from public.memorial_published_snapshots where content ? 'music') then
    raise exception 'rollback refused: memorial music is in use' using errcode = '23514';
  end if;
end;
$$;
drop trigger memorial_deletion_queue_purge_music on public.memorial_deletion_queue;
drop trigger memorial_snapshots_retire_music on public.memorial_published_snapshots;
drop trigger memorial_drafts_retire_music on public.memorial_drafts;
drop trigger memorial_snapshots_zz_guard_music on public.memorial_published_snapshots;
drop trigger memorial_drafts_zz_guard_music on public.memorial_drafts;
drop table public.memorial_music_traffic, public.memorial_music_limits,
  public.memorial_music_reports, public.memorial_music_moderation, public.memorial_music_declarations, public.memorial_music;
drop function
  public.finish_memorial_music_cleanup_v1(uuid, uuid, boolean),
  public.claim_memorial_music_cleanup_v1(uuid, integer),
  public.admin_music_moderate_v1(uuid, uuid, text, uuid, text),
  public.admin_music_read_v1(text, integer, integer),
  public.report_memorial_music_v1(text, text, text, text),
  public.issue_public_memorial_music_v1(text), public.read_public_memorial_music_v1(text),
  public.memorial_music_within_limits_v1(uuid),
  public.read_memorial_music_v1(uuid, uuid),
  public.complete_memorial_music_v1(uuid, uuid, uuid, uuid, text, text),
  public.begin_memorial_music_v1(uuid, uuid, text, integer, integer, text),
  public.purge_memorial_music_v1(), public.retire_detached_memorial_music_v1(),
  public.guard_memorial_music_reference_v1(), public.memorial_content_music_v1(jsonb),
  public.keep_memorial_music_declaration_v1();
do $$
begin
  if to_regclass('storage.buckets') is not null and exists (select from information_schema.columns
      where table_schema = 'storage' and table_name = 'buckets' and column_name = 'allowed_mime_types') then
    execute $q$update storage.buckets set allowed_mime_types = array_remove(allowed_mime_types, 'audio/mpeg') where id = 'memorial-media'$q$;
  end if;
end;
$$;
notify pgrst, 'reload schema';
commit;
