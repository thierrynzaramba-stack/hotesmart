-- CONTROLE (lecture seule) du reclassement des
-- avis Airbnb par leurs etoiles de proprete.
-- Migration : 2026-12-20-avis-proprete-etoiles.sql
-- Spec : docs/specs/spec-avis-proprete-etoiles.md
-- A coller AVANT (apercu : `a_changer` dit combien
-- d'avis la migration va reclasser) et APRES
-- (`a_changer` doit valoir 0). `en_file` compte les
-- avis Airbnb que le cron doit (re)lire : il monte
-- apres la migration (remise en file, son 2.), puis
-- redescend de 20 par heure.
-- Aucune ecriture.
--
-- `lignes` porte, pour chaque avis Airbnb, ce que
-- la recette rejoue dans lib/avis/etoiles-proprete
-- (parite SQL <-> module, ligne a ligne). Ni nom
-- du voyageur, ni texte : l'identifiant, la note,
-- le verdict et la presence d'un extrait.

with avis as (
  select id, is_hidden, score_clean,
    ai_clean_verdict as verdict,
    ai_clean_excerpt is not null as extrait,
    ai_analyzed_at is not null as classe,
    coalesce(verdict_source, 'auto') as source,
    case
      when ota <> 'airbnb' or is_hidden
        or score_clean is null
        or score_clean <= 0 then null
      else least(5, greatest(1,
             round(score_clean / 2)))::int
    end as etoiles
  from public.ota_reviews
  where ota = 'airbnb'
),
attendu as (
  select *,
    case
      when etoiles is null or not classe
        or verdict is null or source = 'humain'
        then verdict
      when verdict = 'remarque' then 'remarque'
      when etoiles >= 5 then 'positif'
      when etoiles = 4 then 'rien_signale'
      else 'remarque'
    end as regle
  from avis
)
select json_build_object(
  'a_changer', (select count(*) from attendu
                where regle is distinct from verdict),
  'par_etoiles', (select json_object_agg(
      coalesce(e::text, 'sans'), v)
    from (select etoiles e, json_object_agg(
            coalesce(verdict, '-'), n) v
          from (select etoiles, verdict, count(*) n
                from attendu group by 1, 2) x
          group by 1) y),
  'humains', (select count(*) from attendu
              where source = 'humain'),
  'en_file', (select count(*) from attendu
              where not classe and source <> 'humain'
                and not coalesce(is_hidden, false)),
  'lignes', (select json_agg(json_build_object(
      'id', id, 'h', is_hidden, 's', score_clean,
      'v', verdict, 'x', extrait, 'c', classe,
      'src', source, 'regle', regle))
    from attendu)
)::text as controle;
