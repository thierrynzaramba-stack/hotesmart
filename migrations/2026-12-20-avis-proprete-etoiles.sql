-- La propreté d'un avis Airbnb se lit aussi par
-- ses étoiles : RECLASSEMENT DE L'HISTORIQUE.
-- Décisions de Thierry du 20 décembre 2026.
-- Spec : docs/specs/spec-avis-proprete-etoiles.md
-- Lignes < 60 car. : collage manuel dans l'editeur.
-- Controle : 2026-12-20-controle-avis-proprete-
-- etoiles.sql (lecture seule, AVANT et APRES).
-- A COLLER APRES LE DEPLOIEMENT DU CODE : sinon un
-- avis classe entre-temps par l'ancien cron garde
-- l'ancienne regle, et le 2. remettrait en file des
-- avis que l'ancien code ne relirait pas.
-- REJOUABLE SANS DEGAT : le 1. ne change plus rien
-- (la regle appliquee a son propre resultat le
-- laisse tel) ; le 2. remettrait en file des avis
-- deja relus — inutile, pas faux.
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

-- ── 1. Le verdict, derive des etoiles ─────────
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

-- ── 2. Remis en file : ce que l'IA doit LIRE ───
-- Un reproche ECRIT l'emporte (R4) ; or deux cas
-- n'ont jamais ete lus ou ne le sont plus :
--  a. une mention de proprete POSITIVE tranchait
--     sans lire le texte (330 avis en production
--     le 20 decembre 2026) ;
--  b. une remarque sans extrait ni mention
--     negative (2 avis), d'origine invisible.
-- `ai_analyzed_at = null` les rend au cron, qui
-- les relit avec la regle neuve (lot de 20 par
-- heure). D'ici la leur verdict reste COMPTE, mais
-- la carte de la page Avis dit « Analyse en cours ».
-- Memes motifs que lib/cron-reviews-classify.js
-- (POLARITE_*, SUJET_PROPRETE) : un test compare.
update public.ota_reviews
   set ai_analyzed_at = null
 where ota = 'airbnb'
   and is_hidden = false
   and score_clean > 0
   and least(5, greatest(1,
         round(score_clean / 2))) >= 4
   and ai_analyzed_at is not null
   and ai_clean_verdict is not null
   and coalesce(verdict_source, 'auto')
       <> 'humain'
   and (coalesce(content, '')
        || coalesce(content_public, '')
        || coalesce(content_private, '')) ~ '\S'
   and (
     (ai_clean_verdict <> 'remarque'
      and exists (
        select 1 from jsonb_array_elements_text(
          coalesce(tags, '[]'::jsonb)) t
        where t ~* '_positive_'
          and t ~* ('(^|_)(squeaky_clean|pristine|spotless|'
            || 'free_of_clutter|clean|cleanliness|'
            || 'dirty|unclean|stain|stains|dust|'
            || 'dusty|grime|grimy|mold|smell|'
            || 'smells)(_|$)')))
     or
     (ai_clean_verdict = 'remarque'
      and ai_clean_excerpt is null
      and not exists (
        select 1 from jsonb_array_elements_text(
          coalesce(tags, '[]'::jsonb)) t
        where t ~* '_negative_'
          and t ~* ('(^|_)(squeaky_clean|pristine|spotless|'
            || 'free_of_clutter|clean|cleanliness|'
            || 'dirty|unclean|stain|stains|dust|'
            || 'dusty|grime|grimy|mold|smell|'
            || 'smells)(_|$)')))
   );
