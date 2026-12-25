import { RaceProcess, RACE_RSS_LIMIT } from "./simulation/raceProcess.js";
import { PROTOCOL, GREEN_TICK, TICK_MS, decodeInputs, monotonicEpoch } from "../src/multiplayer/authoritativeProtocol.js";
import { encodeWorldPoses } from "../src/multiplayer/worldSnapshotCodec.js";

// Bound concurrent map decoding and physics. Each race has a separate worker,
// keeping lobby/socket traffic responsive during GLB preparation and stepping.
// A free/low-memory host must not restore two physics worlds simultaneously.
const MAX_ACTIVE_RACES = 1;
const workers = new Set();
const stopping = new Map();
let lastRacePeakRss = 0;
export function raceRuntimeMetrics() {
    return {
        active: workers.size,
        rssMiB: Math.round(process.memoryUsage.rss() / 1048576),
        combinedRssMiB: Math.round(Math.max(process.memoryUsage.rss(),
            ...[...workers].map((worker) => worker.combinedRss())) / 1048576),
        lastRacePeakMiB: Math.round(lastRacePeakRss / 1048576),
    };
}

function stopWorker(a) {
    if (!a) return;
    clearTimeout(a.timer);
    clearInterval(a.memoryMonitor);
    const worker = a.worker;
    if (worker && !stopping.has(worker)) {
        const done = worker.terminate().finally(() => stopping.delete(worker));
        stopping.set(worker, done);
    }
}

export function abortRace(room, io, reason) {
    const a = room.race;
    room.race = null;
    room.status = "waiting";
    stopWorker(a);
    for (const p of room.players.values()) p.ready = false;
    io.to(room.code).emit("race:abort", reason);
}

function publishResults(room, a, io, message, clearReady, broadcastRoom) {
    io.to(room.code).emit("race:standings", { id: a.id, rows: message.rows });
    io.to(room.code).emit("race:results", {
        id: a.id, complete: message.complete,
        results: message.rows.map((p, i) => ({
            id: p.id, name: p.name, status: p.status,
            time: p.status === "FINISHED" ? p.clock : null,
            best: p.best, top: p.top, survivor: p.survivor,
            position: p.status === "FINISHED" ? i + 1 : null,
        })),
    });
    if (message.complete) {
        room.race = null;
        room.status = "waiting";
        stopWorker(a);
        clearReady(room);
        broadcastRoom(room);
    }
}

export function installRaceEvents(socket, { io, getRoom, broadcastRoom, clearReady, preparedAssets }) {
    socket.on("race:protocol", (ack) => { if (typeof ack === "function") ack(PROTOCOL); });
    socket.on("race:clock", (ack) => { if (typeof ack === "function") ack(monotonicEpoch()); });

    socket.on("race:start", async (ack) => {
        if (typeof ack !== "function") return;
        // A completed/cancelled worker still owns its memory until termination.
        // Briefly wait for that slot rather than rejecting an immediate rematch.
        if (workers.size >= MAX_ACTIVE_RACES && stopping.size) {
            await Promise.race([...stopping.values(), new Promise((resolve) => setTimeout(resolve, 1000))]);
        }
        // Re-read room state after the asynchronous wait (host may have left).
        const r = getRoom(socket);
        if (!r || r.hostId !== socket.id || r.status !== "waiting" ||
            r.players.size < 2 || ![...r.players.values()].every((p) => p.ready))
            return ack({ ok: false, error: "Host and at least two ready players required." });
        if (workers.size >= MAX_ACTIVE_RACES)
            return ack({ ok: false, error: "Simulation capacity reached. Try again shortly." });
        const players = [...r.players.values()].map((p, slot) => ({
            id: p.id, callSign: p.callSign, car: p.car, slot,
        }));
        const a = {
            id: crypto.randomUUID(), players, slots: new Map(players.map((p) => [p.id, p.slot])),
            loaded: new Set(), ready: false, stage: "Preparing server track", inputBuckets: new Map(), departed: new Set(),
            inputDiagnostics: { received: 0, rateLimited: 0, decoded: 0 },
            snapshotLastAt: 0, snapshotIntervalTotalMs: 0, snapshotIntervalCount: 0, snapshotIntervalMaxMs: 0,
        };
        try {
            a.worker = new RaceProcess({ map: r.map, players, laps: r.laps, preparedAssets });
        } catch (error) {
            console.error("Race worker creation failed", error);
            return ack({ ok: false, error: "Unable to start race simulation." });
        }
        workers.add(a.worker);
        r.race = a;
        r.status = "loading";
        const fail = (reason) => {
            if (r.race !== a) return;
            abortRace(r, io, reason);
            broadcastRoom(r);
        };
        // Defense in depth, not a substitute for reducing allocation size.
        // Sample native RSS independently of the simulation heartbeat.
        a.memoryMonitor = setInterval(() => {
            const combined = a.worker.combinedRss();
            if (combined > RACE_RSS_LIMIT) {
                console.error("Race memory pressure:", { map: r.map, combinedRss: combined });
                fail("Server memory limit reached. The race was stopped safely.");
            }
        }, 200);
        a.publishLoading = () => {
            if (r.race !== a || r.status !== "loading") return;
            io.to(r.code).emit("race:loading", {
                id: a.id, ready: a.ready, stage: a.stage,
                loaded: a.loaded.size, total: players.length,
            });
        };
        a.tryStart = () => {
            if (r.race !== a || r.status !== "loading" || !a.ready || a.loaded.size !== players.length) return;
            clearTimeout(a.timer);
            r.status = "running";
            a.epoch = monotonicEpoch() + 1000;
            const startAt = a.epoch + GREEN_TICK * TICK_MS;
            io.to(r.code).emit("race:go", { id: a.id, epoch: a.epoch, startAt });
            a.worker.postMessage({ type: "start", epoch: a.epoch });
            // Independent watchdog for a stuck or crashed simulation worker.
            a.lastHeartbeat = performance.now();
            const watchdog = () => {
                if (r.race !== a) return;
                if (performance.now() - a.lastHeartbeat > 5000) fail("Race simulation stopped responding.");
                else a.timer = setTimeout(watchdog, 1000);
            };
            a.timer = setTimeout(watchdog, 1000);
            broadcastRoom(r);
        };
        a.worker.on("message", (message) => {
            if (r.race !== a) return;
            a.lastHeartbeat = performance.now();
            if (message.type === "error") {
                console.error("Race simulation error:", { map: r.map, stage: a.stage, tick: message.tick, rss: message.rss, error: message.message });
                return fail(message.message?.startsWith("Prepared race asset")
                    ? "Server collision assets unavailable. The service must be rebuilt."
                    : message.message?.startsWith("Simulation exceeded its tick budget")
                        ? "Server could not sustain the simulation tick rate."
                        : "The race simulation failed. Please retry.");
            }
            if (message.type === "loading") {
                a.stage = message.stage;
                a.publishLoading();
                return;
            }
            if (message.type === "ready") {
                console.log("Race simulation ready:", { map: r.map, players: players.length, rss: a.worker.combinedRss() });
                a.ready = true;
                a.stage = "Server ready";
                a.publishLoading();
                a.tryStart();
                return;
            }
            if (r.status !== "running") return;
            if (message.type === "metrics") {
                console.log("[VX_DIAG] Race:", {
                    map: r.map,
                    players: players.length,
                    ...message,
                    mainRssMiB: Math.round(process.memoryUsage.rss() / 1048576),
                    combinedRssMiB: Math.round(a.worker.combinedRss() / 1048576),
                    pendingInputDrivers: a.worker.pendingInputs.size,
                    inputIpcBusy: a.worker.inputBusy,
                    inputIngress: { ...a.inputDiagnostics },
                    snapshotIntervalAvgMs: a.snapshotIntervalCount
                        ? Number((a.snapshotIntervalTotalMs / a.snapshotIntervalCount).toFixed(2)) : 0,
                    snapshotIntervalMaxMs: Number(a.snapshotIntervalMaxMs.toFixed(2)),
                });
                a.inputDiagnostics = { received: 0, rateLimited: 0, decoded: 0 };
                a.snapshotIntervalTotalMs = a.snapshotIntervalCount = a.snapshotIntervalMaxMs = 0;
                return;
            }
            if (message.type === "snapshot") {
                const snapshotAt = performance.now();
                if (a.snapshotLastAt) {
                    const interval = snapshotAt - a.snapshotLastAt;
                    a.snapshotIntervalTotalMs += interval;
                    a.snapshotIntervalCount++;
                    a.snapshotIntervalMaxMs = Math.max(a.snapshotIntervalMaxMs, interval);
                }
                a.snapshotLastAt = snapshotAt;
                // Replace stale queued snapshots with the newest available sample.
                a.latest = message;
                if (a.flushPending) return;
                a.flushPending = true;
                setImmediate(() => {
                    a.flushPending = false;
                    if (r.race !== a) return;
                    const latest = a.latest;
                    a.latest = null;
                    const drivers = latest.drivers.filter((d) => !a.departed.has(d.id));
                    const packet = encodeWorldPoses(drivers, a.slots);
                    for (const d of drivers) {
                        const peer = io.sockets.sockets.get(d.id);
                        if (!peer?.connected || !peer.conn.transport.writable) continue;
                        peer.volatile.emit("race:snapshot:v7", {
                            id: a.id, tick: latest.tick, captured: latest.captured,
                            own: d.state, progress: d.progress, impact: d.impact, packet,
                        });
                    }
                });
            } else if (message.type === "standings") {
                io.to(r.code).volatile.emit("race:standings", { id: a.id, rows: message.rows });
            } else if (message.type === "results") {
                publishResults(r, a, io, message, clearReady, broadcastRoom);
            }
        });
        a.worker.on("error", (error) => { console.error(error); fail("Race worker failed."); });
        a.worker.on("exit", (code, signal) => {
            workers.delete(a.worker);
            lastRacePeakRss = a.worker.peakCombinedRss;
            console.log("Race simulation released:", { map: r.map, code, signal,
                peakRss: lastRacePeakRss, lobbyRss: process.memoryUsage.rss() });
            fail("Race simulation stopped. Please retry.");
        });
        a.timer = setTimeout(() => fail(a.ready
            ? "Race loading timed out waiting for " + players.filter((p) => !a.loaded.has(p.id)).map((p) => p.callSign).join(", ") + "."
            : "Server track preparation timed out. Please retry."), 120000);
        broadcastRoom(r);
        io.to(r.code).emit("race:prepare", {
            protocol: PROTOCOL, id: a.id, laps: r.laps, weather: r.weather, map: r.map, players,
        });
        a.publishLoading();
        ack({ ok: true });
    });

    socket.on("race:loaded", (d, ack) => {
        const respond = (value) => { if (typeof ack === "function") ack(value); };
        const r = getRoom(socket), a = r?.race;
        if (r?.status !== "loading" || !a || d?.id !== a.id || d.protocol !== PROTOCOL ||
            d.car !== r.players.get(socket.id)?.car) {
            respond({ ok: false, error: "Race readiness is outdated or incompatible." });
            return;
        }
        a.loaded.add(socket.id);
        respond({ ok: true });
        a.publishLoading();
        a.tryStart();
    });

    socket.on("race:input:v7", (d) => {
        const r = getRoom(socket), a = r?.race;
        if (r?.status !== "running" || d?.id !== a?.id || a.departed.has(socket.id)) return;
        a.inputDiagnostics.received++;
        const now = performance.now();
        let bucket = a.inputBuckets.get(socket.id);
        if (!bucket) { bucket = { tokens: 12, now }; a.inputBuckets.set(socket.id, bucket); }
        bucket.tokens = Math.min(12, bucket.tokens + (now - bucket.now) * 0.09);
        bucket.now = now;
        if (bucket.tokens < 1) {
            a.inputDiagnostics.rateLimited++;
            return;
        }
        bucket.tokens--;
        const commands = decodeInputs(d.packet);
        if (commands) {
            a.inputDiagnostics.decoded++;
            a.worker.postMessage({ type: "inputs", id: socket.id, commands });
        }
    });

    socket.on("race:cancel", (d) => {
        const r = getRoom(socket);
        if (r?.status !== "loading" || d?.id !== r.race?.id) return;
        const name = r.players.get(socket.id)?.callSign ?? "A driver";
        const reason = d.reason === "track-not-ready" ? name + " has not finished loading the track."
            : d.reason === "client-preparation" ? name + " could not prepare the vehicle or connection."
            : d.reason === "timeout" ? name + " timed out preparing the race."
            : "Race loading cancelled by " + name + ".";
        abortRace(r, io, reason);
        broadcastRoom(r);
    });
}

export function departRace(r, io, id) {
    const a = r.race;
    if (!a || a.departed.has(id)) return;
    const player = a.players.find((p) => p.id === id);
    if (!player) return;
    a.departed.add(id);
    a.worker.postMessage({ type: "depart", id });
    io.to(r.code).emit("race:peer-left", { id: a.id, peer: id, name: player.callSign });
    if (a.departed.size === a.players.length) {
        r.race = null;
        r.status = "waiting";
        stopWorker(a);
    }
}
