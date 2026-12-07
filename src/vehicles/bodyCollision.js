import * as THREE from "three";

import { ConvexGeometry } from
    "three/addons/geometries/ConvexGeometry.js";

// VX_BODY_COLLISION_V4

const cache = new Map();

export function extractBodyHull(vehicle) {

    const id = vehicle.config.id;

    if (cache.has(id)) {
        return cache.get(id);
    }

    const {
        root,
        model,
        wheels,
        steering,
        size
    } = vehicle;

    root.updateWorldMatrix(true, true);

    const inverse = root.matrixWorld.clone().invert();

    // Exclude the wheel assemblies and steering wheel.
    // Existing raycast suspension remains independent.

    const excluded = new Set([
        ...wheels.map(w => w.object),
        steering
    ]);

    function isExcluded(object) {

        let current = object;

        while (current && current !== root) {

            if (excluded.has(current)) {
                return true;
            }

            current = current.parent;
        }

        return false;
    }

    const points = [];
    const unique = new Set();

    const vertex = new THREE.Vector3();
    const matrix = new THREE.Matrix4();

    // Extract body vertices in vehicle-local coordinates.

    model.traverse(object => {

        if (!object.isMesh || isExcluded(object)) {
            return;
        }

        const position =
            object.geometry?.attributes?.position;

        if (!position) {
            return;
        }

        matrix.multiplyMatrices(
            inverse,
            object.matrixWorld
        );

        for (let i = 0; i < position.count; i++) {

            vertex.fromBufferAttribute(position, i);
            vertex.applyMatrix4(matrix);

            if (
                !Number.isFinite(vertex.x) ||
                !Number.isFinite(vertex.y) ||
                !Number.isFinite(vertex.z)
            ) {
                continue;
            }

            // Remove nearly identical vertices.

            const key = [
                Math.round(vertex.x * 1000),
                Math.round(vertex.y * 1000),
                Math.round(vertex.z * 1000)
            ].join(",");

            if (unique.has(key)) {
                continue;
            }

            unique.add(key);
            points.push(vertex.clone());
        }
    });

    if (points.length < 4) {
        throw new Error(
            `Insufficient body geometry: ${id}`
        );
    }

    // ========================================================
    // GEOMETRY OPTIMIZATION
    // ========================================================

    const cell = Math.max(
        0.025,
        Math.max(size.x, size.y, size.z) / 100
    );

    const cells = new Map();

    for (const p of points) {

        const key = [
            Math.floor(p.x / cell),
            Math.floor(p.y / cell),
            Math.floor(p.z / cell)
        ].join(",");

        let bucket = cells.get(key);

        if (!bucket) {

            bucket = Array(6).fill(p);

            cells.set(key, bucket);
        }

        // Preserve extreme points along each axis.

        if (p.x < bucket[0].x) bucket[0] = p;
        if (p.x > bucket[1].x) bucket[1] = p;

        if (p.y < bucket[2].y) bucket[2] = p;
        if (p.y > bucket[3].y) bucket[3] = p;

        if (p.z < bucket[4].z) bucket[4] = p;
        if (p.z > bucket[5].z) bucket[5] = p;
    }

    const reduced = [
        ...new Set([...cells.values()].flat())
    ];

    if (reduced.length < 4) {
        throw new Error(
            `Insufficient optimized geometry: ${id}`
        );
    }

    // ========================================================
    // CONVEX HULL GENERATION
    // ========================================================

    const geometry = new ConvexGeometry(reduced);

    const attribute = geometry.attributes.position;

    const hull = [];
    const hullKeys = new Set();

    try {

        for (let i = 0; i < attribute.count; i++) {

            vertex.fromBufferAttribute(attribute, i);

            const key = [
                vertex.x,
                vertex.y,
                vertex.z
            ].join(",");

            if (hullKeys.has(key)) {
                continue;
            }

            hullKeys.add(key);

            hull.push(
                vertex.x,
                vertex.y,
                vertex.z
            );
        }

    } finally {

        geometry.dispose();
    }

    if (
        hull.length < 12 ||
        !hull.every(Number.isFinite)
    ) {
        throw new Error(
            `Invalid convex body hull: ${id}`
        );
    }

    const result = Float32Array.from(hull);

    const bounds = new THREE.Box3()
        .setFromArray(result);

    const dimensions = bounds.getSize(
        new THREE.Vector3()
    );

    if (
        dimensions.x <= 0 ||
        dimensions.y <= 0 ||
        dimensions.z <= 0
    ) {
        throw new Error(
            `Invalid body dimensions: ${id}`
        );
    }

    // ========================================================
    // BODY COLLISION DIAGNOSTICS
    // ========================================================

    console.info("[VelocityX Body Collision V4]", {

        vehicle: id,

        originalVertices: points.length,

        optimizedVertices: reduced.length,

        hullVertices: result.length / 3,

        width: dimensions.x.toFixed(3),

        height: dimensions.y.toFixed(3),

        length: dimensions.z.toFixed(3),

        underside: bounds.min.y.toFixed(3),

        roof: bounds.max.y.toFixed(3),

        wheelCount: wheels.length

    });

    cache.set(id, result);

    return result;
}

// ============================================================
// RAPIER CHASSIS COLLIDER
// ============================================================

export function createBodyCollider(RAPIER, vehicle) {

    const vertices = extractBodyHull(vehicle);

    const descriptor =
        RAPIER.ColliderDesc.convexHull(vertices);

    if (!descriptor) {

        cache.delete(vehicle.config.id);

        throw new Error(
            `Rapier rejected body hull: ${vehicle.config.id}`
        );
    }

    // Preserve the existing Arcade V8 mass distribution.
    // The collider must not introduce additional mass.

    return descriptor
        .setMass(0)
        .setFriction(0.18);
}