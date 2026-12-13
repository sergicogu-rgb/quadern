-- Notes per exercici (2026-12-13)
-- 1) Quan un client desa una sessió amb notes noves o canviades en algun exercici, avís a l'entrenador.
-- 2) Quan l'entrenador desa o canvia la resposta (exercises.data.coachNote), avís al client.

create or replace function public.notify_coach_exnote()
returns trigger language plpgsql security definer set search_path to '' as $$
declare p public.profiles; nn text[];
begin
  if new.col <> 'sessions' or new.deleted then return new; end if;
  select * into p from public.profiles where id = new.user_id;
  if p.coach_id is null or p.coach_id = new.user_id then return new; end if;
  select array_agg(coalesce(i->>'name','Exercici') || ': ' || left(btrim(i->>'note'), 90))
    into nn
    from jsonb_array_elements(coalesce(new.data->'items', '[]'::jsonb)) i
   where coalesce(btrim(i->>'note'), '') <> ''
     and (tg_op = 'INSERT' or old.deleted or not exists (
           select 1 from jsonb_array_elements(coalesce(old.data->'items', '[]'::jsonb)) o
            where o->>'exId' = i->>'exId' and btrim(coalesce(o->>'note','')) = btrim(i->>'note')));
  if nn is null then return new; end if;
  insert into public.notifications (user_id, title, body, url)
  values (p.coach_id,
    '💬 ' || coalesce(p.name, 'Un client') || ' ha deixat ' ||
      case when array_length(nn, 1) = 1 then 'una nota' else array_length(nn, 1) || ' notes' end || ' als exercicis',
    left(array_to_string(nn, ' · '), 300),
    './#clients');
  return new;
end; $$;

drop trigger if exists docs_notify_coach_exnote on public.docs;
create trigger docs_notify_coach_exnote after insert or update on public.docs
  for each row when (new.col = 'sessions') execute function public.notify_coach_exnote();

create or replace function public.notify_client_coachnote()
returns trigger language plpgsql security definer set search_path to '' as $$
declare t text;
begin
  if new.col <> 'exercises' or new.deleted then return new; end if;
  t := btrim(coalesce(new.data->'coachNote'->>'text', ''));
  if t = '' then return new; end if;
  if tg_op = 'UPDATE' and btrim(coalesce(old.data->'coachNote'->>'text', '')) = t then return new; end if;
  insert into public.notifications (user_id, title, body, url)
  values (new.user_id,
    '💬 El teu entrenador t''ha respost',
    coalesce(new.data->>'name', 'Exercici') || ': ' || left(t, 200),
    './#avui');
  return new;
end; $$;

drop trigger if exists docs_notify_client_coachnote on public.docs;
create trigger docs_notify_client_coachnote after insert or update on public.docs
  for each row when (new.col = 'exercises') execute function public.notify_client_coachnote();

revoke all on function public.notify_coach_exnote() from public, anon, authenticated;
revoke all on function public.notify_client_coachnote() from public, anon, authenticated;
