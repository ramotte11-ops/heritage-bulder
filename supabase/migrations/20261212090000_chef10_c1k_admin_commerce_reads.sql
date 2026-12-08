-- =====================================================================
-- Chef 10 — 10-C.1-K : contrats de lecture administrative du commerce
-- =====================================================================
--
-- Migration ADDITIVE et ciblée : SIX lectures pour l'administration
-- (Chef 12), deux aides internes et cinq index (trois de pagination, deux
-- de rattachement des incidents), chacun justifié par un plan mesuré.
-- Aucune écriture, aucun verrou, aucune table, aucune fonction existante,
-- aucun déclencheur ni aucune RLS modifiés. Aucune donnée n'est déplacée.
--
-- Audit des lectures existantes (10-C.1-A) :
--  * read_commerce_incidents_v1 : file des incidents d'un environnement,
--    sans pagination, sans période, sans montant ; conservée telle quelle.
--  * read_commerce_order_admin_v1 : utilisée par le MOTEUR lui-même
--    (CommerceRepository.readOrderTimeline). Elle renvoie la ligne de commande
--    entière moins deux colonnes (dont la clé d'idempotence, le propriétaire,
--    la preuve d'absence) et des journaux non bornés : inadaptée à un écran
--    d'administration, mais INCHANGÉE pour ne pas toucher au moteur.
--  => Contrats nouveaux, versionnés, à projection minimale :
--     A read_commerce_admin_summary_v1     agrégats d'une période bornée
--     B list_commerce_orders_admin_v1      inventaire paginé des commandes
--     C list_commerce_payments_admin_v1    encaissements paginés
--     D list_commerce_incidents_admin_v1   incidents paginés
--     E read_commerce_order_admin_v2       fiche commande minimale
--     F read_commerce_price_admin_v1       instantanés tarifaires observés
--
-- Règles communes :
--  * environnement EXIGÉ égal à celui que la base déclare
--    (commerce_require_environment_v1) : une base test ne lit jamais live ;
--  * service_role SEUL (ni PUBLIC, ni anon, ni authenticated, aucune option
--    d'octroi). service_role n'est PAS une autorisation métier : l'identité
--    administrateur, la MFA, la capacité « lecture commerce », la session et
--    sa révocation restent à la charge du serveur du Chef 12, AVANT l'appel ;
--  * paramètres validés strictement (erreur 22023, message sans valeur) ;
--    période obligatoire [début, fin[, au plus 8784 heures (366 jours,
--    exprimés en heures : indépendant du fuseau de session) ; page de 1 à
--    100 ; tri stable (date décroissante, identifiant décroissant) ; curseur
--    par clé (date, identifiant) ;
--  * aucune clé d'idempotence, aucun paramètre de création, aucune URL de
--    paiement, aucun contenu d'événement Stripe, aucun secret, aucun
--    identifiant de propriétaire, aucun contenu d'hommage ;
--  * les montants sont toujours accompagnés de LEUR devise, jamais convertis
--    ni additionnés entre devises.
--
-- Le déclencheur C3 retire EXECUTE à la création : les droits sont rendus
-- après chaque création.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 0. Index (pagination stable ; rattachement des incidents)
-- ---------------------------------------------------------------------
create index commerce_orders_admin_page on public.commerce_orders (environment, created_at desc, id desc);
create index commerce_payments_admin_page on public.commerce_payments (environment, recorded_at desc, id desc);
create index commerce_incidents_admin_page on public.commerce_incidents (environment, created_at desc, id desc);
-- Rattachement d'un incident à sa commande et à son encaissement : sans ces
-- index, chaque ligne d'une page relisait toute la file d'incidents
-- (plan mesuré : ~2,5 ms par ligne à 20 000 incidents).
create index commerce_incidents_order on public.commerce_incidents (order_id) where order_id is not null;
create index commerce_incidents_payment on public.commerce_incidents (payment_id) where payment_id is not null;

-- ---------------------------------------------------------------------
-- 1. Aides internes (aucun droit d'exécution)
-- ---------------------------------------------------------------------
-- Référence d'administration lisible : préfixe + 12 premiers chiffres
-- hexadécimaux de l'identifiant. L'identifiant complet reste la clé.
create function public.commerce_admin_ref_v1(p_kind text, p_id uuid)
returns text language sql immutable set search_path = ''
as $$
  select case p_kind when 'order' then 'CMD-' when 'payment' then 'PAY-' when 'incident' then 'INC-' end
         || upper(left(replace(p_id::text, '-', ''), 12))
$$;
revoke all on function public.commerce_admin_ref_v1(text, uuid) from public, anon, authenticated, service_role;

-- Période, page et curseur : refus explicite, message sans valeur.
create function public.commerce_admin_check_page_v1(
  p_from timestamptz, p_to timestamptz, p_limit integer, p_after_at timestamptz, p_after_id uuid
)
returns void language plpgsql immutable set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_from >= p_to then
    raise exception 'commerce admin read: invalid period' using errcode = '22023';
  end if;
  if p_to - p_from > interval '8784 hours' then
    raise exception 'commerce admin read: period too long' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'commerce admin read: invalid limit' using errcode = '22023';
  end if;
  if (p_after_at is null) <> (p_after_id is null) then
    raise exception 'commerce admin read: invalid cursor' using errcode = '22023';
  end if;
end;
$$;
revoke all on function public.commerce_admin_check_page_v1(timestamptz, timestamptz, integer, timestamptz, uuid)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- A. Agrégats d'une période bornée
-- ---------------------------------------------------------------------
-- Chaque fait est compté UNE fois, à SA date d'inscription en base :
--  * commandes : created_at ;
--  * encaissements (commerce_payments, une ligne par paiement vérifié chez
--    Stripe, quel que soit son rôle) : recorded_at ;
--  * remboursements et contestations (commerce_financial_objects, une ligne
--    par objet Stripe, à son ÉTAT COURANT) : created_at = première
--    observation. Jamais les lignes du journal, qui gardent plusieurs faits
--    par objet ;
--  * incidents : created_at.
-- Aucun indicateur de marge, de bénéfice ni de « net » : encaissé brut,
-- remboursements et contestations sont donnés séparément, par devise.
create function public.read_commerce_admin_summary_v1(p_environment text, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_orders jsonb;
  v_money jsonb;
  v_incidents jsonb;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_admin_check_page_v1(p_from, p_to, 1, null, null);

  select jsonb_build_object(
           'created', count(*),
           'payment_open_or_pending', count(*) filter (where o.payment_state in ('creating', 'unknown', 'open')),
           'processing', count(*) filter (where o.payment_state = 'processing'),
           'paid', count(*) filter (where o.payment_state = 'paid'),
           'no_charge', count(*) filter (where o.payment_state = 'no_charge'),
           'not_completed', count(*) filter (where o.payment_state in ('failed', 'expired', 'create_failed')),
           'granted', count(*) filter (where o.grant_state = 'granted'),
           'held', count(*) filter (where o.grant_state = 'held'),
           'refused', count(*) filter (where o.grant_state in ('refused_deleted', 'refused_duplicate', 'refused_mismatch')))
    into v_orders
    from public.commerce_orders o
   where o.environment = p_environment and o.created_at >= p_from and o.created_at < p_to;

  with pay as (
    select p.currency,
           count(*) as n, sum(p.amount_cents) as amt,
           count(*) filter (where p.role = 'primary') as n_primary,
           coalesce(sum(p.amount_cents) filter (where p.role = 'primary'), 0) as amt_primary,
           count(*) filter (where p.role = 'excess') as n_excess,
           coalesce(sum(p.amount_cents) filter (where p.role = 'excess'), 0) as amt_excess,
           count(*) filter (where p.role = 'orphan') as n_orphan,
           coalesce(sum(p.amount_cents) filter (where p.role = 'orphan'), 0) as amt_orphan
      from public.commerce_payments p
     where p.environment = p_environment and p.recorded_at >= p_from and p.recorded_at < p_to
     group by p.currency
  ), fin as (
    select f.currency,
           count(*) filter (where f.object_kind = 'refund' and f.status = 'succeeded') as n_ref_ok,
           coalesce(sum(f.amount_cents) filter (where f.object_kind = 'refund' and f.status = 'succeeded'), 0) as amt_ref_ok,
           count(*) filter (where f.object_kind = 'refund' and f.status in ('pending', 'requires_action')) as n_ref_pending,
           coalesce(sum(f.amount_cents) filter (where f.object_kind = 'refund' and f.status in ('pending', 'requires_action')), 0) as amt_ref_pending,
           count(*) filter (where f.object_kind = 'refund' and f.status in ('failed', 'canceled')) as n_ref_failed,
           count(*) filter (where f.object_kind = 'dispute' and f.status in ('warning_needs_response', 'warning_under_review',
                            'needs_response', 'under_review', 'appeal_needs_response', 'appeal_under_review')) as n_dis_open,
           coalesce(sum(f.amount_cents) filter (where f.object_kind = 'dispute' and f.status in ('warning_needs_response',
                            'warning_under_review', 'needs_response', 'under_review', 'appeal_needs_response',
                            'appeal_under_review')), 0) as amt_dis_open,
           count(*) filter (where f.object_kind = 'dispute' and f.status = 'lost') as n_dis_lost,
           coalesce(sum(f.amount_cents) filter (where f.object_kind = 'dispute' and f.status = 'lost'), 0) as amt_dis_lost,
           count(*) filter (where f.object_kind = 'dispute' and f.status in ('won', 'prevented', 'warning_closed')) as n_dis_closed
      from public.commerce_financial_objects f
     where f.environment = p_environment and f.created_at >= p_from and f.created_at < p_to
     group by f.currency
  ), cur as (
    select currency from pay union select currency from fin
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'currency', c.currency,
           'payments_confirmed', coalesce(pay.n, 0),
           'collected_gross_cents', coalesce(pay.amt, 0),
           'by_role', jsonb_build_object(
             'primary', jsonb_build_object('count', coalesce(pay.n_primary, 0), 'amount_cents', coalesce(pay.amt_primary, 0)),
             'excess', jsonb_build_object('count', coalesce(pay.n_excess, 0), 'amount_cents', coalesce(pay.amt_excess, 0)),
             'orphan', jsonb_build_object('count', coalesce(pay.n_orphan, 0), 'amount_cents', coalesce(pay.amt_orphan, 0))),
           'refunds_succeeded', jsonb_build_object('count', coalesce(fin.n_ref_ok, 0), 'amount_cents', coalesce(fin.amt_ref_ok, 0)),
           'refunds_pending', jsonb_build_object('count', coalesce(fin.n_ref_pending, 0), 'amount_cents', coalesce(fin.amt_ref_pending, 0)),
           'refunds_failed_or_canceled', jsonb_build_object('count', coalesce(fin.n_ref_failed, 0)),
           'disputes_open', jsonb_build_object('count', coalesce(fin.n_dis_open, 0), 'amount_cents', coalesce(fin.amt_dis_open, 0)),
           'disputes_lost', jsonb_build_object('count', coalesce(fin.n_dis_lost, 0), 'amount_cents', coalesce(fin.amt_dis_lost, 0)),
           'disputes_closed_without_loss', jsonb_build_object('count', coalesce(fin.n_dis_closed, 0)))
           order by c.currency), '[]')
    into v_money
    from cur c left join pay on pay.currency = c.currency left join fin on fin.currency = c.currency;

  select jsonb_build_object(
           'created', count(*),
           'open', count(*) filter (where i.state in ('open', 'awaiting_po')),
           'open_by_priority', jsonb_build_object(
             'P1', count(*) filter (where i.state in ('open', 'awaiting_po') and i.priority = 'P1'),
             'P2', count(*) filter (where i.state in ('open', 'awaiting_po') and i.priority = 'P2'),
             'P3', count(*) filter (where i.state in ('open', 'awaiting_po') and i.priority = 'P3')),
           'blocking_open', count(*) filter (where i.state in ('open', 'awaiting_po') and i.blocks_new_checkout),
           'closed', count(*) filter (where i.state in ('resolved', 'dismissed')))
    into v_incidents
    from public.commerce_incidents i
   where i.environment = p_environment and i.created_at >= p_from and i.created_at < p_to;

  return jsonb_build_object(
    'outcome', 'ok',
    'environment', p_environment,
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'orders', v_orders,
    'money', v_money,
    'incidents', v_incidents,
    'open_incidents_all_periods', (select count(*) from public.commerce_incidents i
                                    where i.environment = p_environment and i.state in ('open', 'awaiting_po')));
end;
$$;
revoke all on function public.read_commerce_admin_summary_v1(text, timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.read_commerce_admin_summary_v1(text, timestamptz, timestamptz) to service_role;
comment on function public.read_commerce_admin_summary_v1(text, timestamptz, timestamptz) is
  '10-C.1-K contrat A. Agrégats d''une période bornée (≤ 8784 h), par devise, chaque fait compté une fois à sa date d''inscription. Encaissé brut, jamais un bénéfice. service_role seul ; autorisation administrateur à la charge du serveur appelant.';

-- ---------------------------------------------------------------------
-- B. Inventaire paginé des commandes
-- ---------------------------------------------------------------------
-- Recherche LIMITÉE à un identifiant exact : identifiant de commande,
-- référence CMD-…, session cs_… ou paiement pi_… (de la commande ou de l'un
-- de ses encaissements, excédents compris). Aucune recherche libre.
create function public.list_commerce_orders_admin_v1(
  p_environment text,
  p_from timestamptz,
  p_to timestamptz,
  p_payment_state text default null,
  p_grant_state text default null,
  p_financial_state text default null,
  p_has_open_incident boolean default null,
  p_search text default null,
  p_limit integer default 50,
  p_after_created_at timestamptz default null,
  p_after_id uuid default null
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_search text := nullif(btrim(p_search), '');
  v_uuid uuid;
  v_ref text;
  v_items jsonb;
  v_count integer;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_admin_check_page_v1(p_from, p_to, p_limit, p_after_created_at, p_after_id);
  if p_payment_state is not null and p_payment_state not in ('creating', 'unknown', 'open', 'processing', 'paid',
       'no_charge', 'failed', 'expired', 'create_failed') then
    raise exception 'commerce admin read: invalid payment_state' using errcode = '22023';
  end if;
  if p_grant_state is not null and p_grant_state not in ('pending', 'granted', 'held', 'refused_deleted',
       'refused_duplicate', 'refused_mismatch', 'not_applicable') then
    raise exception 'commerce admin read: invalid grant_state' using errcode = '22023';
  end if;
  if p_financial_state is not null and p_financial_state not in ('none', 'collected', 'partially_refunded',
       'refunded', 'disputed', 'dispute_lost') then
    raise exception 'commerce admin read: invalid financial_state' using errcode = '22023';
  end if;
  if v_search is not null and v_search !~* '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|CMD-[0-9a-f]{12}|cs_(test|live)_[A-Za-z0-9]{1,255}|pi_[A-Za-z0-9]{1,255})$' then
    raise exception 'commerce admin read: invalid search' using errcode = '22023';
  end if;

  -- Terme de recherche analysé ICI, en types sûrs : aucune conversion dans
  -- la requête (le planificateur pourrait l'évaluer sur une autre forme).
  if v_search ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_uuid := v_search::uuid;
  elsif v_search ~* '^(CMD|PAY|INC)-' then
    v_ref := upper(v_search);
  end if;

  with page as (
    select o.*, m.status as memorial_status, m.permanently_deleted_at is not null as memorial_deleted
      from public.commerce_orders o
      join public.memorials m on m.id = o.memorial_id
     where o.environment = p_environment
       and o.created_at >= p_from and o.created_at < p_to
       and (p_payment_state is null or o.payment_state = p_payment_state)
       and (p_grant_state is null or o.grant_state = p_grant_state)
       and (p_financial_state is null or o.financial_state = p_financial_state)
       and (p_after_created_at is null or (o.created_at, o.id) < (p_after_created_at, p_after_id))
       and (v_search is null
            or o.id = v_uuid
            or public.commerce_admin_ref_v1('order', o.id) = v_ref
            or (v_search like 'cs\_%' and (o.checkout_session_id = v_search
                or exists (select 1 from public.commerce_payments p where p.order_id = o.id and p.checkout_session_id = v_search)))
            or (v_search like 'pi\_%' and (o.payment_intent_id = v_search
                or exists (select 1 from public.commerce_payments p where p.order_id = o.id and p.payment_intent_id = v_search))))
       and (p_has_open_incident is null or p_has_open_incident = exists (
              select 1 from public.commerce_incidents i where i.order_id = o.id and i.state in ('open', 'awaiting_po')))
     order by o.created_at desc, o.id desc
     limit p_limit + 1
  ), numbered as (
    -- Indicateurs calculés APRÈS la limite : au plus p_limit + 1 lignes.
    select page.*, row_number() over (order by created_at desc, id desc) as rn,
           exists (select 1 from public.commerce_incidents i
                    where i.order_id = page.id and i.state in ('open', 'awaiting_po')) as open_incident,
           exists (select 1 from public.commerce_incidents i where i.order_id = page.id) as any_incident,
           (select count(*) from public.commerce_payments p where p.order_id = page.id) as payments_count
      from page
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'order_id', n.id,
           'admin_ref', public.commerce_admin_ref_v1('order', n.id),
           'created_at', n.created_at,
           'offer', 'complete',
           'price_version', n.price_version,
           'unit_amount_cents', n.unit_amount_cents,
           'amount_discount_cents', n.amount_discount,
           'amount_total_cents', n.amount_total,
           'currency', n.currency,
           'tax_behavior', n.tax_behavior,
           'payment_state', n.payment_state,
           'grant_state', n.grant_state,
           'financial_state', n.financial_state,
           'paid_at', n.paid_at,
           'granted_at', n.granted_at,
           'payments_count', n.payments_count,
           'has_open_incident', n.open_incident,
           'has_incident', n.any_incident,
           'memorial_id', n.memorial_id,
           'memorial_status', n.memorial_status,
           'memorial_deleted', n.memorial_deleted) order by n.rn) filter (where n.rn <= p_limit), '[]'),
         count(*)
    into v_items, v_count
    from numbered n;

  return jsonb_build_object(
    'outcome', 'ok',
    'items', v_items,
    'limit', p_limit,
    'next_cursor', case when v_count > p_limit then jsonb_build_object(
        'after_created_at', v_items -> (p_limit - 1) ->> 'created_at',
        'after_id', v_items -> (p_limit - 1) ->> 'order_id') end);
end;
$$;
revoke all on function public.list_commerce_orders_admin_v1(text, timestamptz, timestamptz, text, text, text, boolean, text, integer, timestamptz, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.list_commerce_orders_admin_v1(text, timestamptz, timestamptz, text, text, text, boolean, text, integer, timestamptz, uuid)
  to service_role;
comment on function public.list_commerce_orders_admin_v1(text, timestamptz, timestamptz, text, text, text, boolean, text, integer, timestamptz, uuid) is
  '10-C.1-K contrat B. Commandes d''une période bornée, filtrées, triées (created_at, id) décroissants, paginées par curseur (≤ 100). Prix historique figé. Recherche par identifiant exact seulement.';

-- ---------------------------------------------------------------------
-- C. Encaissements paginés
-- ---------------------------------------------------------------------
-- reconciliation_state :
--  attached            achat (primary) ou excédent (excess) rattaché dès l'inscription
--  reconciled          orphelin rattaché ensuite à sa commande (reconciled_at)
--  orphan_unreconciled orphelin sans commande identifiée
create function public.list_commerce_payments_admin_v1(
  p_environment text,
  p_from timestamptz,
  p_to timestamptz,
  p_role text default null,
  p_financial_state text default null,
  p_currency text default null,
  p_reconciliation text default null,
  p_search text default null,
  p_limit integer default 50,
  p_after_recorded_at timestamptz default null,
  p_after_id uuid default null
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_search text := nullif(btrim(p_search), '');
  v_uuid uuid;
  v_ref text;
  v_items jsonb;
  v_count integer;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_admin_check_page_v1(p_from, p_to, p_limit, p_after_recorded_at, p_after_id);
  if p_role is not null and p_role not in ('primary', 'excess', 'orphan') then
    raise exception 'commerce admin read: invalid role' using errcode = '22023';
  end if;
  if p_financial_state is not null and p_financial_state not in ('collected', 'partially_refunded', 'refunded',
       'disputed', 'dispute_lost') then
    raise exception 'commerce admin read: invalid financial_state' using errcode = '22023';
  end if;
  if p_currency is not null and p_currency !~ '^[a-z]{3}$' then
    raise exception 'commerce admin read: invalid currency' using errcode = '22023';
  end if;
  if p_reconciliation is not null and p_reconciliation not in ('attached', 'reconciled', 'orphan_unreconciled') then
    raise exception 'commerce admin read: invalid reconciliation' using errcode = '22023';
  end if;
  if v_search is not null and v_search !~* '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|PAY-[0-9a-f]{12}|CMD-[0-9a-f]{12}|pi_[A-Za-z0-9]{1,255})$' then
    raise exception 'commerce admin read: invalid search' using errcode = '22023';
  end if;

  -- Terme de recherche analysé ICI, en types sûrs : aucune conversion dans
  -- la requête (le planificateur pourrait l'évaluer sur une autre forme).
  if v_search ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_uuid := v_search::uuid;
  elsif v_search ~* '^(CMD|PAY|INC)-' then
    v_ref := upper(v_search);
  end if;

  with page as (
    select p.*,
           case when p.role = 'orphan' then 'orphan_unreconciled'
                when p.reconciled_at is not null then 'reconciled'
                else 'attached' end as reconciliation_state,
           o.payment_state as order_payment_state, o.grant_state as order_grant_state,
           m.status as memorial_status, m.permanently_deleted_at is not null as memorial_deleted
      from public.commerce_payments p
      left join public.commerce_orders o on o.id = p.order_id
      left join public.memorials m on m.id = o.memorial_id
     where p.environment = p_environment
       and p.recorded_at >= p_from and p.recorded_at < p_to
       and (p_role is null or p.role = p_role)
       and (p_financial_state is null or p.financial_state = p_financial_state)
       and (p_currency is null or p.currency = p_currency)
       and (p_reconciliation is null or p_reconciliation = case when p.role = 'orphan' then 'orphan_unreconciled'
                                                               when p.reconciled_at is not null then 'reconciled'
                                                               else 'attached' end)
       and (p_after_recorded_at is null or (p.recorded_at, p.id) < (p_after_recorded_at, p_after_id))
       and (v_search is null
            or p.id = v_uuid or p.order_id = v_uuid
            or public.commerce_admin_ref_v1('payment', p.id) = v_ref
            or (p.order_id is not null and public.commerce_admin_ref_v1('order', p.order_id) = v_ref)
            or (v_search like 'pi\_%' and p.payment_intent_id = v_search))
     order by p.recorded_at desc, p.id desc
     limit p_limit + 1
  ), numbered as (
    -- Indicateurs calculés APRÈS la limite : au plus p_limit + 1 lignes.
    select page.*, row_number() over (order by recorded_at desc, id desc) as rn,
           (select jsonb_build_object(
                     'succeeded', count(*) filter (where f.status = 'succeeded'),
                     'pending', count(*) filter (where f.status in ('pending', 'requires_action')),
                     'failed_or_canceled', count(*) filter (where f.status in ('failed', 'canceled')))
              from public.commerce_financial_objects f where f.payment_id = page.id and f.object_kind = 'refund') as refunds,
           (select f.status from public.commerce_financial_objects f
             where f.payment_id = page.id and f.object_kind = 'dispute'
             order by f.observed_at desc, f.id desc limit 1) as dispute_status,
           (exists (select 1 from public.commerce_incidents i
                     where i.payment_id = page.id and i.state in ('open', 'awaiting_po'))
            or (page.role = 'primary' and exists (select 1 from public.commerce_incidents i
                     where i.order_id = page.order_id and i.payment_id is null and i.state in ('open', 'awaiting_po')))) as open_incident
      from page
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'payment_id', n.id,
           'admin_ref', public.commerce_admin_ref_v1('payment', n.id),
           'role', n.role,
           'payment_intent_id', n.payment_intent_id,
           'order_id', n.order_id,
           'order_admin_ref', case when n.order_id is not null then public.commerce_admin_ref_v1('order', n.order_id) end,
           'amount_cents', n.amount_cents,
           'currency', n.currency,
           'provider_paid_at', n.provider_paid_at,
           'recorded_at', n.recorded_at,
           'financial_state', n.financial_state,
           'amount_refunded_cents', n.amount_refunded,
           'amount_refund_pending_cents', n.amount_refund_pending,
           'refunds', n.refunds,
           'dispute_status', n.dispute_status,
           'reconciliation_state', n.reconciliation_state,
           'reconciled_at', n.reconciled_at,
           'order_payment_state', n.order_payment_state,
           'order_grant_state', n.order_grant_state,
           'memorial_status', n.memorial_status,
           'memorial_deleted', n.memorial_deleted,
           'has_open_incident', n.open_incident) order by n.rn) filter (where n.rn <= p_limit), '[]'),
         count(*)
    into v_items, v_count
    from numbered n;

  return jsonb_build_object(
    'outcome', 'ok',
    'items', v_items,
    'limit', p_limit,
    'next_cursor', case when v_count > p_limit then jsonb_build_object(
        'after_recorded_at', v_items -> (p_limit - 1) ->> 'recorded_at',
        'after_id', v_items -> (p_limit - 1) ->> 'payment_id') end);
end;
$$;
revoke all on function public.list_commerce_payments_admin_v1(text, timestamptz, timestamptz, text, text, text, text, text, integer, timestamptz, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.list_commerce_payments_admin_v1(text, timestamptz, timestamptz, text, text, text, text, text, integer, timestamptz, uuid)
  to service_role;
comment on function public.list_commerce_payments_admin_v1(text, timestamptz, timestamptz, text, text, text, text, text, integer, timestamptz, uuid) is
  '10-C.1-K contrat C. Encaissements vérifiés d''une période bornée (achat, excédent, orphelin), montant et devise réels, état financier, remboursements, contestation, rapprochement. Lecture seule : aucun remboursement déclenché.';

-- ---------------------------------------------------------------------
-- D. Incidents paginés
-- ---------------------------------------------------------------------
-- Montant : celui de l'encaissement visé, sinon le total payé de la
-- commande, sinon son prix figé (amount_source le dit). Ni clé
-- d'idempotence d'incident (subject_ref), ni identité du décideur, ni
-- contenu d'événement. Aucune action : la résolution reste
-- resolve_commerce_incident_v1 (10-C.1-A), seule machine d'état.
create function public.list_commerce_incidents_admin_v1(
  p_environment text,
  p_from timestamptz,
  p_to timestamptz,
  p_incident_type text default null,
  p_priority text default null,
  p_state text default null,
  p_search text default null,
  p_limit integer default 50,
  p_after_created_at timestamptz default null,
  p_after_id uuid default null
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_search text := nullif(btrim(p_search), '');
  v_uuid uuid;
  v_ref text;
  v_items jsonb;
  v_count integer;
begin
  perform public.commerce_require_environment_v1(p_environment);
  perform public.commerce_admin_check_page_v1(p_from, p_to, p_limit, p_after_created_at, p_after_id);
  if p_incident_type is not null and p_incident_type not in (
       'deleted_memorial_payment', 'duplicate_payment', 'payment_mismatch', 'unauthorized_discount',
       'no_payment_required', 'upgrade_refused', 'late_payment_correction', 'session_conflict',
       'orphan_session', 'creation_unresolved', 'event_unprocessable', 'dispute_opened',
       'refund_recorded', 'financial_mismatch', 'excess_payment', 'financial_incompatibility') then
    raise exception 'commerce admin read: invalid incident_type' using errcode = '22023';
  end if;
  if p_priority is not null and p_priority not in ('P1', 'P2', 'P3') then
    raise exception 'commerce admin read: invalid priority' using errcode = '22023';
  end if;
  if p_state is not null and p_state not in ('open', 'awaiting_po', 'resolved', 'dismissed', 'active') then
    raise exception 'commerce admin read: invalid state' using errcode = '22023';
  end if;
  if v_search is not null and v_search !~* '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|INC-[0-9a-f]{12}|CMD-[0-9a-f]{12}|PAY-[0-9a-f]{12})$' then
    raise exception 'commerce admin read: invalid search' using errcode = '22023';
  end if;

  -- Terme de recherche analysé ICI, en types sûrs : aucune conversion dans
  -- la requête (le planificateur pourrait l'évaluer sur une autre forme).
  if v_search ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_uuid := v_search::uuid;
  elsif v_search ~* '^(CMD|PAY|INC)-' then
    v_ref := upper(v_search);
  end if;

  with page as (
    select i.*, o.amount_total as order_total, o.unit_amount_cents as order_price, o.currency as order_currency,
           p.amount_cents as payment_amount, p.currency as payment_currency
      from public.commerce_incidents i
      left join public.commerce_orders o on o.id = i.order_id
      left join public.commerce_payments p on p.id = i.payment_id
     where i.environment = p_environment
       and i.created_at >= p_from and i.created_at < p_to
       and (p_incident_type is null or i.incident_type = p_incident_type)
       and (p_priority is null or i.priority = p_priority)
       and (p_state is null or i.state = p_state or (p_state = 'active' and i.state in ('open', 'awaiting_po')))
       and (p_after_created_at is null or (i.created_at, i.id) < (p_after_created_at, p_after_id))
       and (v_search is null
            or i.id = v_uuid or i.order_id = v_uuid or i.payment_id = v_uuid
            or public.commerce_admin_ref_v1('incident', i.id) = v_ref
            or (i.order_id is not null and public.commerce_admin_ref_v1('order', i.order_id) = v_ref)
            or (i.payment_id is not null and public.commerce_admin_ref_v1('payment', i.payment_id) = v_ref))
     order by i.created_at desc, i.id desc
     limit p_limit + 1
  ), numbered as (
    select page.*, row_number() over (order by created_at desc, id desc) as rn from page
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'incident_id', n.id,
           'admin_ref', public.commerce_admin_ref_v1('incident', n.id),
           'incident_type', n.incident_type,
           'priority', n.priority,
           'state', n.state,
           'blocks_new_checkout', n.blocks_new_checkout,
           'recommended_action', n.recommended_action,
           'order_id', n.order_id,
           'order_admin_ref', case when n.order_id is not null then public.commerce_admin_ref_v1('order', n.order_id) end,
           'payment_id', n.payment_id,
           'payment_admin_ref', case when n.payment_id is not null then public.commerce_admin_ref_v1('payment', n.payment_id) end,
           'memorial_id', n.memorial_id,
           'stripe_ref', n.stripe_ref,
           'amount_cents', coalesce(n.payment_amount, n.order_total, n.order_price),
           'currency', case when n.payment_id is not null then n.payment_currency else n.order_currency end,
           'amount_source', case when n.payment_amount is not null then 'payment'
                                 when n.order_total is not null then 'order_total'
                                 when n.order_price is not null then 'order_price' end,
           'decision', n.decision,
           'execution_ref', n.execution_ref,
           'created_at', n.created_at,
           'updated_at', n.updated_at,
           'decided_at', n.decided_at) order by n.rn) filter (where n.rn <= p_limit), '[]'),
         count(*)
    into v_items, v_count
    from numbered n;

  return jsonb_build_object(
    'outcome', 'ok',
    'items', v_items,
    'limit', p_limit,
    'next_cursor', case when v_count > p_limit then jsonb_build_object(
        'after_created_at', v_items -> (p_limit - 1) ->> 'created_at',
        'after_id', v_items -> (p_limit - 1) ->> 'incident_id') end);
end;
$$;
revoke all on function public.list_commerce_incidents_admin_v1(text, timestamptz, timestamptz, text, text, text, text, integer, timestamptz, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.list_commerce_incidents_admin_v1(text, timestamptz, timestamptz, text, text, text, text, integer, timestamptz, uuid)
  to service_role;
comment on function public.list_commerce_incidents_admin_v1(text, timestamptz, timestamptz, text, text, text, text, integer, timestamptz, uuid) is
  '10-C.1-K contrat D. Incidents d''une période bornée, filtrés (type, priorité, état), paginés. Sans clé d''idempotence, sans contenu Stripe, sans action.';

-- ---------------------------------------------------------------------
-- E. Fiche commande minimale
-- ---------------------------------------------------------------------
-- Commande, prix historique, encaissements et leurs objets financiers,
-- historique borné (100 dernières transitions, 200 dernières écritures),
-- droit, incidents. Consultable après suppression définitive : seuls
-- l'état et les dates de l'hommage sont lus, jamais son contenu.
create function public.read_commerce_order_admin_v2(p_environment text, p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  o public.commerce_orders%rowtype;
  m record;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_order_id is null then
    raise exception 'commerce admin read: invalid order' using errcode = '22023';
  end if;
  select * into o from public.commerce_orders c where c.id = p_order_id and c.environment = p_environment;
  if not found then
    return '{"outcome":"not_found"}';
  end if;
  select x.status, x.access_level, x.permanently_deleted_at into m from public.memorials x where x.id = o.memorial_id;

  return jsonb_build_object(
    'outcome', 'found',
    'order', jsonb_build_object(
      'order_id', o.id,
      'admin_ref', public.commerce_admin_ref_v1('order', o.id),
      'created_at', o.created_at,
      'offer', 'complete',
      'price', jsonb_build_object('price_ref', o.price_ref, 'product_ref', o.product_ref, 'price_version', o.price_version,
                                  'unit_amount_cents', o.unit_amount_cents, 'currency', o.currency, 'tax_behavior', o.tax_behavior),
      'amounts', jsonb_build_object('subtotal_cents', o.amount_subtotal, 'discount_cents', o.amount_discount,
                                    'tax_cents', o.amount_tax, 'total_cents', o.amount_total,
                                    'collected_cents', o.amount_collected, 'refunded_cents', o.amount_refunded,
                                    'refund_pending_cents', o.amount_refund_pending),
      'discount', jsonb_build_object('promotion_code_id', o.promotion_code_id, 'authorized', o.discount_authorized),
      'payment_state', o.payment_state,
      'grant_state', o.grant_state,
      'financial_state', o.financial_state,
      'checkout_session_id', o.checkout_session_id,
      'payment_intent_id', o.payment_intent_id,
      'paid_at', o.paid_at,
      'granted_at', o.granted_at,
      'withdrawal_waiver', case when o.withdrawal_waiver_accepted_at is not null then jsonb_build_object(
          'accepted_at', o.withdrawal_waiver_accepted_at, 'text_version', o.withdrawal_waiver_text_version) end),
    'memorial', jsonb_build_object(
      'memorial_id', o.memorial_id,
      'status', m.status,
      'access_level', m.access_level,
      'deleted', m.permanently_deleted_at is not null,
      'deleted_at', m.permanently_deleted_at),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
        'payment_id', p.id,
        'admin_ref', public.commerce_admin_ref_v1('payment', p.id),
        'role', p.role,
        'payment_intent_id', p.payment_intent_id,
        'amount_cents', p.amount_cents,
        'currency', p.currency,
        'provider_paid_at', p.provider_paid_at,
        'recorded_at', p.recorded_at,
        'financial_state', p.financial_state,
        'amount_refunded_cents', p.amount_refunded,
        'amount_refund_pending_cents', p.amount_refund_pending,
        'reconciled_at', p.reconciled_at,
        'financial_objects', coalesce((select jsonb_agg(jsonb_build_object(
            'kind', f.object_kind, 'stripe_object_id', f.stripe_object_id, 'amount_cents', f.amount_cents,
            'currency', f.currency, 'status', f.status, 'funds_withdrawn', f.funds_withdrawn,
            'funds_reinstated', f.funds_reinstated, 'first_observed_at', f.created_at, 'observed_at', f.observed_at)
            order by f.created_at, f.id)
          from public.commerce_financial_objects f where f.payment_id = p.id), '[]'))
        order by p.recorded_at, p.id)
      from public.commerce_payments p where p.order_id = o.id), '[]'),
    'transitions', jsonb_build_object(
      'total', (select count(*) from public.commerce_order_transitions t where t.order_id = o.id),
      'items', coalesce((select jsonb_agg(x.j order by x.id) from (
          select t.id, jsonb_build_object('axis', t.axis, 'from', t.from_state, 'to', t.to_state, 'kind', t.kind,
                                          'cause', t.cause, 'at', t.created_at) as j
            from public.commerce_order_transitions t where t.order_id = o.id
           order by t.id desc limit 100) x), '[]')),
    'ledger', jsonb_build_object(
      'total', (select count(*) from public.commerce_ledger_entries l
                 where l.order_id = o.id or l.payment_id in (select p.id from public.commerce_payments p where p.order_id = o.id)),
      'items', coalesce((select jsonb_agg(x.j order by x.id) from (
          select l.id, jsonb_build_object('type', l.entry_type, 'object', l.stripe_object_id, 'status', l.object_status,
                                          'amount_cents', l.amount_cents, 'currency', l.currency, 'at', l.recorded_at) as j
            from public.commerce_ledger_entries l
           where l.order_id = o.id or l.payment_id in (select p.id from public.commerce_payments p where p.order_id = o.id)
           order by l.id desc limit 200) x), '[]')),
    'incidents', coalesce((select jsonb_agg(x.j order by x.created_at desc, x.id desc) from (
        select i.id, i.created_at, jsonb_build_object(
                 'incident_id', i.id, 'admin_ref', public.commerce_admin_ref_v1('incident', i.id),
                 'incident_type', i.incident_type, 'priority', i.priority, 'state', i.state,
                 'blocks_new_checkout', i.blocks_new_checkout, 'recommended_action', i.recommended_action,
                 'payment_id', i.payment_id, 'decision', i.decision, 'execution_ref', i.execution_ref,
                 'created_at', i.created_at, 'decided_at', i.decided_at) as j
          from public.commerce_incidents i where i.order_id = o.id
         order by i.created_at desc, i.id desc limit 50) x), '[]'));
end;
$$;
revoke all on function public.read_commerce_order_admin_v2(text, uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_commerce_order_admin_v2(text, uuid) to service_role;
comment on function public.read_commerce_order_admin_v2(text, uuid) is
  '10-C.1-K contrat E. Fiche commande minimale pour l''administration : prix historique, encaissements et objets financiers, historique borné, droit, incidents. Sans clé d''idempotence, paramètres de création, URL, propriétaire ni contenu d''hommage. v1 reste la lecture interne du moteur.';

-- ---------------------------------------------------------------------
-- F. Instantanés tarifaires observés
-- ---------------------------------------------------------------------
-- Le prix COURANT n'a pas de source en base : il est relu chez Stripe à
-- chaque création de session et comparé au montant attendu de la
-- configuration serveur (lib/commerce/stripe/config.ts). Cette lecture
-- donne les instantanés FIGÉS sur les commandes (10 plus récents), sans
-- appel Stripe et sans aucune configuration parallèle.
create function public.read_commerce_price_admin_v1(p_environment text)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.commerce_require_environment_v1(p_environment);
  return jsonb_build_object(
    'outcome', 'ok',
    'source', 'order_snapshots',
    'snapshots', coalesce((select jsonb_agg(s.j order by s.last_order_at desc, s.price_version desc) from (
        select max(o.created_at) as last_order_at, o.price_version,
               jsonb_build_object('price_ref', o.price_ref, 'product_ref', o.product_ref, 'price_version', o.price_version,
                                  'unit_amount_cents', o.unit_amount_cents, 'currency', o.currency,
                                  'tax_behavior', o.tax_behavior, 'first_order_at', min(o.created_at),
                                  'last_order_at', max(o.created_at), 'orders', count(*),
                                  'paid_orders', count(*) filter (where o.payment_state = 'paid')) as j
          from public.commerce_orders o
         where o.environment = p_environment
         group by o.price_ref, o.product_ref, o.price_version, o.unit_amount_cents, o.currency, o.tax_behavior
         order by max(o.created_at) desc, o.price_version desc
         limit 10) s), '[]'));
end;
$$;
revoke all on function public.read_commerce_price_admin_v1(text) from public, anon, authenticated, service_role;
grant execute on function public.read_commerce_price_admin_v1(text) to service_role;
comment on function public.read_commerce_price_admin_v1(text) is
  '10-C.1-K contrat F. Instantanés tarifaires figés sur les commandes (10 plus récents). Le prix courant reste celui relu chez Stripe et vérifié contre la configuration serveur ; aucune configuration tarifaire parallèle.';

commit;
