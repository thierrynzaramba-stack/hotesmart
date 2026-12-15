-- Controle de la migration
-- 2026-12-03-menages-sans-reservation
-- LECTURE SEULE. Les 4 lignes doivent dire
-- ok = true.
-- ⚠ Chaque ligne est FAUSSE si l'objet manque :
-- un controle vert sur une colonne absente ne
-- prouve rien (REVIEW.md regle 16).
select '1 colonne menages.type, text'
  as controle,
  count(*) = 1
    and bool_and(data_type = 'text') as ok,
  coalesce(string_agg(data_type, ', '),
    'absente') as detail
from information_schema.columns
where table_schema = 'public'
  and table_name = 'menages'
  and column_name = 'type'
union all
select '2 deux contraintes posees',
  count(*) = 2,
  coalesce(string_agg(conname, ', '),
    'aucune')
from pg_constraint
where conrelid = 'public.menages'::regclass
  and conname in ('menages_type_valide',
    'menages_type_hote')
union all
select '3 aucune ligne incoherente',
  -- FAUX si la colonne manque : la requete
  -- echoue, elle ne rend pas « 0 ».
  count(*) = 0,
  count(*)::text || ' ligne(s)'
from public.menages
where (type is not null)
  <> (booking_id like 'hote-%')
union all
select '4 types connus seulement',
  count(*) = 0,
  coalesce(string_agg(distinct type, ', '),
    'aucun inconnu')
from public.menages
where type is not null
  and type not in ('controle',
    'supplementaire', 'controle_qualite');
