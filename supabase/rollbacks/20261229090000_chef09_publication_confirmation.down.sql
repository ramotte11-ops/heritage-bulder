-- Chef 09, 09-Q (1/2) — retour arrière de 20261229090000_chef09_publication_confirmation.sql.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : uniquement sur décision explicite.
-- Fermer d'abord l'interrupteur HERITAGE_FAMILY_MAIL. Efface le journal des
-- courriels de première publication ; aucun hommage, droit ou compte n'est touché.
begin;
drop function public.claim_publication_confirmations_v1(timestamptz, uuid, integer);
drop function public.mark_publication_confirmation_v1(uuid, uuid, text, text);
drop table public.publication_confirmation_mails;
drop table public.family_mail_settings;
commit;
