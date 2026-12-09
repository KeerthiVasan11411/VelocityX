import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

// Common structure verified in the selected GLB files.

export const VEHICLES = [
    ["executive-sedan", "Executive Sedan"],
    ["sport-sedan", "Sport Sedan"],
    ["luxury-limousine", "Luxury Limousine"],
    ["boxy-off-roader", "Boxy Off-Roader"],
    ["muscle-coupe", "Muscle Coupe"],
    ["retro-city-car", "Retro City Car"],
    ["electric-fastback", "Electric Fastback"],
    ["mid-engine-supercar", "Mid-Engine Supercar"],
    ["rear-engine-sports-coupe", "Rear-Engine Sports Coupe"]
].map(([id, name]) => ({
    id,
    name,
    url: `/assets/vehicles/${id}.glb`
}));

const loader = new GLTFLoader();

export async function loadVehicle(id) {

    const config = VEHICLES.find(v => v.id === id);

    if (!config) {
        throw new Error(`Unknown vehicle: ${id}`);
    }

    const gltf = await loader.loadAsync(config.url);

    const root = new THREE.Group();
    const model = gltf.scene;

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

    const names = [
        "Wheel_FL",
        "Wheel_FR",
        "Wheel_RL",
        "Wheel_RR"
    ];

    const wheels = names.map((name, index) => {

        const object = model.getObjectByName(name);

        if (!object) {
            throw new Error(`Missing wheel: ${name}`);
        }

        const parentInv = object.parent
            ? object.parent.matrixWorld.clone().invert()
            : new THREE.Matrix4();
        const originInParent = new THREE.Vector3(0, 0, 0).applyMatrix4(parentInv);
        const upInParent = new THREE.Vector3(0, 1, 0)
            .applyMatrix4(parentInv)
            .sub(originInParent);

        return {
            name,
            object,
            front: index < 2,
            right: index % 2 === 1,
            basePosition: object.position.clone(),
            upAxis: upInParent,
            baseQuaternion: object.quaternion.clone(),
            position: object.getWorldPosition(
                new THREE.Vector3()
            ),
            radius: new THREE.Box3()
                .setFromObject(object)
                .getSize(new THREE.Vector3()).y / 2
        };

    });

    const steering = model.getObjectByName("Steering_Wheel");

    if (!steering) {
        throw new Error("Steering wheel not found.");
    }

    const steeringPosition = steering.getWorldPosition(
        new THREE.Vector3()
    );

    // Initial eye position derived from the steering
    // wheel pivot. Final values require visual testing.

    const eye = steeringPosition.clone().add(
        new THREE.Vector3(
            -0.300,
             0.325,
            -0.405
        )
    );

    let triangles = 0;
    let meshes = 0;

    const materials = new Set();
    const optimizedTextures = new Set();

    model.traverse(object => {

        if (!object.isMesh) return;

        meshes++;

        const geometry = object.geometry;

        triangles += Math.floor(
            (geometry.index
                ? geometry.index.count
                : geometry.attributes.position.count) / 3
        );

        const list = Array.isArray(object.material)
            ? object.material
            : [object.material];

        // COCKPIT_LIGHTING_V1

        list.forEach(material => {

            if (materials.has(material)) return;

            materials.add(material);
            // VX_HD_VEHICLE_TEXTURES
            for (const texture of Object.values(material)) {

                if (!texture?.isTexture) continue;

                if (optimizedTextures.has(texture)) continue;

                texture.anisotropy = 16;
                texture.needsUpdate = true;

                optimizedTextures.add(texture);

            }


            // Clear automotive window glass.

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

        object.castShadow = !list.some(m => m.transparent);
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
        defaultEye: eye.clone(),
        eye,
        triangles,
        meshes,
        materialCount: materials.size
    };

}

export function disposeVehicle(vehicle) {

    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();

    vehicle.root.traverse(object => {

        if (!object.isMesh) return;

        geometries.add(object.geometry);

        const list = Array.isArray(object.material)
            ? object.material
            : [object.material];

        list.forEach(material => {

            materials.add(material);

            for (const value of Object.values(material)) {
                if (value?.isTexture) textures.add(value);
            }

        });

    });

    vehicle.root.removeFromParent();

    geometries.forEach(g => g.dispose());
    materials.forEach(m => m.dispose());
    textures.forEach(t => t.dispose());

}


