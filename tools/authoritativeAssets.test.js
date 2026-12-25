import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, rename, rm, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { CACHE_DIR, preparedSources, loadRaceAssets, verifyPreparedManifest } from "../server/simulation/preparedAssets.js";
import { AuthoritativeRace } from "../server/simulation/authoritativeRace.js";
import { GREEN_TICK, ONLINE_HZ, TICK_MS } from "../src/multiplayer/authoritativeProtocol.js";
import { VEHICLES } from "../src/vehicles/vehicleLoader.js";

const required = ["public/assets/maps/chamonix/map.glb", "public/assets/maps/pacific-rush/tahiti_maze.glb",
    ...VEHICLES.map((v) => "public" + v.url)];
if (!required.every(existsSync)) {
    if (process.env.CI || process.argv.includes("--required"))
        throw Error("Actual VelocityX GLB assets are required for the asset smoke test");
    console.log("Actual asset smoke test skipped: public GLBs absent in this workspace.");
} else {
    const verified = await verifyPreparedManifest({ production: Boolean(process.env.VX_TEST_PRODUCTION) });
    if (process.env.VX_TEST_PRODUCTION) {
        // Copy the actual production artifacts and code to a fresh directory
        // with new timestamps, without public/ (as a deploy archive can do).
        const deployed = await mkdtemp(join(tmpdir(), "vx-real-deploy-"));
        try {
            const files = [...new Set(["chamonix", "pacific-rush", "cars"].flatMap(preparedSources))];
            for (const source of files) {
                const file = source.startsWith("public/") ? "dist/" + source.slice(7) : source;
                const destination = join(deployed, file);
                await mkdir(dirname(destination), { recursive: true });
                await cp(file, destination);
                await utimes(destination, 10000, 10000);
            }
            await cp(CACHE_DIR, join(deployed, "dist/vx-server-assets"), { recursive: true });
            assert.deepEqual(await verifyPreparedManifest({ root: deployed, production: true }), verified);
            console.log("Real production collision artifact relocation passed (new directory, new timestamps, no public/).");
        } finally {
            await rm(deployed, { recursive: true, force: true });
        }
        const missing = join(CACHE_DIR, "manifest.json");
        await rename(missing, missing + ".test");
        try {
            const startup = spawnSync(process.execPath, ["server/index.js"], {
                env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8", timeout: 10000,
            });
            assert.equal(startup.status, 1);
            assert.match(startup.stderr, /Server startup refused: Prepared race asset manifest/);
            console.log("Incomplete production deploy rejected before the HTTP server opened.");
        } finally {
            await rename(missing + ".test", missing);
        }
    }
    for (const map of ["pacific-rush", "chamonix"]) {
        const packBytes = (await stat(join(CACHE_DIR, map + ".v8"))).size;
        assert.ok(packBytes <= 32 * 1024 * 1024, map + " collision pack exceeds the 32 MiB compact pack budget");
        console.log(map + " collision pack: " + (packBytes / 1024 / 1024).toFixed(2) + " MiB.");
        const started = performance.now();
        const players = VEHICLES.slice(0, 8).map((v, slot) => ({ id: String(slot), callSign: v.name, car: v.id, slot }));
        const assets = await loadRaceAssets(map, [...players, { car: VEHICLES[8].id }], undefined, verified);
        assert.equal(assets.prepared, true, "build-time cache must be used");
        const race = new AuthoritativeRace({ ...assets, players, laps: 1 });
        try {
            console.log(map + " restore RSS: " + (process.memoryUsage.rss() / 1024 / 1024).toFixed(2) + " MiB.");
            assert.equal(assets.cars.size, 9);
            assert.ok(assets.physics.colliderCount > 0);
            const grid = race.snapshot(0).drivers;
            assert.equal(grid.length, 8);
            const initialPositions = new Map(grid.map((d) => [d.id, d.state.p]));
            const tickTimes = [];
            for (let tick = 1; tick <= GREEN_TICK + ONLINE_HZ * 4; tick++) {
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
            assert.ok(mean < TICK_MS, "average server tick fits online tick budget");
            console.log(map + " prepared actual 8-car map + all 9 car hulls restored, simulation smoke passed in " +
                ((performance.now() - started) / 1000).toFixed(2) + " s; mean " + mean.toFixed(2) + " ms; p95 " + p95.toFixed(2) + " ms; p99 " + p99.toFixed(2) + " ms; max " + tickTimes.at(-1).toFixed(2) + " ms.");
        } finally { race.dispose(); }
    }
}
