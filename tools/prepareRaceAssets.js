import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { VEHICLES } from "../src/vehicles/vehicleLoader.js";
import { MAP_FILES, cacheMap, cacheCars } from "../server/simulation/preparedAssets.js";
import { loadMapPhysics, loadCarPhysics } from "../server/simulation/loadAssets.js";

const job = process.argv[2];
if (job === "--cars") {
    const cars = await loadCarPhysics(VEHICLES.map((v) => ({ car: v.id })));
    await cacheCars(cars);
    console.log("Prepared " + cars.size + " vehicle collision hulls.");
} else if (job && Object.hasOwn(MAP_FILES, job)) {
    const assets = await loadMapPhysics(job);
    try {
        await cacheMap(job, assets);
        console.log("Prepared static Rapier snapshot for " + job + ": " + assets.physics.colliderCount + " colliders.");
    } finally {
        assets.physics.world.free();
    }
} else {
    const files = [...Object.values(MAP_FILES), ...VEHICLES.map((v) => v.url)].map((path) => "public" + path);
    if (!files.every(existsSync)) {
        if (process.env.CI) throw Error("Production physics preparation requires all trusted GLBs");
        console.log("Skipping prepared race assets: trusted GLBs unavailable in this checkout.");
    } else {
        // Each bake uses its own process so decoded model/texture and WASM
        // memory is reclaimed before preparing the next map.
        for (const kind of [...Object.keys(MAP_FILES), "--cars"]) {
            const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), kind], { stdio: "inherit" });
            if (result.status !== 0) throw Error("Physics preparation failed for " + kind);
        }
    }
}
