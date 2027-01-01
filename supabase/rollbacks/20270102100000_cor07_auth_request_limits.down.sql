-- HERITAGE HOMMAGE — COR-07 : RETOUR ARRIÈRE des limites de demandes de compte.
--
-- NE FAIT PAS PARTIE DES MIGRATIONS : jamais appliqué automatiquement,
-- uniquement sur décision explicite du QG. Seuls des compteurs disparaissent.
-- Le site continue sans eux : il laisse passer les demandes quand la fonction
-- manque, et Supabase Auth garde ses propres limites.
begin;
drop function public.take_auth_request_v1(text, text, text);
drop table public.auth_request_limits;
commit;
