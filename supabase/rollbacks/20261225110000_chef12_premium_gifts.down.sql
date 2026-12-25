-- Retour arrière 12-C.5. Retire seulement les trois fonctions ajoutées : les
-- cadeaux déjà créés restent des droits HH1 valables, avec leur traçabilité.
-- S'il existe des cadeaux non utilisés, retirer aussi le code 12-C.5 : sans
-- admin_right_is_managed_v1, une action du Support laisserait leur clé en
-- maintenance dans le journal Premium.
begin;
-- admin_gift_issue_v1 a déjà disparu si 20261225120000 a été appliquée.
drop function if exists public.admin_gift_issue_v1(uuid, uuid, text, text);
drop function public.admin_gifts_read_v1(integer, integer);
drop function public.admin_right_is_managed_v1(uuid);
notify pgrst, 'reload schema';
commit;
