-- Menage sans reservation (3 decembre 2026).
-- Spec : docs/specs/spec-menage-sans-reservation.md
-- Lignes < 60 car. : collage manuel dans l'editeur.
-- Controle : 2026-12-03-controle-menages-sans-
-- reservation.sql (lecture seule, a coller APRES).
--
-- QUOI. L'hote peut poser un menage qui ne vient
-- d'aucune reservation : controle, supplementaire,
-- controle qualite (decisions de Thierry des 30
-- novembre et 1er decembre 2026).
--
-- L'IDENTITE NE CHANGE PAS. Un tel menage porte un
-- `booking_id` synthetique `hote-<uuid>`, qui ne
-- peut coincider avec aucune reference provider
-- (Beds24 : numerique ; Channex : UUID nu). Les
-- tables cles sur (user_id, property_id,
-- booking_id, departure_date) — menage_done,
-- menage_comments, la file hors ligne de la PWA —
-- restent telles quelles.
--
-- POURQUOI PAS DE COLONNE `origine`. Le prefixe
-- suffit, et une colonne neuve LUE PAR LE WRITER DU
-- CRON le ferait tomber en 42703 entre le push et
-- ce collage (panne deja vecue avec `vu_le`). Deux
-- signaux, enfin, peuvent diverger ; un seul, non.
-- La base tient la coherence : `type` existe si et
-- seulement si le `booking_id` est de l'hote.
--
-- AUCUNE DONNEE A REPRENDRE : toutes les lignes
-- existantes ont `type` nul et une reference
-- provider, donc les deux contraintes tiennent des
-- leur pose.

alter table public.menages
  add column if not exists type text;

comment on column public.menages.type is
  'Menage pose par l hote, sans reservation :
   controle | supplementaire | controle_qualite.
   Nul pour un menage de reservation. Non nul
   si et seulement si booking_id commence par
   hote- (contrainte menages_type_hote).';

alter table public.menages
  drop constraint if exists menages_type_valide;
alter table public.menages
  add constraint menages_type_valide check (
    type is null or type in (
      'controle', 'supplementaire',
      'controle_qualite'));

alter table public.menages
  drop constraint if exists menages_type_hote;
alter table public.menages
  add constraint menages_type_hote check (
    (type is not null)
      = (booking_id like 'hote-%'));
