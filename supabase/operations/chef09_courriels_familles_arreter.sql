-- =====================================================================
-- HERITAGE HOMMAGE — courriels aux familles : ARRÊTER, tout de suite
-- Projet B uniquement, SOUS GO PO NOMMÉ. STOP absolu projet A.
-- =====================================================================
-- Coller tel quel dans l'éditeur SQL de Supabase, exécuter, lire le résultat.
-- Rien à redéployer. S'arrêtent : la confirmation de première publication et
-- les récapitulatifs. Continuent : les codes de connexion, les publications
-- et les alertes techniques. Rejouable sans effet. Un envoi déjà réservé à
-- cette seconde peut encore partir.

update public.family_mail_settings set confirmations_from = 'infinity', digests_from = 'infinity';

select case when confirmations_from = 'infinity' and digests_from = 'infinity' then 'ARRÊTÉS' else 'ÉCHEC : prévenir le QG' end
       as "Courriels aux familles"
  from public.family_mail_settings;
