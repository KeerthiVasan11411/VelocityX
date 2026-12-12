import * as THREE from "three";

import {
    mergeGeometries
} from "three/addons/utils/BufferGeometryUtils.js";

export function optimizeStaticMap(root, scene) {

    const CELL_SIZE = 128;
    const MAX_VERTICES = 120000;

    const groups = new Map();
    const vegetation = [];

    const box = new THREE.Box3();
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();

    const stats = {
        originalMeshes: 0,
        batchedMeshes: 0,
        batches: 0,
        vegetationObjects: 0
    };

    root.updateMatrixWorld(true);

    function visibleInHierarchy(object) {

        for (
            let node = object;
            node;
            node = node.parent
        ) {
            if (!node.visible) return false;
        }

        return true;
    }

    function isVegetation(material) {

        const match =
            /^mat_tex179_cutout(?:_(\d+))?$/
                .exec(material?.name ?? "");

        if (!match || match[1] === undefined) {
            return false;
        }

        const n = Number(match[1]);

        return (
            (n >= 43 && n <= 59 && n !== 44) ||
            (n >= 61 && n <= 73 &&
                n !== 64 && n !== 65) ||
            (n >= 86 && n <= 93 && n !== 87) ||
            n === 96
        );
    }

    function registerVegetation(object, bounds) {

        const sphere = bounds.getBoundingSphere(
            new THREE.Sphere()
        );

        vegetation.push({
            object,
            center: sphere.center.clone(),
            radius: sphere.radius,
            visible: true
        });

        stats.vegetationObjects++;
    }

    root.traverse(mesh => {

        if (!mesh.isMesh) return;

        stats.originalMeshes++;

        if (!visibleInHierarchy(mesh)) return;

        const geometry = mesh.geometry;
        const material = mesh.material;

        if (
            !geometry?.attributes?.position ||
            !material ||
            Array.isArray(material) ||
            mesh.isSkinnedMesh ||
            mesh.isInstancedMesh ||
            mesh.isBatchedMesh ||
            mesh.morphTargetInfluences?.length
        ) {
            return;
        }

        box.setFromObject(mesh);

        if (box.isEmpty()) return;

        box.getCenter(center);
        box.getSize(size);

        const foliage =
            !mesh.userData.chamonixCollider &&
            isVegetation(material);

        if (foliage) {
            registerVegetation(mesh, box);
        }

        // Preserve transparency sorting and special meshes.
        if (
            material.transparent ||
            material.transmission > 0 ||
            material.isShaderMaterial ||
            mesh.matrixWorld.determinant() <= 0 ||
            mesh.renderOrder !== 0 ||
            !mesh.frustumCulled ||
            geometry.drawRange.start !== 0 ||
            geometry.drawRange.count !== Infinity ||
            Object.keys(geometry.morphAttributes).length ||
            size.x > CELL_SIZE ||
            size.z > CELL_SIZE ||
            geometry.attributes.position.count >
                MAX_VERTICES
        ) {
            return;
        }

        // Keep vegetation independently distance-culled.
        if (foliage) return;

        const attributes = Object.entries(
            geometry.attributes
        ).sort(([a], [b]) => a.localeCompare(b));

        if (
            attributes.some(([, attribute]) =>
                attribute.isInterleavedBufferAttribute
            )
        ) {
            return;
        }

        const signature = attributes.map(
            ([name, attribute]) => [
                name,
                attribute.itemSize,
                attribute.normalized,
                attribute.array.constructor.name,
                attribute.gpuType
            ].join(":")
        ).join("|");

        const key = [
            Math.floor(center.x / CELL_SIZE),
            Math.floor(center.z / CELL_SIZE),
            material.uuid,
            signature,
            Boolean(geometry.index),
            mesh.castShadow,
            mesh.receiveShadow,
            mesh.layers.mask
        ].join("/");

        if (!groups.has(key)) {
            groups.set(key, []);
        }

        groups.get(key).push(mesh);
    });

    const renderRoot = new THREE.Group();

    renderRoot.name = "VX_PACIFIC_OPTIMIZED_WORLD";

    function createBatch(meshes) {

        if (meshes.length < 2) return;

        const geometries = [];

        let merged = null;

        try {

            for (const mesh of meshes) {

                const geometry =
                    mesh.geometry.clone();

                geometries.push(geometry);

                geometry.applyMatrix4(
                    mesh.matrixWorld
                );
            }

            merged = mergeGeometries(
                geometries,
                false
            );

            if (!merged) return;

            merged.computeBoundingBox();
            merged.computeBoundingSphere();

            const first = meshes[0];

            const batch = new THREE.Mesh(
                merged,
                first.material
            );

            batch.name =
                "VX_STATIC_BATCH_" + stats.batches;

            batch.castShadow = first.castShadow;
            batch.receiveShadow = first.receiveShadow;
            batch.layers.mask = first.layers.mask;
            batch.frustumCulled = true;

            // Render-only geometry.
            batch.userData.chamonixCollider = false;
            batch.userData.pacificCollisionV2 = false;

            batch.updateMatrix();
            batch.matrixAutoUpdate = false;

            renderRoot.add(batch);

            // Original meshes remain available to Rapier.
            for (const mesh of meshes) {
                mesh.visible = false;
            }

            stats.batchedMeshes += meshes.length;
            stats.batches++;

        } catch (error) {

            merged?.dispose();

            console.warn(
                "[Pacific Rush] Batch skipped:",
                error
            );

        } finally {

            for (const geometry of geometries) {
                geometry.dispose();
            }
        }
    }

    for (const meshes of groups.values()) {

        let chunk = [];
        let vertices = 0;

        for (const mesh of meshes) {

            const count =
                mesh.geometry.attributes.position.count;

            if (
                chunk.length &&
                vertices + count > MAX_VERTICES
            ) {
                createBatch(chunk);

                chunk = [];
                vertices = 0;
            }

            chunk.push(mesh);
            vertices += count;
        }

        createBatch(chunk);
    }

    scene.add(renderRoot);

    renderRoot.updateMatrixWorld(true);

    renderRoot.traverse(object => {
        object.matrixAutoUpdate = false;
        object.matrixWorldAutoUpdate = false;
    });

    // Distance-based visibility for decorative vegetation.
    // Road, terrain and structural colliders are excluded.

    const SHOW_DISTANCE = 450;
    const HIDE_DISTANCE = 500;

    const UPDATE_INTERVAL = 0.15;

    let elapsed = UPDATE_INTERVAL;

    const cameraPosition = new THREE.Vector3();

    function update(camera, dt) {

        elapsed += dt;

        if (elapsed < UPDATE_INTERVAL) return;

        elapsed = 0;

        camera.getWorldPosition(cameraPosition);

        for (const item of vegetation) {

            const distance =
                cameraPosition.distanceTo(item.center) -
                item.radius;

            const visible = item.visible
                ? distance < HIDE_DISTANCE
                : distance < SHOW_DISTANCE;

            if (visible !== item.visible) {

                item.object.visible = visible;
                item.visible = visible;
            }
        }
    }

    console.info(
        "[Pacific Rush Optimization]",
        {
            ...stats,

            meshReduction:
                stats.batchedMeshes - stats.batches
        }
    );

    return {
        update,
        stats
    };
}