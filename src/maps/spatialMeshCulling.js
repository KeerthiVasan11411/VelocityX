import * as THREE from "three";
import { PACIFIC_ROUTE_UV } from "./pacificRush/roadPathUV.js";

const CELL = 240;
const MIN_FACES = 2500;
const DRAW_COST = 700; // conservative triangle-equivalent CPU submission estimate

// Sample actual route viewpoints, not arbitrary global camera positions.
// This is a workload estimate, not a GPU/FPS benchmark.
export function pacificRouteFrusta(track) {
    if (!track?.pacificRoute) return [];
    const { x, z, span } = track.pacificRoute;
    const points = PACIFIC_ROUTE_UV.map(([u, v]) => new THREE.Vector3(x + u * span, 0, z + v * span));
    const camera = new THREE.PerspectiveCamera(60, 1.6, .15, 70000);
    const projectionView = new THREE.Matrix4();
    const heading = new THREE.Vector3();
    const views = [];
    for (let i = 0; i < points.length; i += Math.max(1, Math.floor(points.length / 20))) {
        const point = points[i];
        let nearest = Infinity;
        for (const sample of track.samples) {
            const d = (sample.p.x - point.x) ** 2 + (sample.p.z - point.z) ** 2;
            if (d < nearest) { nearest = d; point.y = sample.p.y; }
        }
        heading.subVectors(points[(i + 1) % points.length], points[(i + points.length - 1) % points.length]).setY(0).normalize();
        for (const direction of [1, -1]) {
            camera.position.copy(point).addScaledVector(heading, -7 * direction);
            camera.position.y += 3.5;
            camera.lookAt(point.clone().addScaledVector(heading, 10 * direction));
            camera.updateMatrixWorld(true);
            projectionView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
            views.push(new THREE.Frustum().setFromProjectionMatrix(projectionView));
        }
    }
    return views;
}

// Use one index buffer per spatial cell with the exact original attributes.
// No simplification, duplicated triangles, modified UVs, or collision changes.
export function splitSpatialMesh(mesh, views, { minFaces = MIN_FACES, cellSize = CELL, drawCost = DRAW_COST } = {}) {
    const g = mesh.geometry;
    const position = g?.attributes?.position;
    const material = mesh.material;
    if (!mesh.isMesh || mesh.isSkinnedMesh || mesh.isInstancedMesh || mesh.isBatchedMesh ||
        !position || Array.isArray(material) || !material || material.transparent || material.transmission > 0 ||
        material.isShaderMaterial || !material.depthWrite || !material.depthTest || material.blending !== THREE.NormalBlending || material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile ||
        !mesh.frustumCulled || mesh.renderOrder !== 0 || mesh.children.length ||
        mesh.morphTargetInfluences?.length || Object.keys(g.morphAttributes).length ||
        g.drawRange.start !== 0 || g.drawRange.count !== Infinity || mesh.matrixWorld.determinant() <= 0) return null;
    const index = g.index;
    const count = index ? index.count : position.count;
    if (count % 3 || count / 3 < minFaces || !views.length) return null;
    g.computeBoundingBox();
    if (!g.boundingSphere) g.computeBoundingSphere();
    const worldBox = g.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
    const size = worldBox.getSize(new THREE.Vector3());
    if (Math.max(size.x, size.z) < cellSize * 1.4) return null;
    const cells = new Map();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), center = new THREE.Vector3();
    for (let i = 0; i < count; i += 3) {
        const ia = index ? index.getX(i) : i, ib = index ? index.getX(i + 1) : i + 1, ic = index ? index.getX(i + 2) : i + 2;
        a.fromBufferAttribute(position, ia); b.fromBufferAttribute(position, ib); c.fromBufferAttribute(position, ic);
        center.copy(a).add(b).add(c).multiplyScalar(1 / 3).applyMatrix4(mesh.matrixWorld);
        const key = Math.floor(center.x / cellSize) + "/" + Math.floor(center.z / cellSize);
        let cell = cells.get(key);
        if (!cell) cells.set(key, cell = { indices: [], bounds: new THREE.Box3() });
        cell.indices.push(ia, ib, ic);
        cell.bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    }
    if (cells.size < 2 || cells.size > 36) return null;
    const parts = [...cells.values()].map(cell => ({
        ...cell, sphere: cell.bounds.getBoundingSphere(new THREE.Sphere()),
    }));
    const originalSphere = g.boundingSphere.clone().applyMatrix4(mesh.matrixWorld);
    const spheres = parts.map(part => part.sphere.clone().applyMatrix4(mesh.matrixWorld));
    let before = 0, after = 0, beforeCalls = 0, afterCalls = 0;
    for (const view of views) {
        if (view.intersectsSphere(originalSphere)) { before += count / 3; beforeCalls++; }
        for (let i = 0; i < parts.length; i++) if (view.intersectsSphere(spheres[i])) {
            after += parts[i].indices.length / 3; afterCalls++;
        }
    }
    // Avoid creating dozens of draw calls to save a few triangles. Only
    // accept a measurable combined submission/triangle benefit.
    if (before === 0 ||
        after + drawCost * afterCalls >= .85 * (before + drawCost * beforeCalls) ||
        afterCalls - beforeCalls > views.length * 3) return null;
    const meshes = parts.map(part => {
        const geometry = new THREE.BufferGeometry();
        for (const [name, attr] of Object.entries(g.attributes)) geometry.setAttribute(name, attr);
        geometry.setIndex(new THREE.BufferAttribute(
            position.count > 65535 ? Uint32Array.from(part.indices) : Uint16Array.from(part.indices), 1));
        geometry.boundingBox = part.bounds;
        geometry.boundingSphere = part.sphere;
        const chunk = new THREE.Mesh(geometry, material);
        chunk.name = mesh.name + "-spatial";
        chunk.matrix.copy(mesh.matrixWorld);
        chunk.matrixWorld.copy(mesh.matrixWorld);
        chunk.matrixAutoUpdate = false;
        chunk.matrixWorldAutoUpdate = false;
        chunk.castShadow = mesh.castShadow;
        chunk.receiveShadow = mesh.receiveShadow;
        chunk.layers.mask = mesh.layers.mask;
        chunk.userData.vxSpatialRender = true;
        // Deliberately untagged for Rapier: the original remains the collision source.
        return chunk;
    });
    return { meshes, before, after, beforeCalls, afterCalls };
}
