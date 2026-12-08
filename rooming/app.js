/* ══════════════════════════════════════════════════════════════════════════
   CORE — no DOM in here, so it can be unit-tested outside the browser.
   ══════════════════════════════════════════════════════════════════════════ */
//===CORE-START===
(function(root){
'use strict';

/* ── 1. ZIP (read + write, store-only writer) ───────────────────────────── */
var CRC_TABLE=(function(){var t=new Int32Array(256);for(var n=0;n<256;n++){var c=n;
  for(var k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[n]=c;}return t;})();
function crc32(buf){var c=-1;for(var i=0;i<buf.length;i++)c=CRC_TABLE[(c^buf[i])&0xFF]^(c>>>8);return (c^-1)>>>0;}

async function inflateRaw(bytes){
  if(typeof DecompressionStream==='undefined') throw new Error('This browser cannot unzip .xlsx files (needs a current Chrome or Edge).');
  var ds=new DecompressionStream('deflate-raw');
  var stream=new Blob([bytes]).stream().pipeThrough(ds);
  var ab=await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

// Reads a zip into { name: Uint8Array }. Central-directory driven, so it copes
// with the streaming local headers Excel sometimes writes.
async function unzip(arrayBuffer){
  var b=new Uint8Array(arrayBuffer), dv=new DataView(arrayBuffer);
  var eocd=-1;
  for(var i=b.length-22;i>=0 && i>b.length-66000;i--){ if(dv.getUint32(i,true)===0x06054b50){eocd=i;break;} }
  if(eocd<0) throw new Error('Not a valid .xlsx file (no zip directory found).');
  var count=dv.getUint16(eocd+10,true), cdOff=dv.getUint32(eocd+16,true);
  var out={}, p=cdOff;
  for(var n=0;n<count;n++){
    if(dv.getUint32(p,true)!==0x02014b50) break;
    var method=dv.getUint16(p+10,true), csize=dv.getUint32(p+20,true);
    var nameLen=dv.getUint16(p+28,true), extraLen=dv.getUint16(p+30,true), cmtLen=dv.getUint16(p+32,true);
    var lho=dv.getUint32(p+42,true);
    var name=new TextDecoder('utf-8').decode(b.subarray(p+46,p+46+nameLen));
    var lNameLen=dv.getUint16(lho+26,true), lExtraLen=dv.getUint16(lho+28,true);
    var dataStart=lho+30+lNameLen+lExtraLen;
    var raw=b.subarray(dataStart,dataStart+csize);
    out[name]=method===0?raw:await inflateRaw(raw);
    p+=46+nameLen+extraLen+cmtLen;
  }
  return out;
}

// Store-only zip writer — Word opens uncompressed packages without complaint.
function zipStore(files){
  var enc=new TextEncoder(), parts=[], central=[], offset=0;
  files.forEach(function(f){
    var nameB=enc.encode(f.name), data=typeof f.data==='string'?enc.encode(f.data):f.data;
    var crc=crc32(data);
    var lh=new Uint8Array(30+nameB.length), dv=new DataView(lh.buffer);
    dv.setUint32(0,0x04034b50,true); dv.setUint16(4,20,true); dv.setUint16(6,0x0800,true);
    dv.setUint16(8,0,true); dv.setUint16(10,0,true); dv.setUint16(12,0x21,true);
    dv.setUint32(14,crc,true); dv.setUint32(18,data.length,true); dv.setUint32(22,data.length,true);
    dv.setUint16(26,nameB.length,true); dv.setUint16(28,0,true);
    lh.set(nameB,30);
    parts.push(lh,data);
    var ch=new Uint8Array(46+nameB.length), cv=new DataView(ch.buffer);
    cv.setUint32(0,0x02014b50,true); cv.setUint16(4,20,true); cv.setUint16(6,20,true);
    cv.setUint16(8,0x0800,true); cv.setUint16(10,0,true); cv.setUint16(12,0,true); cv.setUint16(14,0x21,true);
    cv.setUint32(16,crc,true); cv.setUint32(20,data.length,true); cv.setUint32(24,data.length,true);
    cv.setUint16(28,nameB.length,true); cv.setUint32(42,offset,true);
    ch.set(nameB,46);
    central.push(ch);
    offset+=lh.length+data.length;
  });
  var cdSize=central.reduce(function(a,c){return a+c.length;},0);
  var eocd=new Uint8Array(22), ev=new DataView(eocd.buffer);
  ev.setUint32(0,0x06054b50,true); ev.setUint16(8,files.length,true); ev.setUint16(10,files.length,true);
  ev.setUint32(12,cdSize,true); ev.setUint32(16,offset,true);
  var all=parts.concat(central,[eocd]);
  var total=all.reduce(function(a,c){return a+c.length;},0);
  var out=new Uint8Array(total), pos=0;
  all.forEach(function(c){out.set(c,pos);pos+=c.length;});
  return out;
}

/* ── 2. XLSX → grid ─────────────────────────────────────────────────────── */
var ENT={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'"};
function decodeXml(s){
  return s.replace(/&(amp|lt|gt|quot|apos|#x?[0-9A-Fa-f]+);/g,function(m){
    if(ENT[m])return ENT[m];
    var body=m.slice(2,-1);
    var code=body[0]==='x'||body[0]==='X'?parseInt(body.slice(1),16):parseInt(body,10);
    return isNaN(code)?m:String.fromCodePoint(code);
  });
}
function escXml(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function txt(bytes){
  var s=new TextDecoder('utf-8').decode(bytes);
  return s.charCodeAt(0)===0xFEFF?s.slice(1):s;
}
function colToNum(ref){var n=0;for(var i=0;i<ref.length;i++){var c=ref.charCodeAt(i);
  if(c<65||c>90)break;n=n*26+(c-64);}return n;}
function numToCol(n){var s='';while(n>0){var m=(n-1)%26;s=String.fromCharCode(65+m)+s;n=(n-m-1)/26;}return s;}

function parseSharedStrings(xml){
  var out=[];
  var re=/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g,m;
  while((m=re.exec(xml))){
    var inner=m[1]||'', s='', tre=/<t\b[^>]*>([\s\S]*?)<\/t>/g,t;
    while((t=tre.exec(inner))) s+=decodeXml(t[1]);
    out.push(s);
  }
  return out;
}
// Which cell styles are dates — enough to turn serial numbers back into dates.
function parseDateStyles(xml){
  if(!xml) return {};
  var custom={}, m, re=/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g;
  while((m=re.exec(xml))) custom[m[1]]=decodeXml(m[2]);
  var xfsBlock=/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  var map={};
  if(!xfsBlock) return map;
  var xre=/<xf\b([^>]*)\/?>/g, idx=0, x;
  while((x=xre.exec(xfsBlock[1]))){
    var idm=/numFmtId="(\d+)"/.exec(x[1]);
    var id=idm?idm[1]:'0';
    var builtin=(+id>=14&&+id<=22)||(+id>=45&&+id<=47);
    var code=custom[id]||'';
    var looksDate=/[dmyhs]/i.test(code)&&!/^\[/.test(code)&&/(y|d)/i.test(code);
    if(builtin||looksDate) map[idx]=true;
    idx++;
  }
  return map;
}
function serialToDate(n){
  if(!isFinite(n)||n<=0) return null;
  var ms=Math.round((n-25569)*86400000);
  var d=new Date(ms);
  return isNaN(d.getTime())?null:d;
}
function fmtDate(d){
  var p=function(x){return (x<10?'0':'')+x;};
  return p(d.getUTCDate())+'/'+p(d.getUTCMonth()+1)+'/'+d.getUTCFullYear();
}

function parseSheet(xml,shared,dateStyles){
  var cells={}, maxRow=0, maxCol=0, merges=[];
  var mre=/<mergeCell\b[^>]*ref="([^"]+)"/g,mm;
  while((mm=mre.exec(xml))){
    var pr=mm[1].split(':'), a=pr[0], b=pr[1]||pr[0];
    merges.push({r1:+(/\d+/.exec(a)[0]),c1:colToNum(a),r2:+(/\d+/.exec(b)[0]),c2:colToNum(b)});
  }
  var body=xml.indexOf('<sheetData')>=0?xml.slice(xml.indexOf('<sheetData')):xml;
  var cre=/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g,c;
  while((c=cre.exec(body))){
    var attrs=c[1], inner=c[2]||'';
    var rm=/r="([A-Z]+)(\d+)"/.exec(attrs);
    if(!rm) continue;
    var col=colToNum(rm[1]), row=+rm[2];
    var tm=/ t="([^"]+)"/.exec(attrs), type=tm?tm[1]:'n';
    var sm=/ s="(\d+)"/.exec(attrs), style=sm?+sm[1]:-1;
    var v=null;
    if(type==='inlineStr'){
      var s='',ire=/<t\b[^>]*>([\s\S]*?)<\/t>/g,it;
      while((it=ire.exec(inner))) s+=decodeXml(it[1]);
      v=s;
    } else {
      var vm=/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
      if(!vm) continue;
      var raw=decodeXml(vm[1]);
      if(type==='s') v=shared[+raw]!==undefined?shared[+raw]:'';
      else if(type==='b') v=raw==='1'?'TRUE':'FALSE';
      else if(type==='e') v='';
      else if(type==='str') v=raw;
      else {
        var num=parseFloat(raw);
        if(dateStyles[style]&&isFinite(num)&&num>1){ var d=serialToDate(num); v=d?fmtDate(d):raw; }
        else v=isFinite(num)?String(num):raw;
      }
    }
    v=String(v==null?'':v).replace(/ /g,' ').trim();
    if(v==='') continue;
    cells[row+':'+col]=v;
    if(row>maxRow)maxRow=row; if(col>maxCol)maxCol=col;
  }
  return {cells:cells,maxRow:maxRow,maxCol:maxCol,merges:merges};
}

async function readWorkbook(arrayBuffer){
  var files=await unzip(arrayBuffer);
  var pick=function(name){return files[name]?txt(files[name]):null;};
  var shared=pick('xl/sharedStrings.xml')?parseSharedStrings(pick('xl/sharedStrings.xml')):[];
  var dateStyles=parseDateStyles(pick('xl/styles.xml'));
  var wbXml=pick('xl/workbook.xml')||'';
  var relsXml=pick('xl/_rels/workbook.xml.rels')||'';
  var rels={},m,rre=/<Relationship\b[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"/g;
  while((m=rre.exec(relsXml))) rels[m[1]]=m[2].replace(/^\/?xl\//,'').replace(/^\//,'');
  var sheets=[], sre=/<sheet\b([^>]*)\/?>/g;
  while((m=sre.exec(wbXml))){
    var nm=/name="([^"]*)"/.exec(m[1]), rid=/r:id="([^"]*)"/.exec(m[1]);
    if(!nm) continue;
    var target=rid&&rels[rid[1]]?'xl/'+rels[rid[1]]:null;
    sheets.push({name:decodeXml(nm[1]),path:target});
  }
  if(!sheets.length) Object.keys(files).forEach(function(k){
    if(/^xl\/worksheets\/sheet\d+\.xml$/.test(k)) sheets.push({name:k,path:k});
  });
  var out=[];
  sheets.forEach(function(s){
    var xml=s.path&&files[s.path]?txt(files[s.path]):null;
    if(!xml) return;
    var g=parseSheet(xml,shared,dateStyles);
    g.name=s.name;
    g.get=function(r,c){return this.cells[r+':'+c]||'';};
    g.rowText=function(r){var a=[];for(var c=1;c<=this.maxCol;c++){var v=this.get(r,c);if(v)a.push(v);}return a.join(' | ');};
    out.push(g);
  });
  if(!out.length) throw new Error('No worksheets could be read from this file.');
  return out;
}

/* ── 3. Name and text helpers ───────────────────────────────────────────── */
var LOWER_PARTICLES=['de','du','des','del','della','di','da','van','von','der','den','le','la','les','of','y','e'];
function titleCase(s){
  if(!s) return '';
  return String(s).toLowerCase().split(/(\s+|-|')/).map(function(part,i){
    if(!/[a-zà-ÿ]/i.test(part)) return part;
    if(i>0&&LOWER_PARTICLES.indexOf(part)>=0) return part;
    return part.charAt(0).toUpperCase()+part.slice(1);
  }).join('');
}
function upperName(s){return String(s||'').trim().replace(/\s+/g,' ').toUpperCase();}
// "GAUDIN née CAILLON" → "GAUDIN": the hotel books under the married name.
function stripMaiden(s){
  return String(s||'').replace(/\s+(n[ée]e|ep\.?|[ée]pouse|geb\.?|born)(\s.*)?$/i,'').trim();
}
function firstNameOnly(s){
  var t=String(s||'').trim().replace(/\s+/g,' ');
  if(!t) return '';
  // Keep hyphenated and short compound French forenames whole (Marie-Laure, Jean Armand).
  var parts=t.split(' ');
  return titleCase(parts[0]);
}
function fullFirstName(s){return titleCase(String(s||'').trim().replace(/\s+/g,' '));}

var TITLE_MAP={'m':'Mr','m.':'Mr','mr':'Mr','mr.':'Mr','monsieur':'Mr','male':'Mr','homme':'Mr','h':'Mr','sir':'Mr',
  'mme':'Mrs','mme.':'Mrs','mrs':'Mrs','mrs.':'Mrs','madame':'Mrs','female':'Mrs','femme':'Mrs','f':'Mrs',
  'ms':'Ms','ms.':'Ms','mlle':'Ms','miss':'Ms','mademoiselle':'Ms','dr':'Dr','dr.':'Dr','docteur':'Dr','prof':'Prof'};
function normTitle(s){
  var k=String(s||'').trim().toLowerCase().replace(/[^a-zà-ÿ.]/g,'');
  return TITLE_MAP[k]||'';
}

var BOILERPLATE=[/^other\s*\(please explain/i,/^preference only/i,/^n\/?a$/i,/^none$/i,/^no$/i,/^-+$/,/^ok$/i,
  /^please explain/i,/^see below/i,/^nil$/i,/^0$/];
function meaningful(s){
  var t=String(s||'').trim();
  if(!t) return '';
  for(var i=0;i<BOILERPLATE.length;i++) if(BOILERPLATE[i].test(t)) return '';
  return t;
}
function joinNotes(){
  var seen=[], out=[];
  for(var i=0;i<arguments.length;i++){
    var v=meaningful(arguments[i]);
    if(!v) continue;
    var key=v.toLowerCase();
    if(seen.indexOf(key)>=0) continue;
    seen.push(key); out.push(v.replace(/\s+/g,' ').replace(/[;,]\s*$/,''));
  }
  return out.join('; ');
}

/* ── 4. Room type vocabulary ────────────────────────────────────────────── */
var TYPES=['Twin','Double','Single','Triple','Quadruple'];
var TYPE_ORDER={Twin:0,Double:1,Triple:2,Quadruple:3,Single:4};
var CAPACITY={Single:1,Double:2,Twin:2,Triple:3,Quadruple:4};
function normType(s,fallback){
  var t=String(s||'').toLowerCase();
  if(/twin|\btwn\b|2\s*beds|jumelle|lits s[ée]par/.test(t)) return 'Twin';
  if(/quad/.test(t)) return 'Quadruple';
  if(/tripl|\btpl\b|\btrp\b/.test(t)) return 'Triple';
  if(/doubl|dble|dbl|matrimonial|1\s*bed/.test(t)) return 'Double';
  if(/single|sgl|own room|individuelle|simple|solo/.test(t)) return 'Single';
  return fallback||'';
}

/* ── 5. Format detection ────────────────────────────────────────────────── */
function scanHeader(sheet,test,limit){
  var last=Math.min(sheet.maxRow,limit||30);
  for(var r=1;r<=last;r++){
    var cols={};
    for(var c=1;c<=sheet.maxCol;c++){var v=sheet.get(r,c);if(v)cols[c]=v;}
    if(test(cols,r)) return {row:r,cols:cols};
  }
  return null;
}
function findCol(cols,patterns){
  var keys=Object.keys(cols).map(Number).sort(function(a,b){return a-b;});
  for(var p=0;p<patterns.length;p++){
    for(var i=0;i<keys.length;i++){
      if(patterns[p].test(cols[keys[i]])) return keys[i];
    }
  }
  return 0;
}
function detect(sheet){
  var approach=scanHeader(sheet,function(cols){
    var all=Object.keys(cols).map(function(k){return cols[k];}).join(' | ').toLowerCase();
    return /passport last name|rooming preference/.test(all)&&/first name|full name/.test(all);
  });
  if(approach) return {profile:'approach',header:approach};

  var mondelios=scanHeader(sheet,function(cols){
    var vals=Object.keys(cols).map(function(k){return cols[k];});
    var all=vals.join(' | ').toLowerCase();
    var namers=vals.filter(function(v){return /nom\s*-\s*pr[ée]nom/i.test(v);}).length;
    return namers>=1&&/type\s*room|type de chambre/.test(all);
  });
  if(mondelios) return {profile:'mondelios',header:mondelios};

  var civ=scanHeader(sheet,function(cols){
    var all=Object.keys(cols).map(function(k){return cols[k];}).join(' | ').toLowerCase();
    return /civilit/.test(all)&&/pr[ée]nom/.test(all);
  });
  if(civ) return {profile:'civilite',header:civ};

  var generic=scanHeader(sheet,function(cols){
    var all=Object.keys(cols).map(function(k){return cols[k];}).join(' | ').toLowerCase();
    var hasName=/(last name|surname|nom|name)/.test(all);
    var hasType=/(room|chambre)/.test(all);
    return hasName&&hasType;
  });
  return {profile:'generic',header:generic};
}

/* The block above a sheet's table often carries the job: "GROUPE : ARMAM",
   "DESTINATION : DUBLIN/BELFAST", "DATES VOYAGE : 15/06 au 18/06/2027",
   "Dossier: 0126090017 - …". Whatever is found fills the reference and the
   tour line; nothing found leaves them for the filename guess. */
function sheetHeaderInfo(sheet,headerRow){
  var found={}, last=Math.min(headerRow?headerRow-1:15,30);
  var take=function(key,val){ val=String(val||'').trim(); if(val&&!found[key]) found[key]=val; };
  for(var r=1;r<=last;r++){
    for(var c=1;c<=sheet.maxCol;c++){
      var cell=sheet.get(r,c).trim();
      if(!cell) continue;
      var next='';
      for(var k=c+1;k<=Math.min(sheet.maxCol,c+4)&&!next;k++) next=sheet.get(r,k).trim();
      var lab=cell.replace(/\s*:\s*$/,'').toLowerCase();
      var inl=/^(dossier|groupe|group|destination)\s*:\s*(.+)$/i.exec(cell);
      if(inl){ take(inl[1].toLowerCase().replace('group','groupe').replace('groupee','groupe'),inl[2]); continue; }
      if(/^dossier$/.test(lab)) take('dossier',next);
      else if(/^(groupe|group)$/.test(lab)) take('groupe',next);
      else if(/^destination$/.test(lab)) take('destination',next);
      else if(/^dates?( (du )?voyage)?$/.test(lab)) take('dates',next);
      else if(/^du\s.+\sau\s.+\d{4}$/i.test(cell)) take('dates',cell);
    }
  }
  var ref=found.dossier?found.dossier.split(/\s+-\s+/)[0]:found.groupe||'';
  var dest=found.destination?titleCase(found.destination.replace(/\s*\/\s*/g,' / ')):'';
  return {ref:ref.trim(),subtitle:[dest,found.dates||''].filter(Boolean).join(' · ')};
}

/* ── 6. Parsers ─────────────────────────────────────────────────────────── */
function newRoom(type,src){return {type:type||'',src:src||'',occupants:[]};}
function newOcc(o){
  return {title:o.title||'',surname:o.surname||'',first:o.first||'',
    diet:o.diet||'',allergy:o.allergy||'',role:o.role||'',tel:o.tel||'',note:o.note||''};
}

function parseApproach(sheet,header){
  var cols=header.cols, hr=header.row;
  var cSur=findCol(cols,[/passport last name/i,/last name/i,/surname/i]);
  var cFir=findCol(cols,[/passport first name/i,/first name/i]);
  var cFull=findCol(cols,[/full name/i]);
  var cGen=findCol(cols,[/gender/i,/sex/i]);
  var cPref=findCol(cols,[/rooming preference/i,/room type/i]);
  var cCom=findCol(cols,[/rooming comments/i,/comments/i]);
  var cMeal=findCol(cols,[/meal restrictions/i]);
  var cDiet=findCol(cols,[/dietary restrictions/i,/diet/i]);
  var cAlF=findCol(cols,[/allergies:\s*food/i,/allerg/i]);
  var cAlM=findCol(cols,[/allergies:\s*medical/i]);
  var rooms=[], cur=null, warnings=[];
  for(var r=hr+1;r<=sheet.maxRow;r++){
    var sur=cSur?sheet.get(r,cSur):'';
    var full=cFull?sheet.get(r,cFull):'';
    if(!sur&&!full){
      // Group label row — "Double Occ Room - 01", "Single Room - 02".
      var label='';
      for(var c=1;c<=sheet.maxCol;c++){var v=sheet.get(r,c);if(v){label=v;break;}}
      if(label&&/room/i.test(label)){ cur=newRoom(normType(label,''),label); rooms.push(cur); }
      continue;
    }
    if(!cur){ cur=newRoom('',''); rooms.push(cur); }
    var first=cFir?sheet.get(r,cFir):'';
    if(!sur&&full){ var bits=full.trim().split(/\s+/); sur=bits.pop(); if(!first) first=bits.join(' '); }
    var pref=cPref?sheet.get(r,cPref):'';
    var t=normType(pref,'');
    if(t) cur.type=t;
    var comments=cCom?sheet.get(r,cCom):'';
    cur.occupants.push(newOcc({
      title:normTitle(cGen?sheet.get(r,cGen):''),
      surname:upperName(sur), first:firstNameOnly(first||full),
      diet:joinNotes(cMeal?sheet.get(r,cMeal):'',cDiet?sheet.get(r,cDiet):''),
      allergy:joinNotes(cAlF?sheet.get(r,cAlF):'',cAlM?sheet.get(r,cAlM):''),
      role:/tour\s*leader|tour\s*manager|group\s*leader/i.test(comments)?'tour leader'
        :/\bguide\b/i.test(comments)?'guide':/\bdriver|chauffeur/i.test(comments)?'driver':''
    }));
  }
  rooms=rooms.filter(function(x){return x.occupants.length;});
  rooms.forEach(function(x){
    if(!x.type) x.type=x.occupants.length>=3?(x.occupants.length===3?'Triple':'Quadruple'):(x.occupants.length===2?'Twin':'Single');
  });
  if(!cSur&&!cFull) warnings.push('No surname column found.');
  return {rooms:rooms,warnings:warnings};
}

// "  Mme BURCKBUCHLER - DOMINIQUE"  /  " (*)  M ALEMAN - Jacques"
function parsePersonString(s){
  var t=String(s||'').replace(/\s+/g,' ').trim();
  if(!t) return null;
  var pending=false;
  t=t.replace(/^\(\*\)\s*/,function(){pending=true;return '';}).trim();
  var title='', m=/^((?:m|mr|mme|mlle|ms|mrs|dr|prof)\.?)\s+/i.exec(t);
  if(m){ title=normTitle(m[1]); t=t.slice(m[0].length).trim(); }
  var sur=t, first='';
  var dash=t.indexOf(' - ');
  if(dash>=0){ sur=t.slice(0,dash); first=t.slice(dash+3); }
  else if(t.indexOf('-')>0&&/\s/.test(t)===false){ var p=t.split('-'); sur=p[0]; first=p.slice(1).join('-'); }
  return newOcc({title:title,surname:upperName(sur),first:fullFirstName(first),
    note:pending?'awaiting confirmation':''});
}

function parseMondelios(sheet,header){
  var cols=header.cols, hr=header.row;
  var nameCols=[], typeCol=0;
  Object.keys(cols).map(Number).sort(function(a,b){return a-b;}).forEach(function(c){
    if(/nom\s*-\s*pr[ée]nom/i.test(cols[c])) nameCols.push(c);
    if(/type\s*room|type de chambre/i.test(cols[c])) typeCol=c;
  });
  var rooms=[];
  for(var r=hr+1;r<=sheet.maxRow;r++){
    var tv=typeCol?sheet.get(r,typeCol):'';
    var people=[];
    nameCols.forEach(function(c){ var p=parsePersonString(sheet.get(r,c)); if(p) people.push(p); });
    if(!people.length) continue;
    var room=newRoom(normType(tv,''),tv);
    if(!room.type) room.type=people.length===1?'Single':people.length===2?'Twin':people.length===3?'Triple':'Quadruple';
    room.occupants=people;
    rooms.push(room);
  }
  return {rooms:rooms,warnings:[]};
}

function parseCivilite(sheet,header){
  var cols=header.cols, hr=header.row;
  var cTitle=findCol(cols,[/civilit/i,/titre/i]);
  var cSur=findCol(cols,[/nom de naissance/i,/^nom/i,/surname|last name/i]);
  var cFir=findCol(cols,[/pr[ée]nom/i,/first name/i]);
  var cNote=findCol(cols,[/notes?/i,/remarq/i,/observ/i]);
  var cPax=findCol(cols,[/nb de pers|nombre de pers|pax/i]);
  var cRoomLabel=findCol(cols,[/type de chambre|type chambre|room type/i]);
  var cSex=findCol(cols,[/^sexe?\b/i,/gender/i]);
  /* Two ways these sheets mark a room. Either one column per type (DBLE | TWIN |
     SGL …) with a mark under the right one — CM CAS — or a single "Type de
     chambre" column holding the code (DBL / TWN / SGL) on the room's first row.
     Flag columns are only short code cells, and only when there are several;
     a long heading such as "Type de Chambre (DBL ou TWN ou SGL)" is not one. */
  var flagCols={}, nFlags=0;
  for(var rr=hr;rr<=hr+2;rr++){
    for(var c=1;c<=sheet.maxCol;c++){
      var cell=sheet.get(rr,c).trim();
      if(cell.length>6) continue;
      var t=normType(cell,'');
      if(t&&!flagCols[c]&&(!cRoomLabel||c>=cRoomLabel)){ flagCols[c]=t; nFlags++; }
    }
  }
  if(nFlags<2) flagCols={};
  var valueMode=!Object.keys(flagCols).length&&!!cRoomLabel;
  var rooms=[], cur=null;
  for(var r=hr+1;r<=sheet.maxRow;r++){
    var sur=cSur?sheet.get(r,cSur):'';
    var ttl=cTitle?sheet.get(r,cTitle):'';
    if(!sur||/^total/i.test(sur)||/^total/i.test(ttl)) continue;
    var flagged='';
    if(valueMode){
      var code=sheet.get(r,cRoomLabel).trim();
      if(code) flagged=normType(code,'')||'Double';
    } else {
      Object.keys(flagCols).forEach(function(c){ if(!flagged&&sheet.get(r,+c)) flagged=flagCols[c]; });
    }
    var pax=cPax?parseFloat(sheet.get(r,cPax)):NaN;
    var starts=!!flagged||(!cur)||(isFinite(pax)&&pax>0);
    if(starts){
      cur=newRoom(flagged||(valueMode?'':normType(cRoomLabel?sheet.get(r,cRoomLabel):'','')),'');
      if(!cur.type&&isFinite(pax)) cur.type=pax===1?'Single':pax===2?'Twin':pax===3?'Triple':'Quadruple';
      cur.cap=isFinite(pax)&&pax>0?pax:CAPACITY[cur.type]||0;
      rooms.push(cur);
    }
    var title=normTitle(ttl);
    if(!title&&cSex){ var sx=sheet.get(r,cSex).trim().toUpperCase(); title=sx==='M'||sx==='H'?'Mr':sx==='F'?'Mrs':''; }
    cur.occupants.push(newOcc({
      title:title, surname:upperName(stripMaiden(sur)), first:fullFirstName(cFir?sheet.get(r,cFir):''),
      note:cNote?meaningful(sheet.get(r,cNote)):''
    }));
    if(cur.cap&&cur.occupants.length>=cur.cap) cur=null;
  }
  rooms.forEach(function(x){
    delete x.cap;
    if(!x.type) x.type=x.occupants.length===1?'Single':x.occupants.length===2?'Twin':x.occupants.length===3?'Triple':'Quadruple';
  });
  return {rooms:rooms.filter(function(x){return x.occupants.length;}),warnings:[]};
}

// Manual mapping fallback: one guest per row, a new room whenever the chosen
// "room starts here" column carries a value.
function parseMapped(sheet,map){
  var rooms=[], cur=null;
  var start=+map.firstRow||1;
  for(var r=start;r<=sheet.maxRow;r++){
    var sur=map.surname?sheet.get(r,+map.surname):'';
    var fir=map.first?sheet.get(r,+map.first):'';
    if(!sur&&!fir) continue;
    if(/^total/i.test(sur)) continue;
    var typeVal=map.type?sheet.get(r,+map.type):'';
    var breakVal=map.roomBreak?sheet.get(r,+map.roomBreak):typeVal;
    if(!cur||breakVal){
      cur=newRoom(normType(typeVal,''),typeVal);
      rooms.push(cur);
    } else if(!cur.type&&typeVal){ cur.type=normType(typeVal,''); }
    cur.occupants.push(newOcc({
      title:normTitle(map.title?sheet.get(r,+map.title):''),
      surname:upperName(sur), first:fullFirstName(fir),
      diet:map.diet?meaningful(sheet.get(r,+map.diet)):'',
      note:map.note?meaningful(sheet.get(r,+map.note)):''
    }));
  }
  rooms.forEach(function(x){
    if(!x.type) x.type=x.occupants.length===1?'Single':x.occupants.length===2?'Twin':x.occupants.length===3?'Triple':'Quadruple';
  });
  return {rooms:rooms.filter(function(x){return x.occupants.length;}),warnings:[]};
}

function parseSheetToRooms(sheet,det){
  if(det.profile==='approach'&&det.header) return parseApproach(sheet,det.header);
  if(det.profile==='mondelios'&&det.header) return parseMondelios(sheet,det.header);
  if(det.profile==='civilite'&&det.header) return parseCivilite(sheet,det.header);
  return {rooms:[],warnings:['This layout was not recognised — map the columns below.']};
}

/* ── 7. Rooms → document model ──────────────────────────────────────────── */
function personLabel(o){
  var t=o.title||'';
  var n=[o.surname,o.first].filter(Boolean).join(' ');
  return (t?t+' ':'')+n;
}
// "Mr & Mrs STAMP Laurie and Jacqueline" / "Mr FREEMAN Gregory and Mrs THOMPSON Barbara"
function roomLine(room){
  var occ=room.occupants.slice();
  // A mixed couple reads "Mr X and Mrs Y" — put the gentleman first.
  if(occ.length===2&&occ[1].title==='Mr'&&occ[0].title!=='Mr'&&occ[0].title) occ=[occ[1],occ[0]];
  var runs=[];
  var push=function(text,red){ if(text) runs.push({t:text,red:!!red}); };
  if(occ.length===2&&occ[0].surname&&occ[0].surname===occ[1].surname){
    var a=occ[0], b=occ[1];
    var lead=(a.title&&b.title&&a.title!==b.title)?(a.title+' & '+b.title+' ')
            :(a.title?a.title+' ':'');
    push(lead+a.surname+' '+a.first+(b.first?' and '+b.first:''));
  } else {
    push(occ.map(personLabel).join(' and '));
  }
  var extras=[];
  occ.forEach(function(o){
    if(o.role) extras.push({plain:' ('+o.role+(o.tel?' - Tel: '+o.tel:'')+')'});
    else if(o.tel) extras.push({plain:' (Tel: '+o.tel+')'});
    // Say who the restriction belongs to — by title, or by surname when the
    // room holds two people sharing one.
    var sameTitle=occ.filter(function(x){return x.title&&x.title===o.title;}).length>1;
    var who=sameTitle?(o.surname?o.surname+': ':''):(o.title?o.title+': ':'');
    if(o.diet) extras.push({label:'Diet Restriction: ',body:who+o.diet});
    if(o.allergy) extras.push({label:'Allergies: ',body:who+o.allergy});
    if(o.note) extras.push({plain:' ('+o.note+')'});
  });
  extras.forEach(function(e){
    if(e.plain){ push(e.plain); return; }
    push(' (');
    push(e.label,true);
    push(e.body+')');
  });
  return runs;
}
function runsText(runs){return runs.map(function(r){return r.t;}).join('');}

function buildDoc(state){
  var rooms=state.rooms.slice();
  var groups=[];
  TYPES.slice().sort(function(a,b){return TYPE_ORDER[a]-TYPE_ORDER[b];}).forEach(function(type){
    var list=rooms.filter(function(r){return r.type===type;});
    if(state.sort) list.sort(function(a,b){
      return (a.occupants[0]?a.occupants[0].surname:'').localeCompare(b.occupants[0]?b.occupants[0].surname:'');
    });
    var items=list.map(function(r){return roomLine(r);});
    if(!items.length) return;
    var noun=type==='Quadruple'?'Quadruple':type;
    groups.push({type:type,count:items.length,heading:items.length+' '+noun+' Room'+(items.length===1?'':'s')+':',items:items});
  });
  var total=groups.reduce(function(a,g){return a+g.count;},0);
  var pax=rooms.reduce(function(a,r){return a+r.occupants.length;},0);
  var title=[state.title,state.ref?'– '+state.ref:''].filter(Boolean).join(' ');
  return {title:title.trim(),groups:groups,total:total,pax:pax,
    totalLine:'Total: '+total+' Room'+(total===1?'':'s')};
}
function docToText(doc){
  var out=[doc.title,''];
  doc.groups.forEach(function(g){
    out.push(g.heading);
    g.items.forEach(function(runs){out.push('- '+runsText(runs));});
    out.push('');
  });
  out.push(doc.totalLine);
  return out.join('\n');
}

/* ── 8. Word (.docx) writer ───────────────────────────────────────────────
   Two looks from one model: "plain", matching the old typed rooming list, and
   "letterhead", with the JOR banner, styled sections and a footer.
   ────────────────────────────────────────────────────────────────────────── */
var GOLD='B08D2E', NAVY='11466E', GREEN='00A66E', MUTED='6A6A6A', PALE='F6F0E2', RED='EE0000';
var PAGE_W=11906, PAGE_H=16838, SIDE=1080;  // twips; A4 with 0.75in text inset

function rels(list){
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
  list.map(function(r){
    return '<Relationship Id="'+r.id+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/'+r.type+'" Target="'+r.target+'"/>';
  }).join('')+'</Relationships>';
}
var ROOT_RELS='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'+
'<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>'+
'</Relationships>';
function contentTypes(exts,parts){
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'+
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
  '<Default Extension="xml" ContentType="application/xml"/>'+
  (exts.indexOf('png')>=0?'<Default Extension="png" ContentType="image/png"/>':'')+
  (exts.indexOf('jpeg')>=0?'<Default Extension="jpeg" ContentType="image/jpeg"/>':'')+
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'+
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>'+
  '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>'+
  (parts.header?'<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>':'')+
  (parts.footer?'<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>':'')+
  '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'+
  '</Types>';
}
var STYLES='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
'<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'+
'<w:docDefaults><w:rPrDefault><w:rPr>'+
'<w:rFonts w:ascii="Aptos" w:hAnsi="Aptos" w:cs="Aptos"/><w:sz w:val="24"/><w:szCs w:val="24"/>'+
'<w:lang w:val="en-IE"/></w:rPr></w:rPrDefault>'+
'<w:pPrDefault><w:pPr><w:spacing w:after="160" w:line="278" w:lineRule="auto"/></w:pPr></w:pPrDefault>'+
'</w:docDefaults>'+
'<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'+
'<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/>'+
'<w:uiPriority w:val="34"/><w:qFormat/><w:pPr><w:ind w:left="720"/><w:contextualSpacing/></w:pPr></w:style>'+
'<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/>'+
'<w:tblPr><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/>'+
'<w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>'+
'</w:styles>';
var NUMBERING='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
'<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'+
'<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>'+
'<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#61623;"/>'+
'<w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>'+
'<w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol" w:hint="default"/></w:rPr></w:lvl>'+
'</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>';

function coreProps(title){
  var iso=new Date().toISOString().replace(/\.\d+Z$/,'Z');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
  '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '+
  'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" '+
  'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'+
  '<dc:title>'+escXml(title)+'</dc:title>'+
  '<dcterms:created xsi:type="dcterms:W3CDTF">'+iso+'</dcterms:created>'+
  '<dcterms:modified xsi:type="dcterms:W3CDTF">'+iso+'</dcterms:modified>'+
  '</cp:coreProperties>';
}
var W_NS='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '+
'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '+
'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"';

// Word validates the order of these elements against the schema, so both
// builders emit them in the sequence CT_RPr / CT_PPr require.
function run(text,o){
  o=o||{};
  var rpr='';
  if(o.bold) rpr+='<w:b/>';
  if(o.italic) rpr+='<w:i/>';
  if(o.caps) rpr+='<w:caps/>';
  if(o.color) rpr+='<w:color w:val="'+o.color+'"/>';
  if(o.spacing) rpr+='<w:spacing w:val="'+o.spacing+'"/>';
  if(o.size) rpr+='<w:sz w:val="'+o.size+'"/><w:szCs w:val="'+o.size+'"/>';
  return '<w:r>'+(rpr?'<w:rPr>'+rpr+'</w:rPr>':'')+'<w:t xml:space="preserve">'+escXml(text)+'</w:t></w:r>';
}
function para(inner,o){
  o=o||{};
  var p='';
  if(o.bullet) p+='<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>';
  var bdr='';
  if(o.borderTop) bdr+='<w:top w:val="single" w:sz="'+(o.borderSize||6)+'" w:space="'+(o.borderSpace||3)+'" w:color="'+o.borderTop+'"/>';
  if(o.borderBottom) bdr+='<w:bottom w:val="single" w:sz="'+(o.borderSize||6)+'" w:space="'+(o.borderSpace||3)+'" w:color="'+o.borderBottom+'"/>';
  if(bdr) p+='<w:pBdr>'+bdr+'</w:pBdr>';
  if(o.shade) p+='<w:shd w:val="clear" w:color="auto" w:fill="'+o.shade+'"/>';
  if(o.tabs) p+='<w:tabs>'+o.tabs.map(function(t){
    return '<w:tab w:val="'+t.val+'" w:pos="'+t.pos+'"/>';
  }).join('')+'</w:tabs>';
  var sp='';
  if(o.before!==undefined) sp+=' w:before="'+o.before+'"';
  if(o.after!==undefined) sp+=' w:after="'+o.after+'"';
  if(o.line) sp+=' w:line="'+o.line+'" w:lineRule="auto"';
  if(sp) p+='<w:spacing'+sp+'/>';
  if(o.ind!==undefined||o.hanging||o.right) p+='<w:ind w:left="'+(o.ind||0)+'"'+(o.right?' w:right="'+o.right+'"':'')+
    (o.hanging?' w:hanging="'+o.hanging+'"':'')+'/>';
  if(o.contextual) p+='<w:contextualSpacing/>';
  if(o.center) p+='<w:jc w:val="center"/>';
  if(o.right_align) p+='<w:jc w:val="right"/>';
  if(o.size) p+='<w:rPr><w:sz w:val="'+o.size+'"/><w:szCs w:val="'+o.size+'"/></w:rPr>';
  return '<w:p>'+(p?'<w:pPr>'+p+'</w:pPr>':'')+(inner||'')+'</w:p>';
}
// An inline picture. cx/cy in EMU; 914400 EMU to the inch.
function picture(relId,cx,cy,id,name){
  var A='http://schemas.openxmlformats.org/drawingml/2006/main';
  return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">'+
  '<wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:effectExtent l="0" t="0" r="0" b="0"/>'+
  '<wp:docPr id="'+id+'" name="'+name+'" descr="'+name+'"/>'+
  '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="'+A+'" noChangeAspect="1"/></wp:cNvGraphicFramePr>'+
  '<a:graphic xmlns:a="'+A+'"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'+
  '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'+
  '<pic:nvPicPr><pic:cNvPr id="'+id+'" name="'+name+'"/><pic:cNvPicPr/></pic:nvPicPr>'+
  '<pic:blipFill><a:blip r:embed="'+relId+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'+
  '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm>'+
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'+
  '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
}
function mmToEmu(mm){ return Math.round(mm/25.4*914400); }
function twipsToEmu(tw){ return Math.round(tw/1440*914400); }

/* The banner sits flush to the page edges, so the header paragraph has no
   indent and the page itself carries no left/right margin. */
function headerXml(banner){
  var cx=twipsToEmu(PAGE_W);
  var cy=Math.round(cx*(banner.h||1)/(banner.w||1));
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
  '<w:hdr '+W_NS+'>'+
  para(picture('rId1',cx,cy,10,'Header'),{after:0,before:0,line:240,ind:0})+
  '</w:hdr>';
}
/* An image anchored to the page carries the mint band and the green sweep; the
   footer's own paragraphs then print over the mint, so the wording stays real
   text rather than pixels. */
function anchoredPicture(relId,cx,cy,xEmu,yEmu,id,name){
  var A='http://schemas.openxmlformats.org/drawingml/2006/main';
  return '<w:r><w:drawing>'+
  '<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="2" '+
  'behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1">'+
  '<wp:simplePos x="0" y="0"/>'+
  '<wp:positionH relativeFrom="page"><wp:posOffset>'+xEmu+'</wp:posOffset></wp:positionH>'+
  '<wp:positionV relativeFrom="page"><wp:posOffset>'+yEmu+'</wp:posOffset></wp:positionV>'+
  '<wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:effectExtent l="0" t="0" r="0" b="0"/>'+
  '<wp:wrapNone/><wp:docPr id="'+id+'" name="'+name+'" descr="'+name+'"/>'+
  '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="'+A+'" noChangeAspect="1"/></wp:cNvGraphicFramePr>'+
  '<a:graphic xmlns:a="'+A+'"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'+
  '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'+
  '<pic:nvPicPr><pic:cNvPr id="'+id+'" name="'+name+'"/><pic:cNvPicPr/></pic:nvPicPr>'+
  '<pic:blipFill><a:blip r:embed="'+relId+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'+
  '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm>'+
  '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'+
  '</pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>';
}
function footerXml(opts){
  var contact=opts.contact||'', site=opts.site||'';
  var band='';
  if(opts.band&&opts.band.bytes){
    var cx=twipsToEmu(PAGE_W);
    var cy=Math.round(cx*(opts.band.h||1)/(opts.band.w||1));
    band=anchoredPicture('rId1',cx,cy,0,Math.round(FOOT_TOP/72*914400),12,'Footer');
  }
  // The wording is centred on the mint, clear of the sweep rising on the right.
  // An empty line still takes up space in Word, so a blank field is left out
  // entirely and the block re-centres on whatever remains.
  var lines=[];
  if(contact) lines.push({text:contact,size:15,color:'3F5A50',bold:false});
  if(site) lines.push({text:site,size:17,color:'00794F',bold:true});
  var lift=lines.length>1?380:515;   // twips below the block, centring it
  var body='';
  if(!lines.length) body=para(band,{ind:SIDE,before:0,after:lift,line:240});
  lines.forEach(function(l,i){
    body+=para((i?'':band)+run(l.text,{size:l.size,color:l.color,bold:l.bold}),
      {ind:SIDE,before:0,after:i===lines.length-1?lift:20,line:240});
  });
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
  '<w:ftr '+W_NS+'>'+body+'</w:ftr>';
}

function sectPr(opts){
  var s='<w:sectPr>';
  if(opts.header) s+='<w:headerReference w:type="default" r:id="rId3"/>';
  if(opts.footer) s+='<w:footerReference w:type="default" r:id="'+(opts.header?'rId4':'rId3')+'"/>';
  s+='<w:pgSz w:w="'+PAGE_W+'" w:h="'+PAGE_H+'"/>';
  if(opts.style==='letterhead')
    s+='<w:pgMar w:top="'+opts.topMargin+'" w:right="0" w:bottom="'+opts.bottomMargin+'" w:left="0" w:header="0" w:footer="0" w:gutter="0"/>';
  else
    s+='<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/>';
  s+='<w:cols w:space="708"/><w:docGrid w:linePitch="360"/></w:sectPr>';
  return s;
}

// Long lists tighten up rather than spill onto a second page. The preview uses
// the same numbers, so what it shows is what Word lays out.
function letterheadMetrics(doc){
  var lines=doc.groups.reduce(function(a,g){return a+g.items.length+1;},0);
  return {lines:lines, sz:lines>26?20:lines>20?21:22, gap:lines>26?20:40};
}
function buildDocumentXml(doc,opts){
  opts=opts||{};
  var body='';
  if(opts.style==='letterhead'){
    var m=letterheadMetrics(doc), sz=m.sz, gap=m.gap;
    body+=para(run(doc.title,{size:sz+12,color:NAVY,bold:true}),{center:true,ind:SIDE,right:SIDE,before:120,after:doc.subtitle?20:140});
    if(doc.subtitle)
      body+=para(run(doc.subtitle,{size:sz-2,color:MUTED,caps:true,spacing:20}),{center:true,ind:SIDE,right:SIDE,before:0,after:160});
    doc.groups.forEach(function(g){
      body+=para(run(g.heading,{size:sz+1,color:NAVY,bold:true}),
        {ind:SIDE,right:SIDE,before:160,after:60,borderBottom:GOLD,borderSize:6,borderSpace:2});
      g.items.forEach(function(runs){
        var xml=runs.map(function(r){return run(r.t,r.red?{color:RED,size:sz}:{size:sz});}).join('');
        body+=para(xml,{bullet:true,ind:SIDE+420,hanging:300,right:SIDE,after:gap,contextual:true});
      });
    });
    body+=para(run(doc.totalLine,{size:sz,bold:true,color:NAVY}),
      {ind:SIDE,right:SIDE,before:200,after:0,shade:PALE,borderTop:GOLD,borderSize:6,borderSpace:4});
  } else {
    if(opts.logo&&opts.logo.bytes){
      var cx=mmToEmu(opts.logo.mm||45), cy=Math.round(cx*(opts.logo.h||1)/(opts.logo.w||1));
      body+=para(picture('rId3',cx,cy,1,'Logo'),{center:true,after:120});
    }
    body+=para(run(doc.title,{size:36}),{center:true,size:36});
    doc.groups.forEach(function(g){
      body+=para(run(g.heading));
      g.items.forEach(function(runs){
        var xml=runs.map(function(r){return run(r.t,r.red?{color:RED}:{});}).join('');
        body+=para(xml,{bullet:true});
      });
    });
    body+=para('');
    body+=para(run(doc.totalLine));
  }
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+
  '<w:document '+W_NS+'><w:body>'+body+sectPr(opts)+'</w:body></w:document>';
}

/* opts: {style:'letterhead'|'plain', logo, banner, band, contact, site} */
function buildDocx(doc,opts){
  opts=opts||{};
  var letterhead=opts.style==='letterhead';
  var logo=opts.logo&&opts.logo.bytes?opts.logo:null;
  var banner=letterhead&&opts.banner&&opts.banner.bytes?opts.banner:null;
  var band=letterhead&&opts.band&&opts.band.bytes?opts.band:null;
  var useHeader=!!banner, useFooter=letterhead;
  var bannerTwips=banner?Math.round(PAGE_W*(banner.h||1)/(banner.w||1)):0;
  var footTwips=Math.round((PAGE_H_PT-FOOT_TOP)*20);
  var o={style:opts.style,header:useHeader,footer:useFooter,logo:logo,
    topMargin:Math.max(720,bannerTwips+340),
    bottomMargin:footTwips+260};
  var ext=function(a){ return a.ext==='jpeg'?'jpeg':'png'; };
  var exts=[];
  if(logo&&!letterhead) exts.push(ext(logo));
  if(banner) exts.push(ext(banner));
  if(band) exts.push(ext(band));
  var docRelList=[{id:'rId1',type:'styles',target:'styles.xml'},{id:'rId2',type:'numbering',target:'numbering.xml'}];
  if(useHeader) docRelList.push({id:'rId3',type:'header',target:'header1.xml'});
  if(useFooter) docRelList.push({id:useHeader?'rId4':'rId3',type:'footer',target:'footer1.xml'});
  if(!letterhead&&logo) docRelList.push({id:'rId3',type:'image',target:'media/logo.'+ext(logo)});

  var parts=[
    {name:'[Content_Types].xml',data:contentTypes(exts,{header:useHeader,footer:useFooter})},
    {name:'_rels/.rels',data:ROOT_RELS},
    {name:'docProps/core.xml',data:coreProps(doc.title)},
    {name:'word/document.xml',data:buildDocumentXml(doc,o)},
    {name:'word/styles.xml',data:STYLES},
    {name:'word/numbering.xml',data:NUMBERING},
    {name:'word/_rels/document.xml.rels',data:rels(docRelList)}
  ];
  if(useHeader){
    parts.push({name:'word/header1.xml',data:headerXml(banner)});
    parts.push({name:'word/_rels/header1.xml.rels',data:rels([{id:'rId1',type:'image',target:'media/banner.'+ext(banner)}])});
    parts.push({name:'word/media/banner.'+ext(banner),data:banner.bytes});
  }
  if(useFooter){
    parts.push({name:'word/footer1.xml',data:footerXml({band:band,contact:opts.contact||'',site:opts.site||''})});
    parts.push({name:'word/_rels/footer1.xml.rels',
      data:rels(band?[{id:'rId1',type:'image',target:'media/footer.'+ext(band)}]:[])});
    if(band) parts.push({name:'word/media/footer.'+ext(band),data:band.bytes});
  }
  if(logo&&!letterhead) parts.push({name:'word/media/logo.'+ext(logo),data:logo.bytes});
  return zipStore(parts);
}

/* ── 9. Image helpers ───────────────────────────────────────────────────── */
function dataUriToBytes(uri){
  var b64=String(uri||'').split(',')[1]||'';
  var bin=atob(b64), out=new Uint8Array(bin.length);
  for(var i=0;i<bin.length;i++) out[i]=bin.charCodeAt(i);
  return out;
}
// Pixel size straight from the file header — PNG IHDR, or the JPEG SOF marker.
function imageSize(bytes){
  if(bytes[0]===0x89&&bytes[1]===0x50){
    var dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    return {w:dv.getUint32(16),h:dv.getUint32(20),ext:'png'};
  }
  if(bytes[0]===0xFF&&bytes[1]===0xD8){
    var i=2;
    while(i<bytes.length-9){
      if(bytes[i]!==0xFF){i++;continue;}
      var marker=bytes[i+1], len=(bytes[i+2]<<8)|bytes[i+3];
      if(marker>=0xC0&&marker<=0xCF&&marker!==0xC4&&marker!==0xC8&&marker!==0xCC)
        return {h:(bytes[i+5]<<8)|bytes[i+6],w:(bytes[i+7]<<8)|bytes[i+8],ext:'jpeg'};
      i+=2+len;
    }
    return {w:1,h:1,ext:'jpeg'};
  }
  return {w:1,h:1,ext:'png'};
}
function logoFromDataUri(uri,mm){
  if(!uri) return null;
  var bytes=dataUriToBytes(uri), size=imageSize(bytes);
  return {bytes:bytes,ext:size.ext,w:size.w,h:size.h,mm:mm||45};
}
function loadImage(src){
  return new Promise(function(res,rej){
    var i=new Image();
    i.onload=function(){res(i);}; i.onerror=function(){rej(new Error('image failed to load'));};
    i.src=src;
  });
}
/* Page furniture, drawn to match the JOR A4 template measure for measure.
   Positions below are the template's own, in points on an A4 page. */
var PAGE_PT=595.25, BAND_PT=110.25;
// Marks are placed by height and centre line, never by a fixed box — a box of
// the wrong ratio is what stretches artwork.
var MARK_H=58, MARK_X=14;            // reversed JOR symbol, top left
var BADGE_H=58, BADGE_RIGHT=585;     // 60 Years badge, top right
var MARKS_CY=40;                     // both centred on this line
var FOOT_TOP=784.5, PAGE_H_PT=842.04;          // mint band top, page bottom
var FOOT_MARK_H=34, FOOT_MARK_RIGHT=583, FOOT_MARK_CY=818;
var MINT='#E6F4EF', SWEEP='#00A56C';
// The sweep: the template's own vector path, in points from the page top.
var SWEEP_PATH=[[595.22,793.38],[594.42,793.25],[502.24,793.25],[498.75,793.55],
  [495.04,794.42],[491.30,795.75],[487.72,797.48],[484.50,799.52],[481.84,801.79],
  [447.93,836.22],[0,836.22],[0,841.39],[595.22,841.39]];

/* The header band is one flattened image: the photograph with the reversed JOR
   symbol and the 60 Years badge laid straight over it, as the template has it.
   Flattening keeps Word out of the business of stacking floating pictures. */
async function composeHeaderBand(photoUri,markUri,badgeUri){
  if(!photoUri||typeof document==='undefined'||!document.createElement) return photoUri;
  var photo=await loadImage(photoUri);
  var mark=markUri?await loadImage(markUri).catch(function(){return null;}):null;
  var badge=badgeUri?await loadImage(badgeUri).catch(function(){return null;}):null;
  var W=1800, H=Math.round(W*photo.height/photo.width), s=W/PAGE_PT;
  var canvas=document.createElement('canvas');
  canvas.width=W; canvas.height=H;
  var g=canvas.getContext('2d');
  g.drawImage(photo,0,0,W,H);
  // Height and centre line given; the width follows the artwork's own ratio.
  var put=function(img,h,cy,edge){
    if(!img) return;
    var w=h*img.width/img.height;
    var x=edge.right!==undefined?edge.right-w:edge.left;
    g.drawImage(img,Math.round(x*s),Math.round((cy-h/2)*s),Math.round(w*s),Math.round(h*s));
  };
  put(mark,MARK_H,MARKS_CY,{left:MARK_X});
  put(badge,BADGE_H,MARKS_CY,{right:BADGE_RIGHT});
  return canvas.toDataURL('image/jpeg',0.88);
}
/* The footer: a pale mint band with the green sweep rising across it and the
   JOR mark sitting in the sweep. Transparent PNG so the page shows through. */
async function composeFooterBand(markUri){
  if(typeof document==='undefined'||!document.createElement) return '';
  var mark=markUri?await loadImage(markUri).catch(function(){return null;}):null;
  var s=4, H=PAGE_H_PT-FOOT_TOP;
  var canvas=document.createElement('canvas');
  canvas.width=Math.round(PAGE_PT*s); canvas.height=Math.round(H*s);
  var g=canvas.getContext('2d');
  g.fillStyle=MINT;
  g.fillRect(0,0,canvas.width,Math.round((841.25-FOOT_TOP)*s));
  g.fillStyle=SWEEP;
  g.beginPath();
  SWEEP_PATH.forEach(function(p,i){
    var x=p[0]*s, y=(p[1]-FOOT_TOP)*s;
    if(i) g.lineTo(x,y); else g.moveTo(x,y);
  });
  g.closePath(); g.fill();
  if(mark){
    var mw=FOOT_MARK_H*mark.width/mark.height;
    g.drawImage(mark,Math.round((FOOT_MARK_RIGHT-mw)*s),Math.round((FOOT_MARK_CY-FOOT_MARK_H/2-FOOT_TOP)*s),
      Math.round(mw*s),Math.round(FOOT_MARK_H*s));
  }
  return canvas.toDataURL('image/png');
}

/* ── 10. PDF text extraction ────────────────────────────────────────────────
   A small, self-contained reader: object scan, Flate streams, content-stream
   interpreter. Enough to lift a table out of a rooming list, with no library.
   ────────────────────────────────────────────────────────────────────────── */
function latin1(bytes){
  var s='',CH=65536;
  for(var i=0;i<bytes.length;i+=CH) s+=String.fromCharCode.apply(null,bytes.subarray(i,i+CH));
  return s;
}
async function inflate(bytes){
  if(typeof DecompressionStream==='undefined') throw new Error('This browser cannot read compressed PDFs (needs a current Chrome or Edge).');
  var tries=['deflate','deflate-raw'];
  for(var i=0;i<tries.length;i++){
    try{
      var st=new Blob([bytes]).stream().pipeThrough(new DecompressionStream(tries[i]));
      return new Uint8Array(await new Response(st).arrayBuffer());
    }catch(e){ if(i===tries.length-1) throw e; }
  }
}
// PNG predictors, as used by some object and cross-reference streams.
function unpredict(data,colors,bpc,columns){
  var bpp=Math.ceil(colors*bpc/8), rowLen=Math.ceil(colors*bpc*columns/8);
  var rows=Math.floor(data.length/(rowLen+1)), out=new Uint8Array(rows*rowLen), prev=new Uint8Array(rowLen);
  for(var r=0;r<rows;r++){
    var ft=data[r*(rowLen+1)], row=data.subarray(r*(rowLen+1)+1,(r+1)*(rowLen+1));
    var cur=new Uint8Array(rowLen);
    for(var i=0;i<rowLen;i++){
      var raw=row[i], left=i>=bpp?cur[i-bpp]:0, up=prev[i], ul=i>=bpp?prev[i-bpp]:0, v;
      if(ft===0) v=raw;
      else if(ft===1) v=raw+left;
      else if(ft===2) v=raw+up;
      else if(ft===3) v=raw+((left+up)>>1);
      else if(ft===4){
        var p=left+up-ul, pa=Math.abs(p-left), pb=Math.abs(p-up), pc=Math.abs(p-ul);
        v=raw+(pa<=pb&&pa<=pc?left:pb<=pc?up:ul);
      } else v=raw;
      cur[i]=v&0xFF;
    }
    out.set(cur,r*rowLen); prev=cur;
  }
  return out;
}

/* PDF object notation → plain JS values. Refs become {ref:n}. */
function PdfLexer(str,pos){ this.s=str; this.i=pos||0; }
PdfLexer.prototype.ws=function(){
  while(this.i<this.s.length){
    var c=this.s[this.i];
    if(c==='%'){ while(this.i<this.s.length&&this.s[this.i]!=='\n'&&this.s[this.i]!=='\r') this.i++; }
    else if(c===' '||c==='\n'||c==='\r'||c==='\t'||c==='\f'||c==='\0') this.i++;
    else break;
  }
};
PdfLexer.prototype.value=function(){
  this.ws();
  var s=this.s, c=s[this.i];
  if(c===undefined) return null;
  if(c==='<'&&s[this.i+1]==='<'){
    this.i+=2; var dict={};
    for(;;){
      this.ws();
      if(s[this.i]==='>'&&s[this.i+1]==='>'){ this.i+=2; break; }
      if(s[this.i]!=='/'){ if(this.i>=s.length) break; this.i++; continue; }
      var key=this.name();
      dict[key]=this.value();
    }
    return dict;
  }
  if(c==='['){
    this.i++; var arr=[];
    for(;;){
      this.ws();
      if(s[this.i]===']'){ this.i++; break; }
      if(this.i>=s.length) break;
      arr.push(this.value());
    }
    return arr;
  }
  if(c==='/') return {name:this.name()};
  if(c==='('){ return {str:this.literalString()}; }
  if(c==='<'){ return {str:this.hexString()}; }
  var m=/^[+-]?[\d.]+/.exec(s.slice(this.i,this.i+40));
  if(m){
    // "12 0 R" is a reference, not two numbers.
    var ref=/^(\d+)\s+(\d+)\s+R(?![A-Za-z])/.exec(s.slice(this.i,this.i+40));
    if(ref){ this.i+=ref[0].length; return {ref:+ref[1]}; }
    this.i+=m[0].length; return parseFloat(m[0]);
  }
  var kw=/^[A-Za-z]+/.exec(s.slice(this.i,this.i+20));
  if(kw){
    this.i+=kw[0].length;
    if(kw[0]==='true') return true;
    if(kw[0]==='false') return false;
    return {kw:kw[0]};
  }
  this.i++; return null;
};
PdfLexer.prototype.name=function(){
  this.i++; var out='';
  while(this.i<this.s.length){
    var c=this.s[this.i];
    if(/[\s\/\[\]<>(){}%]/.test(c)) break;
    if(c==='#'){ out+=String.fromCharCode(parseInt(this.s.substr(this.i+1,2),16)); this.i+=3; continue; }
    out+=c; this.i++;
  }
  return out;
};
PdfLexer.prototype.literalString=function(){
  this.i++; var out='', depth=1;
  while(this.i<this.s.length){
    var c=this.s[this.i++];
    if(c==='\\'){
      var n=this.s[this.i++];
      if(n==='n')out+='\n'; else if(n==='r')out+='\r'; else if(n==='t')out+='\t';
      else if(n==='b')out+='\b'; else if(n==='f')out+='\f';
      else if(n>='0'&&n<='7'){
        var oct=n;
        while(oct.length<3&&this.s[this.i]>='0'&&this.s[this.i]<='7') oct+=this.s[this.i++];
        out+=String.fromCharCode(parseInt(oct,8));
      }
      else if(n==='\n'){}
      else if(n==='\r'){ if(this.s[this.i]==='\n') this.i++; }
      else out+=n;
      continue;
    }
    if(c==='('){ depth++; out+=c; continue; }
    if(c===')'){ depth--; if(!depth) break; out+=c; continue; }
    out+=c;
  }
  return out;
};
PdfLexer.prototype.hexString=function(){
  this.i++; var hex='';
  while(this.i<this.s.length&&this.s[this.i]!=='>'){
    if(/[0-9A-Fa-f]/.test(this.s[this.i])) hex+=this.s[this.i];
    this.i++;
  }
  this.i++;
  if(hex.length%2) hex+='0';
  var out='';
  for(var i=0;i<hex.length;i+=2) out+=String.fromCharCode(parseInt(hex.substr(i,2),16));
  return out;
};
function parsePdfObject(str,pos){ return new PdfLexer(str,pos).value(); }

/* Every "n g obj" in the file, plus whatever hides inside object streams. */
async function pdfObjects(bytes){
  var s=latin1(bytes), objs={}, re=/(\d+)\s+(\d+)\s+obj\b/g, m;
  var heads=[];
  while((m=re.exec(s))) heads.push({num:+m[1],start:m.index+m[0].length});
  heads.forEach(function(h){
    var lex=new PdfLexer(s,h.start), val=lex.value();
    var obj={value:val,streamAt:-1,streamEnd:-1};
    var after=s.slice(lex.i,lex.i+40), sm=/^\s*stream(\r\n|\n|\r)/.exec(after);
    if(sm){
      var dataStart=lex.i+sm[0].length;
      obj.streamAt=dataStart;
      var len=val&&typeof val.Length==='number'?val.Length:-1;
      if(len<0||s.substr(dataStart+len,20).indexOf('endstream')<0){
        var e=s.indexOf('endstream',dataStart);
        len=e<0?0:e-dataStart;
        while(len>0&&(s[dataStart+len-1]==='\n'||s[dataStart+len-1]==='\r')) len--;
      }
      obj.streamEnd=dataStart+len;
    }
    objs[h.num]=obj;
  });
  // Resolve indirect /Length values now that every object is known.
  Object.keys(objs).forEach(function(k){
    var o=objs[k];
    if(o.streamAt<0||!o.value||typeof o.value.Length!=='object'||!o.value.Length||!o.value.Length.ref) return;
    var t=objs[o.value.Length.ref];
    if(t&&typeof t.value==='number'){
      o.streamEnd=o.streamAt+t.value;
      o.value.Length=t.value;
    }
  });
  var raw=function(o){ return o.streamAt<0?null:bytes.subarray(o.streamAt,o.streamEnd); };
  var decoded=async function(o){
    var data=raw(o);
    if(!data) return null;
    var dict=o.value||{}, filter=dict.Filter, names=[];
    if(filter&&filter.name) names=[filter.name];
    else if(Array.isArray(filter)) names=filter.map(function(f){return f&&f.name;});
    for(var i=0;i<names.length;i++){
      if(names[i]==='FlateDecode'){
        data=await inflate(data);
        var parms=dict.DecodeParms||dict.DP;
        if(Array.isArray(parms)) parms=parms[i];
        if(parms&&typeof parms.Predictor==='number'&&parms.Predictor>=10)
          data=unpredict(data,parms.Colors||1,parms.BitsPerComponent||8,parms.Columns||1);
      } else if(names[i]) return null; // image or other binary filter — not text
    }
    return data;
  };
  var out={get:function(n){return objs[n];},raw:raw,decoded:decoded,all:objs};
  // Expand object streams so page and font dictionaries become visible.
  var nums=Object.keys(objs);
  for(var i=0;i<nums.length;i++){
    var o=objs[nums[i]];
    if(!o.value||!o.value.Type||o.value.Type.name!=='ObjStm') continue;
    var data=null;
    try{ data=await decoded(o); }catch(e){ continue; }
    if(!data) continue;
    var txt=latin1(data), n=o.value.N||0, first=o.value.First||0;
    var headNums=txt.slice(0,first).trim().split(/\s+/).map(Number);
    for(var j=0;j<n;j++){
      var num=headNums[j*2], off=headNums[j*2+1];
      if(!isFinite(num)||!isFinite(off)) continue;
      if(objs[num]&&objs[num].streamAt>=0) continue;
      objs[num]={value:parsePdfObject(txt,first+off),streamAt:-1,streamEnd:-1};
    }
  }
  return out;
}

/* ── encodings ─────────────────────────────────────────────────────────── */
var WINANSI_HIGH={128:'€',130:'‚',131:'ƒ',132:'„',133:'…',134:'†',135:'‡',
136:'ˆ',137:'‰',138:'Š',139:'‹',140:'Œ',142:'Ž',145:'‘',146:'’',
147:'“',148:'”',149:'•',150:'–',151:'—',152:'˜',153:'™',154:'š',
155:'›',156:'œ',158:'ž',159:'Ÿ'};
var GLYPH_NAMES={space:' ',hyphen:'-',period:'.',comma:',',colon:':',semicolon:';',slash:'/',
quotesingle:"'",quotedbl:'"',quoteright:'’',quoteleft:'‘',quotedblleft:'“',quotedblright:'”',
endash:'–',emdash:'—',bullet:'•',parenleft:'(',parenright:')',ampersand:'&',percent:'%',
plus:'+',equal:'=',at:'@',numbersign:'#',dollar:'$',asterisk:'*',underscore:'_',exclam:'!',question:'?',
Euro:'€',eacute:'é',egrave:'è',agrave:'à',ccedilla:'ç',uacute:'ú',
oacute:'ó',iacute:'í',aacute:'á',ntilde:'ñ',udieresis:'ü',odieresis:'ö',
adieresis:'ä'};
function glyphToChar(name,code){
  if(GLYPH_NAMES[name]) return GLYPH_NAMES[name];
  var m=/^uni([0-9A-Fa-f]{4})$/.exec(name);
  if(m) return String.fromCharCode(parseInt(m[1],16));
  if(/^[A-Za-z]$/.test(name)) return name;
  return String.fromCharCode(code);
}
function parseToUnicode(txt){
  var map={},m;
  var chRe=/beginbfchar([\s\S]*?)endbfchar/g;
  while((m=chRe.exec(txt))){
    var pRe=/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g,p;
    while((p=pRe.exec(m[1]))) map[parseInt(p[1],16)]=hexToStr(p[2]);
  }
  var rgRe=/beginbfrange([\s\S]*?)endbfrange/g;
  while((m=rgRe.exec(txt))){
    var body=m[1], rRe=/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<([0-9A-Fa-f]+)>|\[([\s\S]*?)\])/g,r;
    while((r=rRe.exec(body))){
      var lo=parseInt(r[1],16), hi=parseInt(r[2],16);
      if(r[4]!==undefined){
        var base=parseInt(r[4],16);
        for(var c=lo;c<=hi&&c-lo<65536;c++) map[c]=String.fromCharCode(base+(c-lo));
      } else {
        var items=r[5].match(/<([0-9A-Fa-f]+)>/g)||[];
        items.forEach(function(it,k){ map[lo+k]=hexToStr(it.slice(1,-1)); });
      }
    }
  }
  return map;
}
function hexToStr(hex){
  var out='';
  for(var i=0;i+3<hex.length+1;i+=4) out+=String.fromCharCode(parseInt(hex.substr(i,4),16));
  return out||String.fromCharCode(parseInt(hex,16));
}
/* Glyph widths, so separately-drawn letters can be joined back into words and a
   gap between them read as a space. The base-14 fonts carry no width table in
   the PDF, so Helvetica's standard metrics (ASCII 32–126, 1/1000 em) live here. */
var HELV=[278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,
  556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,
  667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,
  278,278,278,469,556,333,
  556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,
  334,260,334,584];
var HELV_BOLD=[278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,
  556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,
  722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,
  333,278,333,584,556,333,
  556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,
  389,280,389,584];
function stdWidth(table,code){
  if(code>=32&&code<=126) return table[code-32];
  if(code>=192&&code<=223) return 667;   // accented capitals
  return 556;
}
function parseCidWidths(w){
  var map={};
  if(!Array.isArray(w)) return map;
  for(var i=0;i<w.length;){
    var first=w[i];
    if(Array.isArray(w[i+1])){
      w[i+1].forEach(function(v,k){ map[first+k]=v; });
      i+=2;
    } else {
      for(var c=first;c<=w[i+1]&&c-first<65536;c++) map[c]=w[i+2];
      i+=3;
    }
  }
  return map;
}
async function buildFont(objs,dict){
  var font={twoByte:false,map:null,diff:null,widths:null,std:null,dw:500};
  if(!dict) return font;
  var sub=dict.Subtype&&dict.Subtype.name;
  var res=function(v){ return v&&v.ref!==undefined?(objs.get(v.ref)||{}).value:v; };
  if(sub==='Type0'){
    font.twoByte=true;
    var descs=res(dict.DescendantFonts), desc=Array.isArray(descs)?res(descs[0]):null;
    if(desc){ font.widths=parseCidWidths(res(desc.W)); font.dw=typeof desc.DW==='number'?desc.DW:1000; }
  } else {
    var ws=res(dict.Widths);
    if(Array.isArray(ws)){
      font.widths={};
      var fc=typeof dict.FirstChar==='number'?dict.FirstChar:0;
      ws.forEach(function(v,k){ font.widths[fc+k]=typeof v==='number'?v:0; });
      var fd=res(dict.FontDescriptor);
      if(fd&&typeof fd.MissingWidth==='number') font.dw=fd.MissingWidth;
    } else {
      var base=String(dict.BaseFont&&dict.BaseFont.name||'');
      font.std=/bold|black|heavy/i.test(base)?HELV_BOLD:HELV;
      if(/courier|mono/i.test(base)) font.mono=true;
    }
  }
  var tu=dict.ToUnicode&&dict.ToUnicode.ref?objs.get(dict.ToUnicode.ref):null;
  if(tu){
    try{
      var data=await objs.decoded(tu);
      if(data) font.map=parseToUnicode(latin1(data));
    }catch(e){}
  }
  var enc=dict.Encoding;
  if(enc&&enc.ref) enc=(objs.get(enc.ref)||{}).value;
  if(enc&&enc.Differences){
    font.diff={};
    var code=0;
    enc.Differences.forEach(function(it){
      if(typeof it==='number') code=it;
      else if(it&&it.name) font.diff[code++]=it.name;
    });
  }
  return font;
}
function glyphCodes(str,font){
  var codes=[];
  if(font&&font.twoByte){ for(var i=0;i+1<str.length;i+=2) codes.push((str.charCodeAt(i)<<8)|str.charCodeAt(i+1)); }
  else for(var j=0;j<str.length;j++) codes.push(str.charCodeAt(j));
  return codes;
}
function glyphWidth(code,font){
  if(!font) return 556;
  if(font.widths&&font.widths[code]!==undefined) return font.widths[code];
  if(font.mono) return 600;
  if(font.std) return stdWidth(font.std,code);
  return font.dw||500;
}
function decodeShown(str,font){
  var out='';
  if(font&&font.twoByte){
    for(var i=0;i+1<str.length;i+=2){
      var code=(str.charCodeAt(i)<<8)|str.charCodeAt(i+1);
      out+=font.map&&font.map[code]!==undefined?font.map[code]:'';
    }
    return out;
  }
  for(var j=0;j<str.length;j++){
    var c=str.charCodeAt(j);
    if(font&&font.map&&font.map[c]!==undefined){ out+=font.map[c]; continue; }
    if(font&&font.diff&&font.diff[c]!==undefined){ out+=glyphToChar(font.diff[c],c); continue; }
    out+=c>=128&&WINANSI_HIGH[c]?WINANSI_HIGH[c]:String.fromCharCode(c);
  }
  return out;
}

/* ── content stream → positioned runs ──────────────────────────────────── */
function mul(m,n){
  return [m[0]*n[0]+m[1]*n[2], m[0]*n[1]+m[1]*n[3],
          m[2]*n[0]+m[3]*n[2], m[2]*n[1]+m[3]*n[3],
          m[4]*n[0]+m[5]*n[2]+n[4], m[4]*n[1]+m[5]*n[3]+n[5]];
}
function runsFromContent(str,fonts){
  var runs=[], rects=[], lex=new PdfLexer(str,0), stack=[], ops=[];
  var ctm=[1,0,0,1,0,0], tm=null, tlm=null, leading=0, font=null, size=0;
  var tc=0, tw=0, th=1;
  /* Draw one string, advance the text position by its true width, and join it
     to the previous run when it continues the same line: touching → same word,
     a space-sized gap → a space, anything wider → a new cell. That is what
     turns glyph-at-a-time PDFs back into words and keeps table cells apart. */
  var show=function(raw){
    if(!tm||raw===undefined) return;
    var codes=glyphCodes(raw,font), text=decodeShown(raw,font);
    var adv=0;
    codes.forEach(function(c){
      adv+=(glyphWidth(c,font)/1000*size+tc+(!font||!font.twoByte?(c===32?tw:0):0))*th;
    });
    var m=mul(tm,ctm);
    var scale=Math.sqrt(m[0]*m[0]+m[1]*m[1])||1;
    var dir={x:m[0]/scale,y:m[1]/scale};
    var em=Math.abs(size)*scale||Math.abs(size)||1;
    var endTm=mul([1,0,0,1,adv,0],tm), me=mul(endTm,ctm);
    tm=endTm;
    if(!text) return;
    var last=runs[runs.length-1];
    if(last&&Math.abs(last.size-em)<0.6&&Math.abs(last.dir.x-dir.x)<0.01&&Math.abs(last.dir.y-dir.y)<0.01){
      var dx=m[4]-last.ex, dy=m[5]-last.ey;
      var along=dx*dir.x+dy*dir.y, perp=Math.abs(dx*dir.y-dy*dir.x);
      if(perp<0.35*em&&along>-0.35*em&&along<0.6*em){
        if(along>0.12*em&&!/\s$/.test(last.text)&&!/^\s/.test(text)) last.text+=' ';
        last.text+=text; last.ex=me[4]; last.ey=me[5];
        return;
      }
    }
    runs.push({x:m[4],y:m[5],ex:me[4],ey:me[5],dir:dir,size:em,text:text});
  };
  var kern=function(n){ if(tm) tm=mul([1,0,0,1,-n/1000*size*th,0],tm); };
  var num=function(v){ return typeof v==='number'?v:0; };
  while(lex.i<str.length){
    lex.ws();
    if(lex.i>=str.length) break;
    var c=str[lex.i];
    if(/[\/\[(<+\-.\d]/.test(c)){ ops.push(lex.value()); if(ops.length>40) ops.shift(); continue; }
    var opm=/^[A-Za-z'"*01]+/.exec(str.slice(lex.i,lex.i+8));
    if(!opm){ lex.i++; continue; }
    var op=opm[0]; lex.i+=op.length;
    switch(op){
      case 'q': stack.push(ctm.slice()); break;
      case 'Q': if(stack.length) ctm=stack.pop(); break;
      case 're':
        if(ops.length>=4){
          var rx=num(ops[ops.length-4]), ry=num(ops[ops.length-3]),
              rw=num(ops[ops.length-2]), rh=num(ops[ops.length-1]);
          var p1=[rx*ctm[0]+ry*ctm[2]+ctm[4], rx*ctm[1]+ry*ctm[3]+ctm[5]];
          var p2=[(rx+rw)*ctm[0]+(ry+rh)*ctm[2]+ctm[4], (rx+rw)*ctm[1]+(ry+rh)*ctm[3]+ctm[5]];
          rects.push({x1:p1[0],y1:p1[1],x2:p2[0],y2:p2[1]});
        }
        break;
      case 'cm': if(ops.length>=6) ctm=mul(ops.slice(-6).map(num),ctm); break;
      case 'BT': tm=[1,0,0,1,0,0]; tlm=tm.slice(); break;
      case 'ET': tm=tlm=null; break;
      case 'Tf':
        size=num(ops[ops.length-1]);
        var fn=ops[ops.length-2];
        font=fn&&fn.name&&fonts?fonts[fn.name]:null;
        break;
      case 'TL': leading=num(ops[ops.length-1]); break;
      case 'Tm': if(ops.length>=6){ tm=ops.slice(-6).map(num); tlm=tm.slice(); } break;
      case 'Td':
        if(tlm&&ops.length>=2){ tlm=mul([1,0,0,1,num(ops[ops.length-2]),num(ops[ops.length-1])],tlm); tm=tlm.slice(); }
        break;
      case 'TD':
        if(tlm&&ops.length>=2){
          leading=-num(ops[ops.length-1]);
          tlm=mul([1,0,0,1,num(ops[ops.length-2]),num(ops[ops.length-1])],tlm); tm=tlm.slice();
        }
        break;
      case 'T*': if(tlm){ tlm=mul([1,0,0,1,0,-leading],tlm); tm=tlm.slice(); } break;
      case 'Tc': tc=num(ops[ops.length-1]); break;
      case 'Tw': tw=num(ops[ops.length-1]); break;
      case 'Tz': th=num(ops[ops.length-1])/100||1; break;
      case 'Tj': case "'": case '"':
        if(op==='"'&&ops.length>=3){ tw=num(ops[ops.length-3]); tc=num(ops[ops.length-2]); }
        if(op!=='Tj'&&tlm){ tlm=mul([1,0,0,1,0,-leading],tlm); tm=tlm.slice(); }
        var sv=ops[ops.length-1];
        if(sv&&sv.str!==undefined) show(sv.str);
        break;
      case 'TJ':
        var arr=ops[ops.length-1];
        if(tm&&Array.isArray(arr)){
          arr.forEach(function(it){
            if(it&&it.str!==undefined) show(it.str);
            else if(typeof it==='number') kern(it);
          });
        }
        break;
    }
    ops.length=0;
  }
  return {runs:runs,rects:rects};
}

// A form field's value: UTF-16BE when it carries the byte-order mark, else Latin-1.
function fieldText(s){
  if(s.charCodeAt(0)===0xFE&&s.charCodeAt(1)===0xFF){
    var out='';
    for(var i=2;i+1<s.length;i+=2) out+=String.fromCharCode((s.charCodeAt(i)<<8)|s.charCodeAt(i+1));
    return out;
  }
  return s;
}
/* Page rotation → reading coordinates: vx left→right, vy top→bottom. */
function toReading(x,y,rot){
  rot=((rot||0)%360+360)%360;
  if(rot===90) return {vx:y,vy:x};
  if(rot===180) return {vx:-x,vy:y};
  if(rot===270) return {vx:-y,vy:-x};
  return {vx:x,vy:-y};
}
function groupLines(runs){
  var sorted=runs.slice().sort(function(a,b){ return a.vy-b.vy||a.vx-b.vx; });
  var lines=[], cur=null;
  sorted.forEach(function(r){
    var tol=Math.max(1.2,(r.size||9)*0.35);
    if(!cur||Math.abs(r.vy-cur.vy)>tol){ cur={vy:r.vy,runs:[]}; lines.push(cur); }
    cur.runs.push(r);
  });
  lines.forEach(function(l){
    l.runs.sort(function(a,b){return a.vx-b.vx;});
    l.text=l.runs.map(function(r){return r.text;}).join(' ').replace(/\s+/g,' ').trim();
  });
  return lines;
}

async function readPdf(arrayBuffer){
  var bytes=new Uint8Array(arrayBuffer);
  if(latin1(bytes.subarray(0,8)).indexOf('%PDF')<0) throw new Error('That file is not a PDF.');
  var objs=await pdfObjects(bytes);
  var all=objs.all;
  // Find pages through the catalogue; fall back to any page-shaped object.
  var pageRefs=[];
  var catalog=null;
  Object.keys(all).forEach(function(k){
    var v=all[k].value;
    if(v&&v.Type&&v.Type.name==='Catalog'&&!catalog) catalog=v;
  });
  var resolve=function(v){ return v&&v.ref!==undefined?(all[v.ref]||{}).value:v; };
  var walk=function(node,inherited,depth){
    node=resolve(node);
    if(!node||depth>32) return;
    var inh={Resources:node.Resources||inherited.Resources,Rotate:node.Rotate!==undefined?node.Rotate:inherited.Rotate};
    if(node.Type&&node.Type.name==='Page'){ pageRefs.push({dict:node,inh:inh}); return; }
    var kids=resolve(node.Kids);
    if(Array.isArray(kids)) kids.forEach(function(k){ walk(k,inh,depth+1); });
  };
  if(catalog) walk(catalog.Pages,{},0);
  if(!pageRefs.length) Object.keys(all).forEach(function(k){
    var v=all[k].value;
    if(v&&v.Type&&v.Type.name==='Page') pageRefs.push({dict:v,inh:{Resources:v.Resources,Rotate:v.Rotate}});
  });
  var pages=[];
  for(var i=0;i<pageRefs.length;i++){
    var pd=pageRefs[i].dict, inh=pageRefs[i].inh;
    var rot=pd.Rotate!==undefined?pd.Rotate:(inh.Rotate||0);
    // fonts
    var res=resolve(pd.Resources)||resolve(inh.Resources)||{};
    var fontDict=resolve(res.Font)||{}, fonts={};
    var keys=Object.keys(fontDict);
    for(var fk=0;fk<keys.length;fk++) fonts[keys[fk]]=await buildFont(objs,resolve(fontDict[keys[fk]]));
    // content
    var contents=pd.Contents, parts=[];
    var list=Array.isArray(resolve(contents))?resolve(contents):[contents];
    for(var ci=0;ci<list.length;ci++){
      var ref=list[ci];
      var o=ref&&ref.ref!==undefined?all[ref.ref]:null;
      if(!o) continue;
      try{ var data=await objs.decoded(o); if(data) parts.push(latin1(data)); }catch(e){}
    }
    var drawn=runsFromContent(parts.join('\n'),fonts);
    var runs=drawn.runs;
    // Fillable PDFs keep typed values in form fields, not in the page text.
    var annots=resolve(pd.Annots);
    if(Array.isArray(annots)) annots.forEach(function(a){
      a=resolve(a);
      if(!a||!a.Subtype||a.Subtype.name!=='Widget') return;
      var v=resolve(a.V), rect=resolve(a.Rect);
      if(!Array.isArray(rect)||rect.length<4||v===undefined||v===null) return;
      var text=typeof v==='number'?String(v):v.str!==undefined?fieldText(v.str):v.name!==undefined?v.name:'';
      text=String(text).trim();
      if(!text) return;
      var h=Math.abs(rect[3]-rect[1]);
      runs.push({x:Math.min(rect[0],rect[2])+2,y:Math.min(rect[1],rect[3])+h*0.3,
        ex:Math.max(rect[0],rect[2]),ey:Math.min(rect[1],rect[3])+h*0.3,
        dir:{x:1,y:0},size:Math.max(6,h*0.6),text:text,field:true});
    });
    runs.forEach(function(r){ var v=toReading(r.x,r.y,rot); r.vx=v.vx; r.vy=v.vy; });
    runs=runs.filter(function(r){ return r.text.trim()!==''; });
    // Thin, wide rectangles are the table's row rules — they mark where one
    // guest's cells end and the next begin.
    var rules=[];
    drawn.rects.forEach(function(q){
      var a=toReading(q.x1,q.y1,rot), b=toReading(q.x2,q.y2,rot);
      var vy1=Math.min(a.vy,b.vy), vy2=Math.max(a.vy,b.vy);
      var vx1=Math.min(a.vx,b.vx), vx2=Math.max(a.vx,b.vx);
      if(vy2-vy1<=3&&vx2-vx1>=60) rules.push({vy:(vy1+vy2)/2,from:vx1,to:vx2});
    });
    rules.sort(function(p,q){return p.vy-q.vy;});
    pages.push({runs:runs,rules:rules,lines:groupLines(runs),rotation:rot});
  }
  if(!pages.length) throw new Error('No readable pages — the PDF may be a scan with no text layer.');
  var text=pages.map(function(p){return p.lines.map(function(l){return l.text;}).join('\n');}).join('\n\n');
  if(!text.replace(/\s/g,'')) throw new Error('No text found — this looks like a scanned PDF, so the data cannot be read automatically.');
  return {pages:pages,text:text};
}

/* ── 11. PDF rooming list → rooms ───────────────────────────────────────── */
var NAME_RE=/^([A-ZÀ-Þ][A-ZÀ-Þ'’\-\.]*(?:\s+[A-ZÀ-Þ][A-ZÀ-Þ'’\-\.]*)*)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’\-]*(?:\s+[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’\-]*)?)\s+(Mr|Mrs|Ms|Miss|Mme|M|Dr|Prof)\.?\s*(?:\((\d+)\))?\s*(?:\(([^)]+)\))?\s*$/;
var ROLE_RE=/tour\s*(director|leader|manager)|^guide$|^driver$|chauffeur/i;
function parseGuestCell(text){
  var t=String(text||'').replace(/\s+/g,' ').trim();
  var m=NAME_RE.exec(t);
  if(!m) return null;
  var role='';
  if(m[5]){
    var r=m[5].trim();
    if(ROLE_RE.test(r)) role=/director/i.test(r)?'tour director':/leader|manager/i.test(r)?'tour leader'
      :/guide/i.test(r)?'guide':'driver';
    else return {occ:newOcc({title:normTitle(m[3]),surname:upperName(m[1]),first:fullFirstName(m[2]),note:r})};
  }
  return {occ:newOcc({title:normTitle(m[3]),surname:upperName(m[1]),first:fullFirstName(m[2]),role:role})};
}
// "Allergies: X | Meal Considerations: Y; OUI Insurance" → the parts that belong
// on a rooming list, with the operator's own admin text kept aside.
function splitNote(text){
  var out={diet:'',allergy:'',note:'',admin:''};
  String(text||'').split(/\s*[|;]\s*/).forEach(function(seg){
    var t=seg.replace(/\s+/g,' ').trim();
    if(!t) return;
    if(/^allerg/i.test(t)) out.allergy=joinNotes(out.allergy,t.replace(/^allergies?\s*:\s*/i,''));
    else if(/^(meal considerations?|dietary|diet|meal)\s*:/i.test(t))
      out.diet=joinNotes(out.diet,t.replace(/^[^:]*:\s*/,''));
    else if(/^(physical limitations?|mobility)\s*:/i.test(t))
      out.note=joinNotes(out.note,t.replace(/^[^:]*:\s*/,''));
    else out.admin=joinNotes(out.admin,t);
  });
  return out;
}
function parsePdfRooms(page){
  var runs=page.runs.slice().sort(function(a,b){return a.vy-b.vy||a.vx-b.vx;});
  var headerVy=null, endVy=null, nameVx=null, warnings=[], totals={};
  runs.forEach(function(r){
    var t=r.text.replace(/\s+/g,' ').trim();
    if(headerVy===null&&/guest\s*names?/i.test(t)){ headerVy=r.vy; nameVx=r.vx; }
    if(/^total\s+(guests?|rooms?)\b/i.test(t)){
      if(endVy===null||r.vy<endVy) endVy=r.vy;
      var g=/total\s+guests?\s*:?\s*(\d+)/i.exec(t); if(g) totals.guests=+g[1];
      var rm=/total\s+rooms?\s*:?\s*(.+)$/i.exec(t); if(rm) totals.rooms=rm[1].trim();
    }
  });
  if(headerVy===null) return {rooms:[],warnings:['No "Guest Names" heading found in this PDF.'],totals:totals};
  var body=runs.filter(function(r){
    return r.vy>headerVy+1&&(endVy===null||r.vy<endVy-1);
  });
  var types=[], beddings=[], guests=[], notes=[];
  body.forEach(function(r){
    var t=r.text.replace(/\s+/g,' ').trim();
    if(!t) return;
    var bed=/^(\d+)\s*beds?$/i.exec(t);
    if(bed){ beddings.push({vy:r.vy,beds:+bed[1]}); return; }
    var ty=/^(twin|single|double|triple|quad|quadruple)$/i.exec(t);
    if(ty){ types.push({vy:r.vy,type:normType(ty[1],'')}); return; }
    var g=parseGuestCell(t);
    if(g){ guests.push({vy:r.vy,vx:r.vx,occ:g.occ}); return; }
    notes.push({vy:r.vy,vx:r.vx,size:r.size,text:t});
  });
  if(!types.length||!guests.length)
    return {rooms:[],warnings:['This PDF does not look like a rooming list table.'],totals:totals};

  // The table's row rules say which guest a note belongs to; without them, fall
  // back to stitching wrapped lines together by proximity.
  var rules=(page.rules||[]).map(function(r){return r.vy;})
    .filter(function(vy){return vy>headerVy&&(endVy===null||vy<endVy);});
  var bandOf=function(vy){
    var lo=0;
    for(var i=0;i<rules.length;i++){ if(rules[i]<=vy+0.5) lo=i+1; else break; }
    return lo;
  };
  notes.sort(function(a,b){return a.vx-b.vx||a.vy-b.vy;});
  var paras=[], cur=null;
  notes.forEach(function(n){
    var band=rules.length?bandOf(n.vy):null;
    var same=cur&&Math.abs(n.vx-cur.vx)<2&&(rules.length
      ? band===cur.band
      : n.vy-cur.lastVy<=Math.max(11,(n.size||8)*1.6));
    if(same){ cur.text+=' '+n.text; cur.lastVy=n.vy; cur.vyEnd=n.vy; }
    else { cur={vx:n.vx,vy:n.vy,vyEnd:n.vy,lastVy:n.vy,band:band,text:n.text}; paras.push(cur); }
  });

  // Each type cell is one room; guests fill them in order, to capacity.
  var rooms=[], gi=0;
  types.forEach(function(t){
    var beds=null, best=1e9;
    beddings.forEach(function(b){ var d=Math.abs(b.vy-t.vy); if(d<best){best=d;beds=b;} });
    var type=t.type;
    if(type!=='Single'&&beds&&best<26) type=beds.beds===1?'Double':beds.beds>=3?'Triple':'Twin';
    var room=newRoom(type,'');
    room.vy=t.vy;
    var cap=CAPACITY[type]||2;
    for(var k=0;k<cap&&gi<guests.length;k++){ room.occupants.push(guests[gi].occ); room.guests=(room.guests||[]).concat([guests[gi]]); gi++; }
    rooms.push(room);
  });
  while(gi<guests.length){ // more guests than the type cells accounted for
    var extra=newRoom('Single','');
    extra.occupants.push(guests[gi].occ); extra.guests=[guests[gi]]; gi++;
    rooms.push(extra);
    warnings.push('A guest was found with no room type beside them — check the last room.');
  }
  // Notes attach to the guest sharing their band, else to the nearest guest.
  paras.forEach(function(p){
    var mid=(p.vy+p.vyEnd)/2, best=null, bestD=1e9;
    if(rules.length){
      var band=p.band;
      guests.forEach(function(g){ if(best===null&&bandOf(g.vy)===band) best=g; });
      if(best){ bestD=0; }
    }
    if(!best) guests.forEach(function(g){ var d=Math.abs(g.vy-mid); if(d<bestD){bestD=d;best=g;} });
    if(!best||bestD>40) return;
    var parts=splitNote(p.text);
    if(parts.diet) best.occ.diet=joinNotes(best.occ.diet,parts.diet);
    if(parts.allergy) best.occ.allergy=joinNotes(best.occ.allergy,parts.allergy);
    if(parts.note) best.occ.note=joinNotes(best.occ.note,parts.note);
    if(parts.admin) best.admin=joinNotes(best.admin||'',parts.admin);
  });
  rooms.forEach(function(r){
    var src=[], seen=[];
    (r.guests||[]).forEach(function(g){
      if(!g.admin||seen.indexOf(g.admin)>=0) return;
      seen.push(g.admin); src.push(g.admin);
    });
    r.src=src.join('  ·  ');
    delete r.guests; delete r.vy;
    // A guest sitting far from its room's type cell means the fill may have slipped.
  });
  if(totals.guests){
    var pax=rooms.reduce(function(a,r){return a+r.occupants.length;},0);
    if(pax!==totals.guests&&pax!==totals.guests+1)
      warnings.push('The PDF says '+totals.guests+' guests; '+pax+' were read. Check the rooms below.');
  }
  return {rooms:rooms,warnings:warnings,totals:totals};
}
/* ── 12. Syltours "Liste chambre" (French, fillable) ─────────────────────
   Numbered rows: "1  D  Mme ALLEMAND FLORENCE  01/11/1970", the second guest
   on the next line; S / D / TW / TR / Q type codes; TL marks the tour leader. */
var SYL_TYPE={S:'Single',D:'Double',TW:'Twin',T:'Twin',TR:'Triple',Q:'Quadruple',QD:'Quadruple'};
var SYL_ROLE={TL:'tour leader',TD:'tour director',GUIDE:'guide',GL:'guide',CH:'driver'};
function sylPerson(cell){
  var t=String(cell||'').replace(/\s+/g,' ').trim();
  var m=/^(Mme|Mlle|Mr|M\.?|Mrs|Ms|Dr)\s+(.+)$/i.exec(t);
  if(!m) return null;
  var rest=m[2].trim(), role='';
  var tail=/\s+(TL|TD|GL|GUIDE|CH)$/i.exec(rest);
  if(tail){ role=SYL_ROLE[tail[1].toUpperCase()]||''; rest=rest.slice(0,tail.index).trim(); }
  var parts=rest.split(' ');
  var first=parts.length>1?parts.pop():'';
  return newOcc({title:normTitle(m[1]),surname:upperName(parts.join(' ')),first:fullFirstName(first),role:role});
}
function parseSyltours(pdf){
  var rooms=[], cur=null, totals={}, ref='', subtitle='', warnings=[];
  pdf.pages.forEach(function(p){
    p.lines.forEach(function(l){
      var cells=l.runs.map(function(r){return r.text.replace(/\s+/g,' ').trim();}).filter(Boolean);
      if(!cells.length) return;
      var gi=cells.indexOf('Groupe :');
      if(gi>=0&&cells[gi+1]&&!ref){ var rm=/\b(\d{2}\/\d{3,5})\b/.exec(cells[gi+1]); ref=rm?rm[1]:cells[gi+1]; }
      var dm=/^Destination\s+(.+?)\s+du\s+(\S+)\s+au\s+(\S+)/i.exec(l.text);
      if(dm&&!subtitle) subtitle=titleCase(dm[1])+' · '+dm[2]+' – '+dm[3];
      if(cells[0]==='ROOMING'){
        for(var i=1;i<cells.length-1;i++){
          var k=/^(Single|Double|Twin|Triple|Quad|Pax)\s*:$/i.exec(cells[i]);
          if(k&&/^\d+$/.test(cells[i+1])) totals[k[1].toLowerCase()]=+cells[i+1];
        }
        return;
      }
      // A numbered row opens a room; the type code sits in the next cell.
      if(/^\d{1,3}$/.test(cells[0])&&cells[1]&&SYL_TYPE[cells[1].toUpperCase()]){
        cur=newRoom(SYL_TYPE[cells[1].toUpperCase()],'Room '+cells[0]);
        rooms.push(cur);
        cells=cells.slice(2);
      }
      if(!cur) return;
      var who=sylPerson(cells[0]);
      if(!who) return;
      cells.slice(1).forEach(function(c){
        var r=SYL_ROLE[c.toUpperCase()]; if(r) who.role=r;
      });
      cur.occupants.push(who);
    });
  });
  var pax=rooms.reduce(function(a,r){return a+r.occupants.length;},0);
  if(totals.pax&&totals.pax!==pax) warnings.push('The PDF says '+totals.pax+' passengers; '+pax+' were read. Check the rooms below.');
  var stated=[];
  ['single','double','twin','triple','quad'].forEach(function(k){ if(totals[k]) stated.push(totals[k]+' '+k); });
  return {layout:'syltours',rooms:rooms,warnings:warnings,ref:ref,subtitle:subtitle,
    stated:stated.length?stated.join(', ')+(totals.pax?' — '+totals.pax+' pax':''):''};
}

/* ── 13. SRC Reizen "Roominglist" (Dutch, landscape, one table per room) ───
   "Twin room | (confirmed)  26001350  DEF  Mr. D (Derk) Gol  12-07-1962 …",
   a second guest on the next line, then optional Preference / Essence /
   Remark blocks whose lines are attributed with "- Mrs. G (Gerarda) Bouwma". */
var SRC_TYPE=/^(single|twin|double|triple|quad\w*)\s+room(\s+for\s+single\s+use)?\s*(?:\||$)/i;
function srcPerson(text){
  var t=String(text||'').replace(/^-\s*/,'').replace(/\s+/g,' ').trim();
  var m=/^(Mr|Mrs|Ms|Miss|Mw|Dhr|Dr)\.?\s+(.+)$/i.exec(t);
  if(!m) return null;
  var rest=m[2].trim(), first='', surname='';
  var p=/\(([^)]+)\)\s*(.*)$/.exec(rest);
  if(p){ first=p[1]; surname=p[2]; }
  else {
    // No given name in brackets: drop initials, first word is the given name.
    var words=rest.split(' ').filter(function(w){ return !/^([A-Z]\.?){1,4}$/.test(w); });
    first=words.length>1?words.shift():'';
    surname=words.join(' ');
  }
  var title=/^mrs|^mw/i.test(m[1])?'Mrs':/^ms|^miss/i.test(m[1])?'Ms':/^dr/i.test(m[1])?'Dr':'Mr';
  return newOcc({title:title,surname:upperName(surname),first:fullFirstName(first)});
}
function srcClassify(text){
  if(/allerg/i.test(text)) return 'allergy';
  if(/vegetar|vegan|fish|meat|gluten|lactose|dairy|diet|food|halal|kosher|nut|shellfish|seafood|meal/i.test(text)) return 'diet';
  return 'note';
}
function parseSrc(pdf){
  var rooms=[], cur=null, section=null, pending=[], totals={}, warnings=[], ref='', subtitle='';
  var guideRoom=null, leader=null, expectLeader=false, arrival='';
  var sameGuest=function(o,p){
    return p&&o.surname===p.surname&&(!p.first||!o.first||o.first===p.first);
  };
  var flushRemark=function(){
    if(section==='remark'&&pending.length&&cur) cur.src=joinNotes(cur.src,pending.join(' '));
    pending=[];
  };
  pdf.pages.forEach(function(page){
    page.lines.forEach(function(l){
      var cells=l.runs.map(function(r){return r.text.replace(/\s+/g,' ').trim();}).filter(Boolean);
      var text=l.text.trim();
      if(!cells.length) return;
      if(/^SRC Reizen|^\+\d|info@|^Rooms$|^Tour information|^Flight schedule|^[A-Z]{3} - [A-Z]{3}/i.test(text)) return;
      var tm=/^Roominglist\s+(.+?)\s*\|\s*(.+)$/i.exec(text);
      if(tm){ subtitle=tm[1]; ref=tm[2]; return; }
      if(cells[0]==='Arrival date'){ arrival=cells[1]||''; return; }
      if(cells[0]==='Participants'&&/^\d+$/.test(cells[1]||'')){ totals.guests=+cells[1]; return; }
      if(cells[0]==='Guides'&&/^\d+$/.test(cells[1]||'')){ totals.guides=+cells[1]; return; }
      if(cells[0]==='Room'){ flushRemark(); section=null; return; }   // column headings
      if(/^Tourleader\s*:?$/i.test(text)){ expectLeader=true; return; }
      if(expectLeader){
        expectLeader=false;
        var who=srcPerson(text.split(',')[0]);
        var tel=/tel\.?\s*(?:no\.?)?\s*([+\d][\d\s()\-]{6,}\d)/i.exec(text);
        if(who){ who.role='tour leader'; who.tel=tel?tel[1].trim():''; leader=who; }
        return;
      }
      if(/^\d+\s*x\s+single room tourguide/i.test(text)){
        flushRemark(); section=null;
        guideRoom=newRoom('Single','Tour guide room'); rooms.push(guideRoom); cur=guideRoom;
        return;
      }
      var tp=SRC_TYPE.exec(cells[0]);
      if(tp&&cells.length>1){
        flushRemark(); section=null;
        var kind=tp[1].toLowerCase(), dsu=!!tp[2];
        var type=dsu?'Single':kind==='single'?'Single':kind==='twin'?'Twin':kind==='double'?'Double':
          kind==='triple'?'Triple':'Quadruple';
        cur=newRoom(type,cells[1]?'Booking '+cells[1]:'');
        rooms.push(cur);
        var guest=null;
        cells.slice(1).some(function(c){ guest=srcPerson(c); return !!guest; });
        if(guest){ if(dsu) guest.note='double room for single use'; cur.occupants.push(guest); }
        return;
      }
      var sec=/^(Preference|Essence|Remark)$/i.exec(cells[0]);
      if(sec){
        flushRemark();
        section=sec[1].toLowerCase();
        var rest=cells.slice(1).join(' ');
        if(rest) pending.push(rest);
        return;
      }
      if(/^-\s/.test(text)&&cur){          // attribution: the lines above belong to this guest
        var named=srcPerson(text), target=null;
        cur.occupants.forEach(function(o){ if(!target&&sameGuest(o,named)) target=o; });
        target=target||cur.occupants[cur.occupants.length-1];
        if(target) pending.forEach(function(t){
          var kind=section==='essence'?'note':srcClassify(t);
          if(kind==='diet') target.diet=joinNotes(target.diet,t);
          else if(kind==='allergy') target.allergy=joinNotes(target.allergy,t.replace(/^allergies?\s*:\s*/i,''));
          else target.note=joinNotes(target.note,t);
        });
        pending=[];
        return;
      }
      if(section){ pending.push(text); return; }
      // Second guest in a shared room: a name (and date of birth) on its own line.
      if(cur&&cur!==guideRoom){
        var more=srcPerson(cells[0]);
        if(more) cur.occupants.push(more);
      }
    });
  });
  flushRemark();
  if(guideRoom){
    guideRoom.occupants=[leader||newOcc({surname:'TOUR GUIDE',role:'guide'})];
  } else if(leader){
    var lr=newRoom('Single','Tour leader'); lr.occupants.push(leader); rooms.push(lr);
  }
  rooms=rooms.filter(function(r){return r.occupants.length;});
  var guests=rooms.reduce(function(a,r){return a+r.occupants.filter(function(o){return !o.role;}).length;},0);
  if(totals.guests&&totals.guests!==guests)
    warnings.push('The PDF says '+totals.guests+' participants; '+guests+' were read. Check the rooms below.');
  return {layout:'src',rooms:rooms,warnings:warnings,ref:ref,
    subtitle:subtitle+(arrival?' · arrival '+arrival:''),
    stated:(totals.guests?totals.guests+' participants':'')+(totals.guides?' + '+totals.guides+' guide':'')};
}

/* ── 13b. Participant list (Partance / CGRET style, French) ────────────────
   One row per booking, not per room: "ALBERT Jean-Pierre & POLLET-VILLARD
   Marie-Josephe | 2 | CGRET | mail | phone | remarks". A booking of two is a
   room; a booking of one is a single unless the remarks pair them up:
   "Partage une chambre TWIN avec Jacqueline DOLJANSKY". */
function foldName(s){
  return String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toUpperCase().replace(/[^A-Z]+/g,' ').trim();
}
function isUpperToken(w){ return /[A-ZÀ-Þ]/.test(w)&&w===w.toUpperCase()&&w.replace(/[^A-Za-zÀ-ÿ]/g,'').length>=2; }
// "ALBERT Jean-Pierre & POLLET-VILLARD Marie-Josephe" / "CHOLLEY François & Nadine"
function splitBookingNames(cell){
  var people=[], lastSurname='';
  String(cell||'').split(/\s*&\s*|\s+et\s+/).forEach(function(part){
    var words=part.replace(/\s+/g,' ').trim().split(' ').filter(Boolean);
    if(!words.length) return;
    var sur=[];
    while(words.length&&isUpperToken(words[0])) sur.push(words.shift());
    var surname=sur.length?sur.join(' '):lastSurname;
    if(sur.length) lastSurname=surname;
    people.push(newOcc({surname:upperName(surname),first:fullFirstName(words.join(' '))}));
  });
  return people;
}
// Does "Jacqueline DOLJANSKY" name this guest (DOLJANSKY-SIDI Jacqueline)?
function namesGuest(target,o){
  var t=foldName(target).split(' '), sur=foldName(o.surname).split(' '), first=foldName(o.first);
  var surHit=t.some(function(w){ return w.length>1&&sur.indexOf(w)>=0; });
  var firstHit=!first||t.some(function(w){ return first.split(' ').indexOf(w)>=0; });
  return surHit&&firstHit;
}
function parseParticipants(pdf){
  var bookings=[], warnings=[], total=0, ref='', title='', dates='', inTable=false, done=false;
  pdf.pages.forEach(function(page){
    page.lines.forEach(function(l){
      var cells=l.runs.map(function(r){return r.text.replace(/\s+/g,' ').trim();}).filter(Boolean);
      var text=l.text.trim();
      if(!cells.length) return;
      var cp=/codeproduit=([A-Z0-9]+)/i.exec(text); if(cp) ref=cp[1];
      if(!inTable){
        if(/^Noms?$/i.test(cells[0])&&cells.some(function(c){return /^nombre$|^nb\b|^pax$/i.test(c);})){ inTable=true; return; }
        if(/^(du|from)\s.+\d{4}$/i.test(text)&&!dates) dates=text;
        else if(!title&&text.length<60&&!/^\d/.test(text)) title=text;
        return;
      }
      if(done) return;
      if(/^total/i.test(cells[0])){ total=+(cells[1]||0)||0; done=true; return; }
      var n=-1;
      cells.some(function(c,i){ if(i>0&&/^\d{1,2}$/.test(c)){ n=i; return true; } return false; });
      if(n<0) return;
      var people=splitBookingNames(cells.slice(0,n).join(' '));
      if(!people.length) return;
      var size=+cells[n];
      var rest=cells.slice(n+1);
      var origin=rest.length&&!/@|\d/.test(rest[0])?rest.shift():'';
      var remarks=rest.filter(function(c){ return !/@/.test(c)&&!/^[+\d][\d\s().\-]{6,}$/.test(c); }).join(' ');
      bookings.push({people:people,size:size,origin:origin,remarks:remarks});
    });
  });
  // Pair the singles who say they share.
  var rooms=[], used=[];
  bookings.forEach(function(b,i){
    if(used[i]) return;
    used[i]=true;
    var room=newRoom('', b.origin?b.origin:'');
    room.occupants=b.people.slice();
    var share=/partag\w*\s+(?:une\s+)?chambre\s+(twin|twn|double|dbl|triple)?\s*avec\s+(.+)$/i.exec(b.remarks)||
              /shar\w*\s+(?:a\s+)?(twin|double|triple)?\s*(?:room\s+)?with\s+(.+)$/i.exec(b.remarks);
    if(share){
      var target=share[2].trim(), found=-1;
      bookings.forEach(function(o,j){
        if(found<0&&!used[j]&&o.people.some(function(p){ return namesGuest(target,p); })) found=j;
      });
      if(found>=0){
        used[found]=true;
        room.occupants=room.occupants.concat(bookings[found].people);
        room.type=normType(share[1]||'','')||'Twin';
      } else {
        room.occupants[0].note=joinNotes(room.occupants[0].note,'shares with '+target+' — not found in the list');
        warnings.push(b.people[0].surname+' shares with '+target+', who is not in the list.');
      }
    } else if(b.remarks){
      room.occupants[room.occupants.length-1].note=joinNotes(room.occupants[room.occupants.length-1].note,b.remarks);
    }
    var n=room.occupants.length;
    if(!room.type) room.type=n===1?'Single':n===2?'Double':n===3?'Triple':'Quadruple';
    rooms.push(room);
  });
  var people=rooms.reduce(function(a,r){return a+r.occupants.length;},0);
  if(total&&total!==people) warnings.push('The PDF says '+total+' participants; '+people+' were read. Check the rooms below.');
  warnings.push('This list gives no Mr/Mrs and does not say double or twin for couples — couples are set as Double. Change any below.');
  return {layout:'participants',rooms:rooms,warnings:warnings,ref:ref,
    subtitle:[title.replace(/\s*:\s*/,' · ').replace(/\s*\/\s*/g,' / '),dates.replace(/^Du\b/,'du')].filter(Boolean).join(' · '),
    stated:total?total+' participants':''};
}

/* ── 14. Which PDF is this? ─────────────────────────────────────────────── */
function detectPdfLayout(pdf){
  var t=pdf.text||'';
  if(/Bookingno\.?/i.test(t)&&/Participants/i.test(t)) return 'src';
  if(/LISTE CHAMBRE|Legende\s*:\s*S\s*=\s*Single/i.test(t)) return 'syltours';
  if(/^Noms?\b.*\bnombre\b/im.test(t)) return 'participants';
  if(/Guest\s*Names/i.test(t)) return 'odysseys';
  return 'unknown';
}
function pdfSubtitle(page){
  var l=(page.lines[0]||{}).text||'';
  var t=l.replace(/\b[A-Z]{2,6}-\d{2,4}\b/g,'')
         .replace(/\b\d{1,2}[-\/][A-Za-z]{3,9}[-\/]\d{2,4}\b/g,'')
         .replace(/\b\d{1,2}[-\/]\d{1,2}[-\/]\d{2,4}\b/g,'')
         .replace(/\s{2,}/g,' ').trim();
  return t.length>3&&t.length<60?t:'';
}
function parsePdf(pdf){
  var layout=detectPdfLayout(pdf);
  if(layout==='src') return parseSrc(pdf);
  if(layout==='syltours') return parseSyltours(pdf);
  if(layout==='participants') return parseParticipants(pdf);
  // Odysseys-style tables are read page by page — each page has its own rules.
  var rooms=[], warnings=[], totals={};
  pdf.pages.forEach(function(p){
    var r=parsePdfRooms(p);
    if(r.rooms.length){ rooms=rooms.concat(r.rooms); warnings=warnings.concat(r.warnings); }
    if(r.totals&&(r.totals.guests||r.totals.rooms)) totals=r.totals;
  });
  if(!rooms.length&&layout==='unknown') warnings=['This PDF layout was not recognised.'];
  return {layout:rooms.length?'odysseys':'unknown',rooms:rooms,warnings:warnings,
    ref:pdfReference(pdf.pages[0]),subtitle:pdfSubtitle(pdf.pages[0]),
    stated:[totals.guests?totals.guests+' guests':'',totals.rooms||''].filter(Boolean).join(', ')};
}

function pdfReference(page){
  var lines=page.lines||[];
  for(var i=0;i<Math.min(lines.length,6);i++){
    var m=/\b([A-Z]{2,6}-\d{2,4})\b/.exec(lines[i].text);
    if(m) return m[1];
  }
  return '';
}

root.RL={unzip:unzip,zipStore:zipStore,readWorkbook:readWorkbook,detect:detect,
  parseSheetToRooms:parseSheetToRooms,parseMapped:parseMapped,buildDoc:buildDoc,docToText:docToText,
  buildDocx:buildDocx,buildDocumentXml:buildDocumentXml,roomLine:roomLine,runsText:runsText,
  logoFromDataUri:logoFromDataUri,imageSize:imageSize,dataUriToBytes:dataUriToBytes,
  letterheadMetrics:letterheadMetrics,composeHeaderBand:composeHeaderBand,composeFooterBand:composeFooterBand,
  readPdf:readPdf,parsePdfRooms:parsePdfRooms,pdfReference:pdfReference,splitNote:splitNote,
  parsePdf:parsePdf,detectPdfLayout:detectPdfLayout,pdfSubtitle:pdfSubtitle,sheetHeaderInfo:sheetHeaderInfo,
  TYPES:TYPES,CAPACITY:CAPACITY,normType:normType,normTitle:normTitle,titleCase:titleCase,
  numToCol:numToCol,newRoom:newRoom,newOcc:newOcc,escXml:escXml};
})(typeof globalThis!=='undefined'?globalThis:this);
//===CORE-END===

/* ══════════════════════════════════════════════════════════════════════════
   UI
   ══════════════════════════════════════════════════════════════════════════ */
(function(){
'use strict';
if(typeof document==='undefined') return;
var $=function(s){return document.querySelector(s);};
var el=function(tag,attrs,kids){
  var n=document.createElement(tag);
  if(attrs) Object.keys(attrs).forEach(function(k){
    if(k==='text') n.textContent=attrs[k];
    else if(k==='html') n.innerHTML=attrs[k];
    else if(k.slice(0,2)==='on') n.addEventListener(k.slice(2),attrs[k]);
    else if(attrs[k]!=null&&attrs[k]!==false) n.setAttribute(k,attrs[k]===true?'':attrs[k]);
  });
  (kids||[]).forEach(function(k){ if(k) n.appendChild(k); });
  return n;
};
var state={rooms:[],sheets:[],sheetIndex:0,det:null,fileName:'',kind:'xlsx',pdf:null,pdfPage:0,totals:{},customLogo:'',customBanner:'',composedBand:'',footerBand:''};
var LS='jor.rooming.v1';

function toast(msg){
  var t=$('#toast'); t.textContent=msg; t.classList.add('on');
  clearTimeout(toast._t); toast._t=setTimeout(function(){t.classList.remove('on');},2200);
}
function prefs(){
  try{ return JSON.parse(localStorage.getItem(LS)||'{}'); }catch(e){ return {}; }
}
function savePrefs(){
  try{
    localStorage.setItem(LS,JSON.stringify({title:$('#fTitle').value,
      logo:$('#cLogo').checked, logoSize:$('#fLogoSize').value, customLogo:state.customLogo||'',
      banner:$('#cBanner').checked, customBanner:state.customBanner||'',
      style:$('#fStyle').value, contact:$('#fContact').value, site:$('#fSite').value}));
  }catch(e){}
}
function loadPrefs(){
  var p=prefs();
  if(p.title) $('#fTitle').value=p.title;
  if(p.logo===false) $('#cLogo').checked=false;
  if(p.logoSize) $('#fLogoSize').value=p.logoSize;
  if(p.customLogo) state.customLogo=p.customLogo;
  if(p.banner===false) $('#cBanner').checked=false;
  if(p.customBanner) state.customBanner=p.customBanner;
  if(p.style) $('#fStyle').value=p.style;
  if(p.contact!==undefined) $('#fContact').value=p.contact;
  if(p.site) $('#fSite').value=p.site;
  applyLogo();
}
/* ── logo ───────────────────────────────────────────────────────────────── */
function logoUri(){ return state.customLogo||(typeof JOR_LOGO!=='undefined'?JOR_LOGO:''); }
function bannerUri(){ return state.customBanner||(typeof JOR_PHOTO!=='undefined'?JOR_PHOTO:''); }
function badgeUri(){ return typeof JOR_BADGE!=='undefined'?JOR_BADGE:''; }
// What actually goes on the page: the photograph with the marks laid over it.
function bandUri(){ return state.composedBand||bannerUri(); }
function markUri(){ return typeof JOR_MARK!=='undefined'?JOR_MARK:''; }
function footMarkUri(){ return markUri(); }   // same mark as the header, reversed white
function footerBandUri(){ return state.footerBand||''; }
function rebuildBand(){
  var banner=bannerUri();
  var marks=$('#cLogo').checked;
  RL.composeFooterBand(marks?footMarkUri():'')
    .then(function(uri){ state.footerBand=uri; renderPreview(); })
    .catch(function(){});
  if(!banner){ state.composedBand=''; renderPreview(); return; }
  RL.composeHeaderBand(banner,marks?markUri():'',marks?badgeUri():'')
    .then(function(uri){ state.composedBand=uri; renderPreview(); })
    .catch(function(){ state.composedBand=banner; renderPreview(); });
}
function applyLogo(){
  var uri=logoUri();
  if(uri) $('#brandLogo').src=uri;
  $('#btnLogoReset').hidden=!state.customLogo;
  $('#btnBannerReset').hidden=!state.customBanner;
  rebuildBand();
}
$('#btnBanner').addEventListener('click',function(){ $('#bannerFile').click(); });
$('#bannerFile').addEventListener('change',function(){
  var f=$('#bannerFile').files[0];
  if(!f) return;
  var fr=new FileReader();
  fr.onload=function(){ state.customBanner=String(fr.result); savePrefs(); applyLogo(); toast('Banner updated'); };
  fr.readAsDataURL(f);
});
$('#btnBannerReset').addEventListener('click',function(){
  state.customBanner=''; savePrefs(); applyLogo(); toast('Back to the islands banner');
});
$('#btnLogo').addEventListener('click',function(){ $('#logoFile').click(); });
$('#logoFile').addEventListener('change',function(){
  var f=$('#logoFile').files[0];
  if(!f) return;
  var fr=new FileReader();
  fr.onload=function(){
    state.customLogo=String(fr.result);
    savePrefs(); applyLogo(); toast('Logo updated');
  };
  fr.readAsDataURL(f);
});
$('#btnLogoReset').addEventListener('click',function(){
  state.customLogo=''; savePrefs(); applyLogo(); toast('Back to the JOR logo');
});
['cLogo','fLogoSize','cBanner','fStyle'].forEach(function(id){
  $('#'+id).addEventListener('change',function(){
    if(id==='cLogo') rebuildBand(); else renderPreview();
    savePrefs();
  });
});

/* ── file intake ────────────────────────────────────────────────────────── */
var drop=$('#drop'), fileInput=$('#file');
drop.addEventListener('click',function(){fileInput.click();});
drop.addEventListener('dragover',function(e){e.preventDefault();drop.classList.add('over');});
drop.addEventListener('dragleave',function(){drop.classList.remove('over');});
drop.addEventListener('drop',function(e){
  e.preventDefault(); drop.classList.remove('over');
  if(e.dataTransfer.files&&e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
});
fileInput.addEventListener('change',function(){ if(fileInput.files[0]) handleFile(fileInput.files[0]); });

async function handleFile(file){
  try{
    var buf=await file.arrayBuffer();
    await loadBytes(buf,file.name);
  }catch(err){
    $('#loaded').innerHTML='';
    $('#loaded').appendChild(el('div',{class:'card'},[el('div',{class:'cb'},[
      el('span',{class:'badge err',text:'Could not read this file'}),
      el('p',{class:'hint',style:'margin:8px 0 0',text:String(err&&err.message||err)})
    ])]));
    console.error(err);
  }
}
function looksLikePdf(buf,name){
  if(/\.pdf$/i.test(name||'')) return true;
  var head=new Uint8Array(buf.slice(0,5));
  return head[0]===0x25&&head[1]===0x50&&head[2]===0x44&&head[3]===0x46;
}
// Exposed so the sheet picker and automated checks can reuse it.
async function loadBytes(buf,name){
  state.fileName=name||'';
  // A new file is a new job — the reference and tour line belong to the old one.
  var jk=window.JORIS_ROOMING&&window.JORIS_ROOMING.keep; $('#fRef').value=jk?jk.ref:''; $('#fSub').value=jk?jk.sub:'';
  if(looksLikePdf(buf,name)){
    state.kind='pdf';
    state.pdf=await RL.readPdf(buf);
    state.pdfPage=0;
    applyPdf();
    return;
  }
  state.kind='xlsx';
  state.pdf=null;
  state.sheets=await RL.readWorkbook(buf);
  state.sheetIndex=pickBestSheet(state.sheets);
  applySheet();
}
var PDF_LAYOUT_NAMES={odysseys:'PDF — Odysseys TD list',syltours:'PDF — Syltours liste chambre',
  src:'PDF — SRC Reizen roominglist',participants:'PDF — participant list (Partance)',unknown:'PDF — nothing recognised'};
function applyPdf(){
  // Every page is read: rooms run on from one page to the next.
  var res=RL.parsePdf(state.pdf);
  state.rooms=res.rooms;
  state.det={profile:'pdf'};
  state.pdfResult=res;
  renderLoadedPdf(res.warnings);
  $('#mapper').innerHTML='';
  if(!state.rooms.length) renderPdfText();
  if(!$('#fRef').value) $('#fRef').value=res.ref||guessRef(state.fileName);
  if(!$('#fSub').value) $('#fSub').value=res.subtitle||'';
  $('#editor').hidden=!state.rooms.length;
  renderRooms(); renderPreview();
}
function renderLoadedPdf(warnings){
  var res=state.pdfResult||{};
  var pax=state.rooms.reduce(function(a,r){return a+r.occupants.length;},0);
  var box=$('#loaded'); box.innerHTML='';
  var head=el('div',{class:'ch'},[
    el('span',{text:state.fileName||'PDF'}),
    el('span',{class:'spacer'}),
    el('span',{class:'badge'+(state.rooms.length?'':' warn'),text:PDF_LAYOUT_NAMES[res.layout]||'PDF'})
  ]);
  var n=state.pdf.pages.length;
  var kids=[el('div',{class:'row',style:'font-size:13px;color:var(--ink-2)'},[
    el('span',{text:state.rooms.length+' rooms'}),
    el('span',{text:pax+' people'}),
    el('span',{text:n+' page'+(n===1?'':'s')+' read'})
  ])];
  if(res.stated) kids.push(el('p',{class:'hint',style:'margin:8px 0 0',text:'The PDF states: '+res.stated+'.'}));
  (warnings||[]).forEach(function(w){
    kids.push(el('p',{class:'hint',style:'margin:8px 0 0;color:var(--warn)',text:w}));
  });
  box.appendChild(el('div',{class:'card'},[head,el('div',{class:'cb'},kids)]));
}
// When a PDF cannot be read as a table, show what came out of it.
function renderPdfText(){
  var box=$('#mapper'); box.innerHTML='';
  var pre=el('div',{style:'max-height:280px;overflow:auto;font-size:12px;white-space:pre-wrap;font-family:Consolas,monospace;'+
    'background:var(--mist-3);border:1px solid var(--line);border-radius:8px;padding:10px',
    text:state.pdf.text});
  box.appendChild(el('div',{class:'card'},[
    el('div',{class:'ch'},[el('span',{text:'Text read from this PDF'})]),
    el('div',{class:'cb'},[
      el('p',{class:'hint',style:'margin:0 0 10px',
        text:'The table could not be matched automatically. The text below is what the PDF contains — build the rooms by hand with "+ Add a room", or send me the file to teach the app this layout.'}),
      pre,
      el('button',{class:'lbtn',style:'margin-top:10px',text:'Start an empty rooming list',onclick:function(){
        state.rooms=[]; $('#editor').hidden=false; $('#btnAddRoom').click();
      }})
    ])
  ]));
}
window.__rlLoadBytes=loadBytes;

function pickBestSheet(sheets){
  var best=0,bestScore=-1;
  sheets.forEach(function(s,i){
    var d=RL.detect(s);
    var score=(d.profile==='approach'?100:d.profile==='mondelios'?90:d.profile==='civilite'?80:10)+Math.min(s.maxRow,60)/100;
    if(score>bestScore){bestScore=score;best=i;}
  });
  return best;
}
function guessRef(name){
  var base=String(name||'').replace(/\.[a-z]+$/i,'');
  var m=/(\b\d{2}\s*[\/\-_ ]\s*\d{3,5}\b)/.exec(base);
  if(m) return m[1].replace(/\s*[\/\-_ ]\s*/,'/');
  m=/(\d{6,12})/.exec(base);
  return m?m[1]:'';
}
var PROFILE_NAMES={approach:'Approach / Tour Manager export',mondelios:'Mondelios rooming sheet',
  civilite:'CIVILITÉ / NOM list',generic:'Unrecognised layout'};

function applySheet(){
  var sheet=state.sheets[state.sheetIndex];
  state.det=RL.detect(sheet);
  var res=RL.parseSheetToRooms(sheet,state.det);
  state.rooms=res.rooms;
  renderLoaded(res.warnings);
  if(!state.rooms.length) renderMapper(); else $('#mapper').innerHTML='';
  var info=RL.sheetHeaderInfo(sheet,state.det.header?state.det.header.row:0);
  if(!$('#fRef').value) $('#fRef').value=info.ref||guessRef(state.fileName);
  if(!$('#fSub').value) $('#fSub').value=info.subtitle;
  $('#editor').hidden=!state.rooms.length;
  renderRooms(); renderPreview();
}

function renderLoaded(warnings){
  var sheet=state.sheets[state.sheetIndex];
  var pax=state.rooms.reduce(function(a,r){return a+r.occupants.length;},0);
  var box=$('#loaded'); box.innerHTML='';
  var head=el('div',{class:'ch'},[
    el('span',{text:state.fileName||sheet.name}),
    el('span',{class:'spacer'}),
    el('span',{class:'badge'+(state.det.profile==='generic'?' warn':''),text:PROFILE_NAMES[state.det.profile]})
  ]);
  var bodyKids=[el('div',{class:'row',style:'font-size:13px;color:var(--ink-2)'},[
    el('span',{text:state.rooms.length+' rooms'}),
    el('span',{text:pax+' guests'}),
    el('span',{text:'sheet: '+sheet.name})
  ])];
  if(state.sheets.length>1){
    var sel=el('select',{style:'width:auto;margin-top:10px',onchange:function(e){state.sheetIndex=+e.target.value;applySheet();}});
    state.sheets.forEach(function(s,i){
      sel.appendChild(el('option',{value:i,selected:i===state.sheetIndex,text:s.name}));
    });
    bodyKids.push(el('div',{class:'row',style:'margin-top:8px'},[el('span',{class:'hint',style:'margin:0',text:'Worksheet:'}),sel]));
  }
  (warnings||[]).forEach(function(w){
    bodyKids.push(el('p',{class:'hint',style:'margin:8px 0 0',text:w}));
  });
  box.appendChild(el('div',{class:'card'},[head,el('div',{class:'cb'},bodyKids)]));
}

/* ── manual column mapping fallback ─────────────────────────────────────── */
function renderMapper(){
  var sheet=state.sheets[state.sheetIndex];
  var box=$('#mapper'); box.innerHTML='';
  var map={firstRow:(state.det.header?state.det.header.row+1:2),title:0,surname:0,first:0,type:0,roomBreak:0,diet:0,note:0};
  var headerRow=state.det.header?state.det.header.row:1;
  function colOptions(selected,onchange){
    var sel=el('select',{onchange:onchange});
    sel.appendChild(el('option',{value:0,text:'— none —'}));
    for(var c=1;c<=sheet.maxCol;c++){
      var label=sheet.get(headerRow,c)||('Column '+RL.numToCol(c));
      sel.appendChild(el('option',{value:c,selected:c===selected,text:RL.numToCol(c)+'  ·  '+label.slice(0,40)}));
    }
    return sel;
  }
  var grid=el('div',{class:'mapgrid'});
  [['title','Title (Mr/Mrs)'],['surname','Surname'],['first','First name'],['type','Room type'],
   ['roomBreak','New room starts when this column has a value'],['diet','Diet / allergies'],['note','Notes']].forEach(function(pair){
    grid.appendChild(el('div',{text:pair[1]}));
    grid.appendChild(colOptions(map[pair[0]],(function(k){return function(e){map[k]=+e.target.value;};})(pair[0])));
  });
  grid.appendChild(el('div',{text:'First data row'}));
  var rowIn=el('input',{type:'number',value:map.firstRow,min:1,onchange:function(e){map.firstRow=+e.target.value;}});
  grid.appendChild(rowIn);

  var apply=el('button',{class:'lbtn',style:'margin-top:12px',text:'Build rooms from this mapping',onclick:function(){
    var res=RL.parseMapped(sheet,map);
    if(!res.rooms.length){ toast('No guests found with that mapping'); return; }
    state.rooms=res.rooms; $('#editor').hidden=false; $('#mapper').innerHTML='';
    renderRooms(); renderPreview(); toast(res.rooms.length+' rooms built');
  }});

  var tbl=el('table',{class:'raw'});
  var maxShow=Math.min(sheet.maxRow,25);
  var thead=el('tr',{},[el('th',{text:'#'})]);
  for(var c=1;c<=Math.min(sheet.maxCol,14);c++) thead.appendChild(el('th',{text:RL.numToCol(c)}));
  tbl.appendChild(thead);
  for(var r=1;r<=maxShow;r++){
    var tr=el('tr',{},[el('td',{text:r,style:'color:var(--ink-3)'})]);
    for(var c2=1;c2<=Math.min(sheet.maxCol,14);c2++) tr.appendChild(el('td',{text:sheet.get(r,c2)}));
    tbl.appendChild(tr);
  }
  box.appendChild(el('div',{class:'card'},[
    el('div',{class:'ch'},[el('span',{text:'Map the columns'})]),
    el('div',{class:'cb'},[
      el('p',{class:'hint',style:'margin:0 0 10px',text:'This layout was not recognised. Point the fields at the right columns and build the rooms.'}),
      grid, apply, el('div',{class:'tblwrap'},[tbl])
    ])
  ]));
}

/* ── room editor ────────────────────────────────────────────────────────── */
function renderTally(){
  var box=$('#tally'); box.innerHTML='';
  var counts={};
  state.rooms.forEach(function(r){counts[r.type]=(counts[r.type]||0)+1;});
  RL.TYPES.forEach(function(t){
    if(!counts[t]) return;
    box.appendChild(el('div',{class:'t',html:'<b>'+counts[t]+'</b> '+t}));
  });
  var pax=state.rooms.reduce(function(a,r){return a+r.occupants.length;},0);
  box.appendChild(el('div',{class:'t',html:'<b>'+pax+'</b> guests'}));
  var doc=currentDoc();
  box.appendChild(el('div',{class:'t tot',html:'<b>'+doc.total+'</b> rooms in the document'}));
}
var ROLES=['','tour leader','tour director','guide','driver'];
function roleSelect(o){
  var sel=el('select',{style:'width:auto;font-size:12px;padding:3px 5px',
    onchange:function(e){o.role=e.target.value;renderPreview();}});
  ROLES.forEach(function(r){
    sel.appendChild(el('option',{value:r,selected:(o.role||'')===r,text:r?r:'no role'}));
  });
  return sel;
}
function renderRooms(){
  var box=$('#rooms'); box.innerHTML='';
  state.rooms.forEach(function(room,ri){
    var typeSel=el('select',{onchange:function(e){room.type=e.target.value;refresh();}});
    RL.TYPES.forEach(function(t){typeSel.appendChild(el('option',{value:t,selected:room.type===t,text:t}));});
    var cap=RL.CAPACITY[room.type]||0;
    var mismatch=cap&&room.occupants.length!==cap;
    var head=el('div',{class:'rh'},[
      el('span',{class:'n',text:'#'+(ri+1)}),
      typeSel,
      mismatch?el('span',{class:'badge warn',text:room.occupants.length+' in a '+room.type.toLowerCase()}):null,
      el('span',{class:'src',text:room.src||''}),
      el('button',{class:'ic',title:'Delete room',text:'×',onclick:function(){state.rooms.splice(ri,1);refresh();}})
    ]);
    var body=el('div',{class:'rb'});
    room.occupants.forEach(function(o,oi){
      var titleSel=el('select',{onchange:function(e){o.title=e.target.value;refresh();}});
      ['','Mr','Mrs','Ms','Dr','Prof'].forEach(function(t){
        titleSel.appendChild(el('option',{value:t,selected:o.title===t,text:t||'—'}));
      });
      var wrap=el('div',{class:'occ'},[
        titleSel,
        el('input',{value:o.surname,placeholder:'SURNAME',oninput:function(e){o.surname=e.target.value;renderPreview();}}),
        el('input',{value:o.first,placeholder:'First name',oninput:function(e){o.first=e.target.value;renderPreview();}}),
        el('button',{class:'ic',title:'Remove guest',text:'×',onclick:function(){room.occupants.splice(oi,1);refresh();}}),
        el('div',{class:'sub'},[
          el('input',{value:o.diet,placeholder:'Diet restriction',oninput:function(e){o.diet=e.target.value;renderPreview();}}),
          el('input',{value:o.allergy,placeholder:'Allergies',oninput:function(e){o.allergy=e.target.value;renderPreview();}})
        ]),
        el('div',{class:'flags'},[
          roleSelect(o),
          el('input',{value:o.tel,placeholder:'Tel',style:'font-size:12px;max-width:150px',
            oninput:function(e){o.tel=e.target.value;renderPreview();}}),
          el('input',{value:o.note,placeholder:'Note shown in brackets',style:'font-size:12px;max-width:260px',
            oninput:function(e){o.note=e.target.value;renderPreview();}})
        ])
      ]);
      body.appendChild(wrap);
    });
    body.appendChild(el('button',{class:'lbtn',style:'align-self:flex-start',text:'+ Add guest',
      onclick:function(){room.occupants.push(RL.newOcc({}));refresh();}}));
    box.appendChild(el('div',{class:'room'},[head,body]));
  });
}
function currentDoc(){
  var doc=RL.buildDoc({
    rooms:state.rooms,
    title:$('#fTitle').value.trim(),
    ref:$('#fRef').value.trim(),
    sort:$('#cSort').checked
  });
  doc.subtitle=$('#fSub').value.trim();
  return doc;
}
function docOptions(){
  var letterhead=$('#fStyle').value==='letterhead';
  return {
    style:$('#fStyle').value,
    logo:$('#cLogo').checked?RL.logoFromDataUri(logoUri(),+$('#fLogoSize').value):null,
    banner:letterhead&&$('#cBanner').checked?RL.logoFromDataUri(bandUri(),0):null,
    band:letterhead&&footerBandUri()?RL.logoFromDataUri(footerBandUri(),0):null,
    contact:$('#fContact').value.trim(),
    site:$('#fSite').value.trim()
  };
}
function fillList(g){
  var ul=el('ul');
  g.items.forEach(function(runs){
    var li=el('li');
    runs.forEach(function(r){ li.appendChild(el('span',{class:r.red?'lbl':'',text:r.t})); });
    ul.appendChild(li);
  });
  return ul;
}
function renderPreview(){
  var doc=currentDoc(), letterhead=$('#fStyle').value==='letterhead';
  var page=el('div',{class:'page '+(letterhead?'lh':'pl')});
  if(letterhead){
    if($('#cBanner').checked&&bandUri()){
      page.appendChild(el('img',{class:'band',src:bandUri(),alt:''}));
      page.appendChild(el('div',{class:'rule'}));
    }
    // Match the type sizes the Word writer picks for this many rooms.
    var m=RL.letterheadMetrics(doc), pt=m.sz/2, cqw=function(p){return (p*0.1679).toFixed(3)+'cqw';};
    var inner=el('div',{class:'inner',style:'font-size:'+cqw(pt)});
    inner.appendChild(el('h1',{text:doc.title,style:'font-size:'+cqw(pt+6)}));
    if(doc.subtitle) inner.appendChild(el('p',{class:'sub',text:doc.subtitle,style:'font-size:'+cqw(pt-1)}));
    doc.groups.forEach(function(g){
      inner.appendChild(el('p',{class:'sec',text:g.heading,style:'font-size:'+cqw(pt+0.5)}));
      var ul=fillList(g);
      ul.style.marginBottom='0';
      Array.prototype.forEach.call(ul.children,function(li){ li.style.marginBottom=(m.gap/1440*12.09).toFixed(3)+'cqw'; });
      inner.appendChild(ul);
    });
    inner.appendChild(el('p',{class:'tot',text:doc.totalLine}));
    page.appendChild(inner);
    // Same rule as the Word footer: drop an empty line, re-centre the rest.
    var foot=el('div',{class:'foot'});
    if(footerBandUri()) foot.style.backgroundImage='url('+footerBandUri()+')';
    var contact=$('#fContact').value.trim(), site=$('#fSite').value.trim();
    var count=(contact?1:0)+(site?1:0);
    foot.style.paddingTop=(count>1?2.15:3.32)+'cqw';
    if(contact) foot.appendChild(el('div',{class:'mid',text:contact}));
    if(site) foot.appendChild(el('div',{class:'site',text:site}));
    page.appendChild(foot);
  } else {
    if($('#cLogo').checked&&logoUri())
      page.appendChild(el('img',{class:'logo',src:logoUri(),alt:'',style:'width:'+(+$('#fLogoSize').value*3.78)+'px'}));
    page.appendChild(el('h1',{text:doc.title}));
    doc.groups.forEach(function(g){
      page.appendChild(el('p',{class:'sec',text:g.heading}));
      page.appendChild(fillList(g));
    });
    page.appendChild(el('p',{class:'tot',text:doc.totalLine}));
  }
  var box=$('#preview'); box.innerHTML='';
  if(!state.rooms.length){ box.appendChild(el('div',{class:'empty',text:'The Word document appears here once a file is loaded.'})); }
  else {
    box.appendChild(page);
    box.appendChild(el('div',{class:'fitnote',id:'fitnote'}));
    checkFit(page);
  }
  $('#btnDocx').disabled=!state.rooms.length;
  $('#btnCopy').disabled=!state.rooms.length;
  renderTally();
}
// The preview page is drawn at A4 proportions, so its own height says whether
// the Word document will hold to a single page.
function checkFit(page){
  var note=$('#fitnote');
  if(!note) return;
  var over=page.scrollHeight>page.clientHeight+2;
  note.className='fitnote'+(over?' over':'');
  note.textContent=over
    ? 'This runs past one page — shorten a note, or switch off the banner.'
    : 'Fits on one page.';
}
function refresh(){ renderRooms(); renderPreview(); }

/* ── outputs ────────────────────────────────────────────────────────────── */
function fileSafe(s){return String(s||'').replace(/[\\/:*?"<>|]+/g,'-').replace(/\s+/g,' ').trim();}
$('#btnDocx').addEventListener('click',function(){
  var doc=currentDoc();
  var bytes=RL.buildDocx(doc,docOptions());
  var blob=new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  var name=fileSafe(($('#fTitle').value||'Rooming List')+' '+$('#fRef').value)+'.docx';
  var a=document.createElement('a');
  a.href=URL.createObjectURL(blob); a.download=name;
  document.body.appendChild(a); a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},1500);
  savePrefs(); toast('Saved '+name);
});
$('#btnCopy').addEventListener('click',function(){
  var text=RL.docToText(currentDoc());
  if(navigator.clipboard&&navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function(){toast('Copied');},function(){toast('Copy failed');});
  else toast('Copy not available in this browser');
});
$('#btnAddRoom').addEventListener('click',function(){
  state.rooms.push(RL.newRoom('Twin',''));
  state.rooms[state.rooms.length-1].occupants.push(RL.newOcc({}));
  refresh();
});
['fTitle','fRef','fSub','fContact','fSite'].forEach(function(id){
  $('#'+id).addEventListener('input',function(){renderPreview();savePrefs();});
});
$('#cSort').addEventListener('change',function(){renderPreview();});
loadPrefs();
})();
