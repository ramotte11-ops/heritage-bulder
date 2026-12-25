-- =====================================================================
-- HERITAGE HOMMAGE — droits commerciaux du compte administrateur PO
-- ÉCRITURE sur auth.users — projet B uniquement, SOUS GO PO NOMMÉ.
-- NON EXÉCUTÉ. STOP absolu projet A.
-- =====================================================================
-- À exécuter APRÈS l'activation de la double authentification par la PO
-- (/admin/securite) : le script refuse un compte qui n'en a pas. Avant de
-- l'exécuter, la PO confirme que les appareils listés sont bien les siens.
-- Ajoute « commerce.read » et « commerce.price.manage » ; ne retire rien,
-- ne donne jamais le rôle administrateur. Rejouable sans effet.
-- Remplacer l'identifiant (Supabase → Authentication → Users → User UID).

do $$
declare
  v_id uuid := '00000000-0000-0000-0000-000000000000'; -- À REMPLACER
  u auth.users%rowtype;
  v_caps jsonb;
begin
  select * into u from auth.users where id = v_id for update;
  if not found then raise exception 'compte introuvable'; end if;
  if u.raw_app_meta_data ->> 'heritage_role' is distinct from 'admin' then raise exception 'compte non administrateur'; end if;
  if u.banned_until > now() then raise exception 'compte désactivé'; end if;
  if not exists (select 1 from auth.mfa_factors f where f.user_id = v_id and f.status = 'verified') then
    raise exception 'double authentification absente : l''activer d''abord dans /admin/securite';
  end if;
  v_caps := coalesce(u.raw_app_meta_data -> 'heritage_capabilities', '[]'::jsonb);
  if jsonb_typeof(v_caps) <> 'array' then raise exception 'droits existants illisibles'; end if;
  select jsonb_agg(distinct c) into v_caps
    from jsonb_array_elements(v_caps || '["commerce.read","commerce.price.manage"]'::jsonb) c;
  update auth.users
     set raw_app_meta_data = raw_app_meta_data || jsonb_build_object('heritage_capabilities', v_caps)
   where id = v_id;
end $$;

-- Contrôle : aucune adresse affichée. Attendu : une seule ligne, celle de la PO.
select u.id, u.raw_app_meta_data -> 'heritage_capabilities' as droits,
       (select string_agg(coalesce(f.friendly_name, '-') || ' (' || f.created_at::date || ')', ', ' order by f.created_at)
          from auth.mfa_factors f where f.user_id = u.id and f.status = 'verified') as appareils
  from auth.users u
 where u.raw_app_meta_data -> 'heritage_capabilities' is not null;
