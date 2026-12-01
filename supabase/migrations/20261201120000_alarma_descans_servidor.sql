-- Alarma de descans des del servidor (2026-12-01, CLIENTS_06).
-- Amb el mòbil bloquejat (iPhone) l'app s'atura i no pot sonar. En començar el descans, l'app demana
-- rest_alarm_set(segons): quan arriba l'hora, un cron cada 5 s crea una fila a notifications i el
-- trigger notifications_push envia la notificació push (surt a la pantalla bloquejada amb so).
-- Si l'app és oberta quan acaba el descans, crida rest_alarm_cancel() i no arriba res.
-- Marge d'1 s perquè la cancel·lació de l'app oberta guanyi la cursa.

create table if not exists public.rest_alarms(
  user_id uuid primary key references auth.users(id) on delete cascade,
  due_at timestamptz not null,
  body text not null,
  created_at timestamptz not null default now()
);
alter table public.rest_alarms enable row level security;
-- sense polítiques: només s'hi accedeix amb les funcions de sota
revoke all on public.rest_alarms from anon, authenticated;

create or replace function public.rest_alarm_set(secs int, nxt text default 'set')
returns void language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is null then raise exception 'no autenticat'; end if;
  if secs is null or secs < 5 or secs > 900 then raise exception 'segons fora de rang'; end if;
  insert into public.rest_alarms(user_id, due_at, body)
  values (auth.uid(), now() + make_interval(secs => secs),
          case when nxt = 'ex' then 'Endavant: exercici següent' else 'Endavant: sèrie següent' end)
  on conflict (user_id) do update set due_at = excluded.due_at, body = excluded.body, created_at = now();
end $$;

create or replace function public.rest_alarm_cancel()
returns void language sql security definer set search_path to '' as $$
  delete from public.rest_alarms where user_id = auth.uid();
$$;

create or replace function public.rest_alarm_fire()
returns void language sql security definer set search_path to '' as $$
  with d as (
    delete from public.rest_alarms where due_at <= now() - interval '1 second' returning user_id, due_at, body
  )
  insert into public.notifications(user_id, title, body, url, read_at)
  select d.user_id, '⏱️ Descans acabat', d.body, './#avui', now()
  from d
  where d.due_at > now() - interval '2 minutes'
    and exists (select 1 from public.push_subs s where s.user_id = d.user_id);
$$;

revoke execute on function public.rest_alarm_set(int, text) from public, anon;
revoke execute on function public.rest_alarm_cancel() from public, anon;
grant execute on function public.rest_alarm_set(int, text) to authenticated;
grant execute on function public.rest_alarm_cancel() to authenticated;
revoke execute on function public.rest_alarm_fire() from public, anon, authenticated;

-- cada 5 segons (pg_cron 1.6) i neteja diària de l'historial del cron
select cron.schedule('rest-alarms', '5 seconds', 'select public.rest_alarm_fire()');
select cron.schedule('cron-history-cleanup', '17 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '2 days'$$);
