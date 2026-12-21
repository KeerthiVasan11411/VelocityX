import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { io } from "socket.io-client";
import { encodeInputs, GREEN_TICK, PROTOCOL } from "../src/multiplayer/authoritativeProtocol.js";
import { decodeWorldPoses } from "../src/multiplayer/worldSnapshotCodec.js";

if (!existsSync("public/assets/maps/pacific-rush/tahiti_maze.glb")) {
    if (process.env.CI) throw Error("Live socket integration needs the actual map assets");
    console.log("Live socket integration skipped: actual GLB assets absent.");
    process.exit(0);
}
const reserve = createServer();
await new Promise((resolve) => reserve.listen(0, "127.0.0.1", resolve));
const port = reserve.address().port;
await new Promise((resolve) => reserve.close(resolve));
const child = spawn(process.execPath, ["server/index.js"], { env: { ...process.env, PORT: String(port) }, stdio: "inherit" });
const client = () => io("http://127.0.0.1:" + port, { autoConnect: false, transports: ["websocket"], reconnection: false });
const a = client(), b = client();
const req = (s, event, data) => s.timeout(5000).emitWithAck(event, ...data);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function once(s, event, timeout = 10000) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { s.off(event, listener); reject(Error("Timeout: " + event)); }, timeout);
        const listener = (d) => { clearTimeout(timer); resolve(d); };
        s.once(event, listener);
    });
}
let interval;
try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
        try { ready = (await fetch("http://127.0.0.1:" + port + "/health")).ok; } catch {}
        if (ready) break;
        await sleep(100);
    }
    assert.ok(ready, "server started");
    const aa = once(a, "connect"), bb = once(b, "connect");
    a.connect(); b.connect();
    await Promise.all([aa, bb]);
    assert.equal(await req(a, "race:protocol", []), PROTOCOL);
    const setup = { map: "pacific-rush", car: "sport-sedan", laps: 1, weather: "day" };
    const created = await req(a, "room:create", [{ ...setup, callSign: "VX Test One" }]);
    assert.ok(created.ok);
    assert.ok((await req(b, "room:join", [{ ...setup, callSign: "VX Test Two", code: created.room.code }])).ok);
    assert.ok((await req(a, "room:ready", [{ ready: true }])).ok);
    assert.ok((await req(b, "room:ready", [{ ready: true }])).ok);
    const preparedA = once(a, "race:prepare"), preparedB = once(b, "race:prepare");
    assert.ok((await req(a, "race:start", [])).ok);
    const [pa, pb] = await Promise.all([preparedA, preparedB]);
    assert.equal(pa.id, pb.id);
    assert.equal(pa.protocol, PROTOCOL);
    const goA = once(a, "race:go", 125000), goB = once(b, "race:go", 125000);
    a.emit("race:cancel", { id: "stale-race-id" }); // stale session cannot cancel current
    for (const s of [a, b]) s.emit("race:loaded", { id: pa.id, protocol: PROTOCOL, car: setup.car });
    const [ga, gb] = await Promise.all([goA, goB]);
    assert.equal(ga.epoch, gb.epoch);
    let tick = 0, firstPosition, lastPosition, received = 0;
    const snapshot = (d) => {
        if (d.id !== pa.id) return;
        assert.ok(d.tick >= tick);
        tick = d.tick;
        assert.equal(decodeWorldPoses(d.packet).size, 2);
        if (tick > GREEN_TICK) {
            firstPosition ??= d.own.p;
            lastPosition = d.own.p;
            received++;
        }
    };
    a.on("race:snapshot:v7", snapshot);
    interval = setInterval(() => {
        const packet = encodeInputs(Array.from({ length: 16 }, (_, i) => ({ tick: tick + 4 + i, mask: 1 })));
        a.volatile.emit("race:input:v7", { id: pa.id, packet });
        b.volatile.emit("race:input:v7", { id: pa.id, packet });
    }, 16);
    // Legacy protocols must not grant a finish or affect position.
    a.emit("race:pose:v3", { id: pa.id, p: [9000, 9000, 9000] });
    a.emit("race:finish", { id: pa.id, progress: { lap: 1, progress: 1, started: true, next: 0 } });
    const deadline = Date.now() + 16000;
    while (tick < GREEN_TICK + 240 && Date.now() < deadline) await sleep(50);
    assert.ok(received > 50, "live 60 Hz snapshots received");
    assert.ok(Math.hypot(lastPosition[0] - firstPosition[0], lastPosition[2] - firstPosition[2]) > 1);
    const result = once(a, "race:results", 10000);
    a.off("race:snapshot:v7", snapshot);
    clearInterval(interval);
    b.disconnect();
    const final = await result;
    assert.equal(final.complete, true);
    assert.equal(final.results.find((p) => p.id === a.id).survivor, true);
    console.log("Live Socket.IO/worker race integration passed: " + received + " running snapshots, stale and legacy messages ignored, disconnect settled.");
} finally {
    clearInterval(interval);
    a.disconnect(); b.disconnect();
    child.kill();
}
