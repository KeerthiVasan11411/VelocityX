
import * as T from "three";
let rapierPromise = null;
// Vehicle-scale collision proxy for alpha-cutout scenery. At most 16
// subtriangles per source face, rather than 256 texture-scale fragments.
// Both browser and build-time server physics use this exact policy.
const ALPHA_COLLISION_MAX_DEPTH = 2;

async function loadRapier() {
    rapierPromise ??= import("@dimforge/rapier3d-compat").then(
        (module) => module.default ?? module
    );

    return rapierPromise;
}

// Starts downloading/parsing Rapier without creating a physics world.
export function preloadRapier() {
    return loadRapier();
}

// Re-use the exact mesh descriptor in browser and prepared server worlds.
export function createStaticMeshCollider(RAPIER, world, mesh) {
    return world.createCollider(
        RAPIER.ColliderDesc.trimesh(mesh.vertices, mesh.indices, mesh.flags).setFriction(mesh.friction)
    );
}

export async function createPhysicsWorld(scene, onMesh) {
    const RAPIER = await loadRapier();
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    world.timestep = 1 / 120;
    const masks = new Map();
    const roadColliders = new Set();
    let colliderCount = 0;
    function addMesh(vertices, indices, flags, friction, isRoad) {
        const mesh = {
            vertices: Float32Array.from(vertices), indices: Uint32Array.from(indices),
            flags, friction, isRoad,
        };
        const collider = createStaticMeshCollider(RAPIER, world, mesh);
        if (isRoad) roadColliders.add(collider.handle);
        colliderCount++;
        onMesh?.(mesh);
    }
    // PACIFIC_RUSH_COLLISION_V2: batch static geometry after full transform.
    const pacificGroups = [[], []]; // 0 road; 1 obstacles and terrain
    function emitPacificBatches() {
        const maxTriangles = 8000;
        const v = new T.Vector3();
        for (let groupIndex = 0; groupIndex < pacificGroups.length; groupIndex++) {
            let vertices = [],
                indices = [],
                triangles = 0;
            function flush() {
                if (!indices.length) return;
                const F = RAPIER.TriMeshFlags;
                const flags =
                    (F?.FIX_INTERNAL_EDGES ?? 0) |
                    (F?.MERGE_DUPLICATE_VERTICES ?? 0) |
                    (F?.DELETE_DEGENERATE_TRIANGLES ?? 0);
                addMesh(vertices, indices, flags, 1.2, groupIndex === 0);
                vertices = [];
                indices = [];
                triangles = 0;
            }
            for (const mesh of pacificGroups[groupIndex]) {
                const g = mesh.geometry,
                    position = g.attributes.position,
                    idx = g.index;
                if (!position || position.count < 3) continue;
                const count = idx ? idx.count : position.count;
                const validFaces = [];
                for (let i = 0; i + 2 < count; i += 3) {
                    const a = idx ? idx.getX(i) : i,
                        b = idx ? idx.getX(i + 1) : i + 1,
                        c = idx ? idx.getX(i + 2) : i + 2;
                    if (a !== b && b !== c && a !== c) validFaces.push(a, b, c);
                }
                if (!validFaces.length) continue;
                if (triangles && triangles + validFaces.length / 3 > maxTriangles) flush();
                const start = vertices.length / 3;
                for (let i = 0; i < position.count; i++) {
                    v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
                    vertices.push(v.x, v.y, v.z);
                }
                for (const id of validFaces) indices.push(start + id);
                triangles += validFaces.length / 3;
                if (triangles >= maxTriangles) flush();
            }
            flush();
        }
    }

    function mask(mat) {
        const tex = mat.map;
        if (!tex || !mat.transparent) return null;
        if (masks.has(tex)) return masks.get(tex);
        const image = tex.image;
        if (!image || !image.width || !image.height) return null;
        const { width, height } = image;
        let data = image.data;
        if (!data) {
            const canvas = document.createElement("canvas");
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext("2d", { willReadFrequently: true });
            ctx.drawImage(image, 0, 0);
            data = ctx.getImageData(0, 0, width, height).data;
        }
        tex.updateMatrix();
        const uv = new T.Vector2();
        const sample = (u, v) => {
            uv.set(u, v);
            tex.transformUv(uv);
            const x = Math.min(width - 1, Math.max(0, Math.floor(uv.x * width)));
            const y = Math.min(height - 1, Math.max(0, Math.floor(uv.y * height)));
            return data[(y * width + x) * 4 + 3] >= 128;
        };
        masks.set(tex, sample);
        return sample;
    }
    scene.updateMatrixWorld(true);
    try {
        scene.traverse((m) => {
            if (!m.isMesh || !m.userData.chamonixCollider) return;
            if (m.userData.pacificCollisionV2) {
                pacificGroups[m.userData.pacificRoad ? 0 : 1].push(m);
                return;
            }
            const g = m.geometry,
                p = g.attributes.position,
                uv = g.attributes.uv,
                idx = g.index;
            const mat = m.material;
            const alpha = !Array.isArray(mat) && uv ? mask(mat) : null;
            const vertices = [];
            let indices = [];
            if (!alpha) {
                const v = new T.Vector3();
                for (let i = 0; i < p.count; i++) {
                    v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
                    vertices.push(v.x, v.y, v.z);
                }
                indices = idx
                    ? Array.from(idx.array)
                    : Array.from({ length: p.count }, (_, i) => i);
            } else {
                const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
                const emit = (a, b, c) => {
                    const i = vertices.length / 3;
                    vertices.push(...a.slice(0, 3), ...b.slice(0, 3), ...c.slice(0, 3));
                    indices.push(i, i + 1, i + 2);
                };
                const solid = (a) => alpha(a[3], a[4]);
                function split(a, b, c, depth) {
                    const ab = mid(a, b),
                        bc = mid(b, c),
                        ca = mid(c, a),
                        center = mid(ab, c);
                    const hits = [a, b, c, ab, bc, ca, center].filter(solid).length;
                    if (hits === 7) {
                        emit(a, b, c);
                        return;
                    }
                    if (depth >= ALPHA_COLLISION_MAX_DEPTH) {
                        if (hits >= 2) emit(a, b, c);
                        return;
                    }
                    split(a, ab, ca, depth + 1);
                    split(ab, b, bc, depth + 1);
                    split(ca, bc, c, depth + 1);
                    split(ab, bc, ca, depth + 1);
                }
                const v = new T.Vector3();
                const read = (i) => {
                    v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
                    return [v.x, v.y, v.z, uv.getX(i), uv.getY(i)];
                };
                const count = idx ? idx.count : p.count;
                for (let i = 0; i + 2 < count; i += 3)
                    split(...[0, 1, 2].map((k) => read(idx ? idx.getX(i + k) : i + k)), 0);
            }
            if (!indices.length) return;
            if (!vertices.every(Number.isFinite)) throw Error("Invalid collider " + m.name);
            const isRoad =
                m.userData.pacificRoad === true ||
                /^(area[123]_road.*(?:asphalt|shortcut|wood)|insb_road_insb_road|insb_road_group3_wood)/i.test(
                    m.name
                );

            let flags = 0;

            if (alpha) {
                const F = RAPIER.TriMeshFlags;
                flags = (F?.MERGE_DUPLICATE_VERTICES ?? 0) |
                    (F?.DELETE_DEGENERATE_TRIANGLES ?? 0);
            } else if (isRoad) {
                const F = RAPIER.TriMeshFlags;

                if (F && typeof F.FIX_INTERNAL_EDGES === "number") {
                    flags =
                        F.FIX_INTERNAL_EDGES |
                        (F.MERGE_DUPLICATE_VERTICES ?? 0) |
                        (F.DELETE_DEGENERATE_TRIANGLES ?? 0);
                }
            }

            addMesh(vertices, indices, flags, 1, isRoad);
        });
        if (pacificGroups[0].length || pacificGroups[1].length) {
            emitPacificBatches();
        }
        if (!colliderCount) throw Error("No map colliders");

        return { RAPIER, world, colliderCount, roadColliders };
    } catch (e) {
        world.free();
        throw e;
    }
}
