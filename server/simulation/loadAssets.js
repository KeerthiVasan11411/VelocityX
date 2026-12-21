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
import { MAP_FILES, restoreMap, restoreCars } from "./preparedAssets.js";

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
    loader.register((parser) => {
        const required = new Set();
        if (decodeTextures) for (const mat of parser.json.materials ?? []) {
            const index = mat.pbrMetallicRoughness?.baseColorTexture?.index;
            // The shared collider mask only reads transparent base-color maps.
            if (mat.alphaMode === "BLEND" && Number.isInteger(index)) required.add(index);
        }
        return { name: "VX_physics_only",
            loadTexture: (index) => required.has(index) ? null : Promise.resolve(new Texture()) };
    });
    const gltf = await loader.parseAsync(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), ""
    );
    if (errors.length) throw Error("Asset texture decode failed: " + path);
    return gltf;
}

export async function loadMapPhysics(map) {
    if (!Object.hasOwn(MAP_FILES, map)) throw Error("Invalid map");
    const root = (await loadGLB(MAP_FILES[map], map === "chamonix")).scene;
    const { track } = await prepareTrack(root, map);
    const scene = new Scene();
    scene.add(root);
    if (map === "chamonix") installRoadSafety(scene);
    const physics = await createPhysicsWorld(scene);
    return { track, physics };
}

export async function loadCarPhysics(players) {
    const cars = new Map();
    for (const id of new Set(players.map((p) => p.car))) {
        const config = VEHICLES.find((v) => v.id === id);
        if (!config) throw Error("Invalid vehicle");
        const vehicle = instantiateVehicle(config, await loadGLB(config.url, false));
        cars.set(id, {
            config, size: vehicle.size,
            wheels: vehicle.wheels.map(({ position, radius }) => ({ position, radius })),
            collisionHull: extractBodyHull(vehicle),
        });
    }
    return cars;
}

export async function loadRaceAssets(map, players, onStage = () => {}) {
    if (!Object.hasOwn(MAP_FILES, map)) throw Error("Invalid map");
    onStage("Restoring prepared track");
    let prepared = await restoreMap(map);
    const mapPrepared = !!prepared;
    if (!prepared) {
        onStage("Building server track collisions");
        prepared = await loadMapPhysics(map);
    }
    try {
        onStage("Preparing server vehicle collision hulls");
        const cachedCars = await restoreCars(players);
        const cars = cachedCars ?? await loadCarPhysics(players);
        return { ...prepared, cars, prepared: mapPrepared && !!cachedCars };
    } catch (err) {
        prepared.physics.world.free();
        throw err;
    }
}
