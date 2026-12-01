-- Pauta automàtica v4 (2026-12-01, CLIENTS_06, petició de l'entrenador): dinar i sopar idèntics (mateixos aliments,
-- grams i kcal) perquè el client pugui cuinar-ho tot alhora. Només canvia el repartiment (part d'hidrats cs i de proteïna ps):
--   3 àpats: esmorzar 30/30 · dinar 35/35 · sopar 35/35
--   4 àpats: esmorzar 25/25 · dinar 27,5/27,5 · berenar 20/20 · sopar 27,5/27,5
--   5 àpats: esmorzar 20/20 · segon esmorzar 10/15 · dinar 25/25 · berenar 20/15 · sopar 25/25
-- L'ordre de les substitucions importa (primer les de 4 àpats); cada cadena ha de sortir exactament un cop.
do $m$
declare d text; r text[][] := array[
  array['''n'',''Dinar'',''cs'',0.30,''ps'',0.30,', '''n'',''Dinar'',''cs'',0.275,''ps'',0.275,'],
  array['''n'',''Sopar'',''cs'',0.25,''ps'',0.25,', '''n'',''Sopar'',''cs'',0.275,''ps'',0.275,'],
  array['''n'',''Dinar'',''cs'',0.40,''ps'',0.35,', '''n'',''Dinar'',''cs'',0.35,''ps'',0.35,'],
  array['''n'',''Sopar'',''cs'',0.30,''ps'',0.35,', '''n'',''Sopar'',''cs'',0.35,''ps'',0.35,'],
  array['''n'',''Dinar'',''cs'',0.30,''ps'',0.25,', '''n'',''Dinar'',''cs'',0.25,''ps'',0.25,'],
  array['''n'',''Sopar'',''cs'',0.20,''ps'',0.25,', '''n'',''Sopar'',''cs'',0.25,''ps'',0.25,'],
  array['''autoVersion'',3', '''autoVersion'',4']];
  i int; n int;
begin
  d := pg_get_functiondef('public.gen_initial_diet'::regproc);
  for i in 1 .. array_length(r,1) loop
    n := (length(d) - length(replace(d, r[i][1], ''))) / length(r[i][1]);
    if n <> 1 then raise exception 'Esperava 1 cop i surt % cops: %', n, r[i][1]; end if;
    d := replace(d, r[i][1], r[i][2]);
  end loop;
  execute d;
end $m$;
