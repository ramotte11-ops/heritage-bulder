-- S2-R1 (Chef 14) — lecture paginée des attributions Premium pour le journal
-- indépendant : export initial et balayage de routine (contrat S2-A §6, §7.2).
--
-- `memorial_access_events` reste fermée à `service_role` (fondation) : cette
-- migration n'ouvre AUCUNE table et ne modifie ni la migration Codex
-- 20261221090000 ni aucune permission financière. Elle ajoute une seule
-- fonction de lecture, exécutable par `service_role` seulement :
--   * exhaustive : toutes les attributions `access.upgraded` des sources
--     journalisées (`direct_payment`, `admin`), sans autre filtre que la date
--     de début facultative ;
--   * stable : ordre total (created_at, id), pagination par curseur strict
--     sur ce couple ; une page ne dépend pas de la taille des précédentes ;
--   * minimale : les six valeurs nécessaires à l'entrée du journal, rien
--     d'autre (ni montant, ni commande, ni donnée financière).
-- Une attribution validée après le passage du curseur à sa position est lue
-- par le passage suivant (balayage glissant de 35 jours ; export rejoué
-- jusqu'à ne plus rien écrire).
begin;

create index memorial_access_events_premium_page_idx
  on public.memorial_access_events (created_at, id)
  where event = 'access.upgraded' and source in ('direct_payment', 'admin');

create function public.list_premium_access_events_v1(
  p_since timestamptz,
  p_after_created_at timestamptz,
  p_after_id uuid,
  p_limit integer
) returns table (
  id uuid, source text, external_reference text, memorial_id uuid, owner_id uuid, created_at timestamptz
) language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 500
     or (p_after_created_at is null) <> (p_after_id is null) then
    raise exception 'invalid premium access event page' using errcode = '22023';
  end if;
  return query
    select ev.id, ev.source, ev.external_reference, ev.memorial_id, ev.owner_id, ev.created_at
    from public.memorial_access_events ev
    where ev.event = 'access.upgraded'
      and ev.source in ('direct_payment', 'admin')
      and (p_since is null or ev.created_at >= p_since)
      and (p_after_id is null or (ev.created_at, ev.id) > (p_after_created_at, p_after_id))
    order by ev.created_at, ev.id
    limit p_limit;
end;
$$;

revoke all on function public.list_premium_access_events_v1(timestamptz, timestamptz, uuid, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.list_premium_access_events_v1(timestamptz, timestamptz, uuid, integer)
  to service_role;

notify pgrst, 'reload schema';
commit;
