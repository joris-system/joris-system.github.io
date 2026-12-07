/* ══════════════════════════════════════════════════════════════════════
   JOR STUDIO — itinerary & proposal builder
   Runs entirely from disk. No server, no network, nothing leaves the machine.
   ══════════════════════════════════════════════════════════════════════ */
(function(){
"use strict";

/* ── 1. helpers ─────────────────────────────────────────────────────── */
const $  = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const el = (t,c,h) => { const e=document.createElement(t); if(c)e.className=c; if(h!=null)e.innerHTML=h; return e; };
const uid = () => Math.random().toString(36).slice(2,9);
const esc = s => String(s==null?"":s).replace(/[&<>"']/g,m=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[m]));
const nl2p = s => String(s||"").split(/\n{1,}/).map(t=>t.trim()).filter(Boolean);

function toast(msg,ms){ const t=$("#toast"); t.textContent=msg; t.classList.add("on");
  clearTimeout(t._t); t._t=setTimeout(()=>t.classList.remove("on"), ms||2600); }

function hex2rgb(h){ h=String(h||"#000").replace("#",""); if(h.length===3)h=h.split("").map(c=>c+c).join("");
  return [parseInt(h.slice(0,2),16),parseInt(h.slice(2,4),16),parseInt(h.slice(4,6),16)]; }
function rgb2hex(a){ return "#"+a.map(n=>Math.max(0,Math.min(255,Math.round(n))).toString(16).padStart(2,"0")).join(""); }
function mix(a,b,t){ const x=hex2rgb(a),y=hex2rgb(b); return rgb2hex([0,1,2].map(i=>x[i]+(y[i]-x[i])*t)); }

function download(name, blob){
  const u=URL.createObjectURL(blob), a=document.createElement("a");
  a.href=u; a.download=name; document.body.appendChild(a); a.click();
  setTimeout(()=>{ URL.revokeObjectURL(u); a.remove(); },400);
}
function slug(s){ return String(s||"proposal").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,60)||"proposal"; }

/* downscale an uploaded image so files stay sane */
function shrink(file, max, cb){
  const fr=new FileReader();
  fr.onload=()=>{ const im=new Image();
    im.onload=()=>{ let {width:w,height:h}=im; const s=Math.min(1,max/Math.max(w,h));
      w=Math.round(w*s); h=Math.round(h*s);
      const cv=el("canvas"); cv.width=w; cv.height=h;
      cv.getContext("2d").drawImage(im,0,0,w,h);
      cb(cv.toDataURL("image/jpeg",0.74)); };
    im.onerror=()=>toast("That image could not be read");
    im.src=fr.result; };
  fr.readAsDataURL(file);
}

const PHOTOS = window.JOR_PHOTOS||[];
const MARKS  = window.JOR_MARKS||{};
let FILM   = window.JOR_FILM||"";
const TMPL   = window.JOR_TEMPLATES||[];
const photoById = id => PHOTOS.find(p=>p.id===id);
/* which places each photograph is of, from the writing beside it in the past
   proposals (tools/tag_photos.py). A picture of the Cliffs taken on a Galway
   day is found under both.                                                */
const PHOTO_IX={}; ((window.JOR_PHOTO_INDEX||{}).photos||[]).forEach(p=>{ PHOTO_IX[p.id]=p; });
/* and the ones named here since: "this one is Dingle", "this is the Guinness
   Storehouse". Kept on this computer and sent to the shared library.      */
const TAG_KEY="jor.studio.phototags";
function localTags(){ try{ return JSON.parse(localStorage.getItem(TAG_KEY)||"{}"); }catch(e){ return {}; } }
function saveTag(id, places, name){
  const all=localTags(); all[id]={id:id, places:places, name:name||""};
  try{ localStorage.setItem(TAG_KEY, JSON.stringify(all)); }catch(e){}
  PHOTO_IX[id]=all[id];
}
Object.values(localTags()).forEach(t=>{ PHOTO_IX[t.id]=t; });
function photoPlaces(p){
  const x=PHOTO_IX[p.id];
  if(x && (x.places||[]).length) return x.places;
  /* one kept in the shared library carries its places in one cell */
  return String(p.place||"").split(/\s*;\s*/).filter(Boolean);
}

/* ── 2. document model ──────────────────────────────────────────────── */
const LS = "jor.studio.doc.v1";

function blankDoc(){
  return {
    v:1,
    meta:{ client:"", ref:"", title:"", kicker:"Itinerary & pricing proposal", subtitle:"",
           startDate:"",
           destination:"", dates:"", prepared:"", validity:"", groupsize:"",
           intro:"", cName:"", cEmail:"", cPhone:"+353 21 4385 700", team:[], tripType:"touring",
           coName:"JOR Ireland", coWeb:"jorireland.com",
           rateNote:"", terms:DEFAULT_TERMS, closing:DEFAULT_CLOSING },
    glance:[], days:[], tiers:[], lines:[], sessions:[],
    included:[], optional:[], pins:[], routeGeom:null,
    design:{ lang:"en", dayPage:"0", dayExtras:"1", fill:"1", fillNote:"", route:"auto", roads:"1", film:"1", acc:"#00A66E", gold:"#B08D2E", ink:"#13251E",
             disp:"Cambria, Georgia, serif", body:"'Segoe UI', system-ui, Arial, sans-serif",
             badge:"1", prog:"1", band:"1", rates:"1" }
  };
}
const DEFAULT_TERMS = "This is a quotation only. All services are subject to availability at the time of booking. Prices are subject to change depending on the VAT rate, and may be subject to a surcharge due to increased fuel, energy and general inflation costs. Tips and porterage are not included.";
const DEFAULT_CLOSING = "Every element of this programme can be swapped, extended or dropped to suit your group. Timings are indicative and will be confirmed once numbers, flight schedules and meeting requirements are finalised. Tell us what you would change and we will rebuild it around you.";

/* ── the proposal's language ─────────────────────────────────────────
   Every word the PDF and the website print on their own, in English and in
   French. The French is JOR's own wherever its French proposals had a word
   for it: "Le prix comprend", "En option avec supplément", "Notre réf.",
   "À partir de", "Merci de nous faire confiance !" and the terms below.
   The editor itself stays in English. What anyone has written stays as it
   is when the language changes; only the studio's own words follow it.   */
const DEFAULT_TERMS_FR = "Veuillez noter que les prix sont soumis à disponibilité mais sont également susceptibles de changer selon le taux de TVA. Les tarifs peuvent également faire l’objet d’une surtaxe en raison de l’augmentation du coût du carburant, de l’énergie et des taux d’inflation généraux associés à ces coûts. Nos offres ne comprennent pas le pourboire au guide et au chauffeur sur place.";
const DEFAULT_CLOSING_FR = "Merci de nous informer si vous désirez que nous vérifiions la disponibilité et le tarif selon la date retenue.";
const LANGS = {
  en:{ lang:"en", locale:"en-IE", colon:": ", and:"and", day:"Day",
       kicker:"Itinerary & pricing proposal", itinerary:"Itinerary",
       itinProposal:"Itinerary Proposal", priceProposal:"Pricing Proposal",
       rates:"Rates", costIncludes:"Cost includes", optional:"Optional", optionalExtras:"Optional extras",
       prepared:"Prepared", consultant:"Your consultant", email:"Email", phone:"Telephone", online:"Online",
       ourRef:"Our ref", ourReference:"Our reference", preparedFor:"Prepared for", dates:"Dates",
       indicative:"Indicative rate", groupSize:"Group size", perPerson:"Per person", basis:"Basis",
       route:"The route", routeKick:"Charting the course", included:"Included", whatIncluded:"What is included",
       contact:"Contact", contents:"Contents", openContents:"Open contents", closeContents:"Close contents",
       skip:"Skip", talk:"Let us talk it through", mapAlt:"Map of Ireland",
       blessing:"May the road rise up to meet you, may the wind be always at your back, and may the sun shine warm upon your face.",
       blessingNote:"An old Irish blessing", contacts:"Your contacts",
       terms:DEFAULT_TERMS, closing:DEFAULT_CLOSING,
       glance:{Destination:"Destination", Duration:"Duration", "Group size":"Group size", From:"From", "Meeting space":"Meeting space"},
       duration:n=>n+" day"+(n===1?"":"s")+(n>1?(", "+(n-1)+" night"+(n===2?"":"s")):""),
       sessions:n=>n+" session"+(n===1?"":"s") },
  fr:{ lang:"fr", locale:"fr-FR", colon:" : ", and:"et", day:"Jour",
       kicker:"Votre voyage", itinerary:"Votre itinéraire",
       itinProposal:"Votre itinéraire", priceProposal:"Le prix",
       rates:"Le prix", costIncludes:"Le prix comprend", optional:"En option avec supplément", optionalExtras:"En option avec supplément",
       prepared:"Préparé le", consultant:"Votre contact", email:"E-mail", phone:"Téléphone", online:"Site internet",
       ourRef:"Notre réf.", ourReference:"Notre réf.", preparedFor:"Programme conçu pour", dates:"Dates",
       indicative:"À partir de", groupSize:"Participants", perPerson:"Par personne", basis:"Base",
       route:"Le parcours", routeKick:"Votre voyage", included:"Le prix comprend", whatIncluded:"Le prix comprend",
       contact:"Contact", contents:"Sommaire", openContents:"Ouvrir le sommaire", closeContents:"Fermer le sommaire",
       skip:"Passer", talk:"Merci de nous faire confiance !", mapAlt:"Carte de l’Irlande",
       blessing:"Que la route s’élève à votre rencontre, que le vent souffle toujours dans votre dos, et que le soleil brille chaud sur votre visage.",
       blessingNote:"Vieille bénédiction irlandaise", contacts:"Vos contacts",
       terms:DEFAULT_TERMS_FR, closing:DEFAULT_CLOSING_FR,
       glance:{Destination:"Destination", Duration:"Durée", "Group size":"Participants", From:"À partir de", "Meeting space":"Salle de réunion"},
       duration:n=>n+" jour"+(n>1?"s":"")+(n>1?" / "+(n-1)+" nuit"+(n>2?"s":""):""),
       sessions:n=>n+" réunion"+(n>1?"s":"") }
};
function T(k){
  const L=LANGS[(doc && doc.design && doc.design.lang)==="fr" ? "fr" : "en"];
  return (k in L) ? L[k] : LANGS.en[k];
}
/* a default the studio wrote, in either language, prints in the current one */
function byLang(v,k){ return (v && (v===LANGS.en[k] || v===LANGS.fr[k])) ? T(k) : v; }
function syncLangDefaults(){
  const cur=T("lang"), other=cur==="fr"?"en":"fr", m=doc.meta;
  ["terms","closing","kicker"].forEach(k=>{ if(m[k]===LANGS[other][k]) m[k]=LANGS[cur][k]; });
}
function paintLang(){
  $$(".langsw button").forEach(b=>b.classList.toggle("on", b.dataset.lang===T("lang")));
}
function setLang(lang){
  const from=T("lang"), to=lang==="fr"?"fr":"en";
  if(from===to) return;
  const A=LANGS[from], Bl=LANGS[to];
  doc.days.forEach((d,i)=>{
    if(new RegExp("^"+A.day+"\\s*\\d+$","i").test(d.label||"")) d.label=Bl.day+" "+String(i+1).padStart(2,"0"); });
  (doc.glance||[]).forEach(g=>{ for(const k in A.glance) if(g.k===A.glance[k]) g.k=Bl.glance[k]; });
  doc.design.lang=to;
  syncLangDefaults();
  renderAll(); saveSoon(); paintLang();
  toast(to==="fr" ? "Proposal now in French. Anything you have written stays as it is."
                  : "Proposal now in English. Anything you have written stays as it is.");
  offerSwap(to);
}
$$(".langsw button").forEach(b=>b.onclick=()=>setLang(b.dataset.lang));
/* a trip saved by the Itinerary Reader says which language it is in */
function migrateLang(d){
  if(d && d.meta && d.meta.lang && !(d.design && d.design.lang)){
    d.design=Object.assign({}, d.design||{}, {lang:d.meta.lang});
    if(d.meta.lang==="fr") (d.days||[]).forEach(day=>{
      if(/^Day\s*\d+$/i.test(day.label||"")) day.label=day.label.replace(/^Day/i,"Jour"); });
  }
  return d;
}

function sampleDoc(){ return blankDoc(); }   /* the example proposal is left out of the JORIS copy */

let doc = blankDoc();

/* ── 3. persistence ─────────────────────────────────────────────────── */
/* The same photograph is usually used in several places. Stored naively that
   means several copies of the same base64 string, which triples the size of
   the autosave and of the saved file. pack/unpack lift every image into one
   shared table and leave "@a3" style references behind.                     */
function packDoc(src){
  const map=new Map(), assets={};
  const put=s=>{ if(typeof s!=="string" || s.slice(0,5)!=="data:") return s;
    if(!map.has(s)){ const k="a"+map.size; map.set(s,k); assets[k]=s; }
    return "@"+map.get(s); };
  const d=JSON.parse(JSON.stringify(src));
  (d.days||[]).forEach(day=>(day.items||[]).forEach(it=>(it.photos||[]).forEach(p=>{ p.src=put(p.src); })));
  d.assets=assets; d.packed=1;
  return d;
}
function unpackDoc(d){
  if(!d || !d.packed) return d;
  const a=d.assets||{};
  const get=s=>(typeof s==="string" && s[0]==="@") ? (a[s.slice(1)]||"") : s;
  (d.days||[]).forEach(day=>(day.items||[]).forEach(it=>(it.photos||[]).forEach(p=>{ p.src=get(p.src); })));
  delete d.assets; delete d.packed;
  return d;
}

let saveT=null;
function save(){ try{ paintSteps(); renderChecklist(); jobSoon(); paintSaveState(); }catch(e){}
  try{ localStorage.setItem(LS, JSON.stringify(packDoc(doc)));
    const i=$("#autosaveInfo"); if(i) i.textContent="Autosaved "+new Date().toLocaleTimeString("en-IE",{hour:"2-digit",minute:"2-digit"})+" in this browser.";
  }catch(e){ toast("Autosave failed — the proposal is large. Use Save working file."); } }
function saveSoon(){ clearTimeout(saveT); saveT=setTimeout(save,600); }
function load(){
  try{ const raw=localStorage.getItem(LS); if(!raw) return false;
    const d=unpackDoc(JSON.parse(raw)); if(!d||!d.meta) return false;
    migrateGreen(d); migrateAreas(d); migrateLang(d); migrateOptional(d);
    doc=Object.assign(blankDoc(), d); doc.design=Object.assign(blankDoc().design, d.design||{});
    doc.meta=Object.assign(blankDoc().meta, d.meta||{}); return true;
  }catch(e){ return false; }
}

/* ── dates ───────────────────────────────────────────────────────────
   One start date is enough: every day takes its own date from it, and the
   range printed on the cover writes itself.                             */
function dayDateObj(i){
  const s=doc.meta.startDate; if(!s) return null;
  const d=new Date(s+"T12:00:00"); if(isNaN(d)) return null;
  d.setDate(d.getDate()+i); return d;
}
function dayDateShort(i){
  const d=dayDateObj(i); if(!d) return "";
  return d.toLocaleDateString(T("locale"),{weekday:"short",day:"numeric",month:"short"});
}
/* the cover list is tight, so it takes the short form: "10 Dec" */
function dayDateTiny(i){
  const d=dayDateObj(i); if(!d) return "";
  return d.toLocaleDateString(T("locale"),{day:"numeric",month:"short"});
}
function dateRange(){
  const n=doc.days.length, a=dayDateObj(0), b=dayDateObj(n-1);
  if(!a||!b||!n) return "";
  const mon=d=>d.toLocaleDateString(T("locale"),{month:"long"});
  if(a.getFullYear()===b.getFullYear() && a.getMonth()===b.getMonth())
    return a.getDate()+" – "+b.getDate()+" "+mon(b)+" "+b.getFullYear();
  if(a.getFullYear()===b.getFullYear())
    return a.getDate()+" "+mon(a)+" – "+b.getDate()+" "+mon(b)+" "+b.getFullYear();
  return a.getDate()+" "+mon(a)+" "+a.getFullYear()+" – "+b.getDate()+" "+mon(b)+" "+b.getFullYear();
}
/* the regions the itinerary actually visits */
function itineraryDestination(){
  const areas=[];
  doc.days.forEach(d=>(d.items||[]).forEach(it=>{
    if(it.place && it.place!=="Any" && areas.indexOf(it.place)<0) areas.push(it.place); }));
  return areas.join(", ");
}
/* the places worth naming: the ones marked as the feature of a day first,
   then anything with a link or a photograph, and never the plumbing        */
const PLUMBING=/^(arrive|depart|breakfast|hotel check|airport transfer|meeting session|conference session|transfer|check ?in|welcome reception|at leisure|afternoon and evening|farewell)/i;
function notableNames(limit){
  const out=[];
  const push=t=>{
    let n=(t||"").trim();
    if(!n || PLUMBING.test(n)) return;
    n=n.split(/[,—–]/)[0].trim().replace(/^(optional\s*[—–-]?\s*|visit to |a visit to )/i,"");
    if(n.length>34 || n.length<3) return;
    if(out.indexOf(n)<0) out.push(n);
  };
  doc.days.forEach(d=>(d.items||[]).forEach(it=>{ if(it.feat) push(it.title===d.title ? "" : it.title); }));
  doc.days.forEach(d=>(d.items||[]).forEach(it=>{
    if(!it.feat && (it.link || (it.photos||[]).length)) push(it.title===d.title ? "" : it.title); }));
  doc.days.forEach(d=>(d.items||[]).forEach(it=> push(it.title===d.title ? "" : it.title)));
  return out.slice(0, limit||3);
}
function listOut(a){
  if(!a.length) return "";
  if(a.length===1) return a[0];
  return a.slice(0,-1).join(", ")+" "+T("and")+" "+a[a.length-1];
}
const WORDS=["","one","two","three","four","five","six","seven","eight","nine","ten",
             "eleven","twelve","thirteen","fourteen"];
function itineraryTitle(){
  const n=doc.days.length; if(!n) return "";
  const a=itineraryDestination().split(", ").filter(Boolean);
  const named=listOut(a);
  /* name the places while the headline still reads as a headline */
  const fits=a.length && a.length<=3 && named.length<=40;
  if(T("lang")==="fr"){
    /* the way JOR's French proposals put it: "8 jours / 7 nuits" */
    return (fits ? named : "Irlande")+" — "+T("duration")(n);
  }
  const head=(WORDS[n]||String(n)); const cap=head.charAt(0).toUpperCase()+head.slice(1);
  const stay=cap+" day"+(n===1?"":"s");
  if(!a.length) return stay+" in Ireland";
  if(fits) return stay+" in "+named;
  return stay+" across Ireland";
}
/* a line that names what the trip is actually built around */
function itineraryStrapline(){
  const a=itineraryDestination().split(", ").filter(Boolean);  /* fallback only */
  const names=notableNames(3);
  let meets=0;
  doc.days.forEach(d=>(d.items||[]).forEach(it=>{
    if(/meeting|conference|réunion|reunion|séminaire|seminaire|congrès/i.test(it.title||"")) meets++; }));
  let out = names.length ? listOut(names)
          : a.length    ? listOut(a)
          : "";
  if(!out) return "";
  if(meets) out += T("lang")==="fr"
    ? ", avec "+meets+" réunion"+(meets===1?"":"s")+" prévue"+(meets===1?"":"s")
    : ", with "+(WORDS[meets]||meets)+" meeting session"+(meets===1?"":"s")+" built in";
  return out+".";
}

/* Fill in anything the itinerary can answer for itself. A field is only
   rewritten while it still holds what we last put there, so anything typed
   by hand is left alone.                                                 */
function autoFields(){
  syncLangDefaults(); paintLang();
  const m=doc.meta;
  const dr=dateRange();
  if(dr && (!m.dates || m.dates===m._datesAuto)){ m.dates=dr; m._datesAuto=dr; }
  const de=itineraryDestination();
  if(de && (!m.destination || m.destination===m._destAuto)){ m.destination=de; m._destAuto=de; }
  const ti=itineraryTitle();
  if(ti && (!m.title || m.title===m._titleAuto)){ m.title=ti; m._titleAuto=ti; }
  const st=itineraryStrapline();
  if(st && (!m.subtitle || m.subtitle===m._subAuto)){ m.subtitle=st; m._subAuto=st; }
  const g=doc.glance.find(x=>/^destination$/i.test(x.k||""));
  if(g && de && (!g.v || g.v===m._destAuto)) g.v=de;
  syncMetaInputs();
}
/* keep the boxes on the Proposal tab showing what the itinerary just decided,
   without disturbing a field somebody is typing in */
function syncMetaInputs(){
  ["dates","destination","title","subtitle","kicker","terms","closing"].forEach(k=>{
    const el2=document.querySelector('[data-m="'+k+'"]');
    if(el2 && el2!==document.activeElement && el2.value!==(doc.meta[k]||""))
      el2.value=doc.meta[k]||"";
  });
  const gl=$("#glanceList");
  if(gl && !gl.contains(document.activeElement)) renderGlance();
}

/* ── 4. tabs ────────────────────────────────────────────────────────── */
$$(".tab").forEach(b=>b.onclick=()=>{
  $$(".tab").forEach(x=>x.classList.toggle("on",x===b));
  $$(".work").forEach(w=>w.classList.toggle("on", w.dataset.w===b.dataset.t));
  if(b.dataset.t==="design") renderLinks();
  if(b.dataset.t==="export") renderChecklist();
  window.scrollTo(0,0);
});

/* ── 5. proposal tab ────────────────────────────────────────────────── */
function bindMeta(){
  $$("[data-m]").forEach(inp=>{
    inp.value = doc.meta[inp.dataset.m]||"";
    /* a proposal made before the kind of trip existed is a touring one */
    if(inp.tagName==="SELECT" && !inp.value){ inp.value=inp.options[0].value; doc.meta[inp.dataset.m]=inp.value; }
    inp.oninput = () => {
      doc.meta[inp.dataset.m]=inp.value;
      if(inp.dataset.m==="startDate"){
        const r=dateRange();
        if(r){ doc.meta.dates=r; doc.meta._datesAuto=r; }
        bindMeta(); renderDays();
      }
      saveSoon();
    };
  });
  $$("[data-d]").forEach(inp=>{
    inp.value = doc.design[inp.dataset.d]||"";
    inp.oninput = () => { doc.design[inp.dataset.d]=inp.value; saveSoon();
      if(inp.dataset.d==="layout") renderCover();
      if(inp.dataset.d==="route"){ if(inp.value==="auto"){ doc.pins=[]; rebuildPins(); } renderPins(); } };
  });
}
function renderCover(){
  const b=$("#coverPrev");
  b.innerHTML = MARKS.cover ? '<img src="'+MARKS.cover+'">'
    : '<div style="display:grid;place-items:center;height:100%;color:var(--ink-3);font-size:12px">No cover</div>';
}

/* ── the map on the house cover ─────────────────────────────────────── */
function renderPins(){
  const chk=$("#roadChk"); if(chk) chk.checked = doc.design.roads==="1";
  roadStatus();
  const box=$("#mapEdit"); if(!box) return;
  box.innerHTML="";
  const wrap=el("div"); wrap.style.cssText="position:relative;width:100%";
  const img=el("img"); img.src=MARKS.map||""; img.alt="Ireland";
  img.style.cssText="width:100%;display:block;opacity:.8;pointer-events:none";
  wrap.append(img);
  const layer=el("div");
  layer.style.cssText="position:absolute;inset:0;pointer-events:none";
  layer.innerHTML=mapSvg(doc.pins||[], {});
  wrap.append(layer);
  const labels=[]; let li=0;
  (doc.pins||[]).forEach((p,i)=>{
    if(p.ret) return;
    const d=el("div");
    d.style.cssText="position:absolute;left:"+p.x+"%;top:"+p.y+"%;width:16px;height:16px;margin:-8px 0 0 -8px;"+
      "border-radius:50%;cursor:pointer";
    d.title="Remove "+(p.label||"pin");
    d.onclick=e=>{ e.stopPropagation(); doc.pins.splice(i,1);
      doc.design.route="manual"; doc.routeGeom=null; bindMeta(); renderPins(); saveSoon(); };
    wrap.append(d);
    labels[i]=p.label ? (layer.querySelectorAll("text[font-size='11']")[li++]||null) : null;
  });
  wrap.onclick=e=>{
    const r=img.getBoundingClientRect();
    const x=+(((e.clientX-r.left)/r.width)*100).toFixed(1);
    const y=+(((e.clientY-r.top)/r.height)*100).toFixed(1);
    (doc.pins=doc.pins||[]).push({x,y,label:"",side:"auto"});
    doc.design.route="manual"; doc.routeGeom=null; bindMeta(); renderPins(); saveSoon();
  };
  box.append(wrap);

  const list=$("#pinList"); list.innerHTML="";
  if(!(doc.pins||[]).filter(p=>!p.ret).length){
    list.innerHTML='<p class="mini">No destinations pinned yet. Add one from the list, or click the map.</p>';
  }
  (doc.pins||[]).forEach((p,i)=>{
    if(p.ret) return;                 /* a return leg has no stop of its own to edit */
    const r=el("div","listrow");
    const nm=el("input","in"); nm.placeholder="Label"; nm.value=(p.label||"").replace(/\n/g," / ");
    const lbl=labels[i];
    nm.oninput=()=>{ p.label=nm.value.replace(/\s*\/\s*/g,"\n"); if(lbl) lbl.textContent=nm.value; saveSoon(); };
    const sd=el("select","in"); sd.style.maxWidth="150px";
    sd.innerHTML='<option value="auto">Name: clear of the line</option>'+
      '<option value="r">Name to the right</option><option value="l">Name to the left</option>'+
      '<option value="u">Name above</option><option value="d">Name below</option>';
    sd.value=p.side||"auto"; sd.onchange=()=>{ p.side=sd.value; renderPins(); saveSoon(); };
    const x=el("button","btn icn dngr","✕"); x.onclick=()=>{ doc.pins.splice(i,1); renderPins(); saveSoon(); };
    r.append(nm,sd,x); list.append(r);
  });
}
$("#pinRebuild").onclick=()=>{
  if(doc.design.route==="manual"){ doc.design.route="auto"; bindMeta(); }
  doc.pins=[]; 
  if(rebuildPins()){ renderPins(); saveSoon();
    if(doc.design.roads==="1") snapRouteToRoads(true);
    toast("Map rebuilt from the itinerary"); }
  else toast("Nothing in the itinerary has a place on the map yet");
};
$("#roadChk").onchange=e=>{
  doc.design.roads = e.target.checked ? "1" : "0";
  if(e.target.checked) snapRouteToRoads(false);
  else { doc.routeGeom=null; renderPins(); roadStatus(); }
  saveSoon();
};
function fillPinPresets(){
  const s=$("#pinPreset"); if(!s) return;
  s.innerHTML='<option value="">Add a destination…</option>'+
    PLACES.map((p,i)=>'<option value="'+i+'">'+esc(p.name)+'</option>').join("");
  s.onchange=()=>{
    const p=PLACES[+s.value]; s.value="";
    if(!p) return;
    (doc.pins=doc.pins||[]).push({x:p.x,y:p.y,label:p.name,side:"auto"});
    doc.design.route="manual"; doc.routeGeom=null; bindMeta(); renderPins(); saveSoon();
    toast(p.name+" added — the map is now yours to manage");
  };
}
function renderGlance(){
  const w=$("#glanceList"); w.innerHTML="";
  doc.glance.forEach((g,i)=>{
    const r=el("div","listrow");
    const a=el("input","in"); a.placeholder="Label"; a.value=g.k||""; a.style.maxWidth="34%";
    const b=el("input","in"); b.placeholder="Value"; b.value=g.v||"";
    a.oninput=()=>{g.k=a.value;saveSoon()}; b.oninput=()=>{g.v=b.value;saveSoon()};
    const x=el("button","btn icn dngr","✕"); x.onclick=()=>{doc.glance.splice(i,1);renderGlance();saveSoon()};
    r.append(a,b,x); w.append(r);
  });
}
$("#glanceAdd").onclick=()=>{ doc.glance.push({k:"",v:""}); renderGlance(); saveSoon(); };
$("#glanceAuto").onclick=()=>{
  const set=(k,v)=>{ if(!v) return;
    const row=doc.glance.find(g=>(g.k||"").toLowerCase()===k.toLowerCase());
    if(row) row.v=v; else doc.glance.push({k:k,v:v}); };
  const areas=[]; doc.days.forEach(d=>(d.items||[]).forEach(it=>{
    if(it.place && it.place!=="Any" && areas.indexOf(it.place)<0) areas.push(it.place); }));
  const n=doc.days.length;
  const G=T("glance");
  set(G.Destination, areas.join(", ") || doc.meta.destination);
  if(n) set(G.Duration, T("duration")(n));
  set(G["Group size"], doc.meta.groupsize);
  if(doc.tiers.length) set(G.From, doc.tiers[doc.tiers.length-1].b);
  const meet=[]; doc.days.forEach(d=>(d.items||[]).forEach(it=>{
    if(/meeting|conference/i.test(it.title||"") && it.time) meet.push(it.time); }));
  if(meet.length) set(G["Meeting space"], T("sessions")(meet.length));
  renderGlance(); saveSoon();
  toast("Filled in from the itinerary — edit anything that is not right");
};

/* ── 6. itinerary ───────────────────────────────────────────────────── */
const openDays = new Set();

function renderDays(){
  syncMap();                       /* the map always follows the itinerary */
  autoFields();                    /* dates and destination follow it too  */
  const w=$("#days"); w.innerHTML="";
  $("#dayCount").textContent = doc.days.length + (doc.days.length===1?" day":" days");
  doc.days.forEach((d,di)=>{
    const box=el("div","day"+(openDays.has(d.id)?" open":""));
    const h=el("div","day-h");
    /* the collapsed row names every location, so nothing in the document is
       hidden behind a closed card */
    const names=d.items.map(i=>i.title).filter(Boolean).join(" · ");
    const wc=d.items.reduce((n,i)=>n+((i.text||"").trim()?(i.text.trim().split(/\s+/).length):0),0);
    const dd=dayDateShort(di);
    h.innerHTML='<div class="dnum">'+esc((d.label||"").replace(/[^0-9]/g,"")||(di+1))+'</div>'+
      '<div class="dt"><b>'+esc(d.title||"Untitled day")+
      (dd?' <span class="daydate">'+esc(dd)+'</span>':'')+'</b><span>'+
      esc(names||d.strap||"No locations yet")+'</span></div>'+
      '<span class="pill" style="flex:0 0 auto">'+d.items.length+' · '+wc+' words</span>';
    const ctl=el("div","row");
    const mkb=(t,fn,cls,tip)=>{ const b=el("button","btn icn "+(cls||""),t);
      b.onclick=e=>{e.stopPropagation();fn()}; if(tip) b.title=tip; return b; };
    ctl.append(
      mkb("▲",()=>{ if(di>0){ doc.days.splice(di-1,0,doc.days.splice(di,1)[0]); renumber(); }},"","Up one"),
      mkb("▼",()=>{ if(di<doc.days.length-1){ doc.days.splice(di+1,0,doc.days.splice(di,1)[0]); renumber(); }},"","Down one"),
      mkb("→",()=>{ pickDay("Move this whole day to where “…” sits now", di, j=>{
          const moved=doc.days.splice(di,1)[0];
          doc.days.splice(j,0,moved); renumber();
          toast("Moved to position "+(j+1));
        }); },"","Move this day somewhere else"),
      mkb("⇡",()=>{ if(di===0){ toast("There is no day above this one"); return; }
          if(!confirm("Fold these "+d.items.length+" location"+(d.items.length===1?"":"s")+
                      " into the day above, and remove this day?")) return;
          doc.days[di-1].items.push(...d.items);
          (doc.days[di-1].extras=doc.days[di-1].extras||[]).push(...(d.extras||[]));
          openDays.add(doc.days[di-1].id);
          doc.days.splice(di,1); renumber();
          toast("Folded into the day above"); },"","Make this part of the day above"),
      mkb("⧉",()=>{ const c=JSON.parse(JSON.stringify(d)); c.id=uid(); c.items.forEach(i=>i.id=uid());
                    doc.days.splice(di+1,0,c); renumber(); },"","Duplicate"),
      mkb("✕",()=>{ if(confirm("Delete "+(d.title||"this day")+"?")){ doc.days.splice(di,1); renumber(); }},"dngr","Delete")
    );
    ctl.style.marginLeft="auto";
    h.append(ctl);
    h.onclick=()=>{ openDays.has(d.id)?openDays.delete(d.id):openDays.add(d.id); renderDays(); };
    box.append(h);

    const b=el("div","day-b");
    const g=el("div","grid g3"); g.style.marginTop="12px";
    g.append(field("Day label", d.label, v=>{d.label=v;saveSoon()}),
             field("Title", d.title, v=>{d.title=v; saveSoon(); heads()}),
             field("Strapline", d.strap, v=>{d.strap=v; saveSoon(); heads()}));
    b.append(g);
    /* for the file sheet: left empty, each is read from the day's writing,
       and the grey placeholder shows what was read                         */
    const fsg=el("div","grid g3"); fsg.style.marginTop="10px";
    fsg.append(field("Lunch · file sheet", d.lunch, v=>{d.lunch=v;saveSoon()}, guessMeal(d,"lunch")||"Free, 2-course lunch…"),
               field("Dinner · file sheet", d.dinner, v=>{d.dinner=v;saveSoon()}, guessMeal(d,"dinner")||"Hotel, free, welcome dinner…"),
               field("Overnight · file sheet", d.hotel, v=>{d.hotel=v;saveSoon()}, guessHotel(d,di)||"The hotel"));
    b.append(fsg);
    const it=el("label","f"); it.style.marginTop="12px";
    it.innerHTML='<span>Day introduction (optional — prints above the items)</span>';
    const ta=el("textarea","in"); ta.style.minHeight="64px"; ta.value=d.intro||"";
    ta.oninput=()=>{d.intro=ta.value;saveSoon()}; it.append(ta); b.append(it);

    const list=el("div"); list.style.marginTop="6px";
    d.items.forEach((item,ii)=> list.append(itemEditor(d,item,ii)));
    b.append(list);

    /* the optional extras on offer that day: a name and a price each,
       boxed at the end of the day and listed again on the price page     */
    const xw=el("div","xtras-ed"); xw.dataset.xday=d.id;
    xw.innerHTML='<div class="xhead"><b>Optional extras for this day</b>'+
      '<span class="mini">Printed in a box at the end of the day, and listed again on the price page</span></div>';
    (d.extras=d.extras||[]).forEach((x,xi)=>{
      const r=el("div","listrow");
      [["a","Dinner extra, pub experience…",""],["b","€100 pp","130px"],["c","Note (optional)",""]].forEach(([k,ph,wd])=>{
        const i2=el("input","in"); i2.placeholder=ph; i2.value=x[k]||""; if(wd) i2.style.maxWidth=wd;
        i2.oninput=()=>{ x[k]=i2.value; saveSoon(); }; r.append(i2); });
      /* one from the list that has no wording in the other language yet, or
         one typed here that nobody else has: both are one button away        */
      const known=x.xid ? extraById(x.xid) : null, other=T("lang")==="fr"?"en":"fr";
      if(known && !known[other]){
        const ob=el("button","btn icn","+"+other.toUpperCase());
        ob.title="Write this extra in "+(other==="fr"?"French":"English")+" once, for everyone";
        ob.onclick=()=>otherWording(known, other); r.append(ob);
      } else if(!known && (x.a||"").trim()){
        const kb=el("button","btn icn","☆");
        kb.title="Keep this extra in the list, for every proposal";
        kb.onclick=()=>rememberExtra(x, d); r.append(kb);
      }
      const del=el("button","btn icn dngr","✕"); del.title="Remove this extra";
      del.onclick=()=>{ d.extras.splice(xi,1); renderDays(); saveSoon(); };
      r.append(del); xw.append(r);
    });
    const xrow=el("div","row"); xrow.style.marginTop="8px";
    const xp=el("button","btn p sm","+ From the extras list");
    xp.onclick=()=> pickExtra(d, x=>{ d.extras.push(...extraRows(x)); openDays.add(d.id); renderDays(); saveSoon(); });
    const xa=el("button","btn sm","+ Write one myself");
    xa.onclick=()=>{
      d.extras.push({a:"",b:"",c:""}); openDays.add(d.id); renderDays(); saveSoon();
      const rows=document.querySelectorAll('[data-xday="'+d.id+'"] .listrow');
      const last=rows[rows.length-1]; if(last) last.querySelector("input").focus();
    };
    /* JOR's own line: "maximum de 2 visites en option aujourd'hui" */
    const cap=el("label","f cap"); cap.innerHTML='<span>Most they may pick today</span>';
    const ci=el("input","in"); ci.value=d.xcap||""; ci.placeholder="any";
    ci.oninput=()=>{ d.xcap=ci.value.replace(/[^0-9]/g,""); saveSoon(); };
    cap.append(ci);
    xrow.append(xp,xa,cap); xw.append(xrow); b.append(xw);

    const add=el("div","row"); add.style.marginTop="12px";
    const a1=el("button","btn p","+ Add location from library");
    a1.onclick=()=> pickTemplate(t=>{ d.items.push(fromTemplate(t)); renderDays(); saveSoon(); });
    const a2=el("button","btn","+ Blank item");
    a2.onclick=()=>{ d.items.push({id:uid(),title:"",time:"",text:"",link:"",linkLabel:"",feat:false,highlights:[],photos:[]});
                     renderDays(); saveSoon(); };
    add.append(a1,a2); b.append(add);
    box.append(b); w.append(box);

    /* slip a day in here, everything below shifts along */
    const ins=el("div","dayins");
    const ib=el("button","btn sm","+ Day here");
    ib.onclick=()=>{
      const nd={id:uid(),label:"",title:"",strap:"",intro:"",items:[]};
      doc.days.splice(di+1,0,nd); openDays.add(nd.id); renumber();
      toast("Day added — the days below moved along");
    };
    ins.append(ib); w.append(ins);
  });
  function heads(){ /* light refresh of the collapsed header text */ renderDays(); }
}
function renumber(){ doc.days.forEach((d,i)=>{ if(/^(Day|Jour)\s*\d+$/i.test(d.label||"")||!d.label)
    d.label=T("day")+" "+String(i+1).padStart(2,"0"); }); renderDays(); saveSoon(); }

/* A small picker, so nothing has to be nudged a step at a time. */
function pickDay(title, exclude, cb){
  const m=$("#mMove"); $("#moveTitle").textContent=title;
  const host=$("#moveList"); host.innerHTML="";
  doc.days.forEach((d,i)=>{
    if(i===exclude) return;
    const b=el("button","movecard");
    b.innerHTML='<b>'+esc(d.label||(T("day")+" "+(i+1)))+'</b><span>'+esc(d.title||"Untitled day")+'</span>'+
      '<i>'+d.items.length+' item'+(d.items.length===1?"":"s")+'</i>';
    b.onclick=()=>{ m.classList.remove("on"); cb(i); };
    host.append(b);
  });
  if(!host.childElementCount) host.innerHTML='<p class="mini">There is nowhere else to put it yet.</p>';
  m.classList.add("on");
}
function field(label, val, fn, ph){
  const l=el("label","f"); l.innerHTML='<span>'+esc(label)+'</span>';
  const i=el("input","in"); i.value=val||""; if(ph)i.placeholder=ph;
  i.oninput=()=>fn(i.value); l.append(i); return l;
}

/* every area the studio knows where to plot, for the Area box */
function knownAreas(){
  return Object.keys(PLACES_AT).filter(k=>k[0]==="_").map(k=>k.slice(1)).sort();
}
function areaDatalist(){
  let dl=document.getElementById("areaList");
  if(!dl){ dl=el("datalist"); dl.id="areaList"; document.body.appendChild(dl); }
  if(!dl.childElementCount)
    dl.innerHTML=knownAreas().map(a=>'<option value="'+esc(a)+'">').join("");
  return dl;
}
function fromTemplate(t){
  return { id:uid(), title:t.title, time:t.time||"", text:t.text||"", link:t.link||"", linkLabel:"",
    feat:false, place:t.place, highlights:(t.highlights||[]).slice(),
    photos:(t.photos||[]).map(id=>{const p=photoById(id); return p?{id:p.id,src:p.src,name:p.name}:null}).filter(Boolean),
    tmpl:t.id };
}

function itemEditor(day, item, ii){
  const box=el("div","item"+(item.feat?" feat":"")+(item.opt?" opt":""));
  const h=el("div","item-h");
  h.innerHTML='<div class="ih">'+esc(item.title||"Untitled item")+'</div>';
  const ctl=el("div","row");
  const mkb=(t,fn,cls,tip)=>{ const b=el("button","btn icn "+(cls||""),t); b.onclick=fn;
    if(tip) b.title=tip; return b; };
  const di=doc.days.indexOf(day);
  ctl.append(
    mkb("＋",()=>{ openPlace(placeFromItem(item)); },"","Save this location to my library"),
    mkb(item.feat?"★":"☆",()=>{ item.feat=!item.feat; renderDays(); saveSoon(); },"","Mark as the feature of the day"),
    mkb("▲",()=>{ if(ii>0){ day.items.splice(ii-1,0,day.items.splice(ii,1)[0]); renderDays(); saveSoon(); }},"","Up one"),
    mkb("▼",()=>{ if(ii<day.items.length-1){ day.items.splice(ii+1,0,day.items.splice(ii,1)[0]); renderDays(); saveSoon(); }},"","Down one"),
    mkb("→",()=>{ pickDay("Move “"+(item.title||"this location")+"” to the end of…", di, j=>{
        doc.days[j].items.push(day.items.splice(ii,1)[0]);
        openDays.add(doc.days[j].id); renderDays(); saveSoon();
        toast("Moved to "+(doc.days[j].label||(T("day")+" "+(j+1))));
      }); },"","Move to another day"),
    mkb("✕",()=>{ day.items.splice(ii,1); renderDays(); saveSoon(); },"dngr","Remove")
  );
  ctl.style.marginLeft="auto"; h.append(ctl); box.append(h);

  const g=el("div","grid g3");
  const areaF=field("Area — where this is on the map", item.place, v=>{
    item.place=v; saveSoon(); syncMap(); }, "Dingle, Cliffs of Moher, Dublin…");
  areaF.querySelector("input").setAttribute("list","areaList"); areaDatalist();
  g.append(field("Title", item.title, v=>{item.title=v; h.querySelector(".ih").textContent=v||"Untitled item"; saveSoon()}),
           field("Timing", item.time, v=>{item.time=v;saveSoon()}, "e.g. 09.00 – 13.00, Evening, 2 hours"),
           areaF);
  box.append(g);

  const lab=el("label","f"); lab.style.marginTop="10px";
  lab.innerHTML='<span>Description</span>';
  const ta=el("textarea","in"); ta.value=item.text||"";
  ta.oninput=()=>{item.text=ta.value;saveSoon()}; lab.append(ta); box.append(lab);

  const g2=el("div","grid g2"); g2.style.marginTop="10px";
  g2.append(field("Link (live in the PDF and on the website)", item.link, v=>{item.link=v;saveSoon()}, "https://…"),
            field("Link wording (optional)", item.linkLabel, v=>{item.linkLabel=v;saveSoon()}, "Defaults to the domain"));
  box.append(g2);

  /* highlights */
  const hw=el("div"); hw.style.marginTop="10px";
  hw.innerHTML='<span style="display:block;font-size:11px;font-weight:650;color:var(--ink-2);text-transform:uppercase;letter-spacing:.06em;margin-bottom:5px">Highlights</span>';
  const chips=el("div","hlchips");
  (item.highlights||[]).forEach((t,hi)=>{
    const c=el("span","hlchip",esc(t)+' <button title="Remove">✕</button>');
    c.querySelector("button").onclick=()=>{ item.highlights.splice(hi,1); renderDays(); saveSoon(); };
    chips.append(c);
  });
  const add=el("input","in"); add.placeholder="Type a highlight and press Enter"; add.style.marginTop="7px";
  add.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); const v=add.value.trim(); if(!v)return;
    (item.highlights=item.highlights||[]).push(v); renderDays(); saveSoon(); } };
  hw.append(chips,add); box.append(hw);

  /* photos */
  const pw=el("div"); pw.style.marginTop="12px";
  pw.innerHTML='<span style="display:block;font-size:11px;font-weight:650;color:var(--ink-2);text-transform:uppercase;letter-spacing:.06em;margin-bottom:5px">Photographs <span style="text-transform:none;letter-spacing:0;font-weight:500;color:var(--ink-3)">'+ (item.photos||[]).length +' of 5</span></span>';
  const strip=el("div","photostrip");
  (item.photos||[]).forEach((p,pi)=>{
    const held=p.id && photoById(p.id);
    const c=el("div","ph",'<img src="'+p.src+'">'+
      '<button class="phx" title="Remove">✕</button>'+
      '<button class="phkeep'+(held?" on":"")+'" title="'+(held
        ? "This photograph is in the library. Click to change what it is of."
        : "Keep this photograph in the library, under a place")+'">'+(held?"\u2713 in library":"+ library")+'</button>'+
      '<div class="phmv"><button title="Move left">◀</button><button title="Move right">▶</button></div>');
    c.querySelector(".phkeep").onclick=()=>keepPhoto(p, item.place);
    c.querySelector(".phx").onclick=()=>{ item.photos.splice(pi,1); renderDays(); saveSoon(); };
    const mv=c.querySelectorAll(".phmv button");
    mv[0].onclick=()=>{ if(pi>0){ item.photos.splice(pi-1,0,item.photos.splice(pi,1)[0]); renderDays(); saveSoon(); }};
    mv[1].onclick=()=>{ if(pi<item.photos.length-1){ item.photos.splice(pi+1,0,item.photos.splice(pi,1)[0]); renderDays(); saveSoon(); }};
    strip.append(c);
  });
  if((item.photos||[]).length<5){
    const a=el("button","ph-add","+ Library");
    a.onclick=()=> pickPhoto(p=>{ (item.photos=item.photos||[]).push({id:p.id,src:p.src,name:p.name}); renderDays(); saveSoon(); },
                              item.place);
    const u=el("button","ph-add","+ Upload");
    u.onclick=()=> uploadPhotos(5-(item.photos||[]).length, arr=>{
      (item.photos=item.photos||[]).push(...arr); renderDays(); saveSoon();
      /* straight away, while it is obvious what it is of */
      if(arr.length===1) keepPhoto(arr[0], item.place);
    });
    strip.append(a,u);
  }
  pw.append(strip); box.append(pw);
  return box;
}

$("#addDay").onclick=()=>{ const n=doc.days.length+1;
  const d={id:uid(),label:T("day")+" "+String(n).padStart(2,"0"),title:"",strap:"",intro:"",items:[]};
  doc.days.push(d); openDays.add(d.id); renderDays(); saveSoon(); };
$("#addDayT").onclick=()=> pickTemplate(t=>{
  const n=doc.days.length+1;
  const d={id:uid(),label:T("day")+" "+String(n).padStart(2,"0"),title:t.title,strap:t.place+" · "+t.cat,intro:"",items:[fromTemplate(t)]};
  doc.days.push(d); openDays.add(d.id); renderDays(); saveSoon(); });
$("#expandAll").onclick=()=>{ doc.days.forEach(d=>openDays.add(d.id)); renderDays(); };
$("#collapseAll").onclick=()=>{ openDays.clear(); renderDays(); };

/* ── 7. pickers ─────────────────────────────────────────────────────── */
$$("[data-close]").forEach(b=>b.onclick=()=>b.closest(".modal").classList.remove("on"));
$$(".modal").forEach(m=>m.onclick=e=>{ if(e.target===m) m.classList.remove("on"); });

let tmplCb=null, tmplPlace="All";
/* archive.js holds the days JOR has written the same way in many past
   proposals, with their photographs. It is large, so it loads the first
   time the library is opened rather than every time the studio starts.  */
let archiveState = "idle";
function mergeArchive(){
  if(archiveState==="ready" || !window.JOR_ARCHIVE) return;
  /* the shared library's version of an entry, if it has one, wins */
  (window.JOR_ARCHIVE.photos||[]).forEach(p=>{ if(!photoById(p.id)) PHOTOS.push(p); });
  (window.JOR_ARCHIVE.templates||[]).forEach(t=>{ if(!TMPL.some(x=>x.id===t.id)) TMPL.push(t); });
  archiveState="ready";
}
function loadArchive(cb){
  if(archiveState==="ready" || archiveState==="missing"){ cb(); return; }
  if(window.JOR_ARCHIVE){ mergeArchive(); cb(); return; }
  if(window.JORIS_STUDIO){ window.JORIS_STUDIO.pack("archive").then(a=>{ window.JOR_ARCHIVE=a.JOR_ARCHIVE; mergeArchive(); cb(); }).catch(()=>{ archiveState="missing"; cb(); }); return; }
  const sc=document.createElement("script"); sc.src="archive.js";
  sc.onload=()=>{ mergeArchive(); cb(); };
  sc.onerror=()=>{ archiveState="missing"; cb(); };
  document.head.appendChild(sc);
}
let tmplLang="en";
function pickTemplate(cb){
  tmplCb=cb; tmplLang=T("lang");
  $("#mTmpl").classList.add("on"); $("#tmplSearch").value="";
  $("#tmplGrid").innerHTML='<p class="mini">Opening the day library…</p>';
  loadArchive(drawTemplates);
  setTimeout(()=>$("#tmplSearch").focus(),60);
}
function drawTemplates(){
  const langOf=t=>t.lang||"en";
  const pool=TMPL.filter(t=>tmplLang==="all" || langOf(t)===tmplLang);
  const fb=$("#tmplFilters"); fb.innerHTML="";
  [["en","English"],["fr","Français"],["all","Both"]].forEach(([k,label])=>{
    const n=TMPL.filter(t=>k==="all" || langOf(t)===k).length;
    const b=el("button","fchip"+(k===tmplLang?" on":""),esc(label)+' <i>'+n+'</i>');
    b.onclick=()=>{ tmplLang=k; tmplPlace="All"; drawTemplates(); }; fb.append(b); });
  fb.append(el("span","fsep"));
  const places=["All",...Array.from(new Set(pool.map(t=>t.region||t.place))).sort()];
  if(places.indexOf(tmplPlace)<0) tmplPlace="All";
  places.forEach(p=>{ const b=el("button","fchip"+(p===tmplPlace?" on":""),esc(p));
    b.onclick=()=>{ tmplPlace=p; drawTemplates(); }; fb.append(b); });
  const q=($("#tmplSearch").value||"").toLowerCase().trim();
  const list=pool.filter(t=>(tmplPlace==="All"||(t.region||t.place)===tmplPlace) &&
    (!q || (t.title+" "+t.cat+" "+t.place+" "+(t.region||"")+" "+t.text).toLowerCase().includes(q)));
  $("#tmplCount").textContent = list.length+" of "+pool.length+
    (archiveState==="missing" ? " · archive.js was not found, so only the built-in days are here" : "");
  const g=$("#tmplGrid"); g.innerHTML="";
  list.forEach(t=>{
    const c=el("button","tcard");
    c.innerHTML='<div class="tp"><span class="pill">'+esc(t.place||t.region||"")+'</span>'+
      (t.cat?'<span class="pill gold">'+esc(t.cat)+'</span>':'')+
      '<span class="pill lang">'+esc(langOf(t).toUpperCase())+'</span>'+
      (t.copies?'<span class="pill ghost">in '+t.copies+' proposals</span>':'')+'</div>'+
      '<b>'+esc(t.title)+'</b><div class="tm">'+esc(t.text)+'</div>';
    const ph=(t.photos||[]).length ? photoById(t.photos[0]) : null;
    if(ph){ const th=el("div","tthumb"); th.style.backgroundImage='url("'+ph.src+'")'; c.prepend(th); }
    else if((t.photos||[]).length){ const th=el("div","tthumb"); th.dataset.pid=t.photos[0]; c.prepend(th); }
    c.onclick=()=>{ $("#mTmpl").classList.remove("on");
      Backend.ensurePhotos(t.photos).then(()=>{ tmplCb && tmplCb(t); }); };
    g.append(c);
  });
  if(!list.length) g.innerHTML='<p class="mini">Nothing matches. Clear the search, or add a blank item and write it yourself.</p>';
  /* photographs kept only in the shared library arrive after the cards do */
  const waiting=[...g.querySelectorAll(".tthumb[data-pid]")];
  if(waiting.length) Backend.ensurePhotos(waiting.map(x=>x.dataset.pid)).then(()=>{
    waiting.forEach(x=>{ const p=photoById(x.dataset.pid); if(p) x.style.backgroundImage='url("'+p.src+'")'; });
  }).catch(()=>{});
}
$("#tmplSearch").oninput=drawTemplates;

let photoCb=null, photoPlace="All";
/* opened from a location, it opens on that location's own photographs */
function pickPhoto(cb, place){
  photoCb=cb;
  if(place && PHOTOS.some(p=>photoPlaces(p).indexOf(place)>=0)) photoPlace=place;
  $("#mPhoto").classList.add("on");
  /* the day library's photographs belong here too, so it comes in as well */
  if(archiveState!=="ready" && archiveState!=="missing"){
    $("#photoGrid").innerHTML='<p class="mini">Opening the photographs…</p>';
    loadArchive(()=>{ if(place && PHOTOS.some(p=>photoPlaces(p).indexOf(place)>=0)) photoPlace=place; drawPhotos(); });
  } else drawPhotos();
}
/* every photograph there is: the ones on this computer, and the ones only on
   JORIS, which are fetched as they come into view                  */
let photoShown=60;
function photoPool(){
  const have=new Set(PHOTOS.map(p=>p.id));
  return PHOTOS.filter(p=>!/^team-/.test(p.id||""))
    .concat(Backend.remotePhotos.filter(r=>!have.has(r.id) && !/^team-/.test(r.id))
      .map(r=>({ id:r.id, name:r.name||"", place:r.area||"", remote:true })));
}
function drawPhotos(){
  const pool=photoPool(), count={};
  pool.forEach(p=>photoPlaces(p).forEach(pl=>{ count[pl]=(count[pl]||0)+1; }));
  const places=["All",...Object.keys(count).sort((a,b)=>count[b]-count[a])];
  if(places.indexOf(photoPlace)<0) photoPlace="All";
  const fb=$("#photoFilters"); fb.innerHTML="";
  places.forEach(p=>{ const b=el("button","fchip"+(p===photoPlace?" on":""),
      esc(p)+(p==="All"?' <i>'+pool.length+'</i>':' <i>'+count[p]+'</i>'));
    b.onclick=()=>{ photoPlace=p; photoShown=60; drawPhotos(); }; fb.append(b); });
  const g=$("#photoGrid"); g.innerHTML="";
  const list=pool.filter(p=>photoPlace==="All"||photoPlaces(p).indexOf(photoPlace)>=0);
  const waiting=[];
  list.slice(0,photoShown).forEach(p=>{
    const c=el("button","pcard",'<img '+(p.remote?'alt=""':'src="'+p.src+'"')+' loading="lazy"><div class="pn"><i>'+
      esc(photoPlaces(p).join(" \u00b7 ")||p.place||"")+'</i>'+esc(p.name||"")+'</div>'+
      '<span class="ptag" title="Say what this photograph is of">\u270e</span>');
    if(p.remote){ c.dataset.pid=p.id; waiting.push(p.id); }
    c.querySelector(".ptag").onclick=e=>{ e.stopPropagation(); tagPhoto(photoById(p.id)||p); };
    c.onclick=async()=>{
      $("#mPhoto").classList.remove("on");
      if(p.remote){ await Backend.ensurePhotos([p.id]).catch(()=>{}); }
      const got=photoById(p.id)||p;
      if(!got.src){ toast("That photograph did not come down from JORIS. Try again in a moment."); return; }
      photoCb && photoCb(got);
    };
    g.append(c);
  });
  if(list.length>photoShown){
    const m=el("button","btn sm","Show "+Math.min(60,list.length-photoShown)+" more");
    m.onclick=()=>{ photoShown+=60; drawPhotos(); }; g.append(m);
  }
  if(!g.childElementCount) g.innerHTML='<p class="mini">No photographs of that place yet. Upload one from this computer.</p>';
  /* JORIS's photographs arrive twenty at a time and are kept on this computer after */
  (async()=>{
    for(let i=0;i<waiting.length;i+=20){
      const ids=waiting.slice(i,i+20);
      await Backend.ensurePhotos(ids).catch(()=>{});
      ids.forEach(id=>{ const p=photoById(id), card=g.querySelector('[data-pid="'+id+'"] img');
        if(p && card) card.src=p.src; });
      if(!$("#mPhoto").classList.contains("on")) return;
    }
  })();
}
$("#photoUpload").onclick=()=> uploadPhotos(1, arr=>{ $("#mPhoto").classList.remove("on"); photoCb && photoCb({src:arr[0].src,name:arr[0].name}); });

/* a photograph in a proposal, kept in the library under the places it is of:
   "Dingle", or "Dublin; Guinness Storehouse". Everyone connected gets it.   */
function keepPhoto(p, place){
  const known=photoPlaces(p).join("; ") || place || "";
  const v=prompt("What is this photograph of? Places are separated by a semicolon, "+
                 "and the studio knows these:\n\n"+knownAreas().join(", ")+"\n", known);
  if(v===null) return;
  const places=v.split(/\s*;\s*/).map(x=>x.trim()).filter(Boolean);
  if(!places.length){ toast("Give it at least one place, and it can be found again."); return; }
  if(!p.id) p.id=photoKey(p.src);
  const name=p.name||places[0];
  if(!photoById(p.id)) PHOTOS.push({ id:p.id, name:name, place:places.join("; "), src:p.src });
  else { const o=photoById(p.id); o.place=places.join("; "); o.name=name; }
  saveTag(p.id, places, name);
  saveSoon(); renderDays();
  if(Backend.on){
    Backend.pushPhotos([{ id:p.id, name:name, src:p.src }], places.join("; "))
      .then(()=>Backend.call("tagPhoto",{ id:p.id, area:places.join("; ") }))
      .then(()=>toast("Kept under "+places.join(" and ")+" \u2014 everyone connected has it"))
      .catch(e=>toast("Kept on this computer. The shared library did not take it: "+e.message));
  } else toast("Kept under "+places.join(" and ")+" on this computer");
}
/* the same question, asked of one already in the library */
function tagPhoto(p){
  const v=prompt("What is this photograph of? Places are separated by a semicolon.\n\n"+
                 knownAreas().join(", ")+"\n", photoPlaces(p).join("; "));
  if(v===null) return;
  const places=v.split(/\s*;\s*/).map(x=>x.trim()).filter(Boolean);
  if(!places.length) return;
  p.place=places.join("; "); saveTag(p.id, places, p.name);
  drawPhotos();
  if(Backend.on) Backend.call("tagPhoto",{ id:p.id, area:p.place })
    .then(()=>toast("Now filed under "+places.join(" and ")+" for everyone"))
    .catch(e=>toast("Changed here only: "+e.message));
  else toast("Now filed under "+places.join(" and "));
}

function uploadPhotos(max, cb){
  const f=$("#fileImg"); f.value="";
  f.onchange=()=>{ const files=Array.from(f.files).slice(0,Math.max(1,max)); if(!files.length)return;
    const out=[]; let n=0;
    files.forEach(file=> shrink(file,1500,src=>{ out.push({src,name:file.name.replace(/\.[^.]+$/,"")});
      if(++n===files.length) cb(out); }));
  };
  f.click();
}

/* ── 7b. the optional extras ─────────────────────────────────────────
   Dinner and a greyhound evening, the jaunting car in Killarney, a glass of
   wine with dinner: the extras JOR offers on top of the tour price. The list
   comes from JOR's own proposals (tools/build_extras.py writes extras.js),
   the shared library adds anything the office has written since, and anything
   anyone types here can be kept for everyone. Picking one writes it into the
   day, where it prints in the box at the end of the day and again on the
   price page.                                                            */
const XTRA_KEY="jor.studio.extras";
function localExtras(){ try{ return JSON.parse(localStorage.getItem(XTRA_KEY)||"[]"); }catch(e){ return []; } }
function saveLocalExtra(x){
  const a=localExtras().filter(e=>e.id!==x.id); a.push(x);
  try{ localStorage.setItem(XTRA_KEY, JSON.stringify(a)); }catch(e){}
}
function forgetLocalExtra(id){
  try{ localStorage.setItem(XTRA_KEY, JSON.stringify(localExtras().filter(e=>e.id!==id))); }catch(e){}
}
const XGONE_KEY="jor.studio.extras.gone";
function goneExtras(){ try{ return JSON.parse(localStorage.getItem(XGONE_KEY)||"[]"); }catch(e){ return []; } }
function dropExtra(id){
  const a=goneExtras(); if(a.indexOf(id)<0) a.push(id);
  try{ localStorage.setItem(XGONE_KEY, JSON.stringify(a)); }catch(e){}
}
const EXTRAS=((window.JOR_EXTRAS||{}).items||[]).filter(x=>goneExtras().indexOf(x.id)<0);
localExtras().forEach(x=>{ const at=EXTRAS.findIndex(e=>e.id===x.id); if(at>=0) EXTRAS[at]=x; else EXTRAS.unshift(x); });
const CATNAME={visit:"Visits", food:"Food & drink", evening:"Evenings", other:"Other"};
function extraById(id){ return EXTRAS.find(x=>x.id===id); }
/* an extra's wording in one language, falling back to the other one */
function extraSide(x, lang){
  const want=lang||T("lang");
  return (x && (x[want] || x[want==="fr"?"en":"fr"])) || {name:"", note:"", prices:[]};
}
function amountText(n){ return (Math.round(n*100)%100) ? n.toFixed(2) : String(Math.round(n)); }
function priceText(p, lang){
  const fr=(lang||T("lang"))==="fr";
  const per=p.per ? (fr?"/pers":" per person") : "";
  return fr ? amountText(p.amt)+"\u20ac"+per : "\u20ac"+amountText(p.amt)+per;
}
function freeWord(lang){ return (lang||T("lang"))==="fr" ? "Gratuit" : "Free"; }
/* one row for each price JOR quotes: admission only, dinner and admission */
function extraRowsLang(x, lang){
  const s=extraSide(x,lang), ps=(s.prices||[]).length?s.prices:[null];
  return ps.map(p=>({ a: s.name + (p && p.label ? " \u2014 "+p.label : ""),
                      b: p ? priceText(p,lang) : (x.free?freeWord(lang):""),
                      c: s.note||"", xid:x.id }));
}
function extraRows(x){ return extraRowsLang(x, T("lang")); }
/* the areas a day visits, so its own extras come first */
function dayAreas(d){
  const a=[]; ((d&&d.items)||[]).forEach(it=>{ if(it.place && a.indexOf(it.place)<0) a.push(it.place); });
  return a;
}
function guessCat(name){
  const t=(name||"").toLowerCase();
  if(/soir|evening|pub|spectacle|show|music|danse|dance|greyhound|l\u00e9vrier/.test(t)) return "evening";
  if(/d\u00eener|diner|dinner|d\u00e9jeuner|lunch|verre|wine|vin|bi\u00e8re|beer|pint|boisson|drink|repas|meal|caf|coffee|scone|tea/.test(t)) return "food";
  if(/visit|mus\u00e9e|museum|ch\u00e2teau|castle|cath|brewery|brasserie|distiller|garden|jardin|crois|cruise|farm|ferme|park|parc|abbey/.test(t)) return "visit";
  return "other";
}

let extraCb=null, extraDay=null, extraFilter="all", extraShown=0;
function pickExtra(day, cb){
  extraDay=day; extraCb=cb;
  extraFilter = dayAreas(day).length ? "day" : "all";
  $("#mExtra").classList.add("on"); $("#extraSearch").value=""; drawExtras();
  setTimeout(()=>$("#extraSearch").focus(),60);
}
function drawExtras(){
  const areas=dayAreas(extraDay), lang=T("lang"), other=lang==="fr"?"en":"fr";
  const fb=$("#extraFilters"); fb.innerHTML="";
  if(areas.length){
    const b=el("button","fchip"+(extraFilter==="day"?" on":""), "This day <i>"+esc(areas.join(" \u00b7 "))+"</i>");
    b.onclick=()=>{ extraFilter="day"; drawExtras(); }; fb.append(b, el("span","fsep"));
  }
  [["all","Everything"],["visit","Visits"],["food","Food & drink"],["evening","Evenings"],["other","Other"]]
    .forEach(([k,label])=>{
      const n=EXTRAS.filter(x=>k==="all"||x.cat===k).length;
      const b=el("button","fchip"+(extraFilter===k?" on":""),esc(label)+' <i>'+n+'</i>');
      b.onclick=()=>{ extraFilter=k; drawExtras(); }; fb.append(b);
    });
  const q=($("#extraSearch").value||"").toLowerCase().trim();
  const words=x=>((extraSide(x,"en").name||"")+" "+(extraSide(x,"fr").name||"")+" "+
                  (x.place||"")+" "+(extraSide(x).note||"")).toLowerCase();
  let list=EXTRAS.filter(x=>{
    if(q && !words(x).includes(q)) return false;
    if(extraFilter==="day") return !areas.length || areas.indexOf(x.place)>=0 || !x.place;
    if(extraFilter!=="all") return x.cat===extraFilter;
    return true;
  });
  if(extraFilter==="day")           /* this day's own first, then the ones that fit anywhere */
    list.sort((a,b)=>(areas.indexOf(b.place)>=0)-(areas.indexOf(a.place)>=0) || (b.copies||0)-(a.copies||0));
  else list.sort((a,b)=>(b.copies||0)-(a.copies||0));
  const g=$("#extraList"); g.innerHTML="";
  const show=list.slice(0, extraShown||60);
  show.forEach(x=>{
    const sd=extraSide(x), missing=!x[lang];
    const c=el("button","xcard");
    c.innerHTML='<span class="xl"><b>'+esc(sd.name)+'</b><i>'+
      esc([x.place, CATNAME[x.cat]||"", x.copies?("in "+x.copies+" proposal"+(x.copies===1?"":"s")):""].filter(Boolean).join(" \u00b7 "))+
      (missing?' \u00b7 <em>'+(lang==="fr"?"en anglais seulement":"in French only")+'</em>':'')+'</i>'+
      (sd.note?'<i>'+esc(sd.note)+'</i>':'')+'</span><span class="xp">'+
      ((sd.prices||[]).length ? sd.prices.map(p=>esc(priceText(p,lang))+(p.label?' <i>'+esc(p.label)+'</i>':'')).join("<br>")
                              : esc(x.free?freeWord(lang):""))+'</span>';
    c.onclick=()=>{ $("#mExtra").classList.remove("on"); extraCb && extraCb(x); };
    g.append(c);
  });
  if(list.length>show.length){
    const m=el("button","btn sm","Show the other "+(list.length-show.length));
    m.onclick=()=>{ extraShown=list.length; drawExtras(); };
    g.append(m);
  }
  if(!list.length) g.innerHTML='<p class="mini">Nothing matches. Clear the search, or write the extra yourself and keep it for next time.</p>';
  $("#extraCount").textContent=list.length+" of "+EXTRAS.length;
}
$("#extraSearch").oninput=()=>{ extraShown=0; drawExtras(); };

/* keep one someone has typed, so nobody types it twice */
function rememberExtra(row, day){
  const name=(row.a||"").trim();
  if(!name){ toast("Write the extra first, then keep it."); return; }
  const lang=T("lang");
  const amt=parseFloat(String(row.b||"").replace(/[^0-9.,]/g,"").replace(",","."));
  const x={ id:"x-"+lang+"-"+slug(name).slice(0,40)+"-"+uid().slice(0,4), cat:guessCat(name),
            place:(dayAreas(day)[0]||""), county:"", copies:0, free:!(amt>0), en:null, fr:null };
  x[lang]={ name:name, note:(row.c||"").trim(),
            prices: amt>0 ? [{amt:amt, per:/pp|pers|per person/i.test(row.b||""), label:""}] : [] };
  EXTRAS.unshift(x); saveLocalExtra(x); row.xid=x.id; saveSoon(); renderDays();
  Backend.pushExtra(x);
  toast("\u201c"+name+"\u201d is in the extras list now" + (Backend.on ? ", for everyone" : " on this computer"));
}
/* the same extra in the other language, written once and kept for everyone */
function otherWording(x, lang){
  const have=extraSide(x, lang==="fr"?"en":"fr");
  const v=prompt("How does JOR write this in "+(lang==="fr"?"French":"English")+"?\n\n"+have.name, "");
  if(!v || !v.trim()) return;
  x[lang]={ name:v.trim(), note:"", prices:(have.prices||[]).map(p=>({amt:p.amt, per:p.per, label:""})) };
  saveLocalExtra(x); Backend.pushExtra(x); renderDays();
  toast("Kept. The proposal can be swapped to "+(lang==="fr"?"French":"English")+" now.");
}

/* ── the whole proposal in the other language ────────────────────────
   Everything that came out of the library has the same day, and the same
   extra, written in the other language by JOR itself. Anything anyone has
   written by hand is left exactly as it is: nothing here is translated.  */
function swapWalk(to, apply){
  const from=to==="fr"?"en":"fr";
  let items=0, extras=0; const lines=[];
  doc.days.forEach(d=>{
    (d.items||[]).forEach(it=>{
      const t=it.tmpl ? TMPL.find(x=>x.id===it.tmpl) : null;
      const pair=(t&&t.pair) ? TMPL.find(x=>x.id===t.pair) : null;
      if(!pair || (pair.lang||"en")!==to) return;
      items++;
      lines.push("• "+(it.title||"")+"  →  "+pair.title);
      if(apply){
        it.title=pair.title; it.text=pair.text||""; it.time=pair.time||it.time||"";
        it.highlights=(pair.highlights||[]).slice(); it.tmpl=pair.id;
      }
    });
    (d.extras||[]).forEach(x=>{
      const e=x.xid ? extraById(x.xid) : null;
      if(!e || !e[to]) return;
      const was=extraRowsLang(e,from), now=extraRowsLang(e,to);
      let k=was.findIndex(r=>r.a===x.a); if(k<0) k=0;
      const r=now[Math.min(k, now.length-1)]; if(!r) return;
      extras++;
      lines.push("• "+(x.a||"")+"  →  "+r.a);
      if(apply){ x.a=r.a; x.b=r.b; x.c=r.c; }
    });
  });
  return {items:items, extras:extras, lines:lines};
}
function offerSwap(to){
  const go=()=>{
    const n=swapWalk(to,false);
    if(!n.items && !n.extras) return;
    const bits=[];
    if(n.items) bits.push(n.items+" location"+(n.items===1?"":"s"));
    if(n.extras) bits.push(n.extras+" extra"+(n.extras===1?"":"s"));
    /* every swap is named, so a day that is not really the same day can be
       turned down before it replaces anything                              */
    const shown=n.lines.slice(0,14).join("\n")+(n.lines.length>14?"\n…and "+(n.lines.length-14)+" more":"");
    if(!confirm("JOR has "+bits.join(" and ")+" of this proposal written in "+
                (to==="fr"?"French":"English")+" as well:\n\n"+shown+
                "\n\nSwap them over? Anything you have written yourself stays exactly as it is.")) return;
    const did=swapWalk(to,true);
    renderAll(); saveSoon();
    toast("Swapped "+did.items+" location"+(did.items===1?"":"s")+
          (did.extras?" and "+did.extras+" extra"+(did.extras===1?"":"s"):"")+
          ". Your own writing is untouched.");
  };
  const fromLibrary=doc.days.some(d=>(d.items||[]).some(it=>/^arc-/.test(it.tmpl||"")));
  if(fromLibrary && archiveState!=="ready") loadArchive(go); else go();
}

/* ── 7c. the kind of trip ────────────────────────────────────────────
   Touring, meetings and incentives, golf, rugby, a pilgrimage. Past proposals
   were sorted into those by tools/build_starters.py, which then wrote down the
   shape each kind takes most often — the run of places, day by day — with the
   day library entry that fits each step. Choosing one here lays those days out
   ready to be changed; nothing is invented.                              */
const STARTERS=((window.JOR_STARTERS||{}).items||[]);
const TRIPNAME={touring:"Touring", mice:"Meetings & incentives", golf:"Golf",
                rugby:"Rugby", religious:"Pilgrimage", other:"Something else"};
function tripType(){ return doc.meta.tripType||"touring"; }
function startersFor(kind){
  const mine=STARTERS.filter(x=>x.type===kind);
  return mine.length ? mine : STARTERS.filter(x=>x.type==="touring");
}
function paintTripNote(){
  const n=$("#tripStartNote"); if(!n) return;
  const kind=tripType(), mine=STARTERS.filter(x=>x.type===kind);
  n.textContent = mine.length
    ? mine.length+" programme"+(mine.length===1?"":"s")+" JOR has run for this kind of trip"
    : (STARTERS.length ? "No "+(TRIPNAME[kind]||kind).toLowerCase()+
        " programme in the proposals yet — the touring ones are offered instead"
      : "starters.js was not found, so there are no past programmes to offer");
}
let startKind="";
function openStarters(){
  startKind=tripType();
  $("#mStart").classList.add("on"); drawStarters();
}
function drawStarters(){
  const fb=$("#startFilters"); fb.innerHTML="";
  Object.keys(TRIPNAME).filter(k=>k!=="other").forEach(k=>{
    const n=STARTERS.filter(x=>x.type===k).length;
    const b=el("button","fchip"+(k===startKind?" on":""),esc(TRIPNAME[k])+' <i>'+n+'</i>');
    b.onclick=()=>{ startKind=k; drawStarters(); }; fb.append(b);
  });
  const list=startersFor(startKind);
  $("#startCount").textContent=list.length+(list.length===1?" programme":" programmes");
  const g=$("#startList"); g.innerHTML="";
  list.forEach(st=>{
    const written=st.steps.filter(x=>x.tmpl).length;
    const c=el("button","xcard");
    c.innerHTML='<span class="xl"><b>'+st.days+' days \u00b7 '+esc(st.label)+'</b><i>'+
      esc(TRIPNAME[st.type]||st.type)+' \u00b7 '+(st.lang==="fr"?"French":"English")+
      ' \u00b7 in '+st.copies+' proposal'+(st.copies===1?"":"s")+'</i><i>'+
      written+' of the '+st.days+' days come with JOR\u2019s own writing</i></span>'+
      '<span class="xp">Use this</span>';
    c.onclick=()=>{ $("#mStart").classList.remove("on"); useStarter(st); };
    g.append(c);
  });
  if(!list.length) g.innerHTML='<p class="mini">No past programme of that kind yet. '+
    'Build one and keep it as a trip, or run tools/build_starters.py when more proposals arrive.</p>';
}
function useStarter(st){
  const go=()=>{
    if(doc.days.length && !confirm("This lays out "+st.days+" days"+
        (doc.days.length?", on top of the "+doc.days.length+" already here":"")+".\n\nCarry on?")) return;
    const start=doc.days.length;
    st.steps.forEach((step,i)=>{
      const t=step.tmpl ? TMPL.find(x=>x.id===step.tmpl) : null;
      const day={ id:uid(), label:T("day")+" "+String(start+i+1).padStart(2,"0"),
                  title:(t?t.title:step.title)||step.place||"", strap:"", intro:"", items:[], extras:[] };
      if(t) day.items.push(fromTemplate(t));
      doc.days.push(day);
    });
    const ids=[...new Set(st.steps.map(x=>x.tmpl).filter(Boolean)
      .flatMap(id=>((TMPL.find(t=>t.id===id)||{}).photos)||[]))];
    Backend.ensurePhotos(ids).then(()=>renderDays()).catch(()=>{});
    renumber(); renderAll(); saveSoon();
    toast("Laid out "+st.days+" days. Every one of them can be changed.");
  };
  if(archiveState!=="ready" && st.steps.some(x=>/^arc-/.test(x.tmpl||""))){
    toast("Opening the day library\u2026"); loadArchive(go);
  } else go();
}

/* ── 8. rates / included ────────────────────────────────────────────── */
function tripleList(host, arr, cols, onChange){
  host.innerHTML="";
  arr.forEach((row,i)=>{
    const r=el("div","listrow");
    cols.forEach(c=>{ const i2=el("input","in"); i2.placeholder=c.ph; i2.value=row[c.k]||"";
      if(c.w)i2.style.maxWidth=c.w;
      i2.oninput=()=>{ row[c.k]=i2.value; saveSoon(); }; r.append(i2); });
    const x=el("button","btn icn dngr","✕"); x.onclick=()=>{ arr.splice(i,1); onChange(); saveSoon(); };
    r.append(x); host.append(r);
  });
}
function renderTiers(){
  const tb=$("#tierRows"); tb.innerHTML="";
  doc.tiers.forEach((t,i)=>{
    const tr=el("tr");
    ["a","b","c"].forEach(k=>{ const td=el("td"); const inp=el("input","in"); inp.value=t[k]||"";
      inp.oninput=()=>{t[k]=inp.value;saveSoon()}; td.append(inp); tr.append(td); });
    const td=el("td"); const up=el("button","btn icn","▲"), dn=el("button","btn icn","▼"), x=el("button","btn icn dngr","✕");
    up.onclick=()=>{ if(i>0){doc.tiers.splice(i-1,0,doc.tiers.splice(i,1)[0]); renderTiers(); saveSoon();} };
    dn.onclick=()=>{ if(i<doc.tiers.length-1){doc.tiers.splice(i+1,0,doc.tiers.splice(i,1)[0]); renderTiers(); saveSoon();} };
    x.onclick=()=>{ doc.tiers.splice(i,1); renderTiers(); saveSoon(); };
    td.append(up,dn,x); tr.append(td); tb.append(tr);
  });
}
function renderLines(){ tripleList($("#lineRows"), doc.lines,
  [{k:"a",ph:"Label",w:"30%"},{k:"b",ph:"Price",w:"20%"},{k:"c",ph:"Note"}], renderLines); }
function renderSess(){ tripleList($("#sessRows"), doc.sessions,
  [{k:"k",ph:"Day",w:"30%"},{k:"v",ph:"Time"}], renderSess); }
function renderOpt(){ tripleList($("#optRows"), doc.optional,
  [{k:"a",ph:"Extra",w:"38%"},{k:"b",ph:"Price",w:"18%"},{k:"c",ph:"Note (optional)"}], renderOpt); }
function renderInc(){
  const h=$("#incRows"); h.innerHTML="";
  doc.included.forEach((v,i)=>{
    const r=el("div","listrow");
    const inp=el("input","in"); inp.value=v; inp.oninput=()=>{ doc.included[i]=inp.value; saveSoon(); };
    const up=el("button","btn icn","▲"), x=el("button","btn icn dngr","✕");
    up.onclick=()=>{ if(i>0){ doc.included.splice(i-1,0,doc.included.splice(i,1)[0]); renderInc(); saveSoon(); } };
    x.onclick=()=>{ doc.included.splice(i,1); renderInc(); saveSoon(); };
    r.append(inp,up,x); h.append(r);
  });
}
$("#tierAdd").onclick=()=>{ doc.tiers.push({a:"",b:"",c:""}); renderTiers(); saveSoon(); };
$("#lineAdd").onclick=()=>{ doc.lines.push({a:"",b:"",c:""}); renderLines(); saveSoon(); };
$("#sessAdd").onclick=()=>{ doc.sessions.push({k:"",v:""}); renderSess(); saveSoon(); };
$("#optAdd").onclick =()=>{ doc.optional.push({a:"",b:"",c:""}); renderOpt(); saveSoon(); };
$("#optFromList").onclick=()=> pickExtra(null, x=>{ doc.optional.push(...extraRows(x)); renderOpt(); saveSoon(); });
$("#tripStart").onclick=openStarters;
$("#tripType").onchange=()=>{ paintTripNote(); saveSoon(); };
$("#incAdd").onclick =()=>{ doc.included.push(""); renderInc(); saveSoon(); };
$("#incFromDays").onclick=()=>{
  let n=0;
  doc.days.forEach(d=>d.items.forEach(i=>{
    const t=(i.title||"").trim(); if(!t) return;
    if(/^(arrive|depart|breakfast|hotel check|airport transfer|meeting session)/i.test(t)) return;
    if(doc.included.some(x=>x.toLowerCase()===t.toLowerCase())) return;
    doc.included.push(t.replace(/^Optional\s*[—-]\s*/i,"")); n++;
  }));
  renderInc(); saveSoon(); toast(n?("Added "+n+" line"+(n===1?"":"s")+" — edit the wording to suit"):"Nothing new to add");
};

/* ── 9. design + link audit ─────────────────────────────────────────── */
const PRESETS = {
  jor:      {acc:"#00A66E",gold:"#B08D2E",ink:"#13251E"},
  night:    {acc:"#1B2A4A",gold:"#B4894A",ink:"#151A24"},
  atlantic: {acc:"#0F5C77",gold:"#C08A3E",ink:"#10222A"},
  heather:  {acc:"#5B4A78",gold:"#A88A55",ink:"#211C2B"}
};
$("#palPreset").onchange=e=>{
  const p=PRESETS[e.target.value]; if(!p)return;
  Object.assign(doc.design,p); bindMeta(); saveSoon(); toast("Palette applied");
};
function renderLinks(){
  const host=$("#linkAudit"); host.innerHTML="";
  const rows=[];
  doc.days.forEach(d=>d.items.forEach(i=>rows.push({where:(d.label||"Day")+" · "+(i.title||"Untitled"), url:i.link, item:i})));
  if(doc.meta.cEmail) rows.push({where:"Consultant email", url:"mailto:"+doc.meta.cEmail, fixed:true});
  if(doc.meta.cPhone) rows.push({where:"Consultant telephone", url:"tel:"+doc.meta.cPhone.replace(/[^\d+]/g,""), fixed:true});
  if(doc.meta.coWeb)  rows.push({where:"Company website", url:"https://"+doc.meta.coWeb.replace(/^https?:\/\//,""), fixed:true});
  const blank=rows.filter(r=>!r.url && !r.fixed).length;
  const head=el("p","mini");
  head.innerHTML = rows.length
    ? "<b>"+(rows.length-blank)+"</b> live link"+(rows.length-blank===1?"":"s")+" will be embedded in the PDF"+
      (blank?', <b style="color:var(--warn)">'+blank+"</b> item"+(blank===1?"":"s")+" have no link yet — add one below or leave it blank.":".")
    : "No itinerary items yet.";
  host.append(head);
  const tb=el("table","tb"); tb.style.marginTop="10px";
  tb.innerHTML='<thead><tr><th style="width:40%">Where</th><th>Address</th></tr></thead>';
  const body=el("tbody");
  rows.forEach(r=>{
    const tr=el("tr");
    tr.append(el("td",null,esc(r.where)));
    const td=el("td");
    if(r.fixed){ td.innerHTML='<span class="mini">'+esc(r.url)+'</span>'; }
    else{
      const inp=el("input","in"); inp.value=r.url||""; inp.placeholder="https://  (optional)";
      inp.oninput=()=>{ r.item.link=inp.value; saveSoon(); };
      td.append(inp);
    }
    tr.append(td); body.append(tr);
  });
  tb.append(body); host.append(tb);
}

/* ── 10. the document ───────────────────────────────────────────────── */
function docVars(){
  const d=doc.design, ink=d.ink||"#13251E";
  return {
    "--d-acc":d.acc, "--d-gold":d.gold, "--d-gold-lt":mix(d.gold,"#ffffff",.45),
    "--d-ink":ink, "--d-ink2":mix(ink,"#ffffff",.24), "--d-ink3":mix(ink,"#ffffff",.52),
    "--d-line":mix(ink,"#ffffff",.86), "--d-tint":mix(d.acc,"#ffffff",.94),
    /* the house green is bright; small labels on white need it deepened to
       stay readable in print, while headings keep the true colour          */
    "--d-accd":mix(d.acc,"#000000",.30),
    "--d-disp":d.disp, "--d-body":d.body
  };
}
function newPage(cls){
  const p=el("div","page"+(cls?" "+cls:""));
  const v=docVars(); for(const k in v) p.style.setProperty(k,v[k]);
  return p;
}
function mmPx(){
  const pr=$("#probe"); pr.innerHTML='<div style="width:100mm"></div>';
  const w=pr.firstChild.getBoundingClientRect().width; pr.innerHTML="";
  return w/100;
}
function linkLabel(url,custom){
  if(custom) return custom;
  try{ return url.replace(/^https?:\/\//,"").replace(/^www\./,"").replace(/\/$/,""); }
  catch(e){ return url; }
}
function href(url){
  if(!url) return "";
  if(/^(https?:|mailto:|tel:)/i.test(url)) return url;
  return "https://"+url;
}

/* the last photograph in the itinerary — used to close the document out */
function lastPhoto(){
  for(let i=doc.days.length-1;i>=0;i--){
    const items=doc.days[i].items;
    for(let j=items.length-1;j>=0;j--){
      const ph=items[j].photos||[];
      if(ph.length) return ph[ph.length-1].src;
    }
  }
  return MARKS.cover||null;
}
function firstPhoto(){
  for(const d of doc.days) for(const i of d.items) if(i.photos&&i.photos[0]) return i.photos[0].src;
  return MARKS.cover||null;
}
/* — the flow engine: pack groups of blocks into A4 pages —
   opts.cls  the class on the inner frame (which sets the printable area)
   opts.h    the height of that frame in mm                              */
function flowPages(groups, opts){
  opts = opts||{};
  const cls = opts.cls || "page-in flow";
  const PX=mmPx(), H=(opts.h!=null? opts.h : 297-19-19)*PX;
  const probe=$("#probe"); probe.innerHTML="";
  const pp=newPage(); const pin=el("div",cls); pp.append(pin); probe.append(pp);

  const hOf=b=>{ const cs=getComputedStyle(b);
    return b.getBoundingClientRect().height + parseFloat(cs.marginTop||0) + parseFloat(cs.marginBottom||0); };
  const measured=[];
  groups.forEach(gr=>{
    if(gr.length===1 && gr[0].classList && gr[0].classList.contains("h-break")){ measured.push({brk:true}); return; }
    const parts=gr.map(b=>{ pin.append(b); return {el:b, h:hOf(b)}; });
    const h=parts.reduce((a,p)=>a+p.h,0);
    /* a group taller than a whole page would be cut off at the fold, so it
       stops keeping together and its pieces flow on their own              */
    if(h > H && parts.length>1) parts.forEach(p=>measured.push({els:[p.el], h:p.h}));
    else measured.push({els:parts.map(p=>p.el), h:h});
  });
  probe.innerHTML="";

  const pages=[]; let cur=null, used=0;
  const push=()=>{ const p=newPage(); const inn=el("div",cls); p.append(inn);
    pages.push({page:p,inn:inn}); cur=inn; used=0; };
  push();
  measured.forEach(g=>{
    if(g.brk){ if(used>0) push(); return; }          /* the next day starts a new page */
    if(used>0 && used+g.h > H+2) push();
    g.els.forEach(e=>cur.append(e));
    used += g.h;
  });
  return pages;
}

/* anything still running past the bottom of its page, by page number */
function overflowPages(host){
  const bad=[];
  host.querySelectorAll(".page").forEach((p,i)=>{
    const inn=p.querySelector(".page-in.hflow"); if(!inn) return;
    const lim=inn.getBoundingClientRect().bottom+2;
    if(Array.from(inn.children).some(k=>k.getBoundingClientRect().bottom>lim)) bad.push(i+1);
  });
  return bad;
}

/* ══ HOUSE LAYOUT ══════════════════════════════════════════════════════
   A rebuild of the JOR A4 day template: a fixed cover carrying the
   itinerary and the map, banded content pages, and a pricing page.     */

/* Irish destinations, placed on the outline by latitude and longitude.
   The map spans roughly 10.50°W–5.43°W and 55.38°N–51.42°N.            */
const MAP_W=[-10.50,-5.43], MAP_H=[55.38,51.42];
function lonlat(lon,lat){
  return { x:+(((lon-MAP_W[0])/(MAP_W[1]-MAP_W[0]))*100).toFixed(1),
           y:+(((MAP_H[0]-lat)/(MAP_H[0]-MAP_H[1]))*100).toFixed(1) };
}
const PLACES=[
  ["Dublin",-6.2603,53.3498],["Cork",-8.4756,51.8985],["Galway",-9.0568,53.2707],
  ["Killarney",-9.5044,52.0599],["Limerick",-8.6267,52.6638],["Belfast",-5.9301,54.5973],
  ["Shannon",-8.8647,52.7100],["Waterford",-7.1101,52.2593],["Sligo",-8.4761,54.2766],
  ["Westport",-9.5229,53.8008],["Dingle",-10.2683,52.1409],["Kilkenny",-7.2448,52.6541],
  ["Adare",-8.7900,52.5640],["Cobh",-8.2944,51.8503],["Derry",-7.3086,54.9966],
  ["Kenmare",-9.5834,51.8802],["Ennis",-8.9864,52.8438],["Athlone",-7.9407,53.4239],
  ["Kinsale",-8.5222,51.7075],["Bunratty",-8.8117,52.6989],["Donegal",-8.1105,54.6538],
  ["Wicklow",-6.0446,52.9808],["Kilkee",-9.6431,52.6819],["Clifden",-10.0206,53.4886]
].map(p=>Object.assign({name:p[0]}, lonlat(p[1],p[2])));

/* ── the route map ───────────────────────────────────────────────────
   Drawn as vectors over the Ireland outline: no tile server, no API key,
   nothing fetched. That is what lets it embed in the PDF, print properly
   and still work with the file opened straight off a memory stick.      */
const PLACES_AT = window.JOR_PLACES || {};
const MAP_PX = {w:348, h:433};      /* the outline's own pixel geometry */

const LOOPS = window.JOR_LOOPS || {};
function resolveLoop(key){
  let l=LOOPS[key]; if(typeof l==="string") l=LOOPS[l];
  return Array.isArray(l) && l.length>2 ? l : null;
}
/* the stops as the line visits them, in map percent; a loop drive is
   entered at its point nearest the way in, ridden round, and left there */
function expandLoops(pins){
  const out=[];
  (pins||[]).forEach((p,i)=>{
    const L=p.loop && resolveLoop(p.loop);
    if(!L){ out.push({x:p.x, y:p.y}); return; }
    const ring=L.map(c=>Object.assign(lonlat(c[0],c[1]),{ll:c}));
    const ref=pins[i-1] || pins[i+1] || p;
    let k=0, best=Infinity;
    ring.forEach((c,j)=>{ const dd=(c.x-ref.x)**2+(c.y-ref.y)**2; if(dd<best){ best=dd; k=j; } });
    const go=ring.slice(k).concat(ring.slice(0,k)); go.push(go[0]);
    go.forEach((c,j)=>out.push({x:c.x, y:c.y, ll:c.ll, loop:true, first:j===0}));
  });
  return out;
}
function drawPoints(pins){
  return expandLoops(pins).map(w=>({X:w.x/100*MAP_PX.w, Y:w.y/100*MAP_PX.h, loop:!!w.loop, first:!!w.first}));
}
/* the stops in the order travelled, a return named after where it returns to */
function routeNames(pins){
  const nm=p=>(p.label||"").replace(/\n/g," & ");
  return (pins||[]).map(p=>{
    if(!p.ret) return nm(p);
    const to=(pins||[]).find(q=>!q.ret && Math.abs(q.x-p.x)<0.05 && Math.abs(q.y-p.y)<0.05);
    return to ? nm(to) : "";
  }).filter(Boolean);
}
function routeD(pts){
  let d="";
  for(let i=0;i<pts.length-1;i++){
    const a=pts[i], b=pts[i+1];
    if(i===0) d+="M"+a.X.toFixed(1)+" "+a.Y.toFixed(1);
    if(a.loop && b.loop && !b.first){ d+=" L"+b.X.toFixed(1)+" "+b.Y.toFixed(1); continue; }
    const mx=(a.X+b.X)/2, my=(a.Y+b.Y)/2;
    const dx=b.X-a.X, dy=b.Y-a.Y;
    const k=0.14;                                    /* a gentle bow, not a straight ruler line */
    const cx=mx-dy*k, cy=my+dx*k;
    d+=" Q"+cx.toFixed(1)+" "+cy.toFixed(1)+" "+b.X.toFixed(1)+" "+b.Y.toFixed(1);
  }
  return d;
}

/* one SVG holding the route, the numbered stops and their names */
/* ── placing the names ───────────────────────────────────────────────
   A name must never be struck through by the route. The side is chosen by
   looking away from the neighbouring stops, then every candidate is tested
   against the actual line and against names already placed; the first that
   is clear wins.                                                         */
const LBL_FS = 11;

/* the route as a simple polyline, whether it is the drawn curve or real roads */
function routePolyline(pts){
  const g = doc.routeGeom;
  if(g && g.length > 1)
    return g.map(p => [p[0]/100*MAP_PX.w, p[1]/100*MAP_PX.h]);
  const out = [];
  for(let i=0; i<pts.length-1; i++){
    const a=pts[i], b=pts[i+1];
    if(a.loop && b.loop && !b.first){ out.push([a.X,a.Y],[b.X,b.Y]); continue; }
    const mx=(a.X+b.X)/2, my=(a.Y+b.Y)/2;
    const dx=b.X-a.X, dy=b.Y-a.Y, k=0.14;
    const cx=mx-dy*k, cy=my+dx*k;
    for(let j=0; j<=8; j++){
      const t=j/8, u=1-t;
      out.push([u*u*a.X + 2*u*t*cx + t*t*b.X,
                u*u*a.Y + 2*u*t*cy + t*t*b.Y]);
    }
  }
  return out;
}

/* where a name would sit, given a side */
function labelBox(q, side, text){
  const lines = String(text).split("\n");
  const w = Math.max(12, Math.max.apply(null, lines.map(l=>l.length)) * LBL_FS * 0.55);
  const h = LBL_FS * 1.15 * lines.length, pad = 12;
  if(side==="r") return [q.X+pad,     q.Y-h/2, q.X+pad+w, q.Y+h/2];
  if(side==="l") return [q.X-pad-w,   q.Y-h/2, q.X-pad,   q.Y+h/2];
  if(side==="u") return [q.X-w/2,     q.Y-14-h, q.X+w/2,  q.Y-14];
  return             [q.X-w/2,     q.Y+9,    q.X+w/2,  q.Y+9+h];
}
function boxesOverlap(a,b){
  return !(a[2]<b[0] || b[2]<a[0] || a[3]<b[1] || b[3]<a[1]);
}
/* does a straight segment pass through the box? */
function segHitsBox(p, q, b){
  const inside = (x,y) => x>=b[0] && x<=b[2] && y>=b[1] && y<=b[3];
  if(inside(p[0],p[1]) || inside(q[0],q[1])) return true;
  const cross=(x1,y1,x2,y2,x3,y3,x4,y4)=>{
    const d=(x2-x1)*(y4-y3)-(y2-y1)*(x4-x3);
    if(!d) return false;
    const t=((x3-x1)*(y4-y3)-(y3-y1)*(x4-x3))/d;
    const u=((x3-x1)*(y2-y1)-(y3-y1)*(x2-x1))/d;
    return t>=0 && t<=1 && u>=0 && u<=1;
  };
  return cross(p[0],p[1],q[0],q[1], b[0],b[1], b[2],b[1]) ||
         cross(p[0],p[1],q[0],q[1], b[2],b[1], b[2],b[3]) ||
         cross(p[0],p[1],q[0],q[1], b[2],b[3], b[0],b[3]) ||
         cross(p[0],p[1],q[0],q[1], b[0],b[3], b[0],b[1]);
}
function boxHitsRoute(b, line){
  for(let i=0;i<line.length-1;i++) if(segHitsBox(line[i], line[i+1], b)) return true;
  return false;
}

function labelPos(pts, i, line, taken){
  const p = pts[i].p, q = pts[i];
  if(p.side==="l"||p.side==="r"||p.side==="u"||p.side==="d") return p.side;

  /* preference order: away from the neighbouring stops first */
  let vx=0, vy=0;
  [i-1,i+1].forEach(j=>{
    if(j<0||j>=pts.length) return;
    const dx=pts[j].X-q.X, dy=pts[j].Y-q.Y, L=Math.hypot(dx,dy)||1;
    vx+=dx/L; vy+=dy/L;
  });
  vx=-vx; vy=-vy;
  const order = (!vx && !vy)
    ? (q.X>MAP_PX.w*0.62 ? ["l","r","u","d"] : ["r","l","u","d"])
    : (Math.abs(vx)>=Math.abs(vy)
        ? [vx>0?"r":"l", vy>0?"d":"u", vy>0?"u":"d", vx>0?"l":"r"]
        : [vy>0?"d":"u", vx>0?"r":"l", vx>0?"l":"r", vy>0?"u":"d"]);

  for(const side of order){
    const b = labelBox(q, side, p.label||"");
    if(b[0] < -34 || b[2] > MAP_PX.w+34) continue;      /* off the card */
    if(boxHitsRoute(b, line)) continue;
    if(taken.some(t=>boxesOverlap(b,t))) continue;
    taken.push(b);
    return side;
  }
  /* Nothing beside the dot is clear — a stop inside its own loop, or a
     crowded corner. Stand the name further out, on the first spot clear of
     the route and of every other name, and draw a leader back to the dot.
     Directions away from the neighbouring stops are tried first.          */
  const lines = String(p.label||"").split("\n");
  const w = Math.max(12, Math.max.apply(null, lines.map(l=>l.length)) * LBL_FS * 0.55);
  const h = LBL_FS * 1.15 * lines.length;
  const dirs = [[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]]
    .map(d=>{ const L=Math.hypot(d[0],d[1]); return [d[0]/L, d[1]/L]; })
    .sort((a,b)=>(b[0]*vx+b[1]*vy)-(a[0]*vx+a[1]*vy));
  let spare = null;
  for(const r of [24, 36, 50, 66, 84]){
    for(const d of dirs){
      const ax=q.X+d[0]*r, ay=q.Y+d[1]*r;
      const x0 = d[0]>0.3 ? ax : (d[0]<-0.3 ? ax-w : ax-w/2);
      const y0 = d[1]>0.3 ? ay : (d[1]<-0.3 ? ay-h : ay-h/2);
      const b = [x0, y0, x0+w, y0+h];
      if(b[0] < -34 || b[2] > MAP_PX.w+34 || b[1] < -20 || b[3] > MAP_PX.h+20) continue;
      if(boxHitsRoute(b, line)) continue;
      if(taken.some(t=>boxesOverlap(b,t))) continue;
      const cx=Math.min(Math.max(q.X,b[0]),b[2]), cy=Math.min(Math.max(q.Y,b[1]),b[3]);
      const k=Math.hypot(cx-q.X,cy-q.Y)||1;
      const from=[q.X+(cx-q.X)/k*9, q.Y+(cy-q.Y)/k*9];
      const pick={lead:true, box:b, from:from, to:[cx,cy]};
      if(!leaderCrosses(from,[cx,cy],line)){ taken.push(b); return pick; }
      if(!spare) spare=pick;              /* clear box, but its leader crosses the line */
    }
  }
  if(spare){ taken.push(spare.box); return spare; }
  const side = order[0];
  taken.push(labelBox(q, side, p.label||""));
  return side;
}
/* does a short leader cross the drawn route? */
function segCross(a,b,c,d){
  const o=(p,q,r)=>Math.sign((q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]));
  return o(a,b,c)!==o(a,b,d) && o(c,d,a)!==o(c,d,b);
}
function leaderCrosses(a,b,line){
  for(let i=0;i<line.length-1;i++) if(segCross(a,b,line[i],line[i+1])) return true;
  return false;
}

function mapSvg(pins, o){
  o=o||{}; pins=pins||[];
  const pts=pins.map(p=>({X:p.x/100*MAP_PX.w, Y:p.y/100*MAP_PX.h, p:p}));
  const rpts=drawPoints(pins);                     /* returns and loops included */
  const acc=o.acc||doc.design.acc, gold=o.gold||doc.design.gold, ink=o.ink||doc.design.ink;
  const shown=pts.filter(q=>!q.p.ret).length;
  const num=o.numbered!==false && shown>1;
  let s='<svg class="jor-route" viewBox="0 0 '+MAP_PX.w+' '+MAP_PX.h+'" xmlns="http://www.w3.org/2000/svg" '+
        'style="position:absolute;inset:0;width:100%;height:100%;overflow:visible">';
  if(rpts.length>1){
    /* the real road line when we have one, otherwise the drawn curve */
    const geom=doc.routeGeom;
    const d = (geom && geom.length>1)
      ? "M"+geom.map(g=>(g[0]/100*MAP_PX.w).toFixed(1)+" "+(g[1]/100*MAP_PX.h).toFixed(1)).join(" L")
      : routeD(rpts);
    s+='<path d="'+d+'" fill="none" stroke="'+gold+'" stroke-width="2.6" stroke-linecap="round" '+
       'stroke-linejoin="round" opacity=".95"'+(o.animate?' class="jor-draw"':'')+'/>';
  }
  const line = rpts.length>1 ? routePolyline(rpts) : [];
  const taken = [];
  let no=0;
  pts.forEach((q,i)=>{
    if(q.p.ret) return;                            /* a return has no stop of its own */
    no++;
    const delay=2.1+(no-1)*0.42;
    const anim=d=>o.animate ? ' class="jor-stop" style="animation-delay:'+d+'s"' : '';
    s+='<circle cx="'+q.X.toFixed(1)+'" cy="'+q.Y.toFixed(1)+'" r="'+(num?7:5)+'" fill="'+acc+'" '+
       'stroke="#fff" stroke-width="1.6"'+anim(delay)+'/>';
    if(num) s+='<text x="'+q.X.toFixed(1)+'" y="'+(q.Y+2.6).toFixed(1)+'" text-anchor="middle" '+
       'font-size="8" font-weight="700" fill="#fff" font-family="system-ui,Segoe UI,Arial,sans-serif"'+
       anim(delay)+'>'+no+'</text>';
    if(q.p.label){
      const pos=labelPos(pts,i,line,taken);
      const lines=String(q.p.label).split("\n"), lh=LBL_FS*1.15, extra=lines.length-1;
      let tx=q.X, ty=q.Y+3.5, anchor="start";
      if(pos && pos.lead){
        s+='<line x1="'+pos.from[0].toFixed(1)+'" y1="'+pos.from[1].toFixed(1)+'" x2="'+pos.to[0].toFixed(1)+
           '" y2="'+pos.to[1].toFixed(1)+'" stroke="'+ink+'" stroke-width=".8" opacity=".6"'+anim(delay+0.2)+'/>';
        tx=pos.box[0]; ty=pos.box[1]+LBL_FS*0.9;
      }
      else if(pos==="r"){ tx=q.X+12; ty-=extra*lh/2; }
      else if(pos==="l"){ tx=q.X-12; anchor="end"; ty-=extra*lh/2; }
      else if(pos==="u"){ ty=q.Y-14+LBL_FS*0.15-extra*lh; anchor="middle"; }
      else { ty=q.Y+9+LBL_FS*0.9; anchor="middle"; }
      const spans=lines.map((ln,j)=>{
        const dy = j ? ' dy="'+lh.toFixed(1)+'"' : '';
        return '<tspan x="'+tx.toFixed(1)+'"'+dy+'>'+esc(ln)+'</tspan>';
      }).join("");
      s+='<text x="'+tx.toFixed(1)+'" y="'+ty.toFixed(1)+'" '+
         'text-anchor="'+anchor+'" font-size="11" font-weight="600" fill="'+ink+'" '+
         'font-family="system-ui,Segoe UI,Arial,sans-serif"'+anim(delay+0.25)+'>'+spans+'</text>';
    }
  });
  return s+'</svg>';
}

function mapPins(o){
  const wrap=el("div","h-mapwrap");
  const img=el("img"); img.src=MARKS.map||""; img.alt="Ireland";
  wrap.append(img);
  const layer=el("div");
  layer.style.cssText="position:absolute;inset:0";
  layer.innerHTML=mapSvg(doc.pins||[], o||{});
  wrap.append(layer);
  return wrap;
}

/* ── the waymarker ───────────────────────────────────────────────────
   Drawn in the spirit of the Discovery Point markers along the Wild
   Atlantic Way: a heavy steel post that turns a right angle and runs away
   as a zigzag wave, with a weathered blade standing in front of it that
   carries the place name, read from the bottom up. Our own drawing — it
   borrows the silhouette, not the national branding.                    */
function waymarkerSvg(name, o){
  o=o||{};
  const steel  = o.steel  || "#C2CFC8";
  const shadow = o.shadow || "#8C9A93";
  const rust   = o.rust   || "#9C4A26";
  const rustDk = o.rustDk || "#7B3A1C";
  const label  = String(name||"").toUpperCase();

  const W=200, H=340;
  const postX=104, top=40, ground=334, T=15;        /* plate thickness */

  /* post, right angle, then three teeth of wave */
  let d="M "+postX+" "+ground+" L "+postX+" "+top+" L 128 "+top;
  let x=128, up=true;
  for(let i=0;i<5;i++){ x+=15; d+=" L "+x+" "+(top+(up?-18:0)); up=!up; }

  const bladeW=21, bladeX=postX-26;                 /* stands in front of the post */
  const bladeLen=Math.max(120, Math.min(250, label.length*13.5+64));
  const bladeTop=ground-bladeLen;

  /* the wave and its shadow reach past the drawing itself, so the box is
     given a margin rather than cropping the end off the sign */
  const M=18;
  let s='<svg class="jor-post" viewBox="'+(-M)+' '+(-M)+' '+(W+M*2)+' '+(H+M*2)+'" '+
        'xmlns="http://www.w3.org/2000/svg" style="overflow:visible">';
  /* the steel, with a darker edge behind it so it reads as plate not wire */
  s+='<path d="'+d+'" fill="none" stroke="'+shadow+'" stroke-width="'+(T+3)+'" '+
     'stroke-linecap="butt" stroke-linejoin="miter" stroke-miterlimit="6" transform="translate(2.5,2.5)"'+
     (o.animate?' class="jor-draw d0"':'')+'/>';
  s+='<path d="'+d+'" fill="none" stroke="'+steel+'" stroke-width="'+T+'" '+
     'stroke-linecap="butt" stroke-linejoin="miter" stroke-miterlimit="6"'+
     (o.animate?' class="jor-draw d1"':'')+'/>';
  /* the name blade */
  s+='<g'+(o.animate?' class="jor-postlabel" style="animation-delay:1.2s"':'')+'>'+
     '<rect x="'+bladeX+'" y="'+bladeTop+'" width="'+bladeW+'" height="'+bladeLen+'" fill="'+rust+'"/>'+
     '<rect x="'+(bladeX+bladeW-4)+'" y="'+bladeTop+'" width="4" height="'+bladeLen+'" fill="'+rustDk+'"/>'+
     '<text x="'+(bladeX+bladeW/2-1)+'" y="'+(bladeTop+bladeLen/2)+'" text-anchor="middle" '+
     'transform="rotate(-90 '+(bladeX+bladeW/2-1)+' '+(bladeTop+bladeLen/2)+')" '+
     'font-size="13" font-weight="700" letter-spacing="3" fill="#F7EFE9" dominant-baseline="middle" '+
     'font-family="system-ui,Segoe UI,Arial,sans-serif">'+esc(label)+'</text></g>';
  return s+'</svg>';
}

/* ── keeping the map honest ──────────────────────────────────────────
   One stop per region, in the order the itinerary visits them. Plotting
   individual venues on a map of Ireland is meaningless — Trinity College
   and the Guinness Storehouse are the same dot at this scale — so the map
   works at the only scale it can: where the programme actually travels. */
/* counties that are only counties — a finer area on the same dot replaces
   them. Dublin, Cork, Galway, Limerick, Kilkenny, Waterford and Belfast are
   cities people stay in, so they keep their name beside the finer one.   */
const COUNTY_AREAS = ["Kerry","Clare","Mayo","Donegal","Sligo","Wicklow","Antrim"];
function loopKey(it){
  if(it.place && LOOPS[it.place]) return it.place;
  if(it.tmpl && LOOPS[it.tmpl]) return it.tmpl;
  return "";
}
function pinName(names){
  const fine=names.filter(n=>COUNTY_AREAS.indexOf(n)<0);
  return (fine.length?fine:names).slice(0,2).join("\n");
}
function itineraryPins(){
  const pins=[], names=new Map();
  /* one dot when two would touch: measured on the drawn map, where a
     numbered stop is 14px across                                     */
  const near=(a,b)=>Math.hypot((a.x-b.x)*MAP_PX.w/100, (a.y-b.y)*MAP_PX.h/100) < 15;
  /* two areas on the same dot share it: a county gives way to the finer
     name, two fine names stack one above the other                       */
  const absorb=(pin,name,lk)=>{
    if(!pin) return;
    const n=names.get(pin); if(name && n.indexOf(name)<0) n.push(name);
    pin.label=pinName(n);
    if(lk && !pin.loop) pin.loop=lk;
  };
  doc.days.forEach(d=>(d.items||[]).forEach(it=>{
    const at = (it.place && PLACES_AT["_"+it.place]) || (it.tmpl && PLACES_AT[it.tmpl]);
    if(!at) return;
    const name = (it.place && it.place!=="Any") ? it.place : (it.title||"");
    const p=lonlat(at[0],at[1]), lk=loopKey(it);
    const last=pins[pins.length-1];
    if(last && near(last,p)){                        /* still in the same place */
      absorb(last.ret ? pins.find(q=>!q.ret && near(q,last)) : last, name, lk);
      return;
    }
    const before=pins.find(q=>!q.ret && near(q,p));
    if(before){                                      /* back to somewhere already on the map */
      absorb(before,name,lk);
      pins.push({x:before.x, y:before.y, label:"", side:"auto", ret:true});
      return;
    }
    const pin={x:p.x, y:p.y, label:"", side:"auto"};
    names.set(pin,[]); absorb(pin,name,lk); pins.push(pin);
  }));
  return pins;
}
function samePins(a,b){
  if(a.length!==b.length) return false;
  return a.every((p,i)=>p.label===b[i].label && !!p.ret===!!b[i].ret &&
    (p.loop||"")===(b[i].loop||"") &&
    Math.abs(p.x-b[i].x)<0.05 && Math.abs(p.y-b[i].y)<0.05);
}
function rebuildPins(){
  if((doc.design.route||"auto")==="manual") return false;
  const next=itineraryPins();
  if(samePins(doc.pins||[], next)) return false;
  doc.pins=next;
  doc.routeGeom=null;                 /* the stops moved, so the road line is stale */
  return true;
}
/* called after anything that changes the itinerary */
function syncMap(){
  showUnplaced();
  const changed=rebuildPins();
  if(changed){
    renderPins();
    if(doc.design.roads==="1") roadsSoon();
  }
  return changed;
}

/* ── real roads ──────────────────────────────────────────────────────
   The only part of the studio that touches the internet, and only when
   you press the button. It asks a public routing service for the driving
   line between the stops, then keeps the shape inside the proposal — so
   the PDF, the website and every later open stay entirely offline.     */
function pctToLonLat(x,y){
  return [ MAP_W[0] + (x/100)*(MAP_W[1]-MAP_W[0]),
           MAP_H[0] - (y/100)*(MAP_H[0]-MAP_H[1]) ];
}
function simplify(pts, minGap){
  const out=[];
  pts.forEach((p,i)=>{
    if(i===0 || i===pts.length-1){ out.push(p); return; }
    const q=out[out.length-1];
    if(Math.abs(p[0]-q[0])>minGap || Math.abs(p[1]-q[1])>minGap) out.push(p);
  });
  return out;
}
let roadT=null;
function roadsSoon(){ clearTimeout(roadT); roadT=setTimeout(()=>snapRouteToRoads(true), 400); }
async function snapRouteToRoads(quiet){
  const pins=doc.pins||[];
  const way=expandLoops(pins);
  if(way.length<2){ if(!quiet) toast("This programme only reaches one place — there is no route to draw"); return; }
  const st=$("#roadState"); if(st) st.textContent="Asking the routing service…";
  try{
    const coords=way.map(w=>{ const ll=w.ll || pctToLonLat(w.x,w.y);
      return (+ll[0]).toFixed(5)+","+(+ll[1]).toFixed(5); }).join(";");
    const url="https://router.project-osrm.org/route/v1/driving/"+coords+
              "?overview=full&geometries=geojson";
    const r=await fetch(url,{mode:"cors"});
    if(!r.ok) throw new Error("HTTP "+r.status);
    const j=await r.json();
    const line=j && j.routes && j.routes[0] && j.routes[0].geometry &&
               j.routes[0].geometry.coordinates;
    if(!line || line.length<2) throw new Error("no route returned");
    const pct=line.map(c=>[
      +(((c[0]-MAP_W[0])/(MAP_W[1]-MAP_W[0]))*100).toFixed(2),
      +(((MAP_H[0]-c[1])/(MAP_H[0]-MAP_H[1]))*100).toFixed(2)
    ]);
    doc.routeGeom=simplify(pct, 0.22);
    const km=j.routes[0].distance? Math.round(j.routes[0].distance/1000) : null;
    renderPins(); saveSoon(); roadStatus(km);
  }catch(e){
    doc.routeGeom=null; renderPins();
    if(st) st.textContent="Could not reach the routing service — the smooth line is being used instead. "+
      "Check the connection and tick the box again.";
    if(!quiet) toast("Could not reach the routing service");
  }
}
/* every Area typed into the itinerary that we cannot place on the map */
function unplacedAreas(){
  const out=[];
  doc.days.forEach(d=>(d.items||[]).forEach(it=>{
    const a=(it.place||"").trim();
    if(!a || a==="Any") return;
    if(PLACES_AT["_"+a] || (it.tmpl && PLACES_AT[it.tmpl])) return;
    if(out.indexOf(a)<0) out.push(a);
  }));
  return out;
}
function showUnplaced(){
  const warn=$("#mapMissing"); if(!warn) return;
  const miss=unplacedAreas();
  warn.textContent = miss.length
    ? (miss.length===1?"“"+miss[0]+"” is not a place the map knows, so it is not marked. "
                      :"These are not places the map knows, so they are not marked: "+miss.join(", ")+". ")
      +"Pick from the list in the Area box, or ask for the name to be added."
    : "";
  warn.style.display = miss.length ? "" : "none";
}
function roadStatus(km){
  const st=$("#roadState"); if(!st) return;
  showUnplaced();
  const n=expandLoops(doc.pins||[]).length;
  if(doc.design.roads!=="1"){ st.textContent = n>1
    ? "The line between stops is drawn as a smooth curve. Tick the box for the real driving route."
    : "One place, so the map simply marks it."; return; }
  if(n<2){ st.textContent="Only one place in this itinerary — there is no route to draw."; return; }
  if(doc.routeGeom && doc.routeGeom.length>1)
    st.textContent="Following real roads"+(km?" — about "+km+" km of driving":"")+
      ". The shape is kept in the file, so the PDF and the website stay offline.";
  else st.textContent="Waiting for the routing service…";
}

function houseCover(){
  const m=doc.meta, p=newPage();
  const c=el("div","h-cover");

  const photo=el("div","h-photo");
  photo.style.backgroundImage='url("'+(MARKS.cover||"")+'")';
  c.append(photo);
  if(MARKS.logo){ const l=el("img","h-mark"); l.src=MARKS.logo; c.append(l); }
  if(doc.design.badge==="1" && MARKS.badge){ const b=el("img","h-badge"); b.src=MARKS.badge; c.append(b); }

  const t=el("div","h-ctitle");
  let th='<div class="cl">'+esc(m.client||m.title||"")+'</div><div class="cw"></div>';
  if(m.ref) th+='<span class="cr">'+esc(T("ourRef"))+' '+esc(m.ref)+'</span>';
  if(m.title && m.client) th+='<span class="ct">'+esc(m.title)+'</span>';
  if(m.dates) th+='<span class="cd">'+esc(m.dates)+'</span>';
  if(m.subtitle) th+='<div class="cs">'+esc(m.subtitle)+'</div>';
  t.innerHTML=th; c.append(t);
  c.append(el("div","h-rulewrap"));

  const mid=el("div","h-mid");
  /* the itinerary panel is a fixed height, so tighten it as the days mount up */
  const n=doc.days.length;
  const days=el("div","h-days"+(n>7?" denser":(n>4?" dense":"")));
  /* the places the programme actually visits, in order — the same list the
     map beside it is drawing, so the cover answers "where are we going?"
     without anyone having to reach the day pages                          */
  const where = (doc.pins||[]).filter(p=>!p.ret).map(p=>(p.label||"").replace(/\n/g,"  ·  ")).filter(Boolean);
  const whereLine = where.length ? where.join("  ·  ")
                  : (itineraryDestination().split(", ").join("  ·  ") || m.destination || "");
  let dh='<span class="kick2">'+esc(byLang(m.kicker,"kicker")||T("kicker"))+'</span>'+
          '<h2>'+esc(T("itinerary"))+'</h2>'+
          (whereLine?'<div class="h-where">'+esc(whereLine)+'</div>':'')+
          '<div class="hr"></div>';
  days.innerHTML=dh;
  doc.days.forEach((d,i)=>{
    const a=el("a","h-drow"); a.href="#day-"+d.id;
    const dd=dayDateTiny(i);
    const area=dayArea(d), prev=i?dayArea(doc.days[i-1]):null;
    const moved = area && area!==prev && where.length>1;
    a.innerHTML='<b>'+esc(d.label||(T("day")+" "+String(i+1).padStart(2,"0")))+'</b>'+
      '<span>'+esc(d.title||"")+(dd?' <u>'+esc(dd)+'</u>':'')+'</span>'+
      (moved?'<em>'+esc(area)+'</em>':'')+
      '<i data-pgfor="'+d.id+'"></i>';
    days.append(a);
  });
  const mapbox=el("div","h-mapbox"); mapbox.append(mapPins());
  mid.append(days,mapbox); c.append(mid);

  const f=el("div","h-cfoot");
  let fh="";
  if(m.prepared) fh+='<div><b>'+esc(T("prepared"))+'</b>'+esc(m.prepared)+'</div>';
  if(m.cName)    fh+='<div><b>'+esc(T("consultant"))+'</b>'+esc(m.cName)+'</div>';
  if(m.cEmail)   fh+='<div><b>'+esc(T("email"))+'</b><a href="mailto:'+esc(m.cEmail)+'">'+esc(m.cEmail)+'</a></div>';
  if(m.cPhone)   fh+='<div><b>'+esc(T("phone"))+'</b><a href="tel:'+esc(m.cPhone.replace(/[^\d+]/g,""))+'">'+esc(m.cPhone)+'</a></div>';
  if(m.coWeb)    fh+='<div><b>'+esc(T("online"))+'</b><a href="'+esc(href(m.coWeb))+'">'+esc(m.coWeb)+'</a></div>';
  f.innerHTML=fh; c.append(f);
  c.append(wedgeMark());

  p.append(c);
  return p;
}

function houseHead(title){
  const m=doc.meta, h=el("div","h-head");
  const b=el("div","hb");
  b.innerHTML='<h1>'+esc(title)+'</h1>'+(m.dates?'<p>'+esc(m.dates)+'</p>':'');
  h.append(b);
  if(MARKS.badge && doc.design.badge==="1"){ const i=el("img"); i.src=MARKS.badge; h.append(i); }
  h.append(el("div","grule"));
  return h;
}
function houseFoot(num){
  const m=doc.meta, f=el("div","h-bfoot");
  let s="";
  if(m.cName)  s+='<span>'+esc(m.cName)+'</span>';
  if(m.cEmail) s+='<span><a href="mailto:'+esc(m.cEmail)+'">'+esc(m.cEmail)+'</a></span>';
  if(m.cPhone) s+='<span><a href="tel:'+esc(m.cPhone.replace(/[^\d+]/g,""))+'">'+esc(m.cPhone)+'</a></span>';
  if(m.coWeb) s+='<span><b>'+esc(T("online"))+'</b> <a href="'+esc(href(m.coWeb))+'">'+esc(m.coWeb)+'</a></span>';
  s+='<span class="pn">'+num+'</span>';
  f.innerHTML=s;
  f.append(wedgeMark());
  return f;
}

/* the green corner wedge, carrying the mark rather than a web address */
function wedgeMark(){
  const w=el("div","h-wedge");
  if(MARKS.logo){ const i=el("img"); i.src=MARKS.logo; i.alt="JOR Ireland"; w.append(i); }
  return w;
}

/* Days flow one after another rather than taking a page each. The heading is
   tied to its first paragraph so it can never be left stranded at the foot of
   a page; the paragraphs after that break freely; the photographs move as a
   block so a day's pictures are never split across the fold.               */
let houseUsed=new Set();        /* photographs already printed in this document */
function houseDayBlocks(){
  const groups=[];
  const usedPhotos=houseUsed=new Set();   /* no photograph twice in the same document */
  doc.days.forEach((d,i)=>{
    const head=el("div","h-dayhead");
    head.dataset.day=d.id;
    const dd=dayDateShort(i);
    head.innerHTML='<h2><em>'+esc(d.label||(T("day")+" "+(i+1)))+'</em>'+
      (dd?'<i>'+esc(dd)+'</i>':'')+' — '+esc(d.title||"")+'</h2>';

    const opening=[head];
    const intro=nl2p(d.intro);
    if(intro.length) opening.push(el("p","h-p",esc(intro.shift())));
    groups.push(opening);
    intro.forEach(t=> groups.push([el("p","h-p",esc(t))]));

    /* Each location is ruled off from the one before it, with its timing and
       name in small caps, so the page reads as a programme and not as one
       unbroken block of prose.                                            */
    d.items.forEach((it,ii)=>{
      const paras=nl2p(it.text);
      const label=[it.time, it.title].filter(Boolean).join("  ·  ");
      const first=[];
      if(label){
        const h=el("div","h-itemhead"+(ii===0&&!intro.length?" first":"")+(it.opt?" opt":""));
        h.textContent=(it.opt?T("optional")+"  ·  ":"")+label+(it.opt&&it.price?"  ·  "+it.price:"");
        first.push(h);
      }
      if(paras.length) first.push(el("p","h-p",esc(paras.shift())));
      if(first.length) groups.push(first);
      paras.forEach(t=> groups.push([el("p","h-p",esc(t))]));
    });

    /* Printed copies cannot be clicked, so the address is written out beside
       the name — never "click here", which reads as a mistake on paper.  */
    const links=d.items.filter(it=>it.link);
    if(links.length){
      const l=el("div","h-links");
      l.innerHTML=links.map(it=>'<a href="'+esc(href(it.link))+'"><b>'+
        esc(it.linkLabel||it.title||"More")+'</b><i>'+esc(linkLabel(it.link))+'</i></a>').join("");
      groups.push([l]);
    }

    const pics=[];
    d.items.forEach(it=>(it.photos||[]).forEach(p=>{
      if(pics.length<5 && !usedPhotos.has(p.src)){ usedPhotos.add(p.src); pics.push(p.src); } }));
    if(pics.length){
      const g=el("div","h-grid n"+pics.length);
      pics.forEach(function(src){ const c=el("div"); c.style.backgroundImage='url("'+src+'")'; g.append(c); });
      groups.push([g]);
    }
    /* the day's optional extras, boxed at the end of the day. A long list
       carries over the page a row at a time, heading kept with the first. */
    const xs=dayExtras(d);
    const capTxt = (d.xcap && xs.length) ? (T("lang")==="fr"
        ? "* maximum de "+d.xcap+" visite"+(Number(d.xcap)>1?"s":"")+" en option aujourd’hui"
        : "* maximum of "+d.xcap+" optional visit"+(Number(d.xcap)>1?"s":"")+" today") : "";
    if(xs.length && doc.design.dayExtras!=="0"){
      xs.forEach((x,xi)=>{
        const r=el("div","h-xrow"+(!capTxt && xi===xs.length-1?" last":""));
        r.innerHTML='<span class="xn">'+esc(x.a)+(x.c?'<i>'+esc(x.c)+'</i>':'')+'</span>'+(x.b?'<b>'+esc(x.b)+'</b>':'');
        if(xi===0){ const hd=el("div","h-xhead"); hd.textContent=T("optionalExtras"); groups.push([hd,r]); }
        else groups.push([r]);
      });
      if(capTxt){ const cn=el("div","h-xnote"); cn.textContent=capTxt; groups.push([cn]); }
    }
    if(i<doc.days.length-1)
      groups.push([el("div", doc.design.dayPage==="1" ? "h-break" : "h-dayend")]);
  });
  return groups;
}

function housePricingRates(){
  const g=[], m=doc.meta;
  const head=el("div");
  head.innerHTML='<div class="h-sec">'+esc(T("rates"))+(m.dates?T("colon")+esc(m.dates):"")+'</div>'+
    (m.rateNote?'<p style="margin:-2mm 0 4mm;font-size:9.6pt;color:var(--d-ink3)">'+esc(m.rateNote)+'</p>':'');
  const grp=[head];
  if(doc.tiers.length){
    const t=el("table","h-rt");
    t.innerHTML='<tbody>'+doc.tiers.map(r=>'<tr><td class="k">'+esc(r.a)+'</td>'+
      '<td class="v"><b>'+esc(r.b)+'</b>'+(r.c?" "+esc(r.c):"")+'</td></tr>').join("")+'</tbody>';
    grp.push(t);
  }
  g.push(grp);

  doc.lines.forEach(l=>{
    if(!l.a&&!l.b) return;
    const t=el("table","h-rt");
    t.innerHTML='<tbody><tr><td class="k">'+esc(l.a)+(l.c?'<small>'+esc(l.c)+'</small>':'')+'</td>'+
      '<td class="v"><b>'+esc(l.b)+'</b></td></tr></tbody>';
    g.push([t]);
  });

  const sess=doc.sessions.filter(s=>s.k||s.v);
  if(sess.length){
    const t=el("table","h-rt");
    t.innerHTML='<tbody>'+sess.map((s,i)=>'<tr>'+
      (i===0?'<td class="k" rowspan="'+sess.length+'">Session times</td>':'')+
      '<td class="v">'+esc(s.k)+(s.k&&s.v?", ":"")+'<b>'+esc(s.v)+'</b></td></tr>').join("")+'</tbody>';
    g.push([t]);
  }
  return g;
}

/* what the price covers — full page width, so the two column list fills it */
/* the optional extras written into the days, plus any typed on the Included
   tab — one list, gathered in itinerary order                            */
/* a day's optional extras: the ones listed for it, then any location in it
   that is marked optional                                                */
function dayExtras(d){
  const out=(d.extras||[]).filter(x=>(x.a||"").trim()).map(x=>({a:x.a, b:x.b||"", c:x.c||""}));
  (d.items||[]).forEach(it=>{ if(it.opt && it.title) out.push({a:it.title, b:it.price||"", c:it.time||""}); });
  return out;
}
function allOptional(){
  const out=[];
  doc.days.forEach((d,i)=>dayExtras(d).forEach(x=>{
    out.push({a:x.a, b:x.b, c:(d.label||(T("day")+" "+(i+1)))+(x.c?" · "+x.c:"")});
  }));
  doc.optional.filter(o=>o.a).forEach(o=>out.push(o));
  return out;
}

/* A list goes one line at a time, so a long one carries on over the page
   rather than being cut off at the foot of it. The heading stays with the
   first line.                                                            */
function listGroups(head, lines){
  return lines.map((html,i)=>{
    const ul=el("ul","h-inc"+(i>0?" cont":"")+(i<lines.length-1?" more":""));
    ul.innerHTML='<li>'+html+'</li>';
    return i===0 ? [head, ul] : [ul];
  });
}
function housePricingIncludes(){
  const g=[];
  const inc=doc.included.filter(Boolean);
  if(inc.length){
    const h=el("div","h-sec"); h.textContent=T("costIncludes");
    listGroups(h, inc.map(x=>esc(x))).forEach(x=>g.push(x));
  }
  const opt=allOptional();
  if(opt.length){
    const h=el("div","h-sec"); h.textContent=T("optional"); h.style.marginTop="4mm";
    listGroups(h, opt.map(o=>esc(o.a)+(o.b?' <b>'+esc(o.b)+'</b>':'')+
      (o.c?'<br><span style="font-size:8.6pt;color:var(--d-ink3)">'+esc(o.c)+'</span>':'')))
      .forEach(x=>g.push(x));
  }
  return g;
}

function houseRail(){
  const m=doc.meta, r=el("div","h-rail");
  let h="";
  if(m.ref) h+='<div class="h-card"><span>'+esc(T("ourReference"))+'</span>'+esc(m.ref)+'</div>';
  const bullets = (byLang(m.terms,"terms")||"").split(/(?<=\.)\s+/).map(s=>s.trim()).filter(Boolean);
  if(bullets.length) h+='<ul class="h-terms">'+bullets.map(b=>'<li>'+esc(b)+'</li>').join("")+'</ul>';
  h+='<div class="h-rcontact">'+
     (m.cName?'<b>'+esc(m.cName)+'</b>':'')+
     (m.cEmail?'<a href="mailto:'+esc(m.cEmail)+'">'+esc(m.cEmail)+'</a>':'')+
     (m.cPhone?'<a href="tel:'+esc(m.cPhone.replace(/[^\d+]/g,""))+'">'+esc(m.cPhone)+'</a>':'')+
     '</div>';
  r.innerHTML=h;
  return r;
}

/* the people to contact, with their photographs, at the end of the document */
function houseTeam(){
  const team=(doc.meta.team||[]).filter(p=>(p.name||"").trim());
  if(!team.length) return [];
  const h=el("div","h-sec"); h.textContent=T("contacts"); h.style.marginTop="6mm";
  const g=el("div","h-team n"+Math.min(team.length,3));
  team.forEach(p=>{
    const c=el("div","h-person");
    const ph=el("div","ph");
    if(p.photo) ph.style.backgroundImage='url("'+p.photo+'")';
    else ph.textContent=(p.name.match(/\b\w/g)||[]).slice(0,2).join("").toUpperCase();
    const t=el("div","tx");
    t.innerHTML='<b>'+esc(p.name)+'</b>'+(p.role?'<span>'+esc(p.role)+'</span>':'')+
      (p.email?'<a href="mailto:'+esc(p.email)+'">'+esc(p.email)+'</a>':'')+
      (p.phone?'<a href="tel:'+esc(p.phone.replace(/[^\d+]/g,""))+'">'+esc(p.phone)+'</a>':'');
    c.append(ph,t); g.append(c);
  });
  return [[h,g]];
}

function buildHouse(host){
  const m=doc.meta;
  const cover=houseCover();
  const pages=[];

  const team=houseTeam(), ratesOn=doc.design.rates==="1";
  flowPages(houseDayBlocks().concat(ratesOn?[]:team), {cls:"page-in hflow", h:297-47-26})
    .forEach(p=> pages.push({page:p.page, title:T("itinProposal")}));
  const lastDayPage=pages[pages.length-1];

  if(doc.design.rates==="1"){
    const rates=housePricingRates();
    if(rates.length){
      flowPages(rates, {cls:"page-in hflow narrow", h:297-47-26}).forEach((p,i)=>{
        if(i===0) p.page.append(houseRail());
        pages.push({page:p.page, title:T("priceProposal")});
      });
    }
    const inc=housePricingIncludes().concat(team);
    if(inc.length){
      flowPages(inc, {cls:"page-in hflow", h:297-47-26})
        .forEach(p=> pages.push({page:p.page, title:T("priceProposal")}));
    }
  }

  /* number, dress, and note which page each day landed on */
  const dayFirst={};
  pages.forEach((p,i)=>{
    const num=i+2;
    p.page.querySelectorAll("[data-day]").forEach(el2=>{
      if(dayFirst[el2.dataset.day]==null){ dayFirst[el2.dataset.day]=num;
        el2.id="day-"+el2.dataset.day; }
    });
    p.page.append(houseHead(p.title), houseFoot(num));
  });
  cover.querySelectorAll("[data-pgfor]").forEach(s=>{
    const n=dayFirst[s.dataset.pgfor]; s.textContent = n? ("p. "+n) : "";
  });

  host.append(cover);
  pages.forEach(p=>host.append(p.page));
  const filled=fillAfterLastDay(lastDayPage);
  if(!(filled && lastDayPage===pages[pages.length-1])) closeOutLastPage(pages);
  return pages.length+1;
}

/* The last page of the days often ends well short of the footer, and the
   prices start on a page of their own. That space takes the cover
   photograph with an old Irish blessing across it, instead of white.     */
function fillAfterLastDay(last){
  if(!last || doc.design.fill==="0" || !MARKS.cover) return false;
  const inn=last.page.querySelector(".page-in.hflow"); if(!inn) return false;
  const kids=Array.from(inn.children); if(!kids.length) return false;
  const PX=mmPx();
  const bottom=Math.max.apply(null, kids.map(k=>k.getBoundingClientRect().bottom));
  const free=inn.getBoundingClientRect().bottom - bottom;
  if(free < 62*PX) return false;
  const box=el("div","h-fill");
  box.style.height=Math.round(free - 8*PX)+"px";
  box.style.backgroundImage='url("'+MARKS.cover+'")';
  const note=(doc.design.fillNote||"").trim();
  const n=el("div","fn");
  n.innerHTML = note
    ? '<span class="bl">'+esc(note)+'</span>'
    : '<span class="ga">Go n-éirí an bóthar leat</span>'+
      '<span class="bl">'+esc(T("blessing"))+'</span>'+
      '<span class="at">'+esc(T("blessingNote"))+'</span>';
  box.append(n);
  last.page.append(box);
  return true;
}

/* If the final page ends well short of the footer, finish it with a full
   bleed photograph rather than leaving the document trailing off in white. */
function closeOutLastPage(pages){
  const last=pages[pages.length-1]; if(!last) return;
  const inn=last.page.querySelector(".page-in.hflow"); if(!inn) return;
  const kids=Array.from(inn.children); if(!kids.length) return;
  const PX=mmPx();
  const bottom=Math.max.apply(null, kids.map(k=>k.getBoundingClientRect().bottom));
  const free=inn.getBoundingClientRect().bottom - bottom;
  if(free < 70*PX) return;

  let src=null;
  for(let i=doc.days.length-1;i>=0 && !src;i--){
    const items=doc.days[i].items;
    for(let j=items.length-1;j>=0 && !src;j--)
      (items[j].photos||[]).forEach(p=>{ if(!src && !houseUsed.has(p.src)) src=p.src; });
  }
  if(!src) src=lastPhoto();
  if(!src) return;

  const band=el("div","h-endband");
  band.style.height=Math.round(free - 9*PX)+"px";
  band.style.backgroundImage='url("'+src+'")';
  last.page.append(band);
}

function buildDocument(){
  const host=$("#pvPages_"); host.innerHTML="";
  const n=buildHouse(host);
  const bad=overflowPages(host);
  $("#pvPages").textContent = n+" page"+(n===1?"":"s")+
    (bad.length ? "  ·  page "+bad.join(", ")+" has more than fits: shorten it or split it" : "");
  if(bad.length) console.warn("JOR Studio: content runs past the bottom of page", bad.join(", "));
}

function openPreview(){
  /* show the overlay first: the closing band measures real page geometry,
     which is only available once the pages are actually laid out */
  $("#pv").classList.add("on");
  buildDocument();
  $(".pvscroll").scrollTop=0;
}
$("#pvClose").onclick=()=>$("#pv").classList.remove("on");
$("#pvPrint").onclick=()=>window.print();
$("#btnPdf").onclick=()=>{ flushJob(); openPreview(); };
$("#btnSheet").onclick=openFileSheet;
$("#btnSheet2").onclick=openFileSheet;
$("#btnPdf2").onclick=openPreview;

/* ── 10b. the file sheet ─────────────────────────────────────────────
   One landscape A4 for the front of the paper file: who, when and how many,
   then the whole programme as the grid the office draws by hand — morning,
   lunch, afternoon, dinner and the hotel for every day, the extras beneath.
   Meals and hotels are read from the day's own writing unless somebody has
   set them: "Return to the Iveagh Garden Hotel for your overnight stay",
   "two-course set lunch in Elle's Bistro", "Lunch and dinner are free",
   "dîner et la nuit à votre hôtel dans le Co. de Galway". It is always one
   page: a long programme is set smaller until it fits.                    */
function dayText(d){
  return [d.intro||""].concat((d.items||[]).map(i=>(i.title||"")+". "+(i.text||""))).join(" ");
}
const HOTELWORD="(?:Hotel|House|Lodge|Castle|Inn|Resort|Manor|Hôtel)";
function guessHotel(d, di){
  const t=dayText(d), N="[A-Z\u00c0-\u00dd][\\w'\u2019&.\\-]*";
  let m=t.match(new RegExp("(?:return to|back to|overnight (?:stay )?(?:at|in)|check[- ]in (?:at|to)|stay at|arrive at)\\s+(?:the\\s+)?((?:"+N+"\\s+){0,4}"+HOTELWORD+"(?:\\s+"+N+"){0,2})"));
  if(m) return m[1].trim().replace(/[.,]$/,"");
  m=t.match(new RegExp("((?:"+N+"\\s+){1,4}"+HOTELWORD+")[^.]{0,50}overnight"));
  if(m) return m[1].trim();
  m=t.match(/nuit\s+(?:à|a)\s+votre\s+h[oô]tel[^.]*?(?:dans le|au|à)\s+(Co\.?\s*(?:de |du |d[’'])?\s*[A-ZÀ-Ý][\w’'\-]+|[A-ZÀ-Ý][\w’'\-]+)/);
  if(m) return "Hôtel, "+m[1].replace(/^Co\.?\s*(?:de |du |d[’'])?\s*/,"Co. ");
  if(di===doc.days.length-1 && /\b(depart|départ|departure|check[- ]out|transfer to the airport|aéroport)/i.test(t)) return "\u2014";
  return "";
}
function courses(w){ return ({two:"2", three:"3", four:"4", deux:"2", trois:"3"})[w]||w; }
function guessMeal(d, which){
  const t=dayText(d).toLowerCase();
  if(which==="lunch"){
    if(/lunch (?:and dinner )?(?:are|is) (?:free|at leisure)|lunch at leisure|d[ée]jeuner (?:et d[îi]ner )?libres?|journ[ée]e et d[ée]jeuner libres/.test(t)) return "Free";
    /* the venue stops where the sentence moves on: "…at Fitzer's before returning" */
    let m=t.match(/\b(two|three|2|3)[- ]course(?: set)? lunch(?: (?:at|in) ([^.,;]{3,50}?)(?=\s+(?:before|after|where|with|followed|then|and|to|for)\b|[.,;]|$))?/);
    if(m) return courses(m[1])+"-course lunch"+(m[2]?" \u00b7 "+titleCase(m[2]):"");
    m=t.match(/d[ée]jeuner (\d|deux|trois) plats/);
    if(m) return "Déjeuner "+courses(m[1])+" plats";
    if(/\blunch\b|d[ée]jeuner/.test(t)) return "Lunch";
    return "";
  }
  if(/dinner (?:is|are) free|lunch and dinner are free|dinner at leisure|d[îi]ner libre/.test(t)) return "Free";
  if(/welcome dinner|d[îi]ner de bienvenue/.test(t)) return "Welcome dinner";
  if(/farewell dinner|d[îi]ner d['’]adieu/.test(t)) return "Farewell dinner";
  if(/d[îi]ner et (?:la )?nuit|dinner (?:and overnight )?at (?:your|the) hotel|d[îi]ner (?:à|a) (?:votre |l['’])?h[oô]tel/.test(t)) return "Hotel";
  const m=t.match(/\b(two|three|four|2|3|4)[- ]course dinner/);
  if(m) return courses(m[1])+"-course dinner";
  if(/\bdinner\b|d[îi]ner/.test(t)) return "Dinner";
  return "";
}
function titleCase(s){ return String(s).replace(/(^|\s)([a-zà-ÿ])/g,(a,b,c)=>b+c.toUpperCase()).trim(); }
/* morning, lunch, afternoon or evening, from the timing and then the name */
function slotOf(it){
  const tm=(it.time||"").toLowerCase(), ti=(it.title||"").toLowerCase();
  const h=tm.match(/(\d{1,2})\s*[.:h]?\s*(\d{2})?\s*(am|pm)?/);
  if(h && !/hour|heure|min/.test(tm.slice(h.index, h.index+12))){
    let n=+h[1]; if(h[3]==="pm" && n<12) n+=12;
    if(n>=18) return "eve"; if(n>=12) return "pm"; if(n>=5) return "am";
  }
  if(/evening|soir|night|nuit|dinner|d[îi]ner/.test(tm)) return "eve";
  if(/afternoon|apr[èe]s[- ]?midi/.test(tm)) return "pm";
  if(/morning|matin/.test(tm)) return "am";
  if(/\blunch\b|d[ée]jeuner/.test(tm+" "+ti)) return "lunch";
  if(/dinner|d[îi]ner|evening|soir[ée]e|\bpub\b|\bnight\b/.test(ti)) return "eve";
  return "";
}
function sheetDay(d, di){
  const cell={am:[], lunch:[], pm:[], eve:[]};
  (d.items||[]).forEach(it=>{
    if(!(it.title||"").trim()) return;
    let s=slotOf(it);
    if(!s) s = (cell.am.length || cell.pm.length) ? "pm" : "am";   /* untimed: the morning first */
    cell[s].push(it.title.trim());
  });
  const lunch = (d.lunch||"").trim() || (cell.lunch.length ? "" : guessMeal(d,"lunch"));
  const dinner= (d.dinner||"").trim() || (cell.eve.length ? "" : guessMeal(d,"dinner"));
  return { label:(d.label||(T("day")+" "+(di+1))), date:dayDateShort(di), route:d.title||"",
           am:cell.am, pm:cell.pm, lunch:cell.lunch.concat(lunch?[lunch]:[]),
           eve:cell.eve.concat(dinner?[dinner]:[]),
           hotel:(d.hotel||"").trim() || guessHotel(d,di),
           extras:dayExtras(d).map(x=>x.a+(x.b?" \u00b7 "+x.b:"")) };
}
function fileSheetHtml(){
  const m=doc.meta, days=doc.days.map(sheetDay);
  const n=days.length, perBand = n>11 ? Math.ceil(n/2) : Math.max(n,1);
  const bands=[]; for(let i=0;i<n;i+=perBand) bands.push(days.slice(i,i+perBand));
  const anyX=days.some(d=>d.extras.length);
  const list=a=>a.length ? a.map(x=>'<div>'+esc(x)+'</div>').join("") : "";
  const cellFree=a=>a.map(x=>/^(free|libre|\u2014)$/i.test(x)?'<div class="free">'+esc(x)+'</div>':'<div>'+esc(x)+'</div>').join("");
  const table=band=>{
    const pad=perBand-band.length, blank='<td class="off"></td>'.repeat(pad);
    const r=(cls,head,f)=>'<tr class="'+cls+'"><th>'+head+'</th>'+band.map(d=>'<td>'+f(d)+'</td>').join("")+blank+'</tr>';
    return '<table><colgroup><col class="lab">'+'<col>'.repeat(perBand)+'</colgroup>'+
      '<thead><tr><th class="corner">Day</th>'+band.map(d=>'<th>'+esc(d.label.replace(/^(Day|Jour)\s*/i,""))+
        (d.date?'<small>'+esc(d.date)+'</small>':'')+'</th>').join("")+'<th class="off"></th>'.repeat(pad)+'</tr></thead><tbody>'+
      r("route","Route",d=>esc(d.route))+
      r("","AM",d=>list(d.am))+
      r("","Lunch",d=>cellFree(d.lunch))+
      r("","PM",d=>list(d.pm))+
      r("","Dinner",d=>cellFree(d.eve))+
      r("hotel","Hotel",d=>cellFree(d.hotel?[d.hotel]:[]))+
      (anyX ? r("xtra","Extras",d=>list(d.extras)) : "")+
      '</tbody></table>';
  };
  const nights=Math.max(0,n-1);
  const tier=(doc.tiers||[]).find(t=>t.a||t.b);
  const facts=[
    ["Reference", m.ref], ["Kind of trip", TRIPNAME[tripType()]||""], ["Dates", m.dates||dateRange()],
    ["Duration", n ? n+" day"+(n===1?"":"s")+" / "+nights+" night"+(nights===1?"":"s") : ""],
    ["Group size", m.groupsize], ["Language", T("lang")==="fr"?"French":"English"],
    ["Consultant", [m.cName, m.cPhone].filter(Boolean).join(" \u00b7 ")], ["Prepared", m.prepared],
    ["Valid", m.validity], ["From", tier ? [tier.a,tier.b,tier.c].filter(Boolean).join(" ") : ""]
  ].filter(f=>String(f[1]||"").trim());
  const inc=(doc.included||[]).filter(Boolean), opt=(doc.optional||[]).filter(o=>o.a);
  const title=[m.client, m.title].filter(Boolean).join(" \u2014 ") || "Proposal";
  return '<!doctype html><html><head><meta charset="utf-8"><title>File sheet \u2014 '+esc(title)+'</title><style>'+
  '@page{size:A4 landscape;margin:8mm}'+
  'html,body{margin:0;background:#fff}'+
  'body{--fs:9pt;font:var(--fs)/1.25 "Segoe UI",Arial,sans-serif;color:#13251E;-webkit-print-color-adjust:exact;print-color-adjust:exact}'+
  '.bar{position:sticky;top:0;background:#13251E;color:#fff;padding:8px 14px;font:13px "Segoe UI",Arial;display:flex;gap:12px;align-items:center}'+
  '.bar button{background:#00A66E;color:#fff;border:0;border-radius:7px;padding:7px 14px;font-weight:600;cursor:pointer}'+
  '@media print{.bar{display:none}}'+
  '@media screen{body{background:#e9eeeb}.sheet{margin:14px auto;box-shadow:0 4px 24px rgba(0,0,0,.18);padding:8mm;background:#fff}}'+
  '.sheet{width:281mm;height:194mm;display:flex;flex-direction:column;gap:2.4mm;overflow:hidden;box-sizing:content-box}'+
  '.top{display:flex;align-items:flex-end;gap:6mm;border-bottom:.7mm solid #00A66E;padding-bottom:1.8mm}'+
  '.top h1{font:700 calc(var(--fs) * 1.75) Cambria,Georgia,serif;margin:0;line-height:1.1}'+
  '.top .brand{margin-left:auto;text-align:right;font-weight:700;color:#00A66E;font-size:calc(var(--fs) * 1.1);white-space:nowrap}'+
  '.top .brand small{display:block;color:#6b7a73;font-weight:500;font-size:.78em}'+
  '.facts{display:grid;grid-template-columns:repeat(5,1fr);gap:1mm 4mm}'+
  '.facts div{min-width:0}'+
  '.facts b{display:block;font-size:.74em;text-transform:uppercase;letter-spacing:.06em;color:#6b7a73;font-weight:600}'+
  'table{border-collapse:collapse;width:100%;table-layout:fixed}'+
  'col.lab{width:15mm}'+
  'th,td{border:.25mm solid #9aa8a1;padding:.9mm 1.1mm;vertical-align:top;overflow-wrap:anywhere;text-align:left}'+
  'thead th{background:#00A66E;color:#fff;font-weight:700;text-align:center}'+
  'thead th small{display:block;font-weight:400;font-size:.82em}'+
  'thead th.corner{background:#13251E}'+
  'tbody th{background:#eef5f1;font-size:.8em;text-transform:uppercase;letter-spacing:.04em;color:#34443d}'+
  'td div+div{margin-top:.6mm;padding-top:.6mm;border-top:.15mm dotted #c4cfc9}'+
  'tr.route td{font-weight:650;background:#f7faf8}'+
  'tr.hotel td{font-weight:600}'+
  'tr.xtra td{color:#7a5f10;font-size:.88em}'+
  '.free{color:#7b8a83;font-style:italic}'+
  'td.off,th.off{background:#fafcfb;border-color:#e3e9e6}'+
  '.bottom{display:grid;grid-template-columns:1.3fr 1fr;gap:4mm;flex:1;min-height:16mm}'+
  '.box{border:.25mm solid #9aa8a1;padding:1.4mm 2mm;overflow:hidden;display:flex;flex-direction:column}'+
  '.box h3{margin:0 0 .8mm;font-size:.74em;text-transform:uppercase;letter-spacing:.06em;color:#6b7a73}'+
  '.box p{margin:0 0 1mm}'+
  '.lines{flex:1;background:repeating-linear-gradient(transparent 0 5.6mm,#cfd8d3 5.6mm 5.85mm)}'+
  '</style></head><body>'+
  '<div class="bar"><button onclick="window.print()">Print</button><span>Landscape A4, one page. Close this tab when done.</span></div>'+
  '<div class="sheet">'+
    '<div class="top"><div><h1>'+esc(title)+'</h1></div>'+
      '<div class="brand">JOR Ireland<small>'+esc(m.ref||"")+'</small></div></div>'+
    '<div class="facts">'+facts.map(f=>'<div><b>'+esc(f[0])+'</b>'+esc(f[1])+'</div>').join("")+'</div>'+
    (n ? bands.map(table).join("") : '<p>No days in this proposal yet.</p>')+
    '<div class="bottom">'+
      '<div class="box"><h3>Included</h3>'+(inc.length?'<p>'+inc.map(esc).join(" \u00b7 ")+'</p>':'<p class="free">Nothing listed yet</p>')+
        (opt.length?'<h3 style="margin-top:1.2mm">Optional extras</h3><p>'+opt.map(o=>esc(o.a)+(o.b?" ("+esc(o.b)+")":"")).join(" \u00b7 ")+'</p>':'')+'</div>'+
      '<div class="box"><h3>Notes</h3><div class="lines"></div></div>'+
    '</div>'+
  '</div>'+
  /* always one page: set it smaller until nothing spills */
  '<script>(function(){var s=document.querySelector(".sheet"),b=document.body,fs=9;'+
  'function spill(){return s.scrollHeight>s.clientHeight+1||[].some.call(document.querySelectorAll(".box"),function(x){return x.scrollHeight>x.clientHeight+1;});}'+
  'while(spill()&&fs>5.4){fs-=0.2;b.style.setProperty("--fs",fs.toFixed(1)+"pt");}'+
  'setTimeout(function(){window.print();},300);})();<\/script>'+
  '</body></html>';
}
function openFileSheet(){
  if(!doc.days.length){ toast("Add some days first \u2014 the sheet is the programme, day by day."); return; }
  const w=window.open("","_blank");
  if(!w){ toast("The browser stopped the sheet opening. Allow pop-ups for the studio and try again."); return; }
  w.document.open(); w.document.write(fileSheetHtml()); w.document.close();
  if(window.JORIS_STUDIO) setTimeout(()=>{ try{ w.focus(); w.print(); }catch(e){} }, 500);
}

/* ── 11. private website export ───────────────────────────────────────
   The same document as the PDF, section for section, laid out as an
   editorial piece: each day is a picture beside its writing, sides
   alternating down the page, with each area waymarked as you reach it.  */

/* which region a day belongs to, taken from the locations in it */
function dayArea(day){
  const c={};
  (day.items||[]).forEach(it=>{ const p=it.place; if(p && p!=="Any") c[p]=(c[p]||0)+1; });
  let best=null, n=0;
  for(const k in c) if(c[k]>n){ n=c[k]; best=k; }
  return best;
}
function areaChapters(){
  const out=[]; let cur=null;
  doc.days.forEach((day,i)=>{
    const a = dayArea(day) || (cur? cur.area : (doc.meta.destination||"Ireland"));
    if(!cur || cur.area!==a){ cur={area:a, days:[]}; out.push(cur); }
    cur.days.push(i);
  });
  return out;
}

function siteHtml(){
  const m=doc.meta, d=doc.design, v=docVars();

  const imgs=new Map();
  const cls=src=>{ if(!src) return ""; if(!imgs.has(src)) imgs.set(src,"i"+imgs.size); return imgs.get(src); };
  const coverCls = cls(MARKS.cover || firstPhoto() || "");
  const pins=doc.pins||[];
  const chapters=areaChapters();
  const film = FILM && (d.film==="1");

  /* ── a single day: picture one side, writing the other ── */
  const used=new Set();
  let rowNo=0;
  function dayHtml(i){
    const day=doc.days[i];
    const shots=[];
    day.items.forEach(it=>(it.photos||[]).forEach(p=>{
      if(!used.has(p.src)){ used.add(p.src); shots.push(p.src); } }));
    const lead=shots.shift();

    const paras=[];
    nl2p(day.intro).forEach(t=>paras.push(t));
    day.items.forEach(it=> nl2p(it.text).forEach(t=>paras.push(t)));

    /* optional locations appear in the day's box of extras, unless that box is turned off */
    const times=day.items.filter(it=>it.title&&(it.opt ? doc.design.dayExtras==="0" : it.time));
    const rail = times.length? '<ul class="rail">'+times.map(it=>
      '<li'+(it.opt?' class="opt"':'')+'><span>'+esc(it.opt?T("optional"):it.time)+'</span>'+
      esc(it.title)+(it.opt&&it.price?' <b>'+esc(it.price)+'</b>':'')+'</li>').join("")+'</ul>' : '';

    const xs = doc.design.dayExtras!=="0" ? dayExtras(day) : [];
    const xtra = xs.length ? '<div class="xtras"><span class="kick">'+esc(T("optionalExtras"))+'</span><ul>'+
      xs.map(x=>'<li><span>'+esc(x.a)+(x.c?'<i>'+esc(x.c)+'</i>':'')+'</span>'+(x.b?'<b>'+esc(x.b)+'</b>':'')+'</li>').join("")+
      '</ul></div>' : '';

    const links=day.items.filter(it=>it.link);
    const linkRow = links.length? '<div class="lnks">'+links.map(it=>
      '<a href="'+esc(href(it.link))+'" target="_blank" rel="noopener"><b>'+
      esc(it.linkLabel||it.title||"More")+'</b><i>'+esc(linkLabel(it.link))+'</i></a>').join("")+'</div>' : '';

    const strip = shots.length? '<div class="dstrip">'+shots.slice(0,4).map(s=>
      '<figure class="'+cls(s)+'" tabindex="0" role="button" aria-label="Open photograph"></figure>').join("")+'</div>' : '';

    /* a day whose photographs were all used earlier reads as one column
       rather than sitting beside an empty grey box */
    const flip = lead ? ((rowNo++ % 2 === 1) ? " flip" : "") : " solo";
    const num = esc((day.label||(T("day")+" "+(i+1))).replace(/[^0-9]/g,"")||String(i+1));
    return '<section class="day" id="d'+i+'">'+
      '<div class="drow'+flip+'">'+
        (lead? '<div class="dpic">'+
          '<figure class="'+cls(lead)+'" tabindex="0" role="button" aria-label="Open photograph"></figure>'+
          '<span class="dnum">'+num+'</span></div>' : '')+
        '<div class="dtxt">'+
          '<span class="kick">'+esc(day.label||(T("day")+" "+(i+1)))+
          (dayDateShort(i)?'  ·  '+esc(dayDateShort(i)):'')+'</span>'+
          '<h2>'+esc(day.title||"")+'</h2>'+
          (day.strap?'<p class="strap">'+esc(day.strap)+'</p>':'')+
          paras.map(t=>'<p>'+esc(t)+'</p>').join("")+
          rail+xtra+linkRow+
        '</div>'+
      '</div>'+ strip +'</section>';
  }

  const bodyHtml = chapters.map((ch,ci)=>
    '<section class="chapter" id="a'+ci+'">'+
      '<div class="chin">'+
        '<div class="chtext"><span class="kick">Waypoint '+(ci+1)+' of '+chapters.length+'</span>'+
        '<h2>'+esc(ch.area)+'</h2>'+
        '<p>'+esc(ch.days.map(i=>doc.days[i].label||(T("day")+" "+(i+1))).join("  ·  "))+'</p></div>'+
        '<div class="chpost">'+waymarkerSvg(ch.area,{animate:true,steel:"#7A8B83",shadow:"#B6C3BC"})+'</div>'+
      '</div>'+
    '</section>'+ ch.days.map(dayHtml).join("")
  ).join("");

  /* ── rates, inclusions ── */
  const ratesHtml = (doc.tiers.length||doc.lines.length) ? (
    '<section class="block" id="rates"><span class="kick">Investment</span><div class="rule"></div>'+
    '<h2>'+esc(T("rates"))+'</h2>'+
    (m.rateNote?'<p class="lede">'+esc(m.rateNote)+'</p>':'')+
    '<div class="card">'+
    (doc.tiers.length?'<div class="tw"><table><thead><tr><th>'+esc(T("groupSize"))+'</th><th class="r">'+esc(T("perPerson"))+'</th><th>'+esc(T("basis"))+'</th></tr></thead><tbody>'+
      doc.tiers.map(t=>'<tr><td>'+esc(t.a)+'</td><td class="r pr">'+esc(t.b)+'</td><td>'+esc(t.c)+'</td></tr>').join("")+
      '</tbody></table></div>':'')+
    doc.lines.filter(l=>l.a||l.b).map(l=>'<div class="rbox"><b>'+esc(l.a)+'</b><span>'+esc(l.b)+'</span>'+
      (l.c?'<p>'+esc(l.c)+'</p>':'')+'</div>').join("")+
    (doc.sessions.filter(s=>s.k||s.v).length?'<h3 class="sub">Session times</h3><ul class="sess">'+
      doc.sessions.filter(s=>s.k||s.v).map(s=>'<li><span>'+esc(s.k)+'</span><b>'+esc(s.v)+'</b></li>').join("")+
      '</ul>':'')+
    '</div></section>') : '';

  const incHtml = (doc.included.filter(Boolean).length || doc.optional.filter(o=>o.a).length) ? (
    '<section class="block" id="included"><span class="kick">'+esc(T("included"))+'</span><div class="rule"></div>'+
    '<h2>'+esc(T("whatIncluded"))+'</h2><div class="card">'+
    (doc.included.filter(Boolean).length?'<ul class="inc">'+
      doc.included.filter(Boolean).map(x=>'<li>'+esc(x)+'</li>').join("")+'</ul>':'')+
    (allOptional().length?'<h3 class="sub">'+esc(T("optionalExtras"))+'</h3><div class="tw"><table><tbody>'+
      allOptional().map(o=>'<tr><td>'+esc(o.a)+(o.c?'<small>'+esc(o.c)+'</small>':'')+
      '</td><td class="r pr">'+esc(o.b)+'</td></tr>').join("")+'</tbody></table></div>':'')+
    '</div></section>') : '';

  const glanceHtml = doc.glance.length? '<div class="glance">'+doc.glance.map(g=>
    '<div><span>'+esc(g.k)+'</span><b>'+esc(g.v)+'</b></div>').join("")+'</div>' : '';

  const fromRow=(doc.glance||[]).find(g=>/from/i.test(g.k||""));
  const fromPrice = fromRow ? fromRow.v
    : (doc.tiers.length ? (doc.tiers[doc.tiers.length-1].b||"") : "");

  /* a summary card under the hero, and a running bar with the same figure —
     both lifted from the light mock-ups, where they read very well          */
  const summary = '<section class="summary"><div class="sc2">'+
    (m.client?'<div><span>'+esc(T("preparedFor"))+'</span><b>'+esc(m.client)+'</b></div>':'')+
    (m.dates?'<div><span>'+esc(T("dates"))+'</span><b>'+esc(m.dates)+'</b></div>':'')+
    (m.ref?'<div><span>'+esc(T("ourReference"))+'</span><b>'+esc(m.ref)+'</b></div>':'')+
    (fromPrice?'<div class="price"><span>'+esc(T("indicative"))+'</span><b>'+esc(fromPrice)+'</b></div>':'')+
    ((doc.tiers.length||doc.lines.length)?'<a href="#rates">See the rates</a>':'')+
    '</div></section>';

  const rateBar = '<div class="ratebar"><div class="rb">'+
    (fromPrice?'<span>'+esc(T("indicative"))+'</span><b>'+esc(fromPrice)+'</b>'
             :'<span>'+esc(m.client||"")+'</span><b>'+esc(m.title||"")+'</b>')+
    '</div>'+
    ((doc.tiers.length||doc.lines.length)?'<a class="ghost" href="#rates">'+esc(T("rates"))+'</a>':'')+
    '<a class="solid" href="#contact">Talk to us</a></div>';

  const statement = m.subtitle? '<section class="statement"><div class="rule"></div>'+
    '<p>'+esc(m.subtitle)+'</p>'+
    (m.cName?'<span class="by">'+esc(m.cName)+(m.coName?' · '+esc(m.coName):'')+'</span>':'')+
    '</section>' : '';

  const routeHtml = pins.length ? (
    '<section class="block route" id="route"><span class="kick">'+esc(T("routeKick"))+'</span>'+
    '<div class="rule"></div><h2>'+esc(T("route"))+'</h2>'+
    '<p class="lede">'+esc(routeNames(pins).join("  →  "))+'</p>'+
    '<div class="mapcard"><div class="mapwrap">'+
      (MARKS.map?'<img src="'+MARKS.map+'" alt="'+esc(T("mapAlt"))+'">':'')+
      mapSvg(pins,{animate:true, ink:v["--d-ink"]})+
    '</div></div></section>') : '';

  /* ── contents ── */
  const toc=[];
  if(routeHtml) toc.push({href:"#route", label:T("route"), top:true});
  chapters.forEach((ch,ci)=>{
    toc.push({href:"#a"+ci, label:ch.area, top:true});
    ch.days.forEach(i=> toc.push({href:"#d"+i,
      label:(doc.days[i].label||(T("day")+" "+(i+1)))+" — "+(doc.days[i].title||"")}));
  });
  if(ratesHtml) toc.push({href:"#rates", label:T("rates"), top:true});
  if(incHtml) toc.push({href:"#included", label:T("whatIncluded"), top:true});
  toc.push({href:"#contact", label:T("contact"), top:true});
  const nav = toc.filter(t=>t.top).map(t=>'<a href="'+t.href+'">'+esc(t.label)+'</a>').join("");
  const sheet = toc.map(t=>'<a href="'+t.href+'"'+(t.top?' class="t"':'')+'>'+esc(t.label)+'</a>').join("");

  return '<!doctype html><html lang="en-IE"><head><meta charset="utf-8">'+
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'+
  '<meta name="robots" content="noindex,nofollow">'+
  '<meta name="theme-color" content="#00A66E">'+
  (MARKS.icon?'<link rel="icon" type="image/png" href="'+MARKS.icon+'">':'')+
  (MARKS.icon?'<link rel="apple-touch-icon" href="'+MARKS.icon+'">':'')+
  '<title>'+esc((m.client?m.client+" — ":"")+(m.title||"Proposal"))+'</title><style>'+
  ':root{--acc:'+v["--d-acc"]+';--accd:'+v["--d-acc"]+';--gold:'+v["--d-gold"]+';--goldl:#8C6E1E;'+
  '--bg:#fff;--bg2:#F6F9F7;--bg3:#EDF3F0;--ink:#12261F;--ink2:#4A6259;'+
  '--line:rgba(18,38,31,.13);--line2:rgba(18,38,31,.26);'+
  '--disp:'+d.disp+';--body:'+d.body+'}'+
  '*{box-sizing:border-box}html{scroll-behavior:smooth;-webkit-text-size-adjust:100%;scroll-padding-top:66px}'+
  'body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--body);line-height:1.7;'+
  'font-size:17px;-webkit-font-smoothing:antialiased}'+
  /* a running bar with the headline rate, borrowed from the light mock-ups */
  '.ratebar{position:fixed;left:0;right:0;bottom:0;z-index:60;background:rgba(255,255,255,.96);'+
  'backdrop-filter:blur(14px);border-top:1px solid var(--line);display:flex;align-items:center;'+
  'gap:12px;padding:7px max(12px,5vw);box-shadow:0 -4px 18px rgba(18,38,31,.06);'+
  'transform:translateY(115%);transition:transform .4s cubic-bezier(.16,1,.3,1)}'+
  '.ratebar.on{transform:none}'+
  '.ratebar .rb{flex:1;min-width:0;display:flex;align-items:baseline;gap:9px}'+
  '.ratebar span{font-size:9px;letter-spacing:.2em;text-transform:uppercase;color:var(--ink2);'+
  'white-space:nowrap}'+
  '.ratebar b{font-family:var(--disp);font-size:15.5px;color:var(--acc);'+
  'white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'+
  '.ratebar a{display:inline-flex;align-items:center;min-height:36px;padding:0 15px;border-radius:999px;'+
  'text-decoration:none;font-size:12px;font-weight:700;letter-spacing:.04em;white-space:nowrap}'+
  '.ratebar a.ghost{color:var(--ink2);border:1px solid var(--line2)}'+
  '.ratebar a.solid{background:var(--acc);color:#fff}'+
  '@media(max-width:520px){.ratebar span{display:none}}'+
  'img{max-width:100%}a{color:var(--goldl)}h1,h2,h3{font-family:var(--disp);letter-spacing:-.02em;font-weight:700}'+
  '.kick{color:var(--goldl);letter-spacing:.34em;text-transform:uppercase;font-size:10.5px;font-weight:700;display:block}'+
  '.rule{width:52px;height:2px;background:var(--gold);margin:16px 0 18px}'+
  '.lede{color:var(--ink2);margin:0 0 30px;font-size:18px;letter-spacing:.01em}'+

  /* hero */
  '.hero{position:relative;min-height:100svh;display:flex;align-items:flex-end;overflow:hidden}'+
  '.hero .bg{position:absolute;inset:0;background-size:cover;background-position:center;'+
  'animation:kb 38s ease-out infinite alternate}'+
  '@keyframes kb{from{transform:scale(1.02)}to{transform:scale(1.13)}}'+
  '.hero .sc{position:absolute;inset:0;background:'+
  'linear-gradient(180deg,rgba(5,15,11,.58) 0%,rgba(5,15,11,.14) 32%,rgba(5,15,11,.62) 72%,rgba(5,15,11,.88) 100%)}'+
  '.hero .kick{color:#E7D9AE;text-shadow:0 1px 10px rgba(0,0,0,.6)}'+
  '.hero h1,.hero .meta b{color:#fff;text-shadow:0 2px 18px rgba(0,0,0,.45)}'+
  '.hero .meta div{color:#E7D9AE}'+
  '.hero .in{position:relative;padding:0 7vw 11vh;max-width:1240px;width:100%}'+
  '.hero .heromark{position:absolute;left:7vw;top:clamp(26px,5vh,54px);z-index:3;height:clamp(34px,5.2vw,52px);'+
  'width:auto;filter:drop-shadow(0 2px 14px rgba(0,0,0,.55))}'+
  '.hero h1{font-size:clamp(40px,8.6vw,104px);line-height:.98;margin:22px 0 0;letter-spacing:-.035em}'+
  '.hero p{font-size:clamp(16px,2.1vw,22px);color:#DBEAE2;max-width:52ch;margin:24px 0 0;line-height:1.6}'+
  '.hero .meta{display:flex;gap:clamp(24px,5vw,56px);flex-wrap:wrap;margin-top:clamp(30px,4.5vw,48px);'+
  'padding-top:clamp(22px,3vw,30px);border-top:1px solid var(--line)}'+
  '.hero .meta div{font-size:10px;letter-spacing:.24em;text-transform:uppercase;color:var(--gold)}'+
  '.hero .meta b{display:block;font-family:var(--disp);font-size:clamp(17px,2.3vw,22px);letter-spacing:-.01em;'+
  'text-transform:none;color:#fff;margin-top:8px;font-weight:600}'+

  /* nav */
  'nav{position:sticky;top:0;z-index:30;background:rgba(255,255,255,.96);backdrop-filter:blur(16px);'+
  'border-bottom:1px solid var(--line);display:flex;gap:2px;padding:8px max(12px,5vw);overflow-x:auto;'+
  '-webkit-overflow-scrolling:touch;scrollbar-width:none}'+
  'nav::-webkit-scrollbar{display:none}'+
  'nav a{color:var(--ink2);text-decoration:none;font-size:12.5px;letter-spacing:.1em;text-transform:uppercase;'+
  'padding:11px 16px;white-space:nowrap;min-height:42px;display:flex;align-items:center;'+
  'border-bottom:2px solid transparent}'+
  'nav a:hover,nav a:focus{color:var(--acc);border-bottom-color:var(--gold)}'+

  /* glance */
  '.summary{max-width:1240px;margin:0 auto;padding:clamp(26px,4vw,44px) 5vw 0}'+
  '.summary .sc2{border:1px solid var(--line);background:var(--bg2);padding:clamp(20px,3vw,34px);'+
  'display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:clamp(16px,3vw,32px);'+
  'align-items:start;position:relative}'+
  '.summary .sc2::before{content:"";position:absolute;left:0;top:0;width:64px;height:2px;background:var(--gold)}'+
  '.summary div span{display:block;font-size:9.5px;letter-spacing:.22em;text-transform:uppercase;color:var(--ink2)}'+
  '.summary div b{display:block;font-family:var(--disp);font-size:20px;margin-top:6px;color:var(--ink)}'+
  '.summary .price b{color:var(--acc);font-size:26px}'+
  '.summary a{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:0 22px;'+
  'align-self:center;'+
  'background:var(--acc);color:#fff;text-decoration:none;font-size:13px;font-weight:700;letter-spacing:.05em;'+
  'border-radius:999px;justify-self:start}'+
  '.glance{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));'+
  'max-width:1240px;margin:0 auto;padding:0 5vw}'+
  '.glance div{padding:30px 26px;border-right:1px solid var(--line);border-bottom:1px solid var(--line)}'+
  '.glance div:last-child{border-right:0}'+
  '.glance span{font-size:10px;letter-spacing:.24em;text-transform:uppercase;color:var(--ink2)}'+
  '.glance b{display:block;font-family:var(--disp);font-size:21px;margin-top:8px;color:var(--ink);'+
  'font-weight:600;letter-spacing:-.01em}'+

  /* statement */
  '.statement{max-width:900px;margin:0 auto;padding:clamp(60px,11vh,140px) 6vw;text-align:center}'+
  '.statement .rule{margin:0 auto 26px}'+
  '.statement p{font-family:var(--disp);font-size:clamp(22px,3.4vw,38px);line-height:1.36;margin:0;'+
  'color:var(--ink);font-style:italic;letter-spacing:-.015em}'+
  '.statement .by{display:block;margin-top:28px;font-size:10.5px;letter-spacing:.26em;'+
  'text-transform:uppercase;color:var(--goldl)}'+
  '.intro-blk{max-width:1240px;margin:0 auto;padding:0 5vw clamp(48px,9vh,110px);'+
  'display:grid;grid-template-columns:1fr 1.5fr;gap:clamp(24px,5vw,70px)}'+
  '.intro-blk h3{font-size:clamp(22px,3vw,32px);margin:0}'+
  '.intro-blk p{font-size:clamp(16.5px,1.9vw,19px);color:var(--ink2);margin:0 0 20px}'+

  /* blocks */
  '.block{padding:clamp(56px,10vh,120px) 5vw;max-width:1240px;margin:0 auto;'+
  'border-top:1px solid var(--line)}'+
  '.block h2{font-size:clamp(30px,4.6vw,52px);margin:0 0 14px}'+
  '.block h3.sub{font-size:22px;margin:40px 0 10px;color:#fff}'+
  '.card{background:var(--bg2);border:1px solid var(--line);'+
  'padding:clamp(22px,3.5vw,42px);position:relative}'+
  '.card::before{content:"";position:absolute;left:0;top:0;width:72px;height:2px;background:var(--gold)}'+
  '.mapcard{background:var(--bg2);border:1px solid var(--line);'+
  'padding:clamp(20px,4vw,48px);position:relative}'+
  '.mapcard::before{content:"";position:absolute;left:0;top:0;width:72px;height:2px;background:var(--gold)}'+
  '.mapwrap{position:relative;aspect-ratio:348/433;max-width:460px;margin:0 auto}'+
  '.mapwrap img{width:100%;height:100%;display:block;opacity:.5}'+

  /* area chapters */
  '.chapter{border-top:1px solid var(--line2);background:var(--bg2)}'+
  '.chin{max-width:1240px;margin:0 auto;padding:clamp(44px,8vh,96px) 5vw;display:grid;'+
  'grid-template-columns:minmax(0,1fr) 200px;gap:clamp(24px,5vw,56px);align-items:center}'+
  '.chtext h2{font-size:clamp(38px,7.4vw,84px);margin:16px 0 10px;line-height:.98}'+
  '.chtext p{color:var(--ink2);margin:0;font-size:14px;letter-spacing:.14em;text-transform:uppercase}'+
  '.chpost{justify-self:center}'+
  '.chpost svg{width:100%;max-width:186px;height:auto;display:block}'+

  /* animation */
  '.jor-draw{stroke-dasharray:1600;stroke-dashoffset:1600}'+
  '.go .jor-draw{animation:jorDraw 4.6s cubic-bezier(.25,.6,.2,1) forwards}'+
  '.go .jor-draw.d1{animation-delay:.45s}.go .jor-draw.d2{animation-delay:.9s}'+
  '.jor-stop,.jor-postlabel{opacity:0}'+
  '.go .jor-stop,.go .jor-postlabel{animation:jorPop .8s ease-out forwards}'+
  '@keyframes jorDraw{to{stroke-dashoffset:0}}@keyframes jorPop{to{opacity:1}}'+
  '@media(prefers-reduced-motion:reduce){.jor-draw{stroke-dashoffset:0}'+
  '.jor-stop,.jor-postlabel{opacity:1}*{animation:none!important;transition:none!important}}'+

  /* days — picture one side, writing the other */
  '.day{border-top:1px solid var(--line)}'+
  '.drow{max-width:1240px;margin:0 auto;padding:clamp(46px,8vh,100px) 5vw;display:grid;'+
  'grid-template-columns:1fr 1fr;gap:clamp(28px,5vw,72px);align-items:start}'+
  '.drow .dpic{order:1;position:relative}.drow .dtxt{order:2}'+
  '.drow.flip .dpic{order:2}.drow.flip .dtxt{order:1}'+
  '.drow.solo{grid-template-columns:minmax(0,1fr);max-width:900px}'+
  '.drow.solo .dtxt h2{font-size:clamp(30px,4.6vw,50px)}'+
  '.dpic figure{margin:0;aspect-ratio:4/3;background-size:cover;background-position:center;'+
  'border:1px solid var(--line);cursor:zoom-in;transition:transform .6s cubic-bezier(.16,1,.3,1)}'+
  '.dpic figure.blank{background:var(--bg3);cursor:default}'+
  '.dpic figure:hover{transform:scale(1.014)}'+
  '.dpic figure:focus{outline:2px solid var(--goldl);outline-offset:4px}'+
  '.dnum{position:absolute;top:-18px;left:-8px;font-family:var(--disp);font-size:clamp(52px,7vw,86px);'+
  'font-weight:700;color:var(--gold);line-height:1;pointer-events:none;z-index:2;'+
  'text-shadow:0 2px 10px rgba(255,255,255,.9)}'+
  '.drow.flip .dnum{left:auto;right:-10px}'+
  '.dtxt h2{font-size:clamp(28px,4.2vw,46px);margin:14px 0 0;line-height:1.06}'+
  '.dtxt .strap{color:var(--goldl);margin:12px 0 22px;font-size:15px;letter-spacing:.06em}'+
  '.dtxt p{color:var(--ink2);margin:0 0 16px;font-size:16.5px;max-width:60ch}'+
  '.rail{list-style:none;margin:26px 0 0;padding:0;border-top:1px solid var(--line)}'+
  '.rail li{padding:13px 0;border-bottom:1px solid var(--line);font-size:15px;color:var(--ink);'+
  'display:flex;gap:16px;align-items:baseline}'+
  '.rail li span{flex:0 0 auto;min-width:92px;font-size:10px;letter-spacing:.2em;text-transform:uppercase;'+
  'color:var(--accd);font-weight:700}'+
  '.rail li.opt span{color:var(--goldl)}'+
  '.rail li.opt b{color:var(--accd);margin-left:6px}'+
  '.xtras{margin-top:22px;background:var(--bg2);border-left:3px solid var(--gold);padding:14px 20px;border-radius:0 8px 8px 0}'+
  '.xtras ul{list-style:none;margin:6px 0 0;padding:0}'+
  '.xtras li{display:flex;gap:14px;align-items:baseline;justify-content:space-between;padding:8px 0;border-top:1px solid var(--line);font-size:15px}'+
  '.xtras li:first-child{border-top:0}'+
  '.xtras li i{display:block;font-style:normal;font-size:12.5px;color:var(--ink2)}'+
  '.xtras li b{white-space:nowrap;color:var(--acc)}'+
  '.lnks{display:flex;flex-direction:column;gap:6px;margin-top:24px}'+
  '.lnks a{display:inline-flex;flex-wrap:wrap;align-items:baseline;gap:12px;text-decoration:none;'+
  'padding:9px 0;min-height:42px}'+
  '.lnks a b{color:var(--acc);font-weight:600;font-size:15.5px;'+
  'border-bottom:1px solid var(--line2);padding-bottom:3px}'+
  '.lnks a i{font-style:normal;font-size:13px;color:var(--ink2)}'+
  '.lnks a:hover b{color:var(--goldl);border-color:var(--gold)}'+
  '.dstrip{max-width:1240px;margin:0 auto;padding:0 5vw clamp(46px,8vh,100px);display:grid;'+
  'grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px}'+
  '.dstrip figure{margin:0;aspect-ratio:4/3;background-size:cover;background-position:center;'+
  'border:1px solid var(--line);cursor:zoom-in;transition:transform .5s cubic-bezier(.16,1,.3,1)}'+
  '.dstrip figure:hover{transform:scale(1.02)}'+
  '.dstrip figure:focus{outline:2px solid var(--goldl);outline-offset:4px}'+

  /* tables */
  '.tw{overflow-x:auto;-webkit-overflow-scrolling:touch}'+
  'table{width:100%;border-collapse:collapse;min-width:430px}'+
  'th{text-align:left;font-size:10px;letter-spacing:.24em;text-transform:uppercase;color:var(--ink2);'+
  'padding:0 14px 14px;border-bottom:1px solid var(--line2)}'+
  'td{padding:18px 14px;border-bottom:1px solid var(--line);vertical-align:top;color:var(--ink2)}'+
  '#rates tbody tr td:first-child{background:var(--acc);color:#fff;font-weight:600}'+
  '#rates tbody tr td:not(:first-child){background:var(--bg3)}'+
  'td small{display:block;font-size:13px;opacity:.75;margin-top:5px}'+
  '.r{text-align:right}.pr{font-family:var(--disp);font-size:23px;color:var(--goldl);font-weight:700;white-space:nowrap}'+
  '.rbox{margin-top:26px;border-left:3px solid var(--gold);background:var(--bg3);padding:20px 26px}'+
  '.rbox b{font-family:var(--disp);font-size:19px}.rbox span{color:var(--acc);font-weight:700;margin-left:12px}'+
  '.rbox p{color:var(--ink2);margin:9px 0 0;font-size:15px}'+
  '.sess{list-style:none;padding:0;margin:14px 0 0}'+
  '.sess li{display:flex;gap:14px;align-items:baseline;padding:13px 0;border-bottom:1px solid var(--line);color:var(--ink2)}'+
  '.sess li span{flex:1}.sess li b{color:var(--acc)}'+
  'ul.inc{columns:2;column-gap:48px;list-style:none;padding:0;margin:0}'+
  'ul.inc li{position:relative;padding-left:28px;margin-bottom:14px;color:var(--ink2);break-inside:avoid;font-size:16px}'+
  'ul.inc li::before{content:"";position:absolute;left:0;top:11px;width:7px;height:7px;'+
  'transform:rotate(45deg);background:var(--gold)}'+

  /* footer */
  'footer{background:var(--acc);padding:clamp(56px,10vh,120px) 5vw;'+
  'border-top:2px solid var(--gold)}'+
  'footer .fin{max-width:1240px;margin:0 auto}'+
  'footer h2{font-size:clamp(30px,4.6vw,52px);margin:0 0 18px;color:#fff}'+
  'footer p{color:rgba(255,255,255,.86);max-width:60ch;margin:0 0 34px;font-size:17px}'+
  'footer .cta{display:flex;gap:clamp(26px,5vw,56px);flex-wrap:wrap;padding-top:30px;'+
  'border-top:1px solid rgba(255,255,255,.2)}'+
  'footer .cta span{display:block;font-size:10px;letter-spacing:.24em;text-transform:uppercase;color:rgba(255,255,255,.86)}'+
  'footer .team{display:flex;flex-wrap:wrap;gap:18px 30px;padding-top:28px}'+
  'footer .person{display:flex;gap:14px;align-items:center;min-width:240px}'+
  'footer .person img,footer .person .ini{width:78px;height:78px;border-radius:50%;object-fit:cover;border:3px solid rgba(255,255,255,.9);flex:0 0 auto}'+
  'footer .person .ini{display:grid;place-items:center;background:rgba(255,255,255,.18);color:#fff;font-family:var(--disp);font-size:24px}'+
  'footer .person b{display:block;font-family:var(--disp);font-size:20px;color:#fff}'+
  'footer .person span{display:block;font-size:12px;color:rgba(255,255,255,.86);margin:2px 0 6px}'+
  'footer .person a{display:block;color:#fff;font-size:14px;text-decoration:none}'+
  'footer .cta a,footer .cta b{display:block;font-family:var(--disp);font-size:clamp(17px,2.3vw,22px);color:#fff;'+
  'text-decoration:none;margin-top:8px;border-bottom:1px solid rgba(255,255,255,.34);padding-bottom:4px;min-height:42px}'+
  'footer .mark{height:34px;width:auto;display:block;margin-bottom:30px}'+
  'footer .terms{margin-top:44px;padding-top:24px;border-top:1px solid rgba(255,255,255,.2);'+
  'font-size:12.5px;color:rgba(255,255,255,.86);max-width:90ch}'+

  /* lightbox + contents */
  /* the opening film — it plays, then clears straight to the page */
  '#film{position:fixed;inset:0;z-index:120;background:#06120E;display:grid;place-items:center;'+
  'transition:opacity .7s ease}'+
  '#film.done{opacity:0;pointer-events:none}'+
  '#film video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}'+
  '#filmskip{position:absolute;right:18px;bottom:18px;background:rgba(255,255,255,.12);color:#fff;'+
  'border:1px solid rgba(255,255,255,.4);border-radius:999px;padding:10px 20px;font:inherit;'+
  'font-size:12px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;cursor:pointer;'+
  'backdrop-filter:blur(6px);min-height:42px}'+
  '#filmskip:hover{background:rgba(255,255,255,.24)}'+
  '@media(prefers-reduced-motion:reduce){#film{display:none}}'+

  '#lb{position:fixed;inset:0;background:rgba(4,11,8,.97);display:none;place-items:center;z-index:80;'+
  'cursor:zoom-out;padding:3vw}'+
  '#lb.on{display:grid}#lb img{max-width:100%;max-height:94vh;box-shadow:0 30px 90px rgba(0,0,0,.7)}'+
  '#toc{position:fixed;right:16px;bottom:84px;z-index:70;display:none;align-items:center;gap:9px;'+
  'background:var(--gold);color:#1d1606;border:0;border-radius:999px;padding:15px 22px;font:inherit;'+
  'font-size:14px;font-weight:700;letter-spacing:.06em;box-shadow:0 12px 34px rgba(0,0,0,.55);cursor:pointer}'+
  '#tocs{position:fixed;inset:0;z-index:75;background:rgba(255,255,255,.99);display:none;flex-direction:column;'+
  'padding:calc(14px + env(safe-area-inset-top)) 0 20px}'+
  '#tocs.on{display:flex}'+
  '#tocs header{display:flex;align-items:center;padding:6px 20px 16px;border-bottom:1px solid var(--line)}'+
  '#tocs header b{font-family:var(--disp);font-size:20px;flex:1}'+
  '#tocs header button{background:none;border:1px solid var(--line2);color:var(--ink);border-radius:999px;'+
  'width:44px;height:44px;font-size:20px;cursor:pointer;line-height:1}'+
  '#tocs .list{overflow-y:auto;padding:8px 0 30px}'+
  '#tocs a{display:block;padding:14px 20px 14px 38px;color:var(--ink2);text-decoration:none;font-size:16px;'+
  'border-bottom:1px solid var(--line)}'+
  '#tocs a.t{padding-left:20px;color:var(--acc);font-weight:700;font-family:var(--disp);font-size:19px;margin-top:8px}'+

  /* phones */
  '@media(max-width:820px){'+
  '.drow{grid-template-columns:1fr;gap:26px}'+
  '.drow .dpic,.drow.flip .dpic{order:1}.drow .dtxt,.drow.flip .dtxt{order:2}'+
  '.drow.flip .dnum{left:-6px;right:auto}.dnum{top:-12px;left:-6px}'+
  '.chin{grid-template-columns:1fr;text-align:center;justify-items:center}'+
  '.chpost svg{max-width:150px}'+
  '.intro-blk{grid-template-columns:1fr}'+
  '.dstrip{grid-template-columns:1fr 1fr}'+
  'ul.inc{columns:1}.glance div{border-right:0}'+
  '#toc{display:flex}nav{display:none}html{scroll-padding-top:12px}'+
  '}'+
  '@media(max-width:520px){.dstrip{grid-template-columns:1fr}}'+

  /* printed from the browser */
  '@media print{'+
  'body{font-size:11pt;padding-bottom:0}'+
  'nav,#lb,#toc,#tocs,.ratebar,.dnum,#film,.hero .heromark{display:none!important}'+
  '.hero{min-height:auto}.hero .bg{position:relative;height:70mm;animation:none}'+
  '.hero .in{position:static;padding:12px 0}'+
  '.hero h1,.hero .meta b{color:#12261F}.hero p{color:#3D544C}'+
  '.block,.drow,.dstrip,.chin,.intro-blk,.statement,.glance,footer{padding-left:0;padding-right:0}'+
  '.chapter{background:none}.card,.mapcard{background:none}'+
  '.statement p{color:#12261F}'+
  '.mapwrap img{filter:none;opacity:.75}'+
  '.jor-draw{stroke-dashoffset:0}.jor-stop,.jor-postlabel{opacity:1}'+
  'footer{background:#fff;color:#12261F;border-top:1px solid #D8E5E1}'+
  'footer h2,footer .cta a,footer .cta b,footer .person b,footer .person a,footer .person span{color:#12261F}'+
  'footer p,footer .terms{color:#3D544C}footer .cta span{color:#6B827A}'+
  'footer .mark{display:none}'+
  'a{color:#00A66E}'+
  '.lnks a::after{content:" (" attr(href) ")";font-size:9pt;color:#6B827A}'+
  '.lnks a i{display:none}'+
  '*{-webkit-print-color-adjust:exact;print-color-adjust:exact}'+
  '}'+

  Array.from(imgs).map(function(e){ return '.'+e[1]+'{background-image:url('+e[0]+')}'; }).join("")+
  '</style></head><body>'+

  (film?
    '<div id="film"><video id="filmv" autoplay muted playsinline preload="auto" src="'+FILM+'"></video>'+
    '<button id="filmskip" type="button">'+esc(T("skip"))+'</button></div>' : '')+
  '<div class="hero"><div class="bg '+coverCls+'"></div><div class="sc"></div>'+
  (MARKS.logo?'<img class="heromark" src="'+MARKS.logo+'" alt="JOR Ireland">':'')+
  '<div class="in"><span class="kick">'+esc(byLang(m.kicker,"kicker")||T("kicker"))+'</span>'+
  '<h1>'+esc(m.title||"")+'</h1>'+
  '<div class="meta">'+
  (m.client?'<div>'+esc(T("preparedFor"))+'<b>'+esc(m.client)+'</b></div>':'')+
  (m.dates?'<div>'+esc(T("dates"))+'<b>'+esc(m.dates)+'</b></div>':'')+
  (m.ref?'<div>'+esc(T("ourReference"))+'<b>'+esc(m.ref)+'</b></div>':'')+
  '</div></div></div>'+

  '<nav>'+nav+'</nav>'+
  summary + glanceHtml + statement +
  (nl2p(m.intro).length?'<div class="intro-blk"><h3>'+esc(m.destination||"The programme")+'</h3>'+
    '<div>'+nl2p(m.intro).map(t=>'<p>'+esc(t)+'</p>').join("")+'</div></div>':'')+
  routeHtml + bodyHtml + ratesHtml + incHtml +

  '<footer id="contact"><div class="fin">'+
  (MARKS.logo?'<img class="mark" src="'+MARKS.logo+'" alt="JOR Ireland">':'')+
  '<h2>'+esc(T("talk"))+'</h2>'+(byLang(m.closing,"closing")?'<p>'+esc(byLang(m.closing,"closing"))+'</p>':'')+
  ((m.team||[]).filter(p=>(p.name||"").trim()).length ? '<div class="team">'+
    (m.team||[]).filter(p=>(p.name||"").trim()).map(p=>'<div class="person">'+
      (p.photo ? '<img src="'+p.photo+'" alt="'+esc(p.name)+'">'
               : '<span class="ini">'+esc((p.name.match(/\b\w/g)||[]).slice(0,2).join("").toUpperCase())+'</span>')+
      '<div><b>'+esc(p.name)+'</b>'+(p.role?'<span>'+esc(p.role)+'</span>':'')+
      (p.email?'<a href="mailto:'+esc(p.email)+'">'+esc(p.email)+'</a>':'')+
      (p.phone?'<a href="tel:'+esc(p.phone.replace(/[^\d+]/g,""))+'">'+esc(p.phone)+'</a>':'')+
      '</div></div>').join("")+'</div>' : '')+
  '<div class="cta">'+
  (m.cName?'<div><span>'+esc(T("consultant"))+'</span><b>'+esc(m.cName)+'</b></div>':'')+
  (m.cEmail?'<div><span>'+esc(T("email"))+'</span><a href="mailto:'+esc(m.cEmail)+'">'+esc(m.cEmail)+'</a></div>':'')+
  (m.cPhone?'<div><span>'+esc(T("phone"))+'</span><a href="tel:'+esc(m.cPhone.replace(/[^\d+]/g,""))+'">'+esc(m.cPhone)+'</a></div>':'')+
  (m.coWeb?'<div><span>'+esc(T("online"))+'</span><a href="'+esc(href(m.coWeb))+'" target="_blank" rel="noopener">'+esc(m.coWeb)+'</a></div>':'')+
  '</div>'+(byLang(m.terms,"terms")?'<div class="terms">'+esc(byLang(m.terms,"terms"))+'</div>':'')+'</div></footer>'+

  rateBar +
  '<button id="toc" aria-label="'+esc(T("openContents"))+'">'+esc(T("contents"))+'</button>'+
  '<div id="tocs"><header><b>'+esc(T("contents"))+'</b>'+
  '<button id="tocx" aria-label="'+esc(T("closeContents"))+'">&times;</button></header>'+
  '<div class="list">'+sheet+'</div></div>'+
  '<div id="lb"><img alt=""></div>'+

  '<script>(function(){'+
  /* The film plays clean, then clears straight to the page — no hand-over.
     Shown once a visit, and skippable at any point.                       */
  'var film=document.getElementById("film");'+
  'if(film){var v=document.getElementById("filmv"),sk=document.getElementById("filmskip"),ended=false;'+
  'function finish(){if(ended)return;ended=true;'+
  'try{sessionStorage.setItem("jor.film","1");}catch(e){}'+
  'if(sk)sk.style.display="none";'+
  'film.classList.add("done");'+
  'setTimeout(function(){film.remove();document.body.style.overflow="";},800);}'+
  'var seen=false;try{seen=sessionStorage.getItem("jor.film")==="1";}catch(e){}'+
  'if(seen){film.remove();}'+
  'else{document.body.style.overflow="hidden";'+
  'v.addEventListener("ended",finish);'+
  'v.addEventListener("error",finish);'+
  'sk.addEventListener("click",finish);'+
  'setTimeout(finish,14000);'+
  'var p=v.play();if(p&&p.catch)p.catch(function(){finish();});}}'+
  'var lb=document.getElementById("lb"),li=lb.querySelector("img");'+
  'function open(f){var u=getComputedStyle(f).backgroundImage.slice(5,-2);if(!u)return;'+
  'li.src=u;lb.classList.add("on");}'+
  'document.querySelectorAll(".dpic figure:not(.blank),.dstrip figure").forEach(function(f){'+
  'f.addEventListener("click",function(){open(f);});'+
  'f.addEventListener("keydown",function(e){if(e.key==="Enter"||e.key===" "){e.preventDefault();open(f);}});});'+
  'lb.addEventListener("click",function(){lb.classList.remove("on");});'+
  'var sheet=document.getElementById("tocs");'+
  'function shut(){sheet.classList.remove("on");document.body.style.overflow="";}'+
  'document.getElementById("toc").addEventListener("click",function(){'+
  'sheet.classList.add("on");document.body.style.overflow="hidden";});'+
  'document.getElementById("tocx").addEventListener("click",shut);'+
  'sheet.querySelectorAll("a").forEach(function(a){a.addEventListener("click",shut);});'+
  'document.addEventListener("keydown",function(e){if(e.key==="Escape"){lb.classList.remove("on");shut();}});'+
  'var secs=[].slice.call(document.querySelectorAll(".route,.chapter"));'+
  'if("IntersectionObserver" in window){var o=new IntersectionObserver(function(en){en.forEach(function(x){'+
  'if(x.isIntersecting){x.target.classList.add("go");o.unobserve(x.target);}});},'+
  '{threshold:.45,rootMargin:"-8% 0px -12% 0px"});'+
  'secs.forEach(function(s){o.observe(s);});}'+
  'else secs.forEach(function(s){s.classList.add("go");});'+
  'window.addEventListener("beforeprint",function(){secs.forEach(function(s){s.classList.add("go");});});'+
  'var bar=document.querySelector(".ratebar"),hero=document.querySelector(".hero"),'+
  'foot=document.getElementById("contact");'+
  'function bars(){if(!bar)return;var past=window.scrollY>(hero?hero.offsetHeight*0.8:400);'+
  'var atEnd=foot&&foot.getBoundingClientRect().top<window.innerHeight-40;'+
  'bar.classList.toggle("on",past&&!atEnd);}'+
  'bars();window.addEventListener("scroll",bars,{passive:true});'+
  'window.addEventListener("resize",bars);'+
  '})();<\/script></body></html>';
}
$("#btnSiteTop").onclick=()=>$("#btnSite").click();
$("#btnSite").onclick=()=>{
  const html=siteHtml();
  download(slug((doc.meta.client||"")+" "+(doc.meta.title||"proposal"))+".html", new Blob([html],{type:"text/html"}));
  toast("Website file saved — open it in any browser, or send it on");
};

/* ══════════════════════════════════════════════════════════════════════
   MY LIBRARY — places you build once, and whole trips you keep
   ══════════════════════════════════════════════════════════════════════
   Photographs make these too big for localStorage, so the library lives in
   IndexedDB, which is available offline and straight off a file:// page.
   Everything can also be written out as a plain .json text file — one file
   per place or trip, photographs carried as base64 — which is the format
   that will drop into a shared folder or JORIS later.                    */
const DB_NAME="jor.studio", DB_VER=2;
const LS_LIB={places:"jor.studio.places.v1", trips:"jor.studio.trips.v1"};
let dbP=null, idbBroken=false;
function db(){
  if(dbP) return dbP;
  dbP=new Promise((res,rej)=>{
    let r;
    try{ r=indexedDB.open(DB_NAME,DB_VER); }
    catch(e){ rej(e); return; }        /* opened straight off disk, Chrome refuses */
    r.onupgradeneeded=()=>{
      const d=r.result;
      if(!d.objectStoreNames.contains("places")) d.createObjectStore("places",{keyPath:"id"});
      if(!d.objectStoreNames.contains("trips"))  d.createObjectStore("trips",{keyPath:"id"});
      if(!d.objectStoreNames.contains("photos")) d.createObjectStore("photos",{keyPath:"id"});
    };
    r.onsuccess=()=>res(r.result);
    r.onerror=()=>rej(r.error);
  });
  dbP.catch(()=>{ idbBroken=true; });
  return dbP;
}
/* the fallback: the browser's plain storage. Smaller, but it works from a
   file on disk, which the proper database sometimes does not.            */
function lsAll(store){
  try{ return JSON.parse(localStorage.getItem(LS_LIB[store])||"[]"); }catch(e){ return []; }
}
function lsPut(store,val){
  const a=lsAll(store).filter(x=>x.id!==val.id); a.push(val);
  localStorage.setItem(LS_LIB[store], JSON.stringify(a));   /* throws when full */
  return val;
}
function lsDel(store,id){
  localStorage.setItem(LS_LIB[store], JSON.stringify(lsAll(store).filter(x=>x.id!==id)));
}
function dbAll(store){
  return db().then(d=>new Promise((res,rej)=>{
    const r=d.transaction(store).objectStore(store).getAll();
    r.onsuccess=()=>res(r.result||[]); r.onerror=()=>rej(r.error);
  })).catch(()=>lsAll(store));
}
function dbPutLocal(store,val){
  return db().then(d=>new Promise((res,rej)=>{
    const t=d.transaction(store,"readwrite"); t.objectStore(store).put(val);
    t.oncomplete=()=>res(val); t.onerror=()=>rej(t.error);
  })).catch(()=>lsPut(store,val));
}
function dbDelLocal(store,id){
  return db().then(d=>new Promise((res,rej)=>{
    const t=d.transaction(store,"readwrite"); t.objectStore(store).delete(id);
    t.oncomplete=()=>res(); t.onerror=()=>rej(t.error);
  })).catch(()=>lsDel(store,id));
}

let myPlaces=[], myTrips=[];
/* Saving or removing a trip or a place also reaches the shared library when
   this computer is connected. This computer's copy is always written first,
   so nothing is lost if the connection is not there.                      */
function dbPut(store,val){
  return dbPutLocal(store,val).then(v=>{
    if((store==="trips"||store==="places") && Backend.on) Backend.mirrorPut(store,val);
    return v;
  });
}
function dbDel(store,id){
  const here=()=>dbDelLocal(store,id);
  if((store==="trips"||store==="places") && Backend.on) return Backend.mirrorDel(store,id).then(here);
  return here();
}
function loadLibrary(){
  return Promise.all([dbAll("places"),dbAll("trips")]).then(r=>{
    myPlaces=r[0].sort((a,b)=>(a.title||"").localeCompare(b.title||""));
    myTrips =r[1].sort((a,b)=>(b.saved||0)-(a.saved||0));
    /* the top bar says where the job on screen is kept, from the moment the studio opens */
    const cur=myTrips.find(x=>x.id===doc.meta._tripId);
    if(cur && (!jobState.at || (cur.synced && jobState.where==="here"))){
      jobState={ where:cur.synced?"drive":"here", at:cur.saved||jobState.at||0 }; paintSaveState(); }
    renderLibrary();
  });
}

/* ── places ─────────────────────────────────────────────────────────── */
function blankPlace(){
  return { id:"p"+uid(), title:"", place:"", cat:"", time:"", text:"", link:"",
           highlights:[], photos:[], user:true };
}
/* a place and an itinerary item are the same shape, so either converts */
function placeFromItem(it){
  return { id:"p"+uid(), title:it.title||"", place:it.place||"", cat:"", time:it.time||"",
           text:it.text||"", link:it.link||"", highlights:(it.highlights||[]).slice(),
           photos:(it.photos||[]).map(p=>({src:p.src,name:p.name})), user:true };
}
function itemFromPlace(p){
  return { id:uid(), title:p.title||"", time:p.time||"", text:p.text||"", link:p.link||"",
           linkLabel:"", feat:false, place:p.place||"", highlights:(p.highlights||[]).slice(),
           photos:(p.photos||[]).map(x=>({src:x.src,name:x.name})), tmpl:p.id };
}

let editingPlace=null;
function openPlace(p){
  editingPlace = p ? JSON.parse(JSON.stringify(p)) : blankPlace();
  drawPlaceEditor();
  $("#mPlace").classList.add("on");
}
function drawPlaceEditor(){
  const p=editingPlace, host=$("#placeForm"); host.innerHTML="";
  const g=el("div","grid g3");
  g.append(field("Name", p.title, v=>p.title=v, "Cork — the Gaol"),
           field("Area", p.place, v=>p.place=v, "Cork"),
           field("Timing", p.time, v=>p.time=v, "2 hours"));
  host.append(g);

  const lab=el("label","f"); lab.style.marginTop="12px";
  lab.innerHTML='<span>Description</span>';
  const ta=el("textarea","in"); ta.value=p.text||""; ta.style.minHeight="120px";
  ta.oninput=()=>p.text=ta.value; lab.append(ta); host.append(lab);

  const g2=el("div","grid g2"); g2.style.marginTop="12px";
  g2.append(field("Link", p.link, v=>p.link=v, "https://…"),
            field("Category", p.cat, v=>p.cat=v, "Culture, Evening, Team activity…"));
  host.append(g2);

  const hw=el("div"); hw.style.marginTop="12px";
  hw.innerHTML='<span style="display:block;font-size:11px;font-weight:650;color:var(--ink-2);'+
    'text-transform:uppercase;letter-spacing:.06em;margin-bottom:5px">Highlights</span>';
  const chips=el("div","hlchips");
  (p.highlights||[]).forEach((t,i)=>{
    const c=el("span","hlchip",esc(t)+' <button title="Remove">✕</button>');
    c.querySelector("button").onclick=()=>{ p.highlights.splice(i,1); drawPlaceEditor(); };
    chips.append(c);
  });
  const add=el("input","in"); add.placeholder="Type a highlight and press Enter"; add.style.marginTop="7px";
  add.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); const v=add.value.trim(); if(!v)return;
    (p.highlights=p.highlights||[]).push(v); drawPlaceEditor(); } };
  hw.append(chips,add); host.append(hw);

  const pw=el("div"); pw.style.marginTop="14px";
  pw.innerHTML='<span style="display:block;font-size:11px;font-weight:650;color:var(--ink-2);'+
    'text-transform:uppercase;letter-spacing:.06em;margin-bottom:5px">Photographs '+
    '<span style="text-transform:none;letter-spacing:0;font-weight:500;color:var(--ink-3)">'+
    (p.photos||[]).length+' of 5</span></span>';
  const strip=el("div","photostrip");
  (p.photos||[]).forEach((ph,i)=>{
    const c=el("div","ph"); const im=el("img"); im.src=ph.src; c.append(im);
    const x=el("button","phx","✕"); x.onclick=()=>{ p.photos.splice(i,1); drawPlaceEditor(); };
    c.append(x); strip.append(c);
  });
  if((p.photos||[]).length<5){
    const a=el("button","ph-add","+ Library");
    a.onclick=()=> pickPhoto(ph=>{ (p.photos=p.photos||[]).push({id:ph.id,src:ph.src,name:ph.name}); drawPlaceEditor(); });
    const u=el("button","ph-add","+ Upload");
    u.onclick=()=> uploadPhotos(5-(p.photos||[]).length, arr=>{
      (p.photos=p.photos||[]).push(...arr); drawPlaceEditor(); });
    strip.append(a,u);
  }
  pw.append(strip); host.append(pw);
}
$("#placeSave").onclick=()=>{
  const p=editingPlace;
  if(!p.title.trim()){ toast("Give the place a name first"); return; }
  dbPut("places",p).then(()=>{ $("#mPlace").classList.remove("on");
    loadLibrary(); toast("“"+p.title+"” saved to your library"); })
    .catch(()=>toast("Could not save — the browser refused the storage"));
};
$("#placeExport").onclick=()=>{
  const p=editingPlace;
  download(slug(p.title||"place")+" place.json",
           new Blob([JSON.stringify({kind:"jor.place",v:1,place:p},null,1)],{type:"application/json"}));
};

/* ── trips ──────────────────────────────────────────────────────────── */
/* A job keeps itself. As soon as it has a client or a day, it is written
   into this computer's library, and half a minute after the last change it
   goes to JORIS. Nobody has to remember to save, name it or choose
   between updating and copying: the name comes from the client and the
   reference, and "Save a copy as a new job" is there for the rare copy.  */
let jobT=null, jobDriveT=null, jobBusy=false, jobState={ where:"", at:0 }, jobSigKept="";
/* what the job says, photographs aside, so a job only saves when it changed:
   opening one, or looking through it, never writes it again             */
function jobSig(){
  const t=JSON.stringify(doc,(k,v)=>(typeof v==="string" && v.length>300 && v.slice(0,5)==="data:") ? v.length+":"+v.slice(-48) : v);
  let h=2166136261; for(let i=0;i<t.length;i++){ h^=t.charCodeAt(i); h=Math.imul(h,16777619); }
  return (h>>>0).toString(36)+"-"+t.length;
}
function jobName(){
  const m=doc.meta;
  return [m.client, m.ref].map(x=>(x||"").trim()).filter(Boolean).join(" \u2014 ") ||
         (m.title||"").trim() || "Untitled job";
}
function jobWorth(){ return !doc.meta._sample && !!((doc.meta.client||"").trim() || doc.days.length); }
function jobSoon(){ if(!jobWorth()) return; clearTimeout(jobT); jobT=setTimeout(()=>keepJob(false), 2500); }
async function keepJob(now){
  if(!jobWorth()){ if(now) toast(doc.meta._sample ? "This is the example. Press New to start a job of your own — that one saves itself."
                                                    : "Give it a client or a day first, and it keeps itself from then on."); return null; }
  let t=doc.meta._tripId && myTrips.find(x=>x.id===doc.meta._tripId);
  const sig=jobSig();
  if(t && !now && sig===jobSigKept) return t;           /* nothing changed */
  if(!t){
    if(!doc.meta._tripId) doc.meta._tripId="t"+uid();
    t={ id:doc.meta._tripId, name:"", saved:0, days:"", destination:"", doc:null };
    myTrips.unshift(t);
  }
  if(!t.renamed) t.name=jobName();
  doc.meta._tripName=t.name;
  t.doc=packDoc(doc); t.saved=Date.now(); t.synced=false;
  t.days=(doc.meta.dates||""); t.destination=(doc.meta.destination||""); t.dayCount=doc.days.length;
  t.client=doc.meta.client||""; t.ref=doc.meta.ref||"";
  try{ localStorage.setItem(LS, JSON.stringify(packDoc(doc))); }catch(e){}
  try{ await dbPutLocal("trips",t); }
  catch(e){ toast("This computer would not keep the job: it may be too large. Use Download a copy."); return null; }
  jobSigKept=sig;
  jobState={ where:"here", at:Date.now() }; paintSaveState();
  clearTimeout(jobDriveT);
  if(Backend.on) jobDriveT=setTimeout(()=>jobToDrive(t), now?0:30000);
  if(now && !Backend.on) toast("Saved on this computer. Connect to JORIS in Library and it goes up too.");
  renderLibrary();
  return t;
}
async function jobToDrive(t){
  if(!Backend.on || !t) return;
  if(jobBusy){ clearTimeout(jobDriveT); jobDriveT=setTimeout(()=>jobToDrive(t), 5000); return; }
  jobBusy=true; jobState.where="sending"; paintSaveState();
  try{ await Backend.pushTrip(t); jobState={ where:"drive", at:Date.now() }; if(window.JORIS_STUDIO && window.JORIS_STUDIO.kept) window.JORIS_STUDIO.kept(); }
  catch(e){ jobState={ where:"here", at:Date.now(), err:e.message }; }
  finally{ jobBusy=false; paintSaveState(); }
}
/* before the job on screen is replaced, it goes up at once */
async function flushJob(){
  clearTimeout(jobT);
  const t=await keepJob(false);
  if(t && Backend.on){ clearTimeout(jobDriveT); await jobToDrive(t); }
}
function paintSaveState(){
  const e=$("#saveState"); if(!e) return;
  const at=jobState.at ? new Date(jobState.at).toLocaleTimeString("en-IE",{hour:"2-digit",minute:"2-digit"}) : "";
  if(doc.meta._sample){ e.innerHTML="This is an <b>example</b> — press New to start a job"; return; }
  if(!jobWorth()){ e.textContent=""; return; }
  if(!jobState.where){ e.textContent="Saving…"; return; }
  if(jobState.where==="sending") e.innerHTML="Saving to <b>JORIS</b>\u2026";
  else if(jobState.where==="drive") e.innerHTML="\u2713 Saved to <b>JORIS</b> "+at;
  else if(jobState.where==="here") e.innerHTML="\u2713 Saved on this computer "+at+
    (Backend.on ? (jobState.err ? " \u00b7 JORIS did not take it, trying again" : " \u00b7 JORIS shortly")
                : " \u00b7 <u>Connect to JORIS</u>");
  else e.textContent="";
  e.style.cursor = Backend.on ? "default" : "pointer";
  e.title = jobState.err ? "JORIS said: "+jobState.err : "Where this job is kept";
}
async function saveTrip(){
  const t=await keepJob(true); if(!t) return;
  if(Backend.on){ clearTimeout(jobDriveT); await jobToDrive(t);
    toast(jobState.where==="drive" ? "Saved to JORIS as \u201c"+t.name+"\u201d" : "Saved on this computer; JORIS will get it next time it answers"); }
  else toast("Saved on this computer as \u201c"+t.name+"\u201d");
}
async function saveJobCopy(){
  await flushJob();
  const v=prompt("A name for the copy:", jobName()+" (copy)");
  if(v===null) return;
  doc.meta._tripId="t"+uid();
  const t=await keepJob(true); if(!t) return;
  t.name=(v||"").trim()||t.name; t.renamed=true; await dbPutLocal("trips",t);
  if(Backend.on) jobToDrive(t);
  renderLibrary(); toast("Now working in the copy, \u201c"+t.name+"\u201d. The original is kept as it was.");
}

/* ── the job list: Open, and "start from a saved job" ────────────────── */
let jobsMode="open";
function openJobs(mode){
  jobsMode=mode||"open";
  $("#jobsTitle").textContent = jobsMode==="copy" ? "Start from a saved job" : "Open a job";
  $("#jobsSearch").value="";
  $("#mJobs").classList.add("on"); drawJobs();
  if(Backend.on && Date.now()-Backend.lastSync>60000) Backend.sync().then(drawJobs).catch(()=>{});
  setTimeout(()=>$("#jobsSearch").focus(),60);
}
function drawJobs(){
  const q=($("#jobsSearch").value||"").toLowerCase().trim();
  const list=myTrips.filter(t=>!q || [t.name,t.client,t.ref,t.destination,t.days].join(" ").toLowerCase().includes(q))
    .sort((a,b)=>(b.saved||0)-(a.saved||0));
  $("#jobsCount").textContent=myTrips.length+(myTrips.length===1?" job":" jobs")+(Backend.on?" on JORIS":" on this computer");
  const host=$("#jobsList"); host.innerHTML="";
  list.forEach(t=>{
    const n=t.dayCount || ((t.doc&&t.doc.days)?t.doc.days.length:0);
    const c=el("div","jobcard"+(t.id===doc.meta._tripId?" current":""));
    c.innerHTML='<span class="jl"><b>'+esc(t.name||"Untitled job")+'</b><i>'+
      esc([n?n+" day"+(n===1?"":"s"):"", t.destination, t.days].filter(Boolean).join(" \u00b7 "))+
      '</i><i>Saved '+esc(new Date(t.saved||Date.now()).toLocaleString("en-IE",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"}))+'</i></span>'+
      '<span class="where'+(t.synced?" drive":"")+'">'+(t.synced?"JORIS":"This computer")+'</span>';
    const b=el("button","btn p sm", jobsMode==="copy" ? "Use its days" : (t.id===doc.meta._tripId ? "Open now" : "Open"));
    b.onclick=()=>{ $("#mJobs").classList.remove("on");
      if(jobsMode==="copy") withTripDoc(t, x=>copyJobDays(x));
      else if(t.id!==doc.meta._tripId) flushJob().then(()=>withTripDoc(t, useTrip));
    };
    c.append(b); host.append(c);
  });
  if(!list.length) host.innerHTML='<p class="mini">'+(myTrips.length ? "Nothing matches that search."
    : "No jobs yet. Every job keeps itself here as soon as it has a client or a day.")+'</p>';
}
$("#jobsSearch").oninput=drawJobs;
$("#jobsRefresh").onclick=()=>{ if(!Backend.on){ toast("Not connected to JORIS: this list is this computer's."); return; }
  Backend.sync().then(drawJobs); };
$("#jobsFile").onclick=()=>{ $("#mJobs").classList.remove("on"); openFile(); };
/* the saved job's days, into the new job, which keeps its own client */
function copyJobDays(t){
  const d=migrateOptional(migrateAreas(unpackDoc(JSON.parse(JSON.stringify(t.doc)))));
  (d.days||[]).forEach(day=>{ day.id=uid(); (day.items||[]).forEach(it=>it.id=uid()); doc.days.push(day); openDays.add(day.id); });
  ["included","optional","tiers","lines"].forEach(k=>{ if(!(doc[k]||[]).length && (d[k]||[]).length) doc[k]=JSON.parse(JSON.stringify(d[k])); });
  renumber(); renderAll(); saveSoon(); gotoTab("itinerary");
  toast("Took the "+(d.days||[]).length+" days of \u201c"+t.name+"\u201d. Change them for "+(doc.meta.client||"this client")+".");
}

/* ── removing from the library asks for a password ────────────────────
   It stops a trip or a place being removed by accident, or by someone who
   should not. The password is kept (scrambled) in this browser, so each
   computer sets its own, and clearing the browser's data resets it. It is
   a lock on the door rather than a safe.                                 */
const PASS_KEY="jor.studio.removePass";
async function passHash(v){
  const txt="jor-studio:"+v;
  try{
    if(window.crypto && crypto.subtle){
      const buf=await crypto.subtle.digest("SHA-256", new TextEncoder().encode(txt));
      return Array.from(new Uint8Array(buf)).map(x=>x.toString(16).padStart(2,"0")).join("");
    }
  }catch(e){}
  let h=2166136261;
  for(let i=0;i<txt.length;i++){ h^=txt.charCodeAt(i); h=Math.imul(h,16777619); }
  return "f"+(h>>>0).toString(16);
}
function storedPass(){ try{ return localStorage.getItem(PASS_KEY)||""; }catch(e){ return ""; } }
function passDialog(o){
  $("#passTitle").textContent=o.title; $("#passMsg").textContent=o.msg; $("#passErr").textContent="";
  const a=$("#passIn"), b2=$("#passIn2");
  a.value=""; b2.value=""; b2.hidden=!o.twice;
  a.placeholder=o.twice?"New password":"Password"; b2.placeholder="The same password again";
  $("#mPass").classList.add("on"); setTimeout(()=>a.focus(),60);
  const go=async()=>{
    const err=await o.ok(a.value, b2.value);
    if(err){ $("#passErr").textContent=err; return; }
    $("#mPass").classList.remove("on");
    if(o.after) setTimeout(o.after, 80);
  };
  $("#passOk").onclick=go;
  a.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); if(o.twice) b2.focus(); else go(); } };
  b2.onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); go(); } };
}
function setPassword(after){
  passDialog({ title:"Set the removal password", twice:true, after:after,
    msg: Backend.on
      ? "Removing a trip, a place or a person from the shared library will ask for this, on every computer. Choose one the team will remember: it cannot be recovered."
      : "Removing a trip or a place from the library will ask for this. Choose one the team will remember: it cannot be recovered, only reset by clearing this browser's data.",
    ok:async(v,v2)=>{
      if(v.length<4) return "Use at least four characters.";
      if(v!==v2) return "The two passwords are not the same.";
      if(Backend.on){
        try{ await Backend.call("setRemovalPassword",{password:v, old:Backend.pw||""}); }catch(e){ return e.message; }
        Backend.removalSet=true; Backend.holdPassword(v);
      }
      try{ localStorage.setItem(PASS_KEY, await passHash(v)); }catch(e){ if(!Backend.on) return "This browser would not keep it."; }
      toast("Removal password set"); return "";
    }});
}
function guardRemove(what, doRemove){
  if(window.JORIS_STUDIO){ if(confirm("Remove "+what+" from the shared library, for everyone?")) doRemove(); return; }
  const hasPass = Backend.on ? Backend.removalSet : !!storedPass();
  if(!hasPass){
    setPassword(()=>{ if(confirm("Remove "+what+"?")) doRemove(); });
    return;
  }
  passDialog({ title:"Remove "+what, twice:false,
    msg:"Enter the removal password to remove "+what+(Backend.on?" from the shared library, for everyone.":" from the library.")+
        " This cannot be undone, so keep a File copy first if you might want it back.",
    ok:async v=>{
      if(Backend.on){
        try{ await Backend.call("checkRemoval",{password:v}); }catch(e){ return e.message; }
        Backend.holdPassword(v);
      } else if(await passHash(v)!==storedPass()) return "That password is not right.";
      doRemove(); return "";
    }});
}
$("#passChange").onclick=()=>{
  const hasPass = Backend.on ? Backend.removalSet : !!storedPass();
  if(!hasPass){ setPassword(); return; }
  passDialog({ title:"Change the removal password", twice:false,
    msg:"First, the password in use now.", after:()=>{ if(window.__passOk){ window.__passOk=false; setPassword(); } },
    ok:async v=>{
      if(Backend.on){ try{ await Backend.call("checkRemoval",{password:v}); }catch(e){ return e.message; } Backend.holdPassword(v); }
      else if(await passHash(v)!==storedPass()) return "That password is not right.";
      window.__passOk=true; return "";
    }});
};

/* drop a kept trip into the itinerary you are already building, rather than
   replacing it — the days arrive as a block on the end                    */
function addTripDays(t){
  const d=migrateOptional(migrateAreas(unpackDoc(JSON.parse(JSON.stringify(t.doc)))));
  const days=(d.days||[]);
  if(!days.length){ toast("That trip has no days in it"); return; }
  if(!confirm("Add the "+days.length+" day"+(days.length===1?"":"s")+" of \u201c"+t.name+
              "\u201d to the end of this itinerary?")) return;
  days.forEach(day=>{
    day.id=uid();
    (day.items||[]).forEach(it=>it.id=uid());
    doc.days.push(day); openDays.add(day.id);
  });
  renumber(); renderDays(); saveSoon();
  toast("Added "+days.length+" day"+(days.length===1?"":"s")+" from \u201c"+t.name+"\u201d");
  $$(".tab").forEach(x=>x.classList.toggle("on",x.dataset.t==="itinerary"));
  $$(".work").forEach(w=>w.classList.toggle("on", w.dataset.w==="itinerary"));
}
function useTrip(t){
  /* nothing to confirm: the job on screen was kept before this one opened */
  jobState={ where:t.synced?"drive":"here", at:t.saved||Date.now() };
  setTimeout(()=>{ jobSigKept=jobSig(); }, 0);     /* as opened: not a change */
  const d=migrateOptional(migrateLang(migrateAreas(migrateGreen(unpackDoc(JSON.parse(JSON.stringify(t.doc)))))));
  doc=Object.assign(blankDoc(),d);
  doc.design=Object.assign(blankDoc().design,d.design||{});
  doc.meta=Object.assign(blankDoc().meta,d.meta||{});
  doc.meta._tripId=t.id; doc.meta._tripName=t.name;     /* saving again offers to update this trip */
  openDays.clear(); doc.days.forEach(x=>openDays.add(x.id));
  renderAll(); save(); toast("Opened “"+t.name+"”");
  $$(".tab").forEach(x=>x.classList.toggle("on",x.dataset.t==="itinerary"));
  $$(".work").forEach(w=>w.classList.toggle("on", w.dataset.w==="itinerary"));
}

/* ── the library tab ────────────────────────────────────────────────── */
function renderLibrary(){
  paintShare();
  const note=$("#libNote");
  if(note) note.textContent = idbBroken
    ? "Opened straight from disk, so this browser will not give the studio its proper database — "+
      "the library is using ordinary browser storage instead, which is much smaller. Keep anything "+
      "you care about as a file with the File button."
    : "";
  const q=($("#libSearch").value||"").toLowerCase().trim();
  const ph=$("#placeList"); ph.innerHTML="";
  const list=myPlaces.filter(p=>!q || (p.title+" "+p.place+" "+p.cat+" "+p.text).toLowerCase().includes(q));
  $("#placeCount").textContent = myPlaces.length + (myPlaces.length===1?" place":" places");
  if(!list.length){
    ph.innerHTML='<p class="mini">'+(myPlaces.length
      ? "Nothing matches that search."
      : "Nothing here yet. Build a place below, or use <b>Save to my library</b> on any location in an itinerary.")+'</p>';
  }
  list.forEach(p=>{
    const c=el("div","libcard");
    const th0=el("div","libthumb");
    if((p.photos||[])[0]) th0.style.backgroundImage='url("'+p.photos[0].src+'")';
    const body=el("div","libbody");
    body.innerHTML='<b>'+esc(p.title)+'</b><span>'+
      esc([p.place,p.cat,p.time].filter(Boolean).join(" · "))+'</span><p>'+
      esc((p.text||"").slice(0,150))+'</p>';
    c.append(th0, body);
    const act=el("div","libact");
    const use=el("button","btn p sm","Add to a day"); use.onclick=()=>addPlaceToDay(p);
    const ed=el("button","btn sm","Edit"); ed.onclick=()=>openPlace(p);
    const ex=el("button","btn sm","File"); ex.onclick=()=>download(slug(p.title)+" place.json",
      new Blob([JSON.stringify({kind:"jor.place",v:1,place:p},null,1)],{type:"application/json"}));
    const dl=el("button","btn sm dngr","Remove"); dl.title="Remove this place. Asks for the removal password.";
    dl.onclick=()=>guardRemove("“"+p.title+"”",
      ()=>dbDel("places",p.id).then(()=>{ loadLibrary(); toast("“"+p.title+"” removed"); }));
    act.append(use,ed,ex,dl); c.append(act); ph.append(c);
  });

  renderExtrasLib();

  const th=$("#tripList"); th.innerHTML="";
  const editing = doc.meta._tripId && myTrips.find(x=>x.id===doc.meta._tripId);
  $("#tripSave").textContent = editing ? "Save changes to “"+editing.name+"”" : "Save this itinerary as a trip";
  $("#tripCount").textContent = myTrips.length + (myTrips.length===1?" trip":" trips");
  if(!myTrips.length){
    th.innerHTML='<p class="mini">No trips kept yet. Build an itinerary, then <b>Save this itinerary as a trip</b>.</p>';
  }
  myTrips.forEach(t=>{
    const c=el("div","libcard");
    const n=(t.doc&&t.doc.days)?t.doc.days.length:(t.dayCount||0);
    c.innerHTML='<div class="libthumb trip"></div><div class="libbody"><b>'+esc(t.name)+'</b>'+
      '<span>'+n+' day'+(n===1?"":"s")+(t.destination?" · "+esc(t.destination):"")+
      (t.days?" · "+esc(t.days):"")+'</span>'+
      '<p>Kept '+new Date(t.saved||Date.now()).toLocaleDateString("en-IE")+'</p></div>';
    const act=el("div","libact");
    const use=el("button","btn p sm","Open"); use.onclick=()=>withTripDoc(t,useTrip);
    const blk=el("button","btn sm","Add its days"); blk.onclick=()=>withTripDoc(t,addTripDays);
    const ex=el("button","btn sm","File"); ex.onclick=()=>withTripDoc(t,x=>download(slug(x.name)+" trip.json",
      new Blob([JSON.stringify({kind:"jor.trip",v:1,trip:x},null,1)],{type:"application/json"})));
    const rn=el("button","btn sm","Rename"); rn.onclick=()=>{
      const v=prompt("A new name for this trip:", t.name);
      if(!v || !v.trim() || v.trim()===t.name) return;
      t.name=v.trim(); t.renamed=true;
      if(doc.meta._tripId===t.id) doc.meta._tripName=t.name;
      dbPut("trips",t).then(()=>{ loadLibrary(); toast("Renamed to “"+t.name+"”"); }); };
    const dl=el("button","btn sm dngr","Remove"); dl.title="Remove this trip. Asks for the removal password.";
    dl.onclick=()=>guardRemove("the trip “"+t.name+"”",
      ()=>dbDel("trips",t.id).then(()=>{ loadLibrary(); toast("“"+t.name+"” removed"); }));
    if(doc.meta._tripId===t.id) c.classList.add("current");
    act.append(use,blk,rn,ex,dl); c.append(act); th.append(c);
  });
}

/* the extras, in the library: search them, change a price, take one out */
let xlibShown=25;
function renderExtrasLib(){
  const host=$("#xlibList"); if(!host) return;
  const lang=T("lang"), q=($("#xlibSearch").value||"").toLowerCase().trim();
  const list=EXTRAS.filter(x=>!q || ((extraSide(x,"en").name||"")+" "+(extraSide(x,"fr").name||"")+" "+
      (x.place||"")).toLowerCase().includes(q)).sort((a,b)=>(b.copies||0)-(a.copies||0));
  $("#xlibCount").textContent=EXTRAS.length+(EXTRAS.length===1?" extra":" extras");
  host.innerHTML="";
  list.slice(0,xlibShown).forEach(x=>{
    const sd=extraSide(x,lang), both=x.en&&x.fr;
    const r=el("div","xcard"); r.style.cursor="default";
    r.innerHTML='<span class="xl"><b>'+esc(sd.name)+'</b><i>'+
      esc([x.place, CATNAME[x.cat]||"", both?"English and French":(x.en?"English only":"French only")]
          .filter(Boolean).join(" · "))+'</i>'+(sd.note?'<i>'+esc(sd.note)+'</i>':'')+'</span>'+
      '<span class="xp">'+((sd.prices||[]).length
        ? sd.prices.map(p=>esc(priceText(p,lang))).join("<br>") : esc(x.free?freeWord(lang):""))+'</span>';
    const act=el("span","row"); act.style.flex="0 0 auto";
    const ed=el("button","btn sm","Edit"); ed.onclick=()=>editExtra(x);
    const dl=el("button","btn sm dngr","Remove");
    dl.title="Take this extra out of the list. Asks for the removal password.";
    dl.onclick=()=>guardRemove("the extra “"+sd.name+"”", ()=>Backend.deleteExtra(x)
      .then(()=>{ renderExtrasLib(); toast("Taken out of the extras list"); }));
    act.append(ed,dl); r.append(act); host.append(r);
  });
  if(!list.length) host.innerHTML='<p class="mini">Nothing matches that search.</p>';
  const more=$("#xlibMore");
  if(more){ more.hidden=list.length<=xlibShown;
            more.textContent="Show the other "+Math.max(0,list.length-xlibShown); }
}
function editExtra(x){
  const lang=T("lang"), sd=extraSide(x,lang), which=lang==="fr"?"French":"English";
  const name=prompt("The wording, in "+which+":", sd.name); if(name===null||!name.trim()) return;
  const price=prompt("The price as it should print. Two prices are separated by a slash, "+
                     "and “pp” means per person. Leave it empty for free.",
                     (sd.prices||[]).map(p=>priceText(p,lang)).join(" / ")); if(price===null) return;
  const note=prompt("A note, such as the days it is open (optional):", sd.note||""); if(note===null) return;
  const prices=String(price).split("/").map(t=>t.trim()).filter(Boolean).map(t=>{
    const amt=parseFloat(t.replace(/[^0-9.,]/g,"").replace(",","."));
    return (isFinite(amt)&&amt>0) ? {amt:amt, per:/pers|pp|per person/i.test(t), label:""} : null;
  }).filter(Boolean);
  x[lang]={ name:name.trim(), note:note.trim(), prices:prices };
  x.free=!prices.length;
  saveLocalExtra(x); Backend.pushExtra(x); renderExtrasLib();
  toast("Saved"+(Backend.on?" — everyone connected has it":" on this computer"));
}

/* ── the people on the last page ─────────────────────────────────────
   Anyone added with a name is remembered on this computer, photograph and
   all, so next time they are one click away under "From your team".     */
const TEAM_KEY="jor.studio.team";
function savedTeam(){ try{ return JSON.parse(localStorage.getItem(TEAM_KEY)||"[]"); }catch(e){ return []; } }
function rememberPerson(p){
  if(!(p.name||"").trim()) return;
  const key=p.name.trim().toLowerCase();
  const t=savedTeam().filter(x=>x.id!==p.id && (x.name||"").trim().toLowerCase()!==key);
  t.push({id:p.id, name:p.name, role:p.role||"", email:p.email||"", phone:p.phone||"", photo:p.photo||""});
  try{ localStorage.setItem(TEAM_KEY, JSON.stringify(t)); }
  catch(e){ toast("This browser would not remember the team: the photographs may be too large"); }
  Backend.queuePerson(p);
}
function uploadPortrait(cb){
  const f=$("#fileImg"); f.value="";
  f.onchange=()=>{ const file=f.files[0]; if(!file) return; shrink(file,520,src=>cb(src)); };
  f.click();
}
function renderTeam(){
  const host=$("#teamRows"); if(!host) return;
  const team=(doc.meta.team=doc.meta.team||[]);
  host.innerHTML="";
  if(!team.length) host.innerHTML='<p class="mini" style="margin:6px 0">Nobody added yet.</p>';
  team.forEach((p,i)=>{
    const r=el("div","teamrow");
    const ph=el("button","teamph"); ph.type="button";
    ph.title=p.photo?"Change the photograph":"Add a photograph";
    if(p.photo) ph.style.backgroundImage='url("'+p.photo+'")'; else ph.textContent="+ Photo";
    ph.onclick=()=>uploadPortrait(src=>{ p.photo=src; rememberPerson(p); renderTeam(); saveSoon(); });
    const g=el("div","grid g2"); g.style.flex="1";
    [["name","Name"],["role","Role, e.g. Sales executive"],["email","Email"],["phone","Telephone"]].forEach(([k,ph2])=>{
      const i2=el("input","in"); i2.placeholder=ph2; i2.value=p[k]||"";
      i2.oninput=()=>{ p[k]=i2.value; saveSoon(); };
      i2.onchange=()=>rememberPerson(p);
      g.append(i2); });
    const x=el("button","btn icn dngr","✕"); x.title="Take off this proposal (they stay in your team)";
    x.onclick=()=>{ team.splice(i,1); renderTeam(); saveSoon(); };
    r.append(ph,g,x); host.append(r);
  });
}
$("#teamAdd").onclick=()=>{
  (doc.meta.team=doc.meta.team||[]).push({id:"c"+uid(), name:"", role:"", email:"", phone:"", photo:""});
  renderTeam(); saveSoon();
  const rows=document.querySelectorAll("#teamRows .teamrow input"); if(rows.length) rows[rows.length-4].focus();
};
function openTeamPicker(){
  const t=savedTeam(), m=$("#mMove"); $("#moveTitle").textContent="Add from your team";
  const host=$("#moveList"); host.innerHTML="";
  if(!t.length) host.innerHTML='<p class="mini">Nobody saved yet. Add a person with a name on a proposal, and they are remembered here.</p>';
  t.forEach(p=>{
    const row=el("div","movecard"); row.style.alignItems="center";
    const th=el("i","teamthumb"); if(p.photo) th.style.backgroundImage='url("'+p.photo+'")';
    const nm=el("span"); nm.textContent=p.name+(p.role?" — "+p.role:"");
    const add=el("button","btn sm p","Add");
    add.onclick=()=>{
      const team=(doc.meta.team=doc.meta.team||[]);
      if(team.some(x=>x.id===p.id)){ toast(p.name+" is already on this proposal"); return; }
      team.push(Object.assign({},p)); m.classList.remove("on"); renderTeam(); saveSoon();
    };
    const del=el("button","btn sm dngr","Remove"); del.title="Remove from your team. Asks for the removal password.";
    del.onclick=()=>guardRemove(p.name+" from your team", ()=>{
      try{ localStorage.setItem(TEAM_KEY, JSON.stringify(savedTeam().filter(x=>x.id!==p.id))); }catch(e){}
      if(Backend.on) Backend.call("deletePerson",{id:p.id, password:Backend.pw})
        .catch(e=>toast("Removed here, but the shared library did not remove them: "+e.message));
      toast(p.name+" removed from your team"); openTeamPicker();
    });
    row.append(th,nm,add,del); host.append(row);
  });
  m.classList.add("on");
}
$("#teamPick").onclick=openTeamPicker;

/* put a place into the itinerary */
function addPlaceToDay(p){
  if(!doc.days.length){ toast("Add a day to the itinerary first"); return; }
  if(doc.days.length===1){ pushPlace(p,0); return; }
  const names=doc.days.map((d,i)=>(i+1)+". "+(d.label||T("day")+" "+(i+1))+" — "+(d.title||""));
  const which=prompt("Add “"+p.title+"” to which day?\n\n"+names.join("\n"), String(doc.days.length));
  if(which===null) return;
  const i=parseInt(which,10)-1;
  if(isNaN(i)||i<0||i>=doc.days.length){ toast("That is not one of the days"); return; }
  pushPlace(p,i);
}
function pushPlace(p,i){
  doc.days[i].items.push(itemFromPlace(p));
  openDays.add(doc.days[i].id);
  renderDays(); saveSoon();
  toast("“"+p.title+"” added to "+(doc.days[i].label||(T("day")+" "+(i+1))));
}

$("#libSearch").oninput=renderLibrary;
$("#xlibSearch").oninput=()=>{ xlibShown=25; renderExtrasLib(); };
$("#xlibMore").onclick=()=>{ xlibShown+=50; renderExtrasLib(); };
$("#placeNew").onclick=()=>openPlace(null);
$("#tripSave").onclick=saveTrip;
$("#libImport").onclick=()=>{
  const f=$("#fileLib"); f.value="";
  f.onchange=()=>{
    const files=Array.from(f.files); if(!files.length) return;
    let done=0, ok=0; const bad=[];
    files.forEach(file=>{
      const r=new FileReader();
      r.onload=()=>{
        try{
          const j=JSON.parse(r.result);
          if(j.kind==="jor.place" && j.place){ j.place.id=j.place.id||("p"+uid());
            dbPut("places",j.place).then(()=>{},()=>bad.push(file.name)); ok++; }
          else if(j.kind==="jor.trip" && j.trip){ j.trip.id=j.trip.id||("t"+uid());
            dbPut("trips",j.trip).then(()=>{},()=>bad.push(file.name)); ok++; }
        }catch(e){}
        if(++done===files.length) setTimeout(()=>{ loadLibrary();
          toast(bad.length ? "Read, but this browser would not store it — open it with Open instead"
              : ok ? ("Brought in "+ok+" file"+(ok===1?"":"s"))
              : "Those files are not JOR trips or places"); },400);
      };
      r.readAsText(file);
    });
  };
  f.click();
};

/* ── 12. files ──────────────────────────────────────────────────────── */
function saveFile(){
  download(slug((doc.meta.client||"")+" "+(doc.meta.title||"proposal"))+" proposal.json",
           new Blob([JSON.stringify(packDoc(doc))],{type:"application/json"}));
  toast("Working file saved");
}
/* Open takes any of the three files the studio writes: a working file, a
   trip, or a single place. They are all JSON and all say what they are.  */
function readAnyFile(text){
  const j = JSON.parse(text);
  if(j && j.kind==="jor.trip"  && j.trip  && j.trip.doc)
    return {kind:"trip",  doc:unpackDoc(j.trip.doc), name:j.trip.name||""};
  if(j && j.kind==="jor.place" && j.place)
    return {kind:"place", place:j.place};
  if(j && j.meta)
    return {kind:"doc",   doc:unpackDoc(j), name:j.meta.title||j.meta.client||""};
  return null;
}
/* The house green was corrected to the one in JOR A4 Day Template.docx.
   Anything saved before that carries the old deep green, so lift it — but
   only if it is untouched, since a chosen colour is a chosen colour.     */
function migrateGreen(d){
  if(d && d.design && (d.design.acc||"").toUpperCase()==="#00734C") d.design.acc="#00A66E";
  return d;
}
/* Templates used to file everything under its county — Gap of Dunloe went
   in as "Kerry". Items still holding the old county from their template
   move to the template's real area; anything typed by hand is left alone. */
function migrateAreas(d){
  const byId={}; (window.JOR_TEMPLATES||[]).forEach(t=>byId[t.id]=t);
  ((d&&d.days)||[]).forEach(day=>(day.items||[]).forEach(it=>{
    const t=it.tmpl && byId[it.tmpl];
    if(t && t.region && t.place!==t.region && it.place===t.region) it.place=t.place;
  }));
  return d;
}
/* Locations used to be ticked as “an optional extra” inside the day. The
   day's own box of extras does that properly now, so an older proposal has
   its ticked locations moved into that box, with their price, and the tick
   is gone.                                                              */
function migrateOptional(d){
  ((d&&d.days)||[]).forEach(day=>{
    const moved=[];
    day.items=(day.items||[]).filter(it=>{
      if(!it.opt) return true;
      if((it.title||"").trim()) moved.push({a:it.title, b:it.price||"", c:it.time||""});
      return false;
    });
    if(moved.length) day.extras=(day.extras||[]).concat(moved);
  });
  return d;
}
function adoptDoc(d, what){
  migrateGreen(d); migrateAreas(d); migrateLang(d); migrateOptional(d);
  doc=Object.assign(blankDoc(),d);
  doc.design=Object.assign(blankDoc().design, d.design||{});
  doc.meta=Object.assign(blankDoc().meta, d.meta||{});
  openDays.clear(); doc.days.forEach(x=>openDays.add(x.id));
  renderAll(); save();
  toast("Opened "+(what||"the file"));
  $$(".tab").forEach(x=>x.classList.toggle("on",x.dataset.t==="itinerary"));
  $$(".work").forEach(w=>w.classList.toggle("on", w.dataset.w==="itinerary"));
}
function openFile(){
  const f=$("#fileDoc"); f.value="";
  f.onchange=()=>{ const file=f.files[0]; if(!file)return;
    const r=new FileReader();
    r.onload=()=>{
      let got=null;
      try{ got=readAnyFile(r.result); }
      catch(e){ toast("That file is not readable JSON"); return; }
      if(!got){ toast("That file is JSON, but not a JOR proposal, trip or place"); return; }
      if(got.kind==="place"){ openPlace(got.place);
        toast("“"+(got.place.title||"Place")+"” opened — keep it, or add it to a day"); return; }
      adoptDoc(got.doc, got.name||file.name);
    };
    r.onerror=()=>toast("The file could not be read from disk");
    r.readAsText(file); };
  f.click();
}
$("#btnSave").onclick=saveTrip; $("#btnSave2").onclick=saveFile;
$("#btnOpen").onclick=()=>openJobs("open"); $("#btnOpen2").onclick=openFile;
$("#jobCopy").onclick=saveJobCopy;
/* the label in the top bar is also the way to connect */
$("#saveState").onclick=()=>{ if(!Backend.on && !doc.meta._sample) openGate(); };
/* ── a new proposal: the few things every one needs, then a start ────
   Client, reference, kind of trip, language, first day, group size and the
   consultant, then one of three ways in: a programme JOR has run, an empty
   itinerary, or a saved trip.                                            */
function gotoTab(t){ const b=document.querySelector('.tab[data-t="'+t+'"]'); if(b) b.click(); }
function hasWork(){ return doc.days.length || (doc.meta.client||"").trim(); }
function openNew(){
  ["nwClient","nwRef","nwGroup","nwDate"].forEach(id=>{ $("#"+id).value=""; });
  $("#nwType").value="touring"; $("#nwLang").value=T("lang");
  const who=$("#nwWho"), team=savedTeam();
  who.innerHTML='<option value="">'+(team.length?"Choose\u2026":"Nobody saved yet \u2014 add people on the Client tab")+'</option>'+
    team.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name+(p.role?" \u2014 "+p.role:""))+'</option>').join("");
  const cur=(doc.meta.team||[])[0]; if(cur && team.some(p=>p.id===cur.id)) who.value=cur.id;
  $("#newKeep").style.display = "none";
  $("#mNew").classList.add("on");
  setTimeout(()=>$("#nwClient").focus(),60);
}
$("#newKeepBtn").onclick=()=>{ saveTrip(); $("#newKeep").style.display="none"; };
async function startProposal(how){
  const v=id=>$("#"+id).value.trim();
  if(!v("nwClient")){ $("#nwClient").focus(); toast("Put in the client first \u2014 even just a name."); return; }
  await flushJob();                          /* the job on screen is kept before a new one starts */
  jobState={ where:"", at:0 };
  doc=blankDoc(); openDays.clear();
  Object.assign(doc.meta,{ client:v("nwClient"), ref:v("nwRef"), tripType:$("#nwType").value,
                           startDate:$("#nwDate").value, groupsize:v("nwGroup") });
  if(window.JORIS_STUDIO && window.JORIS_STUDIO.startRef){ doc.meta._ref=window.JORIS_STUDIO.startRef; window.JORIS_STUDIO.startRef=""; }
  doc.design.lang = $("#nwLang").value==="fr" ? "fr" : "en";
  syncLangDefaults();
  const who=savedTeam().find(p=>p.id===$("#nwWho").value);
  if(who){ doc.meta.team=[Object.assign({},who)];
           doc.meta.cName=who.name; doc.meta.cEmail=who.email||""; if(who.phone) doc.meta.cPhone=who.phone; }
  $("#mNew").classList.remove("on");
  renderAll(); save(); paintLang();
  if(how==="starter"){ gotoTab("itinerary"); openStarters(); }
  else if(how==="trip"){ gotoTab("itinerary"); openJobs("copy"); }
  else { gotoTab("itinerary"); $("#addDay").click(); }
}
$$("#mNew .newgo button").forEach(b=>b.onclick=()=>startProposal(b.dataset.how));
$("#btnNew").onclick=$("#btnReset").onclick=()=>{ if(window.JORIS_STUDIO) window.JORIS_STUDIO.startRef=""; openNew(); };
$("#btnHelp").onclick=()=>window.open(window.JORIS_STUDIO ? "help.html" : "How to use JOR Studio.html","_blank");
$("#tripSave2").onclick=saveTrip;
$("#addStarter").onclick=openStarters;

/* ── Next and Back at the foot of every step ─────────────────────────── */
(function(){
  const steps=[["proposal","Client"],["itinerary","Itinerary"],["rates","Prices"],["included","Included"],["export","Finish"]];
  steps.forEach(([k],i)=>{
    const wrap=document.querySelector('.work[data-w="'+k+'"] .wrap'); if(!wrap) return;
    const nav=el("div","stepnav");
    if(i>0){ const b=el("button","btn","\u2190 Back: "+steps[i-1][1]); b.onclick=()=>gotoTab(steps[i-1][0]); nav.append(b); }
    if(i<steps.length-1){ const n=el("button","btn p next","Next: "+steps[i+1][1]+" \u2192"); n.onclick=()=>gotoTab(steps[i+1][0]); nav.append(n); }
    else { const n=el("button","btn p next","Preview & PDF"); n.onclick=()=>$("#btnPdf").click(); nav.append(n); }
    wrap.append(nav);
  });
})();

/* ── the steps show what is done, and Finish says what is missing ─────── */
function paintSteps(){
  const done={ proposal:!!(doc.meta.client||"").trim(), itinerary:doc.days.length>0,
               rates:(doc.tiers||[]).some(t=>(t.b||"").trim()), included:(doc.included||[]).some(Boolean) };
  $$(".tab").forEach(b=>b.classList.toggle("done", !!done[b.dataset.t]));
  const sc=$("#sessCard");
  if(sc) sc.style.display = (tripType()==="mice" || (doc.sessions||[]).some(x=>x.a||x.b)) ? "" : "none";
}
function renderChecklist(){
  const host=$("#checkList"); if(!host) return;
  const m=doc.meta, n=doc.days.length;
  const untitled=doc.days.map((d,i)=>(d.title||"").trim()?"":(d.label||("Day "+(i+1)))).filter(Boolean);
  const empty=doc.days.map((d,i)=>(d.items||[]).length?"":(d.label||("Day "+(i+1)))).filter(Boolean);
  const noHotel=doc.days.slice(0,-1).map((d,i)=>((d.hotel||"").trim()||guessHotel(d,i))?"":(d.label||("Day "+(i+1)))).filter(Boolean);
  const few=a=>a.slice(0,5).join(", ")+(a.length>5?" and "+(a.length-5)+" more":"");
  const rows=[
    [!!(m.client||"").trim(), "The client", m.client||"Not named yet", "proposal", '[data-m="client"]'],
    [!!(m.ref||"").trim(), "Our reference", m.ref||"None yet", "proposal", '[data-m="ref"]'],
    [!!m.startDate || !!(m.dates||"").trim(), "The dates", m.dates||"No first day yet \u2014 the dates are written from it", "proposal", '[data-m="startDate"]'],
    [!!(m.groupsize||"").trim(), "Group size", m.groupsize||"Not given", "proposal", '[data-m="groupsize"]'],
    [!!((m.team||[]).length || (m.cName||"").trim()), "The consultant", (m.team||[]).map(p=>p.name).join(", ")||m.cName||"Nobody on the last page yet", "proposal", "#teamPick"],
    [n>0, "The days", n ? n+" day"+(n===1?"":"s") : "No days yet", "itinerary", "#addDay"],
    [n>0 && !untitled.length, "Every day has a title", untitled.length ? "Missing on "+few(untitled) : "Yes", "itinerary", null],
    [n>0 && !empty.length, "Every day has something in it", empty.length ? "Nothing yet on "+few(empty) : "Yes", "itinerary", null],
    [n<2 || !noHotel.length, "A hotel for every night", noHotel.length ? "Not known for "+few(noHotel)+" \u2014 fill the day's Overnight box for the file sheet" : "Yes", "itinerary", null, true],
    [(doc.tiers||[]).some(t=>(t.b||"").trim()), "The price", ((doc.tiers||[]).find(t=>(t.b||"").trim())||{}).b||"No price yet", "rates", "#tierAdd"],
    [(doc.included||[]).some(Boolean), "What is included", (doc.included||[]).filter(Boolean).length+" lines", "included", "#incFromDays"],
  ];
  const missing=rows.filter(r=>!r[0] && !r[5]).length;
  $("#checkNote").textContent = missing ? missing+" thing"+(missing===1?"":"s")+" still to do" : "Everything is in";
  host.innerHTML="";
  rows.forEach(([ok,label,said,tab,sel,soft])=>{
    const r=el("div","chk "+(ok?"ok":(soft?"info":"no")));
    r.innerHTML='<span class="ic">'+(ok?"\u2713":(soft?"i":"!"))+'</span><span class="tx"><b>'+esc(label)+'</b><span>'+esc(said)+'</span></span>';
    if(!ok){ const go=el("button","btn sm","Go there");
      go.onclick=()=>{ gotoTab(tab); if(sel){ const x=$(sel); if(x){ x.scrollIntoView({block:"center"}); if(x.focus) x.focus(); } } };
      r.append(go); }
    host.append(r);
  });
  const kept=el("div","chk "+(Backend.on?"ok":"info"));
  kept.innerHTML='<span class="ic">'+(Backend.on?"\u2713":"i")+'</span><span class="tx"><b>'+
    (Backend.on?"Saved to JORIS":"Saved on this computer only")+'</b><span>'+
    (Backend.on?"It saves itself as you work, and every connected computer can open it."
               :"Connect to JORIS in Library and every job goes up there.")+'</span></span>';
  if(!Backend.on){ const go=el("button","btn sm","Connect"); go.onclick=()=>openGate(); kept.append(go); }
  host.append(kept);
  const lang=el("div","chk info");
  lang.innerHTML='<span class="ic">i</span><span class="tx"><b>Written in '+(T("lang")==="fr"?"French":"English")+
    '</b><span>The EN | FR switch at the top changes it, and offers to swap the library days too</span></span>';
  host.append(lang);
}

/* ── 14. the shared library ───────────────────────────────────────────
   Places, trips, areas, the day library and the team, kept in a Google
   Sheet by the Apps Script in apps-script/Code.gs, so every connected
   computer sees the same ones. backend.js holds the script's address with
   its last 15 characters left off. Each computer is asked for those 15 once,
   checks them against the script before keeping them, and remembers them.
   This computer's own copy stays underneath, so the studio still works with
   no connection at all.                                                  */
const TAIL_KEY="jor.studio.backendTail", HEAD_KEY="jor.studio.backendHead", NEEDS_BUILD=4;

function photoKey(src){
  const s=String(src); let h=2166136261; const step=Math.max(1, Math.floor(s.length/4000));
  for(let i=0;i<s.length;i+=step){ h^=s.charCodeAt(i); h=Math.imul(h,16777619); }
  return "ph-"+(h>>>0).toString(36)+"-"+s.length.toString(36);
}
function photoCachePut(p){
  return db().then(d=>new Promise(res=>{
    const t=d.transaction("photos","readwrite"); t.objectStore("photos").put(p); t.oncomplete=res; t.onerror=res;
  })).catch(()=>{});
}
function photoCacheGet(ids){
  return db().then(d=>Promise.all(ids.map(id=>new Promise(res=>{
    const r=d.transaction("photos").objectStore("photos").get(id);
    r.onsuccess=()=>res(r.result||null); r.onerror=()=>res(null);
  })))).then(a=>a.filter(Boolean)).catch(()=>[]);
}
async function withTripDoc(t, fn){
  if(t.doc) return fn(t);
  if(!Backend.on){ toast("That trip is kept in the shared library. Connect to open it."); return; }
  toast("Bringing in \u201c"+t.name+"\u201d…");
  try{
    const r=await Backend.call("getTrip",{id:t.id});
    t.doc=packDoc(await Backend.fullJob(unpackDoc(r.trip.doc))); t.synced=true; await dbPutLocal("trips",t);
    fn(t);
  }catch(e){ toast("Could not bring that trip in: "+e.message); }
}

const Backend={
  /* the address comes from backend.js if someone has filled it in there, and
     otherwise from this computer, where Connect keeps it                  */
  get head(){ if(window.JORIS_STUDIO) return "joris:"; const b=String((window.JOR_BACKEND||{}).head||"").trim(); if(b) return b;
              try{ return localStorage.getItem(HEAD_KEY)||""; }catch(e){ return ""; } },
  set head(v){ try{ if(v) localStorage.setItem(HEAD_KEY,v); else localStorage.removeItem(HEAD_KEY); }catch(e){} },
  status:"unset", message:"", removalSet:false, build:0, lastSync:0, pw:"", pwTimer:0,
  serverLocIds:new Set(), tried:new Set(), personTimers:{}, remotePhotos:[],
  get tail(){ if(window.JORIS_STUDIO) return "joris"; try{ return localStorage.getItem(TAIL_KEY)||""; }catch(e){ return ""; } },
  set tail(v){ try{ if(v) localStorage.setItem(TAIL_KEY,v); else localStorage.removeItem(TAIL_KEY); }catch(e){} },
  get on(){ return this.status==="on"; },
  url(t){ const x=String(t===undefined?this.tail:t).trim(); return (this.head && x) ? this.head+x+"/exec" : ""; },
  async raw(action, payload, url){
    if(window.JORIS_STUDIO) return window.JORIS_STUDIO.rpc(action, payload);
    /* sent as plain text: a JSON content type makes the browser ask first,
       and Apps Script cannot answer that question */
    const res=await fetch(url||this.url(), { method:"POST", headers:{"Content-Type":"text/plain;charset=utf-8"},
      body:JSON.stringify({action:action, payload:payload||{}}) });
    if(!res.ok) throw new Error("the shared library answered "+res.status);
    let j; try{ j=await res.json(); }catch(e){ throw new Error("the shared library sent back something unreadable"); }
    if(!j.ok) throw new Error(j.error||"the shared library refused that");
    return j.data;
  },
  call(action, payload){ return this.raw(action, payload); },
  setStatus(s, msg){ this.status=s; this.message=msg||""; paintShare(); },
  /* a password that has just been checked, kept briefly so the removal that
     follows can send it; never written anywhere                            */
  holdPassword(v){ this.pw=v; clearTimeout(this.pwTimer); this.pwTimer=setTimeout(()=>{ this.pw=""; }, 90000); },

  start(){
    if(!this.head){ this.setStatus("unset"); return; }
    if(!this.tail){
      let skip=false; try{ skip=sessionStorage.getItem("jor.studio.offline")==="1"; }catch(e){}
      if(skip) this.setStatus("skipped"); else { this.setStatus("needs"); openGate(); }
      return;
    }
    this.sync();
  },

  async sync(){
    if(!this.head || !this.tail) return;
    this.setStatus("syncing");
    let d;
    try{
      const p=await this.call("ping"); this.build=Number(p.build||0);
      d=await this.call("pull");
    }catch(e){ this.setStatus("offline", e.message); return; }
    this.removalSet=!!d.removalSet;
    try{
      (d.areas||[]).forEach(a=>{ PLACES_AT["_"+a.name]=[Number(a.lon), Number(a.lat)]; });
      const dl=document.getElementById("areaList"); if(dl) dl.innerHTML="";
      this.serverLocIds=new Set((d.locations||[]).map(l=>l.id));
      (d.locations||[]).filter(l=>l.kind!=="place").forEach(l=>{
        const t={ id:l.id, lang:l.lang||"en", region:l.county||l.area||"", place:l.area||"", cat:l.category||"",
                  title:l.title||"", time:l.time||"", link:l.link||"", text:l.text||"", highlights:[],
                  photos:l.photoIds||[], copies:Number(l.copies||0)||undefined, source:l.source||"", shared:true };
        const at=TMPL.findIndex(x=>x.id===t.id);
        if(at>=0) TMPL[at]=t; else TMPL.push(t);
      });
      await this.mergePlaces((d.locations||[]).filter(l=>l.kind==="place"));
      await this.mergeTrips(d.trips||[]);
      await this.mergeTeam(d.team||[]);
      this.mergeExtras(d.extras||[]);
      try{ this.remotePhotos=((await this.call("photoIndex")).photos||[]).filter(p=>p.id); }catch(e){}
    }catch(e){ this.setStatus("offline", e.message); return; }
    this.lastSync=Date.now();
    this.setStatus("on");
    loadLibrary(); renderDays(); renderTeam();
    if(window.JORIS_STUDIO) setTimeout(()=>window.JORIS_STUDIO.synced(), 400);
  },

  async mergePlaces(rows){
    const local=await dbAll("places"), ids=new Set(rows.map(r=>r.id)), byId=new Map(local.map(p=>[p.id,p]));
    for(const p of local){
      if(ids.has(p.id)) continue;
      if(p.synced) await dbDelLocal("places",p.id);        /* removed on another computer */
      else await this.pushPlace(p);                         /* made here before connecting */
    }
    for(const r of rows){
      const have=byId.get(r.id);
      if(have && have.updatedAt===r.updatedAt) continue;
      await dbPutLocal("places",{ id:r.id, title:r.title||"", place:r.area||"", cat:r.category||"", time:r.time||"",
        text:r.text||"", link:r.link||"", highlights:[], photos:await this.photoObjs(r.photoIds), user:true,
        synced:true, updatedAt:r.updatedAt });
    }
  },
  async mergeTrips(rows){
    const local=await dbAll("trips"), ids=new Set(rows.map(r=>r.id)), byId=new Map(local.map(t=>[t.id,t]));
    for(const t of local){
      if(ids.has(t.id)) continue;
      if(t.synced) await dbDelLocal("trips",t.id);
      else if(t.doc) await this.pushTrip(t);
    }
    for(const r of rows){
      const have=byId.get(r.id);
      if(have && have.doc && !have.synced && Number(have.saved)>Number(r.savedAt||0)){
        await this.pushTrip(have).catch(()=>{}); continue;        /* ours is newer: it goes up */
      }
      if(have && have.doc && String(have.saved)===String(r.savedAt)){
        if(have.name!==r.name){ have.name=r.name; await dbPutLocal("trips",have); }
        continue;
      }
      await dbPutLocal("trips",{ id:r.id, name:r.name||"Trip", saved:Number(r.savedAt)||Date.now(), days:r.dates||"",
        destination:r.destination||"", dayCount:Number(r.dayCount||0), doc:null, synced:true });
    }
  },
  /* the optional extras: the sheet's wording wins, anything written here
     before connecting goes up, and one removed anywhere goes from them all */
  mergeExtras(rows){
    const parse=v=>{ if(!v) return null; if(typeof v==="object") return v;
                     try{ return JSON.parse(v); }catch(e){ return null; } };
    const seen=new Set();
    (rows||[]).forEach(r=>{
      seen.add(r.id);
      const at=EXTRAS.findIndex(e=>e.id===r.id);
      if(r.deleted){ if(at>=0) EXTRAS.splice(at,1); forgetLocalExtra(r.id); dropExtra(r.id); return; }
      const x={ id:r.id, cat:r.cat||"other", place:r.area||"", county:r.county||"", copies:Number(r.copies||0),
                free:!!r.free, en:parse(r.en), fr:parse(r.fr), shared:true, synced:true };
      if(!x.en && !x.fr) return;
      if(at>=0) EXTRAS[at]=x; else EXTRAS.push(x);
      if(localExtras().some(e=>e.id===x.id)) saveLocalExtra(x);
    });
    localExtras().filter(e=>!e.synced && !seen.has(e.id)).forEach(e=>this.pushExtra(e));
  },
  pushExtra(x){
    if(!this.on){ saveLocalExtra(x); return Promise.resolve(); }
    return this.call("putExtra",{extra:{ id:x.id, cat:x.cat||"", area:x.place||"", county:x.county||"",
        copies:x.copies||0, free:!!x.free,
        en:x.en?JSON.stringify(x.en):"", fr:x.fr?JSON.stringify(x.fr):"" }})
      .then(()=>{ x.synced=true; saveLocalExtra(x); })
      .catch(e=>{ saveLocalExtra(x);
        toast("Kept on this computer, but the shared library did not take it: "+e.message); });
  },
  async deleteExtra(x){
    const at=EXTRAS.findIndex(e=>e.id===x.id); if(at>=0) EXTRAS.splice(at,1);
    forgetLocalExtra(x.id); dropExtra(x.id);
    if(!this.on) return;
    try{
      await this.pushExtra(Object.assign({},x));     /* so the sheet has a row to mark */
      await this.call("deleteExtra",{id:x.id, password:this.pw});
    }catch(e){ toast("Removed here, but the shared library did not remove it: "+e.message); }
  },
  async mergeTeam(rows){
    const local=savedTeam(), ids=new Set(rows.map(r=>r.id)), pushed=[];
    for(const p of local){ if(!ids.has(p.id) && !p.synced){ await this.pushPerson(p); pushed.push(Object.assign({},p,{synced:true})); } }
    await this.ensurePhotos(rows.map(r=>r.photoId).filter(Boolean));
    const next=rows.map(r=>({ id:r.id, name:r.name||"", role:r.role||"", email:r.email||"", phone:r.phone||"",
      photo:(photoById(r.photoId)||{}).src||"", synced:true })).concat(pushed);
    try{ localStorage.setItem(TEAM_KEY, JSON.stringify(next)); }catch(e){}
  },

  async pushPhotos(photos, area){
    const list=(photos||[]).filter(p=>p && p.src).map(p=>({ id:p.id||photoKey(p.src), name:p.name||"", src:p.src }));
    if(!list.length) return [];
    const have=new Set((await this.call("hasPhotos",{ids:list.map(p=>p.id)})).have||[]);
    for(const p of list){
      if(have.has(p.id)) continue;
      await this.call("putPhoto",{photo:{ id:p.id, name:p.name, area:area||"", data:p.src }});
      have.add(p.id);
    }
    return list.map(p=>p.id);
  },
  async pushPlace(p){
    const photoIds=await this.pushPhotos(p.photos, p.place);
    await this.call("putLocation",{location:{ id:p.id, kind:"place", lang:T("lang"), area:p.place||"",
      category:p.cat||"", title:p.title||"", time:p.time||"", link:p.link||"", text:p.text||"", photoIds:photoIds }});
    p.synced=true; await dbPutLocal("places",p);
  },
  async pushTrip(t){
    const light=await this.lightJob(t.doc);
    await this.call("putTrip",{trip:{ id:t.id, name:t.name, days:t.days, destination:t.destination, saved:t.saved, doc:light }});
    t.synced=true; await dbPutLocal("trips",t);
  },
  /* the job with every photograph swapped for its name in the photo library */
  async lightJob(packed){
    const d=unpackDoc(JSON.parse(JSON.stringify(packed||{})));
    const send=[];
    (d.days||[]).forEach(day=>(day.items||[]).forEach(it=>(it.photos||[]).forEach(p=>{
      if(typeof p.src!=="string" || p.src.slice(0,5)!=="data:") return;
      p.id=p.id||photoKey(p.src); send.push({ id:p.id, src:p.src, name:p.name||"" }); p.src="#"+p.id;
    })));
    ((d.meta||{}).team||[]).forEach(x=>{
      if(typeof x.photo!=="string" || x.photo.slice(0,5)!=="data:") return;
      const id="team-"+x.id; send.push({ id:id, src:x.photo, name:x.name||"" }); x.photo="#"+id;
    });
    const seen=new Set(), uniq=send.filter(p=>!seen.has(p.id) && seen.add(p.id));
    for(let i=0;i<uniq.length;i+=40) await this.pushPhotos(uniq.slice(i,i+40), "");
    return d;
  },
  /* and back again when a job comes down from JORIS */
  async fullJob(d){
    const ids=[];
    (d.days||[]).forEach(day=>(day.items||[]).forEach(it=>(it.photos||[]).forEach(p=>{
      if(typeof p.src==="string" && p.src[0]==="#") ids.push(p.src.slice(1)); })));
    ((d.meta||{}).team||[]).forEach(x=>{ if(typeof x.photo==="string" && x.photo[0]==="#") ids.push(x.photo.slice(1)); });
    await this.ensurePhotos(ids);
    const src=id=>(photoById(id)||{}).src||"";
    (d.days||[]).forEach(day=>(day.items||[]).forEach(it=>{
      it.photos=(it.photos||[]).map(p=>(typeof p.src==="string" && p.src[0]==="#") ? Object.assign(p,{src:src(p.src.slice(1))}) : p)
        .filter(p=>p.src);
    }));
    ((d.meta||{}).team||[]).forEach(x=>{ if(typeof x.photo==="string" && x.photo[0]==="#") x.photo=src(x.photo.slice(1)); });
    return d;
  },
  async pushPerson(p){
    const ids=p.photo ? await this.pushPhotos([{ id:"team-"+p.id, src:p.photo, name:p.name }], "") : [];
    await this.call("putPerson",{person:{ id:p.id, name:p.name, role:p.role||"", email:p.email||"", phone:p.phone||"", photoId:ids[0]||"" }});
    try{ localStorage.setItem(TEAM_KEY, JSON.stringify(savedTeam().map(x=>x.id===p.id ? Object.assign(x,{synced:true}) : x))); }catch(e){}
  },
  queuePerson(p){
    if(!this.on || !(p.name||"").trim()) return;
    clearTimeout(this.personTimers[p.id]);
    this.personTimers[p.id]=setTimeout(()=>{
      const cur=savedTeam().find(x=>x.id===p.id)||p;
      this.pushPerson(cur).catch(e=>toast("Kept on this computer, but the shared library did not take it: "+e.message));
    }, 1200);
  },

  async ensurePhotos(ids){
    const want=[...new Set((ids||[]).filter(id=>id && !photoById(id)))];
    if(!want.length) return;
    (await photoCacheGet(want)).forEach(p=>{ if(!photoById(p.id)) PHOTOS.push(p); });
    const still=want.filter(id=>!photoById(id) && !(this.tried.has(id) && !this.remotePhotos.some(r=>r.id===id)));
    /* also while the library is being brought in: that is when people's and
       places' photographs are first needed */
    if(!still.length || !(this.on || this.status==="syncing")) return;
    still.forEach(id=>this.tried.add(id));
    for(let i=0;i<still.length;i+=20){
      const r=await this.call("photos",{ids:still.slice(i,i+20)});
      (r.photos||[]).forEach(p=>{ const o={ id:p.id, name:p.name||"", place:p.area||"", src:p.src };
        if(!photoById(o.id)) PHOTOS.push(o); photoCachePut(o); });
    }
  },
  async photoObjs(ids){
    await this.ensurePhotos(ids);
    return (ids||[]).map(id=>photoById(id)).filter(Boolean).map(p=>({ id:p.id, src:p.src, name:p.name||"" }));
  },

  mirrorPut(store, val){
    const job = store==="trips"
      ? (val.doc ? this.pushTrip(val) : this.call("renameTrip",{ id:val.id, name:val.name }))
      : this.pushPlace(val);
    return job.catch(e=>{ val.synced=false; dbPutLocal(store,val);
      toast("Kept on this computer, but the shared library did not take it: "+e.message); });
  },
  mirrorDel(store, id){
    return this.call(store==="trips" ? "deleteTrip" : "deleteLocation", { id:id, password:this.pw })
      .catch(e=>toast("Removed here, but the shared library did not remove it: "+e.message));
  },

  /* once, to fill the sheet: the areas from templates.js and the day library,
     with their photographs. Anything already in the sheet is left alone, so
     edits made there are never overwritten.                               */
  async seed(){
    if(!this.on) return;
    if(!confirm("Send everything to JORIS?\n\n"+
                "The map areas, the day library, the extras and their photographs, and every job and place kept on this computer.\n\n"+
                "Anything already on JORIS is left as it is. It can take a few minutes; keep the studio open until it says it is done.")) return;
    const say=t=>{ const m=$("#shareMsg"); if(m) m.textContent=t; };
    const btn=$("#shareSeed"); if(btn) btn.disabled=true;
    try{
      const areas=Object.keys(PLACES_AT).filter(k=>k[0]==="_")
        .map(k=>({ name:k.slice(1), lon:PLACES_AT[k][0], lat:PLACES_AT[k][1], county:"" }));
      say("Sending "+areas.length+" areas…");
      const a=await this.call("seedAreas",{areas:areas});
      await new Promise(r=>loadArchive(r));
      const list=TMPL.filter(t=>!t.shared && !this.serverLocIds.has(t.id));
      const ids=[...new Set(list.flatMap(t=>t.photos||[]))];
      const have=new Set();
      for(let i=0;i<ids.length;i+=100)
        ((await this.call("hasPhotos",{ids:ids.slice(i,i+100)})).have||[]).forEach(x=>have.add(x));
      const todo=ids.filter(id=>!have.has(id) && photoById(id));
      for(let i=0;i<todo.length;i++){
        const p=photoById(todo[i]);
        say("Sending photographs: "+(i+1)+" of "+todo.length+"…");
        await this.call("putPhoto",{photo:{ id:p.id, name:p.name||"", area:p.place||"", data:p.src }});
      }
      for(let i=0;i<list.length;i+=15){
        say("Sending the day library: "+Math.min(i+15,list.length)+" of "+list.length+"…");
        await this.call("putLocations",{locations:list.slice(i,i+15).map(t=>({ id:t.id, kind:t.copies?"day":"template",
          lang:t.lang||"en", county:t.region||"", area:t.place||"", category:t.cat||"", title:t.title||"", time:t.time||"",
          link:t.link||"", text:t.text||"", photoIds:t.photos||[], copies:t.copies||"", source:t.source||"" }))});
      }
      const xs=EXTRAS.filter(x=>!x.shared);
      for(let i=0;i<xs.length;i+=25){
        say("Sending the extras: "+Math.min(i+25,xs.length)+" of "+xs.length+"…");
        await this.call("putExtras",{extras:xs.slice(i,i+25).map(x=>({ id:x.id, cat:x.cat||"", area:x.place||"",
          county:x.county||"", copies:x.copies||0, free:!!x.free,
          en:x.en?JSON.stringify(x.en):"", fr:x.fr?JSON.stringify(x.fr):"" }))});
      }
      toast("Sent "+a.added+" new areas, "+todo.length+" photographs, "+list.length+" library entries and "+
            xs.length+" extras");
      await this.sync();
    }catch(e){ say("Stopped: "+e.message+". Press the button again to carry on; nothing already sent is sent again."); }
    finally{ if(btn) btn.disabled=false; }
  }
};

function paintShare(){
  const st=$("#shareState"), msg=$("#shareMsg"); if(!st) return;
  const Bk=Backend;
  const words={ unset:"Not connected", needs:"Not connected", skipped:"Working offline", syncing:"Bringing it in…",
                on:"Connected", offline:"Could not reach it" };
  st.textContent=words[Bk.status]||Bk.status;
  st.classList.toggle("on", Bk.status==="on");
  let m="";
  if(Bk.status==="unset"||Bk.status==="needs"||Bk.status==="skipped")
    m="Not connected to JORIS yet: jobs, places and photographs are kept on this computer only. "+
      "Press Connect and paste the JOR library address (it ends in /exec). What was kept here goes up to JORIS then.";
  else if(Bk.status==="syncing") m="Bringing in the shared library…";
  else if(Bk.status==="on") m="Connected to JORIS. Every job saves itself there, and every connected computer sees the same jobs, places, extras, photographs and team."+
    (Bk.lastSync?" Brought in at "+new Date(Bk.lastSync).toLocaleTimeString("en-IE",{hour:"2-digit",minute:"2-digit"})+".":"")+
    (Bk.build<NEEDS_BUILD?" The Apps Script is an older version than this studio: in Apps Script, Deploy › Manage deployments › edit › New version.":"");
  else if(Bk.status==="offline") m="Could not reach the shared library ("+Bk.message+"). Working from this computer's copy; Sync now tries again.";
  msg.textContent=m;
  $("#shareConnect").hidden=!!(Bk.head && Bk.tail);
  $("#shareSync").hidden=!(Bk.head && Bk.tail);
  $("#shareSeed").hidden=Bk.status!=="on";
  $("#sharePhotos").hidden=Bk.status!=="on";
  $("#shareForget").hidden=!(Bk.head && Bk.tail);
  paintSaveState();
}
function openGate(){
  const g=$("#gate"); if(!g) return;
  if(MARKS.icon) $("#gateLogo").src=MARKS.icon;
  $("#gateErr").textContent=""; $("#gateIn").value="";
  g.hidden=false; setTimeout(()=>$("#gateIn").focus(), 60);
}
$("#gateGo").onclick=async()=>{
  let t=$("#gateIn").value.replace(/\s+/g,"");
  const err=$("#gateErr");
  /* the whole address, as Google gives it: keep everything */
  const whole=/^(https?:\/\/\S+?)([A-Za-z0-9_-]{15})\/exec\b/.exec(t);
  let head=Backend.head;
  if(whole){ head=whole[1]; t=whole[2]; }
  else if(!head){ err.textContent="Paste the whole address: it starts with https:// and ends with /exec."; return; }
  else if(t.length!==15 || !/^[A-Za-z0-9_-]{15}$/.test(t)){
    err.textContent="Paste the whole address, the one that ends with /exec, or the 15 characters just before /exec."; return; }
  const b=$("#gateGo"); b.disabled=true; b.textContent="Checking…"; err.textContent="";
  try{
    const p=await Backend.raw("ping",{},head+t+"/exec");
    if(!p || p.service!=="jor-studio") throw new Error("not the JOR script");
    if(!String((window.JOR_BACKEND||{}).head||"").trim()) Backend.head=head;
    Backend.tail=t; $("#gate").hidden=true;
    toast("Connected. This computer will remember it.");
    Backend.sync();
  }catch(e){
    err.textContent="That address did not answer as the JOR library. Copy it again from Dave's message, the whole of it, and paste it here.";
  }finally{ b.disabled=false; b.textContent="Connect"; }
};
$("#gateIn").onkeydown=e=>{ if(e.key==="Enter"){ e.preventDefault(); $("#gateGo").click(); } };
$("#gateSkip").onclick=()=>{
  try{ sessionStorage.setItem("jor.studio.offline","1"); }catch(e){}
  $("#gate").hidden=true; Backend.setStatus("skipped");
};
$("#shareConnect").onclick=()=>openGate();
$("#shareSync").onclick=()=>Backend.sync();
$("#shareSeed").onclick=()=>Backend.seed();
/* The JOR Photos folder (or any folder of photographs) goes up from here.
   manifest.csv, where there is one, says what each photograph is of;
   otherwise the folder it sits in does: JOR Photos/Kerry/Dingle/x.jpg is
   Dingle. Photographs already on JORIS are left alone, so pressing it again
   after a stop carries on where it stopped.                              */
$("#sharePhotos").onclick=()=>{
  if(!Backend.on){ toast("Connect to JORIS first"); return; }
  const f=$("#photoFolder"); f.value="";
  f.onchange=()=>sendPhotoFolder(Array.from(f.files||[]));
  f.click();
};
function parseCsv(text){
  const rows=[]; let row=[], cell="", q=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(q){ if(c==='"'){ if(text[i+1]==='"'){ cell+='"'; i++; } else q=false; } else cell+=c; }
    else if(c==='"') q=true;
    else if(c===','){ row.push(cell); cell=""; }
    else if(c==='\n'||c==='\r'){ if(c==='\r'&&text[i+1]==='\n') i++; row.push(cell); rows.push(row); row=[]; cell=""; }
    else cell+=c;
  }
  if(cell||row.length){ row.push(cell); rows.push(row); }
  return rows;
}
function readText(file){ return new Promise((res,rej)=>{ const r=new FileReader(); r.onload=()=>res(String(r.result||"")); r.onerror=rej; r.readAsText(file); }); }
/* a file that is not really a picture never holds the queue up */
function shrinkP(file){ return Promise.race([new Promise(res=>shrink(file,1600,res)),
                                             new Promise(res=>setTimeout(()=>res(null),15000))]); }
async function sendPhotoFolder(files){
  const say=t=>{ const m=$("#shareMsg"); if(m) m.textContent=t; };
  const imgs=files.filter(f=>/\.(jpe?g|png|webp)$/i.test(f.name));
  if(!imgs.length){ toast("There are no photographs in that folder."); return; }
  const info={};
  const man=files.find(f=>/(^|\/)manifest\.csv$/i.test(f.webkitRelativePath||f.name));
  if(man){
    const rows=parseCsv((await readText(man)).replace(/^\ufeff/,"")), head=(rows[0]||[]).map(h=>h.trim().toLowerCase());
    const at=k=>head.indexOf(k);
    rows.slice(1).forEach(r=>{ const id=r[at("id")]; if(!id) return;
      info[id]={ places:(r[at("places")]||r[at("place")]||"").trim(), caption:(r[at("caption")]||"").trim() }; });
  }
  const idOf=f=>f.name.replace(/\.[^.]+$/,"").replace(/[^A-Za-z0-9_-]+/g,"-").slice(0,80);
  const placeOf=f=>{ const parts=(f.webkitRelativePath||"").split("/"); return parts.length>2 ? parts[parts.length-2] : ""; };
  say("Looking at what is on JORIS already\u2026");
  const have=new Set();
  const ids=imgs.map(idOf);
  for(let i=0;i<ids.length;i+=100)
    ((await Backend.call("hasPhotos",{ids:ids.slice(i,i+100)})).have||[]).forEach(x=>have.add(x));
  const todo=imgs.filter(f=>!have.has(idOf(f)));
  if(!todo.length){ say("Every photograph in that folder is on JORIS already."); toast("Nothing new to send"); return; }
  if(!confirm("Send "+todo.length+" photograph"+(todo.length===1?"":"s")+" to JORIS?"+
      (have.size?"\n\n"+have.size+" from this folder are there already and are left alone.":"")+
      "\n\nIt takes about a minute for every 60. Keep the studio open until it says it is done.")) return;
  const btn=$("#sharePhotos"); btn.disabled=true;
  let sent=0;
  try{
    for(const f of todo){
      const id=idOf(f), m=info[id]||{};
      const places=(m.places||placeOf(f)||"Ireland").split(/\s*;\s*/).filter(Boolean);
      const data=await shrinkP(f);
      if(!data) continue;
      await Backend.call("putPhoto",{photo:{ id:id, name:m.caption||places[0]||id, area:places.join("; "), data:data }});
      saveTag(id, places, m.caption||"");
      sent++;
      if(sent%5===0 || sent===todo.length) say("Sending photographs: "+sent+" of "+todo.length+"\u2026");
    }
    say("Done: "+sent+" photograph"+(sent===1?"":"s")+" are on JORIS, filed by place. Every connected computer can pick them now.");
    toast("Photographs sent to JORIS");
    try{ Backend.remotePhotos=((await Backend.call("photoIndex")).photos||[]).filter(p=>p.id); }catch(e){}
  }catch(e){
    say("Stopped after "+sent+" of "+todo.length+": "+e.message+". Press Send a folder of photographs again and pick the same folder; it carries on where it stopped.");
  }finally{ btn.disabled=false; }
}
$("#shareForget").onclick=()=>{
  if(!confirm("Forget the 15 characters on this computer?\n\nThe shared library stays as it is. This computer goes back to its own copy until it is connected again.")) return;
  Backend.tail=""; Backend.head=""; Backend.setStatus("unset"); toast("This computer is no longer connected");
};

/* ── 13. boot ───────────────────────────────────────────────────────── */
function renderAll(){ renderTeam();
  bindMeta(); renderCover(); renderGlance(); renderDays(); fillPinPresets(); renderPins();
  /* roads are on by default, so a proposal that arrives without a road line
     and has somewhere to drive between asks for one                        */
  if(doc.design.roads==="1" && expandLoops(doc.pins||[]).length>1 && !doc.routeGeom) roadsSoon();
  renderTiers(); renderLines(); renderSess(); renderInc(); renderOpt(); renderLinks();
  renderExtrasLib();     /* the extras are listed in the proposal's language */
  paintTripNote();
}
/* A small hook for the browser console, handy when you want to script
   something later:  JORStudio.doc            the whole proposal object
                     JORStudio.website()      the exported site as an HTML string
                     JORStudio.build()        rebuild the paginated document   */
window.JORStudio = { get doc(){ return doc; }, website:siteHtml, build:buildDocument, save:save };

if(MARKS.logo) $("#tbLogo").src=MARKS.logo;
if(MARKS.icon){ const f=document.createElement("link");
  f.rel="icon"; f.type="image/png"; f.href=MARKS.icon; document.head.appendChild(f); }
if(!load()) doc=sampleDoc();
doc.days.forEach(d=>openDays.add(d.id));   /* everything open — what you see is what prints */
renderAll();
jobSigKept=jobSig();                       /* the job as it was left: opening the studio is not a change */
if(doc.meta._tripId) jobState={ where:"here", at:0 };
save();
loadLibrary();
if(window.JORIS_STUDIO) window.JORIS_STUDIO.hook({ doc:()=>doc, trips:()=>myTrips, toast:toast, flushJob:flushJob, withTripDoc:withTripDoc, useTrip:useTrip, openNew:openNew, film:v=>{ FILM=v; }, status:()=>Backend.status, message:()=>Backend.message });
Backend.start();

})();
