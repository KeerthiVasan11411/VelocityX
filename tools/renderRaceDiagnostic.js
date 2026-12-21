import { io } from "socket.io-client";
import { PROTOCOL, encodeInputs, GREEN_TICK, ONLINE_HZ } from "../src/multiplayer/authoritativeProtocol.js";
const url = "https://velocityx-0s3h.onrender.com";
const delay = ms => new Promise(r => setTimeout(r, ms));
const expected = process.env.VX_EXPECTED_DEPLOY;
let matched = false;
const deployDeadline = Date.now() + 240000;
while (Date.now() < deployDeadline) {
  try {
    const response = await fetch(url + "/health", { signal: AbortSignal.timeout(15000) });
    const health = await response.json();
    console.log("PRODUCTION HEALTH:", JSON.stringify(health));
    if (response.ok && health.deployment === expected && health.raceAssets === "prepared" && health.protocol === PROTOCOL) {
      matched = true;
      break;
    }
  } catch (error) { console.log("Waiting for deploy:", error.message); }
  await delay(5000);
}
if (!matched) throw Error("Expected production deployment not active: " + expected);
function client(name) {
  const s = io(url, { autoConnect: false, transports: ["websocket"], reconnection: false, timeout: 15000, extraHeaders: { Origin: url } });
  s.on("connect_error", error => console.log(name, "connect_error", error.message));
  s.on("disconnect", reason => console.log(name, "disconnect", reason));
  return s;
}
function until(s, event, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { s.off(event, cb); reject(Error(event + " timeout")); }, ms);
    function cb(data) { clearTimeout(timer); resolve(data); }
    s.once(event, cb);
  });
}
async function request(s,event,...args) {
  const res = await s.timeout(12000).emitWithAck(event,...args);
  console.log(event, typeof res === "object" ? JSON.stringify({ok:res.ok,error:res.error}) : res);
  if (res?.ok === false) throw Error(event + ": " + res.error);
  return res;
}
async function test(map) {
  const a = client("host"), b = client("guest"), clients = [a,b];
  const cars = ["executive-sedan","sport-sedan"];
  const begin = Date.now(), log = (...args) => console.log(map, Date.now()-begin+"ms",...args);
  const stats = clients.map(() => ({tick:-1,count:0,green:0,maxGap:0,last:0,firstPosition:null,lastPosition:null,firstGreenAt:0,lastGreenAt:0,invalid:0}));
  let abort, load, id, started = false, interval;
  try {
    const connected = clients.map(s=>until(s,"connect",20000)); clients.forEach(s=>s.connect()); await Promise.all(connected);
    const protocol = await request(a,"race:protocol"); if(protocol !== PROTOCOL) throw Error("protocol mismatch");
    const created = await request(a,"room:create",{map,car:cars[0],laps:1,weather:"day",callSign:"VX Probe A"});
    await request(b,"room:join",{map,car:cars[1],code:created.room.code,callSign:"VX Probe B"});
    for(const s of clients) await request(s,"room:ready",{ready:true});
    a.on("race:loading", d => {load=d; log("LOADING",JSON.stringify(d));});
    for(const [i,s] of clients.entries()) {
      s.on("race:abort", reason => { abort = reason; log("ABORT",i,reason); });
      s.on("race:go", d => { started=true; log("GO",i,JSON.stringify(d)); });
      s.on("race:snapshot:v7", d => {
        if(d.id!==id) return;
        const x=stats[i], now=Date.now(); if(x.last) x.maxGap=Math.max(x.maxGap,now-x.last); x.last=now;
        x.count++; x.tick=d.tick;
        if (!d.own?.p?.every(Number.isFinite)) x.invalid++;
        if(d.tick>GREEN_TICK) {
          x.green++;
          x.firstGreenAt ||= now;
          x.lastGreenAt = now;
          x.firstPosition ??= d.own.p;
          x.lastPosition = d.own.p;
        }
        if(x.count===1 || x.count%60===0) log("SNAPSHOT",i,x.count,"tick",d.tick);
      });
    }
    const preparations=clients.map(s=>until(s,"race:prepare",15000));
    await request(a,"race:start");
    const prepared=await Promise.all(preparations); id=prepared[0].id;
    for(const [i,s] of clients.entries()) await request(s,"race:loaded",{id,car:cars[i],protocol:PROTOCOL});
    interval=setInterval(()=>{ for(const [i,s] of clients.entries()) if(started) {
      const start=Math.max(1,stats[i].tick+3);
      s.volatile.emit("race:input:v7",{id,packet:encodeInputs(Array.from({length:8},(_,j)=>({tick:start+j,mask:1})))});
    }}, 33);
    const deadline=Date.now()+60000;
    while(Date.now()<deadline && !abort && clients.every(s=>s.connected) && !stats.every(x=>x.tick>GREEN_TICK+ONLINE_HZ*10)) await delay(200);
    log("RESULT",JSON.stringify({abort,load,started,stats:stats.map(x=>({...x,receivedHz:(x.green-1)*1000/Math.max(1,x.lastGreenAt-x.firstGreenAt)}))}));
    if(abort || !clients.every(s=>s.connected) || !stats.every(x=>x.tick>=GREEN_TICK+ONLINE_HZ*10 && x.green>=120 && x.invalid===0 &&
      Math.hypot(x.lastPosition[0]-x.firstPosition[0],x.lastPosition[2]-x.firstPosition[2])>0.5))
      throw Error("Live production race did not sustain ten seconds of valid running snapshots and server-side car movement");
  } finally {
    clearInterval(interval); for(const s of clients) s.disconnect();
  }
}
let errors=0;
for(const map of ["chamonix","pacific-rush"]) {
 try {await test(map);} catch(e){console.error("PROBE FAILURE",map,e.message);errors++;}
 await delay(2500);
}
process.exitCode=errors?1:0;
