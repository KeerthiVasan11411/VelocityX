import { loadSmartGLB } from "../assets/smartAssetLoader.js";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkeleton } from "three/addons/utils/SkeletonUtils.js";

// Common structure verified in the selected GLB files.

import { VEHICLES } from "./vehicleCatalog.js";
export { VEHICLES };

const loader = new GLTFLoader();

// One parsed GLTF template per vehicle for the lifetime of the page.
// Garage previews and gameplay instances clone the scene graph from this
// template, so switching modes never reparses the same multi-megabyte GLB.
const vehicleTemplateLoads = new Map();

const WHEEL_NAMES = ["Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR"];

// Cloned vehicles share immutable GLTF materials and textures.
// Configure shared GPU resources once rather than on every vehicle spawn.
const configuredMaterials = new WeakSet();
const configuredTextures = new WeakSet();

const MIRROR_OBJECT_BY_VEHICLE = {
    "electric-fastback": "Body_35",
    "retro-city-car": "Body_35",
    "rear-engine-sports-coupe": "Body_38",
    "mid-engine-supercar": "Body_38",
    "executive-sedan": "Body_36",
    "luxury-limousine": "Body_35",
    "muscle-coupe": "Body_37",
    "sport-sedan": "Body_38",
};

const COCKPIT_PROFILES = {
    "executive-sedan": {
        eyeOffset: [-0.3, 0.44, -0.31],
        lookY: -0.19,
        lookDistance: 10,
        fov: 73,
    },

    "sport-sedan": {
        eyeOffset: [-0.28, 0.405, -0.31],
        lookY: -0.16,
        lookDistance: 10,
        fov: 73,
    },

    "luxury-limousine": {
        eyeOffset: [-0.4, 0.415, -0.34],
        lookY: -0.15,
        lookDistance: 10,
        fov: 73,
    },

    "boxy-off-roader": {
        eyeOffset: [-0.43, 0.42, -0.33],
        lookY: -0.17,
        lookDistance: 10,
        fov: 73,
    },

    "muscle-coupe": {
        eyeOffset: [-0.4, 0.425, -0.27],
        lookY: -0.27,
        lookDistance: 10,
        fov: 73,
    },

    "retro-city-car": {
        eyeOffset: [-0.3, 0.39, -0.27],
        lookY: -0.35,
        lookDistance: 10,
        fov: 75,
    },

    "electric-fastback": {
        eyeOffset: [-0.3, 0.44, -0.39],
        lookY: -0.48,
        lookDistance: 10,
        fov: 75,
    },

    "mid-engine-supercar": {
        eyeOffset: [-0.38, 0.365, -0.22],
        lookY: -0.38,
        lookDistance: 10,
        fov: 75,
    },

    "rear-engine-sports-coupe": {
        eyeOffset: [-0.355, 0.405, -0.215],
        lookY: -0.62,
        lookDistance: 10,
        fov: 75,
    },
};

function loadVehicleTemplate(config) {
    if (!vehicleTemplateLoads.has(config.id)) {
        const task = loadSmartGLB(loader, config.url).catch((error) => {
            vehicleTemplateLoads.delete(config.id);
            throw error;
        });

        vehicleTemplateLoads.set(config.id, task);
    }

    return vehicleTemplateLoads.get(config.id);
}

export function preloadVehicle(id) {
    const config = VEHICLES.find((v) => v.id === id);

    if (!config) throw new Error(`Unknown vehicle: ${id}`);

    return loadVehicleTemplate(config).then(() => undefined);
}

export async function loadVehicle(id) {
    const config = VEHICLES.find((v) => v.id === id);

    if (!config) {
        throw new Error(`Unknown vehicle: ${id}`);
    }

    return instantiateVehicle(config, await loadVehicleTemplate(config));
}

export function instantiateVehicle(config, gltf) {

    const root = new THREE.Group();
    // SkeletonUtils.clone gives every consumer independent Object3D nodes
    // while safely sharing immutable geometry/material/texture resources.
    const model = cloneSkeleton(gltf.scene);

    root.add(model);
    root.updateMatrixWorld(true);

    const bounds = new THREE.Box3().setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());

    // Preserve real-world model scale.
    // Centre the car and place it on the ground.

    model.position.x -= center.x;
    model.position.y -= bounds.min.y;
    model.position.z -= center.z;

    root.updateMatrixWorld(true);

    const finalBounds = new THREE.Box3().setFromObject(root);
    const size = finalBounds.getSize(new THREE.Vector3());

    const wheels = WHEEL_NAMES.map((name, index) => {
        const object = model.getObjectByName(name);

        if (!object) {
            throw new Error(`Missing wheel: ${name}`);
        }

        const parentInv = object.parent
            ? object.parent.matrixWorld.clone().invert()
            : new THREE.Matrix4();
        const originInParent = new THREE.Vector3(0, 0, 0).applyMatrix4(parentInv);
        const upInParent = new THREE.Vector3(0, 1, 0).applyMatrix4(parentInv).sub(originInParent);

        return {
            name,
            object,
            front: index < 2,
            right: index % 2 === 1,
            basePosition: object.position.clone(),
            upAxis: upInParent,
            baseQuaternion: object.quaternion.clone(),
            position: object.getWorldPosition(new THREE.Vector3()),
            radius: new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3()).y / 2,
        };
    });

    const mirrorName = Object.hasOwn(MIRROR_OBJECT_BY_VEHICLE, config.id)
        ? MIRROR_OBJECT_BY_VEHICLE[config.id]
        : null;
    if (mirrorName) {
        const mirror = model.getObjectByName(mirrorName);
        if (mirror) mirror.visible = false;
    }

    const steering = model.getObjectByName("Steering_Wheel");

    if (!steering) {
        throw new Error("Steering wheel not found.");
    }

    root.updateMatrixWorld(true);

    const steeringPosition = steering.getWorldPosition(new THREE.Vector3());

    root.worldToLocal(steeringPosition);
    // ========================================================
    // VEHICLE-SPECIFIC COCKPIT CAMERA PROFILES
    // ========================================================
    // eyeOffset is relative to the steering-wheel pivot.
    // Each vehicle can be calibrated independently.


    const cockpitProfile = COCKPIT_PROFILES[config.id] ?? COCKPIT_PROFILES["executive-sedan"];

    const eye = steeringPosition.clone().add(new THREE.Vector3(...cockpitProfile.eyeOffset));

    let triangles = 0;
    let meshes = 0;

    const materials = new Set();

    model.traverse((object) => {
        if (!object.isMesh) return;

        meshes++;

        const geometry = object.geometry;

        triangles += Math.floor(
            (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3
        );

        const list = Array.isArray(object.material) ? object.material : [object.material];

        // COCKPIT_LIGHTING_V1

        list.forEach((material) => {
            if (!materials.has(material)) materials.add(material);
            if (configuredMaterials.has(material)) return;

            configuredMaterials.add(material);

            for (const texture of Object.values(material)) {
                if (!texture?.isTexture || configuredTextures.has(texture)) continue;

                configuredTextures.add(texture);

                if (texture.anisotropy !== 16) {
                    texture.anisotropy = 16;
                    texture.needsUpdate = true;
                }
            }

            // Clear automotive window glass once for the shared material.
            if (material.name === "Glass") {
                material.color.setHex(0xdceeff);
                material.transparent = true;
                material.opacity = 0.08;
                material.metalness = 0;
                material.roughness = 0.08;
                material.depthWrite = false;
                material.needsUpdate = true;
            }
        });

        object.castShadow = !list.some((m) => m.transparent);
        object.receiveShadow = true;
    });

    return {
        config,
        root,
        model,
        bounds: finalBounds,
        size,
        wheels,
        steering,
        steeringBase: steering.quaternion.clone(),
        steeringPosition,
        cockpitProfile,
        defaultEye: eye.clone(),
        eye,
        triangles,
        meshes,
        materialCount: materials.size,
        sharedAssetResources: true,
    };
}

export function disposeVehicle(vehicle) {
    vehicle.root.removeFromParent();

    // Geometry/material/texture resources belong to the page-lifetime parsed
    // template cache and may still be used by Garage or another instance.
    // Shared clones only need to leave the scene; traversing the whole model
    // here adds avoidable work during peer departures and vehicle switches.
    if (vehicle.sharedAssetResources) return;

    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();

    vehicle.root.traverse((object) => {
        if (!object.isMesh) return;

        geometries.add(object.geometry);

        const list = Array.isArray(object.material) ? object.material : [object.material];

        list.forEach((material) => {
            materials.add(material);

            for (const value of Object.values(material)) {
                if (value?.isTexture) textures.add(value);
            }
        });
    });

    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
}
