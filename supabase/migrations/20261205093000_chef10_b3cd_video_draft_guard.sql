-- Chef 10 — 10-B3-C+D (4/4) : garde additive de la composition vidéo du
-- brouillon et contrat de cohérence des réglages.
--
-- Migration ADDITIVE : une fonction et un déclencheur nouveaux, sur le
-- modèle exact de la garde de galerie 10-B3-A (HD414). Aucune fonction
-- existante n'est redéfinie.
--
-- Code d'erreur nouveau, distinct des contrats historiques :
--   HD417  composition vidéo du brouillon pleine (complete_video_slots)
--
-- Règle : une composition vidéo ne peut CROÎTRE au-delà de
-- complete_video_slots. Les réductions, les réorganisations, les titres et
-- les remplacements à nombre égal restent TOUJOURS permis, y compris pour
-- un brouillon historique au-delà d'un plafond abaissé plus tard : rien
-- n'est jamais déclaré corrompu ni retiré par cette garde.

create function public.video_composition_count_v1(p_content jsonb)
returns integer language sql immutable set search_path = ''
as $$
  select case when jsonb_typeof(p_content #> '{video,items}') = 'array'
    then jsonb_array_length(p_content #> '{video,items}') else 0 end;
$$;
revoke all on function public.video_composition_count_v1(jsonb) from public, anon, authenticated, service_role;

create function public.guard_video_composition_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_old integer := case when tg_op = 'UPDATE' then public.video_composition_count_v1(old.content) else 0 end;
  v_new integer := public.video_composition_count_v1(new.content);
  v_settings public.memorial_access_settings%rowtype;
begin
  if v_new <= v_old then return new; end if;
  -- Même verrou, même mode et même NOWAIT que les gardes 11-C et 10-B3-A :
  -- sans effet s'il est déjà tenu, et jamais un ordre inverse.
  perform 1 from public.memorials m where m.id = new.memorial_id for share nowait;
  select * into v_settings from public.memorial_access_settings where id;
  if not found then raise exception 'memorial access settings missing' using errcode = 'HD500'; end if;
  if v_new > v_settings.complete_video_slots then
    raise exception 'video composition full' using errcode = 'HD417';
  end if;
  return new;
end;
$$;
create trigger memorial_drafts_zz_guard_video_composition
before insert or update of content on public.memorial_drafts
for each row execute function public.guard_video_composition_v1();
revoke all on function public.guard_video_composition_v1() from public, anon, authenticated, service_role;
