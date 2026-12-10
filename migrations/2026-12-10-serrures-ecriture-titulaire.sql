-- migrations/2026-12-10-serrures-ecriture-titulaire.sql
-- Spec : docs/specs/spec-reglages-v5.md §15.9 (Q14)
-- KB : docs/kb/codes-acces.md §Codes manuels
--
-- UNE SERRURE NE S'ECRIT QUE PAR LE TITULAIRE DU COMPTE.
-- Decision de Thierry du 10 decembre 2026 (Q14).
--
-- Pourquoi. `locks_write` (migration droits lot 3) donnait
-- l'ecriture a tout membre `reglages: write`, SANS
-- perimetre : `locks` n'a pas de colonne de bien. Un membre
-- limite a un logement pouvait donc reecrire
-- `locks.seam_device_id` d'une de ses serrures avec
-- l'appareil d'un autre logement, et en obtenir les codes
-- par la fiche — ou faire recevoir aux voyageurs de son
-- logement le code de l'autre porte, par le cron
-- (relecture 2 de l'etape 3, constat 1).
--
-- Cout fonctionnel : aucun. Aucun ecran ni endpoint
-- n'ecrit `locks` depuis un navigateur ; le serveur ecrit
-- en service key, qui ne passe pas par cette regle.
--
-- ⚠ LA LECTURE NE CHANGE PAS (`locks_select`, can_read
-- `reglages`) : la fiche et la fenetre des codes lisent en
-- service key, et l'ancien affichage des membres reste.
--
-- Rejouable. Un seul objet touche : la politique
-- `locks_write`. Controle :
-- migrations/2026-12-10-controle-serrures-ecriture-titulaire.sql

alter table public.locks enable row level security;

drop policy if exists locks_write on public.locks;

create policy locks_write on public.locks
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
