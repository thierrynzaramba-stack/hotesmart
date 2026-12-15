-- Controle de la migration
-- 2026-12-07-yield-evenements-retour-auto
-- LECTURE SEULE. Les 3 lignes doivent dire
-- ok = true.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque :
-- un controle vert sur une colonne absente ne
-- prouve rien (REVIEW.md regle 16).
-- ⚠ La ligne 2 n'est vraie qu'a l'application :
-- des le premier passage du cron, des editions
-- sont marquees, et c'est normal.
select '1 colonne reconduit_auto'
  as controle,
  count(*) = 1 as ok,
  coalesce(string_agg(data_type || ' '
    || is_nullable || ' '
    || coalesce(column_default, '?'), ', '),
    'absente') as detail
from information_schema.columns
where table_schema = 'public'
  and table_name = 'yield_events'
  and column_name = 'reconduit_auto'
  and data_type = 'boolean'
  and is_nullable = 'NO'
union all
select '2 (a l application) aucune marquee',
  count(*) = 0,
  count(*)::text || ' ligne(s) a true'
from public.yield_events
where reconduit_auto
union all
select '3 series a date fixe (info)',
  true,
  count(distinct (property_id, lower(nom)))
    ::text || ' serie(s) annuelle_fixe'
from public.yield_events
where recurrence = 'annuelle_fixe';
