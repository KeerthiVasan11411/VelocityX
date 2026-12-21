import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { io } from "socket.io-client";
import { encodeInputs, GREEN_TICK, PROTOCOL } from "../src/multiplayer/authoritativeProtocol.js";
import { VEHICLES } from "../src/vehicles/vehicleLoader.js";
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
const clients = Array.from({ length: 8 }, client);
const [a, ...peers] = clients;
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
    const connections = clients.map((s) => once(s, "connect"));
    for (const s of clients) s.connect();
    await Promise.all(connections);
    assert.equal(await req(a, "race:protocol", []), PROTOCOL);
    const setup = { map: "pacific-rush", car: VEHICLES[0].id, laps: 1, weather: "day" };
    const created = await req(a, "room:create", [{ ...setup, callSign: "VX Test One" }]);
    assert.ok(created.ok);
    for (const [i, peer] of peers.entries())
        assert.ok((await req(peer, "room:join", [{ ...setup, car: VEHICLES[i + 1].id,
            callSign: "VX Driver " + (i + 2), code: created.room.code }])).ok);
    for (const s of clients) assert.ok((await req(s, "room:ready", [{ ready: true }])).ok);
    const prepared = clients.map((s) => once(s, "race:prepare"));
    assert.ok((await req(a, "race:start", [])).ok);
    const preparations = await Promise.all(prepared), pa = preparations[0];
    assert.ok(preparations.every((p) => p.id === pa.id && p.protocol === PROTOCOL));
    const go = clients.map((s) => once(s, "race:go", 125000));
    a.emit("race:cancel", { id: "stale-race-id" });
    for (const [i, s] of clients.entries()) s.emit("race:loaded", { id: pa.id, protocol: PROTOCOL, car: VEHICLES[i].id });
    const starts = await Promise.all(go);
    assert.ok(starts.every((s) => s.epoch === starts[0].epoch));
    const stats = clients.map(() => ({ tick: 0, received: 0, firstPosition: null, lastPosition: null }));
    const listeners = clients.map((s, i) => {
        const state = stats[i];
        const snapshot = (d) => {
            if (d.id !== pa.id) return;
            assert.ok(d.tick >= state.tick);
            state.tick = d.tick;
            assert.equal(decodeWorldPoses(d.packet).size, 8);
            if (state.tick > GREEN_TICK) {
                state.firstPosition ??= d.own.p;
                state.lastPosition = d.own.p;
                state.received++;
            }
        };
        s.on("race:snapshot:v7", snapshot);
        return snapshot;
    });
    interval = setInterval(() => {
        for (const [i, s] of clients.entries()) {
            const packet = encodeInputs(Array.from({ length: 16 }, (_, j) => ({ tick: stats[i].tick + 4 + j, mask: 1 })));
            s.volatile.emit("race:input:v7", { id: pa.id, packet });
        }
    }, 16);
    // Legacy protocols must not grant a finish or affect position.
    a.emit("race:pose:v3", { id: pa.id, p: [9000, 9000, 9000] });
    a.emit("race:finish", { id: pa.id, progress: { lap: 1, progress: 1, started: true, next: 0 } });
    const deadline = Date.now() + 20000;
    while (Math.min(...stats.map((s) => s.tick)) < GREEN_TICK + 360 && Date.now() < deadline) await sleep(50);
    assert.ok(stats.every((s) => s.received > 100), "all eight clients received live snapshots");
    assert.ok(stats.every((s) => Math.hypot(s.lastPosition[0] - s.firstPosition[0],
        s.lastPosition[2] - s.firstPosition[2]) > 0.5), "all eight cars drove from server inputs");
    for (const [i, s] of clients.entries()) s.off("race:snapshot:v7", listeners[i]);
    clearInterval(interval);
    const result = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("Timeout: final results")), 10000);
        a.on("race:results", (d) => {
            if (!d.complete) return;
            clearTimeout(timer);
            resolve(d);
        });
    });
    for (const s of peers) s.disconnect();
    const final = await result;
    assert.equal(final.complete, true);
    assert.equal(final.results.find((p) => p.id === a.id).survivor, true);
    assert.equal(final.results.filter((p) => p.status === "DNF").length, 7);
    console.log("Live 8-client Socket.IO/worker integration passed: " +
        stats.map((s) => s.received).join(", ") + " running snapshots per client, stale and legacy messages ignored, disconnect settled.");
} finally {
    clearInterval(interval);
    for (const s of clients) s.disconnect();
    child.kill();
}
