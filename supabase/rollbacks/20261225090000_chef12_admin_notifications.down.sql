-- 12-C.4-A — retour arrière de 20261225090000_chef12_admin_notifications.sql.
-- Efface uniquement les états « lu » et la date de mise en service. Aucun
-- hommage, paiement, droit ou journal n'est touché. Une réapplication repart
-- d'une nouvelle date de mise en service.
begin;
drop function public.admin_notifications_mark_all_read_v1(uuid, timestamptz);
drop function public.admin_notifications_mark_read_v1(uuid, text, timestamptz);
drop function public.admin_notifications_read_v1(uuid, integer, timestamptz, text, boolean);
drop function public.admin_notification_facts_v1(timestamptz, timestamptz, text, integer);
drop index public.memorial_access_events_upgraded_at_idx;
drop index public.commerce_orders_live_paid_at_idx;
drop index public.memorials_first_published_at_idx;
drop index public.memorials_created_at_idx;
drop table public.admin_notification_readers;
drop table public.admin_notification_reads;
drop table public.admin_notification_settings;
notify pgrst, 'reload schema';
commit;
