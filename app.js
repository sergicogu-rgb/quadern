/* NEXTUM · lògica de l'app (abans dins index.html; separat el 2026-11-10 perquè la CSP no hagi de permetre scripts integrats) */
const MUSCLES=["Pit","Esquena","Espatlles","Bíceps","Tríceps","Quàdriceps","Isquiotibials","Glutis","Bessons","Abdominals","Avantbraç","Altres"];
const VIEWS=["avui","pes","progres","setmana","any","nutricio","informes","clients","resum","rutines","pauta","fitxa","valoracio","cos","guia"];
const ALIAS={registre:"avui",historial:"setmana"};
const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const LS={get(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const pad=n=>String(n).padStart(2,"0");
const isoOf=d=>d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate());
const todayISO=()=>isoOf(new Date());
const dt=iso=>new Date(iso+"T12:00:00");
const fdate=(iso,o)=>dt(iso).toLocaleDateString("ca-ES",o||{weekday:"short",day:"numeric",month:"short"});
const num=v=>{if(v===""||v==null)return null;const n=parseFloat(String(v).replace(",","."));return isFinite(n)?n:null};
const fn=(n,d=1)=>n==null||n===""?"–":Number(n).toLocaleString("ca-ES",{maximumFractionDigits:d});
const fin=v=>v===""||v==null?"":Number(v).toLocaleString("ca-ES",{maximumFractionDigits:2,useGrouping:false});
const e1rm=s=>(s.kg&&s.reps)?s.kg*(1+(s.reps+(s.rir||0))/30):0;
const weekStart=iso=>{const d=dt(iso);d.setDate(d.getDate()-((d.getDay()+6)%7));return isoOf(d)};
const addDays=(iso,n)=>{const d=dt(iso);d.setDate(d.getDate()+n);return isoOf(d)};
const fmtClock=sec=>{sec=Math.max(0,Math.floor(sec));const h=Math.floor(sec/3600);return (h?h+":":"")+pad(Math.floor(sec%3600/60))+":"+pad(sec%60)};
const fmtRest=sec=>{sec=Math.max(0,Math.ceil(sec));return Math.floor(sec/60)+":"+pad(sec%60)};
const fmtDur=sec=>{const m=Math.round(sec/60),h=Math.floor(m/60);return h?`${h} h ${m%60} min`:`${m} min`};
const effective=s=>s.rir==null||s.rir<=4;
const splitName=n=>{const p=String(n||"").split(" · ");return p.length>1?{tag:p[0],title:p.slice(1).join(" · ")}:{tag:"",title:n||"Sessió"}};

let db=null, cur="avui", chart=null, wchart=null, dirty=false, lastSaved=null, confirmDel=null, weekCursor=weekStart(todayISO()), sheetKind=null, progEx=null, showAll=false;
const S={exercises:[],sessions:[],templates:[],reports:[],bodyweight:[],targets:[],nutrition:[],kcallog:[],intake:[],programs:[],checkins:[],body:[]};
const ready={exercises:false,sessions:false,templates:false,reports:false,bodyweight:false,targets:false,nutrition:false,kcallog:false,intake:false,programs:false,checkins:false,body:false};
const newDraft=()=>({id:null,date:todayISO(),templateId:"",name:"",items:[],notes:"",cur:0});
let draft=LS.get("draft",null)||newDraft();
/* Esborrany de la sessió: es desa al mòbil i també al núvol (drafts/current) perquè no es perdi si es tanca l'app */
let draftT=null, draftBusy=false, draftAgain=false, draftPending=false;
const withTimeout=(p,ms)=>Promise.race([p,new Promise((_,r)=>setTimeout(()=>r(new Error("sense connexió")),ms))]);
function saveDraft(){ draft.savedAt=Date.now(); LS.set("draft",draft); if(draft.startedAt||draft.id){ clearTimeout(draftT); draftT=setTimeout(pushDraft,1200); } }
async function pushDraft(){
  clearTimeout(draftT); if(CV()) return; if(!db) {draftPending=true;return}
  if(draftBusy){draftAgain=true;return} draftBusy=true; draftAgain=false;
  const live=(draft.startedAt||draft.id)?draft:null;
  try{ await withTimeout(db.collection("drafts").doc("current").set({json:live?JSON.stringify(live):"",savedAt:draft.savedAt||Date.now()}),10000); draftPending=false }
  catch(e){ draftPending=true }
  draftBusy=false; if(draftAgain) pushDraft();
}
async function restoreDraft(){
  if(CV()) return;
  try{
    const s=await withTimeout(db.collection("drafts").doc("current").get(),8000); if(!s.exists) return;
    const r=s.data()||{}; const rAt=r.savedAt||0, lAt=draft.savedAt||0;
    if(r.json){ if(!(draft.startedAt||draft.id)||rAt>lAt){ draft=JSON.parse(r.json); draft.savedAt=rAt; LS.set("draft",draft); render(); toast("Sessió en curs recuperada"); if(draft.startedAt) wake(); } }
    else if((draft.startedAt||draft.id)&&lAt&&rAt>lAt){ draft=newDraft(); LS.set("draft",draft); render(); }
    else if((draft.startedAt||draft.id)&&rAt<lAt) pushDraft();
  }catch(e){}
}
/* Cua de desades: si no hi ha connexió, la sessió i el pes queden al mòbil i es pugen sols quan torna la connexió */
let pend=LS.get("pend",[]), flushing=false;
function queueWrite(col,id,data){ if(CV()&&col!=="drafts"){toast("Això només ho pot registrar el client");return} if(CV()) return; pend=pend.filter(w=>!(w.col===col&&w.id===id)); pend.push({col,id,data}); LS.set("pend",pend); mergePend(col); }
function mergePend(col){ if(!S[col]) return; pend.filter(w=>w.col===col).forEach(w=>{const i=S[col].findIndex(d=>d.id===w.id); const v={id:w.id,...w.data}; if(i>=0) S[col][i]=v; else S[col].push(v)}) }
async function flushPend(){
  if(!db||flushing||!pend.length){renderPend();return} flushing=true;
  for(const w of [...pend]){ try{ await withTimeout(db.collection(w.col).doc(w.id).set(w.data),12000); pend=pend.filter(x=>x!==w&&!(x.col===w.col&&x.id===w.id&&x.data===w.data)); LS.set("pend",pend) }catch(e){ break } }
  flushing=false; renderPend();
}
function renderPend(){
  const n=window.QStore?window.QStore.pendingCount():pend.filter(w=>w.col!=="drafts").length, el=$("#pend"); if(!el) return;
  el.innerHTML=n?`<div class="note" style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-top:10px"><span>⏳ ${n} registre${n>1?"s":""} desat${n>1?"s":""} al mòbil, pendent${n>1?"s":""} de pujar. Es pujaran sols quan tinguis connexió.</span><button id="pend-retry" style="padding:7px 12px;flex-shrink:0">Reintentar</button></div>`:"";
}
document.addEventListener("click",e=>{if(e.target.closest("#pend-retry")){ if(window.QStore) window.QStore.sync().then(renderPend); else flushPend() }});
if(window.QStore) window.QStore.on("_out",renderPend);
window.addEventListener("online",()=>{flushPend(); if(draftPending) pushDraft()});
document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="hidden"){ if(draft.startedAt||draft.id) pushDraft() } else { flushPend(); if(draftPending) pushDraft() } });
window.addEventListener("pagehide",()=>{ if(draft.startedAt||draft.id) pushDraft() });
setInterval(()=>{ if(pend.length) flushPend(); else if(draftPending&&(draft.startedAt||draft.id)) pushDraft() },45000);
const inWorkout=()=>!!(draft.startedAt||draft.id);

const exById=id=>S.exercises.find(e=>e.id===id);
const tplsSorted=()=>(typeof draftHidden==="function"&&draftHidden())?[]:[...S.templates].sort((a,b)=>(a.order||0)-(b.order||0));
const sessionsSorted=()=>[...S.sessions].sort((a,b)=>(b.date||"").localeCompare(a.date||"")||(b.updatedAt||"").localeCompare(a.updatedAt||""));
function historyFor(exId,excludeId,n){const out=[];for(const s of sessionsSorted()){if(s.id===excludeId)continue;const it=(s.items||[]).find(i=>i.exId===exId&&i.sets&&i.sets.length);if(it){out.push({id:s.id,date:s.date,sets:it.sets,note:it.note||""});if(out.length>=n)break}}return out}
const lastFor=(exId,excludeId)=>historyFor(exId,excludeId,1)[0]||null;
/* Notes per exercici (2026-12-13): la nota de les 2 últimes vegades que es va fer l'exercici i la resposta de l'entrenador */
function lastNoteFor(exId,excludeId){let k=0;for(const s of sessionsSorted()){if(s.id===excludeId)continue;const it=(s.items||[]).find(i=>i.exId===exId);if(!it)continue;
  if((it.note||"").trim()) return {sid:s.id,date:s.date,text:it.note.trim()}; if(++k>=2) break}return null}
function exNoteHTML(exId,excludeId){const ln=lastNoteFor(exId,excludeId), ex=exById(exId)||{}, cn=ex.coachNote&&(ex.coachNote.text||"").trim()?ex.coachNote:null;
  const rep=cn&&(!ln||!cn.sid||cn.sid===ln.sid)?cn:null; if(!ln&&!rep) return "";
  return `<div class="exnote-prev">${ln?`<div><span class="lbl">${esc(fdate(ln.date,{day:"numeric",month:"short"}))} vas apuntar</span><p>${esc(ln.text)}</p></div>`:""}${rep?`<div class="coach"><span class="lbl">💬 Resposta de l'entrenador</span><p>${esc(rep.text)}</p></div>`:""}</div>`}

const r05=x=>Math.round(x*4)/4;
/* Manuelles del gimnàs: d'1 en 1 kg fins a 10 i, a partir de 10, de 2,5 en 2,5 (12,5, 15, 17,5...). */
const dbStep=(kg,dir)=>{const x=Math.max(0,+kg||0),e=1e-6;
  if(dir>0) return x<10-e?Math.floor(x+e)+1:Math.floor(x/2.5+e)*2.5+2.5;
  if(x<=10+e) return Math.max(0,Math.ceil(x-e)-1); const y=Math.ceil(x/2.5-e)*2.5-2.5; return y<10?10:y};
const kgStep=(c,kg,dir)=>c.db?dbStep(kg,dir):Math.max(0,r05(kg+dir*(c.inc||2.5)));
/* Tipus de càrrega: "db" manuelles; "maq" politja o màquina de plaques (s'hi pot afegir la manuella d'1 kg i el disc de 2,5);
   "disc" barra o màquina de discs (només el pas inc). */
const MAQ_RE=/politja|polea|m[àa]quina|peck deck|panatta|jal[óo]|leg curl|leg extension|adductor|abductor/i;
const exKit=ex=>{const n=ex&&ex.name||""; if(ex&&/^(db|maq|disc|fixa|mobil|creuada|selectiva|hip)$/.test(ex.kit||"")) return ex.kit;
  /* Sense tipus desat: es dedueix pel nom amb l'equipament del gimnàs (tots els clients hi entrenen) */
  if(/manuel|mancuern|dumbbell/i.test(n)) return "db";
  if(/disc|barra|multipower|pes mort|llastra|panatta|hack|premsa|pendular|pit recolzat|press inclinat a m/i.test(n)) return "disc";
  if(/hip thrust/i.test(n)&&/m[àa]quina/i.test(n)) return "hip";
  if(/creua|crossover/i.test(n)&&/politj|polea/i.test(n)) return "creuada";
  if(/jal[óo]|rem assegut a politja|gironda/i.test(n)) return "fixa";
  if(/politj|polea/i.test(n)) return "mobil";
  return MAQ_RE.test(n)||/femoral|extensi[óo] de q|talons/i.test(n)?"selectiva":"disc"};
const ADDS=[1,2.5,3.5];
/* Politges del gimnàs amb les etiquetes exactes (usuari, 2026-12-29):
   fixa (jaló): 4,5 · 11 · 18 · 25 · 32 · 39…, s'hi poden afegir fins a 2 pesos de 2,3 kg i la manuella d'1 kg;
   mòbil (laterals, braç): 2,3 · 4,5 · 6,8 · 9 · 11,3 · 13,5…; creuament: 1,1 · 3,4 · 5,7 · 7,9 · 10,2 · 12,5 · 14,7… */
const STACKS={
  fixa:{lab:k=>k<=0?4.5:Math.round(4.536+6.804*k), adds:[1,2.3,3.3,4.6,5.6]},
  mobil:{lab:k=>Math.round(2.25*(k+1)*10)/10, adds:[1]},
  creuada:{lab:k=>Math.round((1.134+2.268*k)*10)/10, adds:[1]},
  /* Màquines selectives de plaques: 4,5 · 9 · 14 · 18 · 23 · 27 · 32… fins a 108; hip thrust: 27 · 36 · 45… fins a 189 */
  selectiva:{lab:k=>k<=0?4.5:Math.round(4.5*(k+1)), adds:[1,2.5,3.5], max:108},
  hip:{lab:k=>9*(k+3), adds:[1,2.5,3.5], max:189}};
const STACK_NAMES={selectiva:"Màquina selectiva: 4,5 · 9 · 14 · 18 · 23… fins a 108",hip:"Hip thrust: 27 · 36 · 45 · 54… fins a 189",fixa:"Politja fixa (jaló): 4,5 · 11 · 18 · 25…",mobil:"Politja mòbil: 2,3 · 4,5 · 6,8 · 9…",creuada:"Creuament de politges: 1,1 · 3,4 · 5,7…"};
const r1=x=>Math.round(x*10)/10;
/* Tots els pesos reals d'una columna (placa + afegits), ordenats, fins a 300 kg. */
const stackVals=st=>{if(st._v) return st._v; const o=[];
  const top=st.max||300;
  for(let k=0;k<80;k++){const p=st.lab(k), nx=st.lab(k+1); if(p>top+0.01) break; o.push({kg:p,add:0}); st.adds.forEach(a=>{if(p+a<nx-0.05||p>=top-0.01) o.push({kg:r1(p+a),add:a})})}
  st._v=o.sort((x,y)=>x.kg-y.kg); return st._v};
/* Interpreta un pes apuntat (encara que no porti l'afegit marcat): la placa de sota i l'afegit més proper. */
const stackPos=(st,kg)=>{const v=stackVals(st); let b=0,bd=1e9; v.forEach((x,i)=>{const d=Math.abs(x.kg-kg); if(d<bd-1e-9){bd=d;b=i}}); return b};
const addTxt=a=>a===1?"la manuella d'1 kg":a===2.5?"el disc de 2,5 kg":a===3.5?"el disc de 2,5 i la manuella d'1 kg":
  a===2.3?"un pes de 2,3 kg":a===3.3?"un pes de 2,3 kg i la manuella d'1 kg":a===4.6?"els dos pesos de 2,3 kg":a===5.6?"els dos pesos de 2,3 kg i la manuella d'1 kg":"";
/* Pujada real més petita: placa + 1 → placa + 2,5 → placa + 3,5 → placa següent (en màquines); manuella següent; o +inc. */
/* Placa següent: si ja l'has fet servir mai, el número exacte de l'etiqueta (p. ex. 86, no 85,5); si no, el pas arrodonit. */
const knownKgs=exId=>{const o=new Set();(S.sessions||[]).forEach(s=>(s.items||[]).forEach(it=>{if(it.exId===exId)(it.sets||[]).forEach(x=>{if(x.kg!=null&&!x.add)o.add(+x.kg)})}));return [...o]};
function nextPlate(c,P,exId,dir){const d=dir||1, st=(c.inc||2.5)*d, t=P+st, lo=Math.min(P+st*0.6,P+st*1.4), hi=Math.max(P+st*0.6,P+st*1.4);
  const k=exId?knownKgs(exId).filter(v=>v>lo&&v<hi).sort((x,y)=>Math.abs(x-t)-Math.abs(y-t))[0]:null;
  return Math.max(0,k!=null?k:(Math.abs(st)>=4?Math.round(t):Math.round(t*10)/10))}
function upStep(c,kg,add,exId){
  if(c.db) return {kg:dbStep(kg,1),add:0};
  if(c.kit!=="maq") return {kg:r05(kg+(c.inc||2.5)),add:0};
  if(c.stack){const v=stackVals(c.stack), n=v[Math.min(v.length-1,stackPos(c.stack,kg)+1)]; return {kg:n.kg,add:n.add}}
  const a=add||0, P=Math.round((kg-a)*100)/100, nx=ADDS.find(v=>v>a+0.01&&v<(c.inc||2.5)-0.05);
  return nx!=null?{kg:Math.round((P+nx)*100)/100,add:nx}:{kg:nextPlate(c,P,exId),add:0};
}
function downStep(c,kg,exId){
  if(c.db) return dbStep(kg,-1);
  if(c.stack){const v=stackVals(c.stack), p=stackPos(c.stack,kg); return v[Math.max(0,p-1)].kg}
  if(c.kit==="maq") return nextPlate(c,kg,exId,-1);
  return Math.max(0,r05(kg-(c.inc||2.5)))}
/* Reps objectiu en pujar: les que mantenen la mateixa força estimada (Epley), dins del rang. */
const repsAfterUp=(kg,reps,kg2,r)=>{const e=kg*(1+reps/30), n=Math.floor((e/kg2-1)*30+1e-6); return Math.min(r.max,Math.max(r.min,n))};
const exCfg=ex=>{const min=ex&&ex.repMin!=null?ex.repMin:8,max=ex&&ex.repMax!=null?ex.repMax:12;
  const inc=ex&&ex.inc!=null?ex.inc:(/manuel/i.test(ex&&ex.name||"")?2:2.5);
  const ranges=ex&&Array.isArray(ex.ranges)&&ex.ranges.length?ex.ranges:null;
  const k0=exKit(ex), stack=STACKS[k0]||null, kit=stack?"maq":k0, db=kit==="db";
  return {min,max,inc,db,kit,k0,stack,ranges,rng:j=>ranges?(ranges[j]||ranges[ranges.length-1]):{min,max}}};
const rngStr=(c,sep)=>c.ranges?c.ranges.map(r=>r.min+"–"+r.max).join(sep||" · "):c.min+"–"+c.max;
/* Doble progressió: totes les sèries al màxim del rang → puja el mínim real; si no, +1 rep a una sola sèrie
   (la primera que no ha arribat al màxim). Sempre hi ha una millora petita i assumible.
   Si l'entrenador ha deixat un pla per a l'exercici basat en l'última sessió, aquest pla mana. */
const MAXUPS=99;
/* Alinea l'última sessió amb el format actual de l'exercici (usuari, 2026-12-31): si la 1a sèrie és la pesada
   (rang més baix que les altres), la sèrie més pesada de l'última vegada passa a ser la 1a i la resta van darrere
   en el mateix ordre; si ara hi ha més sèries que abans, les noves copien l'anterior. */
const topSet=c=>!!(c.ranges&&c.ranges.length>1&&c.ranges[0].max<c.ranges[1].max);
function alignSets(c,sets,n){
  let s=sets.slice();
  if(topSet(c)){let t=-1; s.forEach((x,j)=>{if(x&&x.kg!=null&&(t<0||x.kg>s[t].kg+0.01)) t=j});
    if(t>0) s=[s[t],...s.filter((_,j)=>j!==t)]}
  s=s.slice(0,n);
  for(let j=s.length;j<n;j++){const p=s[j-1]; if(p&&p.kg!=null) s.push({kg:p.kg,reps:p.reps,rir:p.rir,...(p.add?{add:p.add}:{})})}
  return s}
function suggest(exId,excludeId,noUp){
  const c=exCfg(exById(exId)); const a0=lastFor(exId,excludeId); if(!a0||!a0.sets.length) return null;
  const n=c.ranges?c.ranges.length:a0.sets.length;
  const a={...a0,sets:alignSets(c,a0.sets,n)};
  /* Cada sèrie va pel seu compte (usuari, 2026-12-29): la que arriba al màxim del rang puja el mínim real la vegada
     següent; les altres continuen buscant +1 rep (només una). */
  const isMax=j=>{const x=a.sets[j]; return !!x&&x.kg!=null&&x.reps!=null&&x.reps>=c.rng(j).max};
  const ups=noUp?[]:Array.from({length:n},(_,j)=>j).filter(isMax);
  const live=Array.from({length:n},(_,j)=>j).filter(j=>a.sets[j]&&a.sets[j].kg!=null);
  let kind=noUp?"hold":ups.length&&ups.length>=live.length?"up":ups.length?"mix":"reps";
  /* Encallat: 2 sessions seguides sense millorar (força estimada de totes les sèries) → micropujada: el pes real
     següent més petit amb les reps que equivalen al que ja fas, perquè l'objectiu continuï sent millorar. */
  if(kind==="reps"&&!noUp){const h=historyFor(exId,excludeId,3);
    const sc=x=>x.sets.slice(0,n).reduce((t,y)=>t+(y.kg!=null&&y.reps!=null?y.kg*(1+y.reps/30):0),0);
    if(h.length===3&&h.every(x=>x.sets.every(y=>y.kg!=null))&&sc(h[0])<=sc(h[1])*1.005&&sc(h[1])<=sc(h[2])*1.005) kind="micro"}
  if(kind==="micro"){const sets=Array.from({length:n},(_,j)=>{const x=a.sets[j],r=c.rng(j);
      if(!x||x.kg==null) return {kg:null,reps:r.min};
      const u=upStep(c,x.kg,x.add,exId); return {kg:u.kg,add:u.add,reps:repsAfterUp(x.kg,x.reps||r.min,u.kg,r),up:true}});
    return {sets,kind,fj:-1}}
  const below=j=>{const x=a.sets[j]; return !!x&&x.kg!=null&&x.reps!=null&&x.reps<c.rng(j).min};
  const fj=kind==="reps"||kind==="mix"?a.sets.findIndex((x,j)=>j<n&&x&&x.kg!=null&&!below(j)&&(x.reps||0)<c.rng(j).max):-1;
  const rawReps=(kg,reps,kg2)=>Math.floor((kg*(1+reps/30)/kg2-1)*30+1e-6);
  const sets=Array.from({length:n},(_,j)=>{const x=a.sets[j],r=c.rng(j);
    if(!x||x.kg==null) return {kg:null,reps:r.min};
    /* Va passar del màxim (p. ex. 14 reps en un 8-12): puja fins al pes real on les reps equivalents tornen a cabre al rang */
    if(ups.includes(j)){let u=upStep(c,x.kg,x.add,exId);
      for(let g=0;g<40&&rawReps(x.kg,x.reps||r.max,u.kg)>r.max;g++){const u2=upStep(c,u.kg,u.add,exId); if(!(u2.kg>u.kg)) break; u=u2}
      return {kg:u.kg,add:u.add,reps:repsAfterUp(x.kg,x.reps||r.max,u.kg,r),up:true}}
    /* Per sota del mínim (rangs canviats o mal dia): baixa fins al pes real amb què les reps equivalents arriben al mínim */
    /* Si una altra sèrie amb el mateix pes o més ja va arribar al mínim, ha estat un mal moment: es manté el pes i es busca el mínim */
    const held=a.sets.some((y,k)=>k!==j&&y&&y.kg!=null&&y.kg>=x.kg-0.01&&y.reps>=c.rng(k).min);
    if(below(j)&&kind!=="hold"&&!held){let w=x.kg;
      for(let g=0;g<40&&rawReps(x.kg,x.reps,w)<r.min;g++){const w2=downStep(c,w,exId); if(!(w2<w)) break; w=w2}
      return {kg:w,reps:r.min,down:true}}
    const keep=x.add?{add:x.add}:{};
    if(kind==="hold") return {kg:x.kg,...keep,reps:Math.min(r.max,Math.max(r.min,x.reps||r.min))};
    return {kg:x.kg,...keep,reps:Math.min(r.max,Math.max(r.min,(x.reps||0)+(j===fj?1:0)))};});
  /* Si una sèrie baixa de pes per tornar al rang, les de darrere no la poden passar: es queden al seu pes amb les reps equivalents */
  for(let j=1;j<n;j++){const p=sets[j-1],s=sets[j],x=a.sets[j],r=c.rng(j);
    if(!(j===1&&topSet(c))&&p&&p.down&&s&&s.kg!=null&&p.kg!=null&&s.kg>p.kg+0.01&&x&&x.kg!=null){
      sets[j]={kg:p.kg,reps:Math.min(r.max,Math.max(r.min,rawReps(x.kg,x.reps||r.min,p.kg)+(j===fj?1:0))),down:true}}}
  /* La sèrie pesada mai pot quedar per sota de les altres: si alguna la passa, la pesada puja a aquell pes */
  if(topSet(c)&&sets[0]&&sets[0].kg!=null&&a.sets[0]){const t=a.sets[0],r=c.rng(0);
    const mb=Math.max(...sets.slice(1).map(s=>s&&s.kg!=null?s.kg:-1));
    if(mb>sets[0].kg+0.01) sets[0]={kg:mb,reps:Math.min(r.max,Math.max(r.min,rawReps(t.kg,t.reps||r.min,mb)))}}
  /* A les columnes conegudes, qualsevol pes antic que no hi encaixi (p. ex. 121 a l'hip thrust) passa al valor real més proper */
  if(c.stack) sets.forEach(s=>{if(s.kg==null) return; const v=stackVals(c.stack)[stackPos(c.stack,s.kg)]; s.kg=v.kg; if(v.add) s.add=v.add; else delete s.add});
  return {sets,kind,fj,ups};
}
function coachTarget(exId,excludeId){
  const t=S.targets.find(x=>x.id===exId); if(!t||!Array.isArray(t.sets)) return null;
  const a=lastFor(exId,excludeId);
  return (a?t.basedOn===a.id:t.basedOn==="none")?t:null;
}
function planSession(exIds,excludeId){
  const out={}, cands=[];
  exIds.forEach((id,k)=>{
    const t=coachTarget(id,excludeId); if(t){out[id]={sets:t.sets,src:"coach",note:t.note||""};return}
    const g=suggest(id,excludeId); if(!g){out[id]=null;return}
    out[id]={sets:g.sets,src:"rule",kind:g.kind,fj:g.fj,ups:g.ups||[]}; if(g.kind==="up") cands.push({id,k});
  });
  cands.slice(MAXUPS).forEach(c=>{const g=suggest(c.id,excludeId,true);out[c.id]={sets:g.sets,src:"rule",kind:"hold"}});
  return out;
}
function planDir(id,p,excludeId){
  if(!p||!p.sets) return "";
  const a=lastFor(id,excludeId); if(!a) return "";
  let up=false,dn=false; p.sets.forEach((x,j)=>{const y=a.sets[j]; if(!y||x.kg==null||y.kg==null) return; if(x.kg>y.kg+0.01) up=true; if(x.kg<y.kg-0.01) dn=true});
  return dn?"down":up?"up":"same";
}
function setsFromPlan(p,id){
  if(p&&p.sets&&p.sets.length) return p.sets.map(x=>({kg:x.kg??"",reps:x.reps??"",rir:2,done:false,t:true,...(x.add&&x.kg!=null?{add:x.add,pk:x.kg}:{})}));
  const c=exCfg(exById(id)); return Array.from({length:c.ranges?c.ranges.length:3},(_,j)=>({kg:"",reps:"",rir:2,done:false,t:true}));
}
const newSetsFor=id=>setsFromPlan(planSession([id],draft.id)[id],id);
const bestE1=sets=>Math.max(0,...(sets||[]).map(e1rm));
const setStr=s=>`${fn(s.kg,2)}×${s.reps??"–"}`;
/* Recambra en paraules (2026-11-27): «2 a la recambra» en lloc de «@2» */
const recStr=sets=>{const r=[...new Set((sets||[]).map(x=>x.rir).filter(Boolean))].sort((a,b)=>a-b); return !r.length?"":` · ${r.length>1?r[0]+"-"+r[r.length-1]:r[0]} a la recambra`};
const vol=sets=>(sets||[]).reduce((a,z)=>a+(z.kg||0)*(z.reps||0),0);

function setStatus(msg){ $("#status").innerHTML=msg?`<div class="note">${esc(msg)}</div>`:""; }
let toastT; function toast(m){const t=$("#toast");t.textContent=m;t.hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>t.hidden=true,2400)}

/* ---------- RUTES I RENDER ---------- */
function route(){
  let h=location.hash.slice(1); h=ALIAS[h]||h; h=VIEWS.includes(h)?h:"avui"; cur=allowView(h); renderTabs();
  VIEWS.forEach(v=>{$("#v-"+v).hidden=v!==cur});
  const tabV=(groupOf(cur)||[cur])[0];
  document.querySelectorAll(".tabs a").forEach(a=>{ if(a.dataset.v===tabV) a.setAttribute("aria-current","page"); else a.removeAttribute("aria-current"); });
  closeSheet(); render(); window.scrollTo(0,0);
}
window.addEventListener("hashchange",route);
function render(){
  const a=document.activeElement;
  if(a&&$("#v-"+cur).contains(a)&&/INPUT|TEXTAREA|SELECT/.test(a.tagName)){dirty=true;return}
  dirty=false;
  renderTop();
  const wo=cur==="avui"&&inWorkout()&&!lastSaved;
  const firstIntake=(cur==="fitxa"||cur==="valoracio")&&typeof intakeDoc==="function"&&IS_CLIENT()&&!intakeDoc()||cur==="valoracio"&&IS_CLIENT();
  $("#tabs").hidden=wo||firstIntake; $("#wobar").hidden=!wo;
  ({avui:renderAvui,pes:renderPes,progres:renderProgres,setmana:renderSetmana,any:renderAny,nutricio:renderNutricio,informes:renderInformes,clients:renderClients,resum:renderResum,rutines:renderRutines,pauta:renderPauta,fitxa:renderFitxa,valoracio:renderValoracio,cos:renderCos,guia:renderGuia})[cur]();
  tick();
}
document.querySelector("main").addEventListener("focusout",()=>setTimeout(()=>{ if(dirty&&!$("#v-"+cur).contains(document.activeElement)) render(); },0));
const dayLabel=()=>new Date().toLocaleDateString("ca-ES",{weekday:"long",day:"numeric",month:"long"});
function renderTop(){
  const t=$("#top");
  if(CV()){t.innerHTML=cvTop();return}
  if(cur==="avui"&&inWorkout()&&!lastSaved){
    const n=draft.items.length, i=Math.min(draft.cur||0,Math.max(0,n-1));
    t.innerHTML=`<div class="wotop">${draft.id?`<span class="lbl" style="text-align:left">Editant<br>${esc(fdate(draft.date))}</span>`:`<span class="clock"><span class="dot"></span><span id="clk">${fmtClock((Date.now()-Date.parse(draft.startedAt))/1000)}</span></span>`}
      <button class="pos" id="t-list" aria-label="Llista d'exercicis">${n?i+1:0} / ${n}</button>
      <button class="fin ${draft.id?"primary":""}" id="t-fin">${draft.id?"Desar":"Finalitzar"}</button></div>`;
  } else {
    t.innerHTML=`<span class="brand">${window.NX_LOGO||"NEXTUM"} <i>coached by ${(window.QStore||{}).aiOn?"ELION":"Sergi"}</i></span><span style="display:flex;align-items:center;gap:2px">${IS_COACH()?(()=>{const n=typeof naPending==="function"?naPending().length:0; return `<button class="plain" id="t-clients" aria-label="Clients${n?", "+n+" valoracions noves":""}" style="font-size:15px;font-weight:700;padding:4px 8px;color:var(--accent);position:relative">Clients${n?`<span style="position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--bad);color:#fff;font-size:11px;line-height:18px;text-align:center">${n}</span>`:""}</button>`})():""}<button class="plain" id="t-acc" aria-label="Compte i dades" style="font-size:20px;padding:4px 8px">⚙︎</button></span>`;
  }
}
$("#top").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
  if(b.id==="t-list") openSheet("list"); else if(b.id==="t-fin") openSheet("finish"); else if(b.id==="t-acc") openSheet("acc"); else if(b.id==="t-clients") location.hash="clients"; else if(b.id==="cv-back"){QStore.viewSelf(); location.hash="clients"}});
const liveBanner=()=>draft.startedAt&&!draft.id?`<a href="#avui" class="live" style="text-decoration:none;color:var(--fg)"><span><span class="dot"></span>Sessió en curs · <b class="num" id="clk2">${fmtClock((Date.now()-Date.parse(draft.startedAt))/1000)}</b></span><span class="lbl" style="color:var(--accent)">Tornar ›</span></a>`:"";

/* ---------- INICI ---------- */
/* Calendari fix: 4 sessions per setmana (Dl, Dt, Dj, Dv); cada dia pautat té la seva rutina
   (1a, 2a, 3a, 4a en l'ordre de les rutines). Una sessió no feta NO es passa a la setmana següent. */
const PLAN_DAYS=[0,1,3,4];
function tplForDate(d,tpls){const k=PLAN_DAYS.indexOf((dt(d).getDay()+6)%7); return k<0||!tpls.length?null:tpls[k%tpls.length]}
/* Setmana en curs (2026-11-27, VSCOMA_07): rutines previstes (les dels dies pautats) i fetes, per marcar-les
   i, si avui toca una rutina ja feta perquè s'ha canviat l'ordre, proposar la primera pendent. */
function weekRoutines(tpls){
  const ws=weekStart(todayISO()), we=addDays(ws,6);
  const done=new Set(S.sessions.filter(s=>s.date>=ws&&s.date<=we).map(s=>s.templateId).filter(Boolean));
  const due=[]; PLAN_DAYS.forEach(i=>{const t=tplForDate(addDays(ws,i),tpls); if(t&&!due.includes(t)) due.push(t)});
  return {done,due,pending:due.filter(t=>!done.has(t.id))};
}
function nextTemplate(tpls,recover){
  if(!tpls.length) return null;
  const today=todayISO();
  if(!S.sessions.some(s=>s.date===today)){
    const t=tplForDate(today,tpls);
    if(t){ const w=weekRoutines(tpls); return w.done.has(t.id)&&w.pending.length?w.pending[0]:t }
    if(recover){ // dia no pautat ("Entrenar igualment"): recupera una rutina d'aquesta mateixa setmana encara no feta
    const ws=weekStart(today), we=addDays(ws,6), done=new Set(S.sessions.filter(s=>s.date>=ws&&s.date<=we).map(s=>s.templateId));
    for(let k=0;k<7;k++){const d=addDays(ws,k); if(d>=today) break; const m=tplForDate(d,tpls); if(m&&!done.has(m.id)) return m}}
  }
  for(let k=1;k<=7;k++){const t=tplForDate(addDays(today,k),tpls); if(t) return t}
  return tpls[0];
}
function loadTemplate(tp){
  draft.templateId=tp.id; draft.name=tp.name; draft.date=todayISO(); draft.cur=0;
  const pl=planSession(tp.exIds||[],null); draft.items=(tp.exIds||[]).map(id=>({exId:id,sets:setsFromPlan(pl[id],id)}));
}
function autoLoad(){
  if(inWorkout()||draft.manual||draft.touched) return;
  if(!ready.templates||!ready.sessions||!ready.targets) return;
  const n=nextTemplate(tplsSorted()); if(!n) return;
  const sig=JSON.stringify([n.id,planSession(n.exIds||[],null)]);
  if(draft.sig===sig&&draft.items.length&&draft.date===todayISO()) return;
  draft.sig=sig; loadTemplate(n); saveDraft();
}
/* ---------- DIA DE DESCANS ---------- */
function isRestDay(d){const x=weekAgenda(weekStart(d)).find(y=>y.d===d); return !!x&&!x.sess.length&&!x.tpl}
function nextTrainDay(d){for(let k=1;k<=14;k++){const n=addDays(d,k), x=weekAgenda(weekStart(n)).find(y=>y.d===n); if(x&&x.tpl) return n} return null}
const restKey=d=>"q_rest_"+d;
function restDone(d){try{return JSON.parse(localStorage.getItem(restKey(d))||"[]")}catch(e){return []}}
function restCard(d){
  const done=restDone(d), P=typeof activePauta==="function"?activePauta():null, prot=P&&P.targets&&P.targets.p;
  const goals=[["steps","🚶","10.000 passes","Camina, puja escales, mou-te"],["water","💧","Aigua","2-3 litres al llarg del dia"],
    ["food","🥩","Proteïna",prot?`${fn(prot,0)} g, com un dia d'entrenament`:"Segueix la pauta també avui"],["sleep","😴","Dormir","7-9 hores per recuperar"]];
  const nx=nextTrainDay(d);
  return `<section class="rest-day" aria-label="Dia de descans">
    <div class="rd-top"><span class="rd-moon" aria-hidden="true">🌙</span><div><span class="lbl">Dia de descans</span><h2>Avui toca <em>recuperar</em></h2></div></div>
    <p class="rd-txt">El múscul es construeix mentre descanses. Avui no hi ha entrenament: mou-te, menja bé i dorm.</p>
    <div class="rd-goals">${goals.map(([k,ico,t,sub])=>{const ok=done.includes(k);return `<button type="button" class="rdg ${ok?"ok":""}" data-rest="${k}" aria-pressed="${ok}"><span class="rdi">${ok?"✓":ico}</span><b>${t}</b><small>${sub}</small></button>`}).join("")}</div>
    <div class="rd-foot"><span class="sub">${nx?`Pròxim entrenament: <b>${esc(fdate(nx,{weekday:"long",day:"numeric"}))}</b>`:""}</span><button type="button" class="plain" id="rd-train">Entrenar igualment</button></div>
  </section>`;
}
function renderAvui(){
  if(lastSaved) return renderSummary();
  if(inWorkout()) return renderWorkout();
  const el=$("#v-avui"); autoLoad();
  const today=todayISO(), tpls=tplsSorted(), tp=tpls.find(t=>t.id===draft.templateId);
  const doneToday=S.sessions.filter(s=>s.date===today);
  let h=`<div class="hello"><span class="lbl">${esc(dayLabel())}${doneToday.length?" · propera sessió":""}</span><h1>${typeof greetHTML==="function"?greetHTML():(doneToday.length?"Propera sessió":"Avui toca")}</h1></div><div class="stack">${typeof avuiTop==="function"?avuiTop():""}${typeof naBanner==="function"?naBanner():""}${typeof evoCard==="function"?evoCard():""}${typeof planBanner==="function"?planBanner():""}`;
  doneToday.forEach(s=>{h+=`<div class="done-banner"><span class="ok">✓</span><div><b>${esc(s.name)}</b><div class="sub">Feta avui${s.durationSec?" · "+fmtDur(s.durationSec):""} · ${fn(vol((s.items||[]).flatMap(i=>i.sets))/1000,1)} t</div></div><button data-share-s="${esc(s.id)}" style="margin-left:auto;flex-shrink:0">📤 Story</button></div>`});
  const rest=!doneToday.length&&tpls.length&&!(draft.manual&&draft.date===today)&&isRestDay(today);
  if(!ready.templates&&!tpls.length) h+=`<div class="empty"><b>Carregant…</b>Un moment, s'estan llegint les teves rutines.</div>`;
  else if(rest) h+=restCard(today);
  else if(!tpls.length) h+=`<div class="empty"><b>Encara no tens rutines</b>El teu entrenador te les està preparant. Quan hi siguin, aquí veuràs la que et toca cada dia.</div>`;
  else if(!tp||!draft.items.length) h+=`<div class="empty"><b>Carregant la rutina…</b></div>`;
  else{
    const {tag,title}=splitName(tp.name); const plan=planSession(draft.items.map(x=>x.exId),null);
    const lastT=sessionsSorted().find(s=>s.templateId===tp.id&&s.durationSec);
    h+=`<div class="hero">
      <div class="hero-top">${tag?`<span class="tag">${esc(tag)}</span>`:""}<span class="lbl">${draft.items.length} exercicis${lastT?" · ~"+fmtDur(lastT.durationSec):""}</span></div>
      <h2>${esc(title)}</h2>
      <ol class="plist">${draft.items.map((it,k)=>{const ex=exById(it.exId)||{name:"Exercici"};const p=plan[it.exId];const d=planDir(it.exId,p,null);
        return `<li><span class="k">${k+1}</span><span class="txt"><span class="nm">${esc(ex.name)}</span><span class="tg num">${p?p.sets.map(x=>fn(x.kg,2)+"×"+x.reps).join(" · "):"primera vegada"}</span></span><span class="bd ${d}">${d==="up"?"↑":d==="down"?"↓":d==="same"?"=":"·"}</span></li>`}).join("")}</ol>
      <button class="go" id="h-start">▶ Començar</button></div>`;
  }
  if(tpls.length>1){ const w=weekRoutines(tpls), nd=w.due.filter(t=>w.done.has(t.id)).length, tg=t=>splitName(t.name).tag||t.name;
    const st=!w.due.length?"":w.pending.length?`Aquesta setmana: ${nd} de ${w.due.length} fetes · ${w.pending.length===1?"queda la":"queden"} <b>${w.pending.map(t=>esc(tg(t))).join(", ")}</b>`:`Aquesta setmana: <b>${nd} de ${w.due.length} fetes</b> · setmana completa 💪`;
    h+=`<div class="wkr"><span class="lbl">${rest?"Rutines":"Canviar rutina"}</span>${st?`<div class="wkr-st">${st}</div>`:""}<div class="chips" style="margin-top:8px">${tpls.map(t=>{const dn=w.done.has(t.id), pd=!dn&&w.pending.includes(t);
      return `<button data-tpl="${esc(t.id)}" class="${[t.id===draft.templateId&&!rest?"on":"",dn?"done":"",pd?"todo":""].join(" ").trim()}"${dn?` aria-label="${esc(tg(t))}, feta aquesta setmana"`:""}>${dn?"✓ ":""}${esc(tg(t))}</button>`}).join("")}</div></div>`; }
  h+=(typeof guideCard==="function"?guideCard():"")+(typeof checkinCard==="function"?checkinCard():"")+weightQuick()+(typeof habitsCard==="function"?habitsCard():"")+miniWeek()+`</div>`;
  el.innerHTML=h;
}
function weightQuick(){
  const list=bwData(), today=todayISO(), t=list.find(x=>x.date===today), last=list[list.length-1];
  if(t) return `<div class="card quick"><div><span class="lbl">Pes d'avui</span><div class="val">${fn(t.kg,2)}<small> kg</small></div></div><a href="#pes" class="lbl" style="color:var(--accent);text-decoration:none">Veure evolució ›</a></div>`;
  return `<div class="card stack"><span class="lbl">Pes d'avui · en dejú</span><div class="row" style="align-items:center">
    <div class="step" style="flex:2 1 180px"><button data-bw="-0.1" aria-label="Menys">−</button><input id="q-kg" inputmode="decimal" value="${last?fin(last.kg):""}" placeholder="82,5"><button data-bw="0.1" aria-label="Més">+</button></div>
    <button class="primary" id="q-save" style="flex:1 1 100px;height:50px">Desar</button></div></div>`;
}
function miniWeek(){
  const ws=weekStart(todayISO()), days=weekAgenda(ws), today=todayISO();
  return `<div class="card"><div class="mini">${days.map(x=>{const st=x.sess.length?"done":x.tpl?"plan":x.planned&&x.d<today?"miss":"none";
    return `<a href="#setmana" class="${x.d===today?"today":""}"><span class="w">${WD[x.i]}</span><span class="d">${dt(x.d).getDate()}</span><i class="${st}"></i></a>`}).join("")}</div></div>`;
}
$("#v-avui").addEventListener("click",async e=>{
  const b=e.target.closest("button"); if(!b) return;
  if(b.closest(".wo")) return woClick(e,b);
  if(b.dataset.rest){ const d=todayISO(), l=restDone(d), k=b.dataset.rest; const n=l.includes(k)?l.filter(x=>x!==k):[...l,k];
    try{localStorage.setItem(restKey(d),JSON.stringify(n))}catch(err){} render(); return }
  if(b.id==="rd-train"){ const n=nextTemplate(tplsSorted(),true); if(n){ loadTemplate(n); draft.manual=true; draft.touched=false; saveDraft(); render(); } return }
  if(b.id==="h-start"){ draft.startedAt=new Date().toISOString(); draft.cur=0; draft.date=todayISO(); saveDraft(); unlockAudio(); wake(); render(); window.scrollTo(0,0); return }
  if(b.dataset.tpl){ const tp=S.templates.find(t=>t.id===b.dataset.tpl); if(tp){ loadTemplate(tp); draft.manual=true; draft.touched=false; saveDraft(); render(); } return }
  if(b.dataset.bw){ const i=$("#q-kg"); const v=(num(i.value)??num(i.placeholder)??0)+ +b.dataset.bw; i.value=fin(Math.round(v*10)/10); return }
  if(b.id==="q-save"){ await saveBW(todayISO(),num($("#q-kg").value),b); return }
  if(b.id==="s-close"){ lastSaved=null; render(); window.scrollTo(0,0); return }
  if(b.id==="s-share"&&typeof shareSession==="function"){ b.disabled=true; await shareSession(lastSaved); b.disabled=false; return }
});
$("#v-avui").addEventListener("input",e=>{ if(e.target.closest(".wo")) woInput(e) });

/* ---------- MODE SESSIÓ ---------- */
const rirTarget=()=>{const p=typeof planDoc==="function"?planDoc():null; const m=/RIR\s*([\d–-]+)/.exec((p&&p.rir)||""); return m?m[1]:""};
function exState(it){const n=it.sets.length,d=it.sets.filter(s=>s.done).length;return n&&d===n?"done":d?"part":""}
function renderWorkout(){
  const el=$("#v-avui"); const n=draft.items.length;
  if(!n){ el.innerHTML=`<div class="wo stack"><div class="empty"><b>Sessió sense exercicis</b>Obre la llista (a dalt) per afegir-ne.</div></div>`; $("#wobar").innerHTML=""; return }
  const i=Math.min(Math.max(draft.cur||0,0),n-1); draft.cur=i;
  const plan=planSession(draft.items.map(x=>x.exId),draft.id);
  const it=draft.items[i], ex=exById(it.exId)||{name:it.name||"Exercici",muscle:"Altres"}, c=exCfg(ex), pp=plan[it.exId], prev=lastFor(it.exId,draft.id), d=planDir(it.exId,pp,draft.id);
  const why=!pp?"":pp.src==="coach"?`<b>Pla de l'entrenador.</b> ${esc(pp.note||"")}`:pp.kind==="up"?(()=>{const a=(pp.sets.find(x=>x.kg!=null)||{}).add;
      return `<b>↑ Puja el mínim possible: ${c.db?"la manuella següent":c.kit==="maq"?(a?"posa-hi "+addTxt(a):"la placa següent, sense afegits"):"+"+fn(c.inc,2)+" kg"}.</b> Vas arribar al màxim del rang a totes les sèries.`})():pp.kind==="mix"?(()=>{const u=pp.ups.map(j=>j+1), l=u.length>1?u.slice(0,-1).join(", ")+" i "+u[u.length-1]:u[0];
      return `<b>↑ ${u.length>1?"Les sèries "+l+" pugen":"La sèrie "+l+" puja"} el mínim possible</b>, perquè vas arribar al màxim del rang.${pp.fj!=null&&pp.fj>=0?" A la sèrie "+(pp.fj+1)+", busca +1 rep.":""} La resta, igual que l'últim dia.`})():pp.kind==="micro"?(()=>{const a=(pp.sets.find(x=>x.kg!=null)||{}).add;
      return `<b>↗ Micropujada.</b> Fa 2 sessions que no millores: avui una mica més de pes (${c.db?"la manuella següent":c.kit==="maq"?(a?addTxt(a):"la placa següent"):"+"+fn(c.inc,2)+" kg"}) amb les reps que toquen per a aquest pes.`})():pp.kind==="hold"?`<b>Mantén la càrrega.</b> Repeteix el que vas fer.`:`<b>Mateixa càrrega.</b> Avui busca +1 rep${pp.fj!=null&&pp.fj>=0?" a la sèrie "+(pp.fj+1):""}; la resta, igual que l'últim dia.`;
  const dnS=pp&&pp.src==="rule"?pp.sets.map((s,j)=>s.down?j+1:0).filter(Boolean):[];
  const why2=why+(dnS.length?` <b>${dnS.length>1?"Les sèries "+dnS.join(" i ")+" baixen":"La sèrie "+dnS[0]+" baixa"} una mica</b> per tornar dins del rang de reps.`:"");
  let h=`<div class="wo stack">
   <div class="seg">${draft.items.map((x,k)=>`<button data-act="go" data-k="${k}" class="${k===i?"cur":exState(x)}" aria-label="Exercici ${k+1}"></button>`).join("")}</div>
   ${ex.photo?`<button class="photo has" data-act="photo" aria-label="Foto de ${esc(ex.name)}"><img src="${esc(ex.photo)}" alt=""></button>`:stockPhoto(ex)||`<button class="photo small" data-act="photo">＋ Afegeix una foto de la màquina</button>`}
   <div class="exhead"><div><span class="lbl">Exercici ${i+1} de ${n}</span><h2>${esc(ex.name)}</h2><span class="chip">${esc(ex.muscle||"")}</span></div><button class="plain" data-act="opts" aria-label="Opcions de l'exercici" style="font-size:22px;line-height:1">⋯</button></div>
   ${why2?`<div class="why ${d==="up"?"upg":d==="down"?"dn":""}">${why2}</div>`:""}
   <div class="last">${prev?`Última vegada · ${esc(fdate(prev.date,{day:"numeric",month:"short"}))}: <b class="num">${prev.sets.map(setStr).join(" · ")}</b>${esc(recStr(prev.sets))}`:(pp?"Primera vegada que el registres.":`<b>Primera vegada.</b> Tria un pes amb què puguis fer ${c.rng(0).min}–${c.rng(0).max} repeticions deixant-ne ${rirTarget()||"2-3"} a la recambra. La propera vegada l'app et proposarà la càrrega.`)}</div>
   <div class="sets"><div class="sethead"><span>Sèrie</span><span>kg</span><span>Reps</span><span></span></div>
   ${it.sets.map((s,j)=>{const r=c.rng(j);return `<div class="setrow ${s.done?"done":""}" data-s="${j}">
      <div class="sn"><b>${j+1}</b><small>${r.min}–${r.max}</small><button data-act="rir" class="${s.rir===0?"on":""}" aria-label="Repeticions que et quedaven a la recambra: toca per canviar-les">Rec. ${s.rir===0?"0 · fallo":(s.rir??2)}</button></div>
      <div class="step"><button data-act="dec" data-f="kg" aria-label="Menys kg">−</button><input id="kg-${i}-${j}" class="${s.t?"t":""}" data-f="kg" inputmode="decimal" value="${fin(s.kg)}" placeholder="kg" aria-label="kg sèrie ${j+1}"><button data-act="inc" data-f="kg" aria-label="Més kg">+</button></div>
      <div class="step"><button data-act="dec" data-f="reps" aria-label="Menys reps">−</button><input id="reps-${i}-${j}" class="${s.t?"t":""}" data-f="reps" inputmode="numeric" value="${fin(s.reps)}" placeholder="reps" aria-label="Reps sèrie ${j+1}"><button data-act="inc" data-f="reps" aria-label="Més reps">+</button></div>
      <button class="chk" data-act="chk" aria-label="Sèrie ${j+1} feta">✓</button>${(()=>{if(s.done||num(s.kg)==null) return ""; let a=s.add&&num(s.kg)===s.pk?s.add:0;
        if(c.stack){const v=stackVals(c.stack)[stackPos(c.stack,num(s.kg))]; a=Math.abs(v.kg-num(s.kg))<0.25?v.add:0}
        return a?`<div class="addh">Placa de ${fn(Math.round((num(s.kg)-a)*10)/10,1)} kg + ${addTxt(a)}</div>`:""})()}${s.done?cmpHTML(it.exId,j,s,lastChk&&lastChk.i===i&&lastChk.j===j):""}</div>`}).join("")}
   </div>
   <div class="row"><button class="ghost" data-act="addset">+ Sèrie</button>${it.sets.length>1?`<button class="ghost" data-act="rmset">− Treure l'última</button>`:""}</div>
   ${exNoteHTML(it.exId,draft.id)}
   <label class="f exnote"><span class="lbl">Nota de l'exercici</span><textarea data-note="1" rows="2" maxlength="500" placeholder="Ajustos de la màquina, molèsties, com t'has sentit…">${esc(it.note||"")}</textarea></label>
   <p class="sub" style="font-size:13px">${it.sets.some(s=>s.t&&s.kg!==""&&s.kg!=null)?"Els números en blau són l'objectiu. Ajusta'ls amb − i + si cal, i t":"T"}oca ✓ en acabar cada sèrie. <b>Rec.</b> = repeticions que et quedaven a la recambra (toca-ho per apuntar-ho)${rirTarget()?` (objectiu: ${esc(rirTarget())})`:""}.</p>
  </div>`;
  el.innerHTML=h;
  const all=exState(it)==="done", lastEx=i===n-1;
  $("#wobar").innerHTML=`<div class="in"><button data-act="prev" aria-label="Exercici anterior" ${i===0?"disabled":""}>‹</button>
    <button class="main ${all?"ready":"primary"}" data-act="${lastEx?"finish":"next"}">${lastEx?"■ Finalitzar sessió":"Següent exercici ›"}</button></div>`;
}
let lastChk=null;
function cmpHTML(exId,j,s,fresh){
  const kg=num(s.kg), reps=num(s.reps); if(kg==null||reps==null) return "";
  const prevAll=S.sessions.filter(o=>o.id!==draft.id).flatMap(o=>(o.items||[]).filter(i=>i.exId===exId).flatMap(i=>i.sets));
  const e=e1rm({kg,reps,rir:num(s.rir)||0}), best=prevAll.length?bestE1(prevAll):0;
  const a=lastFor(exId,draft.id), p=a&&a.sets[j];
  let txt="", cls="";
  if(!p) txt="Primera vegada";
  else{
    const dk=Math.round((kg-(p.kg||0))*100)/100, dr=reps-(p.reps||0), rmin=exCfg(exById(exId)).rng(j).min;
    if(Math.abs(dk)<0.01){ txt=dr>0?`+${dr} rep${dr>1?"s":""} vs l'última`:dr<0?`${dr} rep${dr<-1?"s":""} vs l'última`:"Igual que l'última"; cls=dr>0?"up":dr<0?"down":""; }
    else if(dk>0){ txt=`+${fn(dk,2)} kg · ${reps} reps (última ${fn(p.kg,2)}×${p.reps})`+(reps<rmin?" · per sota del rang":""); cls=reps>=rmin?"up":"down"; }
    else { txt=`${fn(dk,2)} kg · ${reps} reps (última ${fn(p.kg,2)}×${p.reps})`; const pe=e1rm(p); cls=e>pe+0.05?"up":e<pe-0.05?"down":""; }
  }
  const pr=best&&e>best+0.05;
  return `<div class="cmp ${pr?"up":cls} ${fresh?"pop":""}">${pr?'<span class="pr">🏆 RÈCORD</span>':cls==="up"?"↑":cls==="down"?"↓":"="} ${esc(txt)}</div>`;
}
function woInput(e){
  const t=e.target; if(t.dataset.note){ const it=draft.items[draft.cur]; if(it){ it.note=t.value; draft.touched=true; saveDraft(); } return }
  const row=t.closest(".setrow"); if(!row||!t.dataset.f) return;
  const s=draft.items[draft.cur].sets[+row.dataset.s]; s[t.dataset.f]=num(t.value)??""; s.t=false; t.classList.remove("t"); draft.touched=true; saveDraft();
}
async function woClick(e,b){
  const act=b.dataset.act; const it=draft.items[draft.cur]; const row=b.closest(".setrow"); const j=row?+row.dataset.s:-1; const c=exCfg(exById(it&&it.exId));
  switch(act){
    case "go": draft.cur=+b.dataset.k; break;
    case "inc": case "dec":{ const s=it.sets[j], f=b.dataset.f, step=f==="kg"?(c.inc||2.5):1;
      let v=num(s[f]); if(v==null){ v=f==="kg"?(num(it.sets[j-1]&&it.sets[j-1].kg)||0):c.rng(j).min; } else v=f==="kg"&&c.db?dbStep(v,act==="inc"?1:-1):f==="kg"&&c.stack?(()=>{const sv=stackVals(c.stack), p=stackPos(c.stack,v); return sv[Math.max(0,Math.min(sv.length-1,p+(act==="inc"?1:-1)))].kg})():f==="kg"&&c.kit==="maq"?nextPlate(c,v,it.exId,act==="inc"?1:-1):v+(act==="inc"?step:-step);
      s[f]=f==="kg"?Math.max(0,c.kit==="maq"?Math.round(v*100)/100:r05(v)):Math.max(0,Math.round(v)); s.t=false; draft.touched=true; break }
    case "rir":{ const s=it.sets[j]; s.rir=((s.rir||0)+1)%5; break }
    case "chk":{ const s=it.sets[j]; unlockAudio();
      if(!s.done&&(num(s.kg)==null||num(s.reps)==null)){toast("Posa kg i reps abans de marcar");return}
      s.done=!s.done; s.t=false; draft.touched=true; lastChk=s.done?{i:draft.cur,j}:null;
      if(s.done){ const last=draft.cur===draft.items.length-1&&it.sets.every(x=>x.done); if(!last) startRest(c.rng(j).max<=5?150:restDefault(),it.sets.every(x=>x.done)); }
      break }
    case "addset":{ const l=it.sets[it.sets.length-1]||{}; it.sets.push({kg:l.kg??"",reps:l.reps??"",rir:l.rir??2,done:false,t:true}); break }
    case "rmset": it.sets.pop(); break;
    case "photo":{ const ex=exById(it.exId); if(!ex) return; photoTarget=ex.id;
      if(ex.photo){$("#lb-img").src=ex.photo;$("#lb-name").textContent=ex.name;$("#lb").hidden=false} else $("#photo-in").click(); return }
    case "opts": openSheet("opts"); return;
    default: return;
  }
  saveDraft(); render();
}
$("#wobar").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
  if(b.dataset.act==="prev"&&draft.cur>0) draft.cur--;
  else if(b.dataset.act==="next") draft.cur++;
  else if(b.dataset.act==="finish"){openSheet("finish");return}
  saveDraft(); render(); window.scrollTo(0,0);});

/* descans */
const restDefault=()=>LS.get("rest",120);
/* Alarma de final de descans (2026-11-27, VSCOMA_07): compte enrere 3-2-1, alarma de ~2 s, vibració,
   pantalla verda fins que es toca (màx. 15 s), avís en tornar a l'app si ha acabat en segon pla (fins a 5 min)
   i notificació si l'app és en segon pla i hi ha permís. restBeeped = moment en què ha sonat (o false). */
const soundOn=()=>LS.get("restSound",true);
/* Alarma des del servidor (2026-12-01, CLIENTS_06): amb el mòbil bloquejat l'app s'atura; el servidor envia
   una notificació push quan acaba el descans (rest_alarm_set). Si l'app és oberta en acabar, es cancel·la. */
const pushOk=()=>{try{return "Notification" in window&&Notification.permission==="granted"&&window.QStore&&QStore.rpc&&navigator.onLine!==false}catch(e){return false}};
function restSrv(){ if(!pushOk()||!draft.restEnd)return; const s=Math.round((draft.restEnd-Date.now())/1000); if(s<5)return;
  QStore.rpc("rest_alarm_set",{secs:Math.min(s,900),nxt:draft.restNext||"set"}).catch(()=>{}) }
function restSrvOff(){ if(pushOk()) QStore.rpc("rest_alarm_cancel").catch(()=>{}) }
function startRest(sec,nextEx){ draft.restEnd=Date.now()+sec*1000; draft.restBeeped=false; draft.restNext=nextEx?"ex":"set"; draft.restCd=0; saveDraft(); restSrv(); }
function endRest(){ if(draft.restEnd&&!draft.restBeeped) restSrvOff(); draft.restEnd=null; draft.restBeeped=false; saveDraft(); tick(); }
$("#rest").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
  if(b.dataset.r==="snd"){ LS.set("restSound",!soundOn()); if(soundOn()){unlockAudio();cdBeep()} tick(); return }
  if(b.dataset.r==="add"){draft.restEnd=Math.max(Date.now(),draft.restEnd||0)+15000;draft.restBeeped=false;draft.restCd=0;saveDraft();restSrv();tick();return}
  endRest();});
$("#restgo").addEventListener("click",()=>{unlockAudio();endRest()});
let actx=null;
function unlockAudio(){try{if(!actx){const A=window.AudioContext||window.webkitAudioContext;if(A)actx=new A()} if(actx&&actx.state==="suspended")actx.resume()}catch(e){}}
/* so més fort (2026-12-01): ona quadrada a l'alarma i un limitador perquè no distorsioni */
let amaster=null;
function aout(){ if(!amaster){ try{ const c=actx.createDynamicsCompressor(); c.threshold.value=-12; c.knee.value=6; c.ratio.value=12; c.attack.value=.002; c.release.value=.1; c.connect(actx.destination); amaster=c }catch(e){ amaster=actx.destination } } return amaster }
function tone(f,at,dur,vol,type){const os=actx.createOscillator(),g=actx.createGain();os.type=type||"sine";os.frequency.value=f;os.connect(g);g.connect(aout());const t=actx.currentTime+at;g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(vol,t+.02);g.gain.exponentialRampToValueAtTime(.0001,t+dur);os.start(t);os.stop(t+dur+.02)}
function snd(fn){ if(!soundOn())return; try{ if(!actx)unlockAudio(); if(!actx)return; if(actx.state!=="running")actx.resume(); fn() }catch(e){} }
function vib(p){try{navigator.vibrate&&navigator.vibrate(p)}catch(e){}}
function cdBeep(){ snd(()=>tone(660,0,.12,.45,"triangle")); vib(60) }
function alarm(){ snd(()=>[0,.7,1.4].forEach(o=>{tone(660,o,.18,.9,"square");tone(880,o+.2,.18,.9,"square");tone(1175,o+.4,.26,.95,"square")})); vib([400,150,400,150,600]) }
function bgNotify(){try{ if(document.visibilityState!=="hidden"||!("Notification" in window)||Notification.permission!=="granted"||!navigator.serviceWorker) return;
  navigator.serviceWorker.ready.then(r=>r.showNotification("Descans acabat",{body:draft.restNext==="ex"?"Endavant: exercici següent":"Endavant: sèrie següent",tag:"rest",renotify:true,vibrate:[400,150,400],icon:"icon-192.png",data:{url:"./#avui"}})).catch(()=>{}) }catch(e){}}
let wl=null; async function wake(){try{if(navigator.wakeLock&&inWorkout()&&!wl){wl=await navigator.wakeLock.request("screen");wl.addEventListener("release",()=>{wl=null})}}catch(e){}}
function unwake(){try{wl&&wl.release()}catch(e){} wl=null}
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&draft.startedAt)wake()});

/* fulls inferiors */
function openSheet(kind){ sheetKind=kind; drawSheet(); $("#scrim").hidden=false; }
function closeSheet(){ sheetKind=null; $("#scrim").hidden=true; }
function drawSheet(){
  const sh=$("#sheet"); let h=`<span class="grab"></span>`;
  if(sheetKind==="list"){
    h+=`<h3>Exercicis de la sessió</h3><ul class="exlist">${draft.items.map((x,k)=>{const ex=exById(x.exId)||{name:"Exercici"};const st=exState(x);const dn=x.sets.filter(s=>s.done).length;
      return `<li><button data-k="${k}" class="${k===draft.cur?"cur":""}"><span class="big" style="font-size:20px;color:var(--muted)">${k+1}</span><span style="min-width:0;font-weight:600">${esc(ex.name)}</span><span class="st ${st==="done"?"ok":""}">${st==="done"?"✓ Fet":dn+"/"+x.sets.length}</span></button></li>`}).join("")}</ul>
      <details><summary class="lbl" style="cursor:pointer">Afegir un exercici a la sessió</summary><div class="stack" style="margin-top:10px">
        <select id="sh-add"><option value="">Tria un exercici…</option>${MUSCLES.map(m=>{const xs=S.exercises.filter(e=>(e.muscle||"Altres")===m).sort((a,b)=>a.name.localeCompare(b.name));return xs.length?`<optgroup label="${esc(m)}">${xs.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join("")}</optgroup>`:""}).join("")}</select>
        <button id="sh-addbtn">Afegir al final</button>
        ${IS_CLIENT()?"":`<div class="row"><input id="sh-newname" placeholder="O crea'n un de nou"><select id="sh-newmuscle">${MUSCLES.map(m=>`<option>${m}</option>`).join("")}</select></div>
        <button id="sh-newbtn">Crear i afegir</button>`}</div></details>
      <div><span class="lbl">Anar a</span><div class="navlinks" style="margin-top:8px"><a href="#pes">Pes</a><a href="#progres">Progrés</a><a href="#setmana">Setmana</a></div></div>
      <div class="btns"><button id="sh-close">Tancar</button></div>`;
  } else if(sheetKind==="finish"||sheetKind==="discard"){
    const tot=draft.items.reduce((a,x)=>a+x.sets.length,0), dn=draft.items.reduce((a,x)=>a+x.sets.filter(s=>s.done).length,0);
    h+=`<h3>${draft.id?"Desar canvis":"Finalitzar sessió"}</h3>
      <div class="tiles">${draft.id?"":`<div class="tile"><div class="lbl">Temps</div><div class="v" id="clk3">${fmtClock((Date.now()-Date.parse(draft.startedAt))/1000)}</div></div>`}
        <div class="tile"><div class="lbl">Sèries</div><div class="v">${dn}<small> / ${tot}</small></div></div>
        <div class="tile"><div class="lbl">Volum</div><div class="v">${fn(vol(draft.items.flatMap(x=>x.sets.filter(s=>s.done).map(s=>({kg:num(s.kg),reps:num(s.reps)}))))/1000,1)}<small> t</small></div></div></div>
      ${dn<tot?`<div class="note">Hi ha ${tot-dn} sèries sense marcar amb ✓. No es desaran.</div>`:""}
      <label class="f"><span class="lbl">Notes i sensacions</span><textarea id="sh-notes" placeholder="Energia, son, molèsties…">${esc(draft.notes||"")}</textarea></label>
      <div class="btns"><button class="good" id="sh-save">${draft.id?"Desar canvis":"Desar sessió"}</button><button id="sh-close">${draft.id?"Continuar editant":"Continuar entrenant"}</button>
      <button class="danger" id="sh-discard">${sheetKind==="discard"?(draft.id?"Confirma: sortir sense desar":"Confirma: descartar la sessió"):(draft.id?"Sortir sense desar":"Descartar sessió")}</button></div>`;
  } else if(sheetKind==="opts"){
    const it=draft.items[draft.cur], ex=exById(it.exId)||{name:"Exercici"}, c=exCfg(ex);
    if(IS_CLIENT()) h+=`<h3>${esc(ex.name)}</h3><p class="sub">Rangs: ${esc(rngStr(c))}. Els rangs i els exercicis els prepara el teu entrenador.</p>
      <div class="btns">${draft.cur>0?`<button id="sh-up">Moure una posició amunt</button>`:""}<button class="danger" id="sh-rm">Treure de la sessió d'avui</button><button id="sh-close">Tancar</button></div>`;
    else h+=`<h3>${esc(ex.name)}</h3>
      <label class="f"><span class="lbl">Rangs de reps per sèrie</span><input id="sh-rng" value="${esc(rngStr(c,", ").replace(/–/g,"-"))}" placeholder="7-9, 3-5, 7-9"></label>
      <label class="f"><span class="lbl">Tipus de càrrega</span><select id="sh-kit">${[["selectiva",STACK_NAMES.selectiva],["hip",STACK_NAMES.hip],["fixa",STACK_NAMES.fixa],["mobil",STACK_NAMES.mobil],["creuada",STACK_NAMES.creuada],["maq","Altra màquina de plaques (+1 kg i, si hi cap, +2,5 abans de la placa següent)"],["db","Manuelles (d'1 en 1 fins a 10, després de 2,5 en 2,5)"],["disc","Barra o màquina de discs (puja el pas de sota: 2,5 = 1,25 per costat)"]].map(([k,t])=>`<option value="${k}"${c.k0===k?" selected":""}>${t}</option>`).join("")}</select></label>
      <label class="f"><span class="lbl">${c.kit==="maq"?"Pas de la placa de la màquina (kg)":c.kit==="db"?"Pas (no es fa servir amb manuelles)":"Pujada de càrrega (kg)"} · també el pas dels botons − i +</span><input id="sh-inc" inputmode="decimal" value="${fin(c.inc)}"></label>
      <div class="btns"><button class="primary" id="sh-cfg">Desar rangs</button><button id="sh-photo">${ex.photo?"Canviar la foto":"Afegir una foto"}</button>
      ${draft.cur>0?`<button id="sh-up">Moure una posició amunt</button>`:""}<button class="danger" id="sh-rm">Treure de la sessió d'avui</button><button id="sh-close">Tancar</button></div>`;
  }
  else if(sheetKind==="eq") h+=eqSheet();
  else if(coachSheet(sheetKind)!=null) h+=coachSheet(sheetKind);
  else if(sheetKind==="acc"){ const Q=window.QStore;
    h+=`<h3>Compte i dades</h3>${Q?`<p class="sub">${esc(Q.email||"")}<br>${Q.pendingCount()?"⏳ "+Q.pendingCount()+" canvis pendents de pujar":"✓ Tot sincronitzat"}</p>`:""}
      ${Q&&Q.push?`<div id="acc-push" class="sub" style="margin:4px 0 10px">…</div>`:""}
      ${Q&&Q.mfa&&IS_COACH()&&!CV()?`<div id="acc-mfa" class="card stack" style="gap:8px;margin:0 0 10px"><span class="sub">Verificació en dos passos…</span></div>`:""}
      <div class="btns">${Q&&Q.push?`<button id="acc-notif" class="primary" hidden>🔔 Activar notificacions</button>`:""}${Q?`<button id="acc-sync">Sincronitzar ara</button>`:""}<button id="acc-exp">Descarregar còpia de seguretat</button>
      ${Q?`${IS_CLIENT()?"":`<button id="acc-imp">Importar una còpia</button>`}${accExtra()}<button class="danger" id="acc-out">Tancar sessió</button>`:""}<button id="sh-close">Tancar</button></div>
      <p class="sub" style="font-size:13px">La còpia és un fitxer amb totes les teves dades (sessions, rutines, pes i nutrició).</p>`;
  }
  sh.innerHTML=h;
  if(sheetKind==="acc"){ pushUI(); mfaUI(); }
}
/* Verificació en dos passos de l'entrenador (2026-12-01, CLIENTS_06) */
/* l'alta a mig fer es guarda 15 min: en tocar «Afegir a l'app de codis» l'iPhone surt de l'app i, en tornar, pot recarregar-la */
let mfaNew=(()=>{try{const m=JSON.parse(localStorage.getItem("q_mfa_new")||"null");return m&&Date.now()-m.t<9e5?m:null}catch(e){return null}})();
const mfaKeep=m=>{mfaNew=m; try{m?localStorage.setItem("q_mfa_new",JSON.stringify({...m,t:Date.now()})):localStorage.removeItem("q_mfa_new")}catch(e){}};
async function mfaUI(){
  const el=$("#acc-mfa"); if(!el) return;
  if(mfaNew){ el.innerHTML=`<b>🔐 Activar la verificació en dos passos</b>
    <span class="sub">1. Toca el botó per afegir NEXTUM a l'app de codis d'aquest mòbil (o escaneja el QR des d'un altre aparell).</span>
    <a class="go" href="${esc(mfaNew.uri)}" style="display:block;text-align:center;padding:12px;border-radius:14px;background:var(--accent);color:var(--accent-ink);font-weight:700;text-decoration:none">Afegir a l'app de codis</a>
    <img src="${esc(mfaNew.qr)}" alt="Codi QR de la verificació" style="width:180px;height:180px;background:#fff;padding:8px;border-radius:12px;align-self:center">
    <span class="sub" style="font-size:13px">Clau per escriure-la a mà o guardar-la com a còpia: <b style="font-family:ui-monospace,monospace;word-break:break-all;user-select:all">${esc(mfaNew.secret)}</b></span>
    <span class="sub">2. Escriu el codi de 6 xifres que et dona l'app:</span>
    <label class="f"><span class="lbl">Codi</span><input id="mfa-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></label>
    <div class="btns" style="margin:0"><button id="mfa-ok" class="primary">Confirmar</button><button id="mfa-cancel">Ara no</button></div>`; return }
  try{ const st=await QStore.mfa.status();
    el.innerHTML=st==="on"?`<b>🔐 Verificació en dos passos activada</b><span class="sub">Quan entris en un mòbil o navegador nou, l'app et demanarà el codi de 6 xifres. Sense el codi, ningú pot veure les dades dels clients.</span>`
      :`<b>🔐 Verificació en dos passos</b><span class="sub">Protegeix les dades dels clients: a més de la contrasenya, caldrà un codi de 6 xifres de l'app de codis del mòbil. Guarda la clau com a còpia: si perds el mòbil, sense ella no podràs entrar a les dades dels clients.</span><button id="mfa-go" class="primary">Activar</button>`;
  }catch(e){ el.innerHTML=`<span class="sub">No s'ha pogut consultar la verificació en dos passos (cal connexió).</span>` }
}
async function pushUI(){
  const P=window.QStore&&window.QStore.push, el=$("#acc-push"), b=$("#acc-notif"); if(!P||!el) return;
  const st=await P.state();
  const txt={on:"🔔 Notificacions activades en aquest mòbil.",off:"Activa les notificacions per rebre el pla del dia i l'informe del diumenge.",
    denied:"Les notificacions estan bloquejades. Activa-les a Ajustos → Notificacions → NEXTUM.",
    install:"Per rebre notificacions, obre NEXTUM des de la icona de la pantalla d'inici.",unsupported:"Aquest mòbil no admet notificacions (cal iOS 16.4 o posterior)."}[st];
  el.textContent=txt; if(b){ b.hidden=!(st==="off"||st==="on"); b.textContent=st==="on"?"Enviar una notificació de prova":"🔔 Activar notificacions"; b.className=st==="on"?"":"primary"; b.dataset.st=st }
}
$("#scrim").addEventListener("click",async e=>{
  if(e.target.id==="scrim"){closeSheet();return}
  const b=e.target.closest("button"); if(!b) return;
  if(b.dataset.k!=null){ draft.cur=+b.dataset.k; saveDraft(); closeSheet(); render(); window.scrollTo(0,0); return }
  switch(b.id){
    case "sh-close": closeSheet(); return;
    case "acc-sync": b.disabled=true; await window.QStore.sync(); toast(window.QStore.pendingCount()?"Encara hi ha canvis pendents (sense connexió)":"Sincronitzat"); drawSheet(); return;
    case "acc-out": if(b.dataset.c!=="1"){b.dataset.c="1";b.textContent="Confirma: tancar sessió";return} window.QStore.signOut(); return;
    case "acc-notif": b.disabled=true; try{ const P=window.QStore.push;
        if(b.dataset.st==="on"){ await P.test(); toast("Enviada. Arribarà en uns segons") }
        else { await P.enable(); await P.test(); toast("Notificacions activades") } }
      catch(err){ toast(err.message==="denied"?"Bloquejades: activa-les a Ajustos":"No s'ha pogut: "+(err.message||err)) }
      b.disabled=false; pushUI(); return;
    case "mfa-go": b.disabled=true; try{ mfaKeep(await QStore.mfa.enroll()) }catch(err){ toast("No s'ha pogut: "+(err.message||err)) } b.disabled=false; mfaUI(); return;
    case "mfa-cancel": mfaKeep(null); mfaUI(); return;
    case "mfa-ok":{ const code=($("#mfa-code").value||"").replace(/\D/g,""); if(code.length!==6){toast("Han de ser 6 xifres");return}
      b.disabled=true; try{ await QStore.mfa.verify(mfaNew.id,code); mfaKeep(null); toast("Verificació en dos passos activada") }
      catch(err){ toast(/invalid|expired/i.test(err.message||"")?"Codi incorrecte o caducat: prova amb el següent":"No s'ha pogut: "+(err.message||err)) }
      b.disabled=false; mfaUI(); return }
    case "acc-exp": await exportData(b); return;
    case "acc-imp": $("#imp-in").click(); return;
    case "sh-save": draft.notes=$("#sh-notes").value; await saveSession(b); return;
    case "sh-discard": if(sheetKind!=="discard"){draft.notes=$("#sh-notes").value; sheetKind="discard"; drawSheet(); return}
      draft=newDraft(); draft.savedAt=Date.now(); LS.set("draft",draft); queueWrite("drafts","current",{json:"",savedAt:draft.savedAt}); flushPend(); unwake(); closeSheet(); render(); window.scrollTo(0,0); return;
    case "sh-addbtn":{ const v=$("#sh-add").value; if(!v) return; draft.items.push({exId:v,sets:newSetsFor(v)}); draft.cur=draft.items.length-1; saveDraft(); closeSheet(); render(); return }
    case "sh-newbtn":{ const name=$("#sh-newname").value.trim(), muscle=$("#sh-newmuscle").value; if(!name){toast("Escriu el nom de l'exercici");return} if(!db){toast("Sense connexió");return}
      const ref=db.collection("exercises").doc(); b.disabled=true;
      try{await ref.set({name,muscle,createdAt:new Date().toISOString()})}catch(err){b.disabled=false;toast("No s'ha pogut crear: "+err.message);return}
      if(!exById(ref.id)) S.exercises.push({id:ref.id,name,muscle});
      draft.items.push({exId:ref.id,sets:newSetsFor(ref.id)}); draft.cur=draft.items.length-1; saveDraft(); closeSheet(); render(); return }
    case "sh-cfg":{ const id=draft.items[draft.cur].exId, inc=num($("#sh-inc").value);
      const ranges=$("#sh-rng").value.split(/[,;·]/).map(x=>x.match(/(\d+)\s*[-–]\s*(\d+)/)).filter(Boolean).map(m=>({min:+m[1],max:+m[2]}));
      if(!ranges.length||ranges.some(r=>r.min>r.max)||!inc){toast("Escriu els rangs com 7-9, 3-5, 7-9");return} if(!db){toast("Sense connexió");return}
      const kit=($("#sh-kit")||{}).value, upd={ranges,repMin:ranges[0].min,repMax:ranges[0].max,inc,...(/^(db|maq|disc|fixa|mobil|creuada|selectiva|hip)$/.test(kit||"")?{kit}:{})};
      try{await db.collection("exercises").doc(id).update(upd); const ex=exById(id); if(ex) Object.assign(ex,upd); toast("Rangs desats"); closeSheet(); render()}catch(err){toast("No s'ha pogut desar: "+err.message)}
      return }
    case "sh-photo": photoTarget=draft.items[draft.cur].exId; closeSheet(); $("#photo-in").click(); return;
    default: if(await coachSheetClick(b)) return; if(await accClick(b)) return; break;
    case "sh-up":{ const i=draft.cur; [draft.items[i-1],draft.items[i]]=[draft.items[i],draft.items[i-1]]; draft.cur=i-1; saveDraft(); closeSheet(); render(); return }
    case "sh-rm":{ draft.items.splice(draft.cur,1); draft.cur=Math.max(0,Math.min(draft.cur,draft.items.length-1)); saveDraft(); closeSheet(); render(); return }
  }
});

async function saveSession(btn){
  const items=draft.items.map(it=>{const ex=exById(it.exId)||{};return {exId:it.exId,name:ex.name||"Exercici",muscle:ex.muscle||"Altres",
    sets:it.sets.filter(s=>s.done).map(s=>({kg:num(s.kg),reps:num(s.reps),rir:num(s.rir)??0,...(s.add&&num(s.kg)===s.pk?{add:s.add}:{})})).filter(s=>s.kg!=null&&s.reps!=null),note:String(it.note||"").trim().slice(0,500)}}).filter(it=>it.sets.length||it.note);
  items.forEach(it=>{if(!it.note) delete it.note});
  if(!items.some(it=>it.sets.length)){toast("Marca amb ✓ almenys una sèrie");return}
  const doc={date:draft.date||todayISO(),name:(draft.name||"").trim()||"Sessió",templateId:draft.templateId||null,items,notes:draft.notes||"",updatedAt:new Date().toISOString(),source:"app"};
  if(draft.startedAt){const now=new Date();doc.startedAt=draft.startedAt;doc.endedAt=now.toISOString();doc.durationSec=Math.round((now-Date.parse(draft.startedAt))/1000)}
  else if(draft.dur&&draft.dur.durationSec){Object.assign(doc,draft.dur)}
  const id=draft.id||(db?db.collection("sessions").doc().id:"app-"+Date.now().toString(36));
  queueWrite("sessions",id,doc);
  if(draft.restEnd&&!draft.restBeeped) restSrvOff();
  lastSaved={id,...doc}; draft=newDraft(); draft.savedAt=Date.now(); LS.set("draft",draft);
  queueWrite("drafts","current",{json:"",savedAt:draft.savedAt});
  unwake(); closeSheet(); location.hash="avui"; render(); window.scrollTo(0,0);
  await flushPend(); toast(pend.some(w=>w.col==="sessions"&&w.id===id)?"Desada al mòbil · es pujarà quan tinguis connexió":"Sessió desada");
}

/* resum en acabar */
function renderSummary(){
  const s=lastSaved, el=$("#v-avui"); const all=s.items.flatMap(i=>i.sets);
  let prs=0;
  const rows=s.items.map(it=>{
    const best=bestE1(it.sets);
    const hist=S.sessions.filter(o=>o.id!==s.id&&o.date<=s.date).flatMap(o=>(o.items||[]).filter(i=>i.exId===it.exId).flatMap(i=>i.sets));
    const prevBest=hist.length?bestE1(hist):0; const pr=prevBest&&best>prevBest; if(pr) prs++;
    const prev=lastFor(it.exId,s.id); const pB=prev?bestE1(prev.sets):0; const d=pB?best-pB:null;
    return `<tr><td>${esc(it.name)}${pr?'<span class="pr">RÈCORD</span>':""}</td><td class="num">${it.sets.map(x=>fn(x.kg,2)+"×"+x.reps).join(" · ")}</td><td class="r num ${d>0?"up":d<0?"down":""}">${d==null?"nou":(d>0?"+":"")+fn(d)}</td></tr>`;
  }).join("");
  el.innerHTML=`<div class="stack">
    <div class="card sumhero"><span class="ok">✓</span><span class="lbl">${esc(s.name)}</span>${s.durationSec?`<span class="big dur">${fmtDur(s.durationSec)}</span><span class="sub">de sessió</span>`:`<h2>Sessió desada</h2>`}</div>
    <div class="tiles"><div class="tile"><div class="lbl">Volum</div><div class="v">${fn(vol(all)/1000,2)}<small> t</small></div></div>
      <div class="tile"><div class="lbl">Sèries</div><div class="v">${all.length}</div></div>
      <div class="tile"><div class="lbl">Rècords</div><div class="v ${prs?"up":""}">${prs}</div></div></div>
    <div class="card tw" style="padding:6px 10px"><table><thead><tr><th>Exercici</th><th>Sèries</th><th class="r">1RM vs ant.</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${typeof funLine==="function"?funLine(vol(all)):""}
    <button class="go" id="s-share" style="font-size:20px">📤 Compartir a Instagram</button>
    <button id="s-close" style="height:52px">Tancar</button></div>`;
}

/* còpia de seguretat */
function backupJSON(){const c={};Object.keys(S).forEach(k=>{c[k]=(S[k]||[]).map(d=>({...d}))});return JSON.stringify({app:"quadern",version:1,exportedAt:new Date().toISOString(),collections:c})}
async function exportData(b){
  const name="nextum-copia-"+todayISO()+".json", txt=backupJSON();
  if(!window.QStore){ let dl=null; try{dl=await window.qapp.use("downloads")}catch(e){}
    if(!dl){toast("En aquesta vista no es poden descarregar fitxers");return}
    try{await dl.save({filename:name,data:new Blob([txt],{type:"application/json"})});toast("Còpia preparada")}catch(e){toast("Descàrrega cancel·lada")} return }
  const a=document.createElement("a"); a.href=URL.createObjectURL(new Blob([txt],{type:"application/json"})); a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},2000);
}
async function importData(file){
  if(!db){toast("Inicia sessió primer");return}
  let j=null; try{j=JSON.parse(await file.text())}catch(e){toast("El fitxer no és una còpia vàlida");return}
  if(!j||j.app!=="quadern"||!j.collections){toast("El fitxer no és una còpia de NEXTUM");return}
  let n=0; for(const [col,docs] of Object.entries(j.collections)){ if(col==="drafts") continue;
    for(const d of docs||[]){ const {id,...rest}=d; if(!id) continue;
      if(rest.photo&&!/supabase\.co\//.test(rest.photo)){delete rest.photo;delete rest.photoId}
      await db.collection(col).doc(id).set(rest); n++ } }
  closeSheet(); toast(n+" registres importats"); render();
}
document.addEventListener("change",e=>{ if(e.target.id==="imp-in"){const f=e.target.files&&e.target.files[0]; e.target.value=""; if(f) importData(f)} });
/* fotos */
let photoTarget=null;
function shrink(file){return new Promise(res=>{const img=new Image(),u=URL.createObjectURL(file);
  img.onload=()=>{const m=1000,sc=Math.min(1,m/Math.max(img.width,img.height));const c=document.createElement("canvas");c.width=Math.round(img.width*sc);c.height=Math.round(img.height*sc);
    c.getContext("2d").drawImage(img,0,0,c.width,c.height);c.toBlob(b=>{URL.revokeObjectURL(u);res(b||file)},"image/jpeg",.82)};
  img.onerror=()=>{URL.revokeObjectURL(u);res(file)}; img.src=u;})}
$("#photo-in").addEventListener("change",async e=>{
  const f=e.target.files&&e.target.files[0]; e.target.value=""; const exId=photoTarget; if(!f||!exId) return;
  $("#lb").hidden=true; if(!db){toast("Sense connexió a la base de dades");return}
  let assets=null; try{assets=await window.qapp.use("assets")}catch(err){}
  if(!assets){toast("En aquesta vista no es poden pujar fotos");return}
  toast("Pujant foto…");
  try{const r=await assets.upload(await shrink(f)); const ex=exById(exId); const old=ex&&ex.photoId;
    await db.collection("exercises").doc(exId).update({photo:r.url,photoId:r.id}); if(ex){ex.photo=r.url;ex.photoId=r.id}
    if(old&&old!==r.id){try{await assets.delete(old)}catch(err){}} toast("Foto desada"); render();
  }catch(err){toast("No s'ha pogut pujar la foto: "+(err&&err.message||err))}
});
$("#lb-close").addEventListener("click",()=>{$("#lb").hidden=true});
$("#lb-change").addEventListener("click",()=>$("#photo-in").click());

/* ---------- PES ---------- */
let bwConfirm=null;
function bwData(){const m={};
  S.bodyweight.forEach(d=>{if(Array.isArray(d.entries))d.entries.forEach(e=>{if(e&&e.date&&e.kg&&!m[e.date])m[e.date]={date:e.date,kg:e.kg,hist:true}})});
  S.bodyweight.forEach(d=>{if(!Array.isArray(d.entries)&&d.date&&d.kg)m[d.date]=d});
  return Object.values(m).sort((a,b)=>a.date.localeCompare(b.date))}
function bwWeeks(list){const g={};list.forEach(x=>{const w=weekStart(x.date);(g[w]=g[w]||[]).push(x.kg)});
  return Object.keys(g).sort().map(w=>({week:w,avg:g[w].reduce((a,b)=>a+b,0)/g[w].length,n:g[w].length}))}
async function saveBW(date,kg,b){
  if(!kg||kg<30||kg>250){toast("Escriu un pes vàlid en kg");return}
  queueWrite("bodyweight",date,{date,kg:Math.round(kg*100)/100,updatedAt:new Date().toISOString()}); b.blur(); render();
  await flushPend(); toast(pend.some(w=>w.col==="bodyweight"&&w.id===date)?"Pes desat al mòbil · es pujarà quan tinguis connexió":"Pes desat");
}
/* Color del canvi de pes segons l'objectiu de la pauta (2026-11-27): verd si va cap on toca (definició baixa, volum puja),
   vermell si va en contra; neutre en manteniment, recomposició o sense pauta. */
function wDirClass(d){
  if(!d) return ""; const p=typeof activePauta==="function"?activePauta():null;
  const ph=p&&typeof PHASES!=="undefined"&&typeof phaseOf==="function"?PHASES[phaseOf(p.phase||p.title)]:null;
  if(!ph||(ph.lo<0&&ph.hi>0)) return "";
  return Math.sign(d)===(ph.hi<=0?-1:1)?"up":"down";
}
function renderPes(){
  const el=$("#v-pes"); const list=bwData(); const today=todayISO(); const tEntry=list.find(x=>x.date===today);
  const W=bwWeeks(list), cw=weekStart(today), curW=W.find(w=>w.week===cw), prevW=[...W].reverse().find(w=>w.week<cw), last=list[list.length-1];
  const d=curW&&prevW?curW.avg-prevW.avg:null, dp=d!=null?d/prevW.avg*100:null;
  let h=`<div class="stack">${liveBanner()}<div class="vhead"><span class="lbl">Cada matí, en dejú</span><h1>Pes <em>corporal</em></h1></div>
   <div class="card stack"><div class="step lg"><button data-bw="-0.1" aria-label="Menys">−</button><input id="b-kg" inputmode="decimal" value="${tEntry?fin(tEntry.kg):last?fin(last.kg):""}" placeholder="82,5" aria-label="Pes en kg"><button data-bw="0.1" aria-label="Més">+</button></div>
     <div class="row"><label class="f"><span class="lbl">Data</span><input type="date" id="b-date" value="${esc(today)}"></label><button class="primary" id="b-save" style="height:50px">${tEntry?"Actualitzar":"Desar"}</button></div></div>
   <div class="tiles"><div class="tile"><div class="lbl">Últim</div><div class="v">${last?fn(last.kg,2):"–"}<small> kg</small></div></div>
    <div class="tile"><div class="lbl">Mitjana setm.</div><div class="v">${curW?fn(curW.avg,1):"–"}<small> kg</small><small class="ln">${curW?curW.n:0} de 7 dies</small></div></div>
    <div class="tile"><div class="lbl">vs setm. ant.</div><div class="v ${wDirClass(d)}">${d==null?"–":(d>0?"+":"")+fn(d,1)}${d==null?"":"<small> kg</small>"}<small class="ln">${dp==null?"":(dp>0?"+":"")+fn(dp,1)+" %"}</small></div></div></div>`;
  if(!list.length){el.innerHTML=h+`<div class="empty"><b>Encara no hi ha cap pes</b>Apunta el primer a dalt. Amb una setmana de dades ja tindràs la mitjana.</div></div>`;return}
  h+=`<div class="chartbox"><canvas id="b-chart" aria-label="Gràfic de pes corporal"></canvas></div>
   <div class="card tw" style="padding:6px 10px"><table><thead><tr><th>Setmana</th><th class="r">Mitjana</th><th class="r">Dies</th><th class="r">Canvi</th><th class="r">%</th></tr></thead><tbody>
   ${[...W].reverse().map((w,i,arr)=>{const p=arr[i+1];const dd=p?w.avg-p.avg:null;return `<tr><td>${esc(fdate(w.week,{day:"numeric",month:"short"}))}</td><td class="r num">${fn(w.avg,2)}</td><td class="r num">${w.n}</td><td class="r num">${dd==null?"–":(dd>0?"+":"")+fn(dd,2)}</td><td class="r num">${dd==null?"–":(dd>0?"+":"")+fn(dd/p.avg*100,2)}</td></tr>`}).join("")}
   </tbody></table></div>
   <div class="card tw" style="padding:6px 10px"><table><thead><tr><th>Dia</th><th class="r">kg</th><th></th></tr></thead><tbody>
   ${[...list].reverse().slice(0,21).map(x=>`<tr><td>${esc(fdate(x.date))}</td><td class="r num">${fn(x.kg,2)}</td><td class="r">${x.hist?"":`<button class="plain${bwConfirm===x.date?" conf":""}" data-bwdel="${esc(x.date)}" aria-label="Esborrar el pes del ${esc(fdate(x.date))}" style="padding:2px 6px">${bwConfirm===x.date?"Confirma":"✕"}</button>`}</td></tr>`).join("")}
   </tbody></table></div></div>`;
  el.innerHTML=h; drawBW(list);
}
function tok(){const cs=getComputedStyle(document.documentElement);return n=>cs.getPropertyValue(n).trim()}
function drawBW(list){
  if(wchart){wchart.destroy();wchart=null} const cv=$("#b-chart"); if(!cv||typeof Chart==="undefined") return; const tk=tok();
  const ma=list.map(x=>{const from=addDays(x.date,-6);const w=list.filter(y=>y.date>=from&&y.date<=x.date);return +(w.reduce((a,b)=>a+b.kg,0)/w.length).toFixed(2)});
  wchart=new Chart(cv,{type:"line",data:{labels:list.map(x=>fdate(x.date,{day:"numeric",month:"short"})),datasets:[
    {label:"Mitjana 7 dies",data:ma,borderColor:tk("--accent"),fill:false,tension:.3,pointRadius:0,borderWidth:3},
    {label:"Pes diari",data:list.map(x=>x.kg),borderColor:"transparent",backgroundColor:tk("--muted"),showLine:false,pointRadius:3}]},
    options:{maintainAspectRatio:false,resizeDelay:200,interaction:{mode:"index",intersect:false},
      plugins:{legend:{labels:{color:tk("--muted"),boxWidth:12}},tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${fn(c.parsed.y,2)} kg`}}},
      scales:{x:{ticks:{color:tk("--muted"),maxRotation:0,autoSkip:true},grid:{display:false}},y:{ticks:{color:tk("--muted")},grid:{color:tk("--line")}}}}});
}
$("#v-pes").addEventListener("click",async e=>{
  const b=e.target.closest("button"); if(!b) return;
  if(b.dataset.bw){ const i=$("#b-kg"); const v=(num(i.value)??num(i.placeholder)??0)+ +b.dataset.bw; i.value=fin(Math.round(v*10)/10); return }
  if(b.id==="b-save") return saveBW($("#b-date").value||todayISO(),num($("#b-kg").value),b);
  if(b.dataset.bwdel){ const id=b.dataset.bwdel; if(bwConfirm!==id){bwConfirm=id;renderPes();return}
    bwConfirm=null; if(!db) return; try{await db.collection("bodyweight").doc(id).delete();toast("Registre esborrat")}catch(err){toast("No s'ha pogut esborrar: "+err.message)} }
});

/* ---------- PROGRÉS ---------- */
function exHistory(exId){
  return [...S.sessions].filter(s=>(s.items||[]).some(i=>i.exId===exId)).sort((a,b)=>a.date.localeCompare(b.date))
    .map(s=>{const sets=s.items.filter(i=>i.exId===exId).flatMap(i=>i.sets);return {date:s.date,sets,e1:bestE1(sets),top:Math.max(0,...sets.map(x=>x.kg||0)),vol:vol(sets)}});
}
function spark(vals){
  if(vals.length<2) return `<svg viewBox="0 0 84 30"></svg>`;
  const mn=Math.min(...vals),mx=Math.max(...vals),r=mx-mn||1;
  const pts=vals.map((v,i)=>[2+i*(80/(vals.length-1)),27-((v-mn)/r)*24]);
  const d=pts.map((p,i)=>(i?"L":"M")+p[0].toFixed(1)+" "+p[1].toFixed(1)).join(" "); const l=pts[pts.length-1];
  return `<svg viewBox="0 0 84 30" aria-hidden="true"><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${l[0].toFixed(1)}" cy="${l[1].toFixed(1)}" r="3" fill="var(--accent)"/></svg>`;
}
function renderProgres(){
  const el=$("#v-progres"); const has=id=>S.sessions.some(s=>(s.items||[]).some(i=>i.exId===id));
  if(progEx&&has(progEx)) return renderProgDetail(el);
  let h=`<div class="stack">${liveBanner()}<div class="vhead"><span class="lbl">1RM estimat per exercici</span><h1><em>Progrés</em></h1></div>`;
  const used=new Set(); const groups=tplsSorted().map(t=>({name:t.name,ids:(t.exIds||[]).filter(id=>has(id))}));
  groups.forEach(g=>g.ids.forEach(id=>used.add(id)));
  const rest=S.exercises.filter(e=>has(e.id)&&!used.has(e.id)).map(e=>e.id); if(rest.length) groups.push({name:"Altres",ids:rest});
  if(!groups.some(g=>g.ids.length)){el.innerHTML=h+`<div class="empty"><b>Sense dades encara</b>Quan desis la primera sessió, aquí veuràs la corba de cada exercici.</div></div>`;return}
  groups.forEach(g=>{ if(!g.ids.length) return; h+=`<div class="grp stack"><span class="lbl">${esc(g.name)}</span><div class="plst">${g.ids.map(id=>{const ex=exById(id)||{name:"Exercici"};const H=exHistory(id);const f=H[0],l=H[H.length-1];const ch=f.e1?(l.e1-f.e1)/f.e1*100:0;
    return `<button class="prow" data-ex="${esc(id)}">${thumb(ex)}<span style="min-width:0"><span class="nm">${esc(ex.name)}</span><div class="ls num">${l.sets.map(x=>fn(x.kg,2)+"×"+x.reps).join(" · ")}</div></span>${spark(H.map(x=>x.e1))}<span class="pc ${ch>0.05?"up":ch<-0.05?"down":""}">${ch>0?"+":""}${fn(ch,1)}%</span></button>`}).join("")}</div></div>` });
  el.innerHTML=h+`</div>`;
}
const thumbSrc=ex=>ex.photo||((window.exStock&&exStock(ex))||{}).a||"";
const thumb=ex=>{const s=thumbSrc(ex); return `<span class="pth" aria-hidden="true">${s?`<img src="${esc(s)}" alt="" loading="lazy">`:esc((ex.name||"?").trim().charAt(0).toUpperCase())}</span>`};
/* Foto orientativa (banc lliure): inici i final del moviment. Si el client hi posa la seva foto, mana la seva. */
function stockPhoto(ex){const s=window.exStock&&exStock(ex); if(!s) return ""; return `<figure class="stockph"><div class="sp2"><img src="${s.a}" alt="Posició inicial: ${esc(ex.name)}" loading="lazy"><img src="${s.b}" alt="Posició final: ${esc(ex.name)}" loading="lazy"></div><figcaption>${s.approx?"Foto orientativa d'un exercici semblant":"Foto orientativa"} · inici i final · <button type="button" class="linkb" data-act="photo">posa-hi la teva</button></figcaption></figure>`}
function renderProgDetail(el){
  const ex=exById(progEx)||{name:"Exercici"}; const H=exHistory(progEx); const first=H[0], last=H[H.length-1], best=Math.max(...H.map(x=>x.e1)); const ch=first.e1?((last.e1-first.e1)/first.e1*100):0;
  el.innerHTML=`<div class="stack"><button class="plain" id="p-back" style="align-self:flex-start;padding-left:0">‹ Tots els exercicis</button>
   <div class="dhead"><button class="pth pbtn ${ex.photo?"has":""}" data-ph="${esc(progEx)}" aria-label="${ex.photo?"Veure o canviar la foto":"Afegir una foto"}">${ex.photo?`<img src="${esc(ex.photo)}" alt="">`:"<span>＋<small>Foto</small></span>"}</button><div><span class="lbl">${esc(ex.muscle||"")}</span><h2>${esc(ex.name)}</h2>${ex.photo?"":`<span class="sub" style="font-size:13px">Toca el requadre per afegir-hi una foto</span>`}</div></div>
   <div class="tiles"><div class="tile"><div class="lbl">Millor 1RM</div><div class="v">${fn(best)}<small> kg</small></div></div>
    <div class="tile"><div class="lbl">Canvi</div><div class="v ${ch>0?"up":ch<0?"down":""}">${ch>0?"+":""}${fn(ch)}<small> %</small></div></div>
    <div class="tile"><div class="lbl">Sessions</div><div class="v">${H.length}</div></div></div>
   <div class="chartbox"><canvas id="p-chart" aria-label="Gràfic de progrés"></canvas></div>
   <div class="card tw" style="padding:6px 10px"><table><thead><tr><th>Data</th><th>Sèries</th><th class="r">1RM</th></tr></thead><tbody>
   ${[...H].reverse().map(x=>`<tr><td>${esc(fdate(x.date,{day:"numeric",month:"short"}))}</td><td class="num">${x.sets.map(setStr).join(" · ")}</td><td class="r num">${fn(x.e1)}</td></tr>`).join("")}
   </tbody></table></div></div>`;
  if(chart){chart.destroy();chart=null} const cv=$("#p-chart"); if(!cv||typeof Chart==="undefined") return; const tk=tok();
  chart=new Chart(cv,{type:"line",data:{labels:H.map(x=>fdate(x.date,{day:"numeric",month:"short"})),datasets:[
    {label:"1RM estimat",data:H.map(x=>+x.e1.toFixed(1)),borderColor:tk("--accent"),backgroundColor:tk("--accent-soft"),fill:true,tension:.25,pointRadius:H.map((_,i)=>i===H.length-1?5:3),pointBackgroundColor:tk("--accent"),borderWidth:3},
    {label:"kg màxim",data:H.map(x=>x.top),borderColor:tk("--muted"),borderDash:[5,4],pointRadius:2,pointBackgroundColor:tk("--muted"),fill:false,tension:.25,borderWidth:1.5}]},
    options:{maintainAspectRatio:false,resizeDelay:200,interaction:{mode:"index",intersect:false},
      plugins:{legend:{labels:{color:tk("--muted"),boxWidth:12}},tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${fn(c.parsed.y)} kg`}}},
      scales:{x:{ticks:{color:tk("--muted"),maxRotation:0,autoSkip:true},grid:{display:false}},y:{ticks:{color:tk("--muted")},grid:{color:tk("--line")}}}}});
}
$("#v-progres").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
  if(b.dataset.ph){const ex=exById(b.dataset.ph);if(!ex)return;photoTarget=ex.id;if(ex.photo){$("#lb-img").src=ex.photo;$("#lb-name").textContent=ex.name;$("#lb").hidden=false}else $("#photo-in").click();return}
  if(b.dataset.ex){progEx=b.dataset.ex;renderProgres();window.scrollTo(0,0)} else if(b.id==="p-back"){progEx=null;renderProgres()}});

/* ---------- SETMANA ---------- */
const WD=["Dl","Dt","Dc","Dj","Dv","Ds","Dg"];
let selDay=null;
function weekAgenda(ws){
  const tpls=tplsSorted(), today=todayISO();
  const days=Array.from({length:7},(_,i)=>{const d=addDays(ws,i);return {d,i,sess:S.sessions.filter(s=>s.date===d),planned:PLAN_DAYS.includes(i)}});
  days.forEach(x=>{ if(!x.sess.length&&x.d>=today&&x.planned) x.tpl=tplForDate(x.d,tpls); });
  return days;
}
let replyKey=null;
function noteLi(s,i){const ex=exById(i.exId)||{}, cn=ex.coachNote&&ex.coachNote.sid===s.id?ex.coachNote:null, k=s.id+"|"+i.exId, coach=typeof CV==="function"&&CV();
  return `<li class="exn"><p>💬 ${esc(i.note)}</p>${cn?`<p class="coach"><b>Entrenador:</b> ${esc(cn.text)}</p>`:""}${coach?(replyKey===k?`<div class="stack" style="width:100%"><textarea id="rp-txt" rows="2" maxlength="500" placeholder="La teva resposta (la veurà el proper dia que faci l'exercici)">${esc(cn?cn.text:"")}</textarea><div class="row"><button class="primary" data-act="rp-save" data-k="${esc(k)}">Desar la resposta</button><button class="ghost" data-act="rp-cancel">Cancel·lar</button></div></div>`:`<button class="ghost" data-act="rp-open" data-k="${esc(k)}">${cn?"Editar la resposta":"Respondre"}</button>`):""}</li>`}
function sessCard(s){
  const v=(s.items||[]).reduce((a,i)=>a+vol(i.sets),0);
  return `<article class="card sess" data-id="${esc(s.id)}"><div class="meta"><h3>${esc(s.name||"Sessió")}</h3><span class="lbl">${esc(fdate(s.date))} · ${fn(v/1000,1)} t${s.durationSec?" · "+fmtDur(s.durationSec):""}</span></div>
   <ul>${(s.items||[]).map(i=>`<li><span>${esc(i.name)}</span><span>${(i.sets||[]).length?i.sets.map(setStr).join(" · "):"no fet"}</span></li>${i.note?noteLi(s,i):""}`).join("")}</ul>
   ${s.notes?`<p class="sub">${esc(s.notes)}</p>`:""}
   <div class="actions"><button data-act="edit">Editar</button><button class="danger" data-act="del">${confirmDel===s.id?"Confirma: esborrar":"Esborrar"}</button></div></article>`;
}
function renderSetmana(){
  const el=$("#v-setmana"); const ws=weekCursor, we=addDays(ws,6), today=todayISO();
  const list=sessionsSorted().filter(s=>s.date>=ws&&s.date<=we).reverse();
  /* Setmana en curs: es compara amb la setmana anterior fins al mateix dia (2026-11-27), no amb la setmana sencera */
  const partial=today>=ws&&today<=we, doneToday=S.sessions.some(s=>s.date===today), prevEnd=partial?addDays(today,doneToday?-7:-8):addDays(ws,-1);
  const prevList=S.sessions.filter(s=>s.date>=addDays(ws,-7)&&s.date<=prevEnd);
  const mus={}, wv=x=>x.reduce((a,s)=>a+(s.items||[]).reduce((b,i)=>b+vol(i.sets),0),0);
  list.forEach(s=>(s.items||[]).forEach(i=>i.sets.forEach(z=>{if(effective(z)) mus[i.muscle]=(mus[i.muscle]||0)+1})));
  const v=wv(list), pv=wv(prevList), dv=pv?((v-pv)/pv*100):null;
  const days=weekAgenda(ws);
  if(!selDay||selDay<ws||selDay>we) selDay=(today>=ws&&today<=we)?today:ws;
  const sel=days.find(x=>x.d===selDay);
  let body="";
  if(sel.sess.length) body=sel.sess.map(sessCard).join("");
  else if(sel.tpl) body=`<div class="card plancard plan"><div><span class="lbl">${sel.d===today?"Avui toca":"Pendent"}</span><h3>${esc(sel.tpl.name)}</h3><span class="sub">${(sel.tpl.exIds||[]).length} exercicis</span></div>${sel.d===today&&!inWorkout()?`<button class="primary" data-go="${esc(sel.tpl.id)}">▶ Anar-hi</button>`:""}</div>`;
  else if(sel.planned&&sel.d<today) body=`<div class="card plancard"><div><span class="lbl">Dia pautat</span><h3 style="color:var(--muted)">Sense sessió registrada</h3></div></div>`;
  else body=`<div class="card plancard"><div><span class="lbl">${esc(fdate(sel.d,{weekday:"long",day:"numeric",month:"long"}))}</span><h3>Descans</h3></div></div>`;
  let h=`<div class="stack">${liveBanner()}<div class="vhead"><span class="lbl">Agenda i volum</span><h1>La <em>setmana</em></h1></div>
   <div class="weeknav"><button id="w-prev" aria-label="Setmana anterior">‹</button><strong>${esc(fdate(ws,{day:"numeric",month:"short"}))} – ${esc(fdate(we,{day:"numeric",month:"short"}))}</strong><button id="w-next" aria-label="Setmana següent" ${ws>addDays(weekStart(today),7)?"disabled":""}>›</button></div>
   <div class="daystrip">${days.map(x=>{const st=x.sess.length?"done":x.tpl?"plan":x.planned&&x.d<today?"miss":"none";
     return `<button class="day ${x.d===selDay?"sel":""} ${x.d===today?"today":""}" data-day="${x.d}" aria-label="${esc(fdate(x.d))}"><span class="w">${WD[x.i]}</span><span class="d">${dt(x.d).getDate()}</span><i class="${st}"></i></button>`}).join("")}</div>
   ${body}
   <div class="tiles"><div class="tile"><div class="lbl">Sessions</div><div class="v">${list.length}<small> / 4</small></div></div>
    <div class="tile"><div class="lbl">Volum</div><div class="v">${fn(v/1000,1)}<small> t</small></div></div>
    <div class="tile"><div class="lbl">vs setm. ant.</div><div class="v ${dv>0?"up":dv<0?"down":""}">${dv==null?"–":(dv>0?"+":"")+fn(dv,0)+"<small> %</small>"}<small class="ln">${partial&&dv!=null&&prevEnd>=addDays(ws,-7)?"fins a "+WD[(dt(prevEnd).getDay()+6)%7].toLowerCase():""}</small></div></div></div>`;
  if(list.length){
    h+=`<div class="card"><span class="lbl">Sèries efectives per múscul · objectiu 10–20</span><div class="bars" style="margin-top:12px">${MUSCLES.filter(m=>mus[m]).map(m=>{const n=mus[m];return `<div class="bar"><span>${esc(m)}</span><div class="track"><div class="zone"></div><div class="fill ${n<10?"low":n>20?"high":""}" style="width:${Math.min(n,25)/25*100}%"></div></div><span class="num" style="text-align:right;font-weight:700">${n}</span></div>`}).join("")}</div>
    <div class="legend"><span><i style="background:var(--warn)"></i>Menys de 10</span><span><i style="background:var(--accent)"></i>10–20</span><span><i style="background:var(--bad)"></i>Més de 20</span></div></div>`;
  }
  const allS=sessionsSorted();
  h+=`<button class="ghost" id="w-all">${showAll?"Amagar l'historial":"Veure tot l'historial ("+allS.length+" sessions)"}</button>`;
  if(showAll) h+=allS.map(sessCard).join("");
  el.innerHTML=h+`</div>`;
}
async function sessAction(b){
  const card=b.closest(".sess"); if(!card) return; const id=card.dataset.id; const s=S.sessions.find(x=>x.id===id); if(!s) return;
  if(b.dataset.act==="rp-open"){replyKey=b.dataset.k;render();return}
  if(b.dataset.act==="rp-cancel"){replyKey=null;render();return}
  if(b.dataset.act==="rp-save"){const [sid,exId]=b.dataset.k.split("|"), text=($("#rp-txt").value||"").trim().slice(0,500); if(!db){toast("Sense connexió");return}
    const cn={text,sid,at:new Date().toISOString()}; b.disabled=true;
    try{await db.collection("exercises").doc(exId).update({coachNote:cn}); const ex=exById(exId); if(ex) ex.coachNote=cn; replyKey=null; toast(text?"Resposta desada: la veurà el proper dia":"Resposta esborrada"); render()}
    catch(err){b.disabled=false; toast("No s'ha pogut desar: "+err.message)} return}
  if(b.dataset.act==="edit"){
    if(draft.startedAt){toast("Acaba primer la sessió en curs");return}
    draft={id,date:s.date,templateId:s.templateId||"",name:s.name||"",notes:s.notes||"",cur:0,dur:s.durationSec?{startedAt:s.startedAt||null,endedAt:s.endedAt||null,durationSec:s.durationSec}:null,
      items:(s.items||[]).map(i=>({exId:i.exId,note:i.note||"",sets:(i.sets||[]).map(z=>({kg:z.kg??"",reps:z.reps??"",rir:z.rir||0,done:true,t:false}))}))};
    saveDraft(); lastSaved=null; location.hash="avui";
  } else if(b.dataset.act==="del"){
    if(confirmDel!==id){confirmDel=id;render();return}
    confirmDel=null; if(!db) return;
    try{await db.collection("sessions").doc(id).delete();toast("Sessió esborrada")}catch(err){toast("No s'ha pogut esborrar: "+err.message)}
  }
}
$("#v-setmana").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
  if(b.dataset.day){selDay=b.dataset.day;renderSetmana();return}
  if(b.dataset.go){const tp=S.templates.find(t=>t.id===b.dataset.go); if(tp&&!inWorkout()){loadTemplate(tp);draft.manual=true;draft.touched=false;saveDraft()} location.hash="avui";return}
  if(b.id==="w-prev"){weekCursor=addDays(weekCursor,-7);selDay=null;renderSetmana()} else if(b.id==="w-next"){weekCursor=addDays(weekCursor,7);selDay=null;renderSetmana()}
  else if(b.id==="w-all"){showAll=!showAll;renderSetmana()} else sessAction(b);});


/* ---------- ANY ---------- */
let yearCursor=new Date().getFullYear();
const MESOS=["Gen","Feb","Mar","Abr","Mai","Jun","Jul","Ago","Set","Oct","Nov","Des"];
function renderAny(){
  const el=$("#v-any"), Y=yearCursor, today=todayISO();
  const st=typeof startISO==="function"?startISO():today, y0=+st.slice(0,4), m0=Y===y0?Math.max(0,+st.slice(5,7)-1):0;
  const ys=S.sessions.filter(s=>(s.date||"").startsWith(Y+"-"));
  const byDay={}; ys.forEach(s=>{(byDay[s.date]=byDay[s.date]||[]).push(s)});
  const wk={}; ys.forEach(s=>{const w=weekStart(s.date);wk[w]=(wk[w]||0)+1});
  const full=Object.values(wk).filter(n=>n>=4).length;
  let streak=0; {let w=weekStart(today); if((wk[w]||0)<4) w=addDays(w,-7); while((S.sessions.filter(s=>weekStart(s.date)===w).length)>=4){streak++;w=addDays(w,-7)}}
  const secs=ys.reduce((a,s)=>a+(s.durationSec||0),0), tv=ys.reduce((a,s)=>a+(s.items||[]).reduce((b,i)=>b+vol(i.sets),0),0);
  let h=`<div class="stack">${liveBanner()}<div class="vhead"><span class="lbl">Constància</span><h1>Vista <em>anual</em></h1></div>
   <div class="yearnav"><button id="y-prev" aria-label="Any anterior" ${Y<=y0?"disabled":""}>‹</button><strong>${Y}</strong><button id="y-next" aria-label="Any següent" ${Y>=new Date().getFullYear()?"disabled":""}>›</button></div>
   <div class="tiles"><div class="tile"><div class="lbl">Sessions</div><div class="v">${ys.length}</div></div>
    <div class="tile"><div class="lbl">Setm. complertes</div><div class="v">${full}<small> / ${Object.keys(wk).length}</small></div></div>
    <div class="tile"><div class="lbl">Ratxa</div><div class="v ${streak?"up":""}">${streak}<small> setm.</small></div></div>
    <div class="tile"><div class="lbl">Volum</div><div class="v">${fn(tv/1000,0)}<small> t</small></div></div>
    <div class="tile"><div class="lbl">Hores</div><div class="v">${secs?fn(secs/3600,1):"–"}<small>${secs?" h":""}</small></div></div>
    <div class="tile"><div class="lbl">Mitjana</div><div class="v">${Object.keys(wk).length?fn(ys.length/Object.keys(wk).length,1):"–"}<small> /setm.</small></div></div></div>
   <div class="card"><div class="months">${MESOS.map((mn,m)=>{ if(m<m0) return "";
      const first=new Date(Y,m,1), days=new Date(Y,m+1,0).getDate(), off=(first.getDay()+6)%7; const mm=pad(m+1);
      const cnt=ys.filter(s=>s.date.slice(5,7)===mm).length;
      let cells=""; for(let k=0;k<off;k++) cells+=`<span class="x"></span>`;
      for(let d=1;d<=days;d++){const iso=`${Y}-${mm}-${pad(d)}`;const ss=byDay[iso];
        cells+=`<button data-d="${iso}" class="${ss?"s":""} ${iso===today?"t":""} ${iso>today?"f":""}" aria-label="${esc(fdate(iso,{day:"numeric",month:"long"}))}${ss?": "+esc(ss.map(x=>x.name).join(", ")):""}" title="${esc(fdate(iso,{day:"numeric",month:"short"}))}${ss?" · "+esc(ss.map(x=>splitName(x.name).tag||x.name).join(", ")):""}"></button>`}
      return `<div class="mon"><div class="mn">${mn}${cnt?`<small>${cnt} ${cnt===1?"sessió":"sessions"}</small>`:""}</div><div class="cal">${cells}</div></div>`}).join("")}</div></div>
   <div class="ylegend"><span><i style="background:var(--good)"></i>Dia entrenat</span><span><i style="background:var(--raise)"></i>Descans</span><span><i style="outline:2px solid var(--accent);outline-offset:-1px;background:var(--raise)"></i>Avui</span></div>
   <p class="sub" style="font-size:13px">Toca un dia per veure'l a la Setmana. La ratxa compta les setmanes seguides amb 4 sessions o més.</p></div>`;
  el.innerHTML=h;
}
$("#v-any").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
  if(b.id==="y-prev"){yearCursor--;renderAny()} else if(b.id==="y-next"){yearCursor++;renderAny()}
  else if(b.dataset.d){weekCursor=weekStart(b.dataset.d);selDay=b.dataset.d;location.hash="setmana"}});


/* ---------- NUTRICIÓ ---------- */
/* Equivalències (mateixes proporcions que les pautes de l'entrenador). raw = factor respecte a l'aliment base; ck = multiplicador cru→cuit */
const EQ={
 prot:{t:"Proteïna",rows:[["Pollastre",1],["Gall dindi",1.1],["Marisc",1.25],["Vedella (+ G)",0.9],["Cefalòpodes",1.1],["Filet de porc",0.7],["Pernil serrà (+ G)",0.707],["Pernil cuit",1.271],["Llom embotit",0.621],["Clara d'ou",2.1],["Peix blanc",1.35],["Peix blau (+ G)",0.9],["Proteïna en pols",0.3],["Iogurt proteic",2.229],["Formatge proteic",0.6],["Tofu (+ G)",2],["Soja texturitzada",0.4],["Seitan",0.8],["Heura",1],["Tonyina llauna (+ G)",0.843],["Natilles proteiques (+ HC)",2.371]]},
 carb:{t:"Hidrats de carboni",rows:[["Arròs",1,2.5],["Pasta (+ P)",1.16,2.49],["Cereals integrals",1],["Quinoa",1.1],["Picos integrals",1.08],["Galeta d'arròs",0.9],["Pa integral",1.5],["Baguet clàssica",1.4],["Moniato",3.1,1],["Patata",3.7,1],["Llenties (+ P)",1.3,3],["Cigrons (+ P)",1.2,3],["Truites mexicanes",1.51],["Civada (+ P + G)",1.27],["Gnocchi",2],["Crispetes (+ P)",1.06],["Civada crunch (+ P + G)",1.2],["Weetabix",1.16],["Mel",0.97]]},
 fat:{t:"Greixos",rows:[["Oli d'oliva",1],["Alvocat",6.5],["Guacamole",6.5],["Olives",6.11],["Fruits secs (+ P)",1.6],["Llavors (+ P)",1.6],["Rovell d'ou",3.2],["Coco fresc (+ HC)",2.4],["Crema de cacauet (+ P)",1.55],["Xocolata 75 % (+ HC)",1.6],["Hummus (+ HC + P)",4],["Emmental / parmesà",3.7],["Llet semidesnatada",18],["Gaspatxo (ml)",19]]},
 fruit:{t:"Fruita",rows:[["Poma",1],["Pera",.911],["Kiwi",.839],["Pinya",1.044],["Maduixa",1.578],["Raïm",.767],["Plàtan",.494],["Meló",1.517],["Síndria",1.683],["Cireres",1.044],["Gerds",.972],["Figues",.706],["Mango",.856],["Préssec",1.317],["Nectarina",1.161],["Nabius",1.089]]}};
let eqItem=null;
const pautes=()=>(typeof draftHidden==="function"&&draftHidden())?[]:[...S.nutrition].filter(x=>x.from).sort((a,b)=>a.from.localeCompare(b.from));
function activePauta(){const t=todayISO(),l=pautes();let a=null;l.forEach(x=>{if(x.from<=t)a=x});return a||l[0]||null}
function nextPauta(){const t=todayISO();return pautes().find(x=>x.from>t)||null}
let nutShow=null;
function eqRowsFor(it){
  const T=EQ[it.eq]; if(!T) return null; const ref=T.rows.find(r=>r[0]===it.ref); if(!ref) return null;
  const base=it.g/ref[1];
  return T.rows.map(r=>({name:r[0],raw:Math.round(base*r[1]),ck:r[2]?Math.round(base*r[1]*r[2]):null,base:r[0]===it.ref}));
}
function eqSheet(){
  const it=eqItem; if(!it) return ""; const rows=eqRowsFor(it)||[]; const hasCk=rows.some(r=>r.ck!=null);
  return `<h3>${esc(it.name)} · ${fn(it.g,0)} g</h3><p class="sub">${esc(EQ[it.eq].t)}: qualsevol d'aquests pesos equival al de la pauta. Pesos en cru${hasCk?" (i cuit on s'indica)":""}.</p>
   <div class="tw"><table><thead><tr><th>Aliment</th><th class="r">Cru</th>${hasCk?'<th class="r">Cuit</th>':""}</tr></thead><tbody>
   ${rows.map(r=>`<tr class="eqrow"><td class="${r.base?"b":""}">${esc(r.name)}</td><td class="r num ${r.base?"b":""}">${r.raw} g</td>${hasCk?`<td class="r num">${r.ck!=null?r.ck+" g":"–"}</td>`:""}</tr>`).join("")}
   </tbody></table></div><div class="btns"><button id="sh-close">Tancar</button></div>`;
}
function renderNutricio(){
  const el=$("#v-nutricio"); const act=activePauta(), nxt=nextPauta(); const P=(nutShow==="next"&&nxt)?nxt:act;
  let h=`<div class="stack">${liveBanner()}<div class="vhead"><span class="lbl">${P?(P.from>todayISO()?(P===act&&!pautes().some(x=>x.from<=todayISO())?"La teva pauta · comença el ":"Propera pauta · des del "):"Pauta activa · des del ")+esc(fdate(P.from,{day:"numeric",month:"long",year:"numeric"})):"Alimentació"}</span><h1>El teu <em>menjar</em></h1></div>`;
  if(!P){el.innerHTML=h+`<div class="empty"><b>Encara no hi ha cap pauta</b>Quan el teu entrenador hi carregui la pauta, aquí veuràs els àpats i les equivalències de cada aliment.</div></div>`;return}
  const tg=P.targets||{};
  h+=`<div class="ph"><span class="pill">${esc(P.phase||"")}</span>${P.provisional?'<span class="pill w">Provisional</span>':""}<span class="lbl">${esc(P.source||"")}</span></div>`;
  if(nxt&&act&&nxt!==act) h+=`<button class="ghost" id="n-toggle">${P===act?"Veure la propera pauta: "+esc(nxt.title||"")+" ("+esc(fdate(nxt.from,{day:"numeric",month:"short"}))+")":"‹ Tornar a la pauta activa"}</button>`;
  h+=`<div class="mac"><div class="tile k"><div class="lbl">Kcal</div><div class="v">${fn(tg.kcal,0)}</div></div><div class="tile p"><div class="lbl">Proteïna</div><div class="v">${fn(tg.p,0)}<small> g</small></div></div>
    <div class="tile c"><div class="lbl">Hidrats</div><div class="v">${fn(tg.c,0)}<small> g</small></div></div><div class="tile g"><div class="lbl">Greixos</div><div class="v">${fn(tg.g,0)}<small> g</small></div></div></div>`;
  (P.meals||[]).forEach(m=>{
    h+=`<div class="card meal"><div class="mh"><h3>${esc(m.name)}${m.note?` <span class="lbl" style="font-family:var(--body)">· ${esc(m.note)}</span>`:""}</h3><span class="mm">${fn(m.kcal,0)} kcal · P ${fn(m.p,0)} · HC ${fn(m.c,0)} · G ${fn(m.g,0)}</span></div>
     ${(m.items||[]).map((it,k)=>{const can=!!eqRowsFor(it);return `<button class="food ${can?"":"noeq"}" ${can?`data-eq="${esc(m.name)}|${k}"`:""}><span style="min-width:0"><b>${esc(it.name)}</b>${it.hint?`<div class="sub" style="font-size:13px">${esc(it.hint)}</div>`:""}</span><span class="fg">${fn(it.g,0)}<small style="font-size:14px;color:var(--muted)"> g</small></span><span class="ar">${can?"›":""}</span></button>`}).join("")}</div>`});
  h+=`<p class="sub" style="font-size:13px">Toca un aliment per veure'n les equivalències. Pesos en cru.</p>`;
  if(P.supplements&&P.supplements.length) h+=`<details class="card"><summary>Suplements</summary><div class="tw"><table><tbody>${P.supplements.map(x=>`<tr><td><b>${esc(x.name)}</b></td><td>${esc(x.txt)}</td></tr>`).join("")}</tbody></table></div></details>`;
  if(P.tips&&P.tips.length) h+=`<details class="card"><summary>Consells generals</summary><ul class="tips">${P.tips.map(x=>`<li>${esc(x)}</li>`).join("")}</ul></details>`;
  el.innerHTML=h+`</div>`;
}
$("#v-nutricio").addEventListener("click",async e=>{
  const b=e.target.closest("button"); if(!b) return;
  if(b.id==="n-toggle"){nutShow=nutShow==="next"?null:"next";renderNutricio();window.scrollTo(0,0);return}
  if(b.dataset.eq){const [mn,k]=b.dataset.eq.split("|");const P=(nutShow==="next"&&nextPauta())||activePauta();const m=(P.meals||[]).find(x=>x.name===mn);if(!m)return;eqItem=m.items[+k];openSheet("eq");return}
});

/* ---------- INFORMES ---------- */
function md(t){
  const lines=esc(t).split(/\n/); let out="",list=false,tbl=[];
  const inl=s=>s.replace(/\*\*(.+?)\*\*/g,"<strong>$1</strong>");
  const flushT=()=>{ if(!tbl.length) return; const rows=tbl.filter(r=>!/^\|?\s*:?-{2,}/.test(r)).map(r=>r.replace(/^\||\|$/g,"").split("|").map(c=>inl(c.trim())));
    out+=`<div class="tw"><table><thead><tr>${rows[0].map(c=>`<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.slice(1).map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`; tbl=[]; };
  for(const l of lines){
    if(/^\s*\|/.test(l)){ if(list){out+="</ul>";list=false} tbl.push(l.trim()); continue } flushT();
    if(/^\s*[-•]\s+/.test(l)){ if(!list){out+="<ul>";list=true} out+="<li>"+inl(l.replace(/^\s*[-•]\s+/,""))+"</li>"; continue }
    if(list){out+="</ul>";list=false}
    if(/^#{1,4}\s+/.test(l)) out+="<h4>"+inl(l.replace(/^#+\s+/,""))+"</h4>"; else if(l.trim()) out+="<p>"+inl(l)+"</p>";
  }
  flushT(); if(list) out+="</ul>"; return out;
}
function renderInformes(){
  const el=$("#v-informes"); const list=[...S.reports].sort((a,b)=>(b.week||"").localeCompare(a.week||""));
  el.innerHTML=`<div class="stack">${liveBanner()}<div class="vhead"><span class="lbl">Setmanals</span><h1><em>Informes</em></h1></div>${autoReportCard()}${
    list.length?list.map(r=>`<article class="card report"><span class="lbl">${r.from==="ia"?`<span class="pill">🤖 ${esc(((window.QStore||{}).AI||{name:"Q"}).name)} · IA · revisat pel teu entrenador</span> `:""}Setmana del ${esc(r.week?fdate(r.week,{day:"numeric",month:"long"}):"–")}</span><h3 style="margin:4px 0 6px">${esc(r.title||"Informe setmanal")}</h3>${md(r.text||"")}</article>`).join("")
    :`<div class="empty"><b>Encara no hi ha informes</b>Cada diumenge hi trobaràs el resum de la setmana. Mentrestant, fes un cop d'ull a la <a href="#guia">guia ràpida</a>.</div>`}</div>`;
}

/* ---------- RELLOTGE I ARRENCADA ---------- */
function tick(){
  if(draft.startedAt&&!draft.id){const t=fmtClock((Date.now()-Date.parse(draft.startedAt))/1000);["#clk","#clk2","#clk3"].forEach(s=>{const e=$(s);if(e)e.textContent=t})}
  const r=$("#rest"), g=$("#restgo"), show=cur==="avui"&&inWorkout()&&!lastSaved&&draft.restEnd;
  if(!show){r.hidden=true;g.hidden=true;return}
  const now=Date.now(), left=(draft.restEnd-now)/1000;
  if(left<=0){
    if(!draft.restBeeped){
      if(-left>300){draft.restEnd=null;saveDraft();r.hidden=true;g.hidden=true;return}
      draft.restBeeped=now; saveDraft(); alarm(); bgNotify(); if(document.visibilityState==="visible"&&-left<1.5) restSrvOff(); }
    if(now-draft.restBeeped>15000){endRest();return}
    r.hidden=true;
    if(g.hidden){ g.innerHTML=`<div class="rg-in"><span class="rg-l">Descans acabat</span><b>Endavant!</b><span class="rg-n">${draft.restNext==="ex"?"Exercici següent":"Sèrie següent"}</span><button type="button" class="rg-btn">Som-hi</button></div>`; g.hidden=false; }
    return; }
  g.hidden=true;
  const s=Math.ceil(left);
  if(s<=3&&draft.restCd!==s){draft.restCd=s;cdBeep()}
  r.className="rest"+(s<=3?" soon":"");
  /* Es construeix una sola vegada i després només canvien el text i la campana: si es refà cada mig segon,
     un toc que cau just quan es redibuixa es perd al mòbil (2027-01-01) */
  if(!r.querySelector(".t")) r.innerHTML=`<span><span class="l">Descans</span><br><span class="t"></span></span><button data-r="add">+15 s</button><button data-r="skip">Saltar</button><button data-r="snd" class="snd"></button>`;
  const tx=fmtRest(left), te=r.querySelector(".t"); if(te.textContent!==tx) te.textContent=tx;
  const sb=r.querySelector('[data-r="snd"]'), on=soundOn(), ic=on?"🔔":"🔕";
  if(sb.textContent!==ic){sb.textContent=ic; sb.setAttribute("aria-label",on?"Silenciar l'alarma":"Activar el so de l'alarma"); sb.setAttribute("aria-pressed",on?"false":"true")}
  r.hidden=false;
}
setInterval(tick,500);
if(draft.startedAt) wake();
route(); renderPend();
/* ---------- GRUPS DE PESTANYES: una pestanya a la barra i un selector a dalt de la vista ---------- */
function GROUPS(){return (typeof CV==="function"&&CV())?[["rutines","progres"],["pauta","nutricio"],["setmana","any"],["pes","cos"]]:[["avui","progres"],["setmana","any"],["informes","cos","guia"]]}
const SUBLBL={avui:"Entrenament",rutines:"Rutines",progres:"Progrés",setmana:"Setmana",any:"Any",pauta:"Pauta",nutricio:"Menjar",pes:"Pes",informes:"Informes",cos:"Fotos i mesures",guia:"Guia"};
function groupOf(v){return GROUPS().find(g=>g.includes(v))||null}
function subNav(v){const g=groupOf(v); if(!g) return ""; if(v==="avui"&&(inWorkout()||lastSaved)) return "";
  return `<nav class="subnav" aria-label="Apartats">${g.map(x=>`<a href="#${x}" class="${x===v?"on":""}"${x===v?' aria-current="page"':""}>${SUBLBL[x]}</a>`).join("")}</nav>`}
{const FN={renderAvui:"avui",renderProgres:"progres",renderSetmana:"setmana",renderAny:"any",renderRutines:"rutines",renderPauta:"pauta",renderNutricio:"nutricio",renderPes:"pes",renderInformes:"informes",renderCos:"cos",renderGuia:"guia"};
 Object.keys(FN).forEach(n=>{const f=window[n]; if(typeof f!=="function") return;
  window[n]=function(){const r=f.apply(this,arguments); const el=document.getElementById("v-"+FN[n]);
    if(el&&!el.querySelector(":scope > .subnav")){const s=subNav(FN[n]); if(s) el.insertAdjacentHTML("afterbegin",s)} return r}});}
if(window.QStore) QStore.on("_view",()=>{ lastSaved=null; progEx=null; nutShow=null; repWeek=null; pe=null; Object.keys(S).forEach(k=>S[k]=[]); route(); });
(async()=>{
  const timer=setTimeout(()=>setStatus("Encara no es poden carregar les dades. Revisa la connexió; el que vegis pot no estar actualitzat."),10000);
  try{ db=window.qapp&&window.qapp.use?await window.qapp.use("db"):null }catch(e){db=null}
  if(!db){if(window.nxSplashOff) nxSplashOff();clearTimeout(timer);setStatus("La base de dades no està disponible en aquesta vista. Torna a obrir l'app amb connexió.");return}
  const sub=(col,order)=>{let q=db.collection(col); if(order) q=q.orderBy(order[0],order[1]);
    q.onSnapshot(snap=>{S[col]=snap.docs.map(d=>({id:d.id,...d.data()})); mergePend(col);
      if(!snap.metadata.fromCache){ready[col]=true; if(Object.values(ready).every(Boolean)){clearTimeout(timer);setStatus("")}}
      if(col==="intake"&&needIntake()&&cur!=="valoracio"){location.hash="valoracio";return}
      if(sheetKind) return; render(); if(window.nxSplashOff) nxSplashOff();},
    err=>{clearTimeout(timer);setStatus("No s'han pogut carregar les dades ("+col+"): "+err.message)});};
  restoreDraft(); flushPend();
  sub("exercises"); sub("sessions",["date","desc"]); sub("templates"); sub("reports",["week","desc"]); sub("bodyweight",["date","desc"]); sub("targets"); sub("nutrition"); sub("kcallog",["date","desc"]); sub("intake"); sub("programs"); sub("checkins"); sub("body",["date","desc"]);
})();

/* service worker */
if("serviceWorker" in navigator) window.addEventListener("load",()=>navigator.serviceWorker.register("sw.js").catch(()=>{}));
