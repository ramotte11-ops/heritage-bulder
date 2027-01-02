-- COR-07 — limites durables des demandes de compte.
--
-- Migration ADDITIVE : une table et une fonction. Aucune fonction, aucun droit
-- et aucune ligne existants ne sont modifiés.
--
-- Toutes les demandes de compte partent du serveur : Supabase Auth les voit
-- venir de la même origine et ses limites par adresse IP sont donc communes à
-- toutes les familles. Cette fonction compte AVANT l'appel, par adresse e-mail
-- et par connexion Internet, dans la base : le compte survit au redémarrage
-- d'une fonction serveur et reste exact quand des demandes arrivent ensemble.
--
--   'mail'     une demande qui peut créer un compte ou envoyer un courriel :
--              60 par connexion et par 24 h, 6 par adresse et par heure
--   'attempt'  un mot de passe ou un code essayé :
--              20 par connexion et par 5 min, 10 par couple adresse + connexion
--              et par 15 min (jamais par adresse seule : un tiers ne doit pas
--              pouvoir empêcher une famille de se connecter)
--
-- Les sujets sont des empreintes calculées par le serveur ; ni adresse e-mail,
-- ni adresse IP n'entrent ici. Une ligne expirée est effacée par les demandes
-- suivantes : aucune tâche planifiée.

create table public.auth_request_limits (
  subject text primary key check (char_length(subject) <= 160),
  attempts integer not null check (attempts > 0),
  expires_at timestamptz not null
);
create index auth_request_limits_expires_idx on public.auth_request_limits (expires_at);
alter table public.auth_request_limits enable row level security;
revoke all on table public.auth_request_limits from public, anon, authenticated, service_role;

create function public.take_auth_request_v1(p_kind text, p_address text, p_network text default null)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_subjects text[];
  v_windows interval[];
  v_limits integer[];
  v_attempts integer;
begin
  if p_address is null or p_address !~ '^[0-9a-f]{64}$' or p_network !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid auth request' using errcode = '22023';
  end if;
  if p_kind = 'mail' then
    v_subjects := array['mail:n:' || p_network, 'mail:a:' || p_address];
    v_windows := array[interval '24 hours', interval '1 hour'];
    v_limits := array[60, 6];
  elsif p_kind = 'attempt' then
    v_subjects := array['attempt:n:' || p_network, 'attempt:p:' || p_address || ':' || coalesce(left(p_network, 32), '')];
    v_windows := array[interval '5 minutes', interval '15 minutes'];
    v_limits := array[20, 10];
  else
    raise exception 'invalid auth request' using errcode = '22023';
  end if;

  delete from public.auth_request_limits l
   where l.subject in (select e.subject from public.auth_request_limits e
                        where e.expires_at < clock_timestamp()
                        order by e.expires_at limit 20 for update skip locked);

  -- La connexion d'abord : une fois bloquée, elle n'use plus le compte d'une adresse.
  for i in 1..2 loop
    continue when v_subjects[i] is null;
    insert into public.auth_request_limits as l (subject, attempts, expires_at)
    values (v_subjects[i], 1, clock_timestamp() + v_windows[i])
    on conflict (subject) do update set
      attempts = case when l.expires_at <= clock_timestamp() then 1 else least(l.attempts + 1, 1000000) end,
      expires_at = case when l.expires_at <= clock_timestamp() then excluded.expires_at else l.expires_at end
    returning l.attempts into v_attempts;
    if v_attempts > v_limits[i] then return false; end if;
  end loop;
  return true;
end;
$$;
revoke all on function public.take_auth_request_v1(text, text, text) from public, anon, authenticated;
grant execute on function public.take_auth_request_v1(text, text, text) to service_role;
