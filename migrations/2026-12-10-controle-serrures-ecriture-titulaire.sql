-- Controle de la migration
-- 2026-12-10-serrures-ecriture-titulaire
--
-- ⚠ LE RESULTAT S'AFFICHE COMME UNE « ERREUR », ET
-- C'EST VOULU : le bloc finit par `raise exception`,
-- ce qui ANNULE tout ce qu'il a fait (rien n'est
-- ecrit) et affiche le message dans l'editeur SQL.
-- L'editeur de Supabase ne montre que le resultat
-- de la derniere instruction : un `rollback` final
-- n'aurait rien montre.
--
-- Le message doit dire « 4 sur 4 ».
-- ⚠ Chaque point est FAUX si l'objet manque : un
-- controle vert sur une politique absente ne prouve
-- rien (REVIEW.md regle 16).
--   1 : locks_write = titulaire seul ;
--   2 : RLS active, lecture (locks_select) presente ;
--   3 : un autre que le titulaire (membre ou non,
--       limite ou pas) modifie 0 serrure ;
--   4 : le titulaire modifie la sienne.
-- La regle ne lit que `auth.uid() = user_id` : un
-- membre est un « autre que le titulaire », le
-- point 3 le couvre. Les essais 3 et 4 tournent
-- sous le role des navigateurs (`authenticated`),
-- sur une SERRURE D'ESSAI creee par le bloc :
-- staging n'en a aucune a un compte (constate le
-- 10 decembre 2026). Son titulaire est le premier
-- compte de `profiles_legacy` (la cle etrangere
-- `fk_locks_user` l'exige) ; rien d'autre de ce
-- compte n'est lu ni touche. Elle est effacee avec
-- tout le reste par l'exception.

do $$
declare
  v_qual text;
  v_chk text;
  v_cmd text;
  v_rls boolean;
  v_lecture int;
  v_serrure uuid;
  v_titulaire uuid;
  n_autre int := -1;
  n_tit int := -1;
  ok1 boolean;
  ok2 boolean;
  ok3 boolean;
  ok4 boolean;
  autre text :=
    '00000000-0000-4000-8000-00000000c0de';
  essai uuid;
begin
  select qual, with_check, cmd
    into v_qual, v_chk, v_cmd
  from pg_policies
  where schemaname = 'public'
    and tablename = 'locks'
    and policyname = 'locks_write';
  ok1 := coalesce(
    replace(v_qual, ' ', '')
      = '(auth.uid()=user_id)'
    and replace(v_chk, ' ', '')
      = '(auth.uid()=user_id)'
    and v_cmd = 'ALL', false);

  select relrowsecurity into v_rls
  from pg_class
  where oid = 'public.locks'::regclass;
  select count(*) into v_lecture
  from pg_policies
  where schemaname = 'public'
    and tablename = 'locks'
    and policyname = 'locks_select'
    and cmd = 'SELECT';
  ok2 := coalesce(v_rls, false)
    and v_lecture = 1;

  -- La serrure d'essai, creee ici (role postgres),
  -- effacee par l'exception finale.
  select id into essai
  from public.profiles_legacy
  order by id
  limit 1;
  if essai is not null then
    insert into public.locks
      (label, brand, seam_device_id, user_id)
    values ('controle', 'igloohome',
      'controle-' || gen_random_uuid(), essai)
    returning id, user_id
      into v_serrure, v_titulaire;
  end if;

  if v_serrure is not null then
    -- 3. Un AUTRE que le titulaire.
    perform set_config('role',
      'authenticated', true);
    perform set_config(
      'request.jwt.claim.sub', autre, true);
    perform set_config('request.jwt.claims',
      json_build_object('sub', autre,
        'role', 'authenticated')::text, true);
    update public.locks
      set label = label
      where id = v_serrure;
    get diagnostics n_autre = row_count;

    -- 4. Le titulaire de la serrure.
    perform set_config(
      'request.jwt.claim.sub',
      v_titulaire::text, true);
    perform set_config('request.jwt.claims',
      json_build_object(
        'sub', v_titulaire::text,
        'role', 'authenticated')::text, true);
    update public.locks
      set label = label
      where id = v_serrure;
    get diagnostics n_tit = row_count;
  end if;

  ok3 := v_serrure is not null
    and n_autre = 0;
  ok4 := v_serrure is not null
    and n_tit = 1;

  raise exception using message = format(
    'CONTROLE (rien n''est ecrit) : %s sur 4. '
    || '1 titulaire seul=%s (%s) ; '
    || '2 RLS et lecture=%s ; '
    || '3 un autre=%s (%s modifiee) ; '
    || '4 le titulaire=%s (%s modifiee)',
    (ok1::int + ok2::int + ok3::int
      + ok4::int),
    ok1, coalesce(v_qual, 'absente'),
    ok2,
    ok3, case when v_serrure is null
      then 'aucune serrure'
      else n_autre::text end,
    ok4, case when v_serrure is null
      then 'aucune serrure'
      else n_tit::text end);
end
$$;
