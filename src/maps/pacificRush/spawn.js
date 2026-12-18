// Pacific Rush V3: spawn only on a continuous, unobstructed stretch of track.
// The source GLB is fragmented into many material meshes, so mesh names and
// arbitrary triangle indices cannot be used to find a safe spawn.
export function findPacificSafeSpawn({ root, samples, roadTriangles, T }) {
    const cellSize = 14;
    const grid = new Map();
    const bucket = (x, z) => `${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`;
    const boxes = [];
    const box = new T.Box3(),
        size = new T.Vector3();

    root.updateMatrixWorld(true);
    root.traverse((mesh) => {
        if (!mesh.isMesh || !mesh.userData.pacificCollisionV2 || mesh.userData.pacificRoad) return;
        box.setFromObject(mesh);
        if (box.isEmpty()) return;
        box.getSize(size);
        // Disconnected large merged scenery can have enormous AABBs. Those
        // would cover entire roads despite their actual geometry being distant.
        if (size.x > 70 || size.z > 70 || size.y > 75) return;
        boxes.push({
            minX: box.min.x,
            maxX: box.max.x,
            minY: box.min.y,
            maxY: box.max.y,
            minZ: box.min.z,
            maxZ: box.max.z,
        });
    });

    // Spatially bucket road triangles. Nearby-point checks are O(local
    // triangles) rather than raycasting against every road mesh each time.
    for (const tri of roadTriangles) {
        const [a, b, c] = tri;
        const minX = Math.min(a.x, b.x, c.x),
            maxX = Math.max(a.x, b.x, c.x);
        const minZ = Math.min(a.z, b.z, c.z),
            maxZ = Math.max(a.z, b.z, c.z);
        const x0 = Math.floor(minX / cellSize),
            x1 = Math.floor(maxX / cellSize);
        const z0 = Math.floor(minZ / cellSize),
            z1 = Math.floor(maxZ / cellSize);
        if ((x1 - x0 + 1) * (z1 - z0 + 1) > 1000) continue;
        const den = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
        if (Math.abs(den) < 1e-6) continue;
        const face = { a, b, c, den };
        for (let ix = x0; ix <= x1; ix++)
            for (let iz = z0; iz <= z1; iz++) {
                const key = `${ix},${iz}`;
                if (!grid.has(key)) grid.set(key, []);
                grid.get(key).push(face);
            }
    }

    function surfaceY(x, z, referenceY) {
        const nearby = grid.get(bucket(x, z));
        if (!nearby) return null;
        let best = null,
            bestDelta = Infinity;
        for (const { a, b, c, den } of nearby) {
            const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / den;
            const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / den;
            if (u < -0.002 || v < -0.002 || u + v > 1.002) continue;
            const y = u * a.y + v * b.y + (1 - u - v) * c.y;
            const delta = Math.abs(y - referenceY);
            if (delta < bestDelta) {
                best = y;
                bestDelta = delta;
            }
        }
        return bestDelta <= 1.5 ? best : null;
    }

    function clearance(p, forward, side) {
        let maxSlope = 0;
        // Full-size sports car plus driving margin: 7 m longitudinal,
        // 6 m lateral. All points must be supported by real road triangles.
        for (const l of [-3, 0, 3])
            for (const f of [-3.8, 0, 3.8]) {
                const x = p.x + side.x * l + forward.x * f;
                const z = p.z + side.z * l + forward.z * f;
                const y = surfaceY(x, z, p.y);
                if (y === null) return null;
                const delta = Math.abs(y - p.y);
                if (delta > 0.85) return null;
                maxSlope = Math.max(maxSlope, delta);
            }
        let clearance = Infinity;
        for (const b of boxes) {
            if (b.maxY < p.y - 1.25 || b.minY > p.y + 2.6) continue;
            // Oriented car footprint tested against obstacle AABB using 9
            // sampled points. Avoid beds, walls, signs and roadside barriers.
            for (const l of [-2.9, 0, 2.9])
                for (const f of [-3.8, 0, 3.8]) {
                    const x = p.x + side.x * l + forward.x * f;
                    const z = p.z + side.z * l + forward.z * f;
                    const dx = Math.max(b.minX - x, 0, x - b.maxX);
                    const dz = Math.max(b.minZ - z, 0, z - b.maxZ);
                    const d = Math.hypot(dx, dz);
                    if (d < 1.15) return null;
                    clearance = Math.min(clearance, d);
                }
        }
        return Math.min(clearance, 20) - maxSlope * 5;
    }

    // Sample candidates across the entire playable area rather than choosing
    // the midpoint of the GLB triangle array (which can be a road edge).
    const cap = 1500;
    const stride = Math.max(1, Math.ceil(samples.length / cap));
    let best = null,
        bestScore = -Infinity;
    const angles = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2];
    // GLB road triangulation normally places centroids off the lane centre.
    // Try small lateral shifts and orientations to find the true driving lane.
    for (let i = 0; i < samples.length; i += stride) {
        const s = samples[i];
        if (!Number.isFinite(s.p.x + s.p.y + s.p.z)) continue;
        const initial = s.tangent.clone().setY(0).normalize();
        if (initial.lengthSq() < 0.9) continue;
        for (const angle of angles) {
            const forward = new T.Vector3(
                initial.x * Math.cos(angle) - initial.z * Math.sin(angle),
                0,
                initial.x * Math.sin(angle) + initial.z * Math.cos(angle)
            );
            const side = new T.Vector3(-forward.z, 0, forward.x);
            for (const offset of [0, 1.5, -1.5, 3, -3]) {
                const p = s.p.clone().addScaledVector(side, offset);
                const correctedY = surfaceY(p.x, p.z, s.p.y);
                if (correctedY === null) continue;
                p.y = correctedY;
                const score = clearance(p, forward, side);
                if (score === null) continue;
                if (score > bestScore) {
                    bestScore = score;
                    best = { p, tangent: forward, normal: side };
                }
                if (score > 17) break;
            }
            if (bestScore > 17) break;
        }
        if (bestScore > 17) break;
    }
    if (!best)
        throw Error(
            "Pacific Rush: could not find a clear, wide road spawn. No unsafe fallback used."
        );
    return best;
}
