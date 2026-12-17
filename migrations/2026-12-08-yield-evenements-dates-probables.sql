-- Migration 2026-12-08-yield-evenements-dates-probables
-- Sous-lot 4d, etape 3 (spec-yf-ecran-evenements.md
-- §19.11). A coller par Thierry, staging puis prod,
-- AVANT le merge : le code lit les colonnes.
--
-- Decisions de Thierry (2 et 8 decembre 2026) : un
-- evenement a DATE VARIABLE (un festival) qui
-- « revient chaque annee » revient tout seul sur
-- une PERIODE PROBABLE, plus large, avec une DATE
-- DE RAPPEL. Ce jour-la, l'hote est prevenu
-- (notification, e-mail, alerte sur Aujourd'hui)
-- et resserre l'evenement sur ses vraies dates.

alter table public.yield_events
  add column if not exists dates_probables
  boolean not null default false;

alter table public.yield_events
  add column if not exists rappel_le date;

alter table public.yield_events
  add column if not exists rappel_envoye_le
  timestamptz;

-- ⚠ UNE PERIODE PROBABLE SANS RAPPEL N'EST JAMAIS
-- RESSERREE : la regle vit aussi dans le writer,
-- elle tient ici si un autre chemin ecrivait.
alter table public.yield_events
  drop constraint if exists
  yield_events_rappel_si_probable;

alter table public.yield_events
  add constraint yield_events_rappel_si_probable
  check (not dates_probables
    or rappel_le is not null);

-- La lecture d'Aujourd'hui et du cron : les
-- editions probables, par compte et par rappel.
create index if not exists
  yield_events_dates_probables_idx
  on public.yield_events (user_id, rappel_le)
  where dates_probables;

comment on column
  public.yield_events.dates_probables is
  'Les dates sont une periode probable (date '
  'variable). Repasse a false quand l''hote '
  'modifie les dates ou les dit bonnes.';

comment on column
  public.yield_events.rappel_le is
  'Le jour ou l''hote saura les vraies dates. '
  'Obligatoire si dates_probables.';

comment on column
  public.yield_events.rappel_envoye_le is
  'Notification et e-mail du rappel partis. '
  'Remis a vide quand le rappel change de date.';

comment on column public.yield_events.recurrence is
  'Vaut pour toutes les editions de l''evenement. '
  'annuelle_fixe : revient seule aux memes dates. '
  'annuelle_ajustable : revient seule sur une '
  'periode probable, avec un rappel. '
  'ponctuelle : ne revient pas.';
