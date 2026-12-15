-- Migration 2026-12-07-yield-evenements-retour-auto
-- Sous-lot 4d, etape 2 (spec-yf-ecran-evenements.md
-- §19.9). A coller par Thierry, staging puis prod,
-- AVANT le merge : le code lit la colonne.
--
-- ⚠ CE QUE CETTE MIGRATION CHANGE DE SENS.
-- Depuis le 13 septembre 2026, aucune occurrence
-- n'etait creee sans confirmation de l'hote.
-- Decision de Thierry du 2 decembre 2026 : un
-- evenement a DATE FIXE qui « revient chaque
-- annee » revient TOUT SEUL ; l'edition suivante
-- est creee des qu'elle entre dans les 12 mois
-- (decision du 7 decembre). Cette colonne marque
-- les editions creees ainsi.
--
-- Elle repasse a false des que l'hote touche les
-- dates de l'edition : une edition creee seule
-- SUIT l'edition qu'on modifie, une edition fixee
-- par l'hote ne bouge plus (decision 9).

alter table public.yield_events
  add column if not exists reconduit_auto
  boolean not null default false;

comment on column
  public.yield_events.reconduit_auto is
  'Edition creee par le retour automatique '
  '(date fixe, « revient chaque annee »). '
  'Repasse a false des que l''hote modifie ses '
  'dates. Une edition creee seule, non commencee, '
  'est retiree si l''hote coupe la recurrence.';

comment on table public.yield_events is
  'Evenements declares par l''hote (saison '
  'thermale, festival...). Chaque ligne est une '
  'occurrence REELLE et datee. Date fixe + '
  '« revient chaque annee » : l''edition suivante '
  'est creee seule dans les 12 mois '
  '(reconduit_auto). Date variable : proposee, '
  'jamais ecrite sans l''hote.';

comment on column public.yield_events.recurrence is
  'Vaut pour toutes les editions de l''evenement. '
  'annuelle_fixe : revient seule (reconduit_auto). '
  'annuelle_ajustable : proposee a l''hote. '
  'ponctuelle : ne revient pas.';
