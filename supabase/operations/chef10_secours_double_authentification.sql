-- =====================================================================
-- HERITAGE HOMMAGE — secours : TOUS les appareils de la PO sont perdus
-- ÉCRITURE sur auth.* — projet B uniquement, SOUS GO PO NOMMÉ.
-- NON EXÉCUTÉ. STOP absolu projet A.
-- =====================================================================
-- Si un seul appareil est perdu : NE PAS utiliser ce script. Se connecter
-- avec l'autre et retirer l'appareil perdu dans /admin/securite.
--
-- En une transaction : retire les droits commerciaux, supprime les appareils
-- et ferme toutes les sessions du compte. La double authentification n'est
-- donc jamais contournée : tant qu'un nouvel appareil n'est pas enregistré ET
-- que chef10_droits_po.sql n'est pas rejoué, ventes et tarifs restent fermés.
-- Le rôle administrateur et les données des familles ne sont pas touchés.

do $$
declare
  v_id uuid := '00000000-0000-0000-0000-000000000000'; -- À REMPLACER
begin
  perform 1 from auth.users where id = v_id and raw_app_meta_data ->> 'heritage_role' = 'admin' for update;
  if not found then raise exception 'compte administrateur introuvable'; end if;
  update auth.users set raw_app_meta_data = raw_app_meta_data - 'heritage_capabilities' where id = v_id;
  delete from auth.mfa_factors where user_id = v_id;
  delete from auth.sessions where user_id = v_id;
end $$;

-- Contrôle. Attendu pour ce compte : droits null, 0 appareil, 0 session.
select u.id, u.raw_app_meta_data -> 'heritage_capabilities' as droits,
       (select count(*) from auth.mfa_factors f where f.user_id = u.id) as appareils,
       (select count(*) from auth.sessions s where s.user_id = u.id) as sessions
  from auth.users u
 where u.raw_app_meta_data ->> 'heritage_role' = 'admin';
