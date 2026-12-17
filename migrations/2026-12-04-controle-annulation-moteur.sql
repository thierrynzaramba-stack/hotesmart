-- Controle de la migration
-- 2026-12-04-annulation-moteur
-- LECTURE SEULE. Les 3 lignes doivent dire
-- ok = true.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque :
-- un controle vert sur une colonne absente ne
-- prouve rien (REVIEW.md regle 16).
select '1 sept colonnes presentes'
  as controle,
  count(*) = 7 as ok,
  coalesce(string_agg(column_name || ':'
    || data_type, ', '), 'absentes')
    as detail
from information_schema.columns
where table_schema = 'public'
  and table_name = 'booking_attempts'
  and column_name in ('cancelled_at',
    'cancelled_by', 'refund_cents',
    'refund_status', 'refund_error',
    'refund_base_cents', 'refund_updated_at')
union all
select '2 contrainte annulation posee',
  count(*) = 1,
  coalesce(string_agg(conname, ', '),
    'absente')
from pg_constraint
where conrelid =
    'public.booking_attempts'::regclass
  and conname =
    'booking_attempts_annulation'
union all
select '3 (a l application) aucune annulee',
  count(*) = 0,
  count(*)::text || ' ligne(s) avec statut'
from public.booking_attempts
where refund_status is not null;
