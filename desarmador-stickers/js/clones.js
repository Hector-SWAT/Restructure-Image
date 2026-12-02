/* Detección de clones (copiar y mover): busca zonas de la imagen que se copiaron a otra parte
   de la misma imagen, como hacen las herramientas de clonar, el pincel corrector o "borrar objetos".
   Método por bloques: cada bloque de 8×8 se resume en 16 valores normalizados, se ordenan
   lexicográficamente para encontrar bloques casi iguales, y se vota el desplazamiento que los une.
   Un desplazamiento con muchos bloques coherentes y verificados píxel a píxel es un clon. */
(function(){
"use strict";
const $=s=>document.querySelector(s);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const COL=['#FF3B5C','#2F9BFF','#FFC83D','#3DDC97','#B07CFF','#FF8A3D'];
const S={src:null,sens:5,res:null};

function gray(src,maxDim){
  const s=Math.min(1,maxDim/Math.max(src.width,src.height)),w=Math.max(16,Math.round(src.width*s)),h=Math.max(16,Math.round(src.height*s));
  const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingQuality='high';
  x.fillStyle='#808080';x.fillRect(0,0,w,h);x.drawImage(src,0,0,w,h);const d=x.getImageData(0,0,w,h).data;
  const L=new Float32Array(w*h);for(let i=0;i<w*h;i++)L[i]=0.299*d[i*4]+0.587*d[i*4+1]+0.114*d[i*4+2];
  return {w,h,s,L};
}
function detect(src,sens){
  const G=gray(src,512),{w,h,L}=G,B=8,st=2;
  const minSd=4+(10-sens)*0.8;           /* bloques planos (cielo, pared) no sirven: coinciden por casualidad */
  const tol=0.25+sens*0.05;               /* tolerancia en la firma normalizada */
  const minBlocks=Math.max(6,Math.round(26-sens*2));
  const feats=[],pos=[];
  for(let y=0;y+B<=h;y+=st)for(let x=0;x+B<=w;x+=st){
    const f=new Float32Array(16);let m=0;
    for(let by=0;by<4;by++)for(let bx=0;bx<4;bx++){const i=(y+by*2)*w+x+bx*2;const v=(L[i]+L[i+1]+L[i+w]+L[i+w+1])/4;f[by*4+bx]=v;m+=v}
    m/=16;let sd=0;for(let k=0;k<16;k++)sd+=(f[k]-m)*(f[k]-m);sd=Math.sqrt(sd/16);if(sd<minSd)continue;
    for(let k=0;k<16;k++)f[k]=(f[k]-m)/sd;
    feats.push(f);pos.push(x,y);
  }
  const n=feats.length,idx=Array.from({length:n},(_,i)=>i);
  const q=feats.map(f=>Int8Array.from(f,v=>Math.max(-127,Math.min(127,Math.round(v*8)))));
  idx.sort((a,b)=>{const A=q[a],Bq=q[b];for(let k=0;k<16;k++){const d=A[k]-Bq[k];if(d)return d}return 0});
  const votes=new Map(),pairs=new Map();
  for(let r=0;r<n;r++){const a=idx[r];
    for(let t=1;t<=10&&r+t<n;t++){const b=idx[r+t];
      let dist=0;for(let k=0;k<16;k++){const d=feats[a][k]-feats[b][k];dist+=d*d}
      if(dist>tol*tol*16)continue;
      let ax=pos[a*2],ay=pos[a*2+1],bx=pos[b*2],by=pos[b*2+1];
      let dx=bx-ax,dy=by-ay;if(dy<0||(dy===0&&dx<0)){dx=-dx;dy=-dy;[ax,ay,bx,by]=[bx,by,ax,ay]}
      if(Math.hypot(dx,dy)<B*2.5)continue;
      const key=(Math.round(dx/2)*2)+','+(Math.round(dy/2)*2);
      votes.set(key,(votes.get(key)||0)+1);
      let arr=pairs.get(key);if(!arr)pairs.set(key,arr=[]);arr.push(ax,ay);
    }}
  const cands=[...votes.entries()].filter(e=>e[1]>=minBlocks).sort((a,b)=>b[1]-a[1]).slice(0,20);
  const out=[];
  for(const [key] of cands){
    const [dx,dy]=key.split(',').map(Number);
    if(out.some(o=>Math.abs(o.dx-dx)<=4&&Math.abs(o.dy-dy)<=4))continue;
    /* verificación píxel a píxel alrededor de los bloques votados */
    const gw=Math.ceil(w/4),gh=Math.ceil(h/4),ok=new Uint8Array(gw*gh);let cnt=0;
    const seeds=pairs.get(key);
    const test=(x,y)=>{if(x<0||y<0||x+B>w||y+B>h||x+dx+B>w||y+dy+B>h||x+dx<0||y+dy<0)return false;
      let sad=0,m=0,m2=0;for(let yy=0;yy<B;yy++)for(let xx=0;xx<B;xx++){const a=L[(y+yy)*w+x+xx],b=L[(y+yy+dy)*w+x+xx+dx];sad+=Math.abs(a-b);m+=a;m2+=a*a}
      const sd=Math.sqrt(Math.max(0,m2/64-(m/64)**2));return sd>=minSd&&sad/64<Math.max(3,sd*(0.1+sens*0.012))};
    const stack=[];for(let i=0;i<seeds.length;i+=2){const gx=seeds[i]>>2,gy=seeds[i+1]>>2;if(!ok[gy*gw+gx]&&test(gx*4,gy*4)){ok[gy*gw+gx]=1;cnt++;stack.push(gx,gy)}}
    while(stack.length){const gy=stack.pop(),gx=stack.pop();
      for(const [ex,ey] of [[1,0],[-1,0],[0,1],[0,-1]]){const nx=gx+ex,ny=gy+ey;if(nx<0||ny<0||nx>=gw||ny>=gh||ok[ny*gw+nx])continue;if(test(nx*4,ny*4)){ok[ny*gw+nx]=1;cnt++;stack.push(nx,ny)}}}
    if(cnt<minBlocks)continue;
    /* patrones repetitivos (rejas, azulejos, texto): también coinciden al doble del desplazamiento */
    let per=0,chk=0;for(let i=0;i<ok.length;i++){if(!ok[i])continue;const x=(i%gw)*4,y=((i/gw)|0)*4;if(x+2*dx+B>w||y+2*dy+B>h||x+2*dx<0||y+2*dy<0)continue;chk++;
      let sad=0;for(let yy=0;yy<B;yy++)for(let xx=0;xx<B;xx++)sad+=Math.abs(L[(y+yy)*w+x+xx]-L[(y+yy+2*dy)*w+x+xx+2*dx]);if(sad/64<6)per++}
    /* estructuras que se repiten a lo largo de un eje (cuerdas, postes, franjas): también coinciden a la mitad y a un tercio del desplazamiento */
    const selfSim=f=>{const sx=Math.round(dx*f),sy=Math.round(dy*f);if(Math.hypot(sx,sy)<3)return 0;let m=0,c=0;
      for(let i=0;i<ok.length;i++){if(!ok[i])continue;const x=(i%gw)*4,y=((i/gw)|0)*4;if(x+sx<0||y+sy<0||x+sx+B>w||y+sy+B>h)continue;c++;
        let sad=0,mm=0,m2=0;for(let yy=0;yy<B;yy++)for(let xx=0;xx<B;xx++){const a=L[(y+yy)*w+x+xx];sad+=Math.abs(a-L[(y+yy+sy)*w+x+xx+sx]);mm+=a;m2+=a*a}
        const sd=Math.sqrt(Math.max(0,m2/64-(mm/64)**2));if(sad/64<Math.max(4,sd*0.25))m++}
      return c?m/c:0};
    const periodic=(chk>4&&per>chk*0.35)||selfSim(0.5)>0.3||selfSim(1/3)>0.3;
    let x0=1e9,y0=1e9,x1=-1,y1=-1;for(let i=0;i<ok.length;i++)if(ok[i]){const x=(i%gw)*4,y=((i/gw)|0)*4;x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x+B);y1=Math.max(y1,y+B)}
    if((x1-x0)*(y1-y0)>w*h*0.5)continue;
    if(Math.min(x1-x0,y1-y0)<12)continue;
    out.push({dx,dy,mask:ok,gw,gh,cnt,box:{x0,y0,x1,y1},periodic,area:cnt*16/(w*h)});
    if(out.length>=6)break;
  }
  return {G,list:out.sort((a,b)=>(a.periodic-b.periodic)||(b.cnt-a.cnt))};
}
function draw(src,res,showPeriodic){
  const c=document.createElement('canvas');c.width=src.width;c.height=src.height;const x=c.getContext('2d');
  x.drawImage(src,0,0);x.fillStyle='rgba(0,0,0,.45)';x.fillRect(0,0,c.width,c.height);
  const k=src.width/res.G.w,lw=Math.max(2,c.width/300);
  res.list.forEach((o,n)=>{if(o.periodic&&!showPeriodic)return;const col=COL[n%COL.length];
    x.fillStyle=col+'88';
    for(let i=0;i<o.mask.length;i++)if(o.mask[i]){const gx=(i%o.gw)*4,gy=((i/o.gw)|0)*4;
      x.fillRect(gx*k,gy*k,8*k,8*k);x.fillRect((gx+o.dx)*k,(gy+o.dy)*k,8*k,8*k)}
    const b=o.box;x.strokeStyle=col;x.lineWidth=lw;x.strokeRect(b.x0*k,b.y0*k,(b.x1-b.x0)*k,(b.y1-b.y0)*k);
    x.setLineDash([lw*3,lw*2]);x.strokeRect((b.x0+o.dx)*k,(b.y0+o.dy)*k,(b.x1-b.x0)*k,(b.y1-b.y0)*k);x.setLineDash([]);
    const ax=(b.x0+b.x1)/2*k,ay=(b.y0+b.y1)/2*k,bx=ax+o.dx*k,by=ay+o.dy*k;
    x.beginPath();x.moveTo(ax,ay);x.lineTo(bx,by);x.stroke();const an=Math.atan2(by-ay,bx-ax),hl=lw*6;
    x.beginPath();x.moveTo(bx,by);x.lineTo(bx-hl*Math.cos(an-0.4),by-hl*Math.sin(an-0.4));x.lineTo(bx-hl*Math.cos(an+0.4),by-hl*Math.sin(an+0.4));x.closePath();x.fillStyle=col;x.fill();
    const fs=Math.max(14,c.width/30);x.font=`700 ${fs}px monospace`;x.fillStyle=col;x.fillText(String(n+1),b.x0*k+lw,b.y0*k-lw*2<fs?b.y0*k+fs:b.y0*k-lw*2);
  });
  return c;
}
function crop(src,res,o,shift){
  const k=src.width/res.G.w,b=o.box,p=4;const x0=Math.max(0,(b.x0+(shift?o.dx:0)-p)*k),y0=Math.max(0,(b.y0+(shift?o.dy:0)-p)*k);
  const w=Math.min(src.width-x0,(b.x1-b.x0+2*p)*k),h=Math.min(src.height-y0,(b.y1-b.y0+2*p)*k);
  const c=document.createElement('canvas');c.width=Math.max(1,w);c.height=Math.max(1,h);c.getContext('2d').drawImage(src,x0,y0,w,h,0,0,w,h);return c;
}
let tk=0;
function run(src){S.src=src;analyze()}
function analyze(){
  const my=++tk;if(!S.src)return;
  $('#clSummary').textContent='Buscando zonas copiadas…';
  setTimeout(()=>{
    if(my!==tk)return;
    let res;try{res=detect(S.src,S.sens)}catch(e){console.warn(e);$('#clSummary').textContent='No se pudo analizar.';return}
    S.res=res;render();
  },20);
}
function render(){
  const res=S.res,src=S.src;if(!res)return;
  const real=res.list.filter(o=>!o.periodic),per=res.list.filter(o=>o.periodic);
  $('#clSummary').innerHTML=real.length?`<b class="sg-hot">${real.length} zona(s) clonada(s).</b> Cada color une la zona original (línea continua) con su copia (línea punteada); la flecha indica el desplazamiento.`:`No se encontraron zonas copiadas con esta sensibilidad.${per.length?` Se ignoraron ${per.length} coincidencia(s) de patrones repetitivos (rejas, azulejos, texto).`:''}`;
  const ov=draw(src,res,false);ov.className='cl-ov';
  const box=$('#clView');box.innerHTML='';box.appendChild(ov);
  const dl=$('#clDl');ov.toBlob(b=>{if(b){if(dl.dataset.u)URL.revokeObjectURL(dl.dataset.u);dl.dataset.u=URL.createObjectURL(b);dl.href=dl.dataset.u}});
  const k=src.width/res.G.w;
  const list=$('#clList');list.innerHTML='';
  res.list.forEach((o,n)=>{if(o.periodic)return;
    const d=document.createElement('div');d.className='fig';d.style.setProperty('--fc',COL[n%COL.length]);
    d.innerHTML=`<div class="cv pair"></div><div class="meta"><b>${n+1}. Zona clonada</b><span class="tag">${Math.round((o.box.x1-o.box.x0)*k)}×${Math.round((o.box.y1-o.box.y0)*k)} px · copiada ${Math.round(o.dx*k)} px en horizontal y ${Math.round(o.dy*k)} px en vertical · ${o.cnt} bloques</span><p class="why">Izquierda: una zona. Derecha: su copia. En una foto sin editar dos zonas con textura nunca coinciden así; es la huella del sello de clonar, el pincel corrector o "borrar objetos".</p></div>`;
    const p=d.querySelector('.pair');p.appendChild(crop(src,res,o,false));p.appendChild(crop(src,res,o,true));list.appendChild(d)});
}
function init(){
  if(!$('#clones'))return;
  $('#clSens').addEventListener('input',e=>{S.sens=+e.target.value;$('#clSensVal').textContent=S.sens;clearTimeout(S.t);S.t=setTimeout(analyze,250)});
  $('#clView').addEventListener('click',()=>$('#clView').classList.toggle('big'));
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
window.Clones={run,detect};
})();
