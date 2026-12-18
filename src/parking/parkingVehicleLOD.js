import * as THREE from "three";
import { MeshoptSimplifier } from "meshoptimizer";

// VX_V1417_VEHICLE_LOD

export async function initializeVehicleLOD() {
    await MeshoptSimplifier.ready;

    return MeshoptSimplifier.supported;
}

export function createSimplifiedGeometry(
    source,
    ratio,
    error
) {
    if (
        ratio >= 1 ||
        !MeshoptSimplifier.supported ||
        source.groups.length > 1
    ) {
        return source;
    }

    const position = source.getAttribute("position");

    if (!position || position.count < 30) {
        return source;
    }

    const positions = new Float32Array(
        position.count * 3
    );

    for (let i = 0; i < position.count; i++) {
        positions[i * 3] = position.getX(i);
        positions[i * 3 + 1] = position.getY(i);
        positions[i * 3 + 2] = position.getZ(i);
    }

    const indices = source.index
        ? Uint32Array.from(source.index.array)
        : Uint32Array.from(
            { length: position.count },
            (_, i) => i
        );

    const target = Math.min(
        indices.length,
        Math.max(
            24,
            Math.floor(indices.length * ratio / 3) * 3
        )
    );

    if (target >= indices.length) {
        return source;
    }

    try {
        const normal = source.getAttribute("normal");
        const uv = source.getAttribute("uv");

        const stride =
            (normal ? 3 : 0) +
            (uv ? 2 : 0);

        let simplified;

        if (stride > 0) {
            const attributes = new Float32Array(
                position.count * stride
            );

            const weights = [];

            if (normal) {
                weights.push(0.5, 0.5, 0.5);
            }

            if (uv) {
                weights.push(1, 1);
            }

            for (let i = 0; i < position.count; i++) {
                let offset = i * stride;

                if (normal) {
                    attributes[offset++] = normal.getX(i);
                    attributes[offset++] = normal.getY(i);
                    attributes[offset++] = normal.getZ(i);
                }

                if (uv) {
                    attributes[offset++] = uv.getX(i);
                    attributes[offset++] = uv.getY(i);
                }
            }

            [simplified] =
                MeshoptSimplifier.simplifyWithAttributes(
                    indices,
                    positions,
                    3,
                    attributes,
                    stride,
                    weights,
                    null,
                    target,
                    error,
                    []
                );
        } else {
            [simplified] = MeshoptSimplifier.simplify(
                indices,
                positions,
                3,
                target,
                error,
                []
            );
        }

        if (
            !simplified.length ||
            simplified.length >= indices.length
        ) {
            return source;
        }

        const geometry = new THREE.BufferGeometry();

        // Share original vertex buffers.
        // Only the triangle index buffer changes.

        for (const [name, attribute] of Object.entries(
            source.attributes
        )) {
            geometry.setAttribute(name, attribute);
        }

        geometry.setIndex(
            new THREE.BufferAttribute(simplified, 1)
        );

        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();

        return geometry;

    } catch (error) {
        console.warn(
            "[VelocityX LOD] Original geometry preserved",
            error
        );

        return source;
    }
}

export const VEHICLE_LOD_PROFILES = [
    { ratio: 1.00, error: 0.000 },
    { ratio: 0.40, error: 0.015 },
    { ratio: 0.15, error: 0.040 },
    { ratio: 0.05, error: 0.080 }
];

export function selectVehicleLOD(
    distance,
    previous = -1
) {
    const limits = [12, 25, 50];

    let level = 0;

    while (
        level < limits.length &&
        distance > limits[level]
    ) {
        level++;
    }

    // Hysteresis prevents rapid LOD switching.

    if (previous >= 0 && previous < 4) {
        if (
            level > previous &&
            distance < limits[previous] * 1.15
        ) {
            return previous;
        }

        if (
            level < previous &&
            distance > limits[previous - 1] * 0.85
        ) {
            return previous;
        }
    }

    return level;
}