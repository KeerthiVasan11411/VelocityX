import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { LoadingManager, Texture, Scene } from "three";
import { VEHICLES, instantiateVehicle } from "../../src/vehicles/vehicleLoader.js";
import { extractBodyHull } from "../../src/vehicles/bodyCollision.js";
import { prepareTrack } from "../../src/maps/trackGeometry.js";
import { installRoadSafety } from "../../src/physics/roadSafety.js";
import { createPhysicsWorld } from "../../src/physics/vehiclePhysics.js";

// GLTFLoader's embedded textures use ImageBitmapLoader. Decode real RGBA
// on Node so Chamonix alpha-cutout collision geometry matches the browser.
sharp.cache(false);
globalThis.self ??= globalThis;
globalThis.createImageBitmap ??= async (blob) => {
    const { data, info } = await sharp(Buffer.from(await blob.arrayBuffer()))
        .toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height, close() {} };
};

async function loadGLB(path, decodeTextures = true) {
    const manager = new LoadingManager();
    const errors = [];
    manager.onError = (url) => errors.push(url);
    const bytes = await readFile(fileURLToPath(new URL("../../public" + path, import.meta.url)));
    const loader = new GLTFLoader(manager);
    // Vehicle and Pacific colliders use trusted mesh geometry only. Avoid
    // decoding expensive GPU textures for headless physics in those assets.
    if (!decodeTextures) loader.register(() => ({
        name: "VX_physics_only",
        loadTexture: () => Promise.resolve(new Texture()),
    }));
    const gltf = await loader.parseAsync(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ""
    );
    if (errors.length) throw Error("Asset texture decode failed: " + path);
    return gltf;
}

export async function loadRaceAssets(map, players) {
    if (!["chamonix", "pacific-rush"].includes(map)) throw Error("Invalid map");
    const path = map === "pacific-rush" ? "/assets/maps/pacific-rush/tahiti_maze.glb" : "/assets/maps/chamonix/map.glb";
    const root = (await loadGLB(path, map === "chamonix")).scene;
    const { track } = await prepareTrack(root, map);
    const scene = new Scene();
    scene.add(root);
    if (map === "chamonix") installRoadSafety(scene);
    const physics = await createPhysicsWorld(scene);
    try {
        const cars = new Map();
        // Parse one model at a time to bound peak memory per isolated worker.
        for (const id of new Set(players.map((p) => p.car))) {
            const config = VEHICLES.find((v) => v.id === id);
            if (!config) throw Error("Invalid vehicle");
            const vehicle = instantiateVehicle(config, await loadGLB(config.url, false));
            extractBodyHull(vehicle); // populate geometry cache before releasing visual scene
            cars.set(id, {
                config, size: vehicle.size,
                wheels: vehicle.wheels.map(({ position, radius }) => ({ position, radius })),
            });
        }
        return { track, physics, cars };
    } catch (err) {
        physics.world.free();
        throw err;
    }
}
