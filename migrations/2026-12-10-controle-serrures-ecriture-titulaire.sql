-- Controle de la migration
-- 2026-12-10-serrures-ecriture-titulaire
-- Les 4 lignes doivent dire ok = true.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque :
-- un controle vert sur une politique absente ne
-- prouve rien (REVIEW.md regle 16).
--
-- Les lignes 3 et 4 ESSAIENT une ecriture sous le
-- role des navigateurs (`authenticated`), dans une
-- transaction ANNULEE : rien n'est ecrit.
--   3 : un autre que le titulaire (membre ou non,
--       limite ou pas) ne modifie AUCUNE serrure ;
--   4 : le titulaire modifie la sienne.
-- La regle ne lit que `auth.uid() = user_id` : un
-- membre est un « autre que le titulaire », la
-- ligne 3 le couvre.
--
-- ⚠ A EXECUTER EN ENTIER, d'un bloc. Ne rien
-- garder : le `rollback` final annule l'essai.

begin;

create temp table controle_resultat (
  controle text, ok boolean, detail text
) on commit drop;

insert into controle_resultat
select '1 locks_write : titulaire seul',
  count(*) = 1
    and bool_and(
      replace(qual, ' ', '')
        = '(auth.uid()=user_id)'
      and replace(with_check, ' ', '')
        = '(auth.uid()=user_id)'
      and cmd = 'ALL'),
  coalesce(string_agg(qual, ' | '), 'absente')
from pg_policies
where schemaname = 'public'
  and tablename = 'locks'
  and policyname = 'locks_write';

insert into controle_resultat
select '2 lecture inchangee, RLS active',
  bool_and(c.relrowsecurity)
    and exists (
      select 1 from pg_policies p
      where p.schemaname = 'public'
        and p.tablename = 'locks'
        and p.policyname = 'locks_select'
        and p.cmd = 'SELECT'),
  'relrowsecurity=' || bool_and(c.relrowsecurity)
from pg_class c
where c.oid = 'public.locks'::regclass;

-- La serrure d'essai : la premiere qui a un
-- titulaire. Aucune serrure : les lignes 3 et 4
-- disent « aucune serrure », donc ok = false.
create temp table controle_serrure on commit drop as
select id, user_id from public.locks
where user_id is not null
order by id limit 1;

-- L'essai tourne sous `authenticated` : il doit
-- pouvoir lire la serrure d'essai et noter son
-- resultat (tables temporaires, annulees a la fin).
grant select on controle_serrure to authenticated;
grant insert on controle_resultat to authenticated;

-- 3. Un AUTRE que le titulaire (uuid sans compte).
set local role authenticated;
-- Les deux formes que lit auth.uid() selon la
-- version de Supabase.
select set_config('request.jwt.claim.sub',
  '00000000-0000-4000-8000-00000000c0de', true);
select set_config('request.jwt.claims',
  json_build_object('sub',
    '00000000-0000-4000-8000-00000000c0de',
    'role', 'authenticated')::text, true);
with essai as (
  update public.locks l set label = l.label
  from controle_serrure s where l.id = s.id
  returning l.id
)
insert into controle_resultat
select '3 un autre : 0 serrure modifiee',
  (select count(*) from controle_serrure) = 1
    and count(*) = 0,
  case when (select count(*) from controle_serrure) = 0
    then 'aucune serrure'
    else count(*) || ' modifiee(s)' end
from essai;

-- 4. Le titulaire de la serrure.
select set_config('request.jwt.claim.sub',
  (select user_id from controle_serrure)::text, true);
select set_config('request.jwt.claims',
  json_build_object('sub',
    (select user_id from controle_serrure)::text,
    'role', 'authenticated')::text, true);
with essai as (
  update public.locks l set label = l.label
  from controle_serrure s where l.id = s.id
  returning l.id
)
insert into controle_resultat
select '4 le titulaire : 1 serrure modifiee',
  count(*) = 1,
  count(*) || ' modifiee(s)'
from essai;

reset role;
select * from controle_resultat order by controle;

rollback;
