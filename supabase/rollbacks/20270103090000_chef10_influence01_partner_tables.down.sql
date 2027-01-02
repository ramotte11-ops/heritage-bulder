-- Retour arrière INFLUENCE-01 (tables). Refusé dès qu'une vente ou un
-- versement existe : cet historique est comptable, il s'exporte et se
-- conserve, il ne se supprime pas par un retour arrière.
begin;
do $$
begin
  if exists (select 1 from public.partner_sales) or exists (select 1 from public.partner_payouts) then
    raise exception 'partner accounting history exists: export it and keep the tables' using errcode = '55000';
  end if;
end;
$$;
drop table public.partner_sync_failures, public.partner_payout_clearances, public.partner_payout_items, public.partner_payouts,
  public.partner_commission_entries, public.partner_debt_settlements, public.partner_sales, public.partner_referrals, public.partner_invitations, public.partner_terms, public.partners,
  public.partner_vat_regimes, public.partner_settings;
drop function public.guard_partner_records_v1();
notify pgrst, 'reload schema';
commit;
