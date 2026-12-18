import * as THREE from "three";

// VX_V1417_VEHICLE_LOD
// Loaded on demand so Meshoptimizer is not part of normal startup.

import {
    VEHICLES,
    loadVehicle,
} from "../vehicles/vehicleLoader.js";

// VX_V1412_ADVANCED_PARKING_TRAFFIC

export async function createParkingTraffic(
    scene,
    root,
    track,
    random = Math.random
) {
    const group = new THREE.Group();

    group.name = "VelocityX Parking Traffic";

    const bays = [
        ...track.parkingBays,
        ...track.residentBays,
    ];

    const {
        initializeVehicleLOD,
        createSimplifiedGeometry,
        VEHICLE_LOD_PROFILES,
        selectVehicleLOD
    } = await import("./parkingVehicleLOD.js");

    await initializeVehicleLOD();

    const vehicles = await Promise.all(
        VEHICLES.map(async ({ id }) => {
            const vehicle = await loadVehicle(id);

            vehicle.root.updateMatrixWorld(true);

            const parts = [];
            const lodParts = [parts, [], [], []];

            vehicle.root.traverseVisible((mesh) => {
                if (!mesh.isMesh) return;

                const geometry = mesh.geometry.clone();

                geometry.applyMatrix4(mesh.matrixWorld);

                const batch = new THREE.InstancedMesh(
                    geometry,
                    mesh.material,
                    bays.length
                );

                batch.name = `Parked ${id} ${mesh.name}`;

                batch.instanceMatrix.setUsage(
                    THREE.DynamicDrawUsage
                );

                batch.castShadow = false;
                batch.receiveShadow = true;
                batch.count = 0;

                group.add(batch);
                parts.push(batch);

                for (let level = 1; level < 4; level++) {
                    const profile = VEHICLE_LOD_PROFILES[level];

                    const simplified = Array.isArray(mesh.material)
                        ? geometry
                        : createSimplifiedGeometry(
                            geometry,
                            profile.ratio,
                            profile.error
                        );

                    const lodBatch = new THREE.InstancedMesh(
                        simplified,
                        mesh.material,
                        bays.length
                    );

                    lodBatch.name =
                        `Parked ${id} LOD${level} ${mesh.name}`;

                    lodBatch.count = 0;
                    lodBatch.visible = false;
                    lodBatch.castShadow = false;
                    lodBatch.receiveShadow = true;

                    lodBatch.instanceMatrix.setUsage(
                        THREE.DynamicDrawUsage
                    );

                    group.add(lodBatch);

                    lodParts[level].push(lodBatch);
                }
            });

            return {
                id,
                size: vehicle.size.clone(),
                lodParts,
                lodCounts: [0, 0, 0, 0],
                parts,
                count: 0,
                assigned: 0,
            };
        })
    );

    const slots = [];

    const shuffledBays = [...bays];

    for (let i = shuffledBays.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));

        [shuffledBays[i], shuffledBays[j]] =
            [shuffledBays[j], shuffledBays[i]];
    }

    for (const bay of shuffledBays) {
        const fitting = vehicles.filter((vehicle) =>
            vehicle.size.x + 0.12 <= bay.width &&
            vehicle.size.z + 0.12 <= bay.length
        );

        if (!fitting.length) continue;

        // Prefer unused models, then distribute them evenly.
        fitting.sort((a, b) => a.assigned - b.assigned);

        const minimum = fitting[0].assigned;

        const candidates = fitting.filter(
            (vehicle) => vehicle.assigned === minimum
        );

        const vehicle = candidates[
            Math.floor(random() * candidates.length)
        ];

        vehicle.assigned++;

        const heading = random() < 0.5 ? 0 : Math.PI;

        const clearance = (bay.width - vehicle.size.x) / 2;

        const offset = Math.min(
            0.22,
            Math.max(0, clearance - 0.08)
        );

        slots.push({
            bay,
            vehicle,
            heading,
            x: bay.x + (random() * 2 - 1) * offset,
            z: bay.z,
            collider: null,
        });
    }

    if (!slots.length) {
        throw new Error(
            "No suitable parking spaces for VelocityX vehicles"
        );
    }

    scene.add(group);

    const parkedHandles = new Set();

    const practiceOpen = new Set(
        track.parkingBays
            .filter((_, i) => i % 5 === 0)
            .map((bay) => bay.id)
    );

    let target = null;
    let practice = false;
    let attachedWorld = null;

    const transform = new THREE.Object3D();

    // VX_V1413_CONTACT_SHADOWS
    const shadowCanvas = document.createElement("canvas");
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;

    const ctx = shadowCanvas.getContext("2d");

    const gradient = ctx.createRadialGradient(
        64, 64, 10,
        64, 64, 63
    );

    gradient.addColorStop(0.00, "rgba(0,0,0,0.72)");
    gradient.addColorStop(0.35, "rgba(0,0,0,0.60)");
    gradient.addColorStop(0.65, "rgba(0,0,0,0.28)");
    gradient.addColorStop(1.00, "rgba(0,0,0,0.00)");

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);

    const shadowTexture = new THREE.CanvasTexture(shadowCanvas);

    const shadowGeometry = new THREE.PlaneGeometry(1, 1);
    shadowGeometry.rotateX(-Math.PI / 2);

    const shadowMaterial = new THREE.MeshBasicMaterial({
        map: shadowTexture,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        toneMapped: false
    });

    const contactShadows = new THREE.InstancedMesh(
        shadowGeometry,
        shadowMaterial,
        slots.length
    );

    contactShadows.name = "Parked Vehicle Contact Shadows";
    contactShadows.count = 0;
    contactShadows.renderOrder = 1;
    contactShadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    group.add(contactShadows);

    const shadowTransform = new THREE.Object3D();

    function occupied(slot) {
        return (
            slot.bay.id !== target &&
            !(practice && practiceOpen.has(slot.bay.id))
        );
    }

    const lodFrustum = new THREE.Frustum();
    const lodProjection = new THREE.Matrix4();
    const lodSphere = new THREE.Sphere();
    const lodCameraPosition = new THREE.Vector3();

    let lastLODUpdate = -Infinity;
    let lodDirty = true;

    const lodStats = {
        visibleCars: 0,
        culledCars: 0,
        lod0: 0,
        lod1: 0,
        lod2: 0,
        lod3: 0,
        parkedTriangles: 0,
        activeBatches: 0
    };

    window.VX_PARKING_LOD_STATS = lodStats;

    function updateLOD(camera) {
        const now = performance.now();

        if (!lodDirty && now - lastLODUpdate < 80) {
            return;
        }

        lastLODUpdate = now;

        camera.updateWorldMatrix(true, false);

        camera.matrixWorldInverse
            .copy(camera.matrixWorld)
            .invert();

        camera.getWorldPosition(lodCameraPosition);

        lodProjection.multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse
        );

        lodFrustum.setFromProjectionMatrix(
            lodProjection
        );

        let changed = lodDirty;

        for (const slot of slots) {
            let nextLevel = -1;

            if (occupied(slot)) {
                const size = slot.vehicle.size;

                lodSphere.center.set(
                    slot.x,
                    slot.bay.y + 0.015 + size.y / 2,
                    slot.z
                );

                lodSphere.radius = size.length() * 0.5 + 1.5;

                if (lodFrustum.intersectsSphere(lodSphere)) {
                    const distance =
                        lodSphere.center.distanceTo(
                            lodCameraPosition
                        );

                    nextLevel = selectVehicleLOD(
                        distance,
                        slot.lodLevel ?? -1
                    );
                }
            }

            if (slot.lodLevel !== nextLevel) {
                slot.lodLevel = nextLevel;
                changed = true;
            }
        }

        if (!changed) return;

        lodDirty = false;

        for (const vehicle of vehicles) {
            vehicle.lodCounts.fill(0);
        }

        lodStats.visibleCars = 0;
        lodStats.culledCars = 0;
        lodStats.parkedTriangles = 0;
        lodStats.activeBatches = 0;

        const counts = [0, 0, 0, 0];

        for (const slot of slots) {
            if (!occupied(slot)) continue;

            const level = slot.lodLevel;

            if (level < 0) {
                lodStats.culledCars++;
                continue;
            }

            const vehicle = slot.vehicle;
            const index = vehicle.lodCounts[level]++;

            transform.position.set(
                slot.x,
                slot.bay.y + 0.015,
                slot.z
            );

            transform.rotation.set(
                0,
                slot.heading,
                0
            );

            transform.updateMatrix();

            for (const part of vehicle.lodParts[level]) {
                part.setMatrixAt(
                    index,
                    transform.matrix
                );
            }

            counts[level]++;
            lodStats.visibleCars++;
        }

        for (const vehicle of vehicles) {
            for (let level = 0; level < 4; level++) {
                const count = vehicle.lodCounts[level];

                for (const part of vehicle.lodParts[level]) {
                    part.count = count;
                    part.visible = count > 0;

                    if (count === 0) continue;

                    part.instanceMatrix.needsUpdate = true;
                    part.computeBoundingSphere();

                    const geometry = part.geometry;

                    const triangles = Math.floor(
                        (
                            geometry.index
                                ? geometry.index.count
                                : geometry.attributes.position.count
                        ) / 3
                    );

                    lodStats.parkedTriangles +=
                        triangles * count;

                    lodStats.activeBatches++;
                }
            }
        }

        lodStats.lod0 = counts[0];
        lodStats.lod1 = counts[1];
        lodStats.lod2 = counts[2];
        lodStats.lod3 = counts[3];
    }

    function rebuild() {
        lodDirty = true;

        for (const vehicle of vehicles) {
            for (let level = 1; level < 4; level++) {
                for (const part of vehicle.lodParts[level]) {
                    part.count = 0;
                    part.visible = false;
                }
            }
        }
        let shadowCount = 0;
        for (const vehicle of vehicles) {
            vehicle.count = 0;
        }

        for (const slot of slots) {
            const enabled = occupied(slot);

            slot.collider?.setEnabled(enabled);

            if (!enabled) continue;

            transform.position.set(
                slot.x,
                slot.bay.y + 0.015,
                slot.z
            );

            transform.rotation.set(
                0,
                slot.heading,
                0
            );

            transform.updateMatrix();

            shadowTransform.position.set(
                slot.x,
                slot.bay.y + 0.008,
                slot.z
            );

            shadowTransform.rotation.set(0, slot.heading, 0);

            shadowTransform.scale.set(
                slot.vehicle.size.x * 1.20,
                1,
                slot.vehicle.size.z * 1.10
            );

            shadowTransform.updateMatrix();

            contactShadows.setMatrixAt(
                shadowCount++,
                shadowTransform.matrix
            );

            const index = slot.vehicle.count++;

            for (const part of slot.vehicle.parts) {
                part.setMatrixAt(
                    index,
                    transform.matrix
                );
            }
        }

        contactShadows.count = shadowCount;
        contactShadows.instanceMatrix.needsUpdate = true;

        if (shadowCount > 0) {
            contactShadows.computeBoundingSphere();
        }

        for (const vehicle of vehicles) {
            for (const part of vehicle.parts) {
                part.count = vehicle.count;
                part.visible = vehicle.count > 0;

                part.instanceMatrix.needsUpdate = true;

                if (vehicle.count > 0) {
                    part.computeBoundingSphere();
                }
            }
        }
    }

    function attachPhysics(physics) {
        if (attachedWorld === physics.world) return;

        if (attachedWorld) {
            throw new Error(
                "Parking traffic already attached"
            );
        }

        attachedWorld = physics.world;

        const { RAPIER, world } = physics;

        for (const slot of slots) {
            const { size } = slot.vehicle;

            const radius = Math.min(
                0.10,
                size.x / 4,
                size.y / 4,
                size.z / 4
            );

            const rotation = new THREE.Quaternion()
                .setFromAxisAngle(
                    new THREE.Vector3(0, 1, 0),
                    slot.heading
                );

            const collider = world.createCollider(
                RAPIER.ColliderDesc.roundCuboid(
                    size.x / 2 - radius,
                    size.y / 2 - radius,
                    size.z / 2 - radius,
                    radius
                )
                .setTranslation(
                    slot.x,
                    slot.bay.y + 0.015 + size.y / 2,
                    slot.z
                )
                .setRotation(rotation)
                .setFriction(0.35)
            );

            slot.collider = collider;

            parkedHandles.add(collider.handle);

            collider.setEnabled(occupied(slot));
        }
    }

    rebuild();

    console.table(
        vehicles.map((vehicle) => ({
            model: vehicle.id,
            assigned: vehicle.assigned,
            width: vehicle.size.x.toFixed(2),
            length: vehicle.size.z.toFixed(2),
        }))
    );

    console.info(
        "[VelocityX Parking V14.12]",
        {
            validatedBays: bays.length,
            occupiedBays: slots.length,
            vehicleModels: vehicles.filter(
                (vehicle) => vehicle.assigned > 0
            ).length,
        }
    );

    return {
        attachPhysics,
        updateLOD,

        setTarget(id = null, freePractice = false) {
            if (
                target === id &&
                practice === freePractice
            ) return;

            target = id;
            practice = freePractice;

            rebuild();
        },

        isParkedCollider(handle) {
            return parkedHandles.has(handle);
        },
    };
}
