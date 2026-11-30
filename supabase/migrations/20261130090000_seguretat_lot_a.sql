-- Seguretat, lot A (2026-11-30). Troballes 3, 4, 6, 7, 15 i 16 de
-- _TASKS/_active/revisio_web_2up/wiki/auditoria_seguretat_2026-11-30.md

-- 4. avatar_start_level: només la crida avatar_refresh (SECURITY DEFINER, que ja comprova
--    qui pregunta). Ningú més la pot executar directament.
revoke execute on function public.avatar_start_level(uuid) from public, anon, authenticated;

-- 3 i 16. form_submit: el servidor exigeix el consentiment, hi posa l'hora ell
--    i retalla els textos que van a la notificació.
create or replace function public.form_submit(t text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.form_links; nm text; c jsonb;
begin
  select * into l from public.form_links where token = t for update;
  if l.token is null then raise exception 'Enllaç no vàlid'; end if;
  if l.used_at is not null then raise exception 'Aquest enllaç ja s''ha fet servir'; end if;
  if l.expires_at <= now() then raise exception 'Aquest enllaç ha caducat'; end if;
  if jsonb_typeof(payload) <> 'object' or pg_column_size(payload) > 200000 then raise exception 'Dades no vàlides'; end if;
  c := payload->'consent';
  if jsonb_typeof(c) is distinct from 'object'
     or (c->>'adult') is distinct from 'true' or (c->>'health') is distinct from 'true' or (c->>'truth') is distinct from 'true'
     or coalesce(c->>'version', '') = '' then
    raise exception 'Cal acceptar el consentiment';
  end if;
  payload := jsonb_set(payload, '{consent}', c || jsonb_build_object('at', now(), 'at_client', c->'at'));
  nm := left(coalesce(nullif(trim(payload->>'name'), ''), l.name), 80);
  insert into public.form_responses(coach_id, token, name, lang, data) values (l.coach_id, l.token, nm, left(payload->>'lang', 5), payload);
  update public.form_links set used_at = now() where token = t;
  insert into public.notifications(user_id, title, body, url)
  values (l.coach_id, '📋 ' || nm || ' ha enviat la valoració (sense app)',
          concat_ws(' · ', nullif(left(payload->>'goal', 100), ''), nullif(left(payload->>'days', 10), '') || ' dies',
                    case when coalesce((payload->>'parqAlert')::boolean, false) then '⚠️ Salut: revisar' end, 'Rutina en PDF'),
          './#clients');
  return jsonb_build_object('ok', true);
end $$;

-- 6 i 15. push_test: una prova cada 10 minuts per usuari; search_path buit.
create or replace function public.push_test()
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications(user_id, title, body)
  select auth.uid(), '✅ Notificacions de 2UP activades', 'Així et sortiran el pla del dia, els missatges d''Atlas i l''informe del diumenge.'
  where auth.uid() is not null
    and not exists (select 1 from public.notifications n
                    where n.user_id = auth.uid() and n.title = '✅ Notificacions de 2UP activades'
                      and n.created_at > now() - interval '10 minutes');
$$;

-- 6. push_subs: només adreces dels serveis de push reals (Google, Mozilla, Apple, Microsoft).
alter table public.push_subs add constraint push_subs_endpoint_valid check (
  length(endpoint) <= 1000 and
  endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
);

-- 15. notify_push: search_path buit (net.http_post ja va qualificat).
alter function public.notify_push() set search_path = '';

-- 7. Storage: màxim 5 MB i només imatges (l'app ja les redueix a JPEG; HEIC per si l'iPhone no es pot reduir).
update storage.buckets
   set file_size_limit = 5242880,
       allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','image/heif']
 where id in ('fotos', 'progres');
