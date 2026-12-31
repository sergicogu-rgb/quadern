-- La notificació de prova encara deia «2UP» (VSCOMA_10, 2026-12-31): ara diu NEXTUM.
CREATE OR REPLACE FUNCTION public.push_test()
 RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $function$
  insert into public.notifications(user_id, title, body)
  select auth.uid(), '✅ Notificacions de NEXTUM activades', 'Així et sortiran el pla del dia, els missatges d''Atlas i l''informe del diumenge.'
  where auth.uid() is not null
    and not exists (select 1 from public.notifications n
                    where n.user_id = auth.uid() and n.title = '✅ Notificacions de NEXTUM activades'
                      and n.created_at > now() - interval '10 minutes');
$function$;
