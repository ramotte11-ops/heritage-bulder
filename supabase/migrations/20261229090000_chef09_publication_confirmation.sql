-- Chef 09, 09-Q (1/2) — courriel de première publication.
--
-- Migration ADDITIVE : aucune table, colonne ou fonction existante n'est
-- modifiée. La publication ne sait rien de ce courriel et n'en dépend pas.
--
--   1. family_mail_settings : depuis quand chaque envoi est en service. Posé
--      par le premier passage une fois l'interrupteur ouvert : un hommage
--      publié avant ne reçoit rien.
--   2. publication_confirmation_mails : une ligne au plus par hommage, donc un
--      courriel au plus. Aucune donnée personnelle : ni nom, ni adresse.
--   3. claim_publication_confirmations_v1 : réserve ce qui peut partir et
--      relit tout au moment de l'envoi (visible, adresse prouvée, échéance).
--   4. mark_publication_confirmation_v1 : l'issue de l'envoi.
--
-- Aucune fonction ne lève 40001 : un refus est une réponse.
begin;

create table public.family_mail_settings (
  singleton boolean primary key default true check (singleton),
  confirmations_from timestamptz,
  digests_from timestamptz
);
insert into public.family_mail_settings default values;

create table public.publication_confirmation_mails (
  memorial_id uuid primary key references public.memorials (id) on delete cascade,
  status text not null check (status in ('claimed', 'sent', 'failed')),
  attempts integer not null default 1 check (attempts > 0),
  -- Clé d'idempotence du fournisseur : la même tant que l'issue est inconnue.
  mail_key uuid not null default gen_random_uuid(),
  claimed_at timestamptz not null,
  sent_at timestamptz,
  provider_message_id text check (char_length(provider_message_id) between 1 and 200),
  check ((status = 'sent') = (sent_at is not null))
);

alter table public.family_mail_settings enable row level security;
alter table public.publication_confirmation_mails enable row level security;
revoke all on table public.family_mail_settings, public.publication_confirmation_mails
  from public, anon, authenticated, service_role;
comment on table public.family_mail_settings is
  '09-Q. Mise en service des courriels aux familles, posée par le premier passage de chaque envoi. Rien d''antérieur n''est envoyé.';
comment on table public.publication_confirmation_mails is
  '09-Q. Courriel de première publication : un au plus par hommage. Aucune donnée personnelle. Purgé après 90 jours.';

-- Un refus explicite est repris pendant 72 heures, de plus en plus rarement.
-- Une issue inconnue n'est reprise qu'une fois, avec la MÊME clé et dans le
-- délai où le fournisseur la reconnaît ; ensuite, jamais : mieux vaut un
-- courriel manquant qu'un doublon.
create function public.claim_publication_confirmations_v1(p_now timestamptz, p_memorial_id uuid, p_limit integer)
returns table (
  memorial_id uuid,
  mail_key uuid,
  email text,
  language text,
  display_name text,
  slug text,
  accessible_until timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_from timestamptz;
  v_row record;
  v_key uuid;
begin
  if p_now is null or p_limit is null or p_limit < 1 then
    raise exception 'invalid confirmation claim' using errcode = '22023';
  end if;
  update public.family_mail_settings set confirmations_from = p_now where confirmations_from is null;
  select s.confirmations_from into v_from from public.family_mail_settings s;

  for v_row in
    select m.id, m.slug, m.language, o.email, s.content #>> '{hero,displayName}' as display_name,
           case when m.access_level = 'complet' then m.complete_until else m.free_public_until end as until
      from public.memorials m
      join public.owners o on o.id = m.owner_id
      join public.memorial_published_snapshots s on s.memorial_id = m.id
      left join public.publication_confirmation_mails c on c.memorial_id = m.id
     where (p_memorial_id is null or m.id = p_memorial_id)
       and m.first_published_at >= v_from
       and m.first_published_at > p_now - interval '72 hours'
       and (c.memorial_id is null
            or (c.status = 'failed'
                and c.claimed_at <= p_now - least(interval '6 hours', interval '9 minutes' * power(2, least(c.attempts, 8) - 1)))
            or (c.status = 'claimed' and c.attempts < 2
                and c.claimed_at between p_now - interval '13 minutes' and p_now - interval '2 minutes'))
       and public.memorial_publicly_visible_v1(m.id, p_now)
       and public.owner_email_verified_v1(o.id)
     order by m.first_published_at, m.id
     limit least(p_limit, 100)
  loop
    -- Deux passages simultanés : la même condition, relue sous le verrou de la ligne.
    insert into public.publication_confirmation_mails as c (memorial_id, status, claimed_at)
    values (v_row.id, 'claimed', p_now)
    on conflict (memorial_id) do update
      set status = 'claimed', attempts = c.attempts + 1, claimed_at = p_now,
          mail_key = case when c.status = 'failed' then gen_random_uuid() else c.mail_key end
      where (c.status = 'failed'
             and c.claimed_at <= p_now - least(interval '6 hours', interval '9 minutes' * power(2, least(c.attempts, 8) - 1)))
         or (c.status = 'claimed' and c.attempts < 2
             and c.claimed_at between p_now - interval '13 minutes' and p_now - interval '2 minutes')
    returning c.mail_key into v_key;
    continue when not found;
    return query select v_row.id, v_key, v_row.email, v_row.language, v_row.display_name, v_row.slug, v_row.until;
  end loop;
end;
$$;

-- Issue : sent, ou failed (refus explicite du fournisseur). Une issue inconnue
-- n'est pas marquée. Résultats : updated, refused.
create function public.mark_publication_confirmation_v1(p_memorial_id uuid, p_mail_key uuid, p_status text, p_provider_message_id text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_memorial_id is null or p_mail_key is null or p_status is null or p_status not in ('sent', 'failed') then
    raise exception 'invalid confirmation outcome' using errcode = '22023';
  end if;
  update public.publication_confirmation_mails
     set status = p_status,
         sent_at = case when p_status = 'sent' then now() end,
         provider_message_id = case when p_status = 'sent' then nullif(left(p_provider_message_id, 200), '') end
   where memorial_id = p_memorial_id and mail_key = p_mail_key and status = 'claimed';
  return case when found then 'updated' else 'refused' end;
end;
$$;

revoke all on function public.claim_publication_confirmations_v1(timestamptz, uuid, integer) from public, anon, authenticated;
revoke all on function public.mark_publication_confirmation_v1(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_publication_confirmations_v1(timestamptz, uuid, integer) to service_role;
grant execute on function public.mark_publication_confirmation_v1(uuid, uuid, text, text) to service_role;

commit;
