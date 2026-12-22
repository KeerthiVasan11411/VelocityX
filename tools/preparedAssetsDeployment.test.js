import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, writeFile, readFile, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { serialize } from "node:v8";
import {
    PACK_SCHEMA, preparedSources, sourceSignature, writePreparedManifest, verifyPreparedManifest, loadRaceAssets,
} from "../server/simulation/preparedAssets.js";

const kinds = ["chamonix", "pacific-rush", "cars"];
const sources = [...new Set(kinds.flatMap(preparedSources))];
const workspace = await mkdtemp(join(tmpdir(), "vx-deployment-"));
const build = join(workspace, "build"), deployed = join(workspace, "deployed");
const packDir = (root) => join(root, "dist", "vx-server-assets");
const manifestPath = (root) => join(packDir(root), "manifest.json");
const write = async (file, data) => {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, data);
};

try {
    // Synthetic content exercises the deployment contract without requiring
    // the full art assets. Real Rapier collision restoration is tested separately.
    for (const file of sources) {
        const bytes = "trusted fixture: " + file;
        await write(join(build, file), bytes);
        if (file.startsWith("public/")) await write(join(build, "dist", file.slice(7)), bytes);
    }
    for (const kind of kinds) {
        const signature = await sourceSignature(kind, { root: build });
        await write(join(packDir(build), kind + ".v8"), serialize({
            schema: PACK_SCHEMA, kind, signature, data: { fixture: true },
        }));
    }
    await writePreparedManifest({ root: build });
    const expected = await verifyPreparedManifest({ root: build, production: true });
    await cp(build, deployed, { recursive: true, preserveTimestamps: false });
    await rm(join(deployed, "public"), { recursive: true });
    const map = join(deployed, "dist/assets/maps/chamonix/map.glb");
    const code = join(deployed, "src/physics/vehiclePhysics.js");
    // Simulate a build archive extracted elsewhere with different mtimes.
    await utimes(map, 10000, 10000);
    await utimes(code, 20000, 20000);
    for (const kind of kinds) await utimes(join(packDir(deployed), kind + ".v8"), 30000, 30000);
    assert.deepEqual(await verifyPreparedManifest({ root: deployed, production: true }), expected);

    const file = join(packDir(deployed), "chamonix.v8");
    const pack = await readFile(file);
    const corrupted = Buffer.from(pack);
    corrupted[0] ^= 1;
    await writeFile(file, corrupted);
    await assert.rejects(verifyPreparedManifest({ root: deployed, production: true }), /checksum mismatch/);
    await rm(file);
    await assert.rejects(verifyPreparedManifest({ root: deployed, production: true }), /chamonix.*ENOENT/);
    await writeFile(file, pack);

    const bytes = await readFile(map);
    const changed = Buffer.from(bytes);
    changed[0] ^= 1;
    await writeFile(map, changed);
    await assert.rejects(verifyPreparedManifest({ root: deployed, production: true }), /source content mismatch.*map\.glb/);
    await writeFile(map, bytes);
    assert.deepEqual(await verifyPreparedManifest({ root: deployed, production: true }), expected);
    await rm(manifestPath(deployed));
    await assert.rejects(verifyPreparedManifest({ root: deployed, production: true }), /manifest.*ENOENT/);

    // The runtime cannot fall back to rebuilding raw map geometry, even if
    // a caller supplies an outdated/empty startup digest set.
    await assert.rejects(loadRaceAssets("chamonix", [], undefined, {}), /not verified at server startup/);
    console.log("Deployment manifest regression passed: relocated build, changed timestamps, served GLBs, missing/corrupt packs, same-size source change, and no runtime rebuild.");
} finally {
    await rm(workspace, { recursive: true, force: true });
}
