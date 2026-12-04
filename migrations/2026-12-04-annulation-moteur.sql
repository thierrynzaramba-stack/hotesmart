-- migrations/2026-12-04-annulation-moteur.sql
-- Spec : docs/specs/spec-annuler-rembourser.md §5, §6
-- KB : docs/kb/moteur-reservation.md §15
--
-- ANNULER ET REMBOURSER UNE VENTE DU MOTEUR,
-- depuis la fiche du calendrier.
-- ORDRE : AVANT le code. Sans le code, les
-- colonnes restent vides : rien ne change.
-- Rejouable. Lignes courtes : collage manuel.
-- Controle : 2026-12-04-controle-annulation-moteur.
--
-- ⚠ WRITER UNIQUE : lib/moteur-annulation.js.
-- Le webhook Stripe n'y ecrit pas (il ne
-- change que `status`), le consommateur des
-- cartes cadeaux non plus.

-- Moment du geste. `null` = pas annulee par
-- ce chemin (ou geste rendu apres un refus
-- du canal).
alter table public.booking_attempts
  add column if not exists cancelled_at
    timestamptz;

-- IDENTITE de qui a clique (titulaire ou
-- membre), pas le compte : `user_id` porte
-- deja le compte.
alter table public.booking_attempts
  add column if not exists cancelled_by
    uuid;

-- Montant decide, PART BANCAIRE seule, fige
-- au geste. Un rejeu rembourse CE montant.
alter table public.booking_attempts
  add column if not exists refund_cents
    integer;

-- Ce que Stripe avait DEJA rendu sur ce
-- paiement au moment du geste (un geste
-- commercial fait a la main). Un rejeu ne
-- rend que la difference : jamais deux fois.
alter table public.booking_attempts
  add column if not exists refund_base_cents
    integer;

-- Dernier changement d'etat : le delai d'un
-- geste « en cours » court depuis lui, et
-- chaque transition le compare (un seul
-- essai a la fois).
alter table public.booking_attempts
  add column if not exists refund_updated_at
    timestamptz;

-- annulation_en_cours : geste reserve, canal
--   pas encore confirme
-- remboursement_en_cours : canal a confirme
-- fait   : Stripe a accepte le remboursement
-- echec  : Stripe a refuse (rejouable)
-- aucun  : rien a rembourser par la banque
alter table public.booking_attempts
  add column if not exists refund_status
    text;

-- Raison d'un echec, SANS secret.
alter table public.booking_attempts
  add column if not exists refund_error
    text;

alter table public.booking_attempts
  drop constraint if exists
    booking_attempts_annulation;
-- Un montant jamais negatif ; un statut
-- connu ; et un geste daté des qu'il porte
-- un statut.
alter table public.booking_attempts
  add constraint booking_attempts_annulation
  check ((refund_cents is null
      or refund_cents >= 0)
    and (refund_base_cents is null
      or refund_base_cents >= 0)
    and (refund_status is null
      or refund_status in (
        'annulation_en_cours',
        'remboursement_en_cours',
        'fait', 'echec', 'aucun'))
    and (refund_status is null
      or cancelled_at is not null));
