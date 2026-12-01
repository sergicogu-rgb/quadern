-- Pauta automàtica a demanda (2026-12-01, CLIENTS_06). Fins ara gen_initial_diet només corria en enviar la
-- valoració si el client no tenia cap pauta. Ara l'entrenador la pot generar des de Pautes amb el mateix patró
-- (el de la pauta de Sergi: 3, 4 o 5 àpats amb pa, pernil, arròs, pollastre, civada, whey, oli i fruita, amb
-- equivalències). Els avisos (al·lèrgies, aliments que no menja, àpats) es desen a la pauta (flags) perquè
-- l'entrenador els revisi i tregui a mà el que no toqui. No sobreescriu una pauta feta a mà amb la mateixa data.
create or replace function public.coach_gen_diet(client uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare r jsonb; today date := (now() at time zone 'Europe/Madrid')::date; pid text := 'pauta-' || today;
begin
  if not public.is_coach_of(client) then raise exception 'No autoritzat'; end if;
  if not exists (select 1 from public.docs where user_id = client and col = 'intake' and id = 'inicial' and not deleted) then
    raise exception 'Aquest client encara no ha enviat la valoració inicial';
  end if;
  if exists (select 1 from public.docs where user_id = client and col = 'nutrition' and id = pid and not deleted
             and coalesce((data->>'auto')::boolean, false) = false) then
    raise exception 'Ja hi ha una pauta feta a mà amb data d''avui';
  end if;
  r := public.gen_initial_diet(client);
  update public.docs set data = data || jsonb_build_object('flags', coalesce(r->'flags', '[]'::jsonb))
    where user_id = client and col = 'nutrition' and id = pid;
  return r || jsonb_build_object('id', pid);
end $$;
revoke execute on function public.coach_gen_diet(uuid) from public, anon;
grant execute on function public.coach_gen_diet(uuid) to authenticated;
