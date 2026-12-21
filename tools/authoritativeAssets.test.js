import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { loadRaceAssets } from "../server/simulation/loadAssets.js";
import { AuthoritativeRace } from "../server/simulation/authoritativeRace.js";
import { GREEN_TICK } from "../src/multiplayer/authoritativeProtocol.js";
import { VEHICLES } from "../src/vehicles/vehicleLoader.js";

const required = ["public/assets/maps/chamonix/map.glb", "public/assets/maps/pacific-rush/tahiti_maze.glb",
    ...VEHICLES.map((v) => "public" + v.url)];
if (!required.every(existsSync)) {
    if (process.env.CI || process.argv.includes("--required"))
        throw Error("Actual VelocityX GLB assets are required for the asset smoke test");
    console.log("Actual asset smoke test skipped: public GLBs absent in this workspace.");
} else {
    for (const map of ["pacific-rush", "chamonix"]) {
        const started = performance.now();
        const players = VEHICLES.slice(0, 8).map((v, slot) => ({ id: String(slot), callSign: v.name, car: v.id, slot }));
        const assets = await loadRaceAssets(map, [...players, { car: VEHICLES[8].id }]);
        assert.equal(assets.prepared, true, "build-time cache must be used");
        const race = new AuthoritativeRace({ ...assets, players, laps: 1 });
        try {
            assert.equal(assets.cars.size, 9);
            assert.ok(assets.physics.colliderCount > 0);
            const grid = race.snapshot(0).drivers;
            assert.equal(grid.length, 8);
            const initialPositions = new Map(grid.map((d) => [d.id, d.state.p]));
            const tickTimes = [];
            for (let tick = 1; tick <= GREEN_TICK + 120; tick++) {
                for (const p of players) race.accept(p.id, [{ tick, mask: 1 }]);
                const begin = performance.now();
                race.step(tick);
                tickTimes.push(performance.now() - begin);
            }
            const snapshot = race.snapshot(0);
            assert.ok(snapshot.drivers.every((d) => d.state.p.every(Number.isFinite)));
            assert.ok(snapshot.drivers.some((d) =>
                Math.hypot(d.state.p[0] - initialPositions.get(d.id)[0], d.state.p[2] - initialPositions.get(d.id)[2]) > 0.5));
            assert.ok(snapshot.drivers.every((d) => d.state.p[1] > assets.track.minY - 30));
            tickTimes.sort((a, b) => a - b);
            const p95 = tickTimes[Math.floor(tickTimes.length * 0.95)];
            const p99 = tickTimes[Math.floor(tickTimes.length * 0.99)];
            const mean = tickTimes.reduce((a, b) => a + b, 0) / tickTimes.length;
            assert.ok(mean < 1000 / 120, "average server tick fits 120 Hz budget");
            console.log(map + " prepared actual 8-car map + all 9 car hulls restored, simulation smoke passed in " +
                ((performance.now() - started) / 1000).toFixed(2) + " s; mean " + mean.toFixed(2) + " ms; p95 " + p95.toFixed(2) + " ms; p99 " + p99.toFixed(2) + " ms; max " + tickTimes.at(-1).toFixed(2) + " ms.");
        } finally { race.dispose(); }
    }
}
