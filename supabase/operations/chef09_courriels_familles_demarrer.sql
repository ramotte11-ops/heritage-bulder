-- =====================================================================
-- HERITAGE HOMMAGE — courriels aux familles : DÉMARRER, ou reprendre
-- Projet B uniquement, SOUS GO PO NOMMÉ. STOP absolu projet A.
-- =====================================================================
-- Coller tel quel dans l'éditeur SQL de Supabase, exécuter, lire le résultat.
-- Rien de ce qui précède cet instant n'est envoyé : ni les hommages déjà
-- publiés, ni les attentions déjà reçues. Rejouable : un service déjà démarré
-- garde sa date. Sans effet tant que HERITAGE_FAMILY_MAIL n'est pas « enabled »
-- sur le site publié.

update public.family_mail_settings
   set confirmations_from = case when confirmations_from < 'infinity' then confirmations_from else now() end,
       digests_from = case when digests_from < 'infinity' then digests_from else now() end;

select 'DÉMARRÉS' as "Courriels aux familles",
       to_char(confirmations_from at time zone 'Europe/Paris', 'DD/MM/YYYY à HH24:MI') as "Confirmations depuis (heure de Paris)",
       to_char(digests_from at time zone 'Europe/Paris', 'DD/MM/YYYY à HH24:MI') as "Récapitulatifs depuis (heure de Paris)"
  from public.family_mail_settings;
