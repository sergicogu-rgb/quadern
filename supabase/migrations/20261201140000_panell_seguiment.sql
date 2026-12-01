-- Panell de seguiment (2026-12-01, CLIENTS_06): semàfor i progrés de càrregues per client.
-- Calendari fix de 4 sessions (Dl, Dt, Dj, Dv); les perdudes no passen a la setmana següent.
-- Semàfor: gris = cap entrenament a l'app; vermell = 2+ sessions fallades aquesta setmana o 5+ dies sense entrenar;
-- taronja = 1 fallada; verd = al dia. Una sessió prevista d'avui encara no compta com a fallada.
-- Progrés: millor sèrie (1RM estimat, Epley) de cada exercici als últims 7 dies vs fa 15-28 dies; ±2 % = estancat.
create or replace function public.coach_followup()
returns table(id uuid, status text, last_session date, days_since int, week_done int, week_expected int, missed int, prog jsonb)
language sql stable security definer set search_path to '' as $$
  with t as (select (now() at time zone 'Europe/Madrid')::date as today),
  w as (select today, today - (extract(isodow from today)::int - 1) as monday from t),
  cl as (select p.id from public.profiles p where p.coach_id = (select auth.uid())),
  s as (
    select d.user_id, (d.data->>'date')::date as day, d.data->'items' as items
    from public.docs d join cl on cl.id = d.user_id
    where d.col = 'sessions' and not d.deleted and d.data ? 'date'
  ),
  wk as (
    select cl.id,
      (select max(s.day) from s where s.user_id = cl.id) as last_day,
      (select count(distinct s.day)::int from s, w where s.user_id = cl.id and s.day between w.monday and w.today) as done,
      (select count(*)::int from w, generate_series(w.monday, w.today - 1, interval '1 day') g
        where extract(isodow from g)::int in (1,2,4,5)) as expected
    from cl
  ),
  sets as (
    select s.user_id, s.day, it->>'exId' as ex, coalesce(it->>'name', it->>'exId') as name,
      max((st->>'kg')::numeric * (1 + least((st->>'reps')::numeric, 15) / 30)) as e1
    from s, w, jsonb_array_elements(coalesce(s.items,'[]'::jsonb)) it, jsonb_array_elements(coalesce(it->'sets','[]'::jsonb)) st
    where s.day > w.today - 29
      and jsonb_typeof(st->'kg') = 'number' and (st->>'kg')::numeric > 0
      and jsonb_typeof(st->'reps') = 'number' and (st->>'reps')::numeric > 0
    group by 1,2,3,4
  ),
  cmp as (
    select a.user_id, a.ex, max(a.name) as name,
      max(a.e1) filter (where a.day > w.today - 7) as now_e1,
      max(a.e1) filter (where a.day between w.today - 28 and w.today - 15) as old_e1
    from sets a, w group by 1,2
  ),
  tr as (
    select user_id, name,
      case when now_e1 > old_e1 * 1.02 then 'up' when now_e1 < old_e1 * 0.98 then 'down' else 'same' end as dir
    from cmp where now_e1 is not null and old_e1 is not null
  ),
  pg as (
    select user_id, jsonb_build_object(
      'up', count(*) filter (where dir = 'up'),
      'same', count(*) filter (where dir = 'same'),
      'down', count(*) filter (where dir = 'down'),
      'same_names', coalesce(jsonb_agg(name order by name) filter (where dir = 'same'), '[]'::jsonb),
      'down_names', coalesce(jsonb_agg(name order by name) filter (where dir = 'down'), '[]'::jsonb)) as prog
    from tr group by user_id
  )
  select wk.id,
    case when wk.last_day is null then 'gris'
         when greatest(wk.expected - wk.done, 0) >= 2 or (select today from w) - wk.last_day >= 5 then 'vermell'
         when wk.expected - wk.done = 1 then 'taronja'
         else 'verd' end,
    wk.last_day,
    case when wk.last_day is null then null else (select today from w) - wk.last_day end,
    wk.done, wk.expected, greatest(wk.expected - wk.done, 0),
    pg.prog
  from wk left join pg on pg.user_id = wk.id;
$$;
revoke execute on function public.coach_followup() from public, anon;
grant execute on function public.coach_followup() to authenticated;
