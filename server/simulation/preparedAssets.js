import { readFile, writeFile, mkdir, rename, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { serialize, deserialize } from "node:v8";
import * as THREE from "three";
import { VEHICLES } from "../../src/vehicles/vehicleLoader.js";
import { preloadRapier } from "../../src/physics/vehiclePhysics.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const CACHE_DIR = join(ROOT, ".vx-race-assets");
const SCHEMA = 1;

export const MAP_FILES = Object.freeze({
    chamonix: "/assets/maps/chamonix/map.glb",
    "pacific-rush": "/assets/maps/pacific-rush/tahiti_maze.glb",
});
const COMMON_SOURCES = [
    "package-lock.json", "server/simulation/preparedAssets.js", "server/simulation/loadAssets.js",
    "src/physics/vehiclePhysics.js", "src/vehicles/bodyCollision.js", "src/vehicles/vehicleLoader.js",
];
function sources(kind) {
    return kind === "cars"
        ? [...COMMON_SOURCES, ...VEHICLES.map((v) => "public" + v.url)]
        : [...COMMON_SOURCES, "public" + MAP_FILES[kind], "src/maps/trackGeometry.js",
            "src/maps/chamonix/chamonix.js", "src/maps/chamonix/spawn.js",
            "src/maps/pacificRush/pacificRush.js", "src/maps/pacificRush/spawn.js",
            "src/physics/roadSafety.js"];
}
async function signature(kind) {
    return Promise.all(sources(kind).map(async (file) => {
        const info = await stat(join(ROOT, file));
        return [file, info.size, info.mtimeMs];
    }));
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
    const path = join(CACHE_DIR, kind + ".v8");
    await writeFile(path + ".tmp", serialize({ schema: SCHEMA, kind, signature: await signature(kind), data }));
    await rename(path + ".tmp", path);
}
async function read(kind) {
    try {
        const packet = deserialize(await readFile(join(CACHE_DIR, kind + ".v8")));
        if (packet.schema !== SCHEMA || packet.kind !== kind ||
            JSON.stringify(packet.signature) !== JSON.stringify(await signature(kind))) return null;
        return packet.data;
    } catch (error) {
        if (error.code === "ENOENT") return null;
        console.warn("Prepared race asset rejected:", kind, error.message);
        return null;
    }
}

export async function cacheMap(map, { track, physics }) {
    await write(map, {
        rapier: physics.RAPIER.version(),
        snapshot: physics.world.takeSnapshot(),
        roadColliders: [...physics.roadColliders], colliderCount: physics.colliderCount,
        track: trackData(track),
    });
}
export async function restoreMap(map) {
    const data = await read(map);
    if (!data) return null;
    const RAPIER = await preloadRapier();
    await RAPIER.init();
    if (data.rapier !== RAPIER.version()) return null;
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
export async function restoreCars(players) {
    const data = await read("cars");
    if (!data) return null;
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
