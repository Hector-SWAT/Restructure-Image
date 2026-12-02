/* Esteganálisis LSB (mensajes escondidos en el bit menos significativo de los píxeles).
   Inspirado en StegExpose (Boehm, Universidad de Kent): combina detectores publicados
   y los fusiona en una sola calificación con umbral ajustable (0.2 por defecto).
   - Sample Pairs Analysis (Dumitrescu, Wu y Wang, 2003)
   - RS Analysis (Fridrich, Goljan y Du, 2001)
   - Ataque Chi-cuadrada (Westfeld y Pfitzmann, 2000)
   Además: visor de planos de bits, extractor de datos LSB y análisis por lotes con CSV.
   Implementación propia en JavaScript; todo corre en el navegador. */
(function(){
"use strict";
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtBytes=n=>n<1024?Math.round(n)+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(2)+' MB';
const pct=v=>(v*100).toFixed(1)+'%';
const MAXPX=16e6;
const CH=['Rojo','Verde','Azul'];
const S={threshold:0.2,cur:null,urls:[]};
function url(data,type){const u=URL.createObjectURL(data instanceof Blob?data:new Blob([data],{type}));S.urls.push(u);return u}

/* ───────── píxeles exactos ───────── */
/* Para esteganálisis los valores deben ser idénticos a los del archivo: sin redimensionar,
   sin corrección de color y sin premultiplicar el alfa. */
async function exactPixels(blob){
  const bmp=await createImageBitmap(blob,{premultiplyAlpha:'none',colorSpaceConversion:'none'});
  let w=bmp.width,h=bmp.height,crop=null;
  if(w*h>MAXPX){const s=Math.sqrt(MAXPX/(w*h));const cw=Math.floor(w*s),chh=Math.floor(h*s);crop={x:(w-cw)>>1,y:(h-chh)>>1,w:cw,h:chh}}
  const c=document.createElement('canvas');c.width=crop?crop.w:w;c.height=crop?crop.h:h;
  const x=c.getContext('2d',{willReadFrequently:true,colorSpace:'srgb'});
  x.drawImage(bmp,crop?crop.x:0,crop?crop.y:0,c.width,c.height,0,0,c.width,c.height);
  const d=x.getImageData(0,0,c.width,c.height).data;
  if(bmp.close)bmp.close();
  return {w:c.width,h:c.height,d,crop,ow:w,oh:h};
}
function hasAlpha(P){const d=P.d;for(let i=3;i<d.length;i+=4)if(d[i]!==255)return true;return false}

/* ───────── Sample Pairs Analysis ───────── */
function spa(P,c){
  const {w,h,d}=P;let X=0,Y=0,Z=0,W=0,N=0;
  const pair=(u,v)=>{
    if(u===v)Z++;else if((u>>1)===(v>>1))W++;
    if(((v&1)===0&&u<v)||((v&1)===1&&u>v))X++;
    if(((v&1)===0&&u>v)||((v&1)===1&&u<v))Y++;
    N++;
  };
  for(let y=0;y<h;y++){const r=y*w*4+c;for(let x=0;x+1<w;x++){const i=r+x*4;if(d[i-c+3]<255||d[i-c+7]<255)continue;pair(d[i],d[i+4])}}
  for(let y=0;y+1<h;y++){const r=y*w*4+c;for(let x=0;x<w;x++){const i=r+x*4,j=i+w*4;if(d[i-c+3]<255||d[j-c+3]<255)continue;pair(d[i],d[j])}}
  if(!N)return null;
  const a=0.5*(W+Z),b=2*X-N,cc=Y-X;
  let p;
  if(a===0)p=b?cc/b:0;
  else{const disc=b*b-4*a*cc;if(disc>=0){const r1=(-b+Math.sqrt(disc))/(2*a),r2=(-b-Math.sqrt(disc))/(2*a);p=Math.abs(r1)<=Math.abs(r2)?r1:r2}else p=b?cc/b:0}
  return Math.max(0,Math.min(1,Math.abs(p)));
}

/* ───────── RS Analysis ───────── */
function rs(P,c){
  const {w,h,d}=P;
  const f1=v=>v^1,fn=v=>((v+1)^1)-1;
  const disc=g=>Math.abs(g[1]-g[0])+Math.abs(g[2]-g[1])+Math.abs(g[3]-g[2]);
  function counts(flipAll){
    let Rm=0,Sm=0,Rn=0,Sn=0,n=0;const g=[0,0,0,0],t=[0,0,0,0];
    for(let y=0;y<h;y++){const r=y*w*4;
      for(let x=0;x+4<=w;x+=4){
        let ok=true;for(let k=0;k<4;k++){const i=r+(x+k)*4;if(d[i+3]<255){ok=false;break}const v=d[i+c];g[k]=flipAll?v^1:v}
        if(!ok)continue;n++;
        const f0=disc(g);
        t[0]=g[0];t[1]=f1(g[1]);t[2]=f1(g[2]);t[3]=g[3];const fm=disc(t);
        t[1]=fn(g[1]);t[2]=fn(g[2]);const fneg=disc(t);
        if(fm>f0)Rm++;else if(fm<f0)Sm++;
        if(fneg>f0)Rn++;else if(fneg<f0)Sn++;
      }}
    return n?{Rm:Rm/n,Sm:Sm/n,Rn:Rn/n,Sn:Sn/n}:null;
  }
  const A=counts(false),B=counts(true);if(!A||!B)return null;
  const d0=A.Rm-A.Sm,d1=B.Rm-B.Sm,dn0=A.Rn-A.Sn,dn1=B.Rn-B.Sn;
  const a=2*(d1+d0),b=dn0-dn1-d1-3*d0,cc=d0-dn0;
  let z;
  if(Math.abs(a)<1e-12)z=b?-cc/b:0;
  else{const ds=b*b-4*a*cc;if(ds<0)return 0;const r1=(-b+Math.sqrt(ds))/(2*a),r2=(-b-Math.sqrt(ds))/(2*a);z=Math.abs(r1)<=Math.abs(r2)?r1:r2}
  const p=z/(z-0.5);
  return Math.max(0,Math.min(1,isFinite(p)?p:0));
}

/* ───────── Chi-cuadrada ───────── */
function lnGamma(x){const g=[76.18009172947146,-86.50532032941677,24.01409824083091,-1.231739572450155,0.1208650973866179e-2,-0.5395239384953e-5];let y=x,t=x+5.5;t-=(x+0.5)*Math.log(t);let s=1.000000000190015;for(const c of g)s+=c/++y;return -t+Math.log(2.5066282746310005*s/x)}
function gammaP(a,x){
  if(x<=0)return 0;
  if(x<a+1){let sum=1/a,del=sum,ap=a;for(let n=0;n<500;n++){ap++;del*=x/ap;sum+=del;if(Math.abs(del)<Math.abs(sum)*1e-12)break}return sum*Math.exp(-x+a*Math.log(x)-lnGamma(a))}
  let b=x+1-a,c=1/1e-300,dd=1/b,hh=dd;
  for(let i=1;i<500;i++){const an=-i*(i-a);b+=2;dd=an*dd+b;if(Math.abs(dd)<1e-300)dd=1e-300;c=b+an/c;if(Math.abs(c)<1e-300)c=1e-300;dd=1/dd;const del=dd*c;hh*=del;if(Math.abs(del-1)<1e-12)break}
  return 1-Math.exp(-x+a*Math.log(x)-lnGamma(a))*hh;
}
function chiP(hist){
  let chi=0,k=0;
  for(let i=0;i<128;i++){const e=(hist[2*i]+hist[2*i+1])/2;if(e<=4)continue;const o=hist[2*i];chi+=(o-e)*(o-e)/e;k++}
  if(k<2)return null;
  return 1-gammaP((k-1)/2,chi/2);
}
/* Recorre la imagen en orden de lectura y calcula la probabilidad de inserción en tramos crecientes (1%..100%).
   La inserción secuencial (la más común) deja p≈1 al principio y cae donde termina el mensaje. */
function chiCurve(P){
  const {w,h,d}=P,N=w*h,steps=100,hist=[new Float64Array(256),new Float64Array(256),new Float64Array(256)];
  const curve=[];let next=1,seg=new Float64Array(256),segCurve=[];
  const segSize=Math.max(1,Math.floor(N/steps));let inSeg=0;
  for(let i=0;i<N;i++){
    const j=i*4;
    if(d[j+3]===255){for(let c=0;c<3;c++){hist[c][d[j+c]]++;seg[d[j+c]]++}}
    if(++inSeg>=segSize||i===N-1){const ps=chiP(seg);segCurve.push(ps==null?0:ps);seg=new Float64Array(256);inSeg=0}
    if(i+1>=Math.floor(N*next/steps)){const ps=[0,1,2].map(c=>chiP(hist[c])).filter(v=>v!=null);curve.push(ps.length?ps.reduce((a,v)=>a+v,0)/ps.length:0);next++}
  }
  /* inserción secuencial: tramo inicial donde la probabilidad acumulada se mantiene alta */
  let k=0;while(k<curve.length&&curve[k]>0.95)k++;
  return {curve,seg:segCurve,est:k/curve.length,pAll:curve[curve.length-1]||0};
}

/* ───────── análisis completo ───────── */
function analyzePixels(P,lossy){
  const t0=performance.now();
  const sp=[0,1,2].map(c=>spa(P,c)),r=[0,1,2].map(c=>rs(P,c));
  const ch=chiCurve(P);
  const avg=a=>{const v=a.filter(x=>x!=null);return v.length?v.reduce((s,x)=>s+x,0)/v.length:null};
  const SP=avg(sp),RS=avg(r),CH=ch.est;
  /* La fusión usa los dos estimadores cuantitativos. La chi-cuadrada se muestra aparte: en fotos con
     histograma suave da probabilidades altas aunque estén limpias, y solo es fiable con inserción secuencial. */
  const parts=[SP,RS].filter(v=>v!=null);
  const fusion=parts.reduce((a,v)=>a+v,0)/parts.length;
  const opaque=countOpaque(P);
  return {sp,rs:r,chi:ch,SP,RS,CH,fusion,bytes:fusion*opaque*3/8,opaque,ms:performance.now()-t0,lossy,w:P.w,h:P.h,crop:P.crop};
}
function countOpaque(P){let n=0;for(let i=3;i<P.d.length;i+=4)if(P.d[i]===255)n++;return n}

/* ───────── extractor LSB ───────── */
const SIGS=[['PK\x03\x04','ZIP'],['\x89PNG','PNG'],['\xff\xd8\xff','JPEG'],['GIF8','GIF'],['%PDF','PDF'],['Rar!','RAR'],['7z\xbc\xaf','7z'],['\x1f\x8b','GZIP'],['BM','BMP'],['RIFF','RIFF'],['ID3','MP3'],['OggS','OGG'],['-----BEGIN','texto PEM/PGP'],['{"','JSON'],['<?xml','XML'],['<html','HTML'],['MZ','ejecutable de Windows'],['\x7fELF','ejecutable de Linux']];
function chanList(spec){return spec.split('').map(ch=>({r:0,g:1,b:2,a:3})[ch])}
function extract(P,spec,maxBytes){
  const {w,h,d}=P,chs=chanList(spec.ch),bits=spec.bits,out=new Uint8Array(maxBytes);let byte=0,nb=0,o=0;
  const total=w*h;
  for(let k=0;k<total&&o<maxBytes;k++){
    const i=spec.order==='xy'?k:((k%h)*w+Math.floor(k/h));
    const j=i*4;
    for(const c of chs){
      for(let b=bits-1;b>=0;b--){const bit=(d[j+c]>>b)&1;
        if(spec.pack==='msb')byte=(byte<<1)|bit;else byte|=bit<<nb;
        if(++nb===8){out[o++]=byte&255;byte=0;nb=0;if(o>=maxBytes)break}}
      if(o>=maxBytes)break;
    }
  }
  return out.subarray(0,o);
}
function latin(b){let s='';for(let i=0;i<b.length;i++)s+=String.fromCharCode(b[i]);return s}
function printable(b){let n=0;for(const v of b)if((v>=32&&v<127)||v===9||v===10||v===13||v>=0xC2)n++;return b.length?n/b.length:0}
function scoreChunk(b,cap){
  const s=latin(b.subarray(0,64));
  for(const [m,n] of SIGS)if(s.startsWith(m))return {score:1,what:'Empieza con la firma de '+n,start:0};
  for(const [m,n] of SIGS)if(m.length>=3){const k=s.indexOf(m);if(k>0&&k<16)return {score:0.9,what:`Firma de ${n} en el byte ${k}`,start:k}}
  const lenBE=(b[0]<<24|b[1]<<16|b[2]<<8|b[3])>>>0,lenLE=(b[3]<<24|b[2]<<16|b[1]<<8|b[0])>>>0;
  for(const [L,name] of [[lenBE,'big-endian'],[lenLE,'little-endian']])if(L>=4&&L<=cap&&printable(b.subarray(4,4+Math.min(L,200)))>0.92)return {score:0.95,what:`Encabezado de longitud (${L} bytes, ${name}) seguido de texto`,start:4,len:L};
  const m=s.match(/^(\d{1,9}):/);if(m&&printable(b.subarray(m[0].length,m[0].length+Math.min(+m[1],200)))>0.9)return {score:0.95,what:`Formato "longitud:mensaje" (${m[1]} caracteres), como la librería Stegano`,start:m[0].length,len:+m[1]};
  /* texto con fin en byte nulo */
  let z=b.indexOf(0);if(z>=6&&printable(b.subarray(0,z))>0.95)return {score:0.85,what:`Texto de ${z} caracteres terminado en byte nulo`,start:0,len:z};
  const pr=printable(b.subarray(0,160));
  if(pr>0.93)return {score:0.75,what:'Los primeros bytes son texto legible',start:0};
  return {score:pr*0.5,what:null};
}
function scanLsb(P,alpha){
  const chs=['rgb','bgr','r','g','b'];if(alpha)chs.push('rgba','a');
  const res=[];const cap=P.w*P.h;
  for(const ch of chs)for(const bits of [1,2])for(const pack of ['msb','lsb'])for(const order of ['xy','yx']){
    const spec={ch,bits,pack,order};const b=extract(P,spec,512);
    const sc=scoreChunk(b,cap*ch.length*bits/8);
    if(sc.what)res.push({spec,...sc,preview:b});
  }
  return res.sort((a,b)=>b.score-a.score).slice(0,8);
}
const specName=s=>`${s.ch.toUpperCase()} · ${s.bits} bit${s.bits>1?'s':''} · ${s.pack==='msb'?'MSB primero':'LSB primero'} · ${s.order==='xy'?'por filas':'por columnas'}`;
function previewText(b){let s='';for(const v of b.subarray(0,180))s+=(v>=32&&v<127)?String.fromCharCode(v):'·';return s}

/* ───────── planos de bits ───────── */
function bitPlane(P,c,bit){
  const {w,h,d}=P;const cv=document.createElement('canvas');cv.width=w;cv.height=h;const x=cv.getContext('2d');const o=x.createImageData(w,h);
  for(let i=0;i<w*h;i++){const j=i*4;let v;
    if(c==='rgb'){o.data[j]=((d[j]>>bit)&1)*255;o.data[j+1]=((d[j+1]>>bit)&1)*255;o.data[j+2]=((d[j+2]>>bit)&1)*255}
    else{v=((d[j+c]>>bit)&1)*255;o.data[j]=o.data[j+1]=o.data[j+2]=v}
    o.data[j+3]=255}
  x.putImageData(o,0,0);return cv;
}

/* ───────── interfaz ───────── */
let token=0;
async function run(file,meta){
  const my=++token;S.urls.forEach(u=>URL.revokeObjectURL(u));S.urls=[];
  const box=$('#stego');if(!box)return;
  $('#sgVerdict').textContent='Leyendo los píxeles exactos…';$('#sgCards').innerHTML='';$('#sgExtract').innerHTML='';$('#sgPlane').innerHTML='';
  await new Promise(r=>setTimeout(r,30));
  let P;try{P=await exactPixels(file)}catch(e){$('#sgVerdict').textContent='No se pudieron leer los píxeles de esta imagen.';return}
  if(my!==token)return;
  const lossy=meta&&(meta.format==='JPEG'||(meta.format==='WebP'&&meta.lossy&&!meta.lossless)||meta.format==='HEIC');
  const R=analyzePixels(P,lossy);R.name=file.name||'imagen';R.size=file.size;
  const alpha=hasAlpha(P);
  S.cur={P,R,alpha};
  renderResult(R);
  renderPlane();
  const ex=scanLsb(P,alpha);S.cur.ex=ex;renderExtract(ex);renderResult(R);
}
function verdictOf(R){
  const ex=S.cur&&S.cur.R===R&&S.cur.ex&&S.cur.ex.find(e=>e.score>=0.85);
  if(ex)return {cls:'hot',t:`Se encontraron datos legibles en los bits bajos (${ex.what.toLowerCase()}). Revisa "Extraer datos escondidos".`};
  if(R.fusion>=S.threshold)return {cls:'hot',t:`Probable mensaje escondido (${pct(R.fusion)} de la capacidad, ≈${fmtBytes(R.bytes)})`};
  if(R.fusion>=S.threshold*0.6)return {cls:'warn',t:`Dudosa: señal cercana al umbral (${pct(R.fusion)})`};
  return {cls:'ok',t:`Limpia: no se detectó inserción LSB (${pct(R.fusion)})`};
}
function bar(v){return `<div class="sg-bar"><i style="width:${Math.min(100,v*100)}%"></i><b style="left:${S.threshold*100}%"></b></div>`}
function renderResult(R){
  const v=verdictOf(R);
  $('#sgVerdict').innerHTML=`<span class="fx-${v.cls==='hot'?'alta':v.cls==='warn'?'media':'ok'} sg-v sg-${v.cls}">${esc(v.t)}</span>`+
    (R.lossy?`<span class="sg-note">Este archivo usa compresión con pérdida (JPEG o WebP con pérdida). Estos detectores son para imágenes sin pérdida (PNG, BMP, WebP sin pérdida): en JPEG el mensaje iría en los coeficientes DCT y la compresión altera los bits, así que el resultado no es confiable.</span>`:'')+
    (R.crop?`<span class="sg-note">Imagen muy grande: se analizó el centro (${R.w}×${R.h} px de ${R.crop?'':''}la original).</span>`:'');
  const det=[
    ['Sample Pairs','Dumitrescu 2003',R.SP,R.sp,'Cuenta parejas de píxeles vecinos. Insertar bits rompe una relación estadística entre ellas y la ecuación estima qué parte de la imagen se modificó.'],
    ['RS Analysis','Fridrich 2001',R.RS,R.rs,'Divide la imagen en grupos de 4 píxeles y mide cuánto "ruido" ganan al voltear sus bits. En una imagen limpia los grupos regulares y singulares cambian distinto que en una con datos.'],
    ['Chi-cuadrada','Westfeld 2000 · no entra en la fusión',R.CH,null,'Los mensajes igualan la cantidad de valores pares e impares (2k y 2k+1). Detecta bien mensajes escritos en orden desde el inicio; en fotos con colores suaves puede dar alto aunque estén limpias, por eso se muestra aparte.'],
  ];
  $('#sgCards').innerHTML=det.map(([n,ref,val,per,why])=>`<div class="sg-card"><div class="sg-h"><b>${n}</b><span class="mono muted">${ref}</span></div><div class="sg-num">${val==null?'—':pct(val)}</div>${val==null?'':bar(val)}${per?`<div class="mono muted sg-ch">${per.map((p,i)=>`${CH[i]} ${p==null?'—':pct(p)}`).join(' · ')}</div>`:`<div class="mono muted sg-ch">p total ${R.chi.pAll.toFixed(3)} · tramo inicial con p&gt;0.95: ${pct(R.chi.est)}</div>`}<p class="muted">${why}</p></div>`).join('')+
    `<div class="sg-card sg-fusion"><div class="sg-h"><b>Fusión</b><span class="mono muted">promedio, umbral ${S.threshold.toFixed(2)}</span></div><div class="sg-num">${pct(R.fusion)}</div>${bar(R.fusion)}<div class="mono muted sg-ch">Tamaño estimado del mensaje: ${fmtBytes(R.bytes)} · ${R.w}×${R.h} px · ${Math.round(R.ms)} ms</div><p class="muted">Promedio de Sample Pairs y RS Analysis, como la fusión de StegExpose. Por encima del umbral, la imagen probablemente esconde datos.</p></div>`;
  drawChi(R.chi);
}
function drawChi(ch){
  const c=$('#sgChi');if(!c)return;const W=c.width=600,H=c.height=140,x=c.getContext('2d');
  const cs=getComputedStyle(document.documentElement);const ink=cs.getPropertyValue('--muted').trim()||'#888',acc=cs.getPropertyValue('--hot').trim()||'#d23f5b',ac2=cs.getPropertyValue('--c2').trim()||'#2f7fd0';
  x.clearRect(0,0,W,H);x.strokeStyle=ink;x.globalAlpha=.4;x.beginPath();x.moveTo(30,10);x.lineTo(30,H-20);x.lineTo(W-5,H-20);x.stroke();x.globalAlpha=1;
  x.fillStyle=ink;x.font='11px monospace';x.fillText('1',18,14);x.fillText('0',18,H-20);x.fillText('inicio de la imagen',32,H-5);x.fillText('final',W-40,H-5);
  const plot=(arr,col,w)=>{x.strokeStyle=col;x.lineWidth=w;x.beginPath();arr.forEach((v,i)=>{const px=30+(W-35)*i/(arr.length-1||1),py=H-20-(H-30)*v;i?x.lineTo(px,py):x.moveTo(px,py)});x.stroke()};
  plot(ch.seg,ac2,1.5);plot(ch.curve,acc,2.5);
}
function renderPlane(){
  const C=S.cur;if(!C)return;const ch=$('#sgCh').value,bit=+$('#sgBit').value;
  const cv=bitPlane(C.P,ch==='rgb'?'rgb':+ch,bit);cv.className='sg-plane';
  const box=$('#sgPlane');box.innerHTML='';box.appendChild(cv);
  const a=$('#sgPlaneDl');cv.toBlob(b=>{if(b){a.href=url(b);a.download=`plano_${ch==='rgb'?'rgb':CH[+ch]||'alfa'}_bit${bit}.png`}});
}
function renderExtract(ex){
  const el=$('#sgExtract');
  if(!ex.length){el.innerHTML='<div class="empty">No apareció texto ni archivos reconocibles en los bits bajos con las 40+ combinaciones probadas (canales, 1–2 bits, orden de bits y de lectura). Si el mensaje está cifrado o usa contraseña (OpenStego, OpenPuff, Steghide), no se puede leer sin ella aunque los detectores lo encuentren.</div>';return}
  el.innerHTML=ex.map((e,i)=>`<div class="sg-ex"><div><b>${esc(e.what)}</b> <span class="mono muted">${esc(specName(e.spec))}</span></div><pre class="sg-pre">${esc(previewText(e.preview.subarray(e.start||0)))}</pre><div class="fx-btns"><button class="btn ghost sm" type="button" data-i="${i}">Extraer y descargar</button></div></div>`).join('');
  el.querySelectorAll('button[data-i]').forEach(b=>b.addEventListener('click',()=>{
    const e=ex[+b.dataset.i],C=S.cur;const cap=Math.floor(C.P.w*C.P.h*e.spec.ch.length*e.spec.bits/8);
    let data=extract(C.P,e.spec,e.len?Math.min(cap,e.start+e.len):cap);data=data.subarray(e.start||0);
    const a=document.createElement('a');a.href=url(data,'application/octet-stream');a.download=`lsb_${e.spec.ch}_${e.spec.bits}b_${e.spec.pack}_${e.spec.order}.bin`;document.body.appendChild(a);a.click();a.remove();
  }));
}

/* ───────── lotes (como StegExpose con un directorio) ───────── */
async function batch(files){
  const out=$('#sgBatchOut');const rows=[];
  out.innerHTML=`<div class="muted">Analizando 0 de ${files.length}…</div>`;
  for(let i=0;i<files.length;i++){
    const f=files[i];
    out.firstChild.textContent=`Analizando ${i+1} de ${files.length}: ${f.name}`;
    await new Promise(r=>setTimeout(r,10));
    try{const P=await exactPixels(f);const lossy=/jpe?g|heic/i.test(f.type)||/\.(jpe?g|heic)$/i.test(f.name);const R=analyzePixels(P,lossy);rows.push({name:f.name,size:f.size,R})}
    catch(e){rows.push({name:f.name,size:f.size,err:true})}
  }
  S.batch=rows;renderBatch();
}
function renderBatch(){
  const rows=S.batch||[];const out=$('#sgBatchOut');if(!rows.length){out.innerHTML='';return}
  const sorted=rows.slice().sort((a,b)=>(b.R?b.R.fusion:-1)-(a.R?a.R.fusion:-1));
  const n=rows.filter(r=>r.R&&r.R.fusion>=S.threshold).length;
  out.innerHTML=`<p class="muted" style="margin:8px 0">${n} de ${rows.length} imagen(es) por encima del umbral ${S.threshold.toFixed(2)}.</p><div class="tablewrap"><table><thead><tr><th>Archivo</th><th>Resultado</th><th>Sample Pairs</th><th>RS</th><th>Chi²</th><th>Fusión</th><th>Mensaje estimado</th></tr></thead><tbody>${sorted.map(r=>r.err?`<tr><td class="k">${esc(r.name)}</td><td colspan="6" class="muted">no se pudo abrir</td></tr>`:`<tr><td class="k">${esc(r.name)}</td><td><span class="sg-${verdictOf(r.R).cls} sg-tag">${r.R.fusion>=S.threshold?'Sospechosa':'Limpia'}</span>${r.R.lossy?' <span class="muted mono">(con pérdida)</span>':''}</td><td class="v">${pct(r.R.SP)}</td><td class="v">${pct(r.R.RS)}</td><td class="v">${pct(r.R.CH)}</td><td class="v"><b>${pct(r.R.fusion)}</b></td><td class="v">${fmtBytes(r.R.bytes)}</td></tr>`).join('')}</tbody></table></div>`;
  const csv=['archivo,tamaño_bytes,sospechosa,sample_pairs,rs_analysis,chi_cuadrada,fusion,bytes_estimados,con_perdida'].concat(rows.map(r=>r.err?`"${r.name.replace(/"/g,'""')}",${r.size},error,,,,,,`:`"${r.name.replace(/"/g,'""')}",${r.size},${r.R.fusion>=S.threshold},${r.R.SP.toFixed(5)},${r.R.RS.toFixed(5)},${r.R.CH.toFixed(5)},${r.R.fusion.toFixed(5)},${Math.round(r.R.bytes)},${!!r.R.lossy}`)).join('\n');
  const a=document.createElement('a');a.className='btn ghost sm';a.textContent='Descargar reporte CSV';a.download='esteganalisis.csv';a.href=url('﻿'+csv,'text/csv');a.style.marginTop='8px';out.appendChild(a);
}

function init(){
  if(!$('#stego'))return;
  $('#sgThr').addEventListener('input',e=>{S.threshold=+e.target.value;$('#sgThrVal').textContent=S.threshold.toFixed(2);if(S.cur)renderResult(S.cur.R);renderBatch()});
  $('#sgCh').addEventListener('change',renderPlane);$('#sgBit').addEventListener('input',()=>{$('#sgBitVal').textContent=$('#sgBit').value;renderPlane()});
  $('#sgBatch').addEventListener('change',e=>{const fs=[...(e.target.files||[])].filter(f=>/^image\//.test(f.type)||/\.(png|bmp|webp|gif|jpe?g|tiff?)$/i.test(f.name));if(fs.length)batch(fs)});
  $('#sgPlane').addEventListener('click',()=>{const c=$('#sgPlane canvas');if(c)c.classList.toggle('big')});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
window.Stego={run,analyzePixels,spa,rs,chiCurve,extract,scanLsb,exactPixels,batch};
})();
