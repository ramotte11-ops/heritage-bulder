-- Retour arrière INFLUENCE-01 (fonctions et raccordement). À exécuter AVANT
-- celui des tables. Couper d'abord HERITAGE_PARTNERS : sans
-- begin_checkout_order_v3, un départ avec un code serait refusé.
-- Aucune fonction commerciale n'avait été redéfinie : rien n'est à restituer.
-- Les commandes déjà payées, leurs droits Premium et leurs remises restent.
begin;
drop trigger if exists commerce_orders_partner_discount on public.commerce_orders;
drop trigger if exists commerce_orders_partner_sync on public.commerce_orders;
drop trigger if exists commerce_financial_objects_partner_sync on public.commerce_financial_objects;
-- Plus aucune remise partenaire nouvelle ; une session déjà ouverte garde sa fenêtre bornée.
update public.commerce_authorized_promotions a
   set valid_until = least(coalesce(a.valid_until, 'infinity'::timestamptz), clock_timestamp() + s.checkout_session_ttl + interval '10 minutes')
  from public.partner_terms t, public.commerce_settings s
 where a.environment = t.environment and a.promotion_code_id = t.promotion_code_id and t.state = 'active';
do $$
declare
  f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace
             and (p.proname ~ '(^|_)partners?_' or p.proname = 'begin_checkout_order_v3') and p.proname <> 'guard_partner_records_v1' loop
    execute format('drop function %s cascade', f);
  end loop;
end;
$$;
notify pgrst, 'reload schema';
commit;
