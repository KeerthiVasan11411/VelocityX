import * as THREE from "three";

export function createVehicleEffects(scene, vehicle, { worldHeadlights = true } = {}) {
    const MAX_MARKS = 1600;
    const MAX_SMOKE = 120;

    const group = new THREE.Group();

    group.name = "VelocityX Vehicle Effects";

    scene.add(group);

    // ========================================
    // TYRE MARKS
    // ========================================

    const markGeometry = new THREE.PlaneGeometry(1, 1);

    markGeometry.rotateX(-Math.PI / 2);

    const markMaterial = new THREE.MeshBasicMaterial({
        color: 0x171717,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
    });

    const marks = new THREE.InstancedMesh(markGeometry, markMaterial, MAX_MARKS);

    marks.count = 0;
    marks.frustumCulled = false;

    marks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    group.add(marks);

    const dummy = new THREE.Object3D();

    const previousContacts = [null, null, null, null];

    let markIndex = 0;
    let markCount = 0;

    const up = new THREE.Vector3(0, 1, 0);

    const direction = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const side = new THREE.Vector3();

    const basis = new THREE.Matrix4();

    function addMark(previous, current, surfaceNormal) {
        const length = previous.distanceTo(current);

        if (length < 0.12 || length > 5) return;

        normal.copy(surfaceNormal).normalize();

        direction.subVectors(current, previous);

        direction.addScaledVector(normal, -direction.dot(normal)).normalize();

        if (direction.lengthSq() < 0.01) return;

        side.crossVectors(normal, direction).normalize();

        basis.makeBasis(side, normal, direction);

        dummy.position
            .copy(previous)
            .add(current)
            .multiplyScalar(0.5)
            .addScaledVector(normal, 0.025);

        dummy.quaternion.setFromRotationMatrix(basis);

        dummy.scale.set(0.23, 1, length + 0.03);

        dummy.updateMatrix();

        marks.setMatrixAt(markIndex, dummy.matrix);

        markIndex = (markIndex + 1) % MAX_MARKS;

        markCount = Math.min(markCount + 1, MAX_MARKS);

        marks.count = markCount;
        marks.instanceMatrix.needsUpdate = true;
    }

    // ========================================
    // PROCEDURAL SMOKE TEXTURE
    // ========================================

    const canvas = document.createElement("canvas");

    canvas.width = 64;
    canvas.height = 64;

    const ctx = canvas.getContext("2d");

    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);

    gradient.addColorStop(0, "rgba(255,255,255,0.85)");
    gradient.addColorStop(0.35, "rgba(255,255,255,0.5)");
    gradient.addColorStop(0.7, "rgba(255,255,255,0.15)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);

    const smokeTexture = new THREE.CanvasTexture(canvas);

    // Fixed-size particle pool.
    // All smoke rendered in one draw call.

    const positions = new Float32Array(MAX_SMOKE * 3);
    const sizes = new Float32Array(MAX_SMOKE);
    const alphas = new Float32Array(MAX_SMOKE);
    const colors = new Float32Array(MAX_SMOKE * 3);

    const smokeGeometry = new THREE.BufferGeometry();

    smokeGeometry.setAttribute(
        "position",
        new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage)
    );

    smokeGeometry.setAttribute(
        "particleSize",
        new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage)
    );

    smokeGeometry.setAttribute(
        "particleAlpha",
        new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage)
    );

    smokeGeometry.setAttribute(
        "particleColor",
        new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage)
    );

    const smokeMaterial = new THREE.ShaderMaterial({
        uniforms: {
            smokeMap: { value: smokeTexture },
            uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 3) },
        },

        transparent: true,
        depthWrite: false,

        vertexShader: `
            attribute float particleSize;
            attribute float particleAlpha;
            attribute vec3 particleColor;
            uniform float uPixelRatio;

            varying float vAlpha;
            varying vec3 vColor;

            void main() {

                vAlpha = particleAlpha;
                vColor = particleColor;

                vec4 mv = modelViewMatrix *
                    vec4(position, 1.0);

                gl_Position = projectionMatrix * mv;

                gl_PointSize = clamp(
                    particleSize * 500.0 * uPixelRatio /
                    max(1.0, -mv.z),
                    1.0,
                    110.0 * uPixelRatio
                );

            }
        `,

        fragmentShader: `
            uniform sampler2D smokeMap;

            varying float vAlpha;
            varying vec3 vColor;

            void main() {

                float a = texture2D(
                    smokeMap,
                    gl_PointCoord
                ).a;

                gl_FragColor = vec4(
                    vColor,
                    a * vAlpha
                );

            }
        `,
    });

    const smoke = new THREE.Points(smokeGeometry, smokeMaterial);

    smoke.frustumCulled = false;

    group.add(smoke);

    const particles = Array.from({ length: MAX_SMOKE }, () => ({
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        age: 0,
        life: 0,
        color: new THREE.Color(),
    }));

    let particleIndex = 0;
    let emissionTime = 0;

    function emitSmoke(position, velocity, intensity) {
        const p = particles[particleIndex];

        particleIndex = (particleIndex + 1) % MAX_SMOKE;

        p.position.copy(position);
        p.position.y += 0.15;
        p.color.setHex(0xc7cccf);

        p.velocity.set(
            velocity.x * 0.08 + (Math.random() - 0.5),
            0.45 + Math.random() * 0.5,
            velocity.z * 0.08 + (Math.random() - 0.5)
        );

        p.age = 0;
        p.life = 0.65 + intensity * 0.7 + Math.random() * 0.35;
    }

    function updateSmoke(dt) {
        for (let i = 0; i < MAX_SMOKE; i++) {
            const p = particles[i];

            p.age += dt;

            if (p.age >= p.life || p.life <= 0) {
                sizes[i] = 0;
                alphas[i] = 0;

                continue;
            }

            p.position.addScaledVector(p.velocity, dt);

            p.velocity.y += dt * 0.12;

            const progress = p.age / p.life;

            positions[i * 3] = p.position.x;
            positions[i * 3 + 1] = p.position.y;
            positions[i * 3 + 2] = p.position.z;

            sizes[i] = 0.35 + progress * 1.5;
            colors[i * 3] = p.color.r;
            colors[i * 3 + 1] = p.color.g;
            colors[i * 3 + 2] = p.color.b;

            alphas[i] = Math.sin(progress * Math.PI) * 0.55;
        }

        smokeGeometry.attributes.position.needsUpdate = true;
        smokeGeometry.attributes.particleSize.needsUpdate = true;
        smokeGeometry.attributes.particleAlpha.needsUpdate = true;
        smokeGeometry.attributes.particleColor.needsUpdate = true;
    }

    // ========================================
    // BRAKE LIGHT MATERIALS
    // ========================================

    const brakeLights = [];

    const illuminatedMaterials = new Map();

    vehicle.root.updateMatrixWorld(true);

    const inverseRoot = vehicle.root.matrixWorld.clone().invert();

    const rearLED = new THREE.MeshBasicMaterial({
        color: 0xff0905,
        toneMapped: false,
        side: THREE.DoubleSide,
    });

    const rearLens = new THREE.MeshBasicMaterial({
        color: 0xff160b,
        toneMapped: false,
        side: THREE.DoubleSide,

        transparent: true,
        opacity: 0.95,
        depthWrite: false,
    });

    vehicle.model.traverse((object) => {
        if (!object.isMesh || !object.geometry) return;

        const original = object.material;

        const materials = Array.isArray(original) ? original : [original];

        object.geometry.computeBoundingBox();

        const bounds = object.geometry.boundingBox
            .clone()
            .applyMatrix4(object.matrixWorld)
            .applyMatrix4(inverseRoot);

        const center = bounds.getCenter(new THREE.Vector3());

        // The vehicle faces +Z.
        // Exclude front lamp geometry.

        const rear = center.z < 0;

        const replacement = materials.map((material) => {
            const name = material.name.toLowerCase();

            if (name === "led_red") {
                return rearLED;
            }

            if (name === "lens_red" || (name === "lens_smoke" && rear)) {
                return rearLens;
            }

            if (name === "lamp_reddark" && rear) {
                if (!illuminatedMaterials.has(material)) {
                    const illuminated = material.clone();

                    illuminated.color.setHex(0xff0804);

                    illuminated.emissive?.setHex(0xff0804);

                    illuminated.emissiveIntensity = 1.2;

                    illuminated.emissiveMap = null;

                    illuminated.toneMapped = false;

                    illuminatedMaterials.set(material, illuminated);
                }

                return illuminatedMaterials.get(material);
            }

            return material;
        });

        if (!replacement.some((material, i) => material !== materials[i])) return;

        brakeLights.push({
            object,
            original,

            illuminated: Array.isArray(original) ? replacement : replacement[0],

            material: materials.find((material, i) => material !== replacement[i]),
        });
    });

    let headlightsEnabled = false;
    let braking = false;

    const frontWhite = new THREE.MeshBasicMaterial({
        color: 0xfff5e4,
        toneMapped: false,
        side: THREE.DoubleSide,
    });

    const frontLights = [];

    vehicle.root.updateWorldMatrix(true, true);

    const frontLampVertices = [];
    const lampA = new THREE.Vector3();
    const lampB = new THREE.Vector3();
    const lampC = new THREE.Vector3();
    const lampPositions = [new THREE.Box3(), new THREE.Box3()];
    const lampPoints = [[], []];

    const point = new THREE.Vector3();
    const transform = new THREE.Matrix4();

    vehicle.model.traverse((object) => {
        if (!object.isMesh || !object.geometry) return;

        const original = object.material;
        const materials = [].concat(original);
        const position = object.geometry.attributes.position;
        const index = object.geometry.index;

        if (!position) return;

        transform.multiplyMatrices(inverseRoot, object.matrixWorld);

        const groups = object.geometry.groups.length
            ? object.geometry.groups
            : [
                  {
                      start: 0,
                      count: index ? index.count : position.count,
                      materialIndex: 0,
                  },
              ];

        let frontFound = false;
        let rearFound = false;

        for (const part of groups) {
            const material = materials[part.materialIndex || 0];

            if (material?.name?.toLowerCase() === "led") {
                for (let j = part.start; j + 2 < part.start + part.count; j += 3) {
                    lampA
                        .fromBufferAttribute(position, index ? index.getX(j) : j)
                        .applyMatrix4(transform);

                    lampB
                        .fromBufferAttribute(position, index ? index.getX(j + 1) : j + 1)
                        .applyMatrix4(transform);

                    lampC
                        .fromBufferAttribute(position, index ? index.getX(j + 2) : j + 2)
                        .applyMatrix4(transform);

                    const frontZ = vehicle.size.z * 0.2;

                    if (lampA.z > frontZ && lampB.z > frontZ && lampC.z > frontZ) {
                        frontLampVertices.push(
                            lampA.x,
                            lampA.y,
                            lampA.z,
                            lampB.x,
                            lampB.y,
                            lampB.z,
                            lampC.x,
                            lampC.y,
                            lampC.z
                        );
                    }
                }
            }

            if (material?.name?.toLowerCase() !== "led") {
                continue;
            }

            for (let i = part.start; i < part.start + part.count; i++) {
                point
                    .fromBufferAttribute(position, index ? index.getX(i) : i)
                    .applyMatrix4(transform);

                if (point.z > vehicle.size.z * 0.2) {
                    lampPositions[point.x < 0 ? 0 : 1].expandByPoint(point);
                    if (Math.abs(point.x) > vehicle.size.x * 0.12) lampPoints[point.x < 0 ? 0 : 1].push(point.clone());

                    frontFound = true;
                } else {
                    rearFound = true;
                }
            }
        }

        // Do not illuminate shared front/rear LED meshes.
        if (frontFound && !rearFound) {
            frontLights.push(object);
        }
    });

    const beams = new THREE.Group();
    beams.name = "VelocityX Headlights";

    const beamLength = 24;
    const beamRadius = 2.8;

    const beamGeometry = new THREE.CylinderGeometry(0.075, beamRadius, beamLength, 48, 1, true);

    beamGeometry.translate(0, -beamLength / 2, 0);
    beamGeometry.rotateX(-Math.PI / 2);

    const beamMaterial = new THREE.ShaderMaterial({
        uniforms: {
            uColor: {
                value: new THREE.Color(0xfff3df),
            },
            uLength: {
                value: beamLength,
            },
            uOpacity: {
                value: 0.18,
            },
        },

        vertexShader: `
            varying vec3 vPosition;
            varying vec3 vNormal;
            varying vec3 vView;

            void main() {

                vPosition = position;

                vec4 mvPosition =
                    modelViewMatrix * vec4(position, 1.0);

                vNormal = normalize(normalMatrix * normal);
                vView = -mvPosition.xyz;

                gl_Position =
                    projectionMatrix * mvPosition;
            }
        `,

        fragmentShader: `
            uniform vec3 uColor;
            uniform float uLength;
            uniform float uOpacity;

            varying vec3 vPosition;
            varying vec3 vNormal;
            varying vec3 vView;

            void main() {

                float distanceAlong = clamp(
                    vPosition.z / uLength,
                    0.0,
                    1.0
                );

                float distanceFade = pow(
                    1.0 - distanceAlong,
                    2.2
                );

                float startFade = smoothstep(
                    0.0,
                    0.015,
                    distanceAlong
                );

                float edgeFade = pow(
                    abs(dot(
                        normalize(vNormal),
                        normalize(vView)
                    )),
                    1.6
                );

                float alpha =
                    uOpacity *
                    distanceFade *
                    startFade *
                    edgeFade;

                gl_FragColor = vec4(uColor, alpha);
            }
        `,

        transparent: true,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
    });

    vehicle.root.add(beams);

    const frontLampGeometry = new THREE.BufferGeometry();

    frontLampGeometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(frontLampVertices, 3)
    );

    frontLampGeometry.computeBoundingSphere();

    const frontLampMaterial = new THREE.MeshBasicMaterial({
        color: 0xfff5e4,
        toneMapped: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
    });

    const frontLampGlow = new THREE.Mesh(frontLampGeometry, frontLampMaterial);

    frontLampGlow.name = "VelocityX Front LED Glow";
    frontLampGlow.castShadow = false;
    frontLampGlow.receiveShadow = false;

    beams.add(frontLampGlow);

    // Cockpit-only wide low beam. Its light and beam are on only while the cockpit camera is active.
    const cockpitLights = [];
    const cockpitBeams = [];
    let cockpitShapeTexture = null;
    function cockpitShape() {
        if (cockpitShapeTexture) return cockpitShapeTexture;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 256;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, 256, 256);
        ctx.filter = "blur(10px)";
        const g = ctx.createRadialGradient(128, 190, 10, 128, 190, 120);
        g.addColorStop(0, "#fff");
        g.addColorStop(0.55, "#bbb");
        g.addColorStop(1, "#000");
        ctx.save();
        ctx.translate(128, 190);
        ctx.scale(1.8, 0.8);
        ctx.translate(-128, -190);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 256, 256);
        ctx.restore();
        ctx.filter = "none";
        ctx.globalCompositeOperation = "destination-out";
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, 256, 118);
        cockpitShapeTexture = new THREE.CanvasTexture(canvas);
        return cockpitShapeTexture;
    }

    for (let i = 0; i < 2; i++) {
        const side = i === 0 ? -1 : 1;

        const position = lampPositions[i].isEmpty()
            ? new THREE.Vector3(
                  side * vehicle.size.x * 0.36,
                  vehicle.size.y * 0.42,
                  vehicle.size.z * 0.48
              )
            : lampPositions[i].getCenter(new THREE.Vector3());

        position.z += 0.12;


        //
        // Only the locally driven car needs real world illumination.
        // Remote cars retain the same visible LED and volumetric beam but
        // skip SpotLights, avoiding dynamic scene-light shader variants.
        const beamDistance = 35;
        const beamPitch = THREE.MathUtils.degToRad(5);
        const targetPosition = new THREE.Vector3(
            position.x + side * 0.7,
            position.y - Math.tan(beamPitch) * beamDistance,
            position.z + beamDistance
        );

        if (worldHeadlights) {
            const light = new THREE.SpotLight(
                0xfff8ed,
                2400,
                150,
                Math.PI / 8,
                0.55,
                1.5
            );

            light.position.copy(position);
            light.castShadow = false;
            light.target.position.copy(targetPosition);

            beams.add(light, light.target);
        }

        const visibleBeam = new THREE.Mesh(beamGeometry, beamMaterial);

        visibleBeam.name = "VelocityX Volumetric Headlight " + i;

        visibleBeam.position.copy(position);

        const beamDirection = targetPosition.clone().sub(position).normalize();

        visibleBeam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), beamDirection);

        visibleBeam.castShadow = false;
        visibleBeam.receiveShadow = false;

        beams.add(visibleBeam);

        // Cockpit-only: lens centre of this car, wider fan, stronger pool and beam.
        // Chase view keeps the original lamps above.
        const lensPts = lampPoints[i];
        let lens = position.clone();
        if (lensPts.length) {
            const maxOut = Math.max(...lensPts.map((q) => Math.abs(q.x)));
            const maxZ = Math.max(...lensPts.map((q) => q.z));
            const zRange = maxZ - Math.min(...lensPts.map((q) => q.z));
            const outer = lensPts.filter((q) => Math.abs(q.x) >= maxOut * 0.85 && q.z >= maxZ - zRange * 0.35);
            if (outer.length) {
                lens = new THREE.Vector3();
                for (const q of outer) lens.add(q);
                lens.divideScalar(outer.length);
                lens.z += 0.12;
            }
        }
        const cockpitPitch = THREE.MathUtils.degToRad(8);
        const cockpitSpread = THREE.MathUtils.degToRad(9);
        const cockpitTarget = new THREE.Vector3(
            lens.x + side * (0.7 + Math.tan(cockpitSpread) * beamDistance),
            lens.y - Math.tan(cockpitPitch) * beamDistance,
            lens.z + beamDistance
        );

        if (worldHeadlights) {
            const cockpitLight = new THREE.SpotLight(0xfff8ed, 0, 110, Math.PI / 5, 0.6, 1.6);
            cockpitLight.map = cockpitShape();
            cockpitLight.position.copy(lens);
            cockpitLight.castShadow = false;
            cockpitLight.target.position.copy(cockpitTarget);
            beams.add(cockpitLight, cockpitLight.target);
            cockpitLights.push(cockpitLight);
        }

        const cockpitMaterial = beamMaterial.clone();
        cockpitMaterial.uniforms.uOpacity.value = 0.45;
        const cockpitBeam = new THREE.Mesh(beamGeometry, cockpitMaterial);
        cockpitBeam.name = "VelocityX Cockpit Headlight " + i;
        cockpitBeam.position.copy(lens);
        cockpitBeam.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 0, 1),
            cockpitTarget.clone().sub(lens).normalize()
        );
        cockpitBeam.castShadow = false;
        cockpitBeam.receiveShadow = false;
        cockpitBeam.visible = false;
        beams.add(cockpitBeam);
        cockpitBeams.push(cockpitBeam);
    }

    beams.visible = true;

    // Keep the hierarchy active and toggle its actual light
    // components directly for immediate visual response.
    for (const child of beams.children) {
        if (
            child.isSpotLight ||
            child.name === "VelocityX Front LED Glow" ||
            child.name?.startsWith("VelocityX Volumetric Headlight")
        ) {
            child.visible = false;
        }
    }

    const lightEntries = new Map();

    for (const entry of brakeLights) {
        lightEntries.set(entry.object, {
            original: entry.original,
            illuminated: entry.illuminated,
        });
    }

    for (const object of frontLights) {
        if (!lightEntries.has(object)) {
            lightEntries.set(object, {
                original: object.material,
                illuminated: object.material,
            });
        }
    }

    function refreshLights() {
        const rearEnabled = braking || headlightsEnabled;

        rearLED.color.setHex(braking ? 0xff0905 : 0x8a0804);

        rearLens.color.setHex(braking ? 0xff160b : 0x68100a);

        for (const material of illuminatedMaterials.values()) {
            material.color.setHex(braking ? 0xff0804 : 0x781008);

            material.emissive?.setHex(braking ? 0xff0804 : 0x781008);

            material.emissiveIntensity = braking ? 1.2 : 0.35;
        }

        for (const [object, entry] of lightEntries) {
            const base = rearEnabled ? entry.illuminated : entry.original;

            if (headlightsEnabled && frontLights.includes(object)) {
                const list = []
                    .concat(base)
                    .map((material) =>
                        material.name?.toLowerCase() === "led" ? frontWhite : material
                    );

                object.material = Array.isArray(base) ? list : list[0];
            } else {
                object.material = base;
            }
        }

        for (const child of beams.children) {
            if (
                child.isSpotLight ||
                child.name === "VelocityX Front LED Glow" ||
                child.name?.startsWith("VelocityX Volumetric Headlight")
            ) {
                child.visible = headlightsEnabled;
            }
        }
    }

    let headlightWarmupPromise = null;

    function warmHeadlights(renderer, renderScene, camera) {
        if (!renderer || !renderScene || !camera) return Promise.resolve();
        if (headlightWarmupPromise) return headlightWarmupPromise;

        const entries = beams.children
            .filter(
                (child) =>
                    child.isSpotLight ||
                    child.name === "VelocityX Front LED Glow" ||
                    child.name?.startsWith("VelocityX Volumetric Headlight")
            )
            .map((object) => ({ object, visible: object.visible }));

        if (!entries.length) return Promise.resolve();

        const mute = (object) => {
            if (object.isSpotLight) {
                const intensity = object.intensity;
                object.intensity = 0;
                return () => {
                    object.intensity = intensity;
                };
            }
            const materials = [].concat(object.material || []);
            const saved = materials.map((material) => ({
                material,
                opacity: material.opacity,
                transparent: material.transparent,
                uOpacity: material.uniforms?.uOpacity?.value,
            }));
            for (const entry of saved) {
                entry.material.transparent = true;
                entry.material.opacity = 0;
                if (entry.material.uniforms?.uOpacity) entry.material.uniforms.uOpacity.value = 0;
            }
            return () => {
                for (const entry of saved) {
                    entry.material.opacity = entry.opacity;
                    entry.material.transparent = entry.transparent;
                    if (entry.material.uniforms?.uOpacity) {
                        entry.material.uniforms.uOpacity.value = entry.uOpacity;
                    }
                }
            };
        };

        headlightWarmupPromise = (async () => {
            const restores = [];
            try {
                for (const entry of entries) {
                    restores.push(mute(entry.object));
                    entry.object.visible = true;
                }
                if (typeof renderer.compileAsync === "function") {
                    await renderer.compileAsync(renderScene, camera);
                } else if (typeof renderer.compile === "function") {
                    renderer.compile(renderScene, camera);
                }
            } finally {
                for (const restore of restores) restore();
                for (const entry of entries) entry.object.visible = entry.visible;
            }
        })();

        return headlightWarmupPromise;
    }

    function setHeadlights(enabled) {
        enabled = Boolean(enabled);

        if (headlightsEnabled === enabled) return;

        headlightsEnabled = enabled;

        refreshLights();
    }

    function setBrakeLights(enabled) {
        enabled = Boolean(enabled);

        if (braking === enabled) return;

        braking = enabled;

        refreshLights();
    }

    // ========================================
    // EFFECTS CONTROLLER
    // ========================================

    const contact = new THREE.Vector3();
    const contactNormal = new THREE.Vector3();

    const forward = new THREE.Vector3();
    const lateral = new THREE.Vector3();

    function update(dt, state) {
        group.visible = true;
        const cockpitOn = !!state?.cockpit && headlightsEnabled;
        for (const light of cockpitLights) light.intensity = cockpitOn ? 4200 : 0;
        for (const beam of cockpitBeams) beam.visible = cockpitOn;

        const { controller, velocity, speed, brake, handbrake, accelerate, signedSpeed } = state;

        setBrakeLights(brake || handbrake || (accelerate && signedSpeed < -0.8));

        emissionTime += dt;

        const emitNow = emissionTime >= 0.055;
        if (emitNow) emissionTime = 0;

        forward.set(0, 0, 1).applyQuaternion(vehicle.root.quaternion);

        lateral.set(1, 0, 0).applyQuaternion(vehicle.root.quaternion);

        const lateralSpeed = Math.abs(
            velocity.x * lateral.x + velocity.y * lateral.y + velocity.z * lateral.z
        );

        const hardBraking = brake && signedSpeed > 0.8 && speed > 18;

        const drifting = speed > 25 && lateralSpeed > 2.5;

        const burnout = accelerate && speed < 18;

        for (let i = 0; i < 4; i++) {
            if (!controller.wheelIsInContact?.(i)) {
                previousContacts[i] = null;
                continue;
            }

            const point = controller.wheelContactPoint?.(i);

            if (!point) {
                previousContacts[i] = null;
                continue;
            }

            contact.set(point.x, point.y, point.z);

            const hitNormal = controller.wheelContactNormal?.(i);

            if (hitNormal) {
                contactNormal.set(hitNormal.x, hitNormal.y, hitNormal.z);
            } else {
                contactNormal.copy(up);
            }

            const skid = hardBraking || drifting || (handbrake && speed > 8 && i >= 2);

            const previous = previousContacts[i];

            if (skid && previous) {
                addMark(previous, contact, contactNormal);
            }

            if (skid) {
                if (!previous) {
                    previousContacts[i] = contact.clone();
                } else if (previous.distanceTo(contact) >= 0.12) {
                    previous.copy(contact);
                }
            } else {
                previousContacts[i] = null;
            }

            if (emitNow && (skid || (burnout && i >= 2))) {
                emitSmoke(contact, velocity, skid ? 0.9 : 0.3);
            }

         }

        updateSmoke(dt);
    }

    function reset() {
        previousContacts.fill(null);
        emissionTime = 0;

        setBrakeLights(false);

        for (const p of particles) {
            p.age = 0;
            p.life = 0;
        }

        updateSmoke(0);
    }

    function hide() {
        reset();

        group.visible = false;
        setHeadlights(false);
    }

    function dispose() {
        reset();

        group.removeFromParent();

        markGeometry.dispose();
        markMaterial.dispose();

        smokeGeometry.dispose();
        smokeMaterial.dispose();
        smokeTexture.dispose();

        setHeadlights(false);
        beams.removeFromParent();

        for (const light of beams.children) {
            if (light.isSpotLight) light.dispose();
        }

        frontLampGeometry.dispose();
        frontLampMaterial.dispose();
        beamGeometry.dispose();
        beamMaterial.dispose();
        frontWhite.dispose();

        rearLED.dispose();
        rearLens.dispose();

        for (const material of illuminatedMaterials.values()) {
            material.dispose();
        }

        illuminatedMaterials.clear();
    }

    return {
        update,
        reset,
        hide,
        dispose,
        setHeadlights,
        warmHeadlights,
        get headlightsEnabled() {
            return headlightsEnabled;
        },
    };
}
