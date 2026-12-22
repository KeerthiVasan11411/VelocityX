import { getHeapCodeStatistics } from "node:v8";
import { verifyPreparedManifest, loadRaceAssets } from "../server/simulation/preparedAssets.js";
import { AuthoritativeRace } from "../server/simulation/authoritativeRace.js";
import { ONLINE_HZ, GREEN_TICK } from "../src/multiplayer/authoritativeProtocol.js";
const map = process.argv[2] || "chamonix";
const mib = (n) => +(n / 1048576).toFixed(2);
const report = (stage) => {
    const m = process.memoryUsage(), code = getHeapCodeStatistics();
    console.log("PROFILE", JSON.stringify({ map, flags: process.execArgv, stage,
        rss: mib(m.rss), heap: mib(m.heapUsed), external: mib(m.external), buffers: mib(m.arrayBuffers),
        code: mib(code.code_and_metadata_size), bytecode: mib(code.bytecode_and_metadata_size) }));
};
const players = [
    { id: "a", callSign: "A", car: "executive-sedan", slot: 0 },
    { id: "b", callSign: "B", car: "sport-sedan", slot: 1 },
];
report("import");
const verified = await verifyPreparedManifest();
report("manifest");
const assets = await loadRaceAssets(map, players, report, verified);
report("loaded");
const race = new AuthoritativeRace({ ...assets, players, laps: 3 });
report("grid");
let peak = 0;
try {
    for (let tick = 1; tick <= GREEN_TICK + ONLINE_HZ * 10; tick++) {
        for (const p of players) race.accept(p.id, [{ tick, mask: 1 }]);
        race.step(tick);
        race.snapshot(0);
        if ([1, 2, 3, 5, 10, 30, 60, 120, 150, 180, 300, 450].includes(tick)) report("tick-" + tick);
        peak = Math.max(peak, process.memoryUsage.rss());
        // Yield just as the real-time worker does, allowing asynchronous
        // WASM compilation and normal GC, rather than measuring a tight loop.
        if (tick % 5 === 0) await new Promise((resolve) => setTimeout(resolve, 1));
    }
    await new Promise((resolve) => setTimeout(resolve, 1000)); report("after-compilation");
    console.log("PROFILE PEAK", map, process.execArgv.join(" "), mib(peak));
} finally { race.dispose(); report("disposed"); }
