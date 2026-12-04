(function(){
"use strict";
const $=s=>document.querySelector(s);
const MAXDIM=1024;
const COLORS=['--c1','--c2','--c3','--c4','--c5','--c6'];
const cssv=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const state={view:'original'};

/* ───────── utilidades de bytes ───────── */
const u32le=(b,o)=>(b[o]|b[o+1]<<8|b[o+2]<<16|b[o+3]<<24)>>>0;
const u24le=(b,o)=>b[o]|b[o+1]<<8|b[o+2]<<16;
const u32be=(b,o)=>(b[o]<<24|b[o+1]<<16|b[o+2]<<8|b[o+3])>>>0;
const str=(b,o,n)=>{let s='';for(let i=0;i<n&&o+i<b.length;i++)s+=String.fromCharCode(b[o+i]);return s};
const utf8=b=>{try{return new TextDecoder('utf-8').decode(b)}catch(e){return ''}};
const fmtBytes=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':(n/1048576).toFixed(2)+' MB';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const hex=(r,g,b)=>'#'+[r,g,b].map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('').toUpperCase();
const conf=t=>({file:'<span class="conf file">archivo</span>',meas:'<span class="conf meas">medido</span>',inf:'<span class="conf inf">estimado</span>'}[t]);

function detectFormat(b){
  if(str(b,0,4)==='RIFF'&&str(b,8,4)==='WEBP')return 'webp';
  if(b[0]===0xFF&&b[1]===0xD8)return 'jpeg';
  if(b[0]===0x89&&str(b,1,3)==='PNG')return 'png';
  if(str(b,0,3)==='GIF')return 'gif';
  if(str(b,4,4)==='ftyp')return 'heic';
  return 'desconocido';
}

/* EXIF / TIFF mínimo */
function parseTiff(t){
  const res={};
  if(!t||t.length<8)return res;
  if(str(t,0,6)==='Exif\0\0')t=t.subarray(6);
  const le=t[0]===0x49;
  const g16=o=>le?(t[o]|t[o+1]<<8):(t[o]<<8|t[o+1]);
  const g32=o=>le?u32le(t,o):u32be(t,o);
  if(g16(2)!==42)return res;
  const names={0x010E:'Descripción',0x010F:'Fabricante',0x0110:'Modelo',0x0131:'Software',0x0132:'Fecha',0x013B:'Autor',0x8298:'Copyright',0x9003:'Fecha original',0x9286:'Comentario',0xA434:'Lente'};
  const seen=new Set();
  const ifd=(off,depth)=>{
    if(!off||off+2>t.length||depth>3||seen.has(off))return;seen.add(off);
    const n=g16(off);
    for(let i=0;i<n&&i<400;i++){
      const e=off+2+i*12;if(e+12>t.length)break;
      const tag=g16(e),type=g16(e+2),cnt=g32(e+4);
      const sz=({1:1,2:1,3:2,4:4,5:8,7:1,9:4,10:8})[type]||1;
      let vo=e+8;if(sz*cnt>4)vo=g32(e+8);
      if(tag===0x8769||tag===0x8825){ifd(g32(e+8),depth+1);continue}
      if(names[tag]&&(type===2||type===7)&&cnt<4096){
        let s='';for(let k=0;k<cnt&&vo+k<t.length;k++){const c=t[vo+k];if(c===0&&type===2)break;s+=String.fromCharCode(c)}
        s=s.replace(/^(ASCII|UNICODE)\0*/,'').replace(/\0/g,'').trim();
        if(s&&/^[\x20-\x7E -ÿ]+$/.test(s))res[names[tag]]=s;
      }
    }
  };
  ifd(g32(4),0);
  return res;
}

/* JSON del paquete de stickers de WhatsApp dentro del EXIF */
function findPackJSON(bytes){
  if(!bytes)return null;
  const s=utf8(bytes);
  let i=s.indexOf('{');
  while(i>=0){
    let depth=0,inStr=false,esc2=false;
    for(let j=i;j<s.length;j++){
      const c=s[j];
      if(inStr){if(esc2)esc2=false;else if(c==='\\')esc2=true;else if(c==='"')inStr=false;continue}
      if(c==='"')inStr=true;else if(c==='{')depth++;else if(c==='}'){depth--;if(depth===0){
        const cand=s.slice(i,j+1);
        if(/sticker|emoji|publisher/i.test(cand)){try{return JSON.parse(cand)}catch(e){}}
        break;}}
    }
    i=s.indexOf('{',i+1);
  }
  return null;
}

function parseWebP(b){
  const o={format:'WebP',chunks:[],flags:{},frames:[],lossy:false,lossless:false,alphaChunk:false,exif:null,xmp:null,loop:null,bgcolor:null};
  let p=12;
  while(p+8<=b.length){
    const id=str(b,p,4),sz=u32le(b,p+4),d=p+8;
    o.chunks.push(id.trim()+' ('+fmtBytes(sz)+')');
    if(id==='VP8X'){const f=b[d];o.flags={icc:!!(f&0x20),alpha:!!(f&0x10),exif:!!(f&0x08),xmp:!!(f&0x04),anim:!!(f&0x02)};o.canvas={w:1+u24le(b,d+4),h:1+u24le(b,d+7)}}
    else if(id==='VP8 ')o.lossy=true;
    else if(id==='VP8L')o.lossless=true;
    else if(id==='ALPH'){o.alphaChunk=true;o.alphaComp=b[d]&3;o.alphaFilter=(b[d]>>2)&3}
    else if(id==='ANIM'){o.bgcolor=hex(b[d+2],b[d+1],b[d]);o.loop=b[d+4]|b[d+5]<<8}
    else if(id==='ANMF'){
      o.frames.push({w:1+u24le(b,d+6),h:1+u24le(b,d+9),dur:u24le(b,d+12)});
      let q=d+16;while(q+8<=d+sz){const sid=str(b,q,4),ssz=u32le(b,q+4);if(sid==='VP8 ')o.lossy=true;if(sid==='VP8L')o.lossless=true;if(sid==='ALPH')o.alphaChunk=true;q+=8+ssz+(ssz&1)}
    }
    else if(id==='EXIF')o.exif=b.subarray(d,d+sz);
    else if(id==='XMP ')o.xmp=utf8(b.subarray(d,d+sz));
    p=d+sz+(sz&1);
    if(sz===0&&id==='')break;
  }
  return o;
}

const STD_LUM=[16,11,10,16,24,40,51,61,12,12,14,19,26,58,60,55,14,13,16,24,40,57,69,56,14,17,22,29,51,87,80,62,18,22,37,56,68,109,103,77,24,35,55,64,81,104,113,92,49,64,78,87,103,121,120,101,72,92,95,98,112,100,103,99];
function jpegQuality(tab){
  const s=tab.reduce((a,v)=>a+v,0),st=STD_LUM.reduce((a,v)=>a+v,0);
  const scale=s/st*100;
  let q=scale<=100?(200-scale)/2:5000/scale;
  return Math.max(1,Math.min(100,Math.round(q)));
}
function parseJpeg(b){
  const o={format:'JPEG',segments:[],exif:null,xmp:null,quality:null,comment:null,progressive:false,photoshop:false,icc:false};
  let p=2;const dqt=[];
  while(p+4<=b.length){
    if(b[p]!==0xFF){p++;continue}
    const m=b[p+1];
    if(m===0xD8||m===0x01||m===0xFF||(m>=0xD0&&m<=0xD7)){p+=(m===0xFF?1:2);continue}
    if(m===0xD9)break;
    const len=b[p+2]<<8|b[p+3],d=p+4;
    const nm=m>=0xE0&&m<=0xEF?'APP'+(m-0xE0):m===0xDB?'DQT':m===0xC4?'DHT':m===0xFE?'COM':(m>=0xC0&&m<=0xC2)?'SOF'+(m-0xC0):m===0xDA?'SOS':'0x'+m.toString(16);
    o.segments.push(nm);
    if(m===0xE1){const h=str(b,d,6);if(h==='Exif\0\0')o.exif=b.subarray(d+6,d+len-2);else if(str(b,d,29).indexOf('http://ns.adobe.com/xap')===0)o.xmp=utf8(b.subarray(d,d+len-2))}
    else if(m===0xE2&&str(b,d,11)==='ICC_PROFILE')o.icc=true;
    else if(m===0xED)o.photoshop=true;
    else if(m===0xDB){let q=d;while(q<d+len-2){const pq=b[q]>>4,id=b[q]&15;q++;const t=[];for(let i=0;i<64;i++)t.push(pq?(b[q+2*i]<<8|b[q+2*i+1]):b[q+i]);q+=pq?128:64;dqt[id]=t}}
    else if(m===0xFE)o.comment=utf8(b.subarray(d,d+len-2));
    else if(m===0xC2)o.progressive=true;
    if(m===0xDA)break;
    p=d+len-2;
  }
  if(dqt[0])o.quality=jpegQuality(dqt[0]);
  return o;
}
function parsePng(b){
  const o={format:'PNG',chunks:[],text:{},apng:null,exif:null};
  let p=8;
  while(p+12<=b.length){
    const len=u32be(b,p),id=str(b,p+4,4),d=p+8;
    o.chunks.push(id);
    if(id==='tEXt'||id==='iTXt'){const seg=b.subarray(d,d+len);const z=seg.indexOf(0);const k=str(seg,0,z);let v=utf8(seg.subarray(z+1));if(id==='iTXt')v=v.replace(/^[\0-\x02]*[^\0]*\0[^\0]*\0/,'');o.text[k]=v.replace(/\0/g,' ').slice(0,400)}
    else if(id==='acTL')o.apng={frames:u32be(b,d),loops:u32be(b,d+4)};
    else if(id==='eXIf')o.exif=b.subarray(d,d+len);
    if(id==='IEND')break;
    p=d+len+4;
  }
  return o;
}
function parseGif(b){
  let frames=0,loop=null;
  for(let i=13;i<b.length-1;i++){if(b[i]===0x21&&b[i+1]===0xF9)frames++;if(b[i]===0x21&&b[i+1]===0xFF&&str(b,i+3,8)==='NETSCAPE')loop=b[i+16]|b[i+17]<<8}
  return {format:'GIF',frames:Math.max(1,frames),loop};
}

/* firmas de apps dentro del archivo */
const SIGS=[
  ['Sticker.ly',/sticker\.?ly|snowcorp\.stickerly/i],['Sticker Maker',/stickermaker|marsvard/i],['Picsart',/picsart/i],
  ['Canva',/canva/i],['Adobe Photoshop',/photoshop/i],['Adobe (Lightroom/Express)',/adobe (lightroom|express)|lightroom/i],
  ['GIMP',/\bgimp\b/i],['Snapseed',/snapseed/i],['CapCut',/capcut/i],['Meitu',/meitu/i],['Telegram',/telegram/i],
  ['FFmpeg (conversión de video/GIF)',/lavf|lavc|ffmpeg/i],['libwebp / cwebp',/libwebp|cwebp/i],['Samsung',/samsung/i],
  ['Google',/google/i],['Apple',/apple|iphone|ios/i],['WhatsApp',/whatsapp/i],['Bitmoji',/bitmoji/i],['Gboard',/gboard/i]
];
function scanSignatures(b){
  const n=b.length,parts=[];
  const take=(o,len)=>{let s='';for(let i=o;i<Math.min(n,o+len);i++){const c=b[i];s+=c>=32&&c<127?String.fromCharCode(c):' '}return s};
  parts.push(take(0,65536));if(n>65536)parts.push(take(Math.max(65536,n-65536),65536));
  const s=parts.join(' ');
  return SIGS.filter(([,re])=>re.test(s)).map(([name])=>name);
}

/* ───────── análisis de píxeles ───────── */
function label(mask,W,H){
  const N=W*H,lab=new Int32Array(N),stack=new Int32Array(N),comps=[];let id=0;
  for(let i=0;i<N;i++){
    if(!mask[i]||lab[i])continue;
    id++;let sp=0;stack[sp++]=i;lab[i]=id;
    let area=0,x0=W,y0=H,x1=0,y1=0,sx=0,sy=0;
    while(sp){
      const p=stack[--sp];area++;const x=p%W,y=(p/W)|0;
      if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;sx+=x;sy+=y;
      for(let dy=-1;dy<=1;dy++){const ny=y+dy;if(ny<0||ny>=H)continue;
        for(let dx=-1;dx<=1;dx++){if(!dx&&!dy)continue;const nx=x+dx;if(nx<0||nx>=W)continue;const q=ny*W+nx;if(mask[q]&&!lab[q]){lab[q]=id;stack[sp++]=q}}}
    }
    comps.push({id,area,x0,y0,x1,y1,cx:sx/area,cy:sy/area});
  }
  return {lab,comps};
}
function distance(mask,W,H){
  const N=W*H,d=new Float32Array(N),INF=1e9;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;d[i]=mask[i]?((x===0||y===0||x===W-1||y===H-1)?3:INF):0}
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=y*W+x;if(d[i]===0)continue;let v=d[i];
    if(x>0)v=Math.min(v,d[i-1]+3);if(y>0){v=Math.min(v,d[i-W]+3);if(x>0)v=Math.min(v,d[i-W-1]+4);if(x<W-1)v=Math.min(v,d[i-W+1]+4)}d[i]=v}
  for(let y=H-1;y>=0;y--)for(let x=W-1;x>=0;x--){const i=y*W+x;if(d[i]===0)continue;let v=d[i];
    if(x<W-1)v=Math.min(v,d[i+1]+3);if(y<H-1){v=Math.min(v,d[i+W]+3);if(x<W-1)v=Math.min(v,d[i+W+1]+4);if(x>0)v=Math.min(v,d[i+W-1]+4)}d[i]=v}
  for(let i=0;i<N;i++)d[i]/=3;
  return d;
}
const lum=(r,g,b)=>0.299*r+0.587*g+0.114*b;
const isWhite=(r,g,b)=>Math.min(r,g,b)>212&&Math.max(r,g,b)-Math.min(r,g,b)<32;
const colorName=(r,g,b)=>{
  if(isWhite(r,g,b))return 'blanco';const l=lum(r,g,b);if(l<45)return 'negro';
  const mx=Math.max(r,g,b),mn=Math.min(r,g,b);if(mx-mn<25)return 'gris';
  let h;const dd=mx-mn;if(mx===r)h=((g-b)/dd)%6;else if(mx===g)h=(b-r)/dd+2;else h=(r-g)/dd+4;h=(h*60+360)%360;
  return h<15||h>=340?'rojo':h<40?'naranja':h<65?'amarillo':h<160?'verde':h<200?'turquesa':h<255?'azul':h<290?'morado':'rosa';
};

function palette(px,idxs,k){
  const m=new Map();
  for(const i of idxs){const o=i*4;const key=(px[o]>>5)<<6|(px[o+1]>>5)<<3|(px[o+2]>>5);const e=m.get(key);if(e){e.n++;e.r+=px[o];e.g+=px[o+1];e.b+=px[o+2]}else m.set(key,{n:1,r:px[o],g:px[o+1],b:px[o+2]})}
  return [...m.values()].sort((a,b)=>b.n-a.n).slice(0,k).map(e=>({r:e.r/e.n,g:e.g/e.n,b:e.b/e.n,share:e.n/idxs.length}));
}

function analyzePixels(img,W,H){
  const px=img.data,N=W*H;
  let transp=0,semi=0;
  for(let i=0;i<N;i++){const a=px[i*4+3];if(a===0)transp++;else if(a<255)semi++}
  const hasAlpha=transp>N*0.005||semi>N*0.002;
  const fg=new Uint8Array(N);let bgMode='alpha',bgColor=null;
  if(hasAlpha){for(let i=0;i<N;i++)fg[i]=px[i*4+3]>=200?1:0}
  else{
    // fondo de color liso: muestrear el borde
    const bord=[];for(let x=0;x<W;x++){bord.push(x,(H-1)*W+x)}for(let y=0;y<H;y++){bord.push(y*W,y*W+W-1)}
    const med=[0,1,2].map(c=>{const v=bord.map(i=>px[i*4+c]).sort((a,b)=>a-b);return v[v.length>>1]});
    const near=i=>Math.max(Math.abs(px[i*4]-med[0]),Math.abs(px[i*4+1]-med[1]),Math.abs(px[i*4+2]-med[2]))<=26;
    const share=bord.filter(near).length/bord.length;
    if(share>0.85){
      const bg=new Uint8Array(N),st=[];for(const i of bord)if(near(i)&&!bg[i]){bg[i]=1;st.push(i)}
      while(st.length){const p=st.pop();const x=p%W,y=(p/W)|0;
        for(const q of [x>0?p-1:-1,x<W-1?p+1:-1,y>0?p-W:-1,y<H-1?p+W:-1]){if(q>=0&&!bg[q]&&near(q)){bg[q]=1;st.push(q)}}}
      for(let i=0;i<N;i++)fg[i]=bg[i]?0:1;bgMode='color';bgColor=med;
    }else{fg.fill(1);bgMode='none'}
  }
  const {lab,comps}=label(fg,W,H);
  comps.sort((a,b)=>b.area-a.area);
  const minArea=Math.max(30,N*0.0004);
  const main=comps[0]||null;
  const others=comps.slice(1).filter(c=>c.area>=minArea);
  const noise=comps.slice(1).filter(c=>c.area<minArea).length;
  const dist=distance(fg,W,H);

  /* contorno del sujeto principal */
  let stroke=null,maxD=0;
  if(main&&bgMode!=='none'){
    const B=80,cnt=new Float64Array(B+1),same=new Float64Array(B+1),wh=new Float64Array(B+1),sr=new Float64Array(B+1),sg=new Float64Array(B+1),sb=new Float64Array(B+1);
    for(let i=0;i<N;i++){if(lab[i]!==main.id)continue;const k=Math.round(dist[i]);if(k>maxD)maxD=k;if(k<1||k>B)continue;const o=i*4;cnt[k]++;sr[k]+=px[o];sg[k]+=px[o+1];sb[k]+=px[o+2];if(isWhite(px[o],px[o+1],px[o+2]))wh[k]++}
    let ref=1,bw=-1;for(let k=1;k<=3;k++){if(cnt[k]>0&&wh[k]/cnt[k]>bw){bw=wh[k]/cnt[k];ref=k}}if(bw<0.5)ref=cnt[2]>0?2:1;const rc=[sr[ref]/cnt[ref],sg[ref]/cnt[ref],sb[ref]/cnt[ref]];
    for(let i=0;i<N;i++){if(lab[i]!==main.id)continue;const k=Math.round(dist[i]);if(k<1||k>B)continue;const o=i*4;if(Math.abs(px[o]-rc[0])+Math.abs(px[o+1]-rc[1])+Math.abs(px[o+2]-rc[2])<75)same[k]++}
    let w=0;for(let k=1;k<=B;k++){if(cnt[k]<8)break;if(same[k]/cnt[k]>0.62)w=k;else if(k>3)break}
    const after=w+2<=B&&cnt[w+2]>0?same[w+2]/cnt[w+2]:1;
    if(w>=2&&w<maxD*0.55&&after<0.55){
      stroke={width:w,color:rc,name:colorName(...rc),pct:(w/Math.max(W,H)*100)};
    }
  }
  const sw=stroke?stroke.width:0;

  /* calidad del borde del recorte */
  let edgeInfo=null;
  if(main&&bgMode==='alpha'){
    let edge=0,soft=0,outerSemi=0;
    for(let i=0;i<N;i++){const a=px[i*4+3];if(lab[i]===main.id&&dist[i]<=1.01){edge++;if(a<250)soft++}
      if(!fg[i]&&a>0){const x=i%W,y=(i/W)|0;const nb=[i-1,i+1,i-W,i+W];for(const q of nb){if(q>=0&&q<N&&lab[q]===main.id){outerSemi++;break}}}}
    const softR=edge?soft/edge:0,outR=edge?outerSemi/edge:0;
    edgeInfo={softR,outR,kind:(softR+outR)>0.55?'suave':(softR+outR)<0.12?'duro':'medio'};
  }

  /* sombra / resplandor fuera del recorte */
  let shadow=null,glow=null;
  if(bgMode==='alpha'&&main){
    let n=0,sx=0,sy=0,ng=0;
    for(let i=0;i<N;i++){const o=i*4,a=px[o+3];if(fg[i]||a<10)continue;const l=lum(px[o],px[o+1],px[o+2]);
      if(l<110){n++;sx+=i%W;sy+=(i/W)|0}else if(l>200)ng++}
    const per=Math.sqrt(main.area)*4;
    if(n>per*1.2){shadow={n,dx:sx/n-main.cx,dy:sy/n-main.cy}}
    if(ng>per*1.5)glow={n:ng};
  }

  /* textura del sujeto: foto o dibujo */
  let tex=null;
  if(main){
    const bins=new Set();let flat=0,tot=0;
    const step=Math.max(1,Math.floor(Math.sqrt(main.area/40000)));
    for(let y=main.y0+1;y<main.y1;y+=step)for(let x=main.x0+1;x<main.x1;x+=step){
      const i=y*W+x;if(lab[i]!==main.id||dist[i]<=sw+2)continue;const o=i*4;tot++;
      bins.add((px[o]>>3)<<10|(px[o+1]>>3)<<5|(px[o+2]>>3));
      const d=Math.max(Math.abs(px[o]-px[o+4]),Math.abs(px[o+1]-px[o+5]),Math.abs(px[o+2]-px[o+6]),Math.abs(px[o]-px[o+W*4]),Math.abs(px[o+1]-px[o+W*4+1]),Math.abs(px[o+2]-px[o+W*4+2]));
      if(d<5)flat++;
    }
    const flatR=tot?flat/tot:0,uniq=bins.size;
    tex={flatR,uniq,kind:(flatR<0.45&&uniq>700)?'foto':(flatR>0.68&&uniq<450)?'dibujo':'mixto'};
  }

  /* elementos superpuestos dentro del sujeto */
  const inner=[];
  if(main){
    // a) figuras con contorno blanco propio dentro del sujeto
    const wm=new Uint8Array(N);let any=0;
    for(let i=0;i<N;i++){if(lab[i]===main.id&&dist[i]>sw+3){const o=i*4;if(isWhite(px[o],px[o+1],px[o+2])){wm[i]=1;any++}}}
    if(any&&bgMode!=='none'){const L=label(wm,W,H);for(const c of L.comps){const bw=c.x1-c.x0+1,bh=c.y1-c.y0+1,ba=bw*bh;
      const mba=(main.x1-main.x0+1)*(main.y1-main.y0+1);if(ba>N*0.006&&ba<mba*0.5&&c.area/ba<0.33&&bw>8&&bh>8)inner.push({kind:'ring',x0:c.x0,y0:c.y0,x1:c.x1,y1:c.y1,area:c.area})}}
    // b) gráficos planos (texto, emoji) sobre una foto: en una foto casi no hay píxeles idénticos a su vecino
    if(tex&&tex.kind!=='dibujo'){
      const bs=Math.max(8,Math.round(Math.max(W,H)/48)),gw=Math.ceil(W/bs),gh=Math.ceil(H/bs);
      const g=new Int8Array(gw*gh),ge=new Float32Array(gw*gh);let ph=0,inside=0;
      for(let by=0;by<gh;by++)for(let bx=0;bx<gw;bx++){
        let ok=true,flat=0,edges=0,tot=0;
        for(let y=by*bs;y<Math.min(H-1,by*bs+bs)&&ok;y++)for(let x=bx*bs;x<Math.min(W-1,bx*bs+bs);x++){
          const i=y*W+x;if(lab[i]!==main.id||dist[i]<=sw+2){ok=false;break}
          const o=i*4,r=o+4,dn=o+W*4;tot++;
          const dmax=Math.max(Math.abs(px[o]-px[r]),Math.abs(px[o+1]-px[r+1]),Math.abs(px[o+2]-px[r+2]),Math.abs(px[o]-px[dn]),Math.abs(px[o+1]-px[dn+1]),Math.abs(px[o+2]-px[dn+2]));
          if(dmax<6)flat++;
          if(Math.abs(lum(px[o],px[o+1],px[o+2])-lum(px[r],px[r+1],px[r+2]))>70)edges++;
        }
        if(!ok||tot<bs*bs*0.5)continue;inside++;
        const fr=flat/tot;ge[by*gw+bx]=edges/tot;
        if(fr>0.25)g[by*gw+bx]=2;else if(fr<0.1){g[by*gw+bx]=1;ph++}
      }
      if(inside&&ph/inside>0.4){
        const seen=new Uint8Array(gw*gh);
        for(let s0=0;s0<gw*gh;s0++){if(g[s0]!==2||seen[s0])continue;const st=[s0];seen[s0]=1;let n=0,x0=gw,y0=gh,x1=0,y1=0,emax=0;
          while(st.length){const p=st.pop();n++;const x=p%gw,y=(p/gw)|0;x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);emax=Math.max(emax,ge[p]);
            for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const nx=x+dx,ny=y+dy;if(nx<0||ny<0||nx>=gw||ny>=gh)continue;const q=ny*gw+nx;if(g[q]===2&&!seen[q]){seen[q]=1;st.push(q)}}}
          if(n>=2&&emax>0.015)inner.push({kind:'flat',x0:x0*bs,y0:y0*bs,x1:Math.min(W-1,(x1+1)*bs-1),y1:Math.min(H-1,(y1+1)*bs-1),area:n*bs*bs})}
      }
    }
  }
  // quitar duplicados
  const innerF=[];for(const e of inner.sort((a,b)=>b.area-a.area)){if(!innerF.some(f=>overlap(f,e)>0.5))innerF.push(e)}

  /* agrupar letras sueltas en renglones de texto */
  const outs=others.map(c=>({...c,members:[c.id]}));
  outs.sort((a,b)=>a.x0-b.x0);
  const used=new Set(),groups=[];
  for(let i=0;i<outs.length;i++){if(used.has(i))continue;const g=[i];let cur=outs[i];
    for(let j=i+1;j<outs.length;j++){if(used.has(j))continue;const c=outs[j];
      const h1=cur.y1-cur.y0+1,h2=c.y1-c.y0+1,ov=Math.min(cur.y1,c.y1)-Math.max(cur.y0,c.y0);
      const last=outs[g[g.length-1]];const gap=c.x0-last.x1;
      if(ov>0.5*Math.min(h1,h2)&&Math.max(h1,h2)/Math.min(h1,h2)<2.2&&gap<1.3*Math.max(h1,h2)){g.push(j)}}
    if(g.length>=3){g.forEach(k=>used.add(k));groups.push(g.map(k=>outs[k]))}}
  const elements=[];
  for(const g of groups){const e={x0:Math.min(...g.map(c=>c.x0)),y0:Math.min(...g.map(c=>c.y0)),x1:Math.max(...g.map(c=>c.x1)),y1:Math.max(...g.map(c=>c.y1)),area:g.reduce((a,c)=>a+c.area,0),members:g.flatMap(c=>c.members),glyphs:g.length,where:'fuera'};elements.push(e)}
  outs.forEach((c,i)=>{if(!used.has(i))elements.push({...c,where:'fuera'})});
  for(const e of innerF)elements.push({...e,members:[],where:'encima',innerKind:e.kind});

  /* describir cada elemento */
  for(const e of elements){
    const idx=[];
    for(let y=e.y0;y<=e.y1;y++)for(let x=e.x0;x<=e.x1;x++){const i=y*W+x;if(e.members.length?e.members.includes(lab[i]):fg[i])idx.push(i)}
    e.idx=idx;e.pal=palette(px,idx,4);
    const bw=e.x1-e.x0+1,bh=e.y1-e.y0+1;e.w=bw;e.h=bh;
    // transiciones a lo largo de la línea media
    let tr=0,prev=-1;const ym=Math.round((e.y0+e.y1)/2);
    for(let x=e.x0;x<=e.x1;x++){const i=ym*W+x;const o=i*4;const inn=e.members.length?e.members.includes(lab[i]):fg[i];const v=inn?(lum(px[o],px[o+1],px[o+2])>128?1:0):2;if(v!==prev){tr++;prev=v}}
    e.trans=tr;
    // contorno propio
    let ew=0,et=0;
    if(e.members.length){for(const i of idx){if(dist[i]<=3){et++;const o=i*4;if(isWhite(px[o],px[o+1],px[o+2]))ew++}}}
    e.ownStroke=et>20&&ew/et>0.55;
    let sat=0;for(const p of e.pal){sat+=(Math.max(p.r,p.g,p.b)-Math.min(p.r,p.g,p.b))*p.share}
    e.sat=sat;
    let type,why;
    if(e.glyphs){type='Texto';why=`${e.glyphs} trazos alineados en un renglón, misma altura`}
    else if(e.where==='encima'&&e.innerKind==='ring'){type='Figura pegada encima';why='tiene su propio contorno blanco dentro del sujeto'}
    else if(e.where==='encima'&&bw/bh>1.8&&tr>=6){type='Texto sobre la imagen';why=`colores planos con ${tr} cambios claro/oscuro en una franja horizontal, como letras`}
    else if(e.where==='encima'){type=sat>70?'Emoji o figura sobre la imagen':'Gráfico sobre la imagen';why='zona de color plano con bordes nítidos, algo que la cámara no produce'}
    else if(bw/bh>1.8&&tr>=8){type='Texto';why=`forma alargada con ${tr} cambios claro/oscuro, típico de letras unidas por contorno`}
    else if(sat>70){type='Emoji o figura de color';why='pieza separada, colores saturados'}
    else{type='Figura o adorno';why='pieza separada del sujeto principal'}
    e.type=type;e.why=why;
  }

  // márgenes del contenido
  let bx0=W,by0=H,bx1=-1,by1=-1;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(fg[y*W+x]){if(x<bx0)bx0=x;if(x>bx1)bx1=x;if(y<by0)by0=y;if(y>by1)by1=y}
  const margins=bx1>=0?{l:bx0,t:by0,r:W-1-bx1,b:H-1-by1}:null;

  return {W,H,hasAlpha,bgMode,bgColor,fg,lab,dist,main,elements,noise,stroke,edgeInfo,shadow,glow,tex,margins,transpR:transp/N};
}
function overlap(a,b){const ix=Math.max(0,Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)),iy=Math.max(0,Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0));const ar=Math.min((a.x1-a.x0)*(a.y1-a.y0),(b.x1-b.x0)*(b.y1-b.y0))||1;return ix*iy/ar}

/* ───────── render ───────── */
const view=$('#view');
function colorOf(i){return cssv(COLORS[i%COLORS.length])}
function renderView(){
  const A=state.A;if(!A)return;
  const ec=$('#elaCtl');if(ec)ec.hidden=state.view!=='ela';
  const {W,H}=A;view.width=W;view.height=H;
  const ctx=view.getContext('2d');ctx.clearRect(0,0,W,H);
  const legend=$('#legend');
  const lw=Math.max(2,Math.round(Math.max(W,H)/220));
  if(state.view==='original'){ctx.putImageData(state.img,0,0);legend.textContent='El archivo tal como llegó. La cuadrícula de fondo marca las zonas transparentes.'}
  else if(state.view==='capas'){
    ctx.putImageData(state.img,0,0);ctx.fillStyle='rgba(0,0,0,.35)';ctx.fillRect(0,0,W,H);
    // resaltar piezas
    const out=ctx.getImageData(0,0,W,H),o=out.data,px=state.img.data;
    for(const e of A.elements)for(const i of e.idx){o[i*4]=px[i*4];o[i*4+1]=px[i*4+1];o[i*4+2]=px[i*4+2];o[i*4+3]=px[i*4+3]}
    ctx.putImageData(out,0,0);
    ctx.font=`700 ${Math.max(14,Math.round(W/26))}px ${cssv('--f-mono')}`;ctx.textBaseline='top';
    if(A.main){ctx.setLineDash([lw*3,lw*2]);ctx.strokeStyle=cssv('--accent');ctx.lineWidth=lw;ctx.strokeRect(A.main.x0,A.main.y0,A.main.x1-A.main.x0,A.main.y1-A.main.y0);ctx.setLineDash([])}
    A.elements.forEach((e,k)=>{const c=colorOf(k);ctx.strokeStyle=c;ctx.lineWidth=lw;ctx.strokeRect(e.x0-lw,e.y0-lw,e.x1-e.x0+2*lw,e.y1-e.y0+2*lw);
      const t=String(k+1),tw=ctx.measureText(t).width+lw*4,th=Math.max(14,Math.round(W/26))+lw*2;
      ctx.fillStyle=c;ctx.fillRect(e.x0-lw,Math.max(0,e.y0-th-lw),tw,th);ctx.fillStyle='#fff';ctx.fillText(t,e.x0+lw,Math.max(lw,e.y0-th+lw))});
    legend.textContent=A.elements.length?`Línea punteada amarilla: sujeto principal. Números: ${A.elements.length} pieza(s) añadida(s), mismas que en "Piezas detectadas".`:'Línea punteada: sujeto principal. No se encontraron piezas añadidas.';
  }
  else if(state.view==='mascara'){
    const out=ctx.createImageData(W,H),o=out.data;const cols=A.elements.map((e,k)=>hexToRgb(colorOf(k)));
    const memberColor=new Map();A.elements.forEach((e,k)=>e.members.forEach(m=>memberColor.set(m,cols[k])));
    for(let i=0;i<W*H;i++){const j=i*4;if(!A.fg[i]){o[j]=18;o[j+1]=24;o[j+2]=22;o[j+3]=255;continue}
      const c=A.lab[i]===A.main?.id?[245,245,240]:(memberColor.get(A.lab[i])||[150,150,150]);o[j]=c[0];o[j+1]=c[1];o[j+2]=c[2];o[j+3]=255}
    ctx.putImageData(out,0,0);
    legend.textContent=A.bgMode==='alpha'?'Silueta del recorte: blanco = sujeto principal, colores = piezas separadas, oscuro = transparente.':A.bgMode==='color'?'No tiene transparencia; se separó el fondo de color liso para obtener la silueta.':'Imagen sin transparencia ni fondo liso: se trata como una sola pieza.';
  }
  else if(state.view==='contorno'){
    ctx.putImageData(state.img,0,0);ctx.fillStyle='rgba(0,0,0,.55)';ctx.fillRect(0,0,W,H);
    const out=ctx.getImageData(0,0,W,H),o=out.data;const sw=A.stroke?A.stroke.width:0;const hot=hexToRgb(cssv('--hot'));
    for(let i=0;i<W*H;i++){if(!A.fg[i])continue;const d=A.dist[i];if(sw&&d<=sw+0.5&&A.lab[i]===A.main?.id){o[i*4]=hot[0];o[i*4+1]=hot[1];o[i*4+2]=hot[2];o[i*4+3]=255}}
    ctx.putImageData(out,0,0);
    legend.textContent=A.stroke?`En rosa: contorno ${A.stroke.name} de ${A.stroke.width} px alrededor del sujeto.`:'No se encontró un contorno uniforme alrededor del sujeto.';
  }
  else if(state.view==='figuras'){
    ctx.putImageData(state.img,0,0);
    const figs=visibleFigs();
    if(!state.figs){legend.textContent='Pulsa "Buscar figuras ocultas" para revisar la imagen.';return}
    ctx.fillStyle='rgba(0,0,0,.25)';ctx.fillRect(0,0,W,H);
    const fs=Math.max(14,Math.round(Math.max(W,H)/34));ctx.font=`700 ${fs}px ${cssv('--f-mono')}`;ctx.textBaseline='top';
    figs.forEach((f,k)=>{const c=cssv(CAT_INFO[f.cat].color);ctx.strokeStyle=c;ctx.lineWidth=lw;if(f.hidden)ctx.setLineDash([lw*3,lw*2]);ctx.strokeRect(f.x0,f.y0,f.x1-f.x0,f.y1-f.y0);ctx.setLineDash([]);
      const t=String(k+1),tw=ctx.measureText(t).width+lw*4;ctx.fillStyle=c;ctx.fillRect(f.x0,Math.max(0,f.y0-fs-lw*2),tw,fs+lw*2);ctx.fillStyle='#fff';ctx.fillText(t,f.x0+lw*2,Math.max(lw,f.y0-fs-lw))});
    legend.textContent=figs.length?`${figs.length} posible(s) figura(s). Línea continua: se ve en la imagen tal cual. Punteada: solo aparece al transformarla.`:'No se encontraron figuras con esta sensibilidad.';
  }
  else if(state.view==='rarezas'){
    ctx.putImageData(state.img,0,0);ctx.fillStyle='rgba(0,0,0,.2)';ctx.fillRect(0,0,W,H);
    drawAnoms(ctx,W,H,lw);
    const n=(state.anomList||[]).length;
    legend.textContent=n?`${n} cosa(s) rara(s) marcadas, numeradas igual que en "Cosas raras en la foto". En reflejos del lente, la línea punteada une la luz, el centro y la mancha.`:'No se marcaron cosas raras en esta imagen.';
  }
  else if(state.view==='insp'&&state.inspCanvas){
    const c=state.inspCanvas;view.width=c.width;view.height=c.height;view.getContext('2d').drawImage(c,0,0);legend.textContent=state.inspName||'';
  }
  else if(state.view==='ela'){
    if(state.ela){ctx.putImageData(state.ela,0,0);legend.textContent='Análisis de compresión: las zonas más brillantes se comprimieron distinto al resto, señal de que se pegaron o editaron después. Úsalo como pista.'}
    else{legend.textContent='Calculando…';computeELA().then(()=>{if(state.view==='ela')renderView()})}
  }
}
function hexToRgb(h){h=h.replace('#','');if(h.length===3)h=h.split('').map(c=>c+c).join('');const n=parseInt(h,16);return [n>>16&255,n>>8&255,n&255]}

async function computeELA(){
  const {W,H}=state.A;const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');
  x.fillStyle='#fff';x.fillRect(0,0,W,H);
  const tmp=document.createElement('canvas');tmp.width=W;tmp.height=H;tmp.getContext('2d').putImageData(state.img,0,0);x.drawImage(tmp,0,0);
  const base=x.getImageData(0,0,W,H);
  const blob=await new Promise(r=>c.toBlob(r,'image/jpeg',state.elaQ||0.9));
  const bmp=await createImageBitmap(blob);x.clearRect(0,0,W,H);x.drawImage(bmp,0,0);
  const re=x.getImageData(0,0,W,H);const out=new ImageData(W,H);
  const a=base.data,b=re.data,o=out.data;
  for(let i=0;i<W*H;i++){const j=i*4;const d=Math.max(Math.abs(a[j]-b[j]),Math.abs(a[j+1]-b[j+1]),Math.abs(a[j+2]-b[j+2]))*(state.elaAmp||14);
    const v=Math.min(255,d);const tr=state.img.data[j+3]<128;
    o[j]=tr?14:Math.min(255,v*1.1);o[j+1]=tr?20:Math.min(255,v*0.85);o[j+2]=tr?18:Math.min(255,v*0.25+(v>200?(v-200)*2:0));o[j+3]=255}
  state.ela=out;
}

function thumb(draw,w,h){const c=document.createElement('canvas');const s=Math.min(1,208/Math.max(w,h));c.width=Math.max(1,Math.round(w*s));c.height=Math.max(1,Math.round(h*s));const x=c.getContext('2d');x.imageSmoothingQuality='high';draw(x,s);c.className='thumb';return c}
function sourceCanvas(){if(!state.src){const c=document.createElement('canvas');c.width=state.A.W;c.height=state.A.H;c.getContext('2d').putImageData(state.img,0,0);state.src=c}return state.src}
function cropCanvas(e,filter){
  const {W}=state.A,px=state.img.data;const pad=4;const x0=Math.max(0,e.x0-pad),y0=Math.max(0,e.y0-pad),x1=Math.min(state.A.W-1,e.x1+pad),y1=Math.min(state.A.H-1,e.y1+pad);
  const w=x1-x0+1,h=y1-y0+1;const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');const out=ctx.createImageData(w,h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y+y0)*W+(x+x0);if(filter&&!filter(i))continue;const j=(y*w+x)*4,k=i*4;out.data[j]=px[k];out.data[j+1]=px[k+1];out.data[j+2]=px[k+2];out.data[j+3]=px[k+3]}
  ctx.putImageData(out,0,0);return c;
}

/* ───────── reconstrucción ───────── */
function buildReport(meta,A,file){
  const steps=[],facts=[],rows=[];
  const fmt=meta.format||'Imagen';
  const isWA=fmt==='WebP'&&A.W===512&&A.H===512;
  const anim=(meta.frames&&meta.frames.length>1)||(meta.apng&&meta.apng.frames>1)||(meta.format==='GIF'&&meta.frames>1);
  const nFrames=meta.frames?.length||meta.apng?.frames||(meta.format==='GIF'?meta.frames:1);
  const pack=meta.exif?findPackJSON(meta.exif):null;
  const exif=meta.exif?parseTiff(meta.exif):{};
  const sigs=meta.sigs||[];
  const appFromLink=pack?appFromPack(pack):null;
  const creator=appFromLink||exif['Software']||(meta.xmp&&(meta.xmp.match(/CreatorTool[=>"']+([^"<]+)/)||[])[1])||(meta.text&&meta.text['Software'])||sigs.filter(s=>!/Google|Apple|WhatsApp|Samsung/.test(s))[0]||null;

  /* datos rápidos */
  facts.push({k:'Formato',v:fmt+(meta.lossy&&!meta.lossless?' con pérdida':meta.lossless&&!meta.lossy?' sin pérdida':meta.format==='JPEG'&&meta.quality?` · calidad ≈${meta.quality}`:''),c:'file'});
  facts.push({k:'Tamaño',v:`${state.origW}×${state.origH} · ${fmtBytes(file.size)}`,c:'file'});
  facts.push({k:'Tipo',v:isWA?(anim?'Sticker animado':'Sticker de WhatsApp'):anim?'Animación':A.hasAlpha?'Recorte con transparencia':'Foto o imagen plana',c:isWA?'file':'inf'});
  facts.push({k:'Piezas añadidas',v:String(A.elements.length),c:'meas'});
  if(creator)facts.push({k:'Hecho con',v:creator,c:'file'});
  if(A.stroke)facts.push({k:'Contorno',v:`${A.stroke.name}, ${A.stroke.width} px`,c:'meas'});

  /* veredicto */
  const parts=[];
  parts.push(A.bgMode==='none'?(A.tex?.kind==='foto'?'Foto completa, sin recortes':A.tex?.kind==='dibujo'?'Dibujo o ilustración completa, sin recortes':'Imagen completa sin recortes (foto con edición o pintura)'):A.tex?.kind==='foto'?'Parte de una foto':A.tex?.kind==='dibujo'?'Parte de un dibujo o ilustración':'Parte de una imagen con textura mixta (foto editada o ilustración sombreada)');
  if(A.bgMode==='alpha')parts.push(A.edgeInfo?.kind==='suave'?'recortada con bordes suavizados (típico de quitar fondo automático)':A.edgeInfo?.kind==='duro'?'recortada con bordes duros (recorte manual o con tijera)':'recortada del fondo');
  else if(A.bgMode==='color')parts.push('sobre un fondo de color liso, sin transparencia');
  if(A.stroke)parts.push(`con contorno ${A.stroke.name} de ${A.stroke.width} px`);
  if(A.shadow)parts.push('con sombra');
  if(A.elements.length){const types=A.elements.map(e=>e.type.toLowerCase());parts.push(`y ${A.elements.length} pieza(s) añadida(s): ${[...new Set(types)].join(', ')}`)}
  let v=parts.join(', ')+'.';
  v+=` Se exportó como ${fmt}${isWA?' de 512×512, el formato de stickers de WhatsApp':''}${creator?`; la app que deja rastro en el archivo es ${creator}`:''}.`;

  /* pasos */
  const main=A.main;
  // 1 origen
  if(main){
    const sw=A.stroke?A.stroke.width:0;
    const src=cropCanvas(main,i=>A.lab[i]===main.id&&A.dist[i]>sw+0.5);
    steps.push({t:A.tex?.kind==='foto'?'Foto de origen':A.tex?.kind==='dibujo'?'Dibujo de origen':'Imagen de origen',c:'inf',
      p:A.tex?`El interior del sujeto tiene ${A.tex.uniq} tonos distintos y ${Math.round(A.tex.flatR*100)}% de zonas planas. ${A.tex.kind==='foto'?'Eso corresponde a una foto: mucho ruido y degradados.':A.tex.kind==='dibujo'?'Eso corresponde a un dibujo: pocos colores y rellenos planos.':'Está entre foto y dibujo: puede ser una foto con filtro o una ilustración con sombreado.'}`:'',
      img:thumb((x,s)=>x.drawImage(src,0,0,src.width*s,src.height*s),src.width,src.height)});
  }
  // 2 recorte
  if(A.bgMode!=='none'&&main){
    const det=A.bgMode==='alpha'?(A.edgeInfo?.kind==='suave'?`${Math.round((A.edgeInfo.softR+A.edgeInfo.outR)*100)}% del borde tiene semitransparencia. Las herramientas automáticas de "quitar fondo" (la de WhatsApp, iPhone, Sticker.ly, Picsart) dejan este borde suave.`:A.edgeInfo?.kind==='duro'?'El borde pasa de opaco a transparente sin transición. Así quedan los recortes a mano con lazo o tijera, o el pixel art.':'Borde con algo de suavizado.'):`El fondo era un color liso (${hex(...A.bgColor)}) que se separó por color, no por transparencia.`;
    const L=A.lab,mid=main.id;
    steps.push({t:'Se quitó el fondo',c:A.bgMode==='alpha'?'meas':'inf',p:det,
      img:thumb((x,s)=>{const c=document.createElement('canvas');c.width=A.W;c.height=A.H;const g=c.getContext('2d');const d=g.createImageData(A.W,A.H);for(let i=0;i<A.W*A.H;i++){const v=A.fg[i]?(L[i]===mid?240:150):30;d.data[i*4]=v;d.data[i*4+1]=v;d.data[i*4+2]=v;d.data[i*4+3]=255}g.putImageData(d,0,0);x.drawImage(c,0,0,A.W*s,A.H*s)},A.W,A.H)});
  }
  // 3 contorno
  if(A.stroke&&main){
    const sw=A.stroke.width;const c=cropCanvas(main,i=>A.lab[i]===main.id&&A.dist[i]<=sw+0.5);
    {const g=c.getContext('2d');const d=g.getImageData(0,0,c.width,c.height);const hc=hexToRgb(cssv('--hot'));for(let j=0;j<d.data.length;j+=4){if(d.data[j+3]>0){d.data[j]=hc[0];d.data[j+1]=hc[1];d.data[j+2]=hc[2]}}g.putImageData(d,0,0)}
    steps.push({t:`Contorno ${A.stroke.name} de ${sw} px`,c:'meas',
      p:`Banda de color uniforme (${hex(...A.stroke.color)}) que sigue toda la silueta, ${A.stroke.pct.toFixed(1)}% del ancho del lienzo. Es el efecto "borde de sticker" que agregan las apps después del recorte.`,
      img:thumb((x,s)=>x.drawImage(c,0,0,c.width*s,c.height*s),c.width,c.height)});
  }
  // 4 sombra
  if(A.shadow){const dir=Math.hypot(A.shadow.dx,A.shadow.dy)<2?'centrada (difuminado alrededor)':`desplazada ${Math.round(A.shadow.dx)} px horizontal y ${Math.round(A.shadow.dy)} px vertical`;
    const shc=document.createElement('canvas');shc.width=A.W;shc.height=A.H;{const g=shc.getContext('2d');const d=g.createImageData(A.W,A.H);const p2=state.img.data;for(let i=0;i<A.W*A.H;i++){const j=i*4;if(A.fg[i]){d.data[j]=225;d.data[j+1]=228;d.data[j+2]=226;d.data[j+3]=90}else if(p2[j+3]>=10){d.data[j]=20;d.data[j+1]=20;d.data[j+2]=20;d.data[j+3]=Math.min(255,p2[j+3]*1.8)}}g.putImageData(d,0,0)}
    steps.push({t:'Sombra',c:'meas',p:`${A.shadow.n.toLocaleString('es-MX')} píxeles oscuros semitransparentes fuera de la silueta, ${dir}.`,img:thumb((x,s)=>x.drawImage(shc,0,0,A.W*s,A.H*s),A.W,A.H)})}
  if(A.glow)steps.push({t:'Brillo exterior',c:'meas',p:'Halo claro semitransparente alrededor de la silueta.',img:null});
  // 5 piezas
  A.elements.forEach((e,k)=>{
    const filt=e.members.length?(i=>e.members.includes(A.lab[i])):null;const c=cropCanvas(e,filt);
    steps.push({t:`Se añadió: ${e.type}`,c:'inf',tagc:k,
      p:`Pieza ${k+1}, ${e.where==='encima'?'encima del sujeto':'separada del sujeto'}, en x ${e.x0}–${e.x1}, y ${e.y0}–${e.y1}. ${cap(e.why)}.${e.ownStroke?' Tiene su propio contorno blanco, así que se hizo como sticker aparte y luego se pegó.':''}`,
      img:thumb((x,s)=>x.drawImage(c,0,0,c.width*s,c.height*s),c.width,c.height)});
  });
  // 6 exportación
  const exp=[];
  exp.push(`${fmt}${meta.lossy&&!meta.lossless?' con pérdida (VP8)':meta.lossless&&!meta.lossy?' sin pérdida (VP8L)':meta.lossy&&meta.lossless?' mixto':''}, ${state.origW}×${state.origH}, ${fmtBytes(file.size)}.`);
  if(isWA){exp.push(`Coincide con la guía de WhatsApp: 512×512 en WebP.`);const lim=anim?500:100;exp.push(file.size<=lim*1024?`Pesa menos del límite de ${lim} KB para stickers ${anim?'animados':'estáticos'}.`:`Pesa más de ${lim} KB, el límite para stickers ${anim?'animados':'estáticos'}; puede que lo haya recomprimido otra app.`)}
  if(A.margins&&isWA){const m=A.margins;exp.push(`Márgenes libres: ${m.t} px arriba, ${m.r} derecha, ${m.b} abajo, ${m.l} izquierda (la guía de WhatsApp pide 16 px).`)}
  if(anim){const tot=(meta.frames||[]).reduce((a,f)=>a+f.dur,0);exp.push(`${nFrames} cuadros${tot?`, duración total ${(tot/1000).toFixed(2)} s`:''}${meta.loop===0?', en bucle infinito':''}. Aquí se analizó el primer cuadro.`)}
  if(meta.format==='JPEG'){exp.push(`Calidad JPEG estimada ≈${meta.quality??'?'}.`);if(!meta.exif)exp.push('Sin EXIF: no guarda teléfono, fecha ni app. Es lo normal en fotos que pasaron por WhatsApp, que borra esos datos.')}
  steps.push({t:'Exportación',c:'file',list:exp,img:thumb((x,s)=>x.drawImage(sourceCanvas(),0,0,A.W*s,A.H*s),A.W,A.H)});
  // 7 paquete
  if(pack){
    const l=[];if(pack['sticker-pack-name'])l.push(`Paquete: ${pack['sticker-pack-name']}`);if(pack['sticker-pack-publisher'])l.push(`Autor: ${pack['sticker-pack-publisher']}`);
    if(pack.emojis&&pack.emojis.length)l.push(`Emojis asignados: ${[].concat(pack.emojis).join(' ')}`);if(appFromLink)l.push(`App: ${appFromLink}`);
    if(pack['sticker-pack-id'])l.push(`ID del paquete: ${pack['sticker-pack-id']}`);
    steps.push({t:'Se guardó en un paquete de stickers',c:'file',list:l,img:null});
  }

  /* metadatos */
  rows.push(['Formato detectado',fmt]);
  if(meta.chunks)rows.push([fmt==='PNG'?'Bloques':'Bloques RIFF',meta.chunks.join(', ')]);
  if(meta.segments)rows.push(['Segmentos JPEG',[...new Set(meta.segments)].join(', ')]);
  if(meta.flags&&Object.keys(meta.flags).length)rows.push(['Banderas VP8X',Object.entries(meta.flags).filter(([,v])=>v).map(([k])=>({icc:'perfil de color',alpha:'transparencia',exif:'EXIF',xmp:'XMP',anim:'animación'})[k]).join(', ')||'ninguna']);
  if(meta.alphaChunk)rows.push(['Canal alfa',`ALPH, ${meta.alphaComp===1?'comprimido sin pérdida':'sin comprimir'}`]);
  if(anim)rows.push(['Animación',`${nFrames} cuadros${meta.loop!=null?`, repeticiones: ${meta.loop===0?'infinitas':meta.loop}`:''}`]);
  if(meta.quality)rows.push(['Calidad JPEG estimada','≈'+meta.quality]);
  if(meta.progressive)rows.push(['JPEG progresivo','sí']);
  if(meta.photoshop)rows.push(['Bloque Photoshop (APP13)','presente']);
  if(meta.comment)rows.push(['Comentario',meta.comment.slice(0,300)]);
  for(const [k,val] of Object.entries(exif))rows.push(['EXIF · '+k,val]);
  if(pack)for(const [k,val] of Object.entries(pack))rows.push(['Paquete · '+k,Array.isArray(val)?val.join(' '):typeof val==='object'?JSON.stringify(val):String(val)]);
  if(meta.text)for(const [k,val] of Object.entries(meta.text))rows.push(['PNG · '+k,val]);
  if(meta.xmp){const ct=(meta.xmp.match(/CreatorTool[=>"']+([^"<]+)/)||[])[1];rows.push(['XMP',ct?`CreatorTool: ${ct}`:'presente ('+meta.xmp.length+' caracteres)'])}
  rows.push(['Firmas de apps en los bytes',sigs.length?sigs.join(', '):'ninguna reconocida']);
  if(!meta.exif&&!meta.xmp&&!(meta.text&&Object.keys(meta.text).length))rows.push(['Metadatos','El archivo no trae EXIF ni XMP. WhatsApp los borra al enviar, o la app de origen no los escribió.']);
  return {steps,facts,rows,verdict:v};
}
const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
function appFromPack(p){
  const link=(p['android-app-store-link']||'')+' '+(p['ios-app-store-link']||'');
  const known=[[/stickerly/i,'Sticker.ly'],[/marsvard|stickermaker/i,'Sticker Maker'],[/picsart/i,'Picsart'],[/whatsapp/i,'WhatsApp'],[/wemoji/i,'Wemoji'],[/personalstickers|personal\.stickers/i,'Personal Stickers']];
  for(const [re,n] of known)if(re.test(link))return n;
  const m=link.match(/id=([\w.]+)/);if(m)return 'App '+m[1];
  return null;
}

function renderReport(R,name,isSample){
  $('#fname').textContent=name;$('#sampleFlag').hidden=!isSample;
  $('#verdict').textContent=R.verdict;
  $('#facts').innerHTML=R.facts.map(f=>`<div class="fact"><span>${esc(f.k)} ${conf(f.c)}</span><b>${esc(f.v)}</b></div>`).join('');
  const st=$('#steps');st.innerHTML='';
  R.steps.forEach((s,i)=>{const d=document.createElement('div');d.className='step';
    d.innerHTML=`<div class="num">${i+1}</div><div class="tw"></div><div class="body"><h3>${esc(s.t)} ${conf(s.c)}</h3>${s.p?`<p>${esc(s.p)}</p>`:''}${s.list?`<ul>${s.list.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}</div>`;
    const tw=d.querySelector('.tw');if(s.img)tw.appendChild(s.img);else{const e=document.createElement('div');e.className='thumb';e.style.display='grid';e.style.placeItems='center';e.innerHTML='<span class="mono muted">—</span>';tw.appendChild(e)}
    st.appendChild(d)});
  const A=state.A,pc=$('#pieces');pc.innerHTML='';
  $('#piecesNote').textContent=A.elements.length?`${A.elements.length} pieza(s) además del sujeto principal${A.noise?` · ${A.noise} punto(s) sueltos ignorados`:''}`:'';
  if(!A.elements.length){pc.innerHTML=`<div class="empty">No se encontraron figuras separadas del sujeto principal. Si tiene texto o emojis encima de una foto, revisa la vista "Compresión".</div>`}
  A.elements.forEach((e,k)=>{const el=document.createElement('div');el.className='piece';el.style.setProperty('--pc',colorOf(k));
    const c=cropCanvas(e,e.members.length?(i=>e.members.includes(A.lab[i])):null);
    el.innerHTML=`<div class="cv"></div><div class="meta"><b>${k+1}. ${esc(e.type)}</b><span class="tag">${e.w}×${e.h} px · ${e.where==='encima'?'encima del sujeto':'separada'}${e.ownStroke?' · contorno propio':''}</span><span class="muted">${esc(cap(e.why))}</span><div class="swatches">${e.pal.map(p=>`<span class="sw" title="${hex(p.r,p.g,p.b)} · ${colorName(p.r,p.g,p.b)}" style="background:${hex(p.r,p.g,p.b)}"></span>`).join('')}</div></div>`;
    c.style.width='100%';c.style.height='150px';c.style.objectFit='contain';c.className='thumb';c.style.borderRadius='0';c.style.border='0';
    el.querySelector('.cv').appendChild(c);pc.appendChild(el)});
  $('#meta').innerHTML=R.rows.map(([k,v])=>`<tr><td class="k">${esc(k)}</td><td class="v">${esc(v)}</td></tr>`).join('');
  $('#rmax').textContent=state.origW+' px';
  renderView();
}

/* ───────── carga ───────── */
async function decode(blob){
  try{return await createImageBitmap(blob)}catch(e){}
  return await new Promise((res,rej)=>{const u=URL.createObjectURL(blob);const im=new Image();im.onload=()=>{res(im)};im.onerror=()=>rej(new Error('decode'));im.src=u});
}
async function handle(file,isSample){
  $('#verdict').textContent='Analizando…';
  try{
    const buf=new Uint8Array(await file.arrayBuffer());
    const f=detectFormat(buf);
    let meta;
    if(f==='webp')meta=parseWebP(buf);else if(f==='jpeg')meta=parseJpeg(buf);else if(f==='png')meta=parsePng(buf);else if(f==='gif')meta=parseGif(buf);else meta={format:f.toUpperCase()};
    meta.sigs=scanSignatures(buf);
    let bmp;
    try{bmp=await decode(file)}catch(e){
      if(f==='heic')throw new Error('Este archivo es HEIC/HEIF (foto de iPhone) y este navegador no lo abre. Compártelo como JPG o ábrelo en Safari.');
      throw e;
    }
    state.token=(state.token||0)+1;state.figs=null;state.views=null;state.inspCanvas=null;
    if(state.view==='insp')state.view='original';
    $('#figs').innerHTML='';$('#insp').innerHTML='';setScan(isSample?'Pulsa "Buscar figuras ocultas" para revisar el ejemplo.':'Preparando…',0);
    const ow=bmp.width||bmp.naturalWidth,oh=bmp.height||bmp.naturalHeight;
    const s=Math.min(1,MAXDIM/Math.max(ow,oh));const W=Math.max(1,Math.round(ow*s)),H=Math.max(1,Math.round(oh*s));
    const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(bmp,0,0,W,H);
    state.img=x.getImageData(0,0,W,H);state.origW=ow;state.origH=oh;state.ela=null;state.src=null;
    state.A=analyzePixels(state.img,W,H);
    const R=buildReport(meta,state.A,file);
    state.baseVerdict=R.verdict;
    renderReport(R,file.name||'archivo',isSample);
    try{state.views=makeViews(sourceCanvas());renderInsp()}catch(_){}
    try{state.anoms=findAnomalies()}catch(e){console.warn(e);state.anoms=[]}
    renderAnoms();
    try{if(window.Stego)window.Stego.run(file,meta)}catch(e){console.warn(e)}
    try{if(window.Clones)window.Clones.run(sourceCanvas())}catch(e){console.warn(e)}
    try{if(window.Forense)window.Forense.run(buf,meta,{canvas:sourceCanvas(),origW:ow,origH:oh,name:file.name||'archivo'})}catch(e){console.warn(e)}
    document.querySelectorAll('.tab').forEach(b=>b.setAttribute('aria-selected',String(b.dataset.view===state.view)));
    if(!isSample)runScan();
  }catch(err){
    $('#verdict').innerHTML=`<span class="err">${esc(err.message&&err.message!=='decode'?err.message:'No se pudo abrir esta imagen. Prueba con .webp, .png, .jpg o .gif.')}</span>`;
  }
}

/* ───────── ejemplo ───────── */
function makeSample(){
  const S=512,c=document.createElement('canvas');c.width=S;c.height=S;const x=c.getContext('2d');
  // sujeto "foto": círculo con degradado y ruido
  const sub=document.createElement('canvas');sub.width=S;sub.height=S;const g=sub.getContext('2d');
  const gr=g.createRadialGradient(220,206,20,240,236,180);gr.addColorStop(0,'#F2C9A0');gr.addColorStop(.6,'#C98B5E');gr.addColorStop(1,'#7A4A2E');
  g.fillStyle=gr;g.beginPath();g.ellipse(240,238,148,160,-0.15,0,Math.PI*2);g.fill();
  g.fillStyle='#3B2416';g.beginPath();g.ellipse(190,206,16,20,0,0,7);g.ellipse(290,198,16,20,0,0,7);g.fill();
  g.strokeStyle='#5A2E1B';g.lineWidth=9;g.lineCap='round';g.beginPath();g.arc(242,266,62,0.2,Math.PI-0.2);g.stroke();
  const id=g.getImageData(0,0,S,S);let seed=7;const rnd=()=>{seed=(seed*16807)%2147483647;return seed/2147483647};
  for(let i=0;i<id.data.length;i+=4){if(id.data[i+3]>0){const n=(rnd()-.5)*34;id.data[i]+=n;id.data[i+1]+=n;id.data[i+2]+=n}}g.putImageData(id,0,0);
  // sombra + contorno
  x.save();x.shadowColor='rgba(0,0,0,.45)';x.shadowBlur=14;x.shadowOffsetX=10;x.shadowOffsetY=12;
  x.fillStyle='#fff';x.beginPath();x.ellipse(240,238,160,172,-0.15,0,Math.PI*2);x.fill();x.restore();
  x.fillStyle='#fff';x.beginPath();x.ellipse(240,238,160,172,-0.15,0,Math.PI*2);x.fill();
  x.drawImage(sub,0,0);
  // estrella separada con contorno
  const star=(cx,cy,r1,r2)=>{x.beginPath();for(let k=0;k<10;k++){const r=k%2?r2:r1,a=-Math.PI/2+k*Math.PI/5;x.lineTo(cx+r*Math.cos(a),cy+r*Math.sin(a))}x.closePath()};
  x.lineJoin='round';star(440,78,52,24);x.strokeStyle='#fff';x.lineWidth=14;x.stroke();x.fillStyle='#FFC400';x.fill();
  // texto
  x.font='900 54px "Arial Black", Impact, sans-serif';x.textAlign='center';x.lineJoin='round';
  x.strokeStyle='#fff';x.lineWidth=14;x.strokeText('¡HOLA!',256,494);x.fillStyle='#E0245E';x.fillText('¡HOLA!',256,494);
  return new Promise(r=>c.toBlob(b=>r(new File([b],'ejemplo-sticker.png',{type:'image/png'})),'image/png'));
}

/* ───────── figuras ocultas (detector de anatomía NudeNet 320n, ONNX) ───────── */
const NN_LABELS=["FEMALE_GENITALIA_COVERED","FACE_FEMALE","BUTTOCKS_EXPOSED","FEMALE_BREAST_EXPOSED","FEMALE_GENITALIA_EXPOSED","MALE_BREAST_EXPOSED","ANUS_EXPOSED","FEET_EXPOSED","BELLY_COVERED","FEET_COVERED","ARMPITS_COVERED","ARMPITS_EXPOSED","FACE_MALE","BELLY_EXPOSED","MALE_GENITALIA_EXPOSED","ANUS_COVERED","FEMALE_BREAST_COVERED","BUTTOCKS_COVERED"];
const NN_ES={FEMALE_GENITALIA_COVERED:'Forma de zona genital femenina (cubierta)',FACE_FEMALE:'Forma de rostro humano',BUTTOCKS_EXPOSED:'Forma de glúteos desnudos',FEMALE_BREAST_EXPOSED:'Forma de pecho femenino desnudo',FEMALE_GENITALIA_EXPOSED:'Forma de genitales femeninos',MALE_BREAST_EXPOSED:'Forma de torso masculino',ANUS_EXPOSED:'Forma de zona anal',FEET_EXPOSED:'Forma de pies descalzos',BELLY_COVERED:'Forma de abdomen (cubierto)',FEET_COVERED:'Forma de pies (calzados)',ARMPITS_COVERED:'Forma de axilas (cubiertas)',ARMPITS_EXPOSED:'Forma de axilas',FACE_MALE:'Forma de rostro humano',BELLY_EXPOSED:'Forma de abdomen desnudo',MALE_GENITALIA_EXPOSED:'Forma de genitales masculinos',ANUS_COVERED:'Forma de zona anal (cubierta)',FEMALE_BREAST_COVERED:'Forma de pecho femenino (cubierto)',BUTTOCKS_COVERED:'Forma de glúteos (cubiertos)'};
const nnCat=l=>/^FACE/.test(l)?'rostro':/(GENITALIA|ANUS)_EXPOSED|FEMALE_BREAST_EXPOSED|BUTTOCKS_EXPOSED/.test(l)?'explicita':/(GENITALIA|ANUS|FEMALE_BREAST|BUTTOCKS)_COVERED/.test(l)?'sugerente':'cuerpo';
const CAT_INFO={explicita:{name:'Explícita',color:'--hot',order:0},sugerente:{name:'Sugerente',color:'--warn',order:1},cuerpo:{name:'Cuerpo',color:'--c4',order:2},rostro:{name:'Rostro',color:'--c2',order:3}};
const MODEL_PARTS=['models/320n.onnx'],MODEL_BYTES=12150158,WASM_DIR='vendor/';
let nnSession=null;

async function waitForOrt(){for(let i=0;i<150&&!window.ort;i++)await new Promise(r=>setTimeout(r,100));if(!window.ort)throw new Error('No se pudo cargar el motor del detector. Revisa tu conexión y vuelve a intentarlo.');return window.ort}
async function loadModel(onProg){
  if(nnSession)return nnSession;
  const ort=await waitForOrt();
  ort.env.wasm.numThreads=1;ort.env.wasm.proxy=false;
  ort.env.wasm.wasmPaths=new URL(WASM_DIR,location.href).href;
  // el modelo puede venir como binario (.onnx) o en partes base64 (.txt)
  const parts=[];let got=0;const isTxt=MODEL_PARTS[0].endsWith('.txt'),total=isTxt?Math.ceil(MODEL_BYTES*4/3):MODEL_BYTES;
  for(const url of MODEL_PARTS){
    const res=await fetch(url);if(!res.ok)throw new Error('No se encontró el modelo del detector ('+url+').');
    const chunks=[];
    if(res.body&&res.body.getReader){const rd=res.body.getReader();for(;;){const {done,value}=await rd.read();if(done)break;chunks.push(value);got+=value.length;onProg&&onProg(Math.min(1,got/total))}}
    else{const v=new Uint8Array(await res.arrayBuffer());chunks.push(v);got+=v.length;onProg&&onProg(Math.min(1,got/total))}
    let n=0;for(const c of chunks)n+=c.length;const u=new Uint8Array(n);let o=0;for(const c of chunks){u.set(c,o);o+=c.length}
    if(isTxt){const s=new TextDecoder().decode(u).trim();const bin=atob(s);const out=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)out[i]=bin.charCodeAt(i);parts.push(out)}else parts.push(u);
  }
  let n=0;for(const p of parts)n+=p.length;const buf=new Uint8Array(n);let o=0;for(const p of parts){buf.set(p,o);o+=p.length}
  nnSession=await ort.InferenceSession.create(buf,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
  return nnSession;
}

const VIEW_W={original:1,espejo:1,g90:0.95,g180:0.95,g270:0.95,lejos:0.75,silueta:0.8,negativo:0.8};
function makeViews(src){
  const W=src.width,H=src.height,views=[];
  const mk=(id,name,how,w,h,draw,inv,scan=true)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});draw(x,c);views.push({id,name,how,c,inv,scan})};
  mk('original','Original','en la imagen tal cual',W,H,x=>x.drawImage(src,0,0),(a,b)=>[a,b]);
  mk('espejo','Espejo','al voltearla como espejo',W,H,x=>{x.translate(W,0);x.scale(-1,1);x.drawImage(src,0,0)},(a,b)=>[W-a,b]);
  mk('g90','Girada 90°','al girarla 90°',H,W,x=>{x.translate(H,0);x.rotate(Math.PI/2);x.drawImage(src,0,0)},(a,b)=>[b,H-a]);
  mk('g180','De cabeza','al ponerla de cabeza',W,H,x=>{x.translate(W,H);x.rotate(Math.PI);x.drawImage(src,0,0)},(a,b)=>[W-a,H-b]);
  mk('g270','Girada 270°','al girarla 270°',H,W,x=>{x.translate(0,W);x.rotate(-Math.PI/2);x.drawImage(src,0,0)},(a,b)=>[W-b,a]);
  mk('lejos','Vista de lejos','al verla de lejos (desenfocada)',W,H,x=>{const k=Math.max(24,Math.round(Math.max(W,H)/11));const s=document.createElement('canvas');s.width=Math.max(1,Math.round(W*k/Math.max(W,H)));s.height=Math.max(1,Math.round(H*k/Math.max(W,H)));const sx=s.getContext('2d');sx.imageSmoothingQuality='high';sx.drawImage(src,0,0,s.width,s.height);x.imageSmoothingEnabled=true;x.imageSmoothingQuality='high';x.drawImage(s,0,0,W,H)},(a,b)=>[a,b]);
  // gris para silueta, negativo y bordes
  const g=document.createElement('canvas');g.width=W;g.height=H;const gx=g.getContext('2d',{willReadFrequently:true});gx.fillStyle='#fff';gx.fillRect(0,0,W,H);gx.drawImage(src,0,0);
  const gd=gx.getImageData(0,0,W,H).data,N=W*H,L=new Uint8ClampedArray(N),hist=new Float64Array(256);
  for(let i=0;i<N;i++){const v=Math.round(lum(gd[i*4],gd[i*4+1],gd[i*4+2]));L[i]=v;hist[v]++}
  let sum=0;for(let t=0;t<256;t++)sum+=t*hist[t];let sB=0,wB=0,best=0,thr=128;for(let t=0;t<256;t++){wB+=hist[t];if(!wB)continue;const wF=N-wB;if(!wF)break;sB+=t*hist[t];const mB=sB/wB,mF=(sum-sB)/wF,v=wB*wF*(mB-mF)*(mB-mF);if(v>best){best=v;thr=t}}
  const put=(x,fn)=>{const d=x.createImageData(W,H);for(let i=0;i<N;i++){const v=fn(i);d.data[i*4]=v[0];d.data[i*4+1]=v[1];d.data[i*4+2]=v[2];d.data[i*4+3]=255}x.putImageData(d,0,0)};
  mk('silueta','Silueta','al ver solo su silueta (blanco y negro)',W,H,x=>put(x,i=>{const v=L[i]>thr?235:20;return [v,v,v]}),(a,b)=>[a,b]);
  mk('negativo','Negativo','en negativo (colores invertidos)',W,H,x=>put(x,i=>[255-gd[i*4],255-gd[i*4+1],255-gd[i*4+2]]),(a,b)=>[a,b]);
  mk('bordes','Contornos','solo líneas',W,H,x=>put(x,i=>{const xx=i%W,yy=(i/W)|0;if(xx<1||yy<1||xx>=W-1||yy>=H-1)return [0,0,0];
    const gxv=-L[i-W-1]-2*L[i-1]-L[i+W-1]+L[i-W+1]+2*L[i+1]+L[i+W+1],gyv=-L[i-W-1]-2*L[i-W]-L[i-W+1]+L[i+W-1]+2*L[i+W]+L[i+W+1];const v=Math.min(255,Math.hypot(gxv,gyv)*0.9);return [v,v,v]}),(a,b)=>[a,b],false);
  return views;
}
function regions(w,h,grid){
  if(grid===1)return [{x:0,y:0,w,h}];
  const size=grid===2?0.6:0.5,steps=grid===2?[0,0.4]:[0,0.25,0.5],out=[];
  for(const fy of steps)for(const fx of steps)out.push({x:Math.round(fx*w),y:Math.round(fy*h),w:Math.round(size*w),h:Math.round(size*h)});
  return out;
}
const inCan=document.createElement('canvas');inCan.width=320;inCan.height=320;
async function detectRegion(sess,v,r,thr){
  const ic=inCan.getContext('2d',{willReadFrequently:true});ic.fillStyle='#000';ic.fillRect(0,0,320,320);
  const s=320/Math.max(r.w,r.h);ic.imageSmoothingQuality='high';ic.drawImage(v.c,r.x,r.y,r.w,r.h,0,0,r.w*s,r.h*s);
  const d=ic.getImageData(0,0,320,320).data,A=320*320,f=new Float32Array(3*A);
  for(let i=0;i<A;i++){f[i]=d[i*4]/255;f[A+i]=d[i*4+1]/255;f[2*A+i]=d[i*4+2]/255}
  const out=await sess.run({[sess.inputNames[0]]:new window.ort.Tensor('float32',f,[1,3,320,320])});
  const o=out[sess.outputNames[0]],N=o.dims[2],C=o.dims[1]-4,od=o.data,dets=[];
  for(let i=0;i<N;i++){
    let best=0,bc=-1;for(let c=0;c<C;c++){const val=od[(4+c)*N+i];if(val>best){best=val;bc=c}}
    if(best<thr)continue;
    const cx=od[i],cy=od[N+i],bw=od[2*N+i],bh=od[3*N+i];
    let vx0=Math.max(r.x,(cx-bw/2)/s+r.x),vy0=Math.max(r.y,(cy-bh/2)/s+r.y),vx1=Math.min(r.x+r.w,(cx+bw/2)/s+r.x),vy1=Math.min(r.y+r.h,(cy+bh/2)/s+r.y);
    if(vx1-vx0<3||vy1-vy0<3)continue;
    const pts=[v.inv(vx0,vy0),v.inv(vx1,vy0),v.inv(vx0,vy1),v.inv(vx1,vy1)];
    dets.push({label:NN_LABELS[bc],score:best,x0:Math.min(...pts.map(p=>p[0])),y0:Math.min(...pts.map(p=>p[1])),x1:Math.max(...pts.map(p=>p[0])),y1:Math.max(...pts.map(p=>p[1])),view:v.id,vbox:[vx0,vy0,vx1,vy1]});
  }
  return nms(dets,0.45);
}
function iou(a,b){const ix=Math.max(0,Math.min(a.x1,b.x1)-Math.max(a.x0,b.x0)),iy=Math.max(0,Math.min(a.y1,b.y1)-Math.max(a.y0,b.y0)),i=ix*iy;const u=(a.x1-a.x0)*(a.y1-a.y0)+(b.x1-b.x0)*(b.y1-b.y0)-i;return u>0?i/u:0}
function nms(d,t){d.sort((a,b)=>b.score-a.score);const keep=[];for(const x of d){if(!keep.some(k=>k.label===x.label&&iou(k,x)>t))keep.push(x)}return keep}
function clusterDets(all){
  all.sort((a,b)=>b.score-a.score);const cl=[];
  for(const d of all){const c=cl.find(c=>(c.label===d.label?iou(c,d)>0.3:(nnCat(c.label)===nnCat(d.label)&&iou(c,d)>0.5)));
    if(c){c.views.add(d.view);c.hits.push(d);if(d.view==='original')c.origScore=Math.max(c.origScore,d.score)}
    else cl.push({label:d.label,cat:nnCat(d.label),score:d.score,x0:d.x0,y0:d.y0,x1:d.x1,y1:d.y1,best:d,views:new Set([d.view]),hits:[d],origScore:d.view==='original'?d.score:0})}
  return cl;
}
function visibleFigs(){
  if(!state.figs)return [];
  const t=state.sens/100;
  return state.figs.filter(f=>f.score>=t).map(f=>({...f,hidden:f.origScore<t})).sort((a,b)=>CAT_INFO[a.cat].order-CAT_INFO[b.cat].order||b.score-a.score);
}
function setScan(msg,frac){$('#scanStatus').textContent=msg;if(frac!=null)$('#scanBar').style.width=Math.round(frac*100)+'%'}

async function runScan(){
  if(!state.A)return;
  if(state.scanning){state.pendingScan=true;return}
  state.scanning=true;state.pendingScan=false;const btn=$('#scanBtn');btn.disabled=true;
  const token=state.token;
  try{
    setScan('Descargando el detector (12 MB, solo la primera vez)…',0);
    const sess=await loadModel(p=>setScan(`Descargando el detector… ${Math.round(p*100)}%`,p*0.3));
    if(token!==state.token)return;
    const views=state.views||makeViews(sourceCanvas());state.views=views;renderInsp();
    const jobs=[];for(const v of views){if(!v.scan)continue;for(const g of (v.id==='original'?[1,3]:[1,2]))for(const r of regions(v.c.width,v.c.height,g))jobs.push([v,r])}
    const all=[];let k=0;const t0=performance.now();
    for(const [v,r] of jobs){
      if(token!==state.token)return;
      const wgt=VIEW_W[v.id]||1;for(const d of await detectRegion(sess,v,r,0.25)){d.raw=d.score;d.score*=wgt;all.push(d)}k++;
      setScan(`Revisando: ${v.name.toLowerCase()} (${k} de ${jobs.length})`,0.3+0.7*k/jobs.length);
      await new Promise(r=>setTimeout(r,0));
    }
    state.figs=clusterDets(all);state.scanMs=performance.now()-t0;
    renderFigs();renderAnoms();
    if(state.view==='figuras')renderView();
  }catch(e){
    setScan((e&&e.message)||'El detector no pudo ejecutarse en este navegador.',0);
    $('#figs').innerHTML=`<div class="empty">No se pudo ejecutar el detector aquí: ${esc((e&&e.message)||e)}. Las vistas de "Revísala tú" sí funcionan.</div>`;
    try{if(!state.views){state.views=makeViews(sourceCanvas());renderInsp()}}catch(_){}
  }finally{state.scanning=false;btn.disabled=false;if(state.pendingScan){state.pendingScan=false;runScan()}}
}

function renderFigs(){
  const figs=visibleFigs(),box=$('#figs');box.innerHTML='';
  if(!state.figs){return}
  const nh=figs.filter(f=>f.hidden).length,ne=figs.filter(f=>f.cat==='explicita').length;
  setScan(figs.length?`${figs.length} posible(s) figura(s): ${ne} explícita(s), ${nh} que solo aparecen al transformar la imagen.`:`Sin figuras humanas con sensibilidad ${state.sens}%. Revisado en ${((state.scanMs||0)/1000).toFixed(1)} s.`,1);
  if(!figs.length){box.innerHTML='<div class="empty">No se encontraron figuras humanas en ninguna de las 8 versiones de la imagen. Puedes subir la sensibilidad o revisar tú las vistas de abajo.</div>';updateVerdictFigs();return}
  const vname=id=>(state.views.find(v=>v.id===id)||{}).how||id;
  figs.forEach((f,k)=>{
    const el=document.createElement('div');el.className='fig';el.style.setProperty('--fc',cssv(CAT_INFO[f.cat].color));
    const v=state.views.find(x=>x.id===f.best.view);const [a,b,c2,d]=f.best.vbox;const pad=0.15;
    const w=c2-a,h=d-b,x0=Math.max(0,a-w*pad),y0=Math.max(0,b-h*pad),x1=Math.min(v.c.width,c2+w*pad),y1=Math.min(v.c.height,d+h*pad);
    const cv=document.createElement('canvas');cv.width=Math.max(1,Math.round(x1-x0));cv.height=Math.max(1,Math.round(y1-y0));const cx=cv.getContext('2d');cx.drawImage(v.c,x0,y0,x1-x0,y1-y0,0,0,cv.width,cv.height);
    cx.strokeStyle=cssv(CAT_INFO[f.cat].color);cx.lineWidth=Math.max(2,cv.width/90);cx.strokeRect(a-x0,b-y0,w,h);
    const views=[...f.views];const seen=views.includes('original')&&!f.hidden;
    el.innerHTML=`<div class="cv${f.cat==='explicita'?' veil':''}"></div><div class="meta"><b>${k+1}. ${esc(NN_ES[f.label])}</b><span><span class="cat">${CAT_INFO[f.cat].name}</span> <span class="mono">${Math.round(f.score*100)}% de parecido</span></span><span class="hid">${seen?'Se ve en la imagen tal cual':'Oculta: solo aparece '+esc(vname(f.best.view))}</span><span class="muted">Detectada en ${views.length} de 8 versiones: ${esc(views.map(id=>(state.views.find(x=>x.id===id)||{}).name||id).join(', '))}. Posición x ${Math.round(f.x0)}–${Math.round(f.x1)}, y ${Math.round(f.y0)}–${Math.round(f.y1)}.</span></div>`;
    const holder=el.querySelector('.cv');holder.appendChild(cv);
    if(f.cat==='explicita'){const b2=document.createElement('button');b2.className='reveal';b2.type='button';b2.textContent='Mostrar';b2.addEventListener('click',()=>{const on=holder.classList.toggle('veil');b2.textContent=on?'Mostrar':'Ocultar'});holder.appendChild(b2)}
    box.appendChild(el);
  });
  updateVerdictFigs();
}
function updateVerdictFigs(){
  const figs=visibleFigs(),vd=$('#verdict');if(!vd||!state.baseVerdict)return;
  const ne=figs.filter(f=>f.cat==='explicita'||f.cat==='sugerente').length,nh=figs.filter(f=>f.hidden).length;
  vd.textContent=state.baseVerdict+' '+(figs.length?`Búsqueda de figuras: ${figs.length} posible(s), ${ne} de zonas íntimas, ${nh} solo visibles al transformar la imagen.`:'Búsqueda de figuras: no se encontraron figuras humanas.');
}
function renderInsp(){
  const box=$('#insp');box.innerHTML='';if(!state.views)return;
  for(const v of state.views){
    const b=document.createElement('button');b.type='button';b.setAttribute('aria-pressed',String(state.view==='insp'&&state.inspId===v.id));
    const c=document.createElement('canvas');const s=Math.min(1,240/Math.max(v.c.width,v.c.height));c.width=Math.max(1,Math.round(v.c.width*s));c.height=Math.max(1,Math.round(v.c.height*s));c.getContext('2d').drawImage(v.c,0,0,c.width,c.height);
    b.appendChild(c);const sp=document.createElement('span');sp.textContent=v.name;b.appendChild(sp);
    b.addEventListener('click',()=>{state.view='insp';state.inspCanvas=v.c;state.inspId=v.id;state.inspName=`Vista: ${v.name.toLowerCase()} — la imagen ${v.how}.`;
      document.querySelectorAll('.tab').forEach(t=>t.setAttribute('aria-selected','false'));box.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));renderView();
      if(window.matchMedia('(max-width:860px)').matches)document.querySelector('.mat').scrollIntoView({behavior:'smooth',block:'start'})});
    box.appendChild(b);
  }
}
state.sens=50;
$('#sens').addEventListener('input',e=>{state.sens=+e.target.value;$('#sensVal').textContent=state.sens+'%';renderFigs();renderAnoms();if(state.view==='figuras')renderView()});
$('#scanBtn').addEventListener('click',runScan);
['elaQ','elaAmp'].forEach(id=>$('#'+id).addEventListener('input',()=>{state.elaQ=+$('#elaQ').value/100;state.elaAmp=+$('#elaAmp').value;$('#elaQv').textContent=$('#elaQ').value;$('#elaAv').textContent=$('#elaAmp').value+'×';clearTimeout(state.elaT);state.elaT=setTimeout(()=>{state.ela=null;renderView()},200)}));
$('#dlView').addEventListener('click',()=>{const v=$('#view');if(!v.width)return;v.toBlob(b=>{if(!b)return;const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=`${(state.view||'vista')}.png`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000)},'image/png')});

/* ───────── cosas raras: fenómenos ópticos, de cámara y de edición ───────── */
const ANOM={
  orbe:{name:'Orbe o luz desenfocada',color:'--c2',what:'Círculo claro, borroso y semitransparente.',why:'Polvo, polen, gotas de lluvia o insectos muy cerca del lente, iluminados por el flash o una luz fuerte. Están tan fuera de foco que se ven como esferas que "flotan".',check:'Si hay varios de distintos tamaños y la foto se tomó con flash o de noche, casi siempre es esto.'},
  flare:{name:'Reflejo del lente',color:'--accent',what:'Mancha o figura alineada con una luz muy brillante y el centro de la foto.',why:'La luz rebota entre las lentes de la cámara y deja "fantasmas" de luz. Siempre quedan en la línea que une la fuente de luz con el centro de la imagen.',check:'La línea punteada en la vista Rarezas une la luz, el centro y la mancha. Si mueves la cámara, la mancha cambia de lugar.'},
  fantasma:{name:'Figura duplicada o transparente',color:'--c3',what:'Los contornos aparecen dos veces, con un pequeño desplazamiento, como una copia transparente.',why:'Los celulares juntan varias tomas en modo noche, HDR o retrato. Si algo o alguien se movió entre tomas, queda una versión "fantasma". También pasa con reflejos en vidrios o pantallas.',check:'Revisa si había vidrio o una ventana, poca luz, o personas en movimiento.'},
  clon:{name:'Zona repetida (clonada)',color:'--hot',what:'Dos partes de la imagen son prácticamente idénticas.',why:'Huella de edición: herramientas de clonar o "borrar objetos" (incluidas las de IA de los celulares) rellenan con pedazos copiados de la misma foto.',check:'Compara los dos recortes: en una foto sin editar nunca coinciden así.'},
  ruido:{name:'Zona con grano distinto',color:'--c5',what:'El grano de esta zona no coincide con el resto de la foto con la misma luz.',why:'Puede ser retoque, algo pegado o borrado, o el procesado del celular aplicado solo ahí: suavizado de piel, desenfoque de modo retrato o zoom con IA.',check:'Se ve más lisa (o más granulada) que lo que la rodea. Compárala con la vista Compresión.'},
  franja:{name:'Franjas de color en bordes',color:'--c6',what:'Bordes morados o verdosos junto a zonas muy brillantes.',why:'Aberración cromática: el lente no enfoca todos los colores en el mismo punto. Es común en celulares a contraluz.',check:'Aparece en ramas, cables, cabello o marcos contra el cielo o una ventana.'},
  pareidolia:{name:'Rostro en un objeto',color:'--c4',what:'El detector encontró forma de rostro donde no hay tono de piel humana.',why:'Pareidolia: el cerebro (y la IA) reconoce caras en manchas, sombras, nubes o texturas. Es la causa más común de "caras" en fotos.',check:'Mira la zona de lejos y de cerca: si la "cara" desaparece al acercarte, es pareidolia.'}
};
const meanA=a=>a.reduce((s,v)=>s+v,0)/a.length;
const stdA=a=>{const m=meanA(a);return Math.sqrt(a.reduce((s,v)=>s+(v-m)*(v-m),0)/a.length)};

function workImage(maxDim){
  const A=state.A,s=Math.min(1,maxDim/Math.max(A.W,A.H)),w=Math.max(16,Math.round(A.W*s)),h=Math.max(16,Math.round(A.H*s));
  const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});
  x.imageSmoothingQuality='high';x.drawImage(sourceCanvas(),0,0,w,h);const da=x.getImageData(0,0,w,h).data;
  x.fillStyle='#808080';x.fillRect(0,0,w,h);x.drawImage(sourceCanvas(),0,0,w,h);const d=x.getImageData(0,0,w,h).data;
  const N=w*h,R=new Float32Array(N),G=new Float32Array(N),B=new Float32Array(N),L=new Float32Array(N),Al=new Uint8Array(N);
  for(let i=0;i<N;i++){R[i]=d[i*4];G[i]=d[i*4+1];B[i]=d[i*4+2];L[i]=0.299*R[i]+0.587*G[i]+0.114*B[i];Al[i]=da[i*4+3]}
  return {w,h,s:w/A.W,R,G,B,L,Al};
}
function boxBlur(src,w,h,r){
  r=Math.max(1,Math.round(r));const W1=w+1,I=new Float64Array(W1*(h+1));
  for(let y=0;y<h;y++){let row=0;for(let x=0;x<w;x++){row+=src[y*w+x];I[(y+1)*W1+x+1]=I[y*W1+x+1]+row}}
  const out=new Float32Array(w*h);
  for(let y=0;y<h;y++){const y0=Math.max(0,y-r),y1=Math.min(h-1,y+r);for(let x=0;x<w;x++){const x0=Math.max(0,x-r),x1=Math.min(w-1,x+r);
    out[y*w+x]=(I[(y1+1)*W1+x1+1]-I[y0*W1+x1+1]-I[(y1+1)*W1+x0]+I[y0*W1+x0])/((x1-x0+1)*(y1-y0+1))}}
  return out;
}

/* fuentes de luz saturadas */
function lightSources(W){
  const {w,h,L,Al}=W,m=new Uint8Array(w*h);for(let i=0;i<w*h;i++)m[i]=(L[i]>=250&&Al[i]>200)?1:0;
  const {comps}=label(m,w,h);
  return comps.filter(c=>{const bw=c.x1-c.x0+1,bh=c.y1-c.y0+1;return c.area>=w*h*0.0015&&c.area/(bw*bh)>0.45&&Math.max(bw,bh)/Math.min(bw,bh)<2.5}).map(c=>({x:c.cx,y:c.cy,area:c.area,x0:c.x0,y0:c.y0,x1:c.x1,y1:c.y1}));
}
function findOrbs(W,src){
  const {w,h,L,R,G,B,Al}=W,dim=Math.max(w,h),res=[];
  const nearSrc=(x,y,r)=>src.some(s=>x>=s.x0-r&&x<=s.x1+r&&y>=s.y0-r&&y<=s.y1+r);
  for(const f of [0.015,0.025,0.04,0.06]){
    const r=Math.max(5,Math.round(f*dim)),b1=boxBlur(L,w,h,r*0.35),b2=boxBlur(L,w,h,r*1.6),step=Math.max(2,Math.round(r/3)),m=Math.ceil(r*1.8);
    for(let y=m;y<h-m;y+=step)for(let x=m;x<w-m;x+=step){
      const i=y*w+x;if(Al[i]<200)continue;const dog=b1[i]-b2[i];if(dog<12)continue;
      let isMax=true;for(let dy=-step;dy<=step&&isMax;dy+=step)for(let dx=-step;dx<=step;dx+=step){if(!dx&&!dy)continue;const j=(y+dy)*w+x+dx;if(b1[j]-b2[j]>dog){isMax=false;break}}
      if(!isMax||nearSrc(x,y,r))continue;
      const c=b1[i];if(c>248)continue;
      // perfil radial: debe bajar de forma pareja en las 8 direcciones
      let mono=0;const at=(k,f2)=>{const a=k*Math.PI/4;return b1[Math.round(y+Math.sin(a)*r*f2)*w+Math.round(x+Math.cos(a)*r*f2)]};
      const ring=[],outer=[];
      for(let k=0;k<8;k++){const p5=at(k,0.5),p10=at(k,1.0),p16=at(k,1.6);ring.push(p5);outer.push(p16);if(c+3>=p5&&p5+2>=p10&&p10+2>=p16)mono++}
      if(mono<7)continue;
      const mo=meanA(outer),contrast=c-mo;if(contrast<20)continue;
      if(stdA(ring)>contrast*0.25+3)continue;
      if(Math.max(...outer)-Math.min(...outer)>contrast*1.5+30)continue;
      // textura: dentro no puede haber más detalle que alrededor (un orbe es una capa semitransparente encima)
      const grad=(f0,f1)=>{let g=0,n=0;for(let k=0;k<24;k++){const a=k*Math.PI/12;for(let f2=f0;f2<=f1;f2+=0.1){const xx=Math.round(x+Math.cos(a)*r*f2),yy=Math.round(y+Math.sin(a)*r*f2),j=yy*w+xx;g+=Math.abs(L[j]-L[j+1])+Math.abs(L[j]-L[j+w]);n++}}return g/n};
      const gin=grad(0,0.6),gout=grad(1.3,1.7);if(gin>gout*1.1+3)continue;
      // circularidad de la mancha brillante
      const thr=(c+mo)/2,R2=Math.ceil(r*1.6),seen=new Set([i]),st=[i];let area=0,maxd=0,bx0=x,bx1=x,by0=y,by1=y;
      while(st.length&&area<20000){const q=st.pop();area++;const qx=q%w,qy=(q/w)|0;const dd=Math.hypot(qx-x,qy-y);if(dd>maxd)maxd=dd;if(qx<bx0)bx0=qx;if(qx>bx1)bx1=qx;if(qy<by0)by0=qy;if(qy>by1)by1=qy;
        for(const nq of [q-1,q+1,q-w,q+w]){const nx=nq%w,ny=(nq/w)|0;if(Math.abs(nx-x)>R2||Math.abs(ny-y)>R2||seen.has(nq))continue;if(b1[nq]>thr){seen.add(nq);st.push(nq)}}}
      const circ=area/(Math.PI*Math.max(1,maxd)*Math.max(1,maxd)),asp=(bx1-bx0+1)/(by1-by0+1);
      if(circ<0.62||asp<0.75||asp>1.33||maxd>=R2-1)continue;
      if(Math.max(R[i],G[i],B[i])-Math.min(R[i],G[i],B[i])>80)continue;
      res.push({type:'orbe',cx:x,cy:y,r,score:Math.min(1,contrast/50),x0:x-r,y0:y-r,x1:x+r,y1:y+r});
    }
  }
  res.sort((a,b)=>b.score-a.score);const keep=[];
  for(const o of res)if(!keep.some(k=>Math.hypot(k.cx-o.cx,k.cy-o.cy)<Math.max(k.r,o.r)*1.3))keep.push(o);
  return keep.filter(o=>o.score>=0.45).slice(0,8);
}
function classifyFlare(W,orbs,src){
  if(!src.length)return {orbs,flares:[]};
  const cx=W.w/2,cy=W.h/2,flares=[],rest=[];
  for(const o of orbs){let hit=null;
    for(const s of src){const vx=s.x-cx,vy=s.y-cy,ox=o.cx-cx,oy=o.cy-cy,ls=Math.hypot(vx,vy),lo=Math.hypot(ox,oy);if(ls<W.w*0.08||lo<4)continue;
      const cos=(vx*ox+vy*oy)/(ls*lo);if(Math.abs(cos)>0.985&&Math.hypot(o.cx-s.x,o.cy-s.y)>o.r*2){hit=s;break}}
    if(hit)flares.push({...o,type:'flare',src:hit,score:Math.min(1,o.score+0.2)});else rest.push(o)}
  return {orbs:rest,flares};
}
function sobelMag(L,w,h){const E=new Float32Array(w*h);for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;
  const gx=-L[i-w-1]-2*L[i-1]-L[i+w-1]+L[i-w+1]+2*L[i+1]+L[i+w+1],gy=-L[i-w-1]-2*L[i-w]-L[i-w+1]+L[i+w-1]+2*L[i+w]+L[i+w+1];E[i]=Math.hypot(gx,gy)}return E}
function findGhosts(W){
  const {w,h,L}=W,bl=boxBlur(L,w,h,1),H=new Float32Array(w*h);
  for(let i=0;i<w*h;i++)H[i]=Math.abs(L[i]-bl[i]);
  const C=20,D=10,cand=[];
  for(let ty=D;ty+C+D<=h;ty+=C)for(let tx=D;tx+C+D<=w;tx+=C){
    let e0=0,sum=0;for(let y=ty;y<ty+C;y++)for(let x=tx;x<tx+C;x++){const v=H[y*w+x];e0+=v*v;sum+=v}
    if(sum/(C*C)<4||e0<1)continue;
    const corr=(dx,dy)=>{let s=0,e1=0;for(let y=ty;y<ty+C;y++)for(let x=tx;x<tx+C;x++){const v=H[(y+dy)*w+x+dx];s+=H[y*w+x]*v;e1+=v*v}return s/Math.sqrt(e0*e1+1e-6)};
    let best=0,bx=0,by=0;
    for(let dy=-D;dy<=D;dy++)for(let dx=-D;dx<=D;dx++){if(Math.hypot(dx,dy)<5)continue;const c=corr(dx,dy);if(c>best){best=c;bx=dx;by=dy}}
    if(best<0.45)continue;
    const half=corr(Math.round(bx/2),Math.round(by/2));
    const x2=tx+2*bx,y2=ty+2*by;let dbl=0;
    if(x2>=0&&y2>=0&&x2+C<=w&&y2+C<=h){let s=0,e1=0;for(let y=ty;y<ty+C;y++)for(let x=tx;x<tx+C;x++){const v=H[(y+2*by)*w+x+2*bx];s+=H[y*w+x]*v;e1+=v*v}dbl=s/Math.sqrt(e0*e1+1e-6)}
    if(half<0.8*best&&dbl<0.6*best)cand.push({tx,ty,dx:bx,dy:by,score:best});
  }
  const groups=[];
  for(const c of cand){const g=groups.find(g=>g.items.some(o=>Math.abs(o.tx-c.tx)<=C&&Math.abs(o.ty-c.ty)<=C&&Math.abs(o.dx-c.dx)<=2&&Math.abs(o.dy-c.dy)<=2));if(g)g.items.push(c);else groups.push({items:[c]})}
  return groups.filter(g=>g.items.length>=2).map(g=>{const it=g.items;return {type:'fantasma',x0:Math.min(...it.map(o=>o.tx)),y0:Math.min(...it.map(o=>o.ty)),x1:Math.max(...it.map(o=>o.tx))+C,y1:Math.max(...it.map(o=>o.ty))+C,dx:Math.round(meanA(it.map(o=>o.dx))),dy:Math.round(meanA(it.map(o=>o.dy))),score:Math.min(1,meanA(it.map(o=>o.score))*(0.7+0.1*it.length))}}).sort((a,b)=>b.score-a.score).slice(0,6);
}
function findClones(W){
  const {w,h,L}=W,B=8,st=1,map=new Map(),votes=new Map();
  for(let y=0;y+B<=h;y+=st)for(let x=0;x+B<=w;x+=st){
    const f=[];let m=0;for(let by=0;by<4;by++)for(let bx=0;bx<4;bx++){const i=(y+by*2)*w+x+bx*2;const v=(L[i]+L[i+1]+L[i+w]+L[i+w+1])/4;f.push(v);m+=v}
    m/=16;let sd=0;for(const v of f)sd+=(v-m)*(v-m);sd=Math.sqrt(sd/16);if(sd<10)continue;
    const key=f.map(v=>Math.round((v-m)/sd*1.5)).join(',');
    const arr=map.get(key);if(arr){if(arr.length<8)arr.push([x,y])}else map.set(key,[[x,y]]);
  }
  for(const arr of map.values()){if(arr.length<2)continue;for(let i=0;i<arr.length;i++)for(let j=i+1;j<arr.length;j++){let dx=arr[j][0]-arr[i][0],dy=arr[j][1]-arr[i][1];if(dy<0||(dy===0&&dx<0)){dx=-dx;dy=-dy}
    if(Math.hypot(dx,dy)<24)continue;const k=dx+','+dy;votes.set(k,(votes.get(k)||0)+1)}}
  const cands=[...votes.entries()].filter(e=>e[1]>=3).sort((a,b)=>b[1]-a[1]).slice(0,12);
  const out=[];
  for(const [k] of cands){
    const [dx,dy]=k.split(',').map(Number);if(out.some(o=>Math.abs(o.dx-dx)<=4&&Math.abs(o.dy-dy)<=4))continue;
    // verificar píxel por píxel con bloques de 8x8
    const gw=Math.floor(w/4),gh=Math.floor(h/4),ok=new Uint8Array(gw*gh);let n=0;
    for(let gy=0;gy<gh;gy++)for(let gx=0;gx<gw;gx++){const x=gx*4,y=gy*4;if(x+dx<0||y+dy<0||x+dx+B>w||y+dy+B>h||x+B>w||y+B>h)continue;
      let sad=0,m=0,m2=0;for(let yy=0;yy<B;yy++)for(let xx=0;xx<B;xx++){const a=L[(y+yy)*w+x+xx],b=L[(y+yy+dy)*w+x+xx+dx];sad+=Math.abs(a-b);m+=a;m2+=a*a}
      const sd=Math.sqrt(Math.max(0,m2/64-(m/64)*(m/64)));if(sd>=8&&sad/64<Math.max(4,sd*0.12)){ok[gy*gw+gx]=1;n++}}
    if(n<12)continue;
    // patrón periódico (rejas, azulejos, ventanas): también coincide al doble de distancia
    let per=0;for(let gy=0;gy<gh;gy++)for(let gx=0;gx<gw;gx++){if(!ok[gy*gw+gx])continue;const x=gx*4,y=gy*4;if(x+2*dx<0||y+2*dy<0||x+2*dx+B>w||y+2*dy+B>h)continue;
      let sad=0;for(let yy=0;yy<B;yy++)for(let xx=0;xx<B;xx++)sad+=Math.abs(L[(y+yy)*w+x+xx]-L[(y+yy+2*dy)*w+x+xx+2*dx]);if(sad/64<8)per++}
    if(per>n*0.3)continue;
    const {comps}=label(ok,gw,gh);const big=comps.sort((a,b)=>b.area-a.area)[0];if(!big||big.area<10)continue;
    const x0=big.x0*4,y0=big.y0*4,x1=big.x1*4+B,y1=big.y1*4+B;
    if((x1-x0)*(y1-y0)>w*h*0.35||big.area<16)continue;
    const box={x0,y0,x1,y1};if(out.some(o=>iou(o,box)>0.4||iou({x0:o.x0+o.dx,y0:o.y0+o.dy,x1:o.x1+o.dx,y1:o.y1+o.dy},box)>0.4))continue;
    out.push({type:'clon',x0,y0,x1,y1,dx,dy,score:Math.min(1,0.4+big.area/60)});
    if(out.length>=2)break;
  }
  return out;
}
function findNoise(W){
  const {w,h,L,Al}=W,bl=boxBlur(L,w,h,1),BS=Math.max(16,Math.round(Math.max(w,h)/28)),gw=Math.floor(w/BS),gh=Math.floor(h/BS),cells=[];
  for(let gy=0;gy<gh;gy++)for(let gx=0;gx<gw;gx++){
    let n=0,s=0,s2=0,lm=0,tot=0;
    for(let y=gy*BS+1;y<(gy+1)*BS-1;y++)for(let x=gx*BS+1;x<(gx+1)*BS-1;x++){const i=y*w+x;tot++;if(Al[i]<200)continue;lm+=L[i];
      const g=Math.abs(L[i+1]-L[i-1])+Math.abs(L[i+w]-L[i-w]);if(g>30)continue;const r=L[i]-bl[i];n++;s+=r;s2+=r*r}
    if(n<tot*0.5){cells.push(null);continue}
    const sd=Math.sqrt(Math.max(0,s2/n-(s/n)*(s/n)));cells.push({gx,gy,sd,lum:lm/tot});
  }
  const bins=new Map();for(const c of cells)if(c&&c.lum>20&&c.lum<235){const b=Math.floor(c.lum/40);if(!bins.has(b))bins.set(b,[]);bins.get(b).push(c.sd)}
  const med=new Map();for(const [b,a] of bins){if(a.length>=8){a.sort((x,y)=>x-y);med.set(b,a[a.length>>1])}}
  const flag=new Int8Array(gw*gh);
  cells.forEach((c,k)=>{if(!c||c.lum<=20||c.lum>=235)return;const m=med.get(Math.floor(c.lum/40));if(!m||m<0.6)return;const r=c.sd/m;if(r<0.3)flag[k]=1;else if(r>3)flag[k]=2});
  const seen=new Uint8Array(gw*gh),out=[];
  for(let k=0;k<gw*gh;k++){if(!flag[k]||seen[k])continue;const t=flag[k],st=[k];seen[k]=1;let n=0,x0=gw,y0=gh,x1=0,y1=0;
    while(st.length){const p=st.pop();n++;const x=p%gw,y=(p/gw)|0;x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);
      for(const q of [x>0?p-1:-1,x<gw-1?p+1:-1,y>0?p-gw:-1,y<gh-1?p+gw:-1])if(q>=0&&flag[q]===t&&!seen[q]){seen[q]=1;st.push(q)}}
    if(n>=6&&n<gw*gh*0.4)out.push({type:'ruido',smooth:t===1,x0:x0*BS,y0:y0*BS,x1:(x1+1)*BS,y1:(y1+1)*BS,score:Math.min(1,0.4+n/30),cells:n})}
  return out.sort((a,b)=>b.cells-a.cells).slice(0,4);
}
function findFringe(W){
  const {w,h,R,G,B,L}=W,CS=Math.max(16,Math.round(Math.max(w,h)/24)),gw=Math.ceil(w/CS),gh=Math.ceil(h/CS),cnt=new Int32Array(gw*gh),pur=new Int32Array(gw*gh);let total=0;
  const isPur=i=>R[i]>G[i]+25&&B[i]>G[i]+25&&Math.abs(R[i]-B[i])<90;
  for(let y=4;y<h-4;y++)for(let x=4;x<w-4;x++){const i=y*w+x;if(!isPur(i))continue;const k=((y/CS)|0)*gw+((x/CS)|0);pur[k]++;
    let bright=false;for(let d=1;d<=3&&!bright;d++){if(L[i+d]>215||L[i-d]>215||L[i+d*w]>215||L[i-d*w]>215)bright=true}
    if(!bright)continue;
    // debe ser una franja delgada: a 4 px hacia algún lado ya no es morado
    if(isPur(i+4)&&isPur(i-4)&&isPur(i+4*w)&&isPur(i-4*w))continue;
    cnt[k]++;total++}
  const out=[];let used=0;
  for(let k=0;k<gw*gh;k++){if(cnt[k]<12||cnt[k]/pur[k]<0.5||pur[k]>CS*CS*0.15)continue;const x=k%gw,y=(k/gw)|0;out.push({x0:x*CS,y0:y*CS,x1:(x+1)*CS,y1:(y+1)*CS});used+=cnt[k]}
  if(used<40||!out.length)return [];
  return [{type:'franja',x0:Math.min(...out.map(o=>o.x0)),y0:Math.min(...out.map(o=>o.y0)),x1:Math.max(...out.map(o=>o.x1)),y1:Math.max(...out.map(o=>o.y1)),cells:out,score:Math.min(1,0.4+used/400),px:used}];
}
function findPareidolia(){
  if(!state.figs)return [];
  const A=state.A,px=state.img.data,t=state.sens/100;
  return state.figs.filter(f=>f.cat==='rostro'&&f.score>=t).map(f=>{
    let n=0,sk=0;for(let y=Math.max(0,Math.round(f.y0));y<Math.min(A.H,Math.round(f.y1));y+=2)for(let x=Math.max(0,Math.round(f.x0));x<Math.min(A.W,Math.round(f.x1));x+=2){const o=(y*A.W+x)*4,r=px[o],g=px[o+1],b=px[o+2];n++;
      const cb=128-0.168736*r-0.331264*g+0.5*b,cr=128+0.5*r-0.418688*g-0.081312*b;if(cb>=77&&cb<=127&&cr>=133&&cr<=173)sk++}
    return {f,skin:n?sk/n:0};
  }).filter(o=>o.skin<0.12).map(o=>({type:'pareidolia',x0:o.f.x0,y0:o.f.y0,x1:o.f.x1,y1:o.f.y1,score:o.f.score,skin:o.skin,img:true}));
}

function findAnomalies(){
  const W=workImage(640),Ws=workImage(320),Wc=workImage(256),list=[];
  const toImg=(o,Wk)=>({...o,x0:o.x0/Wk.s,y0:o.y0/Wk.s,x1:o.x1/Wk.s,y1:o.y1/Wk.s,cx:o.cx!=null?o.cx/Wk.s:undefined,cy:o.cy!=null?o.cy/Wk.s:undefined,r:o.r!=null?o.r/Wk.s:undefined,
    dx:o.dx!=null?o.dx/Wk.s:undefined,dy:o.dy!=null?o.dy/Wk.s:undefined,src:o.src?{x:o.src.x/Wk.s,y:o.src.y/Wk.s}:undefined,cells:Array.isArray(o.cells)?o.cells.map(c=>({x0:c.x0/Wk.s,y0:c.y0/Wk.s,x1:c.x1/Wk.s,y1:c.y1/Wk.s})):o.cells});
  try{const src=lightSources(W);const {orbs,flares}=classifyFlare(W,findOrbs(W,src),src);for(const o of [...flares,...orbs])list.push(toImg(o,W))}catch(e){console.warn(e)}
  try{for(const o of findGhosts(Ws))list.push(toImg(o,Ws))}catch(e){console.warn(e)}
  try{for(const o of findClones(Wc))list.push(toImg(o,Wc))}catch(e){console.warn(e)}
  try{for(const o of findNoise(W))list.push(toImg(o,W))}catch(e){console.warn(e)}
  try{for(const o of findFringe(W))list.push(toImg(o,W))}catch(e){console.warn(e)}
  return list;
}
function allAnoms(){return [...(state.anoms||[]),...findPareidolia()]}

function anomCrop(x0,y0,x1,y1,draw){
  const A=state.A,pw=(x1-x0)*0.35+8,ph=(y1-y0)*0.35+8;
  const a=Math.max(0,x0-pw),b=Math.max(0,y0-ph),c=Math.min(A.W,x1+pw),d=Math.min(A.H,y1+ph);
  const cv=document.createElement('canvas');const sc=Math.min(4,Math.max(1,260/Math.max(c-a,d-b)));cv.width=Math.max(1,Math.round((c-a)*sc));cv.height=Math.max(1,Math.round((d-b)*sc));
  const x=cv.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(sourceCanvas(),a,b,c-a,d-b,0,0,cv.width,cv.height);
  if(draw)draw(x,(px,py)=>[(px-a)*sc,(py-b)*sc],sc);return cv;
}
function renderAnoms(){
  const box=$('#anoms');if(!box)return;box.innerHTML='';
  const list=allAnoms();state.anomList=list;
  const counts={};list.forEach(o=>counts[o.type]=(counts[o.type]||0)+1);
  const sum=Object.entries(counts).map(([k,n])=>`${n} ${ANOM[k].name.toLowerCase()}`).join(', ');
  $('#anomSummary').textContent=list.length?`Encontré ${list.length} cosa(s) rara(s): ${sum}. Cada una incluye qué es y por qué pasa.`:'No encontré orbes, reflejos del lente, duplicados, zonas clonadas, grano inconsistente ni franjas de color.'+(state.figs?'':' Los rostros en objetos se revisan al terminar la búsqueda de figuras.');
  list.forEach((o,k)=>{
    const info=ANOM[o.type],col=cssv(info.color);const el=document.createElement('div');el.className='fig';el.style.setProperty('--fc',col);
    const lw=2;let holder;
    if(o.type==='clon'){
      holder=document.createElement('div');holder.className='cv pair';
      const c1=anomCrop(o.x0,o.y0,o.x1,o.y1,(x,m)=>{const [a,b]=m(o.x0,o.y0),[c,d]=m(o.x1,o.y1);x.strokeStyle=col;x.lineWidth=lw;x.strokeRect(a,b,c-a,d-b)});
      const c2=anomCrop(o.x0+o.dx,o.y0+o.dy,o.x1+o.dx,o.y1+o.dy,(x,m)=>{const [a,b]=m(o.x0+o.dx,o.y0+o.dy),[c,d]=m(o.x1+o.dx,o.y1+o.dy);x.strokeStyle=col;x.lineWidth=lw;x.strokeRect(a,b,c-a,d-b)});
      holder.append(c1,c2);
    }else{
      holder=document.createElement('div');holder.className='cv';
      holder.appendChild(anomCrop(o.x0,o.y0,o.x1,o.y1,(x,m,sc)=>{x.strokeStyle=col;x.lineWidth=lw;
        if(o.cx!=null){const [a,b]=m(o.cx,o.cy);x.beginPath();x.arc(a,b,o.r*sc*1.15,0,7);x.stroke()}
        else if(Array.isArray(o.cells)){for(const c of o.cells){const [a,b]=m(c.x0,c.y0),[cc,d]=m(c.x1,c.y1);x.strokeRect(a,b,cc-a,d-b)}}
        else{const [a,b]=m(o.x0,o.y0),[c,d]=m(o.x1,o.y1);x.strokeRect(a,b,c-a,d-b)}}));
    }
    let extra='';
    if(o.type==='fantasma')extra=` Desplazamiento de la copia: ${Math.round(o.dx)} px horizontal, ${Math.round(o.dy)} px vertical.`;
    if(o.type==='clon')extra=` La segunda zona está a ${Math.round(o.dx)} px horizontal y ${Math.round(o.dy)} px vertical de la primera.`;
    if(o.type==='ruido')extra=o.smooth?' Esta zona es mucho más lisa que el resto.':' Esta zona tiene mucho más grano que el resto.';
    if(o.type==='franja'&&o.px)extra=` ${o.px} píxeles con franja.`;
    if(o.type==='pareidolia')extra=` Solo ${Math.round(o.skin*100)}% de la zona tiene tono de piel.`;
    el.innerHTML=`<div class="meta"><b>${k+1}. ${esc(info.name)}</b><span><span class="cat">${o.score>=0.75?'Señal fuerte':o.score>=0.5?'Señal media':'Señal débil'}</span> ${conf('inf')}</span><span class="why"><b>Qué es:</b> ${esc(info.what)}${esc(extra)}</span><span class="why"><b>Por qué pasa:</b> ${esc(info.why)}</span><span class="why"><b>Cómo comprobarlo:</b> ${esc(info.check)}</span></div>`;
    el.insertBefore(holder,el.firstChild);box.appendChild(el);
  });
  if(state.view==='rarezas')renderView();
}
function drawAnoms(ctx,W,H,lw){
  const list=state.anomList||[];const fs=Math.max(14,Math.round(Math.max(W,H)/34));ctx.font=`700 ${fs}px ${cssv('--f-mono')}`;ctx.textBaseline='top';
  list.forEach((o,k)=>{const c=cssv(ANOM[o.type].color);ctx.strokeStyle=c;ctx.lineWidth=lw;
    if(o.type==='flare'&&o.src){ctx.setLineDash([lw*3,lw*3]);ctx.beginPath();ctx.moveTo(o.src.x,o.src.y);ctx.lineTo(W/2,H/2);ctx.lineTo(o.cx,o.cy);ctx.stroke();ctx.setLineDash([])}
    if(o.cx!=null){ctx.beginPath();ctx.arc(o.cx,o.cy,o.r*1.15,0,7);ctx.stroke()}
    else if(Array.isArray(o.cells)){for(const cc of o.cells)ctx.strokeRect(cc.x0,cc.y0,cc.x1-cc.x0,cc.y1-cc.y0)}
    else ctx.strokeRect(o.x0,o.y0,o.x1-o.x0,o.y1-o.y0);
    if(o.type==='clon'){ctx.setLineDash([lw*2,lw*2]);ctx.strokeRect(o.x0+o.dx,o.y0+o.dy,o.x1-o.x0,o.y1-o.y0);ctx.setLineDash([])}
    const t=String(k+1),tw=ctx.measureText(t).width+lw*4,lx=o.cx!=null?o.cx-o.r:o.x0,ly=o.cx!=null?o.cy-o.r:o.y0;
    ctx.fillStyle=c;ctx.fillRect(lx,Math.max(0,ly-fs-lw*2),tw,fs+lw*2);ctx.fillStyle='#fff';ctx.fillText(t,lx+lw*2,Math.max(lw,ly-fs-lw))});
}

/* ───────── eventos ───────── */
$('#file').addEventListener('change',e=>{const f=e.target.files&&e.target.files[0];if(f)handle(f,false)});
const drop=$('#drop');
['dragenter','dragover'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('over')}));
['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('over')}));
drop.addEventListener('drop',e=>{const f=e.dataTransfer.files&&e.dataTransfer.files[0];if(f)handle(f,false)});
window.addEventListener('paste',e=>{const it=[...(e.clipboardData?.items||[])].find(i=>i.kind==='file');if(it){const f=it.getAsFile();if(f)handle(f,false)}});
document.querySelectorAll('.tab').forEach(t=>t.addEventListener('click',()=>{document.querySelectorAll('.tab').forEach(b=>b.setAttribute('aria-selected',String(b===t)));document.querySelectorAll('#insp button').forEach(b=>b.setAttribute('aria-pressed','false'));state.view=t.dataset.view;renderView()}));
window.__desarmador={handle,analyzePixels,parseWebP,findPackJSON};
makeSample().then(f=>handle(f,true));
})();
