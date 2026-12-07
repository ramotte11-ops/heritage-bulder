-- Chef 10 — 10-C.1-B-R1 (R4) : observations financières désordonnées.
--
-- `observed_at` d'un remboursement ou d'une contestation n'est PAS une date
-- Stripe (aucune n'est fournie pour un changement de statut) : c'est
-- l'instant où HERITAGE a ÉMIS la lecture (borne inférieure de l'état lu).
-- Deux lectures concurrentes peuvent répondre dans l'ordre inverse ; une
-- lecture peut aussi rendre un état périmé. Contrat explicite :
--  1. Plus ancienne que l'état connu : n'écrase rien (fait conservé au
--     journal, idempotent).
--  2. Plus récente : le statut ne change que par une transition LÉGITIME
--     (`commerce_financial_transition_ok_v1`) ; sinon rien n'est écrit et la
--     fonction répond `reread` : l'application relit plus tard (événement
--     « retry », puis intervention au-delà du nombre maximal d'essais).
--  3. Un montant ne change jamais : `reread`.
--  4. Une date d'observation future est refusée.
-- Journal (ajout seul, unique par objet et statut) et recalcul inchangés :
-- aucune double comptabilisation. Les décisions d'administration, qui lisent
-- ces états, ne peuvent plus être contredites par une réponse tardive.
--
-- Migration ADDITIVE : remplace une fonction INTERNE par `create or replace`
-- (corps R1 repris à l'identique hors contrat ci-dessus). Aucune migration
-- réceptionnée n'est modifiée. Ordre des verrous I1 inchangé.

begin;

-- Évolutions légitimes d'un statut (Stripe, version d'API 2026-11-18.endive ;
-- graphe à confirmer en recette réelle : hypothèse H-STATUS). Une lecture
-- n'observe que des INSTANTANÉS : des états intermédiaires peuvent ne jamais
-- être vus. La table est donc la FERMETURE TRANSITIVE des évolutions de base :
--  remboursement : pending ⇄ requires_action → succeeded | failed | canceled ;
--                  succeeded → failed (refund.failed après réussite) ;
--  contestation  : warning_needs_response → warning_under_review →
--                  warning_closed → needs_response → under_review → won | lost ;
--                  lost → appeal_needs_response → appeal_under_review → won | lost ;
--                  avertissements et needs_response → prevented.
-- Générée, 9 + 43 couples. Seules sorties d'un état terminal : succeeded → failed
-- et lost → appeal_* (boucle lost ⇄ appel : H-STATUS).
create function public.commerce_financial_transition_ok_v1(p_kind text, p_from text, p_to text)
returns boolean language sql immutable set search_path = ''
as $$
  select case p_kind
    when 'refund' then (p_from, p_to) in (
      ('pending', 'canceled'), ('pending', 'failed'), ('pending', 'requires_action'), ('pending', 'succeeded'),
      ('requires_action', 'canceled'), ('requires_action', 'failed'), ('requires_action', 'pending'),
      ('requires_action', 'succeeded'), ('succeeded', 'failed'))
    when 'dispute' then (p_from, p_to) in (
      ('appeal_needs_response', 'appeal_under_review'), ('appeal_needs_response', 'lost'),
      ('appeal_needs_response', 'won'), ('appeal_under_review', 'appeal_needs_response'),
      ('appeal_under_review', 'lost'), ('appeal_under_review', 'won'), ('lost', 'appeal_needs_response'),
      ('lost', 'appeal_under_review'), ('lost', 'won'), ('needs_response', 'appeal_needs_response'),
      ('needs_response', 'appeal_under_review'), ('needs_response', 'lost'), ('needs_response', 'prevented'),
      ('needs_response', 'under_review'), ('needs_response', 'won'), ('under_review', 'appeal_needs_response'),
      ('under_review', 'appeal_under_review'), ('under_review', 'lost'), ('under_review', 'won'),
      ('warning_closed', 'appeal_needs_response'), ('warning_closed', 'appeal_under_review'),
      ('warning_closed', 'lost'), ('warning_closed', 'needs_response'), ('warning_closed', 'prevented'),
      ('warning_closed', 'under_review'), ('warning_closed', 'won'),
      ('warning_needs_response', 'appeal_needs_response'), ('warning_needs_response', 'appeal_under_review'),
      ('warning_needs_response', 'lost'), ('warning_needs_response', 'needs_response'),
      ('warning_needs_response', 'prevented'), ('warning_needs_response', 'under_review'),
      ('warning_needs_response', 'warning_closed'), ('warning_needs_response', 'warning_under_review'),
      ('warning_needs_response', 'won'), ('warning_under_review', 'appeal_needs_response'),
      ('warning_under_review', 'appeal_under_review'), ('warning_under_review', 'lost'),
      ('warning_under_review', 'needs_response'), ('warning_under_review', 'prevented'),
      ('warning_under_review', 'under_review'), ('warning_under_review', 'warning_closed'),
      ('warning_under_review', 'won'))
    else false end
$$;
revoke all on function public.commerce_financial_transition_ok_v1(text, text, text) from public, anon, authenticated, service_role;

create or replace function public.commerce_record_financial_object_v1(
  p_environment text, p_kind text, p_payload jsonb, p_observed_at timestamptz, p_funds_movement text
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  pay public.commerce_payments%rowtype;
  f public.commerce_financial_objects%rowtype;
  v_payment uuid;
  v_order uuid;
  v_object text := p_payload->>'object_id';
  v_status text := p_payload->>'status';
  v_amount integer := (p_payload->>'amount')::integer;
  v_currency text := p_payload->>'currency';
  v_state text;
  v_cause text;
  v_observation text := 'new';
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_observed_at is null or coalesce(v_currency, '') !~ '^[a-z]{3}$' or v_amount <= 0
     or p_payload->>'payment_intent_id' !~ '^pi_[A-Za-z0-9]+$'
     or (p_funds_movement is not null and (p_kind <> 'dispute' or p_funds_movement not in ('withdrawn', 'reinstated')))
     -- R4 : une observation est datée par HERITAGE au DÉBUT de la lecture ;
     -- jamais dans le futur (une date future figerait l'objet).
     or p_observed_at > clock_timestamp() + interval '1 minute' then
    raise exception 'invalid commerce financial object' using errcode = '22023';
  end if;
  select x.id, x.order_id into v_payment, v_order from public.commerce_payments x
   where x.environment = p_environment and x.payment_intent_id = p_payload->>'payment_intent_id';
  if v_payment is null then
    return '{"outcome":"deferred","reason":"payment_unknown"}';
  end if;
  -- I1 : hommage puis commande (si rattaché), puis encaissement.
  if v_order is not null then
    o := public.commerce_lock_order_v1(p_environment, v_order);
  end if;
  select * into pay from public.commerce_payments x where x.id = v_payment for update;
  if pay.order_id is distinct from v_order then
    -- Rattaché entre la lecture et le verrou : on reprend plus tard plutôt
    -- que d'inverser l'ordre des verrous.
    return '{"outcome":"deferred","reason":"payment_reconciling"}';
  end if;
  v_cause := p_kind || ':' || v_object;

  select * into f from public.commerce_financial_objects x
   where x.environment = p_environment and x.stripe_object_id = v_object for update;
  if found and f.payment_id <> pay.id then
    raise exception 'commerce financial object belongs to another payment' using errcode = '22023';
  end if;
  if not found then
    insert into public.commerce_financial_objects
      (environment, order_id, payment_id, object_kind, stripe_object_id, amount_cents, currency, status,
       funds_withdrawn, funds_reinstated, observed_at)
    values (p_environment, pay.order_id, pay.id, p_kind, v_object, v_amount, v_currency, v_status,
            coalesce(p_funds_movement = 'withdrawn', false), coalesce(p_funds_movement = 'reinstated', false), p_observed_at)
    returning * into f;
  else
    -- R4 : contrat de fraîcheur. Une observation PLUS ANCIENNE que l'état
    -- connu n'écrase jamais ce dernier (elle reste un fait du journal). Une
    -- observation plus récente ne change le statut que par une évolution
    -- LÉGITIME ; une régression (réponse ancienne arrivée tard, lecture d'un
    -- état périmé) n'est pas appliquée : nouvelle lecture demandée.
    if p_observed_at < f.observed_at then
      v_observation := 'older';
    elsif v_status <> f.status and not public.commerce_financial_transition_ok_v1(p_kind, f.status, v_status) then
      return jsonb_build_object('outcome', 'reread', 'reason', 'status_regression',
                                'object_status', f.status, 'observed_status', v_status);
    elsif v_amount <> f.amount_cents then
      return jsonb_build_object('outcome', 'reread', 'reason', 'amount_changed', 'object_status', f.status);
    end if;
    update public.commerce_financial_objects
       set status = case when v_observation = 'new' then v_status else status end,
           observed_at = greatest(observed_at, p_observed_at),
           funds_withdrawn = funds_withdrawn or coalesce(p_funds_movement = 'withdrawn', false),
           funds_reinstated = funds_reinstated or coalesce(p_funds_movement = 'reinstated', false),
           order_id = coalesce(order_id, pay.order_id),
           updated_at = now()
     where id = f.id
    returning * into f;
  end if;

  insert into public.commerce_ledger_entries
    (environment, order_id, payment_id, entry_type, stripe_object_id, object_status, amount_cents, currency)
  values (p_environment, pay.order_id, pay.id, p_kind, v_object, v_status, v_amount, v_currency)
  on conflict (environment, stripe_object_id, entry_type, object_status) do nothing;
  if p_funds_movement is not null then
    insert into public.commerce_ledger_entries
      (environment, order_id, payment_id, entry_type, stripe_object_id, object_status, amount_cents, currency)
    values (p_environment, pay.order_id, pay.id, 'dispute_funds_' || p_funds_movement, v_object, 'recorded', v_amount, v_currency)
    on conflict (environment, stripe_object_id, entry_type, object_status) do nothing;
  end if;

  v_state := public.commerce_recompute_payment_v1(pay.id, v_cause);
  select * into pay from public.commerce_payments x where x.id = pay.id;

  if p_kind = 'dispute' then
    perform public.commerce_open_incident_v2(p_environment, 'dispute_opened', v_object, pay.order_id, o.memorial_id, v_object, pay.id);
  elsif pay.role = 'primary' and o.grant_state = 'granted' then
    perform public.commerce_open_incident_v2(p_environment, 'refund_recorded', v_object, pay.order_id, o.memorial_id, v_object, pay.id);
  end if;
  if v_currency <> pay.currency or pay.amount_refunded + pay.amount_refund_pending > pay.amount_cents then
    perform public.commerce_open_incident_v2(p_environment, 'financial_mismatch', pay.id::text, pay.order_id, o.memorial_id, v_object, pay.id);
  end if;
  return jsonb_build_object('outcome', 'applied', 'financial_state', v_state, 'object_status', f.status, 'payment_role', pay.role,
                            'observation', v_observation);
end;
$$;
revoke all on function public.commerce_record_financial_object_v1(text, text, jsonb, timestamptz, text) from public, anon, authenticated, service_role;

commit;
