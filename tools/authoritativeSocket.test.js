import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { io } from "socket.io-client";
import { encodeInputs, GREEN_TICK, PROTOCOL, ONLINE_HZ } from "../src/multiplayer/authoritativeProtocol.js";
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
const child = spawn(process.execPath, ["server/index.js"], { env: { ...process.env, VX_DIAGNOSTICS_TOKEN: "vx-test-diagnostics-secret", PORT: String(port),
    ...(process.env.VX_TEST_PRODUCTION ? { NODE_ENV: "production" } : {}) }, stdio: "inherit" });
const client = () => io("http://127.0.0.1:" + port, { autoConnect: false, transports: ["websocket"], reconnection: false });
const req = (s, event, data) => s.timeout(5000).emitWithAck(event, ...data);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function once(s, event, timeout = 10000, predicate = () => true) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { s.off(event, listener); reject(Error("Timeout: " + event)); }, timeout);
        const listener = (d) => {
            if (!predicate(d)) return;
            clearTimeout(timer); s.off(event, listener); resolve(d);
        };
        s.on(event, listener);
    });
}

async function runMap(map, count, cancelFirst) {
    const clients = Array.from({ length: count }, client);
    const [a, ...peers] = clients;
    let interval;
    try {
        const connections = clients.map((s) => once(s, "connect"));
        for (const s of clients) s.connect();
        await Promise.all(connections);
        assert.equal(await req(a, "race:protocol", []), PROTOCOL);
        const setup = { map, car: VEHICLES[0].id, laps: 1, weather: "day" };
        const created = await req(a, "room:create", [{ ...setup, callSign: "VX Test One" }]);
        assert.ok(created.ok);
        // A different lobby map must be detected without joining the wrong room.
        const mismatch = await req(peers[0], "room:join", [{ ...setup, map: map === "chamonix" ? "pacific-rush" : "chamonix",
            car: VEHICLES[1].id, callSign: "VX Driver 2", code: created.room.code }]);
        assert.equal(mismatch.error, "MAP_MISMATCH");
        assert.equal(mismatch.map, map);
        for (const [i, peer] of peers.entries())
            assert.ok((await req(peer, "room:join", [{ ...setup, car: VEHICLES[i + 1].id,
                callSign: "VX Driver " + (i + 2), code: created.room.code }])).ok);

        async function startLoading() {
            for (const s of clients) assert.ok((await req(s, "room:ready", [{ ready: true }])).ok);
            const prepared = clients.map((s) => once(s, "race:prepare"));
            assert.ok((await req(a, "race:start", [])).ok);
            const preparations = await Promise.all(prepared), pa = preparations[0];
            assert.ok(preparations.every((p) => p.id === pa.id && p.protocol === PROTOCOL && p.map === map));
            return pa;
        }
        if (cancelFirst) {
            const cancelled = await startLoading();
            const aborted = clients.map((s) => once(s, "race:abort"));
            peers[0].emit("race:cancel", { id: cancelled.id });
            assert.ok((await Promise.all(aborted)).every((reason) => /cancelled/i.test(reason)));
            // Cancellation releases the grid and allows a new race, not a
            // permanent loading or ready state.
            await sleep(500);
        }

        const loadingUpdates = [];
        const loading = (d) => loadingUpdates.push(d);
        a.on("race:loading", loading);
        const pa = await startLoading();
        const go = clients.map((s) => once(s, "race:go", 125000));
        a.emit("race:cancel", { id: "stale-race-id" });
        const stale = await req(a, "race:loaded", [{ id: "wrong-race", protocol: PROTOCOL, car: setup.car }]);
        assert.equal(stale.ok, false);
        for (const [i, s] of clients.entries()) {
            if (i === clients.length - 1) break;
            assert.ok((await req(s, "race:loaded", [{ id: pa.id, protocol: PROTOCOL, car: VEHICLES[i].id }])).ok);
        }
        // Even a ready server must not launch before the last player is ready.
        const waitingForLast = (d) => d.id === pa.id && d.ready && d.loaded === count - 1;
        if (!loadingUpdates.some(waitingForLast)) await once(a, "race:loading", 30000, waitingForLast);
        assert.ok((await req(clients.at(-1), "race:loaded", [{ id: pa.id, protocol: PROTOCOL, car: VEHICLES[count - 1].id }])).ok);
        const starts = await Promise.all(go);
        assert.ok(starts.every((s) => s.epoch === starts[0].epoch));
        assert.ok(loadingUpdates.some((d) => d.id === pa.id && d.ready && d.loaded === count));
        a.off("race:loading", loading);
        const stats = clients.map(() => ({ tick: 0, received: 0, firstPosition: null, lastPosition: null }));
        const listeners = clients.map((s, i) => {
            const state = stats[i];
            const snapshot = (d) => {
                if (d.id !== pa.id) return;
                assert.ok(d.tick >= state.tick);
                state.tick = d.tick;
                assert.equal(decodeWorldPoses(d.packet).size, count);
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
        a.emit("race:pose:v3", { id: pa.id, p: [9000, 9000, 9000] });
        a.emit("race:finish", { id: pa.id, progress: { lap: 1, progress: 1, started: true, next: 0 } });
        const deadline = Date.now() + 20000;
        while (Math.min(...stats.map((s) => s.tick)) < GREEN_TICK + ONLINE_HZ * 5 && Date.now() < deadline) await sleep(50);
        assert.ok(stats.every((s) => s.received > 100), "all clients received live snapshots");
        assert.ok(stats.every((s) => Math.hypot(s.lastPosition[0] - s.firstPosition[0],
            s.lastPosition[2] - s.firstPosition[2]) > 0.5), "all cars drove from server inputs");
        for (const [i, s] of clients.entries()) s.off("race:snapshot:v7", listeners[i]);
        clearInterval(interval);
        const result = once(a, "race:results", 10000, (d) => d.complete);
        for (const s of peers) s.disconnect();
        const final = await result;
        assert.equal(final.results.find((p) => p.id === a.id).survivor, true);
        assert.equal(final.results.filter((p) => p.status === "DNF").length, count - 1);
        console.log("Live " + map + " " + count + "-client loading/worker race passed: " +
            stats.map((s) => s.received).join(", ") + " running snapshots per client.");
    } finally {
        clearInterval(interval);
        for (const s of clients) s.disconnect();
    }
}

try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
        try { ready = (await fetch("http://127.0.0.1:" + port + "/health")).ok; } catch {}
        if (ready) break;
        await sleep(100);
    }
    assert.ok(ready, "server started with verified collision packs");
    const response = await fetch("http://127.0.0.1:" + port + "/health");
    const health = await response.json();
    assert.equal(health.raceAssets, "prepared");
    assert.equal(health.protocol, PROTOCOL);
    const unauthorizedDiagnostics = await fetch("http://127.0.0.1:" + port + "/diagnostics");
    assert.equal(unauthorizedDiagnostics.status, 401);
    const diagnosticsResponse = await fetch("http://127.0.0.1:" + port + "/diagnostics", {
        headers: { Authorization: "Bearer vx-test-diagnostics-secret" },
    });
    assert.equal(diagnosticsResponse.status, 200);
    const diagnostics = await diagnosticsResponse.json();
    assert.ok(Number.isFinite(diagnostics.service.rssMiB));
    assert.ok(Number.isFinite(diagnostics.service.cpuPercent));
    assert.ok(diagnostics.service.eventLoopDelayMs);
    assert.equal(diagnostics.race.active, 0);
    for (const path of ["/vx-server-assets/manifest.json", "/%76x-server-assets/chamonix.v8"]) {
        const privatePack = await fetch("http://127.0.0.1:" + port + path);
        assert.ok(privatePack.status === 403 || privatePack.status === 404, "collision packs are private");
    }
    console.log("Deployment health and private collision artifact checks passed.");
    await runMap("chamonix", 2, true);
    await runMap("pacific-rush", 8, false);
} finally { child.kill(); }
