/* NEXTUM · capa de dades local-primer amb sincronització a Supabase.
   API de col·leccions (collection/doc/set/update/delete/get/onSnapshot). Tot s'escriu primer al mòbil i es puja quan hi ha connexió.
   Multiusuari: l'entrenador pot "obrir" un client (Q.viewAs) i llavors llegeix i escriu les dades d'aquell client. */
(function(){
  const SB_URL="https://tsgvbxvrufuqlbzekmwd.supabase.co";
  const SB_KEY="sb_publishable_CIQ_0caYmCUsbustLjvTfg_qZR4At_K";
  const APP_URL=location.origin+location.pathname;
  // Abans que Supabase llegeixi l'enllaç del correu: és una invitació o un canvi de contrasenya?
  const AUTH_TYPE=(/[#&?]type=(invite|recovery|magiclink|signup)/.exec(location.hash+location.search)||[])[1]||null;
  const ENTRA=(new URLSearchParams(location.search).get("entra")||"").replace(/[^A-Za-z0-9_-]/g,"")||null; // enllaç d'accés per WhatsApp (safeLink a coach.js)
  const sb=window.supabase?window.supabase.createClient(SB_URL,SB_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:"implicit"}}):null;
  const L={get(k,d){try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}},del(k){try{localStorage.removeItem(k)}catch(e){}}};

  /* Col·leccions: què registra el client i què prepara l'entrenador */
  const CLIENT_COLS=["sessions","bodyweight","kcallog","drafts","intake","checkins","body"];
  const COACH_COLS=["exercises","templates","targets","programs","nutrition","reports"];
  /* v4 (2026-11-30): text sense IA ni calories, amb fotos, mesures i valoració; s'ha de tornar a acceptar. */
  const CONSENT_VERSION="v4-2026-11";
  /* Pantalla de consentiment (dades de salut): REACTIVADA el 2026-11-30 (auditoria de seguretat, troballa 1).
     Va lligada a public.consent_required() (Supabase): els dos interruptors han d'anar junts. */
  const CONSENT_ON=true;
  /* ELION (l'entrenador IA) APAGAT de cara al client mentre no hi ha consentiment (decisió de l'entrenador, 2026-11-20).
     Amaga el nom i els textos que diuen que una IA analitza les dades. Per tornar-lo a encendre, posa true aquí. */
  const AI_ON=false;
  const AI={name:"ELION",full:"ELION, el Performance Coach de NEXTUM",provider:"Claude, d'Anthropic PBC"};
  const APP_NAME="NEXTUM";
  // Logo NEXTUM (2026-12-03): monograma N vectoritzat del logo aprovat + nom en Archivo Expanded Black Italic (provisional fins al traçat propi).
  const LOGO='<span class="nxmark" role="img" aria-label="NEXTUM"><svg class="nxlogo" viewBox="0 0 894 425" aria-hidden="true"><polygon points="281,0 493,0 617,212 434,212 391,141 208,425 0,425" style="fill:var(--logo-n)"/><polygon points="691,0 894,0 783,171 593,171" style="fill:var(--logo-n)"/><polygon points="462,241 716,241 594,425 343,425" style="fill:var(--logo-s)"/></svg><span class="nxword" aria-hidden="true">NEXTUM</span></span>'; window.NX_LOGO=LOGO;
  const CONTROLLER={name:"Sergi Coma",role:"entrenador personal",contact:"sergicogu@gmail.com"};

  /* Termini confirmat per l'entrenador el 2026-11-30. NIF: no n'hi ha (no treballa com a autònom); es mostraria si no fos buit. */
  CONTROLLER.nif="";
  CONTROLLER.retention="Mentre tinguis la subscripció activa. Quan la cancel·lis, s'esborren en un termini màxim de 30 dies, llevat del que la llei obligui a conservar.";
  const Q={sb,uid:null,email:null,target:null,viewing:null,profile:null,consent:null,
    cache:L.get("q_cache",{}),out:L.get("q_out",[]),lastSync:L.get("q_last",null),synced:false,listeners:{},busy:false,pulling:false,
    CLIENT_COLS,COACH_COLS,CONSENT_VERSION,CONTROLLER,AI};
  window.QStore=Q;
  const ck=()=>Q.viewing?"q_cache_"+Q.viewing.id:"q_cache", lk=()=>Q.viewing?"q_last_"+Q.viewing.id:"q_last";
  const save=()=>{L.set(ck(),Q.cache);L.set("q_out",Q.out);L.set(lk(),Q.lastSync)};
  const emit=col=>{(Q.listeners[col]||[]).forEach(f=>{try{f()}catch(e){console.error(e)}});(Q.listeners["*"]||[]).forEach(f=>{try{f()}catch(e){}})};
  const emitAll=()=>Object.keys(Q.listeners).forEach(c=>{if(c!=="*"&&c!=="_out")emit(c)});
  const genId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,10);
  Q.canWrite=col=>Q.viewing?COACH_COLS.includes(col):(Q.isCoach()||CLIENT_COLS.includes(col));
  Q.isCoach=()=>!!(Q.profile&&Q.profile.role==="coach");
  Q.isClient=()=>!!(Q.profile&&Q.profile.role!=="coach");
  function write(col,id,data){
    if(Q.profile&&!Q.canWrite(col)){
      const e=new Error(Q.viewing?"Això només ho pot registrar el client":"Això ho prepara el teu entrenador"); e.readonly=true; return Promise.reject(e);
    }
    const u=Q.target||Q.uid;
    Q.cache[col]=Q.cache[col]||{};
    if(data==null) delete Q.cache[col][id]; else Q.cache[col][id]=data;
    Q.out=Q.out.filter(w=>!(w.col===col&&w.id===id&&(w.u||Q.uid)===u));
    Q.out.push({u,col,id,data:data==null?null:data,deleted:data==null,v:genId()});
    save(); emit(col); flush();
    return Promise.resolve();
  }
  function snap(col,ord){
    let docs=Object.entries(Q.cache[col]||{}).map(([id,d])=>({id,data:()=>d}));
    if(ord){const [f,dir]=ord;docs.sort((a,b)=>{const x=a.data()[f]??"",y=b.data()[f]??"";return (x<y?-1:x>y?1:0)*(dir==="desc"?-1:1)})}
    return {docs,metadata:{fromCache:!(Q.synced||Q.lastSync),hasPendingWrites:Q.out.length>0}};
  }
  function collection(col){
    let ord=null;
    const api={
      orderBy(f,dir){ord=[f,dir||"asc"];return api},
      onSnapshot(next){const f=()=>next(snap(col,ord));(Q.listeners[col]=Q.listeners[col]||[]).push(f);setTimeout(f,0);return()=>{Q.listeners[col]=Q.listeners[col].filter(x=>x!==f)}},
      doc(id){id=id||genId();return{
        id,path:col+"/"+id,
        set:d=>write(col,id,JSON.parse(JSON.stringify(d))),
        update:d=>write(col,id,Object.assign({},(Q.cache[col]||{})[id]||{},JSON.parse(JSON.stringify(d)))),
        delete:()=>write(col,id,null),
        get:async()=>{const d=(Q.cache[col]||{})[id];return{exists:!!d,id,data:()=>d}}
      }}
    };
    return api;
  }
  async function flush(){
    if(!sb||!Q.uid||Q.busy||!Q.out.length||navigator.onLine===false) return;
    Q.busy=true;
    try{
      while(Q.out.length){
        const batch=Q.out.slice(0,200);
        const rows=batch.map(w=>({user_id:w.u||Q.uid,col:w.col,id:w.id,data:w.data,deleted:w.deleted}));
        const {error}=await sb.from("docs").upsert(rows,{onConflict:"user_id,col,id"});
        if(error){
          // Permís denegat (p. ex. consentiment retirat): descarta el que no es pot pujar perquè no bloquegi la resta
          if(/row-level security|permission/i.test(error.message)&&batch.length===1){Q.out=Q.out.filter(w=>w.v!==batch[0].v);save();continue}
          if(/row-level security|permission/i.test(error.message)){ // prova d'un en un
            for(const w of batch){const r=await sb.from("docs").upsert([{user_id:w.u||Q.uid,col:w.col,id:w.id,data:w.data,deleted:w.deleted}],{onConflict:"user_id,col,id"});
              if(!r.error||/row-level security|permission/i.test(r.error.message)){Q.out=Q.out.filter(x=>x.v!==w.v)} else throw r.error}
            save(); continue;
          }
          throw error;
        }
        const done=new Set(batch.map(w=>w.v)); Q.out=Q.out.filter(w=>!done.has(w.v)); save();
      }
    }catch(e){console.warn("Sincronització pendent:",e.message||e)}
    Q.busy=false; emit("_out");
  }
  async function pull(){
    if(!sb||!Q.uid||Q.pulling||navigator.onLine===false) return; Q.pulling=true;
    const who=Q.target||Q.uid;
    try{
      let from=0,max=Q.lastSync,changed=new Set();
      for(;;){
        let q=sb.from("docs").select("col,id,data,deleted,updated_at").eq("user_id",who).order("updated_at",{ascending:true}).range(from,from+999);
        if(Q.lastSync) q=q.gt("updated_at",Q.lastSync);
        const {data,error}=await q; if(error) throw error;
        if((Q.target||Q.uid)!==who) break; // s'ha canviat de client mentre carregava
        for(const r of data){
          if(Q.out.some(w=>(w.u||Q.uid)===who&&w.col===r.col&&w.id===r.id)) continue;
          Q.cache[r.col]=Q.cache[r.col]||{};
          if(r.deleted||r.data==null) delete Q.cache[r.col][r.id]; else Q.cache[r.col][r.id]=r.data;
          changed.add(r.col); if(!max||r.updated_at>max) max=r.updated_at;
        }
        if(data.length<1000){ Q.lastSync=max; Q.synced=true; save(); changed.forEach(emit); if(!changed.size) emitAll(); break }
        from+=1000;
      }
    }catch(e){console.warn("No s'ha pogut actualitzar:",e.message||e)}
    Q.pulling=false;
  }
  Q.flush=flush; Q.pull=pull; Q.sync=async()=>{await flush();await pull()};
  Q.pendingCount=()=>Q.out.filter(w=>w.col!=="drafts").length;
  Q.on=(col,f)=>{(Q.listeners[col]=Q.listeners[col]||[]).push(f)};

  /* Entrenador: obrir les dades d'un client i tornar a les pròpies */
  function switchTo(v){
    save();
    Q.viewing=v; Q.target=v?v.id:null;
    Q.cache=L.get(ck(),{}); Q.lastSync=L.get(lk(),null); Q.synced=false; Q.pulling=false;
    document.body.classList.toggle("cv",!!v);
    emit("_view"); emitAll(); pull();
  }
  Q.viewAs=c=>{ if(!Q.isCoach()) return; switchTo({id:c.id,name:c.name||c.email,email:c.email}) };
  Q.viewSelf=()=>switchTo(null);
  Q.forgetClient=id=>{L.del("q_cache_"+id);L.del("q_last_"+id)};
  Q.rpc=async(fn,args)=>{const {data,error}=await sb.rpc(fn,args||{}); if(error) throw error; return data};
  Q.fn=async body=>{const {data,error}=await sb.functions.invoke("quadern",{body});
    if(error){let m=error.message; try{const j=await error.context.json(); if(j&&j.error) m=j.error}catch(e){} throw new Error(m)} if(data&&data.error) throw new Error(data.error); return data};
  /* Llegir directament col·leccions d'un altre usuari (per copiar rutines o pautes) */
  Q.fetchCol=async(user,cols)=>{const {data,error}=await sb.from("docs").select("col,id,data").eq("user_id",user).in("col",cols).eq("deleted",false); if(error) throw error; return data};
  Q.putDocs=async(user,rows)=>{const {error}=await sb.from("docs").upsert(rows.map(r=>({user_id:user,col:r.col,id:r.id,data:r.data,deleted:false})),{onConflict:"user_id,col,id"}); if(error) throw error};

  /* fotos */
  const assets={
    async upload(blob){
      if(!sb||!Q.uid) throw new Error("Cal connexió per pujar fotos");
      const path=Q.uid+"/"+genId()+".jpg";
      const {error}=await sb.storage.from("fotos").upload(path,blob,{contentType:blob.type||"image/jpeg",upsert:false});
      if(error) throw error;
      const url=sb.storage.from("fotos").getPublicUrl(path).data.publicUrl;
      return {id:path,url,sizeBytes:blob.size,contentType:blob.type};
    },
    async delete(id){ if(id&&String(id).startsWith(Q.uid+"/")) await sb.storage.from("fotos").remove([id]) },
    async list(){return {assets:[],usage:{}}}
  };

  /* notificacions push */
  const VAPID="BNPfX3sqH0FuahU4_tx7Z3Ij6Qm7CGQYiOe41LRHc78zUG-eEvFhDLcJUXTPgDl0EtJsA9cu3B2wh88KS8PSJwo";
  const b64=s=>{s=s.replace(/-/g,"+").replace(/_/g,"/");const r=atob(s+"===".slice((s.length+3)%4));return Uint8Array.from(r,c=>c.charCodeAt(0))};
  const standalone=()=>matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
  Q.push={
    supported:()=>"serviceWorker" in navigator&&"PushManager" in window&&"Notification" in window,
    standalone,
    async state(){
      if(!Q.push.supported()) return standalone()?"unsupported":"install";
      if(Notification.permission==="denied") return "denied";
      try{const r=await navigator.serviceWorker.ready;const s=await r.pushManager.getSubscription();return s&&Notification.permission==="granted"?"on":"off"}catch(e){return "off"}
    },
    async enable(){
      if(!sb||!Q.uid) throw new Error("Cal connexió");
      const perm=await Notification.requestPermission(); if(perm!=="granted") throw new Error(perm==="denied"?"denied":"Permís no concedit");
      const r=await navigator.serviceWorker.ready;
      let s=await r.pushManager.getSubscription();
      if(!s) s=await r.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64(VAPID)});
      const j=s.toJSON();
      const {error}=await sb.from("push_subs").upsert({endpoint:j.endpoint,user_id:Q.uid,p256dh:j.keys.p256dh,auth:j.keys.auth,ua:navigator.userAgent.slice(0,200)},{onConflict:"endpoint"});
      if(error) throw error; return "on";
    },
    async disable(){
      const r=await navigator.serviceWorker.ready; const s=await r.pushManager.getSubscription();
      if(s){ if(sb) await sb.from("push_subs").delete().eq("endpoint",s.endpoint); await s.unsubscribe() } return "off";
    },
    async test(){
      if(!sb||!Q.uid) throw new Error("Cal connexió");
      const {error}=await sb.rpc("push_test"); if(error) throw error;
    }
  };
  async function clearBadge(){
    try{ if(navigator.clearAppBadge) navigator.clearAppBadge() }catch(e){}
    if(sb&&Q.uid&&navigator.onLine!==false){ try{await sb.from("notifications").update({read_at:new Date().toISOString()}).eq("user_id",Q.uid).is("read_at",null)}catch(e){} }
  }
  Q.clearBadge=clearBadge;
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible") clearBadge()});

  /* sessió */
  let dbResolve; const dbReady=new Promise(r=>dbResolve=r);
  const DB={collection};
  let needPassword=AUTH_TYPE==="invite"||AUTH_TYPE==="recovery";
  async function loadProfile(){
    const {data:p,error}=await sb.from("profiles").select("id,name,role,coach_id,email").eq("id",Q.uid).maybeSingle();
    if(error) throw error;
    Q.profile=p; L.set("q_profile",p);
    if(p&&p.role!=="coach"){
      const {data:c}=await sb.from("consents").select("id,version,ai,accepted_at").eq("user_id",Q.uid).is("revoked_at",null).order("accepted_at",{ascending:false}).limit(1);
      Q.consent=(c&&c[0])||null; L.set("q_consent",Q.consent);
    } else Q.consent=null;
  }
  async function onSession(session){
    if(!session){Q.uid=null;showLogin();return}
    if(Q.uid&&Q.uid!==session.user.id){Q.cache={};Q.out=[];Q.lastSync=null;save()}
    Q.uid=session.user.id; Q.email=session.user.email; L.set("q_uid",Q.uid);
    clearBadge();
    if(needPassword){showPassword();return}
    try{await loadProfile()}catch(e){Q.profile=L.get("q_profile",null);Q.consent=L.get("q_consent",null)}
    if(Q.profile&&Q.profile.role==="coach"&&await needAal2()){showMfa();return}
    if(gate()) return;
    hideLogin();
    await Promise.race([Q.sync(),new Promise(r=>setTimeout(r,5000))]);
    dbResolve(DB);
  }
  /* Abans d'entrar: client sense entrenador o sense consentiment → pantalla corresponent */
  function gate(){
    const p=Q.profile; if(!p||p.role==="coach") return false;
    if(!p.coach_id){showNoCoach();return true}
    if(CONSENT_ON&&(!Q.consent||Q.consent.version!==CONSENT_VERSION||(AI_ON&&!Q.consent.ai))){showConsent(false);return true}
    return false;
  }
  window.qapp={use:async n=>n==="db"?dbReady:n==="assets"?assets:null};
  const lastUid=L.get("q_uid",null);
  const offlineEnter=()=>{Q.uid=lastUid;Q.profile=L.get("q_profile",null);Q.consent=L.get("q_consent",null);if(!gate())dbResolve(DB)};
  /* Arrencada ràpida (2026-11-27, VSCOMA_07): si el mòbil ja coneix l'usuari, s'entra a l'instant amb les dades guardades
     i la sessió, el perfil i la sincronització es comproven al darrere (onSession). No en enllaços d'accés o de contrasenya. */
  const fastEnter=!!(sb&&lastUid&&L.get("q_profile",null)&&!ENTRA&&!/access_token|type=|error/.test(location.hash));
  if(fastEnter) offlineEnter();
  if(!sb){ if(lastUid) offlineEnter(); else showLogin(); }
  else if(ENTRA) showEnter();
  else { sb.auth.getSession().then(({data})=>{
    if(data.session) onSession(data.session);
    else if(lastUid&&navigator.onLine===false) offlineEnter();
    else showLogin();
  }).catch(()=>{ if(lastUid) offlineEnter(); else showLogin() }); }
  if(sb) sb.auth.onAuthStateChange((ev,session)=>{
    if(ev==="PASSWORD_RECOVERY"){needPassword=true; if(session){Q.uid=session.user.id;Q.email=session.user.email} showPassword(); return}
    if(ev==="SIGNED_IN"&&session&&Q.uid!==session.user.id) onSession(session);
    if(ev==="SIGNED_OUT"){Q.uid=null;showLogin()} });
  window.addEventListener("online",()=>Q.sync());
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible") Q.sync(); else flush()});
  setInterval(()=>{if(document.visibilityState==="visible") Q.sync()},60000);

  /* ---------- pantalles d'accés ---------- */
  function screen(html){
    if(!document.body){document.addEventListener("DOMContentLoaded",()=>screen(html),{once:true});return null}
    let el=document.getElementById("login");
    if(!el){el=document.createElement("div");el.id="login";document.body.appendChild(el)}
    el.hidden=false; el.scrollTop=0; el.innerHTML=`<div class="lgin"><div class="lgbrand">${LOGO}</div>${html}</div>`; return el;
  }
  const $i=id=>document.getElementById(id);
  const msgTo=id=>t=>{const m=$i(id);if(m)m.textContent=t};
  function showLogin(){
    if(!screen(`<h1 id="lg-title">Entrar</h1>
      <form id="lg-form" class="stack">
        <label class="f"><span class="lbl">Correu</span><input id="lg-email" type="email" autocomplete="email" required></label>
        <label class="f"><span class="lbl">Contrasenya</span><input id="lg-pass" type="password" autocomplete="current-password" minlength="6" required></label>
        <button class="primary" id="lg-go" style="height:52px;font-size:17px">Entrar</button>
        <button type="button" class="plain" id="lg-reset" style="font-size:13px">He oblidat la contrasenya</button>
        <p class="sub" id="lg-msg" style="min-height:20px"></p>
        <p class="sub" style="font-size:13px">L'accés és per invitació del teu entrenador. Si t'ha convidat, obre l'enllaç del correu.</p>
      </form>`)){document.addEventListener("DOMContentLoaded",showLogin,{once:true});return}
    const msg=msgTo("lg-msg");
    if(!sb) msg("Cal connexió a internet per entrar el primer cop.");
    $i("lg-reset").onclick=async()=>{const e=$i("lg-email").value.trim();if(!e){msg("Escriu el teu correu primer");return}
      const {error}=await sb.auth.resetPasswordForEmail(e,{redirectTo:APP_URL});msg(error?error.message:"T'hem enviat un correu per canviar la contrasenya.")};
    $i("lg-form").onsubmit=async ev=>{ev.preventDefault();const email=$i("lg-email").value.trim(),password=$i("lg-pass").value;
      const b=$i("lg-go");b.disabled=true;msg("Entrant…");
      try{const {error}=await sb.auth.signInWithPassword({email,password});if(error)throw error}
      catch(e){msg(/Invalid login/i.test(e.message)?"Correu o contrasenya incorrectes.":/not confirmed/i.test(e.message)?"Encara has de confirmar el compte des del correu.":e.message)}
      b.disabled=false};
  }
  /* Enllaç de WhatsApp: no entra fins que la persona toca el botó (les vistes prèvies no toquen botons) */
  function showEnter(){
    if(!document.body){document.addEventListener("DOMContentLoaded",showEnter,{once:true});return}
    const rec=AUTH_TYPE==="recovery";
    screen(`<h1>${rec?"Nova contrasenya":"Benvinguda a NEXTUM"}</h1>
      <p class="sub">${rec?"Toca el botó per posar una contrasenya nova.":"Toca el botó per entrar i crear la teva contrasenya."}</p>
      <div class="stack"><button class="primary" id="en-go" style="height:52px;font-size:17px">${rec?"Continuar":"Entrar"}</button>
      <p class="sub" id="en-msg" style="min-height:20px"></p></div>`);
    const msg=msgTo("en-msg");
    $i("en-go").onclick=async()=>{const b=$i("en-go");b.disabled=true;msg("Entrant…");
      let r; try{ r=await sb.auth.verifyOtp({token_hash:ENTRA,type:AUTH_TYPE||"magiclink"}) }catch(e){ r={error:e} }
      if(r.error||!r.data||!r.data.session){b.disabled=false;msg("Aquest enllaç ja s'ha fet servir o ha caducat. Demana'n un de nou al teu entrenador.");return}
      needPassword=AUTH_TYPE==="invite"||AUTH_TYPE==="recovery";
      history.replaceState(null,"",APP_URL);
      if(Q.uid!==r.data.session.user.id) onSession(r.data.session); else if(needPassword) showPassword()};
  }
  function showPassword(){
    if(!screen(`<h1>${AUTH_TYPE==="recovery"?"Nova contrasenya":"Benvinguda a NEXTUM"}</h1>
      <p class="sub">${AUTH_TYPE==="recovery"?"Escriu la contrasenya nova.":"Crea una contrasenya per entrar a l'app a partir d'ara."}</p>
      <form id="pw-form" class="stack">
        <label class="f"><span class="lbl">Contrasenya (mínim 8 caràcters)</span><input id="pw-1" type="password" autocomplete="new-password" minlength="8" required></label>
        <label class="f"><span class="lbl">Repeteix-la</span><input id="pw-2" type="password" autocomplete="new-password" minlength="8" required></label>
        <button class="primary" id="pw-go" style="height:52px;font-size:17px">Desar i continuar</button>
        <p class="sub" id="pw-msg" style="min-height:20px"></p></form>`)) return;
    const msg=msgTo("pw-msg");
    $i("pw-form").onsubmit=async ev=>{ev.preventDefault();const a=$i("pw-1").value,b=$i("pw-2").value;
      if(a!==b){msg("Les dues contrasenyes no coincideixen");return}
      $i("pw-go").disabled=true;msg("Desant…");
      const {data,error}=await sb.auth.updateUser({password:a});
      if(error){msg(error.message);$i("pw-go").disabled=false;return}
      needPassword=false; history.replaceState(null,"",APP_URL);
      const {data:s}=await sb.auth.getSession(); Q.uid=null; onSession(s.session)};
  }
  /* Verificació en dos passos de l'entrenador (2026-12-01, CLIENTS_06): si té el codi activat i la sessió
     encara no l'ha posat (aal1), la base de dades no li deixa veure cap client: es demana el codi aquí. */
  async function needAal2(){ try{ const {data}=await sb.auth.mfa.getAuthenticatorAssuranceLevel(); return !!data&&data.nextLevel==="aal2"&&data.currentLevel!=="aal2" }catch(e){ return false } }
  function showMfa(){
    if(!document.body){document.addEventListener("DOMContentLoaded",showMfa,{once:true});return}
    if(!screen(`<h1>Codi de verificació</h1>
      <p class="sub">Obre l'app de codis (Contrasenyes de l'iPhone, Google o Microsoft Authenticator) i escriu el codi de 6 xifres de NEXTUM (o NEXFORM, si el vas activar abans del canvi de nom).</p>
      <form id="mf-form" class="stack">
        <label class="f"><span class="lbl">Codi</span><input id="mf-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
        <button class="primary" id="mf-go" style="height:52px;font-size:17px">Entrar</button>
        <p class="sub" id="mf-msg" style="min-height:20px"></p>
        <button type="button" class="plain" id="mf-out" style="font-size:13px">Tancar sessió</button></form>`)) return;
    const msg=msgTo("mf-msg");
    $i("mf-out").onclick=()=>Q.signOut();
    $i("mf-form").onsubmit=async ev=>{ev.preventDefault(); const code=$i("mf-code").value.replace(/\D/g,"");
      if(code.length!==6){msg("Han de ser 6 xifres");return}
      $i("mf-go").disabled=true; msg("Comprovant…");
      try{ const {data:l,error:e1}=await sb.auth.mfa.listFactors(); if(e1) throw e1;
        const f=(l.totp||[])[0]; if(!f) throw new Error("No hi ha cap codi activat en aquest compte");
        const {error}=await sb.auth.mfa.challengeAndVerify({factorId:f.id,code}); if(error) throw error;
        location.reload();
      }catch(e){ msg(/invalid|expired/i.test(e.message||"")?"Codi incorrecte o caducat. Torna-ho a provar amb el codi nou.":"No s'ha pogut: "+(e.message||e)); $i("mf-go").disabled=false; $i("mf-code").value="" }};
  }
  Q.mfa={
    async status(){ const {data,error}=await sb.auth.mfa.listFactors(); if(error) throw error; return (data.totp||[]).length?"on":"off" },
    async enroll(){ const {data:l}=await sb.auth.mfa.listFactors();
      for(const f of ((l&&l.all)||[]).filter(f=>f.status!=="verified")) await sb.auth.mfa.unenroll({factorId:f.id}).catch(()=>{});
      const {data,error}=await sb.auth.mfa.enroll({factorType:"totp",friendlyName:"NEXTUM "+new Date().toISOString().slice(0,10)}); if(error) throw error;
      return {id:data.id,qr:data.totp.qr_code,secret:data.totp.secret,uri:data.totp.uri} },
    async verify(id,code){ const {error}=await sb.auth.mfa.challengeAndVerify({factorId:id,code}); if(error) throw error }
  };
  function showNoCoach(){
    if(!document.body){document.addEventListener("DOMContentLoaded",showNoCoach,{once:true});return}
    if(!screen(`<h1>Compte sense entrenador</h1><p class="sub">Aquesta app funciona per invitació. Demana al teu entrenador que et convidi amb aquest correu: <b>${esc(Q.email||"")}</b>.</p>
      <button class="primary" id="nc-retry" style="height:52px">Ja m'ha convidat</button><button class="plain" id="nc-out">Tancar sessió</button>`)) return;
    $i("nc-retry").onclick=async()=>{await loadProfile().catch(()=>{}); if(!gate()){hideLogin();await Q.sync();dbResolve(DB)}};
    $i("nc-out").onclick=()=>Q.signOut();
  }
  function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
  /* ---------- Consentiment RGPD ---------- */
  /* Declaració de funció (es «puja» a dalt): l'entrada ràpida pot ensenyar la pantalla abans d'arribar aquí. */
  Q.consentText=consentHTML;
  function consentHTML(){ return `
    <div class="card stack" style="font-size:14px;line-height:1.45">
      <p><b>Responsable:</b> ${esc(CONTROLLER.name)}${CONTROLLER.nif?`, NIF ${esc(CONTROLLER.nif)}`:""}, ${esc(CONTROLLER.role)}. Contacte: ${esc(CONTROLLER.contact)}.</p>
      <p><b>Quines dades:</b> nom i correu; la valoració inicial (objectius, experiència, qüestionari de salut PAR-Q, lesions i molèsties); entrenaments (exercicis, càrregues, repeticions i notes); pes corporal, mesures i, si les puges, fotos de progrés; la pauta d'alimentació. La valoració, el pes, les mesures, les fotos i les notes sobre salut són <b>dades de salut</b> (categoria especial, art. 9 RGPD).</p>
      <p><b>Per a què:</b> planificar i seguir el teu entrenament i la teva alimentació i preparar-te un informe setmanal. No es fan servir per a res més, no es venen ni es cedeixen a ningú. Les fotos de progrés només les veieu tu i el teu entrenador.</p>
      <p><b>No és consell mèdic:</b> l'entrenament i la pauta no substitueixen el criteri d'un metge. Si tens una lesió, una malaltia o dolor, consulta-ho abans amb un professional sanitari i atura't si alguna cosa et fa mal.</p>
      ${AI_ON?`<p><b>Entrenador IA (${esc(AI.name)}):</b> el servei inclou ${esc(AI.full)}, un sistema d'intel·ligència artificial (${esc(AI.provider)}) que analitza les teves dades (fitxa, entrenaments, pes i alimentació) per proposar-te rutines, càrregues, pautes i missatges. <b>Cap proposta t'arriba sense que el teu entrenador la revisi i l'aprovi</b>, de manera que no hi ha decisions basades només en un tractament automatitzat (art. 22 RGPD). Els missatges de ${esc(AI.name)} sempre es mostren com a fets per IA. Anthropic hi actua com a encarregat del tractament i les dades es poden tractar fora de la UE (EUA) amb les garanties de l'art. 46 RGPD.</p>`:""}
      <p><b>Base legal:</b> el teu consentiment explícit (art. 6.1.a i 9.2.a RGPD i Llei orgànica 3/2018). Pots retirar-lo quan vulguis, sense que afecti el que s'hagi fet abans.</p>
      <p><b>On es guarden i qui hi intervé:</b> a Supabase, amb servidors a la UE (París), que actua com a encarregat del tractament. L'app s'allotja a GitHub Pages, que veu l'adreça IP en carregar-la però no guarda dades teves. Si actives les notificacions, el servei del teu mòbil (Google o Apple) les fa arribar xifrades.</p>
      <p><b>Quant de temps:</b> ${esc(CONTROLLER.retention)} Si esborres el compte des de ⚙︎, s'eliminen al moment totes les teves dades, fotos incloses.</p>
      <p><b>Els teus drets:</b> accés, rectificació, supressió, oposició, limitació i portabilitat, i retirar el consentiment quan vulguis. Des de ⚙︎ pots descarregar totes les teves dades o esborrar el compte. També pots escriure a ${esc(CONTROLLER.contact)}. Si creus que no es respecten, pots reclamar a l'Agència Espanyola de Protecció de Dades (aepd.es).</p>
    </div>`; }
  function showConsent(editing){
    if(!document.body){document.addEventListener("DOMContentLoaded",()=>showConsent(editing),{once:true});return} // entrada ràpida: encara no hi ha pàgina
    const cur=Q.consent;
    if(!screen(`<h1>Protecció de dades</h1><p class="sub">${cur&&!editing?"Hem actualitzat la informació sobre les teves dades. Llegeix-la i accepta-la per continuar.":"Abans de començar, llegeix com es tracten les teves dades."}</p>${consentHTML()}
      <form id="cs-form" class="stack" novalidate>
        <label class="chkl"><input type="checkbox" id="cs-adult" ${editing?"checked disabled":""} required> Tinc 18 anys o més.</label>
        <label class="chkl"><input type="checkbox" id="cs-health" ${editing?"checked disabled":""} required> Consenteixo expressament el tractament de les meves dades de salut per a aquestes finalitats.</label>
        ${AI_ON?`<label class="chkl"><input type="checkbox" id="cs-ai" ${editing?"checked disabled":""} required> Accepto que ${esc(AI.name)} (intel·ligència artificial) analitzi les meves dades per proposar-me entrenaments i pautes, sempre revisades pel meu entrenador.</label>`:""}
        ${editing?"":`<button class="primary" id="cs-go" style="height:52px;font-size:17px">Acceptar i continuar</button>`}
        <button type="button" class="plain" id="cs-no">${editing?"Tornar":"No accepto"}</button>
        <p class="sub" id="cs-msg" style="min-height:20px"></p></form>`)) return;
    const msg=msgTo("cs-msg");
    $i("cs-no").onclick=()=>{ if(editing){hideLogin();return} msg("Sense el consentiment no es pot fer servir l'app. Pots tancar la sessió o acceptar-lo."); const b=$i("cs-no"); if(b.dataset.c){Q.signOut();return} b.dataset.c="1"; b.textContent="Tancar sessió"; };
    $i("cs-form").onsubmit=async ev=>{ev.preventDefault();
      const adult=$i("cs-adult").checked, health=$i("cs-health").checked, ai=AI_ON&&!!($i("cs-ai")&&$i("cs-ai").checked);
      if(!adult||!health||(AI_ON&&!ai)){msg(AI_ON?"Cal marcar les tres caselles per fer servir l'app":"Cal marcar les dues caselles per fer servir l'app");return}
      $i("cs-go").disabled=true; msg("Desant…");
      try{
        if(cur){const r=await sb.from("consents").update({revoked_at:new Date().toISOString()}).eq("id",cur.id); if(r.error) throw r.error}
        const {data,error}=await sb.from("consents").insert({user_id:Q.uid,version:CONSENT_VERSION,health,adult,ai,user_agent:navigator.userAgent.slice(0,200)}).select("id,version,ai,accepted_at").single();
        if(error) throw error;
        Q.consent=data; L.set("q_consent",data); hideLogin();
        if(!editing){await Promise.race([Q.sync(),new Promise(r=>setTimeout(r,5000))]); dbResolve(DB)}
        emit("_view");
      }catch(e){msg("No s'ha pogut desar: "+e.message);$i("cs-go").disabled=false}};
  }
  Q.editConsent=()=>showConsent(true);
  Q.consentOn=CONSENT_ON;
  Q.aiOn=AI_ON;
  Q.deleteAccount=async()=>{await Q.fn({action:"delete_account"}); await sb.auth.signOut().catch(()=>{}); localStorage.clear(); location.replace(APP_URL)};
  function hideLogin(){const el=document.getElementById("login");if(el)el.hidden=true}
  Q.signOut=async()=>{await flush();if(sb)await sb.auth.signOut();
    Object.keys(localStorage).filter(k=>/^q_|^draft$|^pend$/.test(k)).forEach(k=>L.del(k)); location.reload()};
})();
