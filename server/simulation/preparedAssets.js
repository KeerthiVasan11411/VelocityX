import { readFile, writeFile, mkdir, rename } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { serialize, deserialize } from "node:v8";
import * as THREE from "three";
import { VEHICLES } from "../../src/vehicles/vehicleLoader.js";
import { preloadRapier } from "../../src/physics/vehiclePhysics.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
// Keep the entire production artifact together. Express never serves this
// private directory; the HTTP server exposes only index.html and dist/assets.
export const CACHE_DIR = join(ROOT, "dist", "vx-server-assets");
const SCHEMA = 2;
const cacheDir = (root) => join(root, "dist", "vx-server-assets");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
async function hashFile(file) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return hash.digest("hex");
}

export const MAP_FILES = Object.freeze({
    chamonix: "/assets/maps/chamonix/map.glb",
    "pacific-rush": "/assets/maps/pacific-rush/tahiti_maze.glb",
});
const KINDS = [...Object.keys(MAP_FILES), "cars"];
const COMMON_SOURCES = [
    "package-lock.json", "server/simulation/preparedAssets.js", "server/simulation/loadAssets.js",
    "src/physics/vehiclePhysics.js", "src/vehicles/bodyCollision.js", "src/vehicles/vehicleLoader.js",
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
            actual = await hashFile(join(cacheDir(root), kind + ".v8"));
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
function frameFrom(data) {
    const [p, tangent, normal] = data.map((a) => new THREE.Vector3().fromArray(a));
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
function restoreTrack(data) {
    const unpack = (array, fn) => {
        if (!(array instanceof Float64Array) || array.length % 9) throw Error("Invalid prepared track");
        return Array.from({ length: array.length / 9 }, (_, i) => fn(
            new THREE.Vector3().fromArray(array, i * 9),
            new THREE.Vector3().fromArray(array, i * 9 + 3),
            new THREE.Vector3().fromArray(array, i * 9 + 6),
        ));
    };
    const spawn = frameFrom(data.spawn);
    return {
        roadTriangles: unpack(data.triangles, (a, b, c) => [a, b, c]),
        samples: unpack(data.samples, (p, tangent, normal) => ({ p, tangent, normal })),
        getFrame: () => spawn, checkpoints: [], minY: data.minY, limit: data.limit,
        recoveryDrop: data.recoveryDrop, pacificRoute: data.pacificRoute,
    };
}
async function write(kind, data) {
    await mkdir(CACHE_DIR, { recursive: true });
    await atomicWrite(join(CACHE_DIR, kind + ".v8"), serialize({
        schema: SCHEMA, kind, signature: await sourceSignature(kind), data,
    }));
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

export async function cacheMap(map, { track, physics }) {
    await write(map, {
        rapier: physics.RAPIER.version(),
        snapshot: physics.world.takeSnapshot(),
        roadColliders: [...physics.roadColliders], colliderCount: physics.colliderCount,
        track: trackData(track),
    });
}
export async function restoreMap(map, verified) {
    if (!Object.hasOwn(MAP_FILES, map)) throw Error("Invalid map");
    const data = await read(map, verified);
    const RAPIER = await preloadRapier();
    await RAPIER.init();
    if (data.rapier !== RAPIER.version()) throw packError(map, "Rapier snapshot version mismatch");
    const world = RAPIER.World.restoreSnapshot(data.snapshot);
    try {
        if (!world || world.colliders.len() !== data.colliderCount) throw Error("Prepared map collider count mismatch");
        const roadColliders = new Set(data.roadColliders);
        for (const handle of roadColliders) if (!world.getCollider(handle)) throw Error("Missing prepared road collider");
        return { track: restoreTrack(data.track),
            physics: { RAPIER, world, roadColliders, colliderCount: data.colliderCount } };
    } catch (error) {
        world?.free();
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
    const data = await read("cars", verified);
    const entries = new Map(data);
    const cars = new Map();
    for (const id of new Set(players.map((p) => p.car))) {
        const config = VEHICLES.find((v) => v.id === id), item = entries.get(id);
        if (!config || !item) throw Error("Missing prepared vehicle: " + id);
        cars.set(id, {
            config, size: new THREE.Vector3().fromArray(item.size),
            wheels: item.wheels.map((w) => ({ position: new THREE.Vector3().fromArray(w.position), radius: w.radius })),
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
