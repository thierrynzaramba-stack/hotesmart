-- L'avis rattache au menage qui a prepare le
-- sejour (6 decembre 2026).
-- Spec : docs/specs/spec-attribution-avis-menage.md
-- Lignes < 60 car. : collage manuel dans l'editeur.
-- Controle : 2026-12-06-controle-avis-menage-
-- prepare.sql (lecture seule, a coller APRES).
-- REJOUABLE : la recoller ne change rien.
--
-- POURQUOI. Un avis juge le menage fait AVANT
-- l'arrivee du voyageur. Le seul lien qui existait
-- (`menage_event_id`) visait les evenements de SA
-- reservation — donc le menage fait APRES son
-- depart — et renoncait des que deux prestataires
-- etaient prevenues. Mesure du 6 decembre 2026 :
-- 24 avis prepares par Lena Lou, 0 rattache.
--
-- QUOI. Une colonne qui designe le menage, et une
-- fonction, seule a l'ecrire. La personne se lit
-- sur le menage (`provider_id`) a chaque
-- affichage : une reassignation deplace l'avis.

-- ── 1. La colonne et sa relation ──────────────
alter table public.ota_reviews
  add column if not exists menage_id uuid;

comment on column public.ota_reviews.menage_id is
  'Le menage qui a prepare le sejour : dernier
   menage de depart du bien, non annule, pas de
   l hote, au plus tard le jour d arrivee.
   Ecrit par rattacher_avis_au_menage() seule.';

-- ⚠ ON DELETE SET NULL, PAS CASCADE : un avis est
-- un fait. Sans son menage, il redevient non
-- rattache, et la fonction le reprend.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'ota_reviews_menage_fk')
  then
    alter table public.ota_reviews
      add constraint ota_reviews_menage_fk
      foreign key (menage_id)
      references public.menages(id)
      on delete set null;
  end if;
end $$;

-- Une cle etrangere n'indexe pas sa colonne : le
-- comptage par prestataire et le SET NULL passent
-- par cet index.
create index if not exists
  idx_ota_reviews_menage
  on public.ota_reviews (menage_id)
  where menage_id is not null;

-- ── 2. Le writer unique ───────────────────────
-- Ne remplit QUE les menage_id vides. Un avis non
-- rattachable reste vide : sans date d'arrivee,
-- sans menage avant elle, ou DEUX menages de
-- depart le meme jour sur le bien (on ne choisit
-- pas « le plus probable »).
-- ⚠ Meme compte ET meme bien : property_id seul
-- n'a aucune unicite entre comptes (REVIEW.md
-- regle 1). Les deux colonnes sont du TEXT
-- (reference provider), aucun cast.
create or replace function
  public.rattacher_avis_au_menage()
returns integer
language sql
volatile
security invoker
set search_path = public
as $$
  with cand as (
    select r.id, r.user_id,
           r.property_id_ref, r.stay_start
      from ota_reviews r
     where r.menage_id is null
       and r.stay_start is not null
  ), veille as (
    select c.id, c.user_id, c.property_id_ref,
      (select max(m.departure_date)
         from menages m
        where m.user_id = c.user_id
          and m.property_id = c.property_id_ref
          and m.departure_date <= c.stay_start
          and m.status <> 'cancelled'
          and m.booking_id not like 'hote-%'
      ) as jour
      from cand c
  ), choix as (
    select v.id,
           (array_agg(m.id))[1] as menage,
           count(*) as n
      from veille v
      join menages m
        on m.user_id = v.user_id
       and m.property_id = v.property_id_ref
       and m.departure_date = v.jour
       and m.status <> 'cancelled'
       and m.booking_id not like 'hote-%'
     group by v.id
  ), maj as (
    update ota_reviews r
       set menage_id = c.menage
      from choix c
     where r.id = c.id
       and c.n = 1
       and r.menage_id is null
    returning 1
  )
  select count(*)::integer from maj;
$$;

-- Le cron tourne en service_role. Personne
-- d'autre n'ecrit ce lien : un utilisateur
-- connecte ne doit pas pouvoir declencher une
-- ecriture sur tous les comptes.
revoke execute on function
  public.rattacher_avis_au_menage()
  from public, anon, authenticated;
grant execute on function
  public.rattacher_avis_au_menage()
  to service_role;

-- PostgREST doit voir la relation tout de suite :
-- le comptage par prestataire l'emprunte.
notify pgrst, 'reload schema';

-- ── 3. L'historique, rattache au collage ──────
-- Rend le nombre d'avis rattaches par CE passage
-- (0 a la seconde execution).
select public.rattacher_avis_au_menage()
  as avis_rattaches;
