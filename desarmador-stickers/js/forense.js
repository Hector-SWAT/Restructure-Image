/* Forense del archivo: extrae metadatos completos (EXIF, GPS, XMP, IPTC, bloque Photoshop APP13),
   imágenes escondidas dentro del archivo (miniaturas EXIF/Photoshop, vistas previas MPF, datos
   añadidos al final), trazados de Photoshop y las compara con la imagen actual para ubicar
   las piezas modificadas. Todo corre en el navegador. */
(function(){
"use strict";
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const str=(b,o,n)=>{let s='';for(let i=0;i<n&&o+i<b.length;i++)s+=String.fromCharCode(b[o+i]);return s};
const utf8=b=>{try{return new TextDecoder('utf-8').decode(b)}catch(e){return ''}};
const latin=b=>{let s='';for(let i=0;i<b.length;i++)s+=String.fromCharCode(b[i]);return s};
const be16=(b,o)=>b[o]<<8|b[o+1];
const be32=(b,o)=>(b[o]<<24|b[o+1]<<16|b[o+2]<<8|b[o+3])>>>0;
const fmtBytes=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(2)+' MB';
const conf=t=>({file:'<span class="conf file">archivo</span>',meas:'<span class="conf meas">medido</span>',inf:'<span class="conf inf">estimado</span>'}[t]);
const urls=[];
function blobUrl(data,type){const u=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}));urls.push(u);return u}
function freeUrls(){while(urls.length)URL.revokeObjectURL(urls.pop())}

/* ───────── MD5 (para el resumen IPTC de Photoshop) ───────── */
function md5(bytes){
  const K=new Uint32Array(64),S=[7,12,17,22,5,9,14,20,4,11,16,23,6,10,15,21];
  for(let i=0;i<64;i++)K[i]=Math.floor(Math.abs(Math.sin(i+1))*4294967296)>>>0;
  const n=bytes.length,total=((n+8>>6)+1)*64,m=new Uint8Array(total);m.set(bytes);m[n]=0x80;
  const bits=n*8;for(let i=0;i<8;i++)m[total-8+i]=Math.floor(bits/Math.pow(2,8*i))&255;
  let a0=0x67452301,b0=0xefcdab89,c0=0x98badcfe,d0=0x10325476;
  const M=new Uint32Array(16);
  for(let off=0;off<total;off+=64){
    for(let i=0;i<16;i++)M[i]=(m[off+i*4]|m[off+i*4+1]<<8|m[off+i*4+2]<<16|m[off+i*4+3]<<24)>>>0;
    let A=a0,B=b0,C=c0,D=d0;
    for(let i=0;i<64;i++){
      let F,g;
      if(i<16){F=(B&C)|(~B&D);g=i}else if(i<32){F=(D&B)|(~D&C);g=(5*i+1)%16}else if(i<48){F=B^C^D;g=(3*i+5)%16}else{F=C^(B|~D);g=(7*i)%16}
      F=(F+A+K[i]+M[g])>>>0;A=D;D=C;C=B;const s=S[(i>>4)*4+(i&3)];B=(B+((F<<s)|(F>>>(32-s))))>>>0;
    }
    a0=(a0+A)>>>0;b0=(b0+B)>>>0;c0=(c0+C)>>>0;d0=(d0+D)>>>0;
  }
  return [a0,b0,c0,d0].map(v=>[0,8,16,24].map(s=>((v>>>s)&255).toString(16).padStart(2,'0')).join('')).join('');
}

/* ───────── recorrido JPEG ───────── */
/* Devuelve los segmentos con su posición y dónde termina la imagen (EOI), manejando datos entrópicos y JPEG progresivo. */
function walkJpeg(b,start){
  const segs=[];let p=start+2,sof=null,sos=0,dqt=[];
  if(b[start]!==0xFF||b[start+1]!==0xD8)return null;
  while(p+1<b.length){
    if(b[p]!==0xFF){return null}
    let m=b[p+1];
    if(m===0xFF){p++;continue}
    if(m===0xD8||m===0x01||(m>=0xD0&&m<=0xD7)){p+=2;continue}
    if(m===0xD9){return {segs,end:p+2,sof,sos,dqt}}
    if(p+4>b.length)return null;
    const len=be16(b,p+2);if(len<2)return null;
    const d=p+4,e=p+2+len;if(e>b.length)return null;
    segs.push({m,off:p,d,len:len-2});
    if(m>=0xC0&&m<=0xCF&&m!==0xC4&&m!==0xC8&&m!==0xCC)sof={type:m-0xC0,h:be16(b,d+1),w:be16(b,d+3),comps:b[d+5]};
    if(m===0xDB){let q=d;while(q<e){const pq=b[q]>>4,id=b[q]&15;q++;const t=[];for(let i=0;i<64;i++)t.push(pq?be16(b,q+2*i):b[q+i]);q+=pq?128:64;dqt[id]=t}}
    p=e;
    if(m===0xDA){sos++;
      while(p+1<b.length){if(b[p]===0xFF){const n=b[p+1];if(n===0x00||(n>=0xD0&&n<=0xD7)||n===0xFF){p+=n===0xFF?1:2;continue}break}p++}
      if(p+1>=b.length)return {segs,end:b.length,sof,sos,dqt,truncated:true};
    }
  }
  return null;
}

/* ───────── tablas de cuantización ───────── */
const ZZ=[0,1,8,16,9,2,3,10,17,24,32,25,18,11,4,5,12,19,26,33,40,48,41,34,27,20,13,6,7,14,21,28,35,42,49,56,57,50,43,36,29,22,15,23,30,37,44,51,58,59,52,45,38,31,39,46,53,60,61,54,47,55,62,63];
const STD_L=[16,11,10,16,24,40,51,61,12,12,14,19,26,58,60,55,14,13,16,24,40,57,69,56,14,17,22,29,51,87,80,62,18,22,37,56,68,109,103,77,24,35,55,64,81,104,113,92,49,64,78,87,103,121,120,101,72,92,95,98,112,100,103,99];
const STD_C=[17,18,24,47,99,99,99,99,18,21,26,66,99,99,99,99,24,26,56,99,99,99,99,99,47,66,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99,99];
function ijgTable(std,q){const s=q<50?5000/q:200-2*q;return ZZ.map(n=>Math.max(1,Math.min(255,Math.floor((std[n]*s+50)/100))))}
function classifyDQT(dqt){
  if(!dqt||!dqt[0])return null;
  for(let q=1;q<=100;q++){
    if(ijgTable(STD_L,q).every((v,i)=>v===dqt[0][i])){
      const chromaOk=!dqt[1]||ijgTable(STD_C,q).every((v,i)=>v===dqt[1][i]);
      return {ijg:true,q,chromaOk};
    }
  }
  const sum=dqt[0].reduce((a,v)=>a+v,0),st=STD_L.reduce((a,v)=>a+v,0),sc=sum/st*100;
  return {ijg:false,q:Math.max(1,Math.min(100,Math.round(sc<=100?(200-sc)/2:5000/sc)))};
}

/* ───────── EXIF completo ───────── */
const T0={0x010E:'Descripción',0x010F:'Fabricante',0x0110:'Modelo',0x0112:'Orientación',0x011A:'Resolución X',0x011B:'Resolución Y',0x0128:'Unidad de resolución',0x0131:'Software',0x0132:'Fecha de modificación',0x013B:'Autor',0x013C:'Equipo anfitrión',0x8298:'Copyright',0x9C9B:'Título (Windows)',0x9C9C:'Comentario (Windows)',0x9C9D:'Autor (Windows)',0x9C9E:'Palabras clave (Windows)'};
const TE={0x829A:'Exposición',0x829D:'Número f',0x8822:'Programa de exposición',0x8827:'ISO',0x9000:'Versión EXIF',0x9003:'Fecha original',0x9004:'Fecha digitalizada',0x9010:'Zona horaria',0x9011:'Zona horaria original',0x9012:'Zona horaria digitalizada',0x9204:'Compensación de exposición',0x9207:'Medición',0x9209:'Flash',0x920A:'Distancia focal',0x927C:'MakerNote',0x9286:'Comentario de usuario',0x9290:'Subsegundos',0x9291:'Subsegundos originales',0x9292:'Subsegundos digitalizados',0xA001:'Espacio de color',0xA002:'Ancho según EXIF',0xA003:'Alto según EXIF',0xA401:'Procesado personalizado',0xA402:'Modo de exposición',0xA403:'Balance de blancos',0xA404:'Zoom digital',0xA405:'Focal equivalente 35 mm',0xA406:'Tipo de escena',0xA420:'ID único de imagen',0xA430:'Propietario de la cámara',0xA431:'Número de serie del cuerpo',0xA432:'Especificación del lente',0xA433:'Fabricante del lente',0xA434:'Modelo del lente',0xA435:'Número de serie del lente'};
const TG={0:'Versión GPS',1:'Latitud ref',2:'Latitud',3:'Longitud ref',4:'Longitud',5:'Altitud ref',6:'Altitud',7:'Hora GPS (UTC)',12:'Unidad de velocidad',13:'Velocidad',16:'Dirección ref',17:'Dirección de la imagen',18:'Datum',29:'Fecha GPS'};
const T1={0x0103:'Compresión',0x0201:'Inicio miniatura',0x0202:'Tamaño miniatura',0x0100:'Ancho miniatura',0x0101:'Alto miniatura'};
const ORIENT={1:'normal',2:'espejo horizontal',3:'girada 180°',4:'espejo vertical',5:'espejo + 90° antihorario',6:'girada 90° horario',7:'espejo + 90° horario',8:'girada 90° antihorario'};
function parseExif(t){
  const R={ifd0:{},exif:{},gps:{},ifd1:{},raw:{},thumb:null,maker:null};
  if(!t||t.length<8)return R;
  if(str(t,0,6)==='Exif\0\0')t=t.subarray(6);
  const le=t[0]===0x49;
  const g16=o=>le?(t[o]|t[o+1]<<8):(t[o]<<8|t[o+1]);
  const g32=o=>(le?(t[o]|t[o+1]<<8|t[o+2]<<16|t[o+3]<<24):(t[o]<<24|t[o+1]<<16|t[o+2]<<8|t[o+3]))>>>0;
  const s32=o=>g32(o)|0;
  if(g16(2)!==42)return R;
  const SZ={1:1,2:1,3:2,4:4,5:8,6:1,7:1,8:2,9:4,10:8,11:4,12:8};
  function val(type,cnt,vo){
    if(vo+SZ[type]*cnt>t.length)return null;
    if(type===2){let s='';for(let k=0;k<cnt;k++){const c=t[vo+k];if(c===0)break;s+=String.fromCharCode(c)}try{s=decodeURIComponent(escape(s))}catch(e){}return s.trim()}
    if(type===7||type===1||type===6){if(cnt>64)return t.subarray(vo,vo+cnt);return Array.from(t.subarray(vo,vo+cnt))}
    const out=[];
    for(let k=0;k<Math.min(cnt,32);k++){const o=vo+k*SZ[type];
      if(type===3)out.push(g16(o));else if(type===8)out.push((g16(o)<<16)>>16);else if(type===4)out.push(g32(o));else if(type===9)out.push(s32(o));
      else if(type===5){const d=g32(o+4);out.push(d?g32(o)/d:0)}else if(type===10){const d=s32(o+4);out.push(d?s32(o)/d:0)}}
    return out;
  }
  const seen=new Set();
  function ifd(off,names,dst,depth){
    if(!off||off+2>t.length||depth>4||seen.has(off))return 0;seen.add(off);
    const n=g16(off);
    for(let i=0;i<n&&i<500;i++){
      const e=off+2+i*12;if(e+12>t.length)break;
      const tag=g16(e),type=g16(e+2),cnt=g32(e+4);if(!SZ[type])continue;
      let vo=e+8;if(SZ[type]*cnt>4)vo=g32(e+8);
      if(tag===0x8769){ifd(g32(e+8),TE,R.exif,depth+1);continue}
      if(tag===0x8825){ifd(g32(e+8),TG,R.gps,depth+1);continue}
      if(tag===0xA005)continue;
      const v=val(type,cnt,vo);if(v==null)continue;
      R.raw[tag]=v;
      if(tag===0x927C){R.maker={size:cnt,head:latin(t.subarray(vo,vo+Math.min(12,cnt))).replace(/[^\x20-\x7E]/g,'')};continue}
      if(names[tag])dst[names[tag]]=v;
    }
    return g32(off+2+n*12);
  }
  const next=ifd(g32(4),T0,R.ifd0,0);
  if(next&&next<t.length)ifd(next,T1,R.ifd1,0);
  const to=R.ifd1['Inicio miniatura'],tl=R.ifd1['Tamaño miniatura'];
  if(to&&tl&&to[0]+tl[0]<=t.length)R.thumb=t.slice(to[0],to[0]+tl[0]);
  return R;
}
function fmtExifVal(k,v){
  if(v==null)return '';
  if(typeof v==='string')return v;
  if(v instanceof Uint8Array)return `${fmtBytes(v.length)} de datos binarios`;
  if(k==='Orientación')return `${v[0]} (${ORIENT[v[0]]||'?'})`;
  if(k==='Exposición')return v[0]>=1?v[0]+' s':'1/'+Math.round(1/v[0])+' s';
  if(k==='Número f')return 'f/'+(+v[0].toFixed(1));
  if(k==='Distancia focal')return (+v[0].toFixed(2))+' mm';
  if(k==='Versión EXIF'||k==='Versión GPS')return v.map(c=>c>9?String.fromCharCode(c):c).join('');
  if(k==='Comentario de usuario'){const s=latin(Uint8Array.from(v.slice(8))).replace(/\0/g,'').trim();return s||'(vacío)'}
  if(/Windows/.test(k)){try{return new TextDecoder('utf-16le').decode(Uint8Array.from(v)).replace(/\0/g,'')}catch(e){}}
  if(k==='Latitud'||k==='Longitud')return `${v[0]}° ${v[1]}' ${(+v[2].toFixed(2))}"`;
  if(k==='Hora GPS (UTC)')return v.map(x=>String(Math.round(x)).padStart(2,'0')).join(':');
  if(Array.isArray(v))return v.map(x=>typeof x==='number'?+x.toFixed(4):x).join(', ');
  return String(v);
}
function gpsDecimal(g){
  const dm=a=>a&&a.length>=3?a[0]+a[1]/60+a[2]/3600:null;
  let la=dm(g['Latitud']),lo=dm(g['Longitud']);if(la==null||lo==null)return null;
  if(/S/i.test(g['Latitud ref']||''))la=-la;if(/W/i.test(g['Longitud ref']||''))lo=-lo;
  return {lat:+la.toFixed(6),lon:+lo.toFixed(6)};
}
function exifDate(s){if(!s||typeof s!=='string')return null;const m=s.match(/(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);return m?new Date(+m[1],m[2]-1,+m[3],+m[4],+m[5],+m[6]):null}
function isoDate(s){if(!s)return null;const d=new Date(s);return isNaN(d)?null:d}
function span(ms){ms=Math.abs(ms);const m=Math.round(ms/60000);if(m<1)return 'menos de un minuto';if(m<60)return m+' min';const h=Math.round(m/60);if(h<48)return h+' h';const d=Math.round(h/24);if(d<60)return d+' días';const mo=Math.round(d/30);return mo<24?mo+' meses':Math.round(mo/12)+' años'}

/* ───────── IPTC ───────── */
const IPTC={'1:90':'Juego de caracteres','2:0':'Versión del registro','2:5':'Título','2:7':'Estado editorial','2:10':'Urgencia','2:15':'Categoría','2:20':'Categoría extra','2:25':'Palabra clave','2:40':'Instrucciones','2:55':'Fecha de creación','2:60':'Hora de creación','2:62':'Fecha de creación digital','2:63':'Hora de creación digital','2:65':'Programa de origen','2:70':'Versión del programa','2:80':'Autor','2:85':'Cargo del autor','2:90':'Ciudad','2:92':'Sublocalidad','2:95':'Estado o provincia','2:100':'Código de país','2:101':'País','2:103':'Referencia de transmisión','2:105':'Titular','2:110':'Crédito','2:115':'Fuente','2:116':'Copyright','2:118':'Contacto','2:120':'Descripción','2:122':'Redactor de la descripción'};
function parseIptc(b){
  const out=[];let p=0,isUtf=false;
  while(p+5<=b.length){
    if(b[p]!==0x1C){p++;continue}
    const rec=b[p+1],ds=b[p+2];let len=be16(b,p+3),d=p+5;
    if(len&0x8000){const n=len&0x7FFF;len=0;for(let i=0;i<n;i++)len=len*256+b[d+i];d+=n}
    const data=b.subarray(d,d+len);
    if(rec===1&&ds===90)isUtf=latin(data)==='\x1b%G';
    const key=rec+':'+ds;
    const v=rec===2&&ds===0?String(be16(data,0)):(isUtf?utf8(data):(()=>{const u=utf8(data);return u.includes('�')?latin(data):u})());
    if(!(rec===1&&ds===90))out.push({k:IPTC[key]||('IPTC '+key),v});
    p=d+len;
  }
  return out;
}

/* ───────── Photoshop APP13 (Image Resource Blocks) ───────── */
const IRB_NAMES={0x03E8:'Canales y modo (PS 2.0)',0x03E9:'Configuración de impresión (Mac)',0x03ED:'Resolución',0x03EE:'Nombres de canales alfa',0x03F0:'Pie de foto',0x03F2:'Color de fondo',0x03F3:'Banderas de impresión',0x03F5:'Funciones de transferencia',0x03F8:'Color',0x03FB:'Efectos',0x03FD:'EPS',0x0400:'Capa activa',0x0401:'Trazado de trabajo',0x0402:'Grupos de capas',0x0404:'IPTC-NAA',0x0405:'Imagen sin procesar',0x0406:'Calidad JPEG de Photoshop',0x0408:'Guías y cuadrícula',0x0409:'Miniatura (PS 4)',0x040A:'Copyright',0x040B:'URL',0x040C:'Miniatura',0x040D:'Ángulo global de luz',0x040E:'Muestras de color',0x040F:'Perfil ICC',0x0410:'Marca de agua',0x0411:'ICC sin etiquetar',0x0412:'Efectos visibles',0x0413:'Spot halftone',0x0414:'Semilla de ID de capas',0x0415:'Nombres Unicode de canales alfa',0x0416:'Tabla de índices',0x0417:'Índice transparente',0x0419:'Altitud global de luz',0x041A:'Sectores',0x041B:'Flujo de trabajo URL',0x041C:'Saltar a XPEP',0x041D:'IDs de canales alfa',0x041E:'Info de URLs',0x0421:'Versión del programa',0x0422:'EXIF 1',0x0423:'EXIF 3',0x0424:'XMP',0x0425:'Resumen MD5 del IPTC',0x0426:'Escala de impresión',0x0428:'Relación de aspecto de píxel',0x0429:'Composiciones de capas',0x042A:'Datos de alternativas',0x042B:'Alternativas de spot',0x042D:'IDs de selección de capas',0x042E:'Info HDR',0x042F:'Info de impresión',0x0430:'Grupos de capas activados',0x0431:'Muestras de color',0x0432:'Medición',0x0433:'Línea de tiempo',0x0434:'Conteo',0x0436:'Origen',0x0437:'Info de impresión',0x0438:'Estilo de impresión',0x043A:'Info de impresión',0x043B:'Estilo de impresión',0x0BB7:'Trazado de recorte',0x0FA0:'Complemento',0x2710:'Banderas de impresión'};
function parseIRB(b){
  const res=[];let p=0;
  while(p+12<=b.length){
    const sig=str(b,p,4);
    if(sig!=='8BIM'&&sig!=='MeSa'&&sig!=='PHUT'&&sig!=='AgHg'&&sig!=='DCSR'){p++;continue}
    const id=be16(b,p+4);const nl=b[p+6];const name=latin(b.subarray(p+7,p+7+nl));
    let q=p+6+((nl+2)&~1);const size=be32(b,q);q+=4;
    if(q+size>b.length)break;
    res.push({id,name,data:b.subarray(q,q+size)});
    p=q+size+(size&1);
  }
  return res;
}
function psVersion(d){
  try{const ver=be32(d,0);let q=5;const n1=be32(d,q);q+=4;const w=new TextDecoder('utf-16be').decode(d.subarray(q,q+n1*2)).replace(/\0/g,'');q+=n1*2;const n2=be32(d,q);q+=4;const r=new TextDecoder('utf-16be').decode(d.subarray(q,q+n2*2)).replace(/\0/g,'');return {ver,writer:w,reader:r}}catch(e){return null}
}
function readPaths(d){
  const subs=[];let cur=null;
  for(let p=0;p+26<=d.length;p+=26){
    const sel=be16(d,p);
    const fx=o=>((d[o]<<24|d[o+1]<<16|d[o+2]<<8|d[o+3])|0)/16777216;
    if(sel===0||sel===3){cur={closed:sel===0,knots:[]};subs.push(cur)}
    else if(sel>=1&&sel<=5&&sel!==3&&cur){const pt=o=>({y:fx(o),x:fx(o+4)});cur.knots.push({pre:pt(p+2),a:pt(p+10),post:pt(p+18)})}
  }
  return subs.filter(s=>s.knots.length);
}

/* ───────── XMP ───────── */
function parseXmp(x){
  const R={props:[],history:[],ancestors:[],derived:null,crop:null,raw:x};
  if(!x)return R;
  const s=x.indexOf('<x:xmpmeta')>=0?x.slice(x.indexOf('<x:xmpmeta'),x.lastIndexOf('</x:xmpmeta>')+12):x.slice(x.indexOf('<rdf:RDF'),x.lastIndexOf('</rdf:RDF>')+10);
  let doc;try{doc=new DOMParser().parseFromString(s,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw 0}catch(e){
    const ct=(x.match(/CreatorTool[=>"']+([^"<]+)/)||[])[1];if(ct)R.props.push(['xmp:CreatorTool',ct]);return R}
  const RDF='http://www.w3.org/1999/02/22-rdf-syntax-ns#';
  const get=(el,ln)=>{for(const a of el.attributes||[])if(a.localName===ln)return a.value;for(const c of el.children)if(c.localName===ln)return c.textContent.trim();return null};
  const skip=new Set(['History','DocumentAncestors','DerivedFrom','Ingredients','Pantry','Manifest']);
  for(const desc of doc.getElementsByTagNameNS(RDF,'Description')){
    for(const a of desc.attributes){if(a.namespaceURI===RDF||a.prefix==='xmlns'||a.name.startsWith('xmlns'))continue;R.props.push([a.name,a.value])}
    for(const c of desc.children){
      if(skip.has(c.localName))continue;
      const lis=c.getElementsByTagNameNS(RDF,'li');
      if(lis.length)R.props.push([c.tagName,Array.from(lis).map(l=>l.textContent.trim()).filter(Boolean).slice(0,30).join(' · ')]);
      else if(c.children.length===0)R.props.push([c.tagName,c.textContent.trim()]);
      else{const inner=c.firstElementChild;if(inner&&inner.attributes.length)R.props.push([c.tagName,Array.from(inner.attributes).filter(a=>!a.name.startsWith('xmlns')&&a.namespaceURI!==RDF).map(a=>a.localName+'='+a.value).join(', ')])}
    }
  }
  for(const h of doc.getElementsByTagNameNS('*','History'))for(const li of h.getElementsByTagNameNS(RDF,'li'))
    R.history.push({action:get(li,'action'),when:get(li,'when'),agent:get(li,'softwareAgent'),changed:get(li,'changed'),params:get(li,'parameters'),id:get(li,'instanceID')});
  for(const a of doc.getElementsByTagNameNS('*','DocumentAncestors'))for(const li of a.getElementsByTagNameNS(RDF,'li'))R.ancestors.push(li.textContent.trim());
  for(const d of doc.getElementsByTagNameNS('*','DerivedFrom')){const t=d.firstElementChild&&d.firstElementChild.localName==='Description'?d.firstElementChild:d;R.derived={doc:get(t,'documentID'),orig:get(t,'originalDocumentID'),inst:get(t,'instanceID')}}
  const P=Object.fromEntries(R.props.map(([k,v])=>[k.split(':').pop(),v]));
  if(/true/i.test(P.HasCrop||''))R.crop={t:+P.CropTop,l:+P.CropLeft,b:+P.CropBottom,r:+P.CropRight,a:+(P.CropAngle||0)};
  R.p=P;
  return R;
}

/* ───────── imágenes escondidas dentro del archivo ───────── */
function findEmbedded(b,mainEnd,ranges){
  const out=[];
  for(let i=1;i+3<b.length;i++){
    if(b[i]!==0xFF||b[i+1]!==0xD8||b[i+2]!==0xFF)continue;
    if(i<mainEnd&&!ranges.some(r=>i>=r.s&&i<r.e))continue;
    const w=walkJpeg(b,i);
    if(!w||!w.sof||!w.sos||w.truncated)continue;
    const r=ranges.find(r=>i>=r.s&&i<r.e);
    out.push({off:i,len:w.end-i,w:w.sof.w,h:w.sof.h,where:r?r.label:(i>=mainEnd?'después del final de la imagen':'dentro del archivo')});
    i=w.end-1;
  }
  return out;
}
function sniff(b){
  const s=str(b,0,8);
  if(s.startsWith('PK'))return 'un archivo ZIP';if(s.startsWith('Rar!'))return 'un archivo RAR';if(s.startsWith('7z'))return 'un archivo 7z';
  if(s.startsWith('%PDF'))return 'un PDF';if(b[0]===0x89&&s.slice(1,4)==='PNG')return 'una imagen PNG';if(s.startsWith('GIF8'))return 'un GIF';
  if(s.slice(4,8)==='ftyp')return 'un video o imagen MP4/HEIC';if(s.startsWith('RIFF'))return 'un archivo RIFF (WebP/WAV/AVI)';
  if(s.startsWith('ID3'))return 'un MP3';
  let txt=0;for(let i=0;i<Math.min(b.length,400);i++)if(b[i]>=9&&b[i]<127)txt++;
  if(txt/Math.min(b.length,400)>0.9)return 'texto';
  let z=0;for(let i=0;i<b.length;i++)if(b[i]===0)z++;if(z===b.length)return 'relleno de ceros';
  return null;
}

/* ───────── comparación de una imagen incrustada con la actual ───────── */
function drawRot(img,rot,w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';
  x.translate(w/2,h/2);x.rotate(rot*Math.PI/180);const sw=rot%180?h:w,sh=rot%180?w:h;x.drawImage(img,-sw/2,-sh/2,sw,sh);return c;
}
function pix(c){return c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height).data}
function blur3(d,w,h){const o=new Float32Array(w*h*3);for(let y=0;y<h;y++)for(let x=0;x<w;x++){let r=0,g=0,b=0,n=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;const k=(yy*w+xx)*4;r+=d[k];g+=d[k+1];b+=d[k+2];n++}const j=(y*w+x)*3;o[j]=r/n;o[j+1]=g/n;o[j+2]=b/n}return o}
function compareTo(main,img){
  const am=main.width/main.height;
  let best=null;
  for(const rot of [0,90,180,270]){
    const tw=rot%180?img.height:img.width,th=rot%180?img.width:img.height;
    if(Math.abs(Math.log(am/(tw/th)))>0.03)continue;
    const gw=Math.max(16,Math.min(192,tw)),gh=Math.max(16,Math.round(gw/am));
    const A=drawRot(main,0,gw,gh),B=drawRot(img,rot,gw,gh);
    const a=blur3(pix(A),gw,gh),b=blur3(pix(B),gw,gh);
    let ma=[0,0,0],mb=[0,0,0];for(let i=0;i<gw*gh;i++)for(let c=0;c<3;c++){ma[c]+=a[i*3+c];mb[c]+=b[i*3+c]}
    for(let c=0;c<3;c++){ma[c]/=gw*gh;mb[c]/=gw*gh}
    const D=new Float32Array(gw*gh);let tot=0;
    for(let i=0;i<gw*gh;i++){let s=0;for(let c=0;c<3;c++)s+=Math.abs((a[i*3+c]-ma[c])-(b[i*3+c]-mb[c]));D[i]=s/3;tot+=D[i]}
    const mean=tot/(gw*gh);
    if(!best||mean<best.mean)best={rot,gw,gh,D,mean,B};
  }
  if(!best)return {aspect:false};
  const {gw,gh,D}=best,bs=Math.max(4,Math.round(gw/24));
  const bx=Math.ceil(gw/bs),by=Math.ceil(gh/bs),blk=new Float32Array(bx*by);
  for(let y=0;y<by;y++)for(let x=0;x<bx;x++){let s=0,n=0;for(let yy=y*bs;yy<Math.min(gh,(y+1)*bs);yy++)for(let xx=x*bs;xx<Math.min(gw,(x+1)*bs);xx++){s+=D[yy*gw+xx];n++}blk[y*bx+x]=s/n}
  const sorted=Array.from(blk).sort((p,q)=>p-q),med=sorted[sorted.length>>1];
  const mad=sorted.map(v=>Math.abs(v-med)).sort((p,q)=>p-q)[sorted.length>>1]*1.4826;
  const thr=Math.max(med+5*mad,14);
  const flagged=[];for(let i=0;i<blk.length;i++)if(blk[i]>thr)flagged.push(i);
  const heat=document.createElement('canvas');heat.width=main.width;heat.height=main.height;
  const hx=heat.getContext('2d');hx.drawImage(main,0,0);hx.fillStyle='rgba(0,0,0,.45)';hx.fillRect(0,0,heat.width,heat.height);
  const sx=heat.width/gw,sy=heat.height/gh;
  hx.save();for(const i of flagged){const x=i%bx,y=(i/bx)|0;hx.drawImage(main,x*bs*sx,y*bs*sy,bs*sx,bs*sy,x*bs*sx,y*bs*sy,bs*sx,bs*sy)}hx.restore();
  hx.strokeStyle='#FF3B5C';hx.lineWidth=Math.max(2,heat.width/300);
  const vis=new Uint8Array(bx*by);const boxes=[];
  for(const i of flagged){if(vis[i])continue;const st=[i];vis[i]=1;let x0=1e9,y0=1e9,x1=-1,y1=-1;
    while(st.length){const k=st.pop(),x=k%bx,y=(k/bx)|0;x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);
      for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=bx||ny>=by)continue;const nk=ny*bx+nx;if(!vis[nk]&&blk[nk]>thr){vis[nk]=1;st.push(nk)}}}
    boxes.push({x0,y0,x1,y1})}
  for(const b of boxes)hx.strokeRect(b.x0*bs*sx,b.y0*bs*sy,(b.x1-b.x0+1)*bs*sx,(b.y1-b.y0+1)*bs*sy);
  return {aspect:true,rot:best.rot,mean:best.mean,pct:flagged.length/blk.length*100,regions:boxes.length,heat,same:best.mean<9&&flagged.length===0,other:best.mean>32};
}
/* ¿La imagen actual es un recorte de la incrustada (o al revés)? búsqueda gruesa de escala y posición. */
function findCrop(big,small){
  const G=72;
  const bw=big.width>=big.height?G:Math.max(8,Math.round(G*big.width/big.height)),bh=big.width>=big.height?Math.max(8,Math.round(G*big.height/big.width)):G;
  const Bd=blur3(pix(drawRot(big,0,bw,bh)),bw,bh);
  const as=small.width/small.height;let best=null;
  for(let f=0.95;f>=0.3;f-=0.025){
    let sw=Math.round(bw*f),sh=Math.round(sw/as);if(sh>bh){sh=Math.round(bh*f);sw=Math.round(sh*as)}
    if(sw<8||sh<8||sw>bw||sh>bh)continue;
    const Sd=blur3(pix(drawRot(small,0,sw,sh)),sw,sh);
    for(let oy=0;oy<=bh-sh;oy++)for(let ox=0;ox<=bw-sw;ox++){
      let s=0;const lim=best?best.e*sw*sh*3:1e18;
      for(let y=0;y<sh&&s<lim;y+=1)for(let x=0;x<sw;x++){const i=(y*sw+x)*3,j=((y+oy)*bw+x+ox)*3;s+=Math.abs(Sd[i]-Bd[j])+Math.abs(Sd[i+1]-Bd[j+1])+Math.abs(Sd[i+2]-Bd[j+2])}
      const e=s/(sw*sh*3);if(!best||e<best.e)best={e,x:ox/bw,y:oy/bh,w:sw/bw,h:sh/bh};
    }
  }
  return best&&best.e<14?best:null;
}

/* ───────── análisis principal ───────── */
function analyze(buf,meta){
  const R={format:meta.format,findings:[],tables:[],embedded:[],irb:[],iptc:[],paths:[],xmp:null,exif:null,trailing:null,dqt:null,history:[],dates:[]};
  const isJ=buf[0]===0xFF&&buf[1]===0xD8;
  let exifBytes=meta.exif||null,xmpStr=meta.xmp||null,app13=[],ranges=[],mainEnd=buf.length,segs=[];
  if(isJ){
    const w=walkJpeg(buf,0);
    if(w){
      segs=w.segs;mainEnd=w.end;R.dqt=classifyDQT(w.dqt);R.sof=w.sof;
      for(const s of w.segs){
        const lbl=s.m===0xE1?(str(buf,s.d,6)==='Exif\0\0'?'la miniatura EXIF (APP1)':'APP1'):s.m===0xED?'el bloque Photoshop (APP13)':s.m===0xE2?(str(buf,s.d,4)==='MPF\0'?'la vista previa MPF (APP2)':'APP2'):'APP'+(s.m-0xE0);
        if(s.m>=0xE0&&s.m<=0xEF)ranges.push({s:s.d,e:s.d+s.len,label:lbl});
        if(s.m===0xE1&&!exifBytes&&str(buf,s.d,6)==='Exif\0\0')exifBytes=buf.subarray(s.d+6,s.d+s.len);
        if(s.m===0xE1&&str(buf,s.d,29).startsWith('http://ns.adobe.com/xap'))xmpStr=utf8(buf.subarray(s.d,s.d+s.len));
        if(s.m===0xED&&str(buf,s.d,14)==='Photoshop 3.0\0')app13.push(buf.subarray(s.d+14,s.d+s.len));
      }
      if(mainEnd<buf.length){const tail=buf.subarray(mainEnd);const nz=tail.some(v=>v!==0);R.trailing={off:mainEnd,len:tail.length,kind:nz?sniff(tail):'relleno de ceros',bytes:tail}}
    }
  }else if(meta.format==='PNG'){
    const k=buf.length;let p=8;while(p+12<=k){const len=be32(buf,p),id=str(buf,p+4,4);if(id==='IEND'){mainEnd=p+12;break}p+=12+len}
    if(mainEnd<buf.length)R.trailing={off:mainEnd,len:buf.length-mainEnd,kind:sniff(buf.subarray(mainEnd)),bytes:buf.subarray(mainEnd)};
  }
  /* EXIF */
  if(exifBytes){const E=parseExif(exifBytes);R.exif=E;
    const add=(grp,obj)=>{for(const [k,v] of Object.entries(obj))R.tables.push([grp,k,fmtExifVal(k,v)])};
    add('EXIF',E.ifd0);add('EXIF',E.exif);add('GPS',E.gps);
    if(E.maker)R.tables.push(['EXIF','MakerNote',`${fmtBytes(E.maker.size)}${E.maker.head?` · empieza con "${E.maker.head}"`:''} (datos privados del fabricante)`]);
    if(Object.keys(E.ifd1).length)add('Miniatura EXIF',Object.fromEntries(Object.entries(E.ifd1).filter(([k])=>!/Inicio/.test(k))));
    R.gps=gpsDecimal(E.gps);
  }
  /* XMP */
  if(xmpStr){const X=parseXmp(xmpStr);R.xmp=X;for(const [k,v] of X.props)R.tables.push(['XMP',k,v])}
  /* Photoshop */
  if(app13.length){
    let tot=0;for(const a of app13)tot+=a.length;const all=new Uint8Array(tot);let o=0;for(const a of app13){all.set(a,o);o+=a.length}
    R.irb=parseIRB(all);
    for(const r of R.irb){
      const nm=IRB_NAMES[r.id]||((r.id>=0x07D0&&r.id<=0x0BB6)?'Trazado guardado':'Recurso 0x'+r.id.toString(16).toUpperCase().padStart(4,'0'));
      let v=fmtBytes(r.data.length);
      if(r.id===0x0404){R.iptc=parseIptc(r.data);R.iptcRaw=r.data;v=`${R.iptc.length} campos`}
      else if(r.id===0x0425)v=Array.from(r.data).map(x=>x.toString(16).padStart(2,'0')).join('');
      else if(r.id===0x0421){const pv=psVersion(r.data);if(pv){R.psv=pv;v=`${pv.writer}${pv.reader&&pv.reader!==pv.writer?' · lector: '+pv.reader:''}`}}
      else if(r.id===0x0406&&r.data.length>=6){const q=((be16(r.data,0)<<16)>>16)+4,f=be16(r.data,2);R.psQuality=q;v=`Calidad ${q} de 12 · ${({0:'estándar',1:'optimizado',0x101:'progresivo'})[f]||'formato '+f}`}
      else if(r.id===0x03ED&&r.data.length>=16)v=`${(be32(r.data,0)/65536).toFixed(0)} × ${(be32(r.data,8)/65536).toFixed(0)} ppp`;
      else if(r.id===0x040C||r.id===0x0409){const w=be32(r.data,4),h=be32(r.data,8);v=`${w}×${h} px, ${fmtBytes(r.data.length)}`}
      else if(r.id===0x0BB7)v=latin(r.data.subarray(1,1+r.data[0]));
      else if(r.id===0x040A)v=r.data[0]?'marcada con copyright':'sin marca';
      else if(r.id===0x040B)v=latin(r.data).replace(/\0/g,'');
      else if(r.id>=0x07D0&&r.id<=0x0BB6){const subs=readPaths(r.data);R.paths.push({name:r.name||('Trazado '+(R.paths.length+1)),subs});v=`"${r.name||'sin nombre'}" · ${subs.length} figura(s), ${subs.reduce((a,s)=>a+s.knots.length,0)} puntos`}
      else if(r.id===0x0401){const subs=readPaths(r.data);if(subs.length)R.paths.push({name:'Trazado de trabajo',subs});v=`${subs.length} figura(s)`}
      else if(r.id===0x0424&&!xmpStr){const X=parseXmp(utf8(r.data));R.xmp=X;for(const [k,val] of X.props)R.tables.push(['XMP',k,val])}
      else if(r.id===0x0422&&!exifBytes){/* EXIF dentro de Photoshop */}
      R.tables.push(['Photoshop',nm+(r.name&&!(r.id>=0x07D0&&r.id<=0x0BB6)?` "${r.name}"`:''),v]);
    }
    for(const f of R.iptc)R.tables.push(['IPTC',f.k,f.v]);
    const dg=R.irb.find(r=>r.id===0x0425);
    if(dg&&R.iptcRaw){const hexd=Array.from(dg.data).map(x=>x.toString(16).padStart(2,'0')).join('');R.iptcDigestOk=hexd===md5(R.iptcRaw);R.iptcDigestZero=/^0+$/.test(hexd)}
  }
  /* imágenes incrustadas */
  R.embedded=findEmbedded(buf,mainEnd,ranges);
  if(R.trailing)for(const e of R.embedded)if(e.off>=R.trailing.off)e.where='añadida después del final de la imagen';

  /* ───── hallazgos ───── */
  const F=R.findings,E=R.exif,X=R.xmp;
  const sw=[...new Set([E&&E.ifd0['Software'],X&&X.p&&X.p.CreatorTool,R.psv&&R.psv.writer,...(X?X.history.map(h=>h.agent):[])].filter(Boolean))].join(' · ');
  const editors=[[/photoshop/i,'Adobe Photoshop'],[/lightroom/i,'Adobe Lightroom'],[/camera raw/i,'Adobe Camera Raw'],[/gimp/i,'GIMP'],[/snapseed/i,'Snapseed'],[/picsart/i,'Picsart'],[/canva/i,'Canva'],[/pixelmator/i,'Pixelmator'],[/affinity/i,'Affinity Photo'],[/paint\.net/i,'Paint.NET'],[/facetune/i,'Facetune'],[/meitu/i,'Meitu'],[/lightx/i,'LightX'],[/remini/i,'Remini'],[/capcut/i,'CapCut'],[/photopea/i,'Photopea'],[/fotor/i,'Fotor'],[/vsco/i,'VSCO'],[/inshot/i,'InShot'],[/polarr/i,'Polarr'],[/firefly/i,'Adobe Firefly'],[/picasa/i,'Picasa'],[/acdsee/i,'ACDSee'],[/corel/i,'Corel']];
  const found=[...new Set(editors.filter(([re])=>re.test(sw)).map(([,n])=>n))];
  if(found.length)F.push({sev:'media',c:'file',t:`Pasó por ${found.join(', ')}`,d:`El archivo dice que lo guardó un editor (${sw.slice(0,160)}). Abrir y volver a guardar no prueba que se haya cambiado el contenido, pero sí que no es el archivo original de la cámara.`});
  else if(R.irb.length)F.push({sev:'info',c:'file',t:'Tiene bloque de Photoshop (APP13)',d:'Lo escriben Photoshop y otros programas que guardan datos IPTC (editores, gestores de fotos, algunos sitios web). Por sí solo no prueba edición.'});

  const dO=E&&exifDate(E.exif['Fecha original']),dM=E&&exifDate(E.ifd0['Fecha de modificación']);
  const xC=X&&X.p&&isoDate(X.p.CreateDate),xM=X&&X.p&&isoDate(X.p.ModifyDate),xMd=X&&X.p&&isoDate(X.p.MetadataDate);
  if(dO)R.dates.push(['Tomada (EXIF)',dO]);if(E&&exifDate(E.exif['Fecha digitalizada']))R.dates.push(['Digitalizada (EXIF)',exifDate(E.exif['Fecha digitalizada'])]);
  if(dM)R.dates.push(['Modificada (EXIF)',dM]);if(xC)R.dates.push(['Creada (XMP)',xC]);if(xM)R.dates.push(['Modificada (XMP)',xM]);if(xMd)R.dates.push(['Metadatos cambiados (XMP)',xMd]);
  const first=dO||xC,last=[dM,xM,xMd].filter(Boolean).sort((a,b)=>b-a)[0];
  if(first&&last&&last-first>90000)F.push({sev:'alta',c:'file',t:`Se modificó ${span(last-first)} después de crearse`,d:`Creada: ${first.toLocaleString('es-MX')} · última modificación: ${last.toLocaleString('es-MX')}. Las cámaras escriben las dos fechas iguales; si difieren, alguien la volvió a guardar.`});

  if(X&&X.history.length){
    const acts=X.history.map(h=>h.action).filter(Boolean);
    F.push({sev:acts.some(a=>/saved|derived|converted|produced|edited/i.test(a))?'alta':'media',c:'file',t:`Historial de edición: ${X.history.length} paso(s)`,d:'El XMP guarda los pasos que registró el editor: acción, fecha, programa y qué cambió. Míralos en "Historial".'});
  }
  if(X&&X.ancestors.length)F.push({sev:'alta',c:'file',t:`Se combinaron ${X.ancestors.length} archivo(s) más`,d:'Photoshop anota en "DocumentAncestors" los documentos que se pegaron o colocaron dentro de esta imagen. Es una de las pistas más fuertes de montaje.'});
  if(X&&X.derived)F.push({sev:'media',c:'file',t:'Deriva de otro documento',d:'El XMP dice que este archivo se creó a partir de otro (DerivedFrom): por ejemplo, exportado desde un PSD o convertido desde RAW.'});
  if(X&&X.p&&X.p.DocumentID&&X.p.OriginalDocumentID&&X.p.DocumentID!==X.p.OriginalDocumentID)F.push({sev:'media',c:'file',t:'El documento cambió de identidad',d:`ID original: ${X.p.OriginalDocumentID} · ID actual: ${X.p.DocumentID}. Cambia cuando se guarda como un documento nuevo.`});
  if(X&&X.crop)F.push({sev:'alta',c:'file',t:'Recorte registrado por Camera Raw/Lightroom',d:`Se recortó: arriba ${(X.crop.t*100).toFixed(1)}%, izquierda ${(X.crop.l*100).toFixed(1)}%, abajo ${((1-X.crop.b)*100).toFixed(1)}%, derecha ${((1-X.crop.r)*100).toFixed(1)}%${X.crop.a?`, girada ${X.crop.a}°`:''}.`});
  if(X&&X.p){const adj=Object.keys(X.p).filter(k=>/^(Exposure2012|Contrast2012|Highlights2012|Shadows2012|Clarity2012|Dehaze|Texture|Vibrance|Saturation|Temperature|Tint|HasSettings)$/.test(k)&&X.p[k]&&X.p[k]!=='0'&&X.p[k]!=='+0'&&!/false/i.test(X.p[k]));
    if(adj.length>1)F.push({sev:'media',c:'file',t:'Ajustes de revelado guardados',d:'Camera Raw/Lightroom dejó ajustes: '+adj.map(k=>k.replace('2012','')+' '+X.p[k]).join(', ')+'.'})}
  if(R.paths.length)F.push({sev:'alta',c:'file',t:`Trazados de Photoshop: ${R.paths.length}`,d:'Son selecciones dibujadas a mano con la pluma (para recortar, borrar o pegar algo). Se dibujan en "Trazados" sobre la imagen: marcan las piezas que se trabajaron.'});
  if(R.iptcDigestOk===false&&!R.iptcDigestZero)F.push({sev:'media',c:'file',t:'El IPTC se cambió fuera de Photoshop',d:'Photoshop guarda una huella MD5 de los datos IPTC. No coincide con los datos actuales: otro programa editó el título, autor, fecha o descripción después.'});
  if(E&&E.exif['Ancho según EXIF']&&R.sof){const ew=E.exif['Ancho según EXIF'][0],eh=E.exif['Alto según EXIF']&&E.exif['Alto según EXIF'][0];
    if(ew&&eh&&!((ew===R.sof.w&&eh===R.sof.h)||(ew===R.sof.h&&eh===R.sof.w)))F.push({sev:'alta',c:'file',t:'Tamaño distinto al que dice el EXIF',d:`El EXIF dice ${ew}×${eh} px y la imagen mide ${R.sof.w}×${R.sof.h} px: se recortó o redimensionó con un programa que copió el EXIF viejo.`})}
  if(R.dqt){
    if(R.dqt.ijg)R.tables.push(['JPEG','Tablas de cuantización',`estándar IJG/libjpeg, calidad ${R.dqt.q}${R.dqt.chromaOk?'':' (crominancia propia)'}`]);
    else R.tables.push(['JPEG','Tablas de cuantización',`propias del programa o cámara · calidad equivalente ≈${R.dqt.q}`]);
    if(R.dqt.ijg&&E&&E.ifd0['Fabricante']&&!found.length)F.push({sev:'info',c:'inf',t:'Recomprimida con tablas estándar',d:`Dice venir de ${E.ifd0['Fabricante']} ${E.ifd0['Modelo']||''}, pero usa tablas libjpeg de calidad ${R.dqt.q}. Muchas cámaras usan tablas propias; esto sugiere que se volvió a guardar, aunque algunos teléfonos sí usan las estándar.`});
    if(R.irb.length&&R.psQuality==null&&R.dqt.ijg)F.push({sev:'info',c:'inf',t:'Bloque de Photoshop pero no la compresión de Photoshop',d:'Photoshop usa sus propias tablas. Que el bloque esté pero la compresión sea estándar indica que la imagen se re-guardó después con otro programa o sitio web.'});
  }
  if(R.irb.length&&!E)F.push({sev:'info',c:'file',t:'Sin datos de cámara',d:'Tiene datos de editor pero no EXIF de cámara: se borraron o la imagen no salió de una cámara.'});
  if(R.trailing&&R.trailing.kind!=='relleno de ceros')F.push({sev:'alta',c:'file',t:`Hay ${fmtBytes(R.trailing.len)} escondidos después del final de la imagen`,d:`Los visores ignoran lo que va después del final. ${R.trailing.kind?'Parece '+R.trailing.kind+'.':'Formato no reconocido.'} Puedes descargarlo abajo.`});
  if(R.gps)F.push({sev:'info',c:'file',t:'Guarda la ubicación GPS',d:`${R.gps.lat}, ${R.gps.lon}`});
  if(R.embedded.length)F.push({sev:'info',c:'file',t:`${R.embedded.length} imagen(es) escondida(s) dentro del archivo`,d:'Miniaturas o vistas previas que el programa guardó. Si no se actualizaron al editar, muestran cómo era la foto antes. Se comparan abajo con la imagen actual.'});
  if(!F.length)F.push({sev:'info',c:'file',t:'Sin rastros de edición en el archivo',d:'No hay historial, fechas distintas, miniaturas ni bloques de editores. Ojo: si pasó por WhatsApp o redes, esos datos se borran solos, así que esto no prueba que sea original.'});
  return R;
}

/* ───────── interfaz ───────── */
let token=0;
async function run(buf,meta,ctx){
  const my=++token;freeUrls();
  const box=$('#forense');if(!box)return;
  let R;try{R=analyze(buf,meta)}catch(e){console.warn(e);$('#fxSummary').textContent='No se pudo leer la estructura del archivo.';return}
  state.R=R;state.ctx=ctx;
  renderFindings(R);renderHistory(R);renderTable(R);renderDownloads(R,buf);
  const emb=$('#fxEmbedded');emb.innerHTML='';
  if(!R.embedded.length&&!R.paths.length){emb.innerHTML='<div class="empty">No hay miniaturas, vistas previas ni trazados guardados dentro del archivo.</div>'}
  for(const e of R.embedded){
    if(my!==token)return;
    const bytes=buf.slice(e.off,e.off+e.len);let bmp;
    try{bmp=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}))}catch(err){continue}
    const card=document.createElement('div');card.className='fig fx-emb';
    const url=blobUrl(bytes,'image/jpeg');
    const main=ctx.canvas;
    let cmp;try{cmp=compareTo(main,bmp)}catch(err){cmp={aspect:false}}
    let crop=null;
    if(!cmp.aspect){try{crop=findCrop(bmp,main);if(crop)crop.kind='actual-dentro';else{const c2=findCrop(main,bmp);if(c2){crop=c2;crop.kind='emb-dentro'}}}catch(err){}}
    let verdict,sev;
    if(cmp.aspect&&cmp.same){verdict='Coincide con la imagen actual: no muestra cambios.';sev='ok'}
    else if(cmp.aspect&&cmp.other){verdict='Muestra otra imagen distinta a la actual: el contenido se reemplazó o se editó mucho después de crear la miniatura.';sev='hot'}
    else if(cmp.aspect&&cmp.regions){verdict=`Difiere en ${cmp.regions} zona(s) (${cmp.pct.toFixed(1)}% de la imagen). Están marcadas en rojo: ahí se cambió algo después de crear la miniatura.`;sev='hot'}
    else if(cmp.aspect){verdict='Coincide salvo diferencias leves de compresión o color.';sev='ok'}
    else if(crop&&crop.kind==='actual-dentro'){verdict=`La imagen actual es un RECORTE de esta: se quitó ${(100-crop.w*crop.h*100).toFixed(0)}% del área. El rectángulo marca lo que quedó; lo de afuera es lo que se cortó.`;sev='hot'}
    else if(crop&&crop.kind==='emb-dentro'){verdict='Esta miniatura es una parte de la imagen actual: la imagen se amplió o se le agregó espacio alrededor.';sev='hot'}
    else{verdict=`Proporción distinta (${bmp.width}×${bmp.height} contra ${ctx.origW}×${ctx.origH}): la imagen se recortó, giró o cambió de tamaño después. Compárala a simple vista.`;sev='warn'}
    const cv=document.createElement('canvas');cv.width=bmp.width;cv.height=bmp.height;const cx=cv.getContext('2d');cx.drawImage(bmp,0,0);
    if(crop&&crop.kind==='actual-dentro'){cx.fillStyle='rgba(0,0,0,.55)';const W=cv.width,H=cv.height,x=crop.x*W,y=crop.y*H,w=crop.w*W,h=crop.h*H;cx.fillRect(0,0,W,y);cx.fillRect(0,y+h,W,H-y-h);cx.fillRect(0,y,x,h);cx.fillRect(x+w,y,W-x-w,h);cx.strokeStyle='#FFC83D';cx.lineWidth=Math.max(1,W/120);cx.strokeRect(x,y,w,h)}
    card.innerHTML=`<div class="cv pair"></div><div class="meta"><b>Imagen en ${esc(e.where)}</b><span class="tag">${e.w}×${e.h} px · ${fmtBytes(e.len)} · byte ${e.off.toLocaleString('es-MX')}</span><p class="why fx-${sev}">${esc(verdict)}</p><div class="fx-btns"><a class="btn ghost sm" download="escondida_${e.off}.jpg" href="${url}">Descargar</a></div></div>`;
    const pair=card.querySelector('.pair');
    const lab=(c,t)=>{const w=document.createElement('figure');w.className='fx-fig';w.appendChild(c);const f=document.createElement('figcaption');f.textContent=t;w.appendChild(f);return w};
    pair.appendChild(lab(cv,'Escondida'));
    if(cmp.aspect&&cmp.heat){pair.appendChild(lab(cmp.heat,cmp.regions?'Actual · cambios':'Actual'));
      const a=document.createElement('a');a.className='btn ghost sm';a.textContent='Descargar mapa';a.download='cambios_'+e.off+'.png';cmp.heat.toBlob(b=>{if(b)a.href=blobUrl(b)});card.querySelector('.fx-btns').appendChild(a)}
    else{const c=document.createElement('canvas');c.width=main.width;c.height=main.height;c.getContext('2d').drawImage(main,0,0);pair.appendChild(lab(c,'Actual'))}
    pair.querySelectorAll('canvas').forEach(c=>c.addEventListener('click',()=>zoom(c)));
    emb.appendChild(card);
  }
  for(const p of R.paths){
    const main=ctx.canvas;const c=document.createElement('canvas');c.width=main.width;c.height=main.height;const x=c.getContext('2d');
    x.drawImage(main,0,0);x.fillStyle='rgba(0,0,0,.35)';x.fillRect(0,0,c.width,c.height);
    x.strokeStyle='#FFC83D';x.fillStyle='rgba(255,200,61,.25)';x.lineWidth=Math.max(2,c.width/250);
    const W=c.width,H=c.height;x.beginPath();
    for(const s of p.subs){const k=s.knots;x.moveTo(k[0].a.x*W,k[0].a.y*H);
      for(let i=1;i<=k.length-(s.closed?0:1);i++){const A=k[i-1],B=k[i%k.length];x.bezierCurveTo(A.post.x*W,A.post.y*H,B.pre.x*W,B.pre.y*H,B.a.x*W,B.a.y*H)}
      if(s.closed)x.closePath()}
    x.fill('evenodd');x.stroke();
    const card=document.createElement('div');card.className='fig';
    card.innerHTML=`<div class="cv"></div><div class="meta"><b>Trazado: ${esc(p.name)}</b><span class="tag">${p.subs.length} figura(s)</span><p class="why">Selección dibujada a mano en Photoshop. Lo que está dentro de la línea amarilla es la pieza que se recortó, se borró o se pegó. Las coordenadas son del documento al guardarse: si después se recortó, el trazado puede verse desplazado.</p><div class="fx-btns"></div></div>`;
    card.querySelector('.cv').appendChild(c);c.addEventListener('click',()=>zoom(c));
    const a=document.createElement('a');a.className='btn ghost sm';a.textContent='Descargar';a.download='trazado.png';c.toBlob(b=>{if(b)a.href=blobUrl(b)});card.querySelector('.fx-btns').appendChild(a);
    emb.appendChild(card);
  }
}
const state={};
function renderFindings(R){
  const order={alta:0,media:1,info:2};
  const F=R.findings.slice().sort((a,b)=>order[a.sev]-order[b.sev]);
  const n=F.filter(f=>f.sev==='alta').length,m=F.filter(f=>f.sev==='media').length;
  $('#fxSummary').textContent=n?`${n} señal(es) fuerte(s) de edición${m?` y ${m} moderada(s)`:''} en la estructura del archivo.`:m?`${m} señal(es) moderada(s): el archivo pasó por un programa, sin pruebas claras de cambios en el contenido.`:'El archivo no guarda rastros claros de edición.';
  $('#fxFindings').innerHTML=F.map(f=>`<div class="fx-find fx-${f.sev}"><div class="fx-sev">${({alta:'Fuerte',media:'Moderada',info:'Dato'})[f.sev]}</div><div><b>${esc(f.t)}</b> ${conf(f.c)}<p>${esc(f.d)}</p></div></div>`).join('');
}
function renderHistory(R){
  const el=$('#fxHistory');const X=R.xmp;const items=[];
  for(const [k,d] of R.dates)items.push({when:d,t:k,d:''});
  if(X)for(const h of X.history){const d=isoDate(h.when);items.push({when:d,t:({created:'Creado',saved:'Guardado',converted:'Convertido',derived:'Derivado',edited:'Editado',produced:'Producido',copied:'Copiado',managed:'Administrado',printed:'Impreso',published:'Publicado',cropped:'Recortado',resized:'Redimensionado'})[h.action]||h.action||'Paso',d:[h.agent,h.changed?'cambió: '+h.changed:'',h.params].filter(Boolean).join(' · ')})}
  const anc=X&&X.ancestors.length?`<h3 style="margin-top:14px">Documentos combinados (${X.ancestors.length})</h3><ul class="fx-anc">${X.ancestors.slice(0,60).map(a=>`<li class="mono">${esc(a)}</li>`).join('')}</ul>`:'';
  if(!items.length&&!anc){el.innerHTML='<div class="empty">No hay fechas ni historial guardado.</div>';return}
  items.sort((a,b)=>(a.when?a.when.getTime():Infinity)-(b.when?b.when.getTime():Infinity));
  el.innerHTML=`<ol class="fx-tl">${items.map(i=>`<li><span class="mono">${i.when?esc(i.when.toLocaleString('es-MX')):'sin fecha'}</span><b>${esc(i.t)}</b>${i.d?`<span class="muted">${esc(i.d)}</span>`:''}</li>`).join('')}</ol>${anc}`;
}
function renderTable(R){
  const rows=R.tables;
  if(R.gps)rows.push(['GPS','Mapa',`https://www.openstreetmap.org/?mlat=${R.gps.lat}&mlon=${R.gps.lon}#map=17/${R.gps.lat}/${R.gps.lon}`]);
  $('#fxTable').innerHTML=rows.length?rows.map(([g,k,v])=>`<tr><td class="k"><span class="fx-grp">${esc(g)}</span> ${esc(k)}</td><td class="v">${/^https:\/\//.test(v)?`<a href="${esc(v)}" target="_blank" rel="noopener">${esc(v)}</a>`:esc(String(v).slice(0,600))}</td></tr>`).join(''):'<tr><td colspan="2" class="muted">El archivo no trae metadatos.</td></tr>';
}
function renderDownloads(R,buf){
  const d=$('#fxDownloads');d.innerHTML='';
  const add=(label,data,name,type)=>{const a=document.createElement('a');a.className='btn ghost sm';a.textContent=label;a.download=name;a.href=blobUrl(data,type);d.appendChild(a)};
  const rep={archivo:state.ctx.name,formato:R.format,tamaño:buf.length,hallazgos:R.findings.map(f=>({nivel:f.sev,titulo:f.t,detalle:f.d})),fechas:R.dates.map(([k,v])=>({k,v:v.toISOString()})),historial:R.xmp?R.xmp.history:[],documentosCombinados:R.xmp?R.xmp.ancestors:[],metadatos:R.tables.map(([g,k,v])=>({grupo:g,dato:k,valor:v})),imagenesEscondidas:R.embedded.map(e=>({donde:e.where,byte:e.off,bytes:e.len,ancho:e.w,alto:e.h})),gps:R.gps||null,datosAlFinal:R.trailing?{byte:R.trailing.off,bytes:R.trailing.len,tipo:R.trailing.kind}:null};
  add('Reporte (JSON)',JSON.stringify(rep,null,2),'reporte_forense.json','application/json');
  if(R.xmp&&R.xmp.raw)add('XMP completo',R.xmp.raw,'metadatos.xmp','application/rdf+xml');
  if(R.exif&&R.exif.thumb&&!R.embedded.length)add('Miniatura EXIF',R.exif.thumb,'miniatura_exif.jpg','image/jpeg');
  if(R.trailing)add(`Datos del final (${fmtBytes(R.trailing.len)})`,R.trailing.bytes,'datos_al_final.bin','application/octet-stream');
  const clean=stripMeta(buf);if(clean)add('Copia sin metadatos',clean,'sin_metadatos.jpg','image/jpeg');
}
/* Copia limpia: quita APP1..APP15 y COM de un JPEG (útil para compartir sin datos personales). */
function stripMeta(b){
  if(b[0]!==0xFF||b[1]!==0xD8)return null;const w=walkJpeg(b,0);if(!w)return null;
  const parts=[b.subarray(0,2)];let last=2;
  for(const s of w.segs){if((s.m>=0xE1&&s.m<=0xEF&&s.m!==0xEE)||s.m===0xFE){parts.push(b.subarray(last,s.off));last=s.d+s.len}}
  parts.push(b.subarray(last,w.end));return new Blob(parts,{type:'image/jpeg'});
}
function zoom(c){
  let dlg=$('#fxZoom');
  if(!dlg){dlg=document.createElement('dialog');dlg.id='fxZoom';dlg.className='fx-zoom';dlg.innerHTML='<button type="button" class="btn sm" aria-label="Cerrar">Cerrar</button><div></div>';document.body.appendChild(dlg);dlg.querySelector('button').onclick=()=>dlg.close();dlg.addEventListener('click',e=>{if(e.target===dlg)dlg.close()})}
  const box=dlg.querySelector('div');box.innerHTML='';const k=document.createElement('canvas');k.width=c.width;k.height=c.height;k.getContext('2d').drawImage(c,0,0);box.appendChild(k);
  dlg.showModal?dlg.showModal():dlg.setAttribute('open','');
}
window.Forense={run,analyze,md5,_walk:walkJpeg};
})();
