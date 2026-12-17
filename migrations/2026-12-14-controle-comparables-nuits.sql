-- Controle de la migration
-- 2026-12-14-comparables-nuits
-- LECTURE SEULE. Les lignes 1 a 5 doivent dire
-- ok = true. La ligne 6 est un COMPTE.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque :
-- un controle vert sur un objet absent ne prouve
-- rien (REVIEW.md regle 16).
select '1 table comparables_nuits'
  as controle,
  count(*) = 1 as ok,
  count(*)::text as detail
from information_schema.tables
where table_schema = 'public'
  and table_name = 'comparables_nuits'
union all
-- ⚠ PAR LEUR NOM, pas par leur nombre : un
-- compte ecrit a la main a deja dit faux ici
-- (11 annonces, 12 reelles — review du 14 dec.).
select '2 les douze colonnes',
  count(*) = 12,
  count(*)::text || ' sur 12 attendues'
from information_schema.columns
where table_schema = 'public'
  and table_name = 'comparables_nuits'
  and column_name in ('property_id',
    'nuit', 'releve_le', 'mediane_cents',
    'min_cents', 'max_cents',
    'comparables_mesures',
    'comparables_avec_prix',
    'indisponibles', 'comparables_total',
    'motif', 'created_at')
union all
select '3 RLS active',
  coalesce(bool_and(c.relrowsecurity), false),
  case when count(*) = 0 then 'absente'
    else 'lue' end
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'comparables_nuits'
union all
select '4 aucune policy',
  count(*) = 0
    and exists (select 1
      from information_schema.tables
      where table_schema = 'public'
        and table_name = 'comparables_nuits'),
  count(*)::text || ' policy'
from pg_policies
where schemaname = 'public'
  and tablename = 'comparables_nuits'
union all
-- ⚠ LES QUATRE DROITS, pas la seule lecture.
select '5 ni anon ni authenticated',
  count(*) = 1
    and not bool_or(has_table_privilege(
      'anon', c.oid,
      'select,insert,update,delete'))
    and not bool_or(has_table_privilege(
      'authenticated', c.oid,
      'select,insert,update,delete')),
  case when count(*) = 0 then 'absente'
    else 'droits lus' end
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'comparables_nuits'
union all
select '6 nuits resumees (compte)',
  true,
  count(*)::text || ' nuit(s), '
    || count(distinct property_id)::text
    || ' logement(s)'
from public.comparables_nuits;
