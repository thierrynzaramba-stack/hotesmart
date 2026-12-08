-- Controle de la migration
-- 2026-12-08-yield-evenements-dates-probables
-- LECTURE SEULE. Les 5 lignes doivent dire
-- ok = true.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque :
-- un controle vert sur un objet absent ne
-- prouve rien (REVIEW.md regle 16).
-- ⚠ La ligne 5 n'est vraie qu'a l'application :
-- des le premier passage du cron, des editions
-- probables peuvent naitre, et c'est normal.
select '1 colonne dates_probables'
  as controle,
  count(*) = 1 as ok,
  coalesce(string_agg(data_type || ' '
    || is_nullable, ', '), 'absente') as detail
from information_schema.columns
where table_schema = 'public'
  and table_name = 'yield_events'
  and column_name = 'dates_probables'
  and data_type = 'boolean'
  and is_nullable = 'NO'
union all
select '2 colonnes rappel_le, rappel_envoye_le',
  count(*) = 2,
  coalesce(string_agg(column_name || ' '
    || data_type, ', '), 'absentes')
from information_schema.columns
where table_schema = 'public'
  and table_name = 'yield_events'
  and ((column_name = 'rappel_le'
      and data_type = 'date')
    or (column_name = 'rappel_envoye_le'
      and data_type like 'timestamp%'))
union all
select '3 contrainte rappel si probable',
  count(*) = 1,
  coalesce(string_agg(conname, ', '),
    'absente')
from pg_constraint
where conrelid = 'public.yield_events'::regclass
  and conname = 'yield_events_rappel_si_probable'
union all
select '4 index des dates probables',
  count(*) = 1,
  coalesce(string_agg(indexname, ', '),
    'absent')
from pg_indexes
where schemaname = 'public'
  and tablename = 'yield_events'
  and indexname = 'yield_events_dates_probables_idx'
union all
select '5 (a l application) aucune probable',
  count(*) = 0,
  count(*)::text || ' ligne(s) probable(s)'
from public.yield_events
where dates_probables;
