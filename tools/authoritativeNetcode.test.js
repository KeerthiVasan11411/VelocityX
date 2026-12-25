import assert from "node:assert/strict";
import * as THREE from "three";
import RAPIER from "@dimforge/rapier3d-compat";
import { FixedTickClock, HOST_CLOCK_LIMITS } from "../server/simulation/fixedTickClock.js";
import { AuthoritativeRace } from "../server/simulation/authoritativeRace.js";
import { ClientPrediction } from "../src/multiplayer/clientPrediction.js";
import { InputQueue, encodeInputs, decodeInputs, GREEN_TICK, TICK_MS, ONLINE_HZ, ONLINE_DT, INPUT_HOLD_TICKS } from "../src/multiplayer/authoritativeProtocol.js";
import { encodeWorldPoses, decodeWorldPoses } from "../src/multiplayer/worldSnapshotCodec.js";
import { captureBody, restoreBody } from "../src/physics/networkState.js";
import { createVehicleChassis } from "../src/physics/vehicleChassis.js";
import { initialDynamics, PHYSICS_DT } from "../src/physics/vehicleDynamics.js";
import { createRace } from "../src/racing/raceManager.js";
import { gates } from "../src/maps/chamonix/raceRoute.js";

let now = 0, count = 0;
const clock = new FixedTickClock({ maxCatchUp: 4, now: () => now, step: (tick, dt) => { assert.equal(tick, ++count); assert.equal(dt, ONLINE_DT); } });
clock.advance();
for (let i = 0; i < 1000; i++) { now++; clock.advance(); }
assert.equal(count, ONLINE_HZ);
now += 200;
assert.equal(clock.advance(), 4);
assert.ok(clock.accumulator > 60);
while (clock.accumulator + 1e-9 >= TICK_MS) clock.advance(); // backlog preserved, not dropped
now += 1000;
assert.throws(() => clock.advance(), /tick budget/);

// Production worker must recover from a transient scheduler pause without
// skipping any online physics steps, yet still bound an unrecoverable backlog.
let hostNow = 0, hostTick = 0;
const hostClock = new FixedTickClock({ ...HOST_CLOCK_LIMITS, now: () => hostNow,
    step: (tick, dt) => { assert.equal(tick, ++hostTick); assert.equal(dt, ONLINE_DT); } });
hostClock.advance();
hostNow += 600;
assert.equal(hostClock.advance(), 12);
while (hostClock.accumulator + 1e-9 >= TICK_MS) hostClock.advance();
assert.equal(hostTick, Math.round(ONLINE_HZ * 0.6));
hostNow += 2600;
assert.throws(() => hostClock.advance(), /tick budget/);

const queue = new InputQueue();
const commands = [{ tick: 11, mask: 1 }, { tick: 12, mask: 2 }];
assert.deepEqual(decodeInputs(encodeInputs(commands)), commands);
assert.throws(() => encodeInputs([{ tick: 0, mask: 1 }]), /Invalid input command/);
assert.throws(() => encodeInputs([{ tick: -1, mask: 1 }]), /Invalid input command/);
assert.throws(() => encodeInputs([{ tick: 1.5, mask: 1 }]), /Invalid input command/);
assert.throws(() => encodeInputs([{ tick: 0xffffffff, mask: 1 }, { tick: 0x100000000, mask: 1 }]), /Invalid input command/);
assert.equal(decodeInputs(new Uint8Array([0, 0, 0, 0, 1, 1])), null);
assert.equal(decodeInputs(new Uint8Array([255, 255, 255, 255, 2, 1, 2])), null);
assert.equal(decodeInputs(new Uint8Array([1, 0, 0, 0, 1, 128])), null);
queue.accept([{ tick: 9, mask: 1 }, ...commands, { tick: 500, mask: 1 }], 10);
queue.accept([{ tick: 11, mask: 2 }], 10);
assert.equal(queue.pending.size, 2);
const gapQueue = new InputQueue();
gapQueue.accept([{ tick: 12, mask: 2 }], 10);
assert.equal(gapQueue.ackTick, 10, "future acknowledgement must not jump over missing ticks");
gapQueue.accept([{ tick: 11, mask: 1 }], 10);
assert.equal(gapQueue.ackTick, 12, "acknowledgement advances only after the gap is filled");
assert.ok(queue.consume(11).accelerate);
assert.ok(queue.consume(12).brake);
assert.ok(queue.consume(12 + INPUT_HOLD_TICKS).brake);
assert.equal(queue.consume(13 + INPUT_HOLD_TICKS).brake, false);
assert.equal(queue.pending.size, 0);

await RAPIER.init();

// Chassis creation is transactional: a collider failure must not leave an
// orphan rigid body in the shared physics world.
let removedFailedBody = false;
const failedBody = {};
const failingWorld = {
    createRigidBody: () => failedBody,
    createCollider: () => { throw Error("synthetic collider creation failure"); },
    removeRigidBody: (body) => {
        assert.equal(body, failedBody);
        removedFailedBody = true;
    },
};
assert.throws(() => createVehicleChassis({
    RAPIER,
    world: failingWorld,
}, {
    config: { id: "sport-sedan" },
    size: { x: 1.8, y: 1.4, z: 4.2 },
    wheels: [],
    collisionHull: new Float32Array([
        0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1,
    ]),
}), /synthetic collider creation failure/);
assert.equal(removedFailedBody, true, "failed chassis setup removes its partially-created rigid body");

function fixturePhysics() {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = PHYSICS_DT;
    const floor = world.createCollider(RAPIER.ColliderDesc.cuboid(2000, 1, 2000).setTranslation(0, 34.86, 0));
    return { RAPIER, world, roadColliders: new Set([floor.handle]) };
}
function fixtureCar() {
    const root = new THREE.Group(), model = new THREE.Group();
    root.add(model);
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1, 4));
    body.position.y = 0.85;
    model.add(body);
    const wheels = [[-0.8, 0.35, 1.4], [0.8, 0.35, 1.4], [-0.8, 0.35, -1.4], [0.8, 0.35, -1.4]]
        .map((p) => ({ object: new THREE.Object3D(), position: new THREE.Vector3(...p), radius: 0.35 }));
    return { root, model, wheels, steering: new THREE.Object3D(), size: new THREE.Vector3(1.8, 1.4, 4), config: { id: "sport-sedan" } };
}
const makeTrack = () => {
    const a = new THREE.Vector3(-2000, 35.86, -2000), b = new THREE.Vector3(2000, 35.86, -2000);
    const c = new THREE.Vector3(2000, 35.86, 2000), d = new THREE.Vector3(-2000, 35.86, 2000);
    return { roadTriangles: [[a, b, c], [a, c, d]], samples: [{ p: new THREE.Vector3(46, 35.86, 389) }],
        getFrame: () => ({ p: new THREE.Vector3(46, 35.86, 389) }), minY: 35.86, limit: 2000 };
};
const car = fixtureCar();
const players = Array.from({ length: 8 }, (_, slot) => ({ id: String(slot), callSign: "Driver " + slot, slot, car: "sport-sedan" }));
const race = new AuthoritativeRace({ physics: fixturePhysics(), track: makeTrack(), cars: new Map([["sport-sedan", car]]), players, laps: 1 });

// Exercise the actual shared chassis, world step and authoritative race loop.
const before = race.drivers.get("0").body.translation();
const startedAt = performance.now();
for (let tick = 1; tick <= 1200; tick++) {
    for (const p of players) race.accept(p.id, [{ tick, mask: 1 }]);
    race.step(tick);
}
const elapsed = performance.now() - startedAt;
const first = race.drivers.get("0");
assert.ok(Math.hypot(first.body.translation().x - before.x, first.body.translation().z - before.z) > 5, "server drives from input");
assert.ok(first.top > 15);
assert.equal(race.tick, 1200);
// World snapshot: all slots, finite physical state, and one binary attachment.
const snapshot = race.snapshot(10000);
assert.equal(snapshot.drivers.length, 8);
assert.ok(snapshot.drivers.every((d) => d.inputAckTick === 1200),
    "authoritative snapshots expose each driver's contiguous accepted-input watermark");
const packet = encodeWorldPoses(snapshot.drivers, new Map(players.map((p) => [p.id, p.slot])));
assert.equal(decodeWorldPoses(packet).size, 8);
assert.equal(decodeWorldPoses(packet.slice(0, -1)), null);
assert.ok(snapshot.drivers.every((d) => [...d.state.p, ...d.state.q, ...d.state.v].every(Number.isFinite)));
assert.ok(race.standings().every((d) => d.status === "RACING"));

// Force a real car-car collision in the authoritative world; wheels never
// treat another chassis as road; collision transfers motion to the other car.
const a = race.drivers.get("0"), b = race.drivers.get("1");
a.body.setTranslation({ x: 0, y: 36.2, z: 0 }, true);
b.body.setTranslation({ x: 0, y: 36.2, z: 5 }, true);
for (const d of [a, b]) {
    d.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
    d.body.setLinvel({ x: 0, y: 0, z: d === a ? 25 : 0 }, true);
    d.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
}
race.physics.world.propagateModifiedBodyPositionsToColliders();
for (let tick = 1201; tick <= 1230; tick++) race.step(tick);
assert.ok(b.body.linvel().z > 1, "collision transfers momentum in shared world");
assert.ok(b.body.translation().z > 5);
for (let i = 1; i < 8; i++) race.depart(String(i));
assert.equal(race.complete, true);
assert.equal(race.standings()[0].status, "FINISHED");
race.dispose();
console.log("8-player shared-world simulation 1,200 ticks: " + elapsed.toFixed(1) + " ms (synthetic flat track, not WAN benchmark)");

// A full valid lap must cross every gate in order; jumping or client reports
// cannot award the race. Test rules independently of render and socket layer.
let ruleTime = 0;
const rules = createRace(null, makeTrack(), { headless: true, now: () => ruleTime });
rules.prepare(0, 1);
rules.launch(0);
const start = { p: [46.3145, 36.38, 389.6796], f: [-0.9511, 0, -0.3089] };
function cross(g) {
    const p = new THREE.Vector3(...g.p), f = new THREE.Vector3(...g.f);
    ruleTime += 100;
    rules.tick(0.1, p.clone().addScaledVector(f, -0.5), f);
    ruleTime += 100;
    rules.tick(0.1, p.clone().addScaledVector(f, 0.5), f);
}
cross(start); // countdown becomes running, then crosses the start
assert.equal(rules.standings.started, true);
assert.equal(rules.finished, false);
// Sequential gate traversal is exercised in the real-asset smoke tests;
// this synthetic jump must invalidate rather than grant a lap.
cross(gates.at(-1));
assert.equal(rules.finished, false);
assert.equal(rules.standings.invalid, true);
rules.prepare(0, 1);
rules.launch(ruleTime);
let previous = new THREE.Vector3(...start.p).addScaledVector(new THREE.Vector3(...start.f), -2);
rules.tick(PHYSICS_DT, previous, new THREE.Vector3(...start.f));
function moveTo(target) {
    const origin = previous.clone(), delta = target.clone().sub(origin);
    const steps = Math.max(1, Math.ceil(delta.length() / 5));
    for (let i = 1; i <= steps; i++) {
        ruleTime += TICK_MS;
        rules.tick(PHYSICS_DT, origin.clone().lerp(target, i / steps), delta);
    }
    previous = target;
}
function driveGate(gate) {
    const p = new THREE.Vector3(...gate.p), f = new THREE.Vector3(...gate.f);
    moveTo(p.clone().addScaledVector(f, -1));
    moveTo(p.clone().addScaledVector(f, 1));
}
driveGate(start);
assert.equal(rules.standings.started, true);
for (const gate of gates.slice(1)) driveGate(gate);
assert.equal(rules.standings.next, 0);
driveGate(start);
assert.equal(rules.finished, true);
assert.equal(rules.standings.progress, 1);


// Actual Rapier reconciliation state serialization/restoration.
const physics = fixturePhysics();
const chassis = createVehicleChassis(physics, car);
const state = captureBody(chassis, 1);
chassis.body.setTranslation({ x: 99, y: 100, z: 98 }, true);
restoreBody({ ...chassis, world: physics.world }, state);
assert.deepEqual(captureBody(chassis, 1), state);
physics.world.free();

// Deterministic simulated impairment: 80 ms RTT, variable delivery jitter,
// dropped command batches, dropped snapshots, stale/duplicate snapshots.
let epoch = 0, serverTick = 0, local = 0, server = 0, maxError = 0, generation = 0, localGeneration = 0;
const messages = [], serverInputs = new InputQueue();
const createState = (x, gen = generation) => ({ p: [x, 0, 0], q: [0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0], dynamics: initialDynamics(), generation: gen });
let sent = 0, delivered = 0, corrections = 0;
const client = new ClientPrediction({
    epoch, clock: () => epoch, rtt: () => 80,
    send: (packet) => {
        sent++;
        if (sent % 7 !== 0) messages.push({ at: epoch + 30 + (sent % 5) * 4, commands: decodeInputs(packet) });
    },
    adapter: {
        capture: () => createState(local, localGeneration),
        restore: (state) => { local = state.p[0]; localGeneration = state.generation; },
        step: (input, locked) => { if (!locked && input.accelerate) local += 0.1; },
        progress: () => {},
        correctVisual: () => { corrections++; },
    },
});
for (let i = 1; i <= 1800; i++) {
    epoch = i * TICK_MS;
    serverTick++;
    for (const m of messages.filter((m) => m.at <= epoch)) {
        if (m.commands) serverInputs.accept(m.commands, serverTick - 1);
        else { client.receive(m.snapshot); delivered++; }
        messages.splice(messages.indexOf(m), 1);
    }
    const input = serverInputs.consume(serverTick);
    if (serverTick > GREEN_TICK && input.accelerate) server += 0.1;
    if (i === 1000) server -= 2; // authoritative impact
    if (i === 1400) { server += 2; generation++; } // authoritative recovery
    if (i % 2 === 0 && i % 14 !== 0)
        messages.push({ at: epoch + 30 + (i % 5) * 4, snapshot: { tick: serverTick, own: createState(server), progress: {} } });
    client.advance({ accelerate: i % 240 < 180 });
    if (i > GREEN_TICK + 100) maxError = Math.max(maxError, Math.abs(local - server));
    assert.ok(client.history.size <= 180);
}
assert.ok(delivered > 500 && sent > 500);
assert.ok(client.confirmed > 1750);
assert.ok(corrections >= 2 && client.hardResyncs >= 1);
assert.ok(maxError < 4, "bounded prediction difference under simulated impairment: " + maxError);
console.log("Impaired-network prediction: " + sent + " batches, " + delivered + " snapshots, " + corrections + " corrections, max position difference " + maxError.toFixed(2));
// 240 Hz display sampling must interpolate without reversing presentation time
// while the RTT estimate changes.
let renderTime = 0, renderRtt = 20;
const highRefresh = new ClientPrediction({
    epoch: 0, clock: () => renderTime, rtt: () => renderRtt, send: () => {},
    adapter: { capture: () => createState(0), restore: () => {}, step: () => {}, progress: () => {}, correctVisual: () => {} },
});
let fractional = 0, priorRenderTick = 0;
for (let i = 1; i <= 600; i++) {
    renderTime = i * 1000 / 240;
    if (i === 240) renderRtt = 140;
    highRefresh.advance({});
    assert.ok(highRefresh.renderTick >= priorRenderTick);
    priorRenderTick = highRefresh.renderTick;
    if (highRefresh.renderAlpha > 0.05 && highRefresh.renderAlpha < 0.95) fractional++;
}
assert.ok(fractional > 100);
console.log("Authoritative netcode tests passed.");
