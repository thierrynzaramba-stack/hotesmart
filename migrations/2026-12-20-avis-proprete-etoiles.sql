-- La propreté d'un avis Airbnb se lit aussi par
-- ses étoiles : RECLASSEMENT DE L'HISTORIQUE.
-- Décisions de Thierry du 20 décembre 2026.
-- Spec : docs/specs/spec-avis-proprete-etoiles.md
-- Lignes < 60 car. : collage manuel dans l'editeur.
-- Controle : 2026-12-20-controle-avis-proprete-
-- etoiles.sql (lecture seule, AVANT et APRES).
-- REJOUABLE : la recoller ne change rien (la regle
-- appliquee a son propre resultat le laisse tel).
--
-- LA REGLE, celle de lib/avis/etoiles-proprete.js
-- (`combinerAvecEtoiles`) :
--   une remarque reste une remarque (reproche) ;
--   sinon 5 etoiles = positif, 4 = rien_signale,
--   3 ou moins = remarque ;
--   l'extrait ne survit que si le verdict ne
--   change pas.
-- Etoiles = note de proprete / 2, arrondie,
-- bornee a 1..5 (Airbnb : une etoile vaut 2).
--
-- POURQUOI SANS IA. Le verdict stocke est ce que
-- la classification conclut AVANT la regle des
-- etoiles (ajoutee en dernier dans classerUnAvis) :
-- le nouveau verdict s'en DERIVE.
--
-- PERIMETRE : avis Airbnb, classes, visibles, a
-- note de proprete positive. JAMAIS un verdict
-- corrige par l'hote (verdict_source = 'humain').
-- Le trigger de reanalyse ne se declenche pas :
-- aucun texte ne change.

update public.ota_reviews r
   set ai_clean_verdict = n.verdict,
       ai_clean_excerpt = null
  from (
    select id,
      case
        when ai_clean_verdict = 'remarque'
          then 'remarque'
        when least(5, greatest(1,
               round(score_clean / 2))) >= 5
          then 'positif'
        when least(5, greatest(1,
               round(score_clean / 2))) = 4
          then 'rien_signale'
        else 'remarque'
      end as verdict
    from public.ota_reviews
    where ota = 'airbnb'
      and is_hidden = false
      and score_clean > 0
      and ai_analyzed_at is not null
      and ai_clean_verdict is not null
      and coalesce(verdict_source, 'auto')
          <> 'humain'
  ) n
 where r.id = n.id
   and n.verdict <> r.ai_clean_verdict
   and coalesce(r.verdict_source, 'auto')
       <> 'humain';
