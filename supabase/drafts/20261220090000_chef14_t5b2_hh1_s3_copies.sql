-- ============================================================================
-- BROUILLON — NON APPLIQUÉ. T5-B2 vague 3, lot A (arbitrage 2, copie S3).
--
-- Ce fichier n'est PAS dans supabase/migrations : il n'appartient à aucune
-- séquence installée. Son installation sur une base réelle exige une mission
-- QG qui la demande explicitement et nommément ; il sera alors copié, à
-- l'identique, dans supabase/migrations sous un horodatage postérieur à la
-- dernière migration acceptée. Les tests ne l'appliquent que dans une base
-- PostgreSQL jetable, locale, créée puis détruite par le test.
--
-- Rôle : copie append-only des décisions HH1 signées et de leur reçu scellé,
-- une ligne par rang. Une copie n'est JAMAIS une autorité : elle ne décide
-- rien, n'attribue rien et n'est lue que par la vérification de continuité,
-- qui contrôle signature, rang, chaînage et reçu.
--
-- Garanties :
--   - insertion seule ; UPDATE, DELETE et TRUNCATE refusés par déclencheurs ;
--   - un rang ne porte qu'un enregistrement, une opération qu'un rang
--     (par environnement et époque) : toute autre valeur rend `conflict` ;
--   - aucune donnée personnelle : la décision est signée, le candidat est
--     chiffré (AES-256-GCM) dans le reçu ;
--   - RLS activée sans politique ; fonctions SECURITY DEFINER, search_path
--     vide, EXECUTE réservé à service_role.
--
-- LIMITE D'INDÉPENDANCE : cette table vit dans la même base que la
-- projection heritage_hh1 et que les métadonnées Storage (S2). Une
-- restauration de la base les fait revenir en arrière ENSEMBLE
-- (docs/hh1-t5b2-vague3.md §3).
-- ============================================================================

create schema if not exists heritage_hh1_copy;
revoke all on schema heritage_hh1_copy from public, anon, authenticated, service_role;

create table heritage_hh1_copy.records (
  environment text not null check (environment ~ '^[a-z0-9-]{1,32}$'),
  epoch uuid not null,
  rank bigint not null check (rank > 0),
  operation_id uuid not null,
  record text not null check (octet_length(record) between 2 and 65536),
  record_digest text not null check (record_digest ~ '^[0-9a-f]{64}$'),
  copied_at timestamptz not null default now(),
  primary key (environment, epoch, rank),
  unique (environment, epoch, operation_id)
);
alter table heritage_hh1_copy.records enable row level security;
revoke all on all tables in schema heritage_hh1_copy from public, anon, authenticated, service_role;

create function heritage_hh1_copy.refuse_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'HH1 copy is append-only' using errcode = 'HH409';
end $$;

create trigger records_append_only before update or delete on heritage_hh1_copy.records
  for each row execute function heritage_hh1_copy.refuse_change();
create trigger records_no_truncate before truncate on heritage_hh1_copy.records
  for each statement execute function heritage_hh1_copy.refuse_change();

-- Insère la copie du rang, ou constate ce qui l'occupe déjà.
-- Rend 'stored', 'exists-identical' ou 'conflict' ; lève 22023 si
-- l'enregistrement ne correspond pas à son rang, son époque ou son environnement.
create function public.hh1_copy_put_v1(p_environment text, p_epoch uuid, p_rank bigint, p_record text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  parsed jsonb;
  existing text;
begin
  begin
    parsed := p_record::jsonb;
  exception when others then
    raise exception 'HH1 copy malformed' using errcode = '22023';
  end;
  if parsed #>> '{decision,value,environment}' is distinct from p_environment
     or parsed #>> '{decision,value,epoch}' is distinct from p_epoch::text
     or parsed #>> '{decision,value,rank}' is distinct from p_rank::text
     or parsed #>> '{decision,value,operationId}' !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' then
    raise exception 'HH1 copy malformed' using errcode = '22023';
  end if;

  insert into heritage_hh1_copy.records (environment, epoch, rank, operation_id, record, record_digest)
  values (p_environment, p_epoch, p_rank, (parsed #>> '{decision,value,operationId}')::uuid, p_record,
          encode(sha256(convert_to(p_record, 'UTF8')), 'hex'))
  on conflict do nothing;
  if found then
    return 'stored';
  end if;

  select r.record into existing from heritage_hh1_copy.records r
    where r.environment = p_environment and r.epoch = p_epoch and r.rank = p_rank;
  if existing = p_record then
    return 'exists-identical';
  end if;
  -- Autre valeur au même rang, ou même opération déjà copiée à un autre rang.
  return 'conflict';
end $$;

create function public.hh1_copy_read_v1(p_environment text, p_epoch uuid, p_rank bigint)
returns text language sql stable security definer set search_path = '' as $$
  select r.record from heritage_hh1_copy.records r
    where r.environment = p_environment and r.epoch = p_epoch and r.rank = p_rank;
$$;

create function public.hh1_copy_max_rank_v1(p_environment text, p_epoch uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(max(r.rank), 0) from heritage_hh1_copy.records r
    where r.environment = p_environment and r.epoch = p_epoch;
$$;

revoke all on function heritage_hh1_copy.refuse_change() from public, anon, authenticated, service_role;
revoke all on function public.hh1_copy_put_v1(text, uuid, bigint, text) from public, anon, authenticated;
revoke all on function public.hh1_copy_read_v1(text, uuid, bigint) from public, anon, authenticated;
revoke all on function public.hh1_copy_max_rank_v1(text, uuid) from public, anon, authenticated;
grant execute on function public.hh1_copy_put_v1(text, uuid, bigint, text) to service_role;
grant execute on function public.hh1_copy_read_v1(text, uuid, bigint) to service_role;
grant execute on function public.hh1_copy_max_rank_v1(text, uuid) to service_role;
