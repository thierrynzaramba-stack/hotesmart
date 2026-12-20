-- Controle de la migration 2026-12-20-aide
-- LECTURE SEULE. Les lignes 1 a 7 doivent dire
-- ok = true.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque :
-- un controle vert sur un objet absent ne prouve
-- rien (REVIEW.md regle 16).
select '1 les trois tables' as controle,
  count(*) = 3 as ok,
  count(*)::text || ' sur 3' as detail
from information_schema.tables
where table_schema = 'public'
  and table_name in ('aide_conversations',
    'aide_messages', 'aide_tickets')
union all
select '2 RLS active sur les trois',
  count(*) = 3 and bool_and(c.relrowsecurity),
  count(*)::text || ' lues'
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname in ('aide_conversations',
    'aide_messages', 'aide_tickets')
union all
select '3 aucune policy (fermees)',
  count(*) = 0,
  count(*)::text || ' policies'
from pg_policies
where schemaname = 'public'
  and tablename in ('aide_conversations',
    'aide_messages', 'aide_tickets')
union all
select '4 aucun droit au navigateur',
  count(*) = 0,
  count(*)::text || ' droits'
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('aide_conversations',
    'aide_messages', 'aide_tickets')
  and grantee in ('anon', 'authenticated')
union all
select '5 un ticket ouvert par conversation',
  count(*) = 1,
  count(*)::text || ' index'
from pg_indexes
where schemaname = 'public'
  and indexname = 'aide_tickets_ouvert_idx'
union all
select '6 aide_depenses au service seul',
  count(*) = 1
    and bool_and(has_function_privilege(
      'service_role', p.oid, 'execute'))
    and not bool_or(has_function_privilege(
      'authenticated', p.oid, 'execute')),
  count(*)::text || ' fonction'
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'aide_depenses'
union all
select '7 colonnes du cout et du ticket',
  count(*) = 3,
  count(*)::text || ' sur 3'
from information_schema.columns
where table_schema = 'public'
  and ((table_name = 'aide_messages'
        and column_name in ('cout_usd',
          'compte'))
    or (table_name = 'aide_tickets'
        and column_name = 'numero'));
