-- migrations/2026-12-10-messages-traductions.sql
-- Les traductions des messages (spec
-- spec-messages-traduction.md §4). Writer unique :
-- lib/messages/traduction.js. Lignes < 60 caracteres :
-- cette migration se colle a la main dans l'editeur.
--
-- Une ligne par message. `textes` porte la langue
-- source detectee et les versions fr/en/es autres
-- que la source : { "source": "es", "fr": "...",
-- "en": "..." }. Un message sans rien a traduire
-- (emojis, « ok ») a une reussite VIDE : textes = {}.
-- `empreinte` est le md5 du `body` traduit : un
-- message qui change rend la traduction perimee.
-- Un echec garde la derniere traduction reussie et
-- note seulement l'heure et l'empreinte de l'essai.

create table if not exists public.messages_traductions (
  message_id uuid primary key
    references public.messages (id)
    on delete cascade,
  user_id uuid not null,
  empreinte text,
  textes jsonb,
  traduit_le timestamptz,
  echec_le timestamptz,
  echec_empreinte text,
  echecs integer not null default 0,
  constraint msg_traduction_complete check (
    (empreinte is null
      and textes is null
      and traduit_le is null)
    or
    (empreinte is not null
      and textes is not null
      and traduit_le is not null)),
  constraint msg_traduction_echec check (
    (echec_le is null) = (echec_empreinte is null)),
  constraint msg_traduction_echecs check (
    echecs >= 0)
);

-- Lue par /api/messages (cle de service) dans la
-- meme lecture que les messages, jamais par le
-- navigateur : aucun droit pour authenticated.
alter table public.messages_traductions
  enable row level security;

revoke all on table public.messages_traductions
  from public, anon, authenticated;

comment on table public.messages_traductions is
  'Traductions fr/en/es des messages, ecrites par '
  'lib/messages/traduction.js (writer unique). '
  'Les ecrans les lisent, jamais ne traduisent.';

-- L'empreinte d'un message. La MEME regle que
-- empreinte() dans lib/messages/traduction.js :
-- md5 du body, null vaut ''. Un test compare.
create or replace function public.message_empreinte(
  p_body text
)
returns text
language sql
immutable
as $$
  select md5(coalesce(p_body, ''));
$$;

-- La file : les messages a traduire, les plus
-- recents d'abord. Deux portes (decisions de
-- Thierry, Q3 et Q4) :
--   - les messages crees depuis p_depuis (48 h) ;
--   - ceux des sejours en cours et a venir (depart
--     >= p_aujourdhui) : c'est la reprise, faite par
--     le cron lui-meme, sous les memes plafonds.
-- Un message sans reservation (booking_id nul ou
-- vide) ne
-- s'affiche dans aucun fil : il n'entre pas.
-- Un echec sur la meme empreinte attend
-- p_echec_avant avant de repasser, et sort de la
-- file apres p_echecs_max essais (un texte qui
-- change y revient). p_longueur_max ecarte les
-- messages trop longs pour un appel de cron.
create or replace function public.messages_a_traduire(
  p_limite integer,
  p_depuis timestamptz,
  p_aujourdhui date,
  p_echec_avant timestamptz,
  p_echecs_max integer,
  p_longueur_max integer
)
returns table (
  id uuid,
  user_id uuid,
  booking_id text,
  property_id text,
  body text,
  empreinte text,
  echecs integer,
  created_at timestamptz
)
language sql
stable
security invoker
as $$
  with candidats as (
    select m.id, m.user_id, m.booking_id,
           m.property_id, m.body, m.created_at
      from public.messages m
     where m.created_at >= p_depuis
       and coalesce(m.booking_id, '') <> ''
    union
    select m.id, m.user_id, m.booking_id,
           m.property_id, m.body, m.created_at
      from public.bookings_snapshot b
      join public.messages m
        on m.user_id = b.user_id
       and m.booking_id = b.booking_id
     where (b.snapshot ->> 'departure')
             >= p_aujourdhui::text
  ),
  e as (
    select c.*,
           public.message_empreinte(c.body)
             as empreinte
      from candidats c
     where coalesce(c.body, '') ~ '\S'
       and (p_longueur_max is null
            or length(c.body) <= p_longueur_max)
  )
  select e.id, e.user_id, e.booking_id,
         e.property_id, e.body, e.empreinte,
         -- Le compteur ne vaut que pour CE texte :
         -- un texte qui change repart de zero.
         case when t.echec_empreinte = e.empreinte
              then coalesce(t.echecs, 0)
              else 0 end,
         e.created_at
    from e
    left join public.messages_traductions t
      on t.message_id = e.id
   where (t.empreinte is distinct from e.empreinte)
     and not coalesce(
           t.echec_empreinte = e.empreinte
           and (t.echec_le >= p_echec_avant
                or t.echecs >= p_echecs_max),
           false)
   order by e.created_at desc, e.id
   limit greatest(0, least(coalesce(p_limite, 0),
                           1000));
$$;

revoke execute on function
  public.message_empreinte(text)
  from public, anon, authenticated;
grant execute on function
  public.message_empreinte(text)
  to service_role;

revoke execute on function
  public.messages_a_traduire(integer, timestamptz,
    date, timestamptz, integer, integer)
  from public, anon, authenticated;
grant execute on function
  public.messages_a_traduire(integer, timestamptz,
    date, timestamptz, integer, integer)
  to service_role;
