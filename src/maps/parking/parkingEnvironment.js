import * as THREE from "three";

const WEATHER = {
    day: { horizon: 0xd4dfe5, zenith: 0x6095c2, cloud: 0xf4f6f5, fog: 0xc7dce0, grass: 0xffffff },
    evening: { horizon: 0xf2c2a1, zenith: 0x657f9f, cloud: 0xf9d4ba, fog: 0xd8b4a2, grass: 0xdcd4b9 },
    night: { horizon: 0x25394f, zenith: 0x080f22, cloud: 0x34465b, fog: 0x25394f, grass: 0x9daec4 },
    snow: { horizon: 0xc4d0d7, zenith: 0x9baebb, cloud: 0xe7edf0, fog: 0xc4d0d7, grass: 0xc2d4cd },
};

const clamp = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;

function smooth(a, b, value) {
    const t = clamp((value - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
}

function randomGenerator(seed) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}

function hash(x, y) {
    let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function noise(x, y) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const u = smooth(0, 1, x - ix);
    const v = smooth(0, 1, y - iy);
    return mix(mix(hash(ix, iy), hash(ix + 1, iy), u), mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), u), v);
}

function cloudNoise(x, y) {
    return (
        0.55 * noise(x, y) +
        0.25 * noise(2.03 * x + 15, 2.03 * y - 9) +
        0.13 * noise(4.11 * x - 8, 4.11 * y + 24) +
        0.07 * noise(8.2 * x + 10, 8.2 * y + 7)
    );
}

function rgb(hex) {
    return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function texture(data, width, height) {
    const result = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
    result.colorSpace = THREE.SRGBColorSpace;
    result.magFilter = THREE.LinearFilter;
    result.minFilter = THREE.LinearMipmapLinearFilter;
    result.generateMipmaps = true;
    result.needsUpdate = true;
    return result;
}

// A static panoramic sky, with cloud coverage continuous across the 360-degree
// seam. Bake it once per weather; no expensive volumetric sky in the frame loop.
function makeSky(mode) {
    const style = WEATHER[mode];
    const horizon = rgb(style.horizon);
    const zenith = rgb(style.zenith);
    const cloud = rgb(style.cloud);
    const width = 2048;
    const height = 1024;
    const data = new Uint8Array(width * height * 4);
    const sin = new Float32Array(width);
    const cos = new Float32Array(width);
    for (let x = 0; x < width; x++) {
        const a = ((x + 0.5) / width - 0.5) * Math.PI * 2;
        sin[x] = Math.sin(a);
        cos[x] = Math.cos(a);
    }
    for (let y = 0; y < height; y++) {
        const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
        const elevation = Math.max(0, Math.sin(latitude));
        const gradient = Math.pow(elevation, 0.65);
        const distance = Math.cos(latitude) / (elevation + 0.22);
        const cloudFade = smooth(0.025, 0.18, elevation);
        for (let x = 0; x < width; x++) {
            let opacity = 0;
            let shade = 1;
            if (cloudFade > 0) {
                const px = 2.6 * cos[x] * distance + 14;
                const py = 2.6 * sin[x] * distance - 5;
                const field = cloudNoise(px, py);
                opacity = smooth(mode === "snow" ? 0.30 : 0.49, 0.70, field) * cloudFade;
                shade = 0.88 + 0.12 * smooth(0.48, 0.75, field);
                if (mode === "night") opacity *= 0.50;
            }
            const i = (y * width + x) * 4;
            for (let c = 0; c < 3; c++) {
                data[i + c] = Math.round(mix(mix(horizon[c], zenith[c], gradient), cloud[c] * shade, opacity));
            }
            data[i + 3] = 255;
        }
    }
    const sky = texture(data, width, height);
    sky.mapping = THREE.EquirectangularReflectionMapping;
    sky.wrapS = THREE.RepeatWrapping;
    sky.minFilter = THREE.LinearFilter;
    sky.generateMipmaps = false;
    return sky;
}

// Small tile of mottled grass with fine texture. Mirrored repetition prevents
// a grid of visible seams without requiring a separately downloaded asset.
function makeGrass() {
    // VX_V1413_ENVIRONMENT
    const size = 512;
    const data = new Uint8Array(size * size * 4);
    const random = randomGenerator(871);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const coarse = noise(x / 76, y / 76);
            const medium = noise(x / 19, y / 24);
            const fine = random();
            const value =
                (coarse - 0.5) * 28 +
                (medium - 0.5) * 24 +
                (fine - 0.5) * 18;
            const i = (y * size + x) * 4;
            data[i] = 91 + value;
            data[i + 1] = 108 + value;
            data[i + 2] = 66 + value * 0.75;
            data[i + 3] = 255;
        }
    }
    const grass = texture(data, size, size);
    grass.wrapS = grass.wrapT = THREE.MirroredRepeatWrapping;
    grass.anisotropy = 4;
    return grass;
}

// A textured, irregular leaf-cluster silhouette. Crossed clusters have
// depth from every camera direction and use alpha testing rather than sorting.
function makeFoliage() {
    const size = 512;
    const data = new Uint8Array(size * size * 4);
    const random = randomGenerator(917);
    const clusters = Array.from({ length: 24 }, () => {
        const a = random() * Math.PI * 2;
        const r = Math.sqrt(random()) * 0.65;
        return { x: Math.cos(a) * r, y: Math.sin(a) * r, r: 0.23 + random() * 0.18 };
    });
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const u = 2 * x / (size - 1) - 1;
            const v = 2 * y / (size - 1) - 1;
            let density = 0;
            for (const cluster of clusters) {
                const d = Math.hypot(u - cluster.x, v - cluster.y) / cluster.r;
                density = Math.max(density, 1 - smooth(0.55, 1.12, d));
            }
            const leaves = noise(x / 2.5, y / 4.1);
            const mottled = noise(x / 13, y / 15);
            const edge = noise(x / 5, y / 6);
            const coverage = density + (edge - 0.5) * 0.5 + (leaves - 0.5) * 0.32;
            const sunlight = clamp(0.35 * (v + 1) / 2 + 0.40 * mottled + 0.25 * leaves, 0, 1);
            const i = (y * size + x) * 4;
            data[i] = mix(37, 113, sunlight);
            data[i + 1] = mix(61, 144, sunlight);
            data[i + 2] = mix(27, 69, sunlight);
            data[i + 3] = coverage > 0.30 && Math.hypot(u, v) < 0.99 ? 255 : 0;
        }
    }
    return texture(data, size, size);
}

export function createParkingEnvironment({ scene, root }) {
    const site = new THREE.Box3().setFromObject(root);
    const center = site.getCenter(new THREE.Vector3());
    const group = new THREE.Group();
    group.name = "Parking surroundings (visual only)";
    scene.add(group);
    const random = randomGenerator(41860);

    function distanceFromSite(x, z) {
        return Math.hypot(Math.max(site.min.x - x, x - site.max.x, 0), Math.max(site.min.z - z, z - site.max.z, 0));
    }

    function heightAt(x, z) {
        const distance = distanceFromSite(x, z);
        const hills = smooth(24, 180, distance);
        return -0.18 + hills * (4 + 16 * noise(x / 95 + 31, z / 95 + 27));
    }

    const ground = new THREE.PlaneGeometry(1100, 1100, 88, 88);
    ground.rotateX(-Math.PI / 2);
    ground.translate(center.x, 0, center.z);
    const positions = ground.getAttribute("position");
    const uvs = ground.getAttribute("uv");
    const colors = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i);
        const z = positions.getZ(i);
        positions.setY(i, heightAt(x, z));
        uvs.setXY(i, x / 3.5, z / 3.5);
        const variation = 0.72 + 0.28 * noise(x / 18, z / 18);
        colors.set([variation, variation, variation], i * 3);
    }
    ground.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    ground.computeVertexNormals();
    const groundMaterial = new THREE.MeshLambertMaterial({ map: makeGrass(), vertexColors: true });
    group.add(new THREE.Mesh(ground, groundMaterial));

    // Plant trees outside the original model's limits, leaving the parking
    // geometry, physical surface, spawn, minimap and training bays unchanged.
    const trees = [];
    for (let row = 0; row < 2; row++) {
        const offset = 7 + row * 20;
        const minX = site.min.x - offset;
        const maxX = site.max.x + offset;
        const minZ = site.min.z - offset;
        const maxZ = site.max.z + offset;
        const spacing = row ? 14 : 9;
        for (let x = minX; x <= maxX; x += spacing) {
            trees.push([x + random() * 3, minZ - random() * 3]);
            trees.push([x + random() * 3, maxZ + random() * 3]);
        }
        for (let z = minZ + spacing; z < maxZ - 3; z += spacing) {
            trees.push([minX - random() * 3, z + random() * 3]);
            trees.push([maxX + random() * 3, z + random() * 3]);
        }
    }
    const trunks = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.6, 1, 1, 7),
        new THREE.MeshLambertMaterial({ color: 0x5b5345 }),
        trees.length,
    );
    const leafCards = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshLambertMaterial({
            map: makeFoliage(),
            side: THREE.DoubleSide,
            alphaTest: 0.45,
            alphaToCoverage: true,
        }),
        trees.length * 5,
    );
    const transform = new THREE.Object3D();
    const tint = new THREE.Color();
    for (let i = 0; i < trees.length; i++) {
        const [x, z] = trees[i];
        const h = 5.5 + random() * 4.5;
        const y = heightAt(x, z);
        const w = h * (0.58 + random() * 0.24);
        const angle = random() * Math.PI;
        transform.position.set(x, y + h * 0.30, z);
        transform.rotation.set(0, angle, 0);
        transform.scale.set(h * 0.025, h * 0.60, h * 0.025);
        transform.updateMatrix();
        trunks.setMatrixAt(i, transform.matrix);
        const variation = 0.70 + random() * 0.30;
        tint.setRGB(variation, variation, variation);
        for (let j = 0; j < 5; j++) {
            const a = angle + j * Math.PI / 5;
            transform.position.set(x, y + h * 0.65, z);
            transform.rotation.set(j === 4 ? 0.30 : 0, a, (random() - 0.5) * 0.16);
            transform.scale.set(w, h * 0.78, 1);
            transform.updateMatrix();
            leafCards.setMatrixAt(i * 5 + j, transform.matrix);
            leafCards.setColorAt(i * 5 + j, tint);
        }
    }
    trunks.instanceMatrix.needsUpdate = true;
    leafCards.instanceMatrix.needsUpdate = true;
    leafCards.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    leafCards.computeBoundingSphere();
    group.add(trunks, leafCards);
    group.updateMatrixWorld(true);

    const skies = new Map();
    function setMode(mode) {
        mode = Object.hasOwn(WEATHER, mode) ? mode : "day";
        if (!skies.has(mode)) skies.set(mode, makeSky(mode));
        scene.background = skies.get(mode);
        scene.fog = new THREE.Fog(WEATHER[mode].fog, mode === "snow" ? 28 : 75, mode === "snow" ? 250 : 390);
        groundMaterial.color.setHex(WEATHER[mode].grass);
    }
    return { setMode };
}
