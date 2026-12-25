import assert from "node:assert/strict";
import { pingIndicator } from "../src/ui/pingIndicator.js";
import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { ClientPrediction } from "../src/multiplayer/clientPrediction.js";
import { GREEN_TICK, ONLINE_HZ, ONLINE_DT, SNAPSHOT_INTERVAL, TICK_MS, decodeInputs, InputQueue } from "../src/multiplayer/authoritativeProtocol.js";
import { captureBody, restoreBody } from "../src/physics/networkState.js";
import { createVehicleChassis } from "../src/physics/vehicleChassis.js";
import { PeerContacts } from "../src/physics/peerContacts.js";
import { sampleContactPose, receiveSnapshot, sampleSnapshot } from "../src/multiplayer/networkSync.js";
import { AuthoritativeRace } from "../server/simulation/authoritativeRace.js";
import { loadRaceAssets, verifyPreparedManifest } from "../server/simulation/preparedAssets.js";

assert.equal(pingIndicator(null).quality, "unknown");
assert.equal(pingIndicator(25).text, "PING 25 ms");
assert.equal(pingIndicator(60).quality, "good");
assert.equal(pingIndicator(61).quality, "fair");
assert.equal(pingIndicator(121).quality, "poor");
await RAPIER.init();
const v = (x, y, z) => new THREE.Vector3(x, y, z);
function flat() {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = ONLINE_DT;
    const floor = world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 1, 2000).setTranslation(0, 34.86, 0).setFriction(1.2));
    const a = v(-2000, 35.86, -2000), b = v(2000, 35.86, -2000), c = v(2000, 35.86, 2000), d = v(-2000, 35.86, 2000);
    return { physics: { RAPIER, world, roadColliders: new Set([floor.handle]) },
        track: { roadTriangles: [[a,b,c],[a,c,d]], samples: [{p:v(46,35.86,389)}],
            getFrame: () => ({ p:v(46,35.86,389), tangent:v(0,0,1), normal:v(1,0,0) }), minY:35.86, limit:2000 } };
}
function fixtureCar() {
    const hull = [];
    for (const x of [-0.9, 0.9]) for (const y of [0.3, 1.3]) for (const z of [-2, 2]) hull.push(x, y, z);
    return { config: { id: "sport-sedan" }, size: v(1.8, 1.4, 4),
        collisionHull: Float32Array.from(hull), wheels: [[-.8,.35,1.4],[.8,.35,1.4],[-.8,.35,-1.4],[.8,.35,-1.4]].map(p => ({position:v(...p), radius:.35})) };
}
const drivers = [
    { id:"local", callSign:"Local", slot:0, car:"sport-sedan" },
    { id:"remote", callSign:"Remote", slot:1, car:"executive-sedan" },
];
const fixture = fixtureCar();
const cars = new Map(drivers.map(p => [p.car, {...fixture, config:{id:p.car}}]));
const verified = process.argv.includes("--real") ? await verifyPreparedManifest() : null;
const load = async (map) => map === "flat" ? {...flat(), cars} : loadRaceAssets(map, drivers, undefined, verified);

// High-angle drift steering regression: broadside velocity must not end the
// drift session or leave the front wheels following stale drift direction.
{
    const { physics } = flat();
    const chassis = createVehicleChassis(physics, fixture);
    const dynamics = chassis.dynamics;
    chassis.body.setTranslation({ x: 0, y: 36, z: 0 }, true);
    chassis.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    chassis.body.setLinvel({ x: 40, y: 0, z: 0 }, true); // high-speed broadside slide
    dynamics.state.supportCount = 4;
    dynamics.state.supportX = 0;
    dynamics.state.supportY = 1;
    dynamics.state.supportZ = 0;
    dynamics.state.driftActive = true;
    dynamics.state.driftBlend = 1;
    dynamics.state.driftSide = -1; // left input is countersteering
    dynamics.state.driftDirection = -1;
    dynamics.beforeStep({ accelerate: true, left: true, handbrake: true }, false);
    assert.equal(dynamics.state.driftActive, true, "broadside speed must not prematurely terminate drift");
    assert.ok(dynamics.state.steering > 0.2, "countersteer must immediately command the left front-wheel direction");

    // Even after the session flag transitions off, measured physical slip
    // must retain driver-priority steering while the car is still sliding.
    dynamics.state.driftActive = false;
    dynamics.state.driftBlend = 0;
    dynamics.state.driftSide = 0;
    dynamics.state.driftDirection = 0;
    dynamics.beforeStep({ accelerate: true, right: true }, false);
    assert.ok(dynamics.state.steering < -0.2, "measured slide must keep right steering responsive after session transition");
    physics.world.free();
    console.log("HIGH-SPEED DRIFT COUNTERSTEER PASS");
}


async function independent(map, rtt, stalled = 0, independentPump = false) {
    const server = await load(map), local = await load(map);
    const auth = new AuthoritativeRace({...server, players:drivers, laps:5});
    const opponent = auth.drivers.get("remote");
    const remoteOriginal = opponent.body.translation();
    // The opposing driver has an independent input stream. Place it clear
    // of the local driver's lane to isolate the input/reconciliation test.
    opponent.body.setTranslation({x:remoteOriginal.x+30,y:remoteOriginal.y,z:remoteOriginal.z}, true);
    // Production driving.start(true) sets the online timestep BEFORE
    // constructing dynamics. Prepared real-map worlds default to 120 Hz.
    // A 120 Hz predicting client vs a 60 Hz authority is not this protocol.
    local.physics.world.timestep = ONLINE_DT;
    const chassis = createVehicleChassis(local.physics, local.cars.get("sport-sedan"));
    assert.ok(Math.abs(local.physics.world.timestep - server.physics.world.timestep) < 1e-8);
    const queue = new RAPIER.EventQueue(true);
    const initial = captureBody(auth.drivers.get("local"), 0);
    let generation = 0, now = 0, sent = 0, delivered = 0, nextFrame = 0, priorSteer = 0, steerStarted = null;
    const messages = [], errors = [], inputDelay = [], inputQueue = new InputQueue();
    const adapter = {
        capture: () => captureBody(chassis, generation),
        restore: state => { generation = state.generation; restoreBody({...chassis,world:local.physics.world},state); },
        step: (input, locked) => {
            chassis.dynamics.beforeStep(input, locked);
            local.physics.world.step(queue);
            queue.drainContactForceEvents(event => {
                const h = chassis.collider.handle;
                if (event.collider1() !== h && event.collider2() !== h) return;
                const strength = event.totalForceMagnitude() * ONLINE_DT / chassis.body.mass();
                if (Math.abs(event.maxForceDirection().y) < .5 && strength >= 1.1) chassis.dynamics.wallHit();
            });
            chassis.dynamics.afterStep(locked);
        },
        progress: () => {},
        correctVisual: () => {},
    };
    adapter.restore(initial);
    const prediction = new ClientPrediction({
        epoch:0, clock:()=>now, rtt:()=>rtt,
        send: packet => {
            sent++;
            if (sent % 13) messages.push({due:now+rtt/2+(sent%7-3)*3, commands:decodeInputs(packet)});
        },
        adapter,
    });
    // Replay real controls over physical worlds, including imperfect timing,
    // 80/160ms RTT, input loss, snapshot loss and different driver commands.
    let snapshotCount = 0, tick = 0, starvation = 0;
    try {
        for (now=0; now< (GREEN_TICK/ONLINE_HZ+12)*1000; now+=1) {
            for (let i=messages.length-1; i>=0; i--) {
                const m=messages[i];
                if (m.due>now) continue;
                messages.splice(i,1);
                if (m.commands) inputQueue.accept(m.commands, tick);
                else {
                    prediction.receive(m.snapshot);
                    delivered++;
                }
            }
            const expected=Math.floor(now/TICK_MS+1e-7);
            while (tick<expected) {
                tick++;
                const mask=inputQueue.consume(tick);
                if (independentPump && tick > GREEN_TICK+60 && tick < GREEN_TICK+360 && !mask.accelerate) starvation++;
                const cmd = Number(mask.accelerate) + 2*Number(mask.brake) + 4*Number(mask.left) + 8*Number(mask.right) + 16*Number(mask.handbrake);
                auth.accept("local",[{tick,mask:cmd}]);
                auth.accept("remote",[{tick,mask:tick%180<90?2:1}]);
                auth.step(tick);
                if (tick%SNAPSHOT_INTERVAL===0 && ++snapshotCount%11!==0) {
                    const snapshot=auth.snapshot(0), own=snapshot.drivers.find(d=>d.id==="local");
                    messages.push({due:now+rtt/2+(snapshotCount%5-2)*4,snapshot:{tick,own:own.state,progress:own.progress,impact:own.impact}});
                }
            }
            const elapsed=now-GREEN_TICK*TICK_MS;
            // Gentle steering pulses; different than the opponent's control pattern.
            const left=elapsed>=1500 && elapsed<1800 || elapsed>=4500 && elapsed<4800;
            const right=elapsed>=2400 && elapsed<2700 || elapsed>=5300 && elapsed<5600;
            const input={accelerate:elapsed<7000,left,right,brake:elapsed>=9000};
            if (independentPump && now%16===0) prediction.pump(input);
            if (now+0.01<nextFrame) continue;
            // Simulate slow frames while the input timer and server continue.
            nextFrame+=stalled && now>5500 && now<8500 ? stalled : independentPump ? 25 : 1000/60;
            if (left && steerStarted===null && inputDelay.length===0) { steerStarted=now; priorSteer=chassis.dynamics.state.steering; }
            prediction.advance(input);
            if (steerStarted!==null && Math.abs(chassis.dynamics.state.steering-priorSteer)>0.001) {
                inputDelay.push(now-steerStarted); steerStarted=null;
            }
            if (prediction.lastError && elapsed>400) errors.push(prediction.lastError.position);
        }
        errors.sort((a,b)=>a-b);
        const p95=errors[Math.floor(errors.length*.95)] ?? 0;
        assert.ok(inputDelay.length===1 && inputDelay[0]<=40, "local steering must respond within two/three frames: "+JSON.stringify(inputDelay));
        assert.ok(delivered>200 && sent>400, "real inputs/snapshots flowed");
        assert.equal(starvation,0,"control stream must survive slow frames");
        assert.ok(prediction.maxFrameSteps<=32,"bounded physics work");
        console.log("GAMEPLAY PREDICTION METRICS", JSON.stringify({map,rtt,stalled,inputResponseMs:inputDelay[0],positionP95M:+p95.toFixed(3),starvation,maxFrameSteps:prediction.maxFrameSteps,corrections:prediction.corrections,hardResyncs:prediction.hardResyncs,maxVisualCorrectionM:+prediction.maxVisualCorrection.toFixed(3),delivered}));
        const positionBudget = map === "chamonix" ? 0.85 : map === "pacific-rush" ? 0.60 : 1.0;
        assert.ok(p95<positionBudget, "same-tick Rapier position error p95: "+p95);
        assert.ok(prediction.hardResyncs<=10, "excessive hard resyncs: "+prediction.hardResyncs);
        const correctionBudget = map === "chamonix" ? 249 : map === "pacific-rush" ? 164 : delivered * .45;
        assert.ok(prediction.corrections < correctionBudget, "reconciliation storm: "+prediction.corrections+"/"+delivered);
        console.log("GAMEPLAY PREDICTION PASS", map, rtt, stalled);
    } finally { queue.free(); auth.dispose(); local.physics.world.free(); }
}
await independent("flat",80);
await independent("flat",160);
await independent("flat",160,100);
await independent("flat",160,250);
await independent("flat",250,25,true);
await independent("flat",310,100,true);
await independent("flat",350,250,true);
if (verified) {
    await independent("chamonix",120);
    await independent("pacific-rush",120);
    await independent("chamonix",310,25,true);
    await independent("pacific-rush",310,25,true);
}

// A restored vehicle must read the historical suspension-support state,
// even when its Rapier controller still holds newer raycast results.
{
    const { physics }=flat();
    const chassis=createVehicleChassis(physics,fixture);
    const initial=captureBody(chassis,0);
    chassis.body.setTranslation({x:0,y:36,z:0},true);
    for(let tick=0;tick<20;tick++){
        chassis.dynamics.beforeStep({},true);physics.world.step();chassis.dynamics.afterStep(true);
    }
    assert.ok(chassis.dynamics.state.supportCount>=2,"support recorded during countdown");
    const supported=captureBody(chassis,0);
    restoreBody({...chassis,world:physics.world},initial);
    assert.equal(chassis.dynamics.state.supportCount,initial.dynamics.supportCount);
    restoreBody({...chassis,world:physics.world},supported);
    assert.equal(chassis.dynamics.state.supportCount,supported.dynamics.supportCount);
    assert.deepEqual(captureBody(chassis,0).dynamics,supported.dynamics);
    physics.world.free();
    console.log("ROLLBACK SUSPENSION SUPPORT PASS");
}

const { physics }=flat();
const chassis=createVehicleChassis(physics,fixture);
const contacts=new PeerContacts(physics,chassis.collider);
chassis.body.setTranslation({x:0,y:36,z:0},true);
chassis.body.setRotation({x:0,y:0,z:0,w:1},true);
chassis.body.setLinvel({x:0,y:0,z:20},true);
physics.world.propagateModifiedBodyPositionsToColliders();
contacts.add("peer",fixture);
const fixed = { p:[0,36,8],q:[0,0,0,1],v:[0,0,0],generation:0,spin:[0,0,0,0],steer:0 };
let farthest=-Infinity, minGap=Infinity, maxPeerTravel=0;
for(let tick=1;tick<=ONLINE_HZ;tick++){
    contacts.step(tick,chassis.body.translation(),()=>fixed);
    chassis.dynamics.beforeStep({},false);
    physics.world.step();chassis.dynamics.afterStep(false);
    contacts.afterStep();
    const local=chassis.body.translation(), opponent=contacts.peers.get("peer").body.translation();
    farthest=Math.max(farthest,local.z);
    minGap=Math.min(minGap,opponent.z-local.z);
    maxPeerTravel=Math.max(maxPeerTravel,opponent.z-8);
}
assert.ok(minGap>3.7,"local chassis cannot drive through a moving finite-mass peer: "+minGap);
assert.ok(maxPeerTravel>.15,"opponent must receive impact momentum: "+maxPeerTravel);
const peerState=contacts.peers.get("peer").current;
const displayed=contacts.visual("peer",1,chassis.body.translation(),{...fixed,p:[0,36,2]});
assert.ok(Math.abs(displayed.p[2]-peerState.p[2])<.001,"contact visual matches physical hull");
const corrected=contacts.visual("peer",1,chassis.body.translation(),fixed,v(.35,0,.4),new THREE.Quaternion());
assert.ok(Math.abs(corrected.p[2]-peerState.p[2]-.4)<.001,"shared correction preserves relative world separation");
contacts.step(ONLINE_HZ+1,chassis.body.translation(),()=>null);
assert.equal(contacts.peers.get("peer").active,false,"stale peer collider removed");
assert.equal(contacts.visual("peer",1,chassis.body.translation(),fixed),null,"stale car cannot remain a visible ghost");
// Force both hulls into exactly the same location on snapshot rebase.
const before=chassis.body.translation();
const overlapped={...fixed,p:[before.x,before.y,before.z]};
contacts.rebase();
contacts.step(ONLINE_HZ+2,before,()=>overlapped);
const reactivated=contacts.peers.get("peer");
assert.ok(reactivated.active,"overlapping fresh peer must recover a solid hull");
assert.ok(Math.abs(reactivated.body.translation().y-before.y)<.01,"rebase must not launch opponent vertically");
const rebasedContact=chassis.collider.contactShape(reactivated.collider.shape,reactivated.body.translation(),reactivated.body.rotation(),0);
assert.ok(!rebasedContact || rebasedContact.distance>=-.08,"rebase must resolve overlap before enabling the peer collider");
assert.deepEqual(chassis.body.translation(),before,"rebase must not move local driver");
// Exercise post-solver recovery independently: only the remote proxy may be
// projected out of a residual overlap, and the local chassis stays untouched.
reactivated.body.setTranslation(before,true);
contacts.afterStep();
const projectedContact=chassis.collider.contactShape(
    reactivated.collider.shape,reactivated.body.translation(),reactivated.body.rotation(),0
);
assert.ok(!projectedContact || projectedContact.distance>=-.08,
    "post-step contact recovery must separate the remote proxy");
assert.deepEqual(chassis.body.translation(),before,"post-step recovery must not move local driver");
contacts.clear();
assert.equal(contacts.peers.size,0);
physics.world.free();
const peer={buffer:[],delay:30,jitter:0,lastSeq:-1};
for(let seq=0;seq<10;seq++)receiveSnapshot(peer,{...fixed,seq,captured:seq*1000/30,sent:seq*1000/30,p:[seq/3,36,8],v:[10,0,0]},seq*1000/30+25,seq*1000/30);
sampleSnapshot(peer,320);
assert.ok(sampleContactPose(peer,100,325)?.p[0]>.9,"historical contact pose survives visual sampling");
assert.ok(sampleContactPose(peer,420,325)?.p[0]>3,"near contact forecast advances beyond last packet");
assert.ok(sampleContactPose(peer,680,465)?.p[0]>6,"fresh 380ms prediction must retain contact");
assert.ok(sampleContactPose(peer,850,495)?.p[0]>8,"fresh 550ms prediction must retain contact");
assert.equal(sampleContactPose(peer,700,900),null,"stale pose cannot block a driver");
console.log("PEER CONTACT PASS",JSON.stringify({maxForwardTravelM:+farthest.toFixed(3),peerZ:8,minimumGapM:+minGap.toFixed(3),peerMomentumTravelM:+maxPeerTravel.toFixed(3),staleColliderDisabled:true}));

// Moving rear-end contact with two real authoritative bodies, a separate
// predicting client, delayed inputs/snapshots and slight loss/jitter.
async function movingContact(rtt = 120) {
    const server=await load("flat"), local=await load("flat");
    const auth=new AuthoritativeRace({...server,players:drivers,laps:5});
    for(let tick=1;tick<=GREEN_TICK;tick++) auth.step(tick);
    const localDriver=auth.drivers.get("local"), remoteDriver=auth.drivers.get("remote");
    for(const [d,z,speed] of [[localDriver,0,20],[remoteDriver,9,8]]) {
        d.body.setTranslation({x:0,y:36,z},true);
        d.body.setRotation({x:0,y:0,z:0,w:1},true);
        d.body.setLinvel({x:0,y:0,z:speed},true);
        d.body.setAngvel({x:0,y:0,z:0},true);
    }
    server.physics.world.propagateModifiedBodyPositionsToColliders();
    const chassis=createVehicleChassis(local.physics,local.cars.get("sport-sedan"));
    const contacts=new PeerContacts(local.physics,chassis.collider);
    contacts.add("remote",local.cars.get("executive-sedan"));
    let generation=0,now=0,serverTick=GREEN_TICK,hit=false,deepest=0,maxError=0,snapshotNumber=0, missingNear=0;
    const epoch=-GREEN_TICK*TICK_MS, peer={buffer:[],delay:30,jitter:0,lastSeq:-1}, messages=[];
    const adapter={
        capture:()=>captureBody(chassis,generation),
        restore:state=>{
            generation=state.generation;
            restoreBody({...chassis,world:local.physics.world},state);
            contacts.rebase();
        },
        step:(input,locked,replay,tick)=>{
            contacts.step(tick,chassis.body.translation(),(_,t)=>sampleContactPose(peer,epoch+t*TICK_MS,now));
            chassis.dynamics.beforeStep(input,locked);
            local.physics.world.step();
            chassis.dynamics.afterStep(locked);
            contacts.afterStep();
            const proxy=contacts.peers.get("remote");
            if (!proxy.active && Math.abs(chassis.body.translation().z - remoteDriver.body.translation().z)<12) missingNear++;
            if(proxy.active){
                const contact=chassis.collider.contactShape(proxy.collider.shape,proxy.body.translation(),proxy.body.rotation(),0);
                if(contact) deepest=Math.max(deepest,-contact.distance);
            }
        },
        progress:()=>{},correctVisual:()=>{},
    };
    try {
        adapter.restore(captureBody(localDriver,0));
        const client=new ClientPrediction({epoch,clock:()=>now,rtt:()=>rtt,
            send:packet=>messages.push({due:now+rtt/2,commands:decodeInputs(packet)}),adapter});
        client.tick=GREEN_TICK;
        client.confirmed=GREEN_TICK;
        client.history=new Map([[GREEN_TICK,{mask:0,state:adapter.capture()}]]);
        const initial=auth.snapshot(epoch).drivers.find(d=>d.id==="remote").pose;
        receiveSnapshot(peer,initial,now,initial.captured);
        for(let frame=1;frame<=240;frame++){
            now=frame*TICK_MS;
            for(let i=messages.length-1;i>=0;i--){
                const msg=messages[i];
                if(msg.due>now) continue;
                messages.splice(i,1);
                if(msg.commands) auth.accept("local",msg.commands);
                else {
                    client.receive(msg.own);
                    receiveSnapshot(peer,msg.remote,now,msg.remote.captured);
                }
            }
            serverTick++;
            auth.accept("remote",[{tick:serverTick,mask:0}]);
            auth.step(serverTick);
            if(localDriver.impact) hit=true;
            if(serverTick%2===0 && ++snapshotNumber%11!==0){
                const snapshot=auth.snapshot(epoch);
                const own=snapshot.drivers.find(d=>d.id==="local"), remote=snapshot.drivers.find(d=>d.id==="remote");
                messages.push({due:now+rtt/2+(snapshotNumber%5-2)*3,
                    own:{tick:serverTick,own:own.state,progress:own.progress,impact:own.impact},remote:remote.pose});
            }
            client.advance({accelerate:frame<180,brake:frame>=180});
            if(client.lastError) maxError=Math.max(maxError,client.lastError.position);
        }
        assert.ok(hit,"server must register a physical moving-car impact");
        console.log("MOVING CONTACT METRICS", {rtt,deepest,maxError,missingNear,corrections:client.corrections,reset:client.hardResyncs,maxFrameSteps:client.maxFrameSteps});
        assert.equal(missingNear,0,"fresh nearby peer must remain physical");
        assert.ok(deepest<0.08,"impact reconciliation must bound residual hull penetration: "+deepest);
        assert.ok(maxError<0.45,"same-tick collision divergence: "+maxError);
        assert.ok(client.hardResyncs===0,"unexpected hard reset during moving contact");
        console.log("MOVING CONTACT PASS", JSON.stringify({serverImpact:hit,
            maxPenetrationM:+deepest.toFixed(3),maxSameTickErrorM:+maxError.toFixed(3),
            corrections:client.corrections,hardResyncs:client.hardResyncs,maxCorrectionM:+client.maxVisualCorrection.toFixed(3)}));
    } finally {
        contacts.clear();auth.dispose();local.physics.world.free();
    }
}
await movingContact();
await movingContact(250);
await movingContact(310);
await movingContact(350);
