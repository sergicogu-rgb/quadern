-- Pauta automàtica v3 (2026-12-01, CLIENTS_06): s'alinea amb el criteri de les pautes de l'entrenador de Sergi
-- (Defi 2.0: P 1,7 g/kg · HC 3,6 g/kg · G 17 %; Volum lleuger: P 1,6 · HC 3,8 · G 20 %), dins de l'evidència:
--   proteïna 1,8 g/kg en definició i recomposició, 1,6 en volum i manteniment (Morton 2018: benefici fins a ~1,6 g/kg);
--   greix 20 % de les kcal, mínim 0,6 g/kg (ACSM 2016: 20-35 %; per sota del 20 % només si cal per als hidrats);
--   hidrats la resta, mínim 3,5 g/kg (Thomas 2016; Kerksick 2018: 3-5 g/kg; 4-7 en força, Slater i Phillips 2011);
--   racions: pernil 80-100 g i poma 180 g, com a les pautes de l'entrenador.
-- Es modifica gen_initial_diet (v2, migració pauta_automatica_v2) amb substitucions comprovades.
do $m$
declare d text; n text; r text[][] := array[
  array['pk := case phase when ''Definició'' then 2.0 when ''Recomposició'' then 2.0 when ''Volum net'' then 1.8 else 1.6 end;',
        'pk := case phase when ''Definició'' then 1.8 when ''Recomposició'' then 1.8 else 1.6 end;'],
  array['cmin := round(3*kref);', 'cmin := round(3.5*kref);'],
  array['g := round(kcal*0.25/9);', 'g := greatest(round(0.6*kref), round(kcal*0.20/9));'],
  array['g := greatest(gmin, round(kcal*0.20/9), round((kcal - p*4 - cmin*4)/9));', 'g := greatest(gmin, round((kcal - p*4 - cmin*4)/9));'],
  array['Hidrats per sota de 3 g/kg', 'Hidrats per sota de 3,5 g/kg'],
  array['"pernil":{"n":"Pernil cuit","k":110,"c":1.5,"g":3,"p":19,"eq":"prot","ref":"Pernil cuit","mn":50,"mx":150}',
        '"pernil":{"n":"Pernil cuit","k":110,"c":1.5,"g":3,"p":19,"eq":"prot","ref":"Pernil cuit","mn":80,"mx":100}'],
  array['''k'',''poma'',''g'',150', '''k'',''poma'',''g'',180'],
  array['''autoVersion'',2', '''autoVersion'',3']];
  i int;
begin
  d := pg_get_functiondef('public.gen_initial_diet'::regproc);
  for i in 1 .. array_length(r,1) loop
    if position(r[i][1] in d) = 0 then raise exception 'No trobat: %', r[i][1]; end if;
    d := replace(d, r[i][1], r[i][2]);
  end loop;
  execute d;
end $m$;
