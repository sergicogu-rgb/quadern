-- Avís de setmana de descàrrega (VSCOMA_10, 2026-12-31).
-- Cicle de 7 setmanes: 6 de treball i 1 de descàrrega, començant la setmana del 28/12/2026.
-- El dilluns de cada setmana de descàrrega (08/02/2027, 29/03/2027…) a les 07:00 UTC (08:00 a l'hivern,
-- 09:00 a l'estiu) crea una notificació per a l'entrenador; el trigger notifications_push l'envia al mòbil.
create or replace function public.deload_notice()
returns void language plpgsql security definer set search_path to '' as $$
declare d int := (current_date - date '2026-12-28');
begin
  if extract(isodow from current_date) = 1 and d >= 0 and d % 49 = 42 then
    insert into public.notifications(user_id, title, body, url)
    select p.id, '🔋 Setmana de descàrrega',
      'Aquesta setmana toca descàrrega: mateix pes, la meitat de sèries i 3-4 reps a la recambra. El dilluns vinent tornes al pla normal.',
      './#avui'
    from public.profiles p where p.role = 'coach';
  end if;
end $$;
revoke all on function public.deload_notice() from public, anon, authenticated;
select cron.schedule('avis-descarrega', '0 7 * * 1', 'select public.deload_notice()');
