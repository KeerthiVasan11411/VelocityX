import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export function optimizeStaticMap(root, scene) {
    const CELL_SIZE = 320;
    const MAX_BATCH_VERTICES = 480000;

    const groups = new Map();
    const box = new THREE.Box3();
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();

    root.updateMatrixWorld(true);

    function visibleInHierarchy(object) {
        for (let node = object; node; node = node.parent) {
            if (!node.visible) return false;
        }
        return true;
    }

    function getSignature(geometry) {
        const attributes = Object.entries(geometry.attributes).sort(([a], [b]) =>
            a.localeCompare(b)
        );

        if (attributes.some(([, attribute]) => attribute.isInterleavedBufferAttribute)) {
            return null;
        }

        return attributes
            .map(([name, attribute]) =>
                [
                    name,
                    attribute.itemSize,
                    attribute.normalized,
                    attribute.array.constructor.name,
                    attribute.gpuType ?? "",
                ].join(":")
            )
            .join("|");
    }

    root.traverse((mesh) => {
        if (!mesh.isMesh) return;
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
            mesh.morphTargetInfluences?.length ||
            material.transparent ||
            material.transmission > 0 ||
            material.isShaderMaterial ||
            mesh.matrixWorld.determinant() <= 0 ||
            mesh.renderOrder !== 0 ||
            !mesh.frustumCulled ||
            geometry.drawRange.start !== 0 ||
            geometry.drawRange.count !== Infinity ||
            Object.keys(geometry.morphAttributes).length
        ) {
            return;
        }

        box.setFromObject(mesh);

        if (box.isEmpty()) return;

        box.getCenter(center);
        box.getSize(size);

        if (
            size.x > CELL_SIZE * 2.5 ||
            size.z > CELL_SIZE * 2.5 ||
            geometry.attributes.position.count > MAX_BATCH_VERTICES
        ) {
            return;
        }

        const signature = getSignature(geometry);

        if (!signature) return;
        const cellX = Math.floor(center.x / CELL_SIZE);
        const cellZ = Math.floor(center.z / CELL_SIZE);

        const key = [
            cellX,
            cellZ,
            material.uuid,
            signature,
            Boolean(geometry.index),
            mesh.castShadow,
            mesh.receiveShadow,
            mesh.layers.mask,
        ].join("/");

        let group = groups.get(key);

        if (!group) {
            group = [];
            groups.set(key, group);
        }

        group.push(mesh);
    });

    const renderRoot = new THREE.Group();
    renderRoot.name = "PacificStaticWorld";

    scene.add(renderRoot);

    function createBatch(meshes) {
        if (meshes.length < 2) return;

        const geometries = [];
        let merged = null;

        try {
            for (const mesh of meshes) {
                const geometry = mesh.geometry.clone();
                geometry.applyMatrix4(mesh.matrixWorld);
                geometries.push(geometry);
            }

            merged = mergeGeometries(geometries, false);

            if (!merged) return;

            merged.computeBoundingBox();
            merged.computeBoundingSphere();

            const first = meshes[0];

            const batch = new THREE.Mesh(merged, first.material);

            batch.castShadow = first.castShadow;
            batch.receiveShadow = first.receiveShadow;
            batch.layers.mask = first.layers.mask;
            batch.frustumCulled = true;

            batch.userData.chamonixCollider = false;
            batch.userData.pacificCollisionV2 = false;
            batch.userData.vxRenderBatch = true;

            batch.matrixAutoUpdate = false;

            renderRoot.add(batch);
            for (const mesh of meshes) {
                mesh.visible = false;
            }
        } catch (error) {
            if (merged) merged.dispose();

            console.warn("Pacific static batch skipped:", error);
        } finally {
            for (const geometry of geometries) {
                geometry.dispose();
            }
        }
    }

    for (const meshes of groups.values()) {
        let chunk = [];
        let vertexCount = 0;

        for (const mesh of meshes) {
            const count = mesh.geometry.attributes.position.count;

            if (chunk.length && vertexCount + count > MAX_BATCH_VERTICES) {
                createBatch(chunk);
                chunk = [];
                vertexCount = 0;
            }

            chunk.push(mesh);
            vertexCount += count;
        }

        createBatch(chunk);
    }

    renderRoot.updateMatrixWorld(true);

    renderRoot.traverse((object) => {
        object.matrixAutoUpdate = false;
        object.matrixWorldAutoUpdate = false;
    });

    return renderRoot;
}
