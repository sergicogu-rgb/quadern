-- Pauta automàtica v2 (2026-12-01, CLIENTS_06). Revisió demanada per l'entrenador: «massa pocs hidrats».
--
-- CRITERIS (amb base científica)
-- 1. Despesa = Mifflin-St Jeor (Frankenfield 2005) × PAL del dia a dia SENSE entrenament (la valoració ho pregunta
--    així; FAO/OMS/UNU 2004) + cost de l'entrenament: dies × minuts × (4,5 − 1) MET × kg / 7 (Compendium of
--    Physical Activities, Ainsworth 2011 / Herrmann 2024; força amb descansos ≈ 3,5-6 MET). Abans no es comptava.
-- 2. Ajust per fase: definició −20 % (0,5-1 % del pes per setmana, Helms 2014), recomposició −10 %,
--    volum net +10 % (Iraki 2019), manteniment i força/salut 0 %.
-- 3. Proteïna sobre el pes de referència (el real, però com a molt el d'IMC 27, per no inflar-la amb sobrepès):
--    definició i recomposició 2,0 g/kg, volum 1,8, manteniment 1,6 (Morton 2018: benefici fins a ~1,6 i
--    marge fins a 2,2; Helms 2014 per a dèficit). Abans 2,2 g/kg en definició.
-- 4. Greix 25 % de les kcal; si cal per als hidrats, baixa fins a un mínim de 0,6 g/kg i 20 % (ACSM 2016: 20-35 %).
-- 5. Hidrats = la resta, amb un MÍNIM de 3 g/kg (ACSM/AND/DC, Thomas 2016; ISSN, Kerksick 2018: 3-5 g/kg amb
--    ~1 h d'entrenament al dia). Si no s'hi arriba, es redueix el dèficit (fins a −10 %) i, si encara no, s'avisa.
-- 6. Repartiment: proteïna en tots els àpats (~0,4 g/kg per àpat, Schoenfeld i Aragon 2018); més hidrats
--    a l'àpat abans i després d'entrenar segons l'hora que ha triat el client (Kerksick 2017).
--
-- ÀPATS (petició de l'entrenador)
--   3: Esmorzar · Dinar · Sopar
--   4: Esmorzar · Dinar · Berenar · Sopar
--   5: Esmorzar · Segon esmorzar · Dinar · Berenar · Sopar
-- Aliments: el patró de la pauta de Sergi (pa integral, pernil, arròs, pollastre, civada, whey, oli, fruita, verdura),
-- amb les mateixes equivalències. Pesos en cru.
create or replace function public.gen_initial_diet(client uuid)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  ik jsonb; sx text; ag int; cm numeric; kg numeric; kref numeric; pal numeric; goal text; phase text; adj numeric; adj_min numeric;
  pk numeric; days int; mins int; ttime text; bmr numeric; neat numeric; ex numeric; tdee numeric;
  kcal numeric; p numeric; g numeric; c numeric; cmin numeric; gmin numeric;
  nm int; nmx int; flags text[] := '{}'; spec jsonb; foods jsonb; m jsonb; meals jsonb := '[]'::jsonb;
  i int; it int; cm_ numeric; pm_ numeric; fc numeric; fp numeric; fg numeric; fk numeric; gc numeric; gp numeric;
  cf jsonb; pf jsonb; items jsonb; fx jsonb; tot_impl_g numeric := 0; oilm int := 0; gleft numeric; oil numeric;
  tk numeric := 0; tc numeric := 0; tg numeric := 0; tp numeric := 0; mk numeric; mc numeric; mg numeric; mp numeric;
  grams jsonb := '[]'::jsonb; fromd date; doc jsonb; prepost text;
begin
  select data into ik from public.docs where user_id=client and col='intake' and id='inicial' and not deleted;
  if ik is null then return jsonb_build_object('ok',false,'flags','[]'::jsonb); end if;

  -- dades
  sx := coalesce(ik->>'sex','h');
  ag := coalesce(extract(year from age(current_date, nullif(ik->>'birth','')::date))::int, 30);
  cm := coalesce(nullif(ik->>'cm','')::numeric, 175);
  kg := coalesce((select (d.data->>'kg')::numeric from public.docs d where d.user_id=client and d.col='bodyweight' and not d.deleted and d.data ? 'kg' order by d.data->>'date' desc limit 1), nullif(ik->>'kg','')::numeric, 75);
  kref := least(kg, round(27 * (cm/100)^2, 1));
  pal := coalesce(nullif(ik->>'pal','')::numeric, 1.55);
  days := least(7, greatest(0, coalesce(nullif(ik->>'days','')::int, 3)));
  mins := least(120, greatest(20, coalesce(nullif(ik->>'minutes','')::int, 60)));
  ttime := coalesce(ik->>'trainTime','');
  goal := lower(coalesce(ik->>'goal',''));
  phase := case when goal ~ 'recomp' then 'Recomposició' when goal ~ 'perdre greix' then 'Definició' when goal ~ 'guanyar múscul' then 'Volum net' else 'Manteniment' end;
  adj := case phase when 'Definició' then -0.20 when 'Recomposició' then -0.10 when 'Volum net' then 0.10 else 0 end;
  adj_min := case phase when 'Definició' then -0.10 else adj end;
  pk := case phase when 'Definició' then 2.0 when 'Recomposició' then 2.0 when 'Volum net' then 1.8 else 1.6 end;

  -- despesa
  bmr := 10*kg + 6.25*cm - 5*ag + case when sx='d' then -161 else 5 end;
  neat := bmr*pal;
  ex := days * (mins/60.0) * 3.5 * kg / 7;
  tdee := neat + ex;

  -- macros
  p := round(kref*pk);
  cmin := round(3*kref);
  gmin := greatest(round(0.6*kref), 0);
  kcal := round(tdee*(1+adj)/10)*10;
  g := round(kcal*0.25/9);
  c := round((kcal - p*4 - g*9)/4);
  if c < cmin then
    g := greatest(gmin, round(kcal*0.20/9), round((kcal - p*4 - cmin*4)/9));
    c := round((kcal - p*4 - g*9)/4);
  end if;
  while c < cmin and adj < adj_min loop
    adj := adj + 0.01;
    kcal := round(tdee*(1+adj)/10)*10;
    c := round((kcal - p*4 - g*9)/4);
  end loop;
  if c < cmin then flags := flags || ('Hidrats per sota de 3 g/kg (' || round(c/kref,1) || ' g/kg): revisa el dèficit'); end if;

  -- àpats
  nm := coalesce(nullif(ik->>'meals','')::int, 4);
  nmx := least(5, greatest(3, nm));
  if nm <> nmx then flags := flags || ('Prefereix ' || nm || ' àpats al dia: la pauta en té ' || nmx); end if;

  foods := '{
    "pa":{"n":"Pa integral","k":250,"c":43,"g":3.3,"p":9,"eq":"carb","ref":"Pa integral","mn":40,"mx":200},
    "arros":{"n":"Arròs","k":355,"c":78,"g":0.6,"p":7,"eq":"carb","ref":"Arròs","mn":40,"mx":160},
    "civada":{"n":"Farina de civada","k":375,"c":60,"g":7,"p":13,"eq":"carb","ref":"Civada (+ P + G)","mn":30,"mx":120},
    "pernil":{"n":"Pernil cuit","k":110,"c":1.5,"g":3,"p":19,"eq":"prot","ref":"Pernil cuit","mn":50,"mx":150},
    "pollastre":{"n":"Pollastre","k":110,"c":0,"g":1.5,"p":23,"eq":"prot","ref":"Pollastre","mn":80,"mx":250},
    "whey":{"n":"Whey protein","k":390,"c":6,"g":6,"p":78,"eq":"prot","ref":"Proteïna en pols","mn":15,"mx":40},
    "poma":{"n":"Poma","k":52,"c":12,"g":0.2,"p":0.3,"eq":"fruit","ref":"Poma"},
    "verdura":{"n":"Verdura o amanida","k":25,"c":4,"g":0.2,"p":1.5}
  }'::jsonb;

  -- quin àpat va abans i després d'entrenar (segons l'hora triada a la valoració)
  prepost := case
    when ttime ~* 'mat' then 'matí' when ttime ~* 'migdia' then 'migdia'
    when ttime ~* 'tarda|vespre' then 'tarda' else '' end;

  -- cs/ps = part dels hidrats/proteïna del dia; oil = l'àpat porta oli
  spec := case nmx
    when 3 then jsonb_build_array(
      jsonb_build_object('n','Esmorzar','cs',0.30,'ps',0.30,'carb','pa','prot','pernil','oil',true,'fx',jsonb_build_array(jsonb_build_object('k','poma','g',150))),
      jsonb_build_object('n','Dinar','cs',0.40,'ps',0.35,'carb','arros','prot','pollastre','oil',true,'fx',jsonb_build_array(jsonb_build_object('k','verdura','g',200))),
      jsonb_build_object('n','Sopar','cs',0.30,'ps',0.35,'carb','arros','prot','pollastre','oil',true,'fx',jsonb_build_array(jsonb_build_object('k','verdura','g',200))))
    when 5 then jsonb_build_array(
      jsonb_build_object('n','Esmorzar','cs',0.20,'ps',0.20,'carb','pa','prot','pernil','oil',true,'fx','[]'::jsonb),
      jsonb_build_object('n','Segon esmorzar','cs',0.10,'ps',0.15,'carb',null,'prot','whey','oil',false,'fx',jsonb_build_array(jsonb_build_object('k','poma','g',150))),
      jsonb_build_object('n','Dinar','cs',0.30,'ps',0.25,'carb','arros','prot','pollastre','oil',true,'fx',jsonb_build_array(jsonb_build_object('k','verdura','g',200))),
      jsonb_build_object('n','Berenar','cs',0.20,'ps',0.15,'carb','civada','prot','whey','oil',false,'fx',jsonb_build_array(jsonb_build_object('k','poma','g',150))),
      jsonb_build_object('n','Sopar','cs',0.20,'ps',0.25,'carb','arros','prot','pollastre','oil',true,'fx',jsonb_build_array(jsonb_build_object('k','verdura','g',200))))
    else jsonb_build_array(
      jsonb_build_object('n','Esmorzar','cs',0.25,'ps',0.25,'carb','pa','prot','pernil','oil',true,'fx',jsonb_build_array(jsonb_build_object('k','poma','g',150))),
      jsonb_build_object('n','Dinar','cs',0.30,'ps',0.30,'carb','arros','prot','pollastre','oil',true,'fx',jsonb_build_array(jsonb_build_object('k','verdura','g',200))),
      jsonb_build_object('n','Berenar','cs',0.20,'ps',0.20,'carb','civada','prot','whey','oil',false,'fx',jsonb_build_array(jsonb_build_object('k','poma','g',150))),
      jsonb_build_object('n','Sopar','cs',0.25,'ps',0.25,'carb','arros','prot','pollastre','oil',true,'fx',jsonb_build_array(jsonb_build_object('k','verdura','g',200))))
  end;

  -- 1a passada: grams d'hidrats i proteïna per àpat (iteratiu: cada font aporta una mica de l'altre macro)
  for i in 0 .. jsonb_array_length(spec)-1 loop
    m := spec->i;
    cm_ := c * (m->>'cs')::numeric; pm_ := p * (m->>'ps')::numeric;
    fc := 0; fp := 0; fg := 0;
    for fx in select * from jsonb_array_elements(m->'fx') loop
      fc := fc + (foods->(fx->>'k')->>'c')::numeric * (fx->>'g')::numeric/100;
      fp := fp + (foods->(fx->>'k')->>'p')::numeric * (fx->>'g')::numeric/100;
      fg := fg + (foods->(fx->>'k')->>'g')::numeric * (fx->>'g')::numeric/100;
    end loop;
    cf := case when m->>'carb' is null then null else foods->(m->>'carb') end;
    pf := foods->(m->>'prot');
    gc := 0; gp := 0;
    for it in 1..6 loop
      if cf is not null then
        gc := (cm_ - fc - gp*(pf->>'c')::numeric/100) / (cf->>'c')::numeric * 100;
        gc := least((cf->>'mx')::numeric, greatest((cf->>'mn')::numeric, gc));
      end if;
      gp := (pm_ - fp - case when cf is null then 0 else gc*(cf->>'p')::numeric/100 end) / (pf->>'p')::numeric * 100;
      gp := least((pf->>'mx')::numeric, greatest((pf->>'mn')::numeric, gp));
    end loop;
    gc := case when cf is null then 0 else 5*round(gc/5) end;
    gp := 5*round(gp/5);
    tot_impl_g := tot_impl_g + fg + case when cf is null then 0 else gc*(cf->>'g')::numeric/100 end + gp*(pf->>'g')::numeric/100;
    if (m->>'oil')::boolean then oilm := oilm + 1; end if;
    grams := grams || jsonb_build_array(jsonb_build_object('gc',gc,'gp',gp));
  end loop;

  -- 2a passada: oli per arribar al greix del dia, repartit entre els àpats que en porten
  gleft := greatest(0, g - tot_impl_g);
  oil := greatest(5, round(gleft / greatest(oilm,1)));

  for i in 0 .. jsonb_array_length(spec)-1 loop
    m := spec->i;
    cf := case when m->>'carb' is null then null else foods->(m->>'carb') end;
    pf := foods->(m->>'prot');
    gc := (grams->i->>'gc')::numeric; gp := (grams->i->>'gp')::numeric;
    items := '[]'::jsonb; mk := 0; mc := 0; mg := 0; mp := 0;
    if cf is not null then
      items := items || jsonb_build_array(jsonb_build_object('name',cf->>'n','g',gc,'eq',cf->>'eq','ref',cf->>'ref'));
      mk := mk + (cf->>'k')::numeric*gc/100; mc := mc + (cf->>'c')::numeric*gc/100; mg := mg + (cf->>'g')::numeric*gc/100; mp := mp + (cf->>'p')::numeric*gc/100;
    end if;
    items := items || jsonb_build_array(jsonb_build_object('name',pf->>'n','g',gp,'eq',pf->>'eq','ref',pf->>'ref'));
    mk := mk + (pf->>'k')::numeric*gp/100; mc := mc + (pf->>'c')::numeric*gp/100; mg := mg + (pf->>'g')::numeric*gp/100; mp := mp + (pf->>'p')::numeric*gp/100;
    if (m->>'oil')::boolean then
      items := items || jsonb_build_array(jsonb_build_object('name','Oli d''oliva','g',oil,'eq','fat','ref','Oli d''oliva'));
      mk := mk + 9*oil; mg := mg + oil;
    end if;
    for fx in select * from jsonb_array_elements(m->'fx') loop
      items := items || jsonb_build_array(case when fx->>'k'='verdura'
        then jsonb_build_object('name',foods->'verdura'->>'n','g',(fx->>'g')::numeric,'hint','Qualsevol hortalissa, mateix pes')
        else jsonb_build_object('name',foods->(fx->>'k')->>'n','g',(fx->>'g')::numeric,'eq',foods->(fx->>'k')->>'eq','ref',foods->(fx->>'k')->>'ref') end);
      mk := mk + (foods->(fx->>'k')->>'k')::numeric*(fx->>'g')::numeric/100; mc := mc + (foods->(fx->>'k')->>'c')::numeric*(fx->>'g')::numeric/100;
      mg := mg + (foods->(fx->>'k')->>'g')::numeric*(fx->>'g')::numeric/100; mp := mp + (foods->(fx->>'k')->>'p')::numeric*(fx->>'g')::numeric/100;
    end loop;
    meals := meals || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'name', m->>'n',
      'note', case
        when prepost='matí' and m->>'n'='Esmorzar' then 'abans o després d''entrenar'
        when prepost='migdia' and m->>'n'='Dinar' then 'després d''entrenar'
        when prepost='tarda' and m->>'n'='Berenar' then 'abans d''entrenar (1,5-3 h)'
        when prepost='tarda' and m->>'n'='Sopar' then 'després d''entrenar'
        when prepost='tarda' and nmx=3 and m->>'n'='Dinar' then 'abans d''entrenar'
        else null end,
      'kcal',round(mk),'c',round(mc),'g',round(mg),'p',round(mp),'items',items)));
    tk := tk + mk; tc := tc + mc; tg := tg + mg; tp := tp + mp;
  end loop;

  -- avisos
  if coalesce(trim(ik->>'allergies'),'') !~* '^(|cap|no|ninguna|ninguno|res)$' then flags := flags || ('Al·lèrgies: ' || left(ik->>'allergies',60) || ' → revisa la pauta'); end if;
  if coalesce(trim(ik->>'dislikes'),'') !~* '^(|cap|no|res|ninguna|ninguno)$' then flags := flags || ('No menja: ' || left(ik->>'dislikes',60) || ' → revisa la pauta'); end if;

  fromd := (now() at time zone 'Europe/Madrid')::date;
  doc := jsonb_build_object('from',fromd,'title',phase||' · inici','phase',phase,'source','Pauta de l''entrenador · s''ajusta cada setmana',
    'provisional',true,'auto',true,'autoVersion',2,'weightKg',kg,
    'targets',jsonb_build_object('kcal',round(tk/10)*10,'p',round(tp),'c',round(tc),'g',round(tg)),
    'meals',meals,
    'calc',jsonb_build_object('sex',sx,'age',ag,'cm',cm,'kg',kg,'pal',pal,'days',days,'minutes',mins,
      'bmr',round(bmr),'neat',round(neat),'exercise',round(ex),'tdee',round(tdee),'adj',adj,'kref',kref,
      'pPerKg',round(tp/kref,1),'cPerKg',round(tc/kref,1),'gPerKg',round(tg/kref,1)),
    'supplements',jsonb_build_array(
      jsonb_build_object('name','Whey protein','txt','Substituïble per qualsevol proteïna de la taula d''equivalències'),
      jsonb_build_object('name','Creatina','txt','3-5 g cada dia, a qualsevol hora'),
      jsonb_build_object('name','Omega-3','txt','Opcional si menges peix blau menys de 2 cops per setmana')),
    'tips',jsonb_build_array(
      'Kcal = despesa estimada (metabolisme basal × activitat del dia + entrenament) ' ||
        case when adj < 0 then '−' || round(-adj*100) || ' %' when adj > 0 then '+' || round(adj*100) || ' %' else 'sense ajust' end ||
        ' (' || lower(phase) || '). S''ajusten cada setmana segons la mitjana del pes',
      case phase when 'Definició' then 'Objectiu: baixar entre un 0,5 i un 1 % del pes per setmana'
                 when 'Volum net' then 'Objectiu: pujar entre un 0,25 i un 0,5 % del pes per setmana'
                 else 'Objectiu: pes estable (±0,25 % per setmana) mentre la força puja' end,
      'Proteïna repartida en tots els àpats; més hidrats a l''àpat d''abans i de després d''entrenar',
      'Pesa''t cada dia en dejú: es controla la mitjana setmanal del pes',
      '1 àpat lliure a la setmana (orientatiu 1.000-1.200 kcal)',
      'Pesos en cru; l''oli sempre es pesa i es compta',
      'Beu 3-4 L d''aigua al dia'),
    'updatedAt',now());
  insert into public.docs(user_id,col,id,data) values (client,'nutrition','pauta-'||fromd,doc)
  on conflict (user_id,col,id) do update set data=excluded.data, deleted=false;
  return jsonb_build_object('ok',true,'kcal',round(tk),'p',round(tp),'c',round(tc),'g',round(tg),'flags',to_jsonb(flags),
    'target',jsonb_build_object('kcal',kcal,'p',p,'c',c,'g',g,'tdee',round(tdee),'adj',adj));
end $$;
