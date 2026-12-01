-- HERITAGE HOMMAGE — Chef 10, lot 10-B2 : ANCIENNE procédure de retour
-- arrière, NEUTRALISÉE.
--
-- La version précédente de ce fichier rétablissait le réglage général à
-- 10 jours en conservant les échéances enregistrées de 15 jours : le
-- diagnostic du 1er décembre 2026 a montré qu'elle rendait le statut
-- officiel incohérent (« expiré » alors que la publication restait
-- possible) et privait les brouillons de remplacement de leur droit.
-- Elle ne doit plus jamais être exécutée. Ce fichier refuse désormais de
-- s'exécuter et ne change RIEN.
--
-- Utiliser, selon la décision du QG :
--   supabase/rollbacks/20261201090000_chef10_b2_parameters.down.sql
--     retour arrière des PARAMÈTRES COMMERCIAUX (immédiat, sans risque) ;
--   supabase/rollbacks/20261201090000_chef10_b2_structure.down.sql
--     retour arrière STRUCTUREL complet (après le précédent, et seulement
--     quand plus aucune fenêtre ouverte ne dépend de la structure).

do $$
begin
  raise exception 'this 10-B2 rollback is neutralized (incoherent); use 20261201090000_chef10_b2_parameters.down.sql or 20261201090000_chef10_b2_structure.down.sql; nothing changed'
    using errcode = 'HD500';
end;
$$;
