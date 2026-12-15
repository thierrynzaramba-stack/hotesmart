-- Traduction des messages : les messages des
-- VOYAGEURS passent avant ceux de l'hote.
-- Decision de Thierry du 11 decembre 2026,
-- apres le controle de production : la tache
-- fait au plus un appel par passage, et la file
-- triee par date seule traduisait d'abord les
-- messages SORTANTS (ceux de l'hote, deja dans
-- sa langue), avant les messages etrangers plus
-- anciens.
--
-- Seul le TRI change : entrants d'abord, puis
-- les plus recents. Une direction absente ou
-- inconnue passe avec les sortants (un CASE, pas
-- un booleen : en DESC, Postgres met les NULL en
-- tete). Meme signature, meme type de retour :
-- un CREATE OR REPLACE suffit et garde les
-- droits ; ils sont repetes ci-dessous quand
-- meme, pour que ce fichier se suffise.
-- Idempotent : se recolle sans dommage.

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
           m.property_id, m.body, m.created_at,
           m.direction
      from public.messages m
     where m.created_at >= p_depuis
       and coalesce(m.booking_id, '') <> ''
    union
    select m.id, m.user_id, m.booking_id,
           m.property_id, m.body, m.created_at,
           m.direction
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
   order by
     case when e.direction = 'inbound'
          then 0 else 1 end,
     e.created_at desc, e.id
   limit greatest(0, least(coalesce(p_limite, 0),
                           1000));
$$;

revoke execute on function
  public.messages_a_traduire(integer, timestamptz,
    date, timestamptz, integer, integer)
  from public, anon, authenticated;
grant execute on function
  public.messages_a_traduire(integer, timestamptz,
    date, timestamptz, integer, integer)
  to service_role;
