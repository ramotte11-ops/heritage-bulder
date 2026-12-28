-- Chef 13-B — 13-B.06 : longueur des trois chapitres du Récit de vie.
--
-- Migration ADDITIVE : une fonction et un déclencheur nouveaux, sur le modèle
-- de la garde de composition vidéo 10-B3-C (HD417). Aucune fonction, table,
-- colonne ou donnée existante n'est touchée.
--
-- Code d'erreur nouveau :
--   HD418  chapitre du Récit de vie de plus de 3 000 caractères
--
-- Règle : personWords, lovedThings et legacy comptent chacun 3 000 caractères
-- (points de code) au plus. Aucune limite n'existait auparavant : un texte déjà
-- enregistré plus long reste tel quel, peut raccourcir, et n'empêche jamais
-- d'enregistrer autre chose ; il ne peut pas s'allonger. Rien n'est coupé.

create function public.guard_life_story_length_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_chapter text;
  v_length integer;
begin
  foreach v_chapter in array array['personWords', 'lovedThings', 'legacy'] loop
    v_length := coalesce(char_length(new.content #>> array[v_chapter, 'text']), 0);
    if v_length > 3000
      and (tg_op = 'INSERT' or v_length > coalesce(char_length(old.content #>> array[v_chapter, 'text']), 0)) then
      raise exception 'life story chapter too long' using errcode = 'HD418';
    end if;
  end loop;
  return new;
end;
$$;
create trigger memorial_drafts_zz_guard_life_story_length
before insert or update of content on public.memorial_drafts
for each row execute function public.guard_life_story_length_v1();
revoke all on function public.guard_life_story_length_v1() from public, anon, authenticated, service_role;
