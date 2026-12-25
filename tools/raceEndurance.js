// Real Socket.IO clients; can target the built server or an exact Render deploy.
// Consecutive races use the same lobby process and alternate maps and vehicles.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { io } from "socket.io-client";
import { ONLINE_HZ, SNAPSHOT_INTERVAL, GREEN_TICK, PROTOCOL, encodeInputs } from "../src/multiplayer/authoritativeProtocol.js";
import { VEHICLES } from "../src/vehicles/vehicleCatalog.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const rounds = Number(process.env.VX_TEST_ROUNDS ?? 20);
const seconds = Number(process.env.VX_TEST_SECONDS ?? 3);
const counts = (process.env.VX_TEST_COUNTS ?? "2,4,8").split(",").map(Number);
const expected = process.env.VX_EXPECTED_DEPLOY;
const peakBudget = Number(process.env.VX_TEST_PEAK_MIB ?? 400);
let url = process.env.VX_TEST_URL;
let server;
if (!url) {
    const probe = createServer();
    await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
    const port = probe.address().port;
    await new Promise((resolve) => probe.close(resolve));
    server = spawn(process.execPath, ["server/index.js"], {
        env: { ...process.env, NODE_ENV: "production", PORT: String(port) }, stdio: "inherit",
    });
    url = "http://127.0.0.1:" + port;
}
async function health() {
    const res = await fetch(url + "/health", { signal: AbortSignal.timeout(10000) });
    assert.ok(res.ok, "health endpoint must respond");
    return res.json();
}
async function waitHealth(test, ms = 20000) {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
        try { const h = await health(); if (test(h)) return h; }
        catch { /* A deploying server may be temporarily unavailable. */ }
        await sleep(400);
    }
    throw Error("Health condition timed out");
}
const request = (socket, event, ...args) => socket.timeout(12000).emitWithAck(event, ...args);
function once(s, event, timeout = 30000, predicate = () => true) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { s.off(event, cb); reject(Error(event + " timeout")); }, timeout);
        function cb(data) { if (predicate(data)) { clearTimeout(timer); s.off(event, cb); resolve(data); } }
        s.on(event, cb);
    });
}
let instance, peak = 0, base, idlePeak = 0;
const checkHealth = (h) => {
    assert.equal(h.bootId, instance, "lobby server restarted during endurance test");
    assert.equal(h.protocol, PROTOCOL);
    assert.equal(h.tickHz, ONLINE_HZ);
    assert.ok(h.simulation, "race lifecycle metrics required");
    peak = Math.max(peak, h.simulation.combinedRssMiB, h.simulation.lastRacePeakMiB);
    assert.ok(peak <= peakBudget, "Peak combined process RSS exceeded test budget: " + peak + " MiB");
};
async function runRace(index, map, count, driveSeconds) {
    const clients = Array.from({ length: count }, () => io(url, {
        autoConnect: false, transports: ["websocket"], reconnection: false, timeout: 20000,
        extraHeaders: { Origin: url },
    }));
    const [host, ...guests] = clients;
    const cars = clients.map((_, i) => VEHICLES[(index + i) % VEHICLES.length].id);
    let timer, failure, id, monitoring;
    const stats = clients.map(() => ({ tick: -1, green: 0, first: null, last: null, invalid: 0 }));
    const begin = Date.now();
    try {
        const connects = clients.map((s) => once(s, "connect", 30000));
        clients.forEach((s) => s.connect()); await Promise.all(connects);
        const setup = { map, laps: 5, weather: "day" };
        const created = await request(host, "room:create", { ...setup, car: cars[0], callSign: "VX Endurance 1" });
        assert.ok(created.ok, JSON.stringify(created));
        for (const [i, s] of guests.entries()) {
            const r = await request(s, "room:join", { ...setup, car: cars[i + 1],
                code: created.room.code, callSign: "VX Endurance " + (i + 2) });
            assert.ok(r.ok, JSON.stringify(r));
        }
        for (const s of clients) {
            assert.ok((await request(s, "room:ready", { ready: true })).ok);
            s.on("race:abort", (reason) => { failure = String(reason); });
            s.on("disconnect", (reason) => { failure = "Unexpected disconnect: " + reason; });
        }
        const setups = clients.map((s) => once(s, "race:prepare"));
        const starts = clients.map((s) => once(s, "race:go", 125000));
        for (const [i, s] of clients.entries()) s.on("race:snapshot:v7", (d) => {
            if (d.id !== id) return;
            const x = stats[i];
            if (d.tick < x.tick || !d.own?.p?.every(Number.isFinite)) x.invalid++;
            x.tick = d.tick;
            if (d.tick > GREEN_TICK) { x.green++; x.first ??= d.own.p; x.last = d.own.p; }
        });
        const started = await request(host, "race:start"); assert.ok(started.ok, JSON.stringify(started));
        const prepares = await Promise.all(setups); id = prepares[0].id;
        assert.ok(prepares.every((p) => p.id === id && p.map === map && p.protocol === PROTOCOL));
        for (const [i, s] of clients.entries())
            assert.ok((await request(s, "race:loaded", { id, car: cars[i], protocol: PROTOCOL })).ok);
        const go = await Promise.all(starts);
        assert.ok(go.every((g) => g.epoch === go[0].epoch));
        const loadedMs = Date.now() - begin;
        timer = setInterval(() => {
            for (const [i, s] of clients.entries()) {
                const start = Math.max(1, stats[i].tick + Math.ceil(ONLINE_HZ * 0.1));
                s.volatile.emit("race:input:v7", { id,
                    packet: encodeInputs(Array.from({ length: 16 }, (_, j) => ({
                        tick: start + j, mask: stats[i].tick < GREEN_TICK + ONLINE_HZ * 12 ? 1 : 2,
                    }))),
                });
            }
        }, 33);
        monitoring = setInterval(() => { void health().then(checkHealth).catch((e) => { failure = e.message; }); }, 750);
        const goal = GREEN_TICK + ONLINE_HZ * driveSeconds;
        const deadline = Date.now() + (driveSeconds + 25) * 1000;
        while (!failure && Date.now() < deadline && !stats.every((x) => x.tick >= goal)) await sleep(100);
        assert.ok(!failure, failure);
        assert.ok(stats.every((x) => x.tick >= goal && x.invalid === 0 &&
            x.green >= Math.floor(driveSeconds * ONLINE_HZ / SNAPSHOT_INTERVAL * 0.8) && x.first && x.last &&
            Math.hypot(x.last[0] - x.first[0], x.last[2] - x.first[2]) > 0.3), JSON.stringify(stats));
        clearInterval(timer); clearInterval(monitoring);
        const result = once(host, "race:results", 20000, (d) => d.complete && d.id === id);
        guests.forEach((s) => s.disconnect());
        await result;
        // Actual OS child must exit before the next room can claim its slot.
        const idle = await waitHealth((h) => h.simulation?.active === 0, 15000);
        checkHealth(idle);
        idlePeak = Math.max(idlePeak, idle.simulation.rssMiB);
        assert.ok(idle.simulation.rssMiB <= base + 48, "lobby retains memory between races");
        console.log("ENDURANCE PASS", JSON.stringify({ index: index + 1, map, count, driveSeconds, loadedMs,
            snapshots: stats.map((x) => x.green), tick: Math.min(...stats.map((x) => x.tick)),
            peakMiB: idle.simulation.lastRacePeakMiB, idleMiB: idle.simulation.rssMiB }));
    } finally {
        clearInterval(timer); clearInterval(monitoring);
        clients.forEach((s) => s.disconnect());
    }
}
try {
    const initial = await waitHealth((h) => h.raceAssets === "prepared" && (!expected || h.deployment === expected),
        expected ? 240000 : 30000);
    assert.ok(initial.simulation && initial.bootId, "new health schema required");
    instance = initial.bootId;
    base = initial.simulation.rssMiB;
    checkHealth(initial);
    console.log("ENDURANCE BASELINE", JSON.stringify({ deployment: initial.deployment, baseMiB: base, rounds, seconds, counts }));
    for (let i = 0; i < rounds; i++) {
        const map = i % 2 ? "pacific-rush" : "chamonix";
        await runRace(i, map, counts[i % counts.length], seconds);
    }
    const sustained = Number(process.env.VX_TEST_SUSTAINED_SECONDS ?? 0);
    if (sustained > 0) await runRace(rounds, "chamonix", counts[0], sustained);
    console.log("ENDURANCE COMPLETE", JSON.stringify({ rounds, sustained, peakMiB: peak, baseMiB: base, idlePeakMiB: idlePeak, restarts: 0 }));
} finally { server?.kill(); }
