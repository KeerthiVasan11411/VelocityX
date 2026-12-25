import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { VEHICLES } from "../src/vehicles/vehicleLoader.js";
import { CACHE_DIR, MAP_FILES, cacheMap, cacheCars, writePreparedManifest, verifyPreparedManifest } from "../server/simulation/preparedAssets.js";

const job = process.argv[2];
if (job === "--cars") {
    const { loadCarPhysics } = await import("../server/simulation/loadAssets.js");
    const cars = await loadCarPhysics(VEHICLES.map((v) => ({ car: v.id })));
    await cacheCars(cars);
    console.log("Prepared " + cars.size + " vehicle collision hulls.");
} else if (job && Object.hasOwn(MAP_FILES, job)) {
    const { loadMapPhysics } = await import("../server/simulation/loadAssets.js");
    const assets = await loadMapPhysics(job);
    try {
        await cacheMap(job, assets);
        console.log("Prepared compact collision meshes for " + job + ": " + assets.physics.colliderCount + " colliders.");
    } finally {
        assets.physics.world.free();
    }
} else {
    const files = [...Object.values(MAP_FILES), ...VEHICLES.map((v) => v.url)].map((path) => "public" + path);
    if (!files.every(existsSync)) {
        if (process.env.CI || process.env.RENDER || process.argv.includes("--required")) throw Error("Production physics preparation requires all trusted GLBs");
        console.log("Skipping prepared race assets: trusted GLBs unavailable in this checkout.");
    } else {
        if (process.argv.includes("--ensure")) {
            try {
                await verifyPreparedManifest();
                console.log("Reusing verified build-time collision packs.");
                process.exit(0);
            } catch (error) {
                console.log("Preparing fresh collision packs:", error.message);
            }
        }
        // Invalidate the previous manifest before modifying any packs.
        await rm(join(CACHE_DIR, "manifest.json"), { force: true });
        // Each bake uses its own process so decoded model/texture and WASM
        // memory is reclaimed before preparing the next map.
        for (const kind of [...Object.keys(MAP_FILES), "--cars"]) {
            const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), kind], { stdio: "inherit" });
            if (result.status !== 0) throw Error("Physics preparation failed for " + kind);
        }
        await writePreparedManifest();
        await verifyPreparedManifest({ production: process.argv.includes("--production") });
        console.log("Production collision manifest verified: all map/car packs and source checksums.");
    }
}
