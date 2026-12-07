begin;

grant execute on function public.finish_memorial_deletion_purge_v1(uuid, uuid, bigint, text)
  to service_role;
grant execute on function public.reserve_scheduled_media_cleanup_v1(uuid, uuid, uuid, timestamptz, boolean)
  to service_role;

commit;
