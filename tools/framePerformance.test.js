import assert from "node:assert/strict";
import * as THREE from "three";
import { FrameTiming, FramePacer } from "../src/graphics/frameTiming.js";
import { optimizeStaticMap } from "../src/maps/staticBatching.js";
import { splitSpatialMesh } from "../src/maps/spatialMeshCulling.js";
import { createEnvironmentManager } from "../src/environment/environmentManager.js";

const timing = new FrameTiming();
for (let i = 0; i <= 180; i++) timing.record(i * 1000 / 60, 2, 3);
assert.ok(Math.abs(timing.report.fps - 60) < .01);
assert.ok(Math.abs(timing.report.low1 - 60) < .01);
let at = 3000;
timing.record(at += 120, 2, 3);
for (let i = 0; i < 30; i++) timing.record(at += 1000 / 60, 2, 3);
assert.ok(timing.report.fps > 50 && timing.report.fps < 60, JSON.stringify(timing.report));
assert.ok(timing.report.low1 < 20, "real 120 ms stall must be visible in 1% low");
assert.ok(timing.report.worstFrameMs >= 119);
timing.reset();
assert.equal(timing.report, null);
assert.equal(timing.text, "FPS --");
// A 120 FPS adaptive ceiling follows 60/90/120 Hz displays, while
// explicit 60/90 FPS caps remain stable on faster displays.
for (const hz of [60, 90, 120, 144, 165]) {
    for (const cap of [60, 90, 120]) {
        const pacer = new FramePacer();
        pacer.setLimit(cap);
        let rendered = 0;
        for (let i = 0; i < hz * 10; i++) if (pacer.shouldRender(i * 1000 / hz)) rendered++;
        const expected = Math.min(hz, cap) * 10;
        assert.ok(Math.abs(rendered - expected) <= 1, `${hz} Hz / ${cap} FPS: ${rendered} vs ${expected}`);
    }
}
const pacer = new FramePacer();
pacer.setLimit(60);
assert.equal(pacer.shouldRender(0), true);
assert.equal(pacer.shouldRender(100), true);
assert.equal(pacer.shouldRender(104), false, "no burst after stall");
assert.equal(pacer.shouldRender(100 + 1000/60), true);
console.log("FRAME TIMING PASS: stable cap, measured stutter and 1% low, no catch-up bursts");

// A material spans the length of a large track. Preserve every triangle,
// UV and transform while culling groups that are outside the driving view.
const geometry = new THREE.BufferGeometry();
const verts = [], uvs = [];
for (let cell = 0; cell < 10; cell++) {
    for (let face = 0; face < 600; face++) {
        const x = cell * 100 + face % 30, z = Math.floor(face / 30);
        verts.push(x, 0, z, x + .2, 0, z, x, 0, z + .2);
        uvs.push(0, 0, 1, 0, 0, 1);
    }
}
geometry.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial());
mesh.position.set(20, 5, 20);
mesh.userData.chamonixCollider = true;
mesh.updateMatrixWorld(true);
const camera = new THREE.PerspectiveCamera(60, 1, .15, 75);
const views = [];
for (let i = 0; i < 10; i++) {
    camera.position.set(20 + i * 100 + 15, 12, -8);
    camera.lookAt(20 + i * 100 + 15, 5, 30);
    camera.updateMatrixWorld(true);
    views.push(new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)));
}
const result = splitSpatialMesh(mesh, views, { cellSize: 100, drawCost: 100 });
assert.ok(result && result.after < result.before * .3, JSON.stringify(result && {before:result.before,after:result.after}));
const indices = result.meshes.flatMap(chunk => {
    assert.equal(chunk.material,mesh.material);
    assert.equal(chunk.geometry.attributes.position,geometry.attributes.position);
    assert.equal(chunk.geometry.attributes.uv,geometry.attributes.uv);
    assert.equal(chunk.userData.chamonixCollider,undefined);
    assert.deepEqual(chunk.matrixWorld.elements,mesh.matrixWorld.elements);
    const indices = Array.from(chunk.geometry.index.array);
    for (const i of indices) assert.ok(chunk.geometry.boundingBox.containsPoint(new THREE.Vector3().fromBufferAttribute(geometry.attributes.position,i)));
    return indices;
}).sort((a,b)=>a-b);
assert.deepEqual(indices,Array.from({length:geometry.attributes.position.count},(_,i)=>i));
assert.ok(mesh.visible && mesh.userData.chamonixCollider);
mesh.material.transparent = true;
assert.equal(splitSpatialMesh(mesh,views),null);
console.log("SPATIAL CULLING PASS", JSON.stringify({chunks:result.meshes.length,before:result.before,after:result.after}));

// Adaptive opaque batching never alters the source geometry or transparent
// objects; groups may expand only when sampled submission cost improves.
const batchScene = new THREE.Scene(), map = new THREE.Group();
batchScene.add(map);
const mat = new THREE.MeshBasicMaterial();
const transparent = new THREE.MeshBasicMaterial({ transparent: true, opacity: .5 });
const sources = [];
for (let i = 0; i < 20; i++) {
    const piece = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat);
    piece.position.set((i % 5) * 330, 0, Math.floor(i / 5) * 330);
    piece.userData.pacificCollisionV2 = true;
    sources.push(piece);
    map.add(piece);
}
const glass = new THREE.Mesh(new THREE.BoxGeometry(), transparent);
map.add(glass);
const optimized = optimizeStaticMap(map, batchScene, {
    pacificRoute: {x: 0, z: 0, span: 1500},
    samples: [{p: new THREE.Vector3(0, 0, 0)}],
});
const batchStats = optimized.userData.adaptiveBatching;
assert.ok(batchStats.selectedBatches <= batchStats.baselineBatches);
assert.ok(batchStats.estimatedSelectedDraws <= batchStats.estimatedBaselineDraws);
assert.ok(glass.visible && glass.material === transparent);
for (const piece of sources) {
    assert.ok(piece.userData.pacificCollisionV2 && piece.parent === map);
    assert.equal(piece.geometry.index.count, 36);
}
const renderedIndices = optimized.children.reduce((n, piece) => n + (piece.geometry.index?.count ?? piece.geometry.attributes.position.count), 0)
    + sources.filter(piece => piece.visible).reduce((n, piece) => n + piece.geometry.index.count, 0);
assert.equal(renderedIndices, sources.length * 36);
console.log("ADAPTIVE BATCHING PASS", JSON.stringify(batchStats));

// Weather uses static geometry & uniform changes, preserving particle count.
globalThis.matchMedia = () => ({matches:false});
globalThis.window = {devicePixelRatio:1};
const scene = new THREE.Scene();
scene.background = new THREE.Color();
const ambient = new THREE.HemisphereLight();
const sun = new THREE.DirectionalLight();
const weather = createEnvironmentManager({scene,camera,ambient,sun});
const snow = scene.children.find(x=>x.isPoints);
const version = snow.geometry.attributes.position.version;
weather.setMode("snow");
for (let i=0; i<120; i++) { camera.position.x += .2; weather.update(1/60); }
assert.equal(snow.geometry.attributes.position.version,version,"GPU snow must not upload per frame");
assert.equal(snow.geometry.attributes.position.count,9000);
assert.ok(Math.abs(snow.material.uniforms.uTime.value-2)<1e-8);
assert.equal(snow.material.uniforms.uCenter.value.x,camera.position.x);
weather.setMode("day"); assert.equal(snow.visible,false);
weather.dispose();
console.log("GPU WEATHER PASS: 9,000 particles, zero CPU position-buffer uploads");
