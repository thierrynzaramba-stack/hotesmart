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
-- rattache, et la fonction le reprend. (Un
-- menage ANNULE, lui, est defait par la fonction.)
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

-- ── 2. La regle, ecrite UNE fois ─────────────
-- Le menage qui a PREPARE un sejour : le dernier
-- menage de depart du bien et du compte, non
-- annule, pas de l'hote, au plus tard le jour
-- d'arrivee. NULL s'il n'y en a pas, ou s'il y en
-- a DEUX ce jour-la (on ne choisit pas « le plus
-- probable »), ou si l'arrivee est inconnue.
-- Le writer ET la carte de la page Avis passent
-- par elle : deux copies de la regle finiraient
-- par nommer deux personnes pour le meme sejour.
-- ⚠ Meme compte ET meme bien : property_id seul
-- n'a aucune unicite entre comptes (REVIEW.md
-- regle 1). Les deux colonnes sont du TEXT
-- (reference provider), aucun cast.
-- ⚠ `hote-%` : le prefixe des menages de l'hote
-- (lib/cleaning/menage-hote.js, PREFIXE), tenu en
-- base par la contrainte menages_type_hote.
create or replace function
  public.menage_prepare(
    p_user uuid, p_bien text, p_jour date)
returns uuid
language sql
stable
security invoker
set search_path = public
as $$
  with veille as (
    select max(m.departure_date) as jour
      from menages m
     where m.user_id = p_user
       and m.property_id = p_bien
       and m.departure_date <= p_jour
       and m.status <> 'cancelled'
       and m.booking_id not like 'hote-%'
  )
  select case when count(*) = 1
              then (array_agg(m.id))[1] end
    from veille v
    join menages m
      on m.user_id = p_user
     and m.property_id = p_bien
     and m.departure_date = v.jour
     and m.status <> 'cancelled'
     and m.booking_id not like 'hote-%';
$$;

-- ── 3. Le writer unique ───────────────────────
-- Remet CHAQUE lien d'accord avec la regle, a
-- chaque passage : il pose les liens vides, et il
-- DEFAIT ou REPREND ceux qui ne la tiennent plus.
-- Un menage n'est jamais supprime : la sync
-- l'ANNULE (et en cree un autre quand un depart
-- bouge). Le SET NULL ne jouerait donc jamais, et
-- l'avis resterait compte a la personne d'un
-- menage annule (constat 1 de la revue). Meme
-- sort pour un menage plus proche apparu, un
-- second menage le meme jour, une arrivee qui a
-- bouge, ou un lien pose a la main par un PATCH :
-- la fonction est la seule source.
-- Rend le nombre de liens CHANGES par ce passage.
create or replace function
  public.rattacher_avis_au_menage()
returns integer
language sql
volatile
security invoker
set search_path = public
as $$
  with calc as (
    select r.id,
           public.menage_prepare(r.user_id,
             r.property_id_ref, r.stay_start) as m
      from ota_reviews r
     where r.menage_id is not null
        or r.stay_start is not null
  ), maj as (
    update ota_reviews r
       set menage_id = c.m
      from calc c
     where r.id = c.id
       and r.menage_id is distinct from c.m
    returning 1
  )
  select count(*)::integer from maj;
$$;

-- ── 4. La lecture de la carte (page Avis) ─────
-- Qui a prepare chacun des sejours demandes :
-- [{booking_id, bien, arrivee}] -> la personne du
-- menage, avec son nom. Une seule lecture par lot.
-- p_user vient du serveur (le compte de la
-- session), jamais du navigateur. Le compte est
-- filtre DEUX fois : dans menage_prepare, et ici
-- sur le menage et sur le profil (defense en
-- profondeur, constat 6 de la seconde revue).
-- `drop` d'abord : la forme de la sortie a change
-- pendant le lot, et `create or replace` refuse
-- un autre type de retour.
drop function if exists
  public.preparateurs_des_sejours(uuid, jsonb);
create function
  public.preparateurs_des_sejours(
    p_user uuid, p_sejours jsonb)
returns table (reservation text,
               prestataire uuid,
               prenom text, nom text)
language sql
stable
security invoker
set search_path = public
as $$
  select s.booking_id, m.provider_id,
         p.first_name, p.last_name
    from jsonb_to_recordset(
           coalesce(p_sejours, '[]'::jsonb))
           as s(booking_id text, bien text,
                arrivee date)
    join menages m
      on m.id = public.menage_prepare(
           p_user, s.bien, s.arrivee)
     and m.user_id = p_user
    join profiles p
      on p.id = m.provider_id
     and p.account_user_id = p_user;
$$;

-- Le cron et l'API tournent en service_role.
-- Personne d'autre : un utilisateur connecte ne
-- doit ni declencher une ecriture sur tous les
-- comptes, ni lire les menages d'un autre compte
-- en passant un p_user qui n'est pas le sien.
revoke execute on function
  public.menage_prepare(uuid, text, date)
  from public, anon, authenticated;
revoke execute on function
  public.rattacher_avis_au_menage()
  from public, anon, authenticated;
revoke execute on function
  public.preparateurs_des_sejours(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function
  public.menage_prepare(uuid, text, date)
  to service_role;
grant execute on function
  public.rattacher_avis_au_menage()
  to service_role;
grant execute on function
  public.preparateurs_des_sejours(uuid, jsonb)
  to service_role;

-- PostgREST doit voir la relation tout de suite :
-- le comptage par prestataire l'emprunte.
notify pgrst, 'reload schema';

-- ── 5. L'historique, rattache au collage ──────
-- Rend le nombre de liens poses par CE passage
-- (0 a la seconde execution).
select public.rattacher_avis_au_menage()
  as avis_rattaches;
