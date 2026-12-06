-- Controle de la migration
-- 2026-12-06-avis-menage-prepare
-- LECTURE SEULE. Les 7 lignes doivent dire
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
select '4 trois fonctions, service_role seul',
  -- Si une fonction manque, la conversion de sa
  -- signature LEVE une erreur : le controle
  -- entier echoue, il ne rend pas « ok ».
  bool_and(not has_function_privilege('anon',
      f, 'execute')
    and not has_function_privilege(
      'authenticated', f, 'execute')
    and has_function_privilege('service_role',
      f, 'execute')),
  'anon et authenticated refuses'
from unnest(array[
  'public.menage_prepare(uuid, text, date)',
  'public.rattacher_avis_au_menage()',
  'public.preparateurs_des_sejours(uuid, jsonb)'
]) as f
union all
select '5 meme compte et meme bien',
  count(*) filter (where m.user_id <> r.user_id
    or m.property_id <> r.property_id_ref) = 0,
  count(*)::text || ' avis rattache(s)'
from public.ota_reviews r
join public.menages m on m.id = r.menage_id
union all
select '6 le dernier menage valide, seul ce jour',
  -- La regle que la fonction tient : menage de
  -- depart non annule, au plus tard a l'arrivee,
  -- sans menage valide plus proche ni concurrent.
  count(*) = 0,
  count(*)::text || ' avis hors regle'
from public.ota_reviews r
join public.menages m on m.id = r.menage_id
where m.departure_date > r.stay_start
  or r.stay_start is null
  or m.status = 'cancelled'
  or m.booking_id like 'hote-%'
  or exists (
    select 1 from public.menages m2
     where m2.user_id = r.user_id
       and m2.property_id = r.property_id_ref
       and m2.id <> m.id
       and m2.departure_date >= m.departure_date
       and m2.departure_date <= r.stay_start
       and m2.status <> 'cancelled'
       and m2.booking_id not like 'hote-%')
union all
select '7 chaque lien est a jour',
  -- Le passage suivant ne changerait rien.
  count(*) = 0,
  count(*)::text || ' lien(s) a reprendre'
from public.ota_reviews r
where (r.menage_id is not null
    or r.stay_start is not null)
  and r.menage_id is distinct from
    public.menage_prepare(r.user_id,
      r.property_id_ref, r.stay_start);
