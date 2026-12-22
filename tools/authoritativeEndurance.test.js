import assert from "node:assert/strict";
import { verifyPreparedManifest, loadRaceAssets } from "../server/simulation/preparedAssets.js";
import { AuthoritativeRace } from "../server/simulation/authoritativeRace.js";
import { ONLINE_HZ, GREEN_TICK } from "../src/multiplayer/authoritativeProtocol.js";

// Accelerate 30 minutes of actual Rapier ticks, including snapshots and the
// timeout lifecycle, without pretending this is a 30-minute WAN benchmark.
const map = process.argv[2] || "chamonix";
const players = [
    { id: "a", callSign: "A", car: "executive-sedan", slot: 0 },
    { id: "b", callSign: "B", car: "sport-sedan", slot: 1 },
];
const assets = await loadRaceAssets(map, players, undefined, await verifyPreparedManifest());
const race = new AuthoritativeRace({ ...assets, players, laps: 5 });
globalThis.gc?.();
const end = GREEN_TICK + ONLINE_HZ * 60 * 30;
let peak = process.memoryUsage.rss();
const started = performance.now();
try {
    for (let tick = 1; tick <= end; tick++) {
        for (const p of players) race.accept(p.id, [{ tick, mask: tick < GREEN_TICK + ONLINE_HZ * 6 ? 1 : 2 }]);
        race.step(tick);
        const snapshot = race.snapshot(0);
        assert.ok(snapshot.drivers.every((d) => d.state.p.every(Number.isFinite)));
        if (tick % 300 === 0) peak = Math.max(peak, process.memoryUsage.rss());
        if (tick % 900 === 0) await new Promise((resolve) => setImmediate(resolve));
    }
    assert.ok(race.complete, "30-minute race timeout releases match");
    assert.ok(peak < 325 * 1048576, "simulation child alone exceeded memory budget");
    console.log("PHYSICS ENDURANCE PASS", JSON.stringify({ map, ticks: end, simulatedMinutes: 30,
        elapsedMs: Math.round(performance.now() - started), peakMiB: Math.round(peak / 1048576) }));
} finally { race.dispose(); }
