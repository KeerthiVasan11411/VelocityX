// VelocityX procedural audio; no external assets.
const profiles={
 "executive-sedan":[6,750,6500,240,.65],
 "sport-sedan":[4,850,7400,260,.9],
 "luxury-limousine":[8,650,5500,220,.45],
 "boxy-off-roader":[6,650,4500,180,.85],
 "muscle-coupe":[8,700,6200,280,1],
 "retro-city-car":[4,900,5200,150,.65],
 "electric-fastback":[0,0,12000,250,.55],
 "mid-engine-supercar":[10,1000,9000,320,1],
 "rear-engine-sports-coupe":[6,850,8000,300,.95]
};
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
export function createAudioEngine(){
 let ctx,master,engines,effects,noise,local,failed=false,enabled=false;
 const peers=new Map(), volumes={master:.65,engine:.8,effects:.65};
 try{const saved=JSON.parse(localStorage.getItem("vx-audio")||"{}");for(const k in volumes)if(Number.isFinite(saved[k]))volumes[k]=clamp(saved[k]);}catch{}
 function smooth(p,v,t=.06){p.setTargetAtTime(v,ctx.currentTime,t);}
 function gain(v=0){const g=ctx.createGain();g.gain.value=v;return g;}
 function filter(type,f,q=.7){const n=ctx.createBiquadFilter();n.type=type;n.frequency.value=f;n.Q.value=q;return n;}
 function loop(){const n=ctx.createBufferSource();n.buffer=noise;n.loop=true;n.start();return n;}
 function init(){
  if(ctx||failed)return;
  try{
   const AC=window.AudioContext||window.webkitAudioContext;if(!AC){failed=true;return;}
   ctx=new AC();master=gain(volumes.master);engines=gain(volumes.engine);effects=gain(volumes.effects);
   const limiter=ctx.createDynamicsCompressor();limiter.threshold.value=-12;limiter.ratio.value=8;
   engines.connect(master);effects.connect(master);master.connect(limiter);limiter.connect(ctx.destination);
   noise=ctx.createBuffer(1,ctx.sampleRate*2,ctx.sampleRate);
   const a=noise.getChannelData(0);for(let i=0;i<a.length;i++)a[i]=Math.random()*2-1;
  }catch(e){failed=true;console.warn("VelocityX audio unavailable",e);}
 }
 function unlock(){init();if(ctx&&!failed&&ctx.state!=="running")ctx.resume().catch(()=>{});}
 window.addEventListener("pointerdown",unlock,{passive:true});window.addEventListener("keydown",unlock);
 document.addEventListener("visibilitychange",()=>{if(ctx&&!failed)smooth(master.gain,document.hidden?0:volumes.master);});
 function voice(id,remote=false){
  const p=profiles[id]||profiles["executive-sedan"],out=gain(),tone=filter("lowpass",1200),pan=ctx.createStereoPanner();
  tone.connect(out);out.connect(pan);pan.connect(engines);
  const osc=[], harmonics=[1,.5,2,3];
  for(let i=0;i<4;i++){
   const o=ctx.createOscillator(),g=gain([.46,.23,.19,.12][i]);
   o.type=i===0?"triangle":i===1?"sine":"sine";o.connect(g);g.connect(tone);o.start();osc.push(o);
  }
  const rumble=loop(),rf=filter("bandpass",170,1.1),rg=gain();rumble.connect(rf);rf.connect(rg);rg.connect(tone);
  return {id,p,out,tone,pan,osc,harmonics,rumble,rf,rg,remote,rpm:p[1],gear:0,shift:0,running:false};
 }
 function dispose(v){if(!v)return;for(const o of [...v.osc,v.rumble]){try{o.stop();o.disconnect();}catch{}}v.out.disconnect();v.pan.disconnect();v.tone.disconnect();v.rf.disconnect();v.rg.disconnect();}
 function burst(freq,amount,duration,type="bandpass"){
  if(!ctx||!enabled||amount<=0)return;
  const o=ctx.createBufferSource();o.buffer=noise;const f=filter(type,freq,.8),g=gain();o.connect(f);f.connect(g);g.connect(effects);
  const t=ctx.currentTime;g.gain.setValueAtTime(amount,t);g.gain.exponentialRampToValueAtTime(.0001,t+duration);o.start();o.stop(t+duration);o.onended=()=>{o.disconnect();f.disconnect();g.disconnect();};
 }
 function sweep(from,to,amount,duration,delay=0,type="triangle"){
  if(!ctx||!enabled)return;
  const o=ctx.createOscillator(),g=gain(),t=ctx.currentTime+delay;
  o.type=type;o.frequency.setValueAtTime(from,t);
  o.frequency.exponentialRampToValueAtTime(to,t+duration);
  g.gain.setValueAtTime(.0001,t);g.gain.linearRampToValueAtTime(amount,t+.025);
  g.gain.exponentialRampToValueAtTime(.0001,t+duration);
  o.connect(g);g.connect(effects);o.start(t);o.stop(t+duration);
  o.onended=()=>{o.disconnect();g.disconnect();};
 }
 function ignition(v,running){
  if(!v.p[0]){sweep(running?350:750,running?950:180,.19,.55);return;}
  if(running){
   sweep(48,95,.25,.48,0,"sawtooth");
   sweep(75,Math.max(40,v.p[1]*v.p[0]/120),.22,.65,.25);
   burst(650,.22,.48);
  }else{
   sweep(Math.max(45,v.rpm*v.p[0]/120),24,.28,.65);
   burst(260,.15,.45,"lowpass");
  }
 }
 function drive(v,s,dt,atten=1,pan=0){
  const [c,idle,max,top,character]=v.p, speed=Math.max(0,s.speed||0),load=s.throttle?1:0;
  const running=!!s.running, gear=c?Math.min(6,Math.floor(speed/(top/6))):0;
  const fraction=c?clamp((speed-gear*top/6)/(top/6)):clamp(speed/top);
  let target=c?idle+(max-idle)*clamp(.16+fraction*.72+load*.12):300+speed*22+load*180;
  if(c&&speed<3)target=idle+load*max*.28;
  if(gear!==v.gear&&v.running&&running&&c){v.shift=.16;if(!v.remote)burst(650,.045,.12);}
  v.gear=gear;v.shift=Math.max(0,v.shift-dt);
  if(!v.remote&&running!==v.running)ignition(v,running);
  v.running=running;
  v.rpm+=(target-v.rpm)*(1-Math.exp(-dt*8));
  const hz=c?Math.max(25,v.rpm*c/120):Math.max(80,v.rpm*.55);
  for(let i=0;i<4;i++)smooth(v.osc[i].frequency,Math.min(9000,hz*v.harmonics[i]),.045);
  smooth(v.tone.frequency,(s.interior?850:1800)+load*1600+fraction*900);
  smooth(v.rf.frequency,c?Math.min(900,hz*1.4):850);
  smooth(v.rg.gain,c?.12+load*.12:.015);
  smooth(v.pan.pan,clamp(pan,-1,1));
  smooth(v.out.gain,running?atten*character*(c?.09:.045)*(1+load*.9)*(v.shift>0?.45:1)*(s.interior?.8:1):0);
 }
 let road,wind,skid,brakes,previous=null,impactAt=-Infinity,elapsed=0,lastImpact=0;
 function layer(type,f){const o=loop(),b=filter(type,f),g=gain();o.connect(b);b.connect(g);g.connect(effects);return {o,b,g};}
 function update(dt,s,remoteStates=[],listener){
  if(!ctx||failed||ctx.state!=="running")return;
  elapsed+=dt;if(elapsed<.033)return;dt=Math.min(elapsed,.15);elapsed=0;
  enabled=!!s&&!document.hidden;
  if(!road){road=layer("lowpass",550);wind=layer("lowpass",1100);skid=layer("bandpass",1900);brakes=layer("bandpass",2400);}
  if(!s){if(local){dispose(local);local=null;}for(const v of peers.values())dispose(v);peers.clear();for(const l of [road,wind,skid,brakes])smooth(l.g.gain,0);previous=null;return;}
  if(!local||local.id!==s.id){dispose(local);local=voice(s.id);previous=null;}
  drive(local,s,dt);
  const speed=s.speed/3.6,inside=s.interior?.55:1;
  smooth(road.g.gain,clamp(speed/65)*.12*inside*(s.grounded?1:0));
  smooth(wind.g.gain,clamp(speed/75)**2*.19*inside);
  smooth(skid.g.gain,clamp(s.slip)*.19*inside);
  smooth(brakes.g.gain,s.grounded?clamp(s.brake||0)*clamp(speed/8)*.34*inside:0,.025);
  smooth(brakes.b.frequency,1300+clamp(speed/40)*2200);
  const hit=s.impact;
  if(hit&&hit.serial!==lastImpact&&performance.now()-hit.time<250){
   lastImpact=hit.serial;
   if(performance.now()-impactAt>180){
    const level=clamp(hit.strength/7,.22,1);
    burst(hit.peer?380:220,.65*level,.32,"lowpass");
    burst(1700,.28*level,.16);
    sweep(110,38,.35*level,.23);
    impactAt=performance.now();
   }
  }
  previous=s;
  const seen=new Set();
  for(const r of remoteStates){
   if(!listener)continue;
   const delta=r.position.map((x,i)=>x-listener.position[i]),distance=Math.hypot(...delta);
   if(distance>110)continue;
   seen.add(r.key);let v=peers.get(r.key);
   if(!v||v.id!==r.id){dispose(v);v=voice(r.id,true);peers.set(r.key,v);}
   const pan=distance>0?delta.reduce((sum,x,i)=>sum+x*listener.right[i],0)/distance:0;
   drive(v,r,dt,1/(1+(distance/9)**2),pan);
  }
  for(const [key,v] of peers)if(!seen.has(key)){dispose(v);peers.delete(key);}
 }
 function setVolume(k,v){if(!(k in volumes))return;volumes[k]=clamp(Number(v)||0);try{localStorage.setItem("vx-audio",JSON.stringify(volumes));}catch{}if(ctx&&!failed)smooth(({master,engine:engines,effects})[k].gain,volumes[k]);}
 return {update,volumes,setVolume};
}
