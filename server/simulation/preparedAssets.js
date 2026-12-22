import { readFile, writeFile, mkdir, rename, stat, open } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { serialize, deserialize } from "node:v8";
import { VEHICLES } from "../../src/vehicles/vehicleCatalog.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
// Keep the entire production artifact together. Express never serves this
// private directory; the HTTP server exposes only index.html and dist/assets.
export const CACHE_DIR = join(ROOT, "dist", "vx-server-assets");
export const PACK_SCHEMA = 3;
const SCHEMA = PACK_SCHEMA;
const MAX_PACK_BYTES = 32 * 1024 * 1024;
const cacheDir = (root) => join(root, "dist", "vx-server-assets");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function hashFile(file) {
    const hash = createHash("sha256");
    const handle = await open(file, "r");
    // Each manifest verification streams hundreds of MiB of GLBs. Reuse a
    // single bounded buffer instead of allocating a new Buffer per chunk.
    const chunk = Buffer.allocUnsafe(256 * 1024);
    try {
        for (;;) {
            const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
            if (!bytesRead) break;
            hash.update(chunk.subarray(0, bytesRead));
        }
        return hash.digest("hex");
    } finally { await handle.close(); }
}

export const MAP_FILES = Object.freeze({
    chamonix: "/assets/maps/chamonix/map.glb",
    "pacific-rush": "/assets/maps/pacific-rush/tahiti_maze.glb",
});
const KINDS = [...Object.keys(MAP_FILES), "cars"];
const COMMON_SOURCES = [
    "package-lock.json", "server/simulation/preparedAssets.js", "server/simulation/loadAssets.js",
    "src/physics/vehiclePhysics.js", "src/vehicles/bodyCollision.js", "src/vehicles/vehicleLoader.js",
    "src/vehicles/vehicleCatalog.js",
];
export function preparedSources(kind) {
    if (!KINDS.includes(kind)) throw Error("Invalid prepared asset kind");
    return kind === "cars"
        ? [...COMMON_SOURCES, ...VEHICLES.map((v) => "public" + v.url)]
        : [...COMMON_SOURCES, "public" + MAP_FILES[kind], "src/maps/trackGeometry.js",
            "src/maps/chamonix/chamonix.js", "src/maps/chamonix/spawn.js",
            "src/maps/pacificRush/pacificRush.js", "src/maps/pacificRush/spawn.js",
            "src/physics/roadSafety.js"];
}
// A deployment may re-extract the exact same bytes with different timestamps.
// Compare content, not mtime, inode, absolute checkout path or permissions.
// Build from public/ and validate the served dist/ assets in production.
export async function sourceSignature(kind, { root = ROOT, production = false } = {}) {
    const entries = [];
    for (const file of preparedSources(kind)) {
        const relative = production && file.startsWith("public/") ? "dist/" + file.slice(7) : file;
        try {
            entries.push([file, await hashFile(join(root, relative))]);
        } catch (error) {
            throw Error("Cannot fingerprint " + relative + ": " + error.message, { cause: error });
        }
    }
    return entries;
}

async function atomicWrite(path, bytes) {
    await writeFile(path + ".tmp", bytes);
    await rename(path + ".tmp", path);
}

function packError(kind, reason) {
    return Error("Prepared race asset " + kind + ": " + reason +
        ". Run npm ci && npm run build before starting VelocityX.");
}

// The manifest is generated only after every collision pack has completed.
// Both the source hashes and the entire pack hash are checked at startup.
// Once checked, workers receive only those trusted digests, so they never
// hash tens of megabytes of visual GLBs or construct raw map geometry per race.
export async function writePreparedManifest({ root = ROOT } = {}) {
    const packs = {};
    for (const kind of KINDS) {
        const path = join(cacheDir(root), kind + ".v8");
        if ((await stat(path)).size > MAX_PACK_BYTES) throw packError(kind, "exceeds 32 MiB compact pack budget");
        const bytes = await readFile(path);
        const packet = deserialize(bytes);
        if (packet.schema !== SCHEMA || packet.kind !== kind ||
            JSON.stringify(packet.signature) !== JSON.stringify(await sourceSignature(kind, { root }))) {
            throw packError(kind, "invalid or stale bake");
        }
        packs[kind] = { sha256: digest(bytes), signature: packet.signature };
    }
    await atomicWrite(join(cacheDir(root), "manifest.json"), JSON.stringify({ schema: SCHEMA, packs }));
}

export async function verifyPreparedManifest({ root = ROOT, production = false } = {}) {
    let manifest;
    try {
        manifest = JSON.parse(await readFile(join(cacheDir(root), "manifest.json"), "utf8"));
    } catch (error) {
        throw packError("manifest", error.message);
    }
    if (manifest?.schema !== SCHEMA || !manifest.packs) throw packError("manifest", "unsupported schema");
    const verified = {};
    for (const kind of KINDS) {
        const entry = manifest.packs[kind];
        if (!entry || !/^[a-f0-9]{64}$/.test(entry.sha256 ?? "") || !Array.isArray(entry.signature))
            throw packError(kind, "missing manifest entry");
        let actual;
        try {
            const path = join(cacheDir(root), kind + ".v8");
            if ((await stat(path)).size > MAX_PACK_BYTES) throw Error("exceeds 32 MiB compact pack budget");
            actual = await hashFile(path);
        } catch (error) {
            throw packError(kind, error.message);
        }
        if (actual !== entry.sha256) throw packError(kind, "collision pack checksum mismatch");
        const current = await sourceSignature(kind, { root, production });
        if (JSON.stringify(current) !== JSON.stringify(entry.signature)) {
            const expected = new Map(entry.signature);
            const changed = current.find(([file, hash]) => expected.get(file) !== hash)?.[0];
            throw packError(kind, "source content mismatch" + (changed ? " (" + changed + ")" : ""));
        }
        verified[kind] = actual;
    }
    return Object.freeze(verified);
}

function frameData(f) { return [f.p.toArray(), f.tangent.toArray(), f.normal.toArray()]; }
function frameFrom(data, Vector3) {
    const [p, tangent, normal] = data.map((a) => new Vector3().fromArray(a));
    return { p, tangent, normal };
}
function trackData(track) {
    const triangles = new Float64Array(track.roadTriangles.length * 9);
    track.roadTriangles.forEach((tri, index) => tri.forEach((v, i) => v.toArray(triangles, index * 9 + i * 3)));
    const samples = new Float64Array(track.samples.length * 9);
    track.samples.forEach((f, i) => {
        f.p.toArray(samples, i * 9);
        f.tangent.toArray(samples, i * 9 + 3);
        f.normal.toArray(samples, i * 9 + 6);
    });
    return { triangles, samples, spawn: frameData(track.getFrame()), minY: track.minY, limit: track.limit,
        recoveryDrop: track.recoveryDrop, pacificRoute: track.pacificRoute };
}
function restoreTrack(data, Vector3) {
    const unpack = (array, fn) => {
        if (!(array instanceof Float64Array) || array.length % 9) throw Error("Invalid prepared track");
        return Array.from({ length: array.length / 9 }, (_, i) => fn(
            new Vector3().fromArray(array, i * 9),
            new Vector3().fromArray(array, i * 9 + 3),
            new Vector3().fromArray(array, i * 9 + 6),
        ));
    };
    const spawn = frameFrom(data.spawn, Vector3);
    return {
        roadTriangles: unpack(data.triangles, (a, b, c) => [a, b, c]),
        samples: unpack(data.samples, (p, tangent, normal) => ({ p, tangent, normal })),
        getFrame: () => spawn, checkpoints: [], minY: data.minY, limit: data.limit,
        recoveryDrop: data.recoveryDrop, pacificRoute: data.pacificRoute,
    };
}
async function write(kind, data) {
    await mkdir(CACHE_DIR, { recursive: true });
    const bytes = serialize({ schema: SCHEMA, kind, signature: await sourceSignature(kind), data });
    if (bytes.byteLength > MAX_PACK_BYTES) throw packError(kind, "exceeds 32 MiB compact pack budget");
    await atomicWrite(join(CACHE_DIR, kind + ".v8"), bytes);
}

async function read(kind, verified) {
    const expected = verified?.[kind];
    if (!expected) throw packError(kind, "not verified at server startup");
    let packet;
    try {
        const bytes = await readFile(join(CACHE_DIR, kind + ".v8"));
        if (digest(bytes) !== expected) throw Error("collision pack changed after verification");
        packet = deserialize(bytes);
    } catch (error) {
        throw packError(kind, error.message);
    }
    if (packet?.schema !== SCHEMA || packet.kind !== kind || !packet.data)
        throw packError(kind, "invalid payload");
    return packet.data;
}

// Store only the input geometry, not Rapier's serialized acceleration
// structures. This avoids a large restore buffer plus native deserialization
// allocations; the exact same flags, friction, order and vertices are used.
export async function cacheMap(map, { track, physics, meshes }) {
    if (!Array.isArray(meshes) || meshes.length !== physics.colliderCount)
        throw Error("Missing prepared collision mesh descriptors");
    await write(map, { rapier: physics.RAPIER.version(), meshes, track: trackData(track) });
}
export async function restoreMap(map, verified) {
    if (!Object.hasOwn(MAP_FILES, map)) throw Error("Invalid map");
    const [{ Vector3 }, { preloadRapier, createStaticMeshCollider }] = await Promise.all([
        import("three"), import("../../src/physics/vehiclePhysics.js"),
    ]);
    const data = await read(map, verified);
    const RAPIER = await preloadRapier();
    await RAPIER.init();
    if (data.rapier !== RAPIER.version()) throw packError(map, "Rapier mesh version mismatch");
    if (!Array.isArray(data.meshes) || !data.meshes.length) throw packError(map, "missing collision meshes");
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = 1 / 120;
    try {
        const roadColliders = new Set();
        for (const mesh of data.meshes) {
            if (!(mesh.vertices instanceof Float32Array) || !(mesh.indices instanceof Uint32Array) ||
                !mesh.vertices.length || !mesh.indices.length || mesh.vertices.length % 3 ||
                mesh.indices.length % 3 || !Number.isInteger(mesh.flags) || !Number.isFinite(mesh.friction))
                throw packError(map, "invalid collision mesh");
            const collider = createStaticMeshCollider(RAPIER, world, mesh);
            if (mesh.isRoad) roadColliders.add(collider.handle);
            // Release input arrays as we consume them; Rapier owns its copy.
            mesh.vertices = mesh.indices = null;
        }
        if (!roadColliders.size) throw packError(map, "missing road colliders");
        return { track: restoreTrack(data.track, Vector3),
            physics: { RAPIER, world, roadColliders, colliderCount: data.meshes.length } };
    } catch (error) {
        world.free();
        throw error;
    }
}
export async function cacheCars(cars) {
    await write("cars", [...cars].map(([id, car]) => [id, {
        size: car.size.toArray(),
        wheels: car.wheels.map((w) => ({ position: w.position.toArray(), radius: w.radius })),
        collisionHull: car.collisionHull,
    }]));
}
export async function restoreCars(players, verified) {
    const { Vector3 } = await import("three");
    const data = await read("cars", verified);
    const entries = new Map(data);
    const cars = new Map();
    for (const id of new Set(players.map((p) => p.car))) {
        const config = VEHICLES.find((v) => v.id === id), item = entries.get(id);
        if (!config || !item) throw Error("Missing prepared vehicle: " + id);
        cars.set(id, {
            config, size: new Vector3().fromArray(item.size),
            wheels: item.wheels.map((w) => ({ position: new Vector3().fromArray(w.position), radius: w.radius })),
            collisionHull: item.collisionHull,
        });
    }
    return cars;
}

// Runtime deliberately has no raw-GLB fallback. Missing or damaged deployment
// artifacts fail immediately instead of blocking drivers in the loading screen.
export async function loadRaceAssets(map, players, onStage = () => {}, verified) {
    const trusted = verified ?? await verifyPreparedManifest();
    onStage("Restoring prepared track");
    const prepared = await restoreMap(map, trusted);
    try {
        onStage("Restoring prepared vehicle collision hulls");
        const cars = await restoreCars(players, trusted);
        return { ...prepared, cars, prepared: true };
    } catch (error) {
        prepared.physics.world.free();
        throw error;
    }
}
