-- =====================================================================
-- Chef 10 — 10-C.1-C : parcours familial de paiement (lectures famille)
-- =====================================================================
--
-- Migration ADDITIVE et ciblée. Elle n'ajoute que deux LECTURES, sans
-- aucune écriture, aucun verrou et aucun changement de table, de fonction
-- existante, de déclencheur ou de RLS.
--
-- Pourquoi elles sont indispensables :
--  * le retour depuis Stripe porte un identifiant de session NON FIABLE
--    (`?session_id=`). Avant tout appel au fournisseur, le serveur doit
--    établir que cette session appartient à une commande de la famille
--    connectée. `read_checkout_order_for_owner_v1` (10-C.1-A) lit par
--    commande, pas par session ;
--  * l'espace familial et le retour doivent dire l'état commercial RÉEL d'un
--    hommage (dernière tentative, vérification en cours, incident bloquant)
--    sans exposer d'identifiant Stripe, de code d'incident ni d'état SQL brut
--    au navigateur. Aucune lecture propriétaire par hommage n'existait.
--
-- Les deux fonctions :
--  * exigent l'environnement configuré (`commerce_require_environment_v1`) ;
--  * ne répondent qu'au propriétaire de l'hommage. Tout autre cas donne une
--    réponse unique, sans distinction « inexistant » / « pas à vous » ;
--  * ne renvoient ni montant, ni identifiant Stripe, ni URL, ni code
--    d'incident : seulement les axes de la dernière tentative et la raison
--    de blocage déjà définie par `commerce_memorial_checkout_block_v1` ;
--  * sont exécutables par service_role SEUL (pas de PUBLIC, anon,
--    authenticated ; aucune option d'octroi). Le déclencheur C3 retire les
--    droits à la création ; ils sont rendus ci-dessous, après.
-- =====================================================================

begin;

create function public.read_commerce_status_for_owner_v1(
  p_environment text,
  p_owner_id uuid,
  p_memorial_id uuid
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  m public.memorials%rowtype;
  o public.commerce_orders%rowtype;
  v_now timestamptz := clock_timestamp();
  v_latest jsonb;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_owner_id is null or p_memorial_id is null then
    return '{"outcome":"not_found"}';
  end if;
  select * into m from public.memorials where id = p_memorial_id;
  if not found or m.owner_id is distinct from p_owner_id then
    return '{"outcome":"not_found"}';
  end if;

  select * into o from public.commerce_orders c
   where c.environment = p_environment and c.memorial_id = m.id and c.owner_id = p_owner_id
   order by c.created_at desc, c.id desc
   limit 1;
  if found then
    v_latest := jsonb_build_object(
      'payment_state', o.payment_state,
      'grant_state', o.grant_state,
      'session_open', o.payment_state = 'open' and o.session_expires_at is not null and o.session_expires_at > v_now);
  end if;

  return jsonb_build_object(
    'outcome', 'found',
    'access_level', m.access_level,
    'closed', m.permanently_deleted_at is not null or m.status = 'archived',
    'deletion_pending', exists (select 1 from public.memorial_deletion_intents i
                                 where i.memorial_id = m.id and i.expires_at > v_now),
    'status', m.status,
    'language', m.language,
    'skin_variant', m.skin_variant,
    'block', public.commerce_memorial_checkout_block_v1(p_environment, m.id),
    'latest', v_latest);
end;
$$;
revoke all on function public.read_commerce_status_for_owner_v1(text, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_commerce_status_for_owner_v1(text, uuid, uuid) to service_role;
comment on function public.read_commerce_status_for_owner_v1(text, uuid, uuid) is
  '10-C.1-C. État commercial d''un hommage pour SON propriétaire (lecture seule, sans identifiant fournisseur ni montant). not_found pour tout autre cas.';

create function public.read_commerce_return_for_owner_v1(
  p_environment text,
  p_owner_id uuid,
  p_session_id text
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_memorial uuid;
begin
  perform public.commerce_require_environment_v1(p_environment);
  if p_owner_id is null or p_session_id is null or p_session_id !~ '^cs_(test|live)_[A-Za-z0-9]{1,255}$' then
    return '{"outcome":"not_found"}';
  end if;
  select c.memorial_id into v_memorial from public.commerce_orders c
   where c.environment = p_environment and c.checkout_session_id = p_session_id and c.owner_id = p_owner_id;
  if not found then
    return '{"outcome":"not_found"}';
  end if;
  return jsonb_build_object('outcome', 'found', 'memorial_id', v_memorial);
end;
$$;
revoke all on function public.read_commerce_return_for_owner_v1(text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.read_commerce_return_for_owner_v1(text, uuid, text) to service_role;
comment on function public.read_commerce_return_for_owner_v1(text, uuid, text) is
  '10-C.1-C. Retour navigateur : la session Checkout appartient-elle à une commande de ce propriétaire ? Renvoie seulement l''hommage. not_found sinon.';

commit;
