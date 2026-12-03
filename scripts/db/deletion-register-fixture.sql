-- Test-only receipt acknowledgement used by existing 11-C / 11-E.3 races.
select public.initialize_memorial_deletion_register_v1('9b1df332-5e14-4bf1-8c30-2a9619af9905');
select public.qualify_memorial_deletion_register_v1('9b1df332-5e14-4bf1-8c30-2a9619af9905',repeat('a',64));

create function public.confirm_memorial_deletion_fixture(
  p_memorial uuid,p_owner uuid,p_auth uuid,p_kind text,p_intent uuid,p_email text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  epoch constant uuid := '9b1df332-5e14-4bf1-8c30-2a9619af9905';
  result jsonb;
  claimed jsonb;
  sealed text;
begin
  result := public.prepare_memorial_deletion_v2(p_memorial,p_owner,p_auth,p_kind,p_intent,p_email,epoch,repeat('a',64));
  if result->>'outcome' <> 'pending' then return result; end if;
  claimed := public.claim_memorial_deletion_receipt_v2(epoch,repeat('a',64));
  if (claimed->>'id')::uuid is distinct from p_intent then raise exception 'test receipt claimed another operation'; end if;
  sealed := public.seal_memorial_deletion_receipt_v1(p_intent,'fixture:'||p_intent);
  if not public.finish_memorial_deletion_receipt_v2(epoch,repeat('a',64),p_intent,encode(sha256(convert_to(sealed,'UTF8')),'hex'))
    then raise exception 'test receipt could not be finalized'; end if;
  return '{"outcome":"closed"}';
end;
$$;
revoke all on function public.confirm_memorial_deletion_fixture(uuid,uuid,uuid,text,uuid,text)
  from public,anon,authenticated,service_role;
grant execute on function public.confirm_memorial_deletion_fixture(uuid,uuid,uuid,text,uuid,text) to service_role;
