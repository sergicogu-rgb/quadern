-- Verificació en dos passos de l'entrenador (2026-12-01, CLIENTS_06; auditoria, troballa 9).
-- Si l'entrenador té un factor TOTP verificat, la sessió ha de ser aal2 (codi posat) per veure o tocar
-- res dels clients. Sense factor verificat tot funciona com abans (així es pot activar des de l'app).
-- Les dades pròpies de l'entrenador (els seus entrenaments) no ho necessiten.
create or replace function public.coach_aal_ok()
returns boolean language sql stable security definer set search_path to '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified');
$$;
revoke execute on function public.coach_aal_ok() from public, anon;
grant execute on function public.coach_aal_ok() to authenticated;

-- porta central: docs, consents, fotos de progrés, avatar
create or replace function public.is_coach_of(target uuid)
returns boolean language sql stable security definer set search_path to '' as $$
  select public.coach_aal_ok()
     and exists(select 1 from public.profiles p where p.id = target and p.coach_id = (select auth.uid()));
$$;

create or replace function public.coach_unlink(client uuid)
returns void language sql security definer set search_path to '' as $$
  update public.profiles set coach_id = null
  where id = client and coach_id = (select auth.uid()) and public.coach_aal_ok();
$$;

-- funcions llargues: s'hi afegeix la condició sense reescriure-les
do $m$
declare d text;
begin
  d := pg_get_functiondef('public.coach_overview'::regproc);
  if position('coach_aal_ok' in d) = 0 then
    execute replace(d, 'where p.coach_id = (select auth.uid())', 'where p.coach_id = (select auth.uid()) and public.coach_aal_ok()');
  end if;
  d := pg_get_functiondef('public.coach_followup'::regproc);
  if position('coach_aal_ok' in d) = 0 then
    execute replace(d, 'where p.coach_id = (select auth.uid())),', 'where p.coach_id = (select auth.uid()) and public.coach_aal_ok()),');
  end if;
  d := pg_get_functiondef('public.proposal_decide'::regproc);
  if position('coach_aal_ok' in d) = 0 then
    execute replace(d, 'p.coach_id <> (select auth.uid()) then', 'p.coach_id <> (select auth.uid()) or not public.coach_aal_ok() then');
  end if;
end $m$;

-- polítiques on l'entrenador entra pel seu id
alter policy "profiles: llegir el propi o els meus clients" on public.profiles
  using ((id = (select auth.uid())) or (coach_id = (select auth.uid()) and public.coach_aal_ok()));
alter policy form_links_coach on public.form_links
  using (coach_id = auth.uid() and public.coach_aal_ok())
  with check (coach_id = auth.uid() and public.coach_aal_ok() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'coach'));
alter policy form_responses_coach_sel on public.form_responses using (coach_id = auth.uid() and public.coach_aal_ok());
alter policy form_responses_coach_upd on public.form_responses using (coach_id = auth.uid() and public.coach_aal_ok()) with check (coach_id = auth.uid() and public.coach_aal_ok());
alter policy form_responses_coach_del on public.form_responses using (coach_id = auth.uid() and public.coach_aal_ok());
alter policy "invites: llegir les meves" on public.invites using (coach_id = (select auth.uid()) and public.coach_aal_ok());
alter policy "invites: esborrar les meves" on public.invites using (coach_id = (select auth.uid()) and accepted_at is null and public.coach_aal_ok());
alter policy "proposals: coach llegeix" on public.proposals using (coach_id = (select auth.uid()) and public.coach_aal_ok());
