import { spawnSync } from "node:child_process";
import {
    copyFileSync,
    existsSync,
    mkdtempSync,
    renameSync,
    rmSync,
    statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const assets = [
    "public/assets/maps/chamonix/map.glb",
    "public/assets/maps/pacific-rush/tahiti_maze.glb",
    "public/assets/vehicles/executive-sedan.glb",
    "public/assets/vehicles/sport-sedan.glb",
    "public/assets/vehicles/luxury-limousine.glb",
    "public/assets/vehicles/boxy-off-roader.glb",
    "public/assets/vehicles/muscle-coupe.glb",
    "public/assets/vehicles/retro-city-car.glb",
    "public/assets/vehicles/electric-fastback.glb",
    "public/assets/vehicles/mid-engine-supercar.glb",
    "public/assets/vehicles/rear-engine-sports-coupe.glb",
];

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const tempRoot = mkdtempSync(join(tmpdir(), "velocityx-meshopt-"));
const staged = [];

function runGltfTransform(args) {
    const result = spawnSync(
        npx,
        ["--yes", "@gltf-transform/cli", ...args],
        {
            cwd: root,
            stdio: "inherit",
            shell: process.platform === "win32",
        }
    );

    if (result.error) throw result.error;
    if (result.status !== 0) {
        throw new Error(`glTF Transform failed: ${args.join(" ")}`);
    }
}

try {
    for (const relativePath of assets) {
        const source = resolve(root, relativePath);
        if (!existsSync(source)) {
            throw new Error(`Required GLB asset not found: ${relativePath}`);
        }

        const output = join(tempRoot, basename(source) + ".meshopt.glb");

        // Meshopt changes only binary geometry encoding. It does not simplify
        // meshes, alter materials, resize textures, or change collision data.
        runGltfTransform(["meshopt", source, output, "--level", "high"]);
        runGltfTransform(["validate", output]);

        const before = statSync(source).size;
        const after = statSync(output).size;
        staged.push({ source, output, relativePath, before, after, smaller: after < before });
    }

    // Do not replace any originals until every optimized asset has validated.
    for (let i = 0; i < staged.length; i++) {
        const item = staged[i];
        if (!item.smaller) continue;

        const backup = join(tempRoot, `original-${i}-${basename(item.source)}`);
        copyFileSync(item.source, backup);
        try {
            copyFileSync(item.output, item.source);
            rmSync(backup, { force: true });
        } catch (error) {
            copyFileSync(backup, item.source);
            throw error;
        }
    }

    const beforeTotal = staged.reduce((sum, item) => sum + item.before, 0);
    const afterTotal = staged.reduce(
        (sum, item) => sum + (item.smaller ? item.after : item.before),
        0
    );

    for (const item of staged) {
        const finalSize = item.smaller ? item.after : item.before;
        const status = item.smaller ? "compressed" : "kept original (no size saving)";
        console.log(
            `${status}: ${item.relativePath} | ${(item.before / 1048576).toFixed(2)} MB -> ${(finalSize / 1048576).toFixed(2)} MB`
        );
    }

    console.log(
        `Total: ${(beforeTotal / 1048576).toFixed(2)} MB -> ${(afterTotal / 1048576).toFixed(2)} MB | saved ${((beforeTotal - afterTotal) / 1048576).toFixed(2)} MB`
    );
} finally {
    rmSync(tempRoot, { recursive: true, force: true });
}
