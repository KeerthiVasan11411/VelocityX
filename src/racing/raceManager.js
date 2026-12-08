import * as T from 'three';
import {points, gates} from './raceRoute.js';
export function createRace(scene, track) {
 const panel=document.createElement('div'); panel.style.cssText='position:fixed;top:100px;right:16px;z-index:40;background:#101923ed;color:white;padding:12px;border-radius:10px;font:14px Orbitron Variable, sans-serif;max-width:240px';
 panel.innerHTML='<label>MODE <select><option value="free">Free Roam</option><option value="race">Grand Circuit</option></select></label><div data-hud hidden style="white-space:pre-line;margin-top:10px"></div>';
 document.body.append(panel); const mode=panel.querySelector('select'), hud=panel.querySelector('[data-hud]');
 const group=new T.Group();scene.add(group);group.visible=false;
 const material=new T.MeshBasicMaterial({color:0x55e6ff});const finishMat=[new T.MeshBasicMaterial({color:0xffffff}),new T.MeshBasicMaterial({color:0x171717})];
 const vec=a=>new T.Vector3(...a);const gs=gates.map(g=>({...g,p:vec(g.p),f:vec(g.f),n:new T.Vector3(-g.f[2],0,g.f[0])}));
 const start=gs[0];
 // VX_SINGLE_ORIGINAL_FINISH: original GLB checkered strip.
 start.p.set(46.3145,36.38,389.6796);
 start.f.set(-0.9511,0,-0.3089).normalize();
 start.n.set(-start.f.z,0,start.f.x);
 start.lo=-14.9;start.hi=14.9;
 const spawn={p:new T.Vector3(53.9233,35.8592,392.1508),tangent:start.f.clone(),normal:start.n.clone()};
 let online=null; const originalFrame=track.getFrame;let state='idle',next=1,lap=1,clock=0,count=3,previous=null,lapStart=0,best=Infinity,wrong=0,off=0,invalid=false,started=false,refresh=0;
 const grid=Array.from({length:8},(_,i)=>({p:start.p.clone().addScaledVector(start.f,-8-Math.floor(i/2)*8).addScaledVector(start.n,i%2?2:-2),tangent:start.f.clone()}));
 const marker=new T.Group();group.add(marker);
 for(const side of [-1,1]){const pole=new T.Mesh(new T.BoxGeometry(.25,5,.25),material);pole.position.set(side,2.5,0);marker.add(pole);}
 const beam=new T.Mesh(new T.BoxGeometry(1,.3,.3),material);beam.position.y=5;marker.add(beam);

 // Original map supplies the only visible finish marking.
 function showGate(){marker.visible=next!==0;const g=gs[next];marker.position.copy(g.p);marker.rotation.y=Math.atan2(g.n.x,g.n.z)-Math.PI/2;marker.children[0].position.x=g.lo;marker.children[1].position.x=g.hi;beam.position.x=(g.lo+g.hi)/2;beam.scale.x=g.hi-g.lo;}
 const fmt=s=>Number.isFinite(s)?`${Math.floor(s/60)}:${(s%60).toFixed(2).padStart(5,'0')}`:'--';
 function display(p) {
     hud.hidden = state === 'idle';

     if (state === 'idle') return;

     const g = gs[next];

     if (state === 'countdown') {
         hud.innerHTML = `<div class="vx-race-lap">STARTING IN</div>
             <div class="vx-race-time">${Number.isFinite(count)
                 ? Math.max(1, Math.ceil(count))
                 : "LOADING"}</div>`;
         return;
     }

     if (state === 'finished') {
         hud.innerHTML = `<div class="vx-race-lap">FINISHED</div>
             <div class="vx-race-time">${fmt(clock)}</div>
             <div class="vx-race-best">BEST ${fmt(best)}</div>
             <div class="vx-race-checkpoint">PRESS R TO RACE AGAIN</div>`;
         return;
     }

     const distance = p
         ? Math.round(p.distanceTo(g.p)) + ' m'
         : '--';

     const checkpoint = next === 0
         ? 'FINISH LINE'
         : 'CP ' + String(next).padStart(2, '0') + '/24';

     const progress = next === 0
         ? 100
         : Math.min(100, Math.max(0, (next - 1) / 24 * 100));

     const warning = invalid
         ? 'OFF ROUTE / INVALID LAP'
         : wrong > 1
             ? 'WRONG WAY'
             : '';

     if (!hud.querySelector('.vx-race-time') ||
         !hud.querySelector('.vx-race-progress')) {

         hud.innerHTML = `
             <div class="vx-race-lap"></div>
             <div class="vx-race-time"></div>
             <div class="vx-race-checkpoint"></div>
             <div class="vx-race-progress"><span></span></div>
             <div class="vx-race-best"></div>
             <div class="vx-race-warning" hidden></div>
         `;
     }

     const set = (selector, value) => {
         const el = hud.querySelector(selector);
         if (el.textContent !== value) el.textContent = value;
     };

     set('.vx-race-lap',
         'LAP ' + String(lap).padStart(2, '0') +
         '/' + String(online?.laps ?? 3).padStart(2, '0'));

     set('.vx-race-time', fmt(clock));
     set('.vx-race-checkpoint', checkpoint + ' / ' + distance);
     set('.vx-race-best', 'BEST ' + fmt(best));
     set('.vx-race-warning', warning);

     hud.querySelector('.vx-race-progress span').style.width =
         progress + '%';

     hud.querySelector('.vx-race-warning').hidden = !warning;
 }
 const origin=points.reduce((best,p,i)=>Math.hypot(p[0]-start.p.x,p[1]-start.p.y,p[2]-start.p.z)<Math.hypot(points[best][0]-start.p.x,points[best][1]-start.p.y,points[best][2]-start.p.z)?i:best,0);
 const arc=[0];for(let i=1;i<=points.length;i++){const a=points[(origin+i-1)%points.length],b=points[(origin+i)%points.length];arc.push(arc[i-1]+Math.hypot(...a.map((x,j)=>x-b[j])));}
 const length=arc.at(-1);const boundaries=gs.map((g,j)=>j===0?0:arc[(points.reduce((best,p,i)=>g.p.distanceToSquared(vec(p))<g.p.distanceToSquared(vec(points[best]))?i:best,0)-origin+points.length)%points.length]);
 let lastLap=null,progress=0,attempt=0;
 function measure(near){if(!started){progress=0;return;}if(near.index<0||near.distance>28)return;const lo=boundaries[next===0?gs.length-1:next-1],hi=next===0?length:boundaries[next];let x=arc[(near.index-origin+points.length)%points.length];if(next===1&&x>length-50)x=0;if(next===0&&x<50)x=length;progress=Math.max(lo,Math.min(hi-.01,x))/length;}
 let audioCount=null; function reset(){audioCount=null;lastLap=null;progress=0;attempt=0;if(mode.value!=='race'){stop();return;}state='countdown';mode.disabled=true;group.visible=true;next=1;lap=1;clock=0;count=3;previous=null;lapStart=0;best=Infinity;wrong=off=0;invalid=false;started=false;refresh=0;showGate();display();}
 function stop(){state='idle';mode.disabled=false;group.visible=false;hud.hidden=true;previous=null;}
 track.getFrame=(...args)=>online?online.frame:mode.value==='race'?spawn:originalFrame(...args);
 function prepare(slot,laps){const frame={...grid[slot],p:grid[slot].p.clone(),normal:start.n.clone()};let best=Infinity;for(const [a,b,c] of track.roadTriangles){const den=(b.z-c.z)*(a.x-c.x)+(c.x-b.x)*(a.z-c.z);if(Math.abs(den)<1e-9)continue;const u=((b.z-c.z)*(frame.p.x-c.x)+(c.x-b.x)*(frame.p.z-c.z))/den;const v=((c.z-a.z)*(frame.p.x-c.x)+(a.x-c.x)*(frame.p.z-c.z))/den;if(u>=-1e-6&&v>=-1e-6&&u+v<=1.000001){const y=u*a.y+v*b.y+(1-u-v)*c.y;const d=Math.abs(y-start.p.y);if(d<best){best=d;frame.p.y=y;}}}if(!Number.isFinite(best))throw Error('Grid road missing');online={frame,laps,startAt:Infinity};mode.value='race';reset();}
 function launch(at){if(online)online.startAt=at;}
 function endOnline(){online=null;stop();mode.value='free';}

 // Spatial index for the smoothed centerline. No forced vehicle motion.
 const cells=new Map(),cell=40;for(let i=0;i<points.length;i++){const p=points[i],key=Math.floor(p[0]/cell)+','+Math.floor(p[2]/cell);if(!cells.has(key))cells.set(key,[]);cells.get(key).push(i);}
 function nearest(p){let best=Infinity,index=-1;const x=Math.floor(p.x/cell),z=Math.floor(p.z/cell);for(let dx=-1;dx<=1;dx++)for(let dz=-1;dz<=1;dz++)for(const i of cells.get((x+dx)+','+(z+dz))||[]){const q=points[i],d=(p.x-q[0])**2+(p.z-q[2])**2+(p.y-q[1])**2;if(d<best){best=d;index=i;}}return {distance:Math.sqrt(best),index};}
 function crossed(a,b,g){const da=a.clone().sub(g.p).dot(g.f),db=b.clone().sub(g.p).dot(g.f);if(!(da<0&&db>=0))return false;const p=a.clone().lerp(b,-da/(db-da)).sub(g.p);const lateral=p.dot(g.n);return lateral>=g.lo-1&&lateral<=g.hi+1&&Math.abs(p.y)<6;}
 function tick(dt,pos,velocity){if(state==='idle'||state==='finished')return;const p=new T.Vector3(pos.x,pos.y,pos.z);if(state==='countdown'){count=online?(online.startAt-Date.now())/1000:count-dt;previous=p;const audioStep=Math.max(0,Math.ceil(count));if(Number.isFinite(audioStep)&&audioStep<=3&&audioStep!==audioCount){audioCount=audioStep;window.dispatchEvent(new CustomEvent('vx:countdown-audio',{detail:audioStep}));}if(count<=0){state='running';display(p);}else if(Math.ceil(count+dt)!==Math.ceil(count))display(p);return;}
 clock=online?Math.max(0,(Date.now()-online.startAt)/1000):clock+dt;const near=nearest(p);off=near.distance>28?off+dt:0;if(off>1)invalid=true;
 if(near.index>=0){const i=near.index,q=points[(i+2)%points.length],r=points[(i+points.length-2)%points.length];wrong=(velocity.x*(q[0]-r[0])+velocity.z*(q[2]-r[2]) < -15)?wrong+dt:0;}
 if(previous){if(previous.distanceTo(p)>12){invalid=true;}else if(!started){if(crossed(previous,p,start)){started=true;lapStart=clock;}}else if(crossed(previous,p,gs[next])){if(next===0){attempt++;if(!invalid){lastLap=clock-lapStart;best=Math.min(best,clock-lapStart);if(lap===(online?.laps??3)){state='finished';group.visible=false;}else lap++;}lapStart=clock;invalid=false;next=1;}else next=(next+1)%gs.length;showGate();}}
 measure(near);previous=p;refresh+=dt;if(refresh>.1||state==='finished'){refresh=0;display(p);}}
 function recoveryToken(p){if(state==='idle')return null;if(state==='finished')return false;if(state==='running'&&(invalid||nearest(p).distance>20))return false;return {lap,next,started,invalid};}
 function onRecovery(pos,token){if(state!=='running')return;previous=new T.Vector3(pos.x,pos.y,pos.z);off=0;wrong=0;display(previous);}
 return {get circuitLength(){return length;},get standings(){return {lap,next,progress,attempt,started,invalid,wrong:wrong>1,lastLap,best:Number.isFinite(best)?best:null,clock,finished:state==='finished'};},reset,stop,tick,grid,recoveryToken,onRecovery,prepare,launch,endOnline,get online(){return !!online;},get finished(){return state==='finished';},get locked(){return state==='countdown';},get racing(){return state!=='idle';}};
}
