-- Controle de la migration
-- 2026-12-06-avis-menage-prepare
-- LECTURE SEULE. Les 6 lignes doivent dire
-- ok = true.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque :
-- un controle vert sur une colonne absente ne
-- prouve rien (REVIEW.md regle 16).
select '1 colonne ota_reviews.menage_id, uuid'
  as controle,
  count(*) = 1
    and bool_and(data_type = 'uuid') as ok,
  coalesce(string_agg(data_type, ', '),
    'absente') as detail
from information_schema.columns
where table_schema = 'public'
  and table_name = 'ota_reviews'
  and column_name = 'menage_id'
union all
select '2 cle vers menages, on delete set null',
  count(*) = 1
    and bool_and(confdeltype = 'n'
      and confrelid = 'public.menages'::regclass),
  coalesce(string_agg(conname, ', '), 'absente')
from pg_constraint
where conrelid = 'public.ota_reviews'::regclass
  and conname = 'ota_reviews_menage_fk'
union all
select '3 index sur menage_id',
  count(*) = 1,
  coalesce(string_agg(indexname, ', '),
    'absent')
from pg_indexes
where schemaname = 'public'
  and tablename = 'ota_reviews'
  and indexname = 'idx_ota_reviews_menage'
union all
select '4 fonction reservee au service_role',
  -- FAUX si la fonction manque : la conversion
  -- de la signature echoue.
  not has_function_privilege('anon',
    'public.rattacher_avis_au_menage()',
    'execute')
  and not has_function_privilege(
    'authenticated',
    'public.rattacher_avis_au_menage()',
    'execute')
  and has_function_privilege('service_role',
    'public.rattacher_avis_au_menage()',
    'execute'),
  'anon et authenticated refuses'
union all
select '5 meme compte et meme bien',
  count(*) filter (where m.user_id <> r.user_id
    or m.property_id <> r.property_id_ref) = 0,
  count(*)::text || ' avis rattache(s)'
from public.ota_reviews r
join public.menages m on m.id = r.menage_id
union all
select '6 menage de depart, avant l arrivee',
  count(*) = 0,
  count(*)::text || ' avis hors regle'
from public.ota_reviews r
join public.menages m on m.id = r.menage_id
where m.departure_date > r.stay_start
  or r.stay_start is null
  or m.status = 'cancelled'
  or m.booking_id like 'hote-%';
