import * as THREE from "three";

export function createVehicleEffects(scene, vehicle) {

    const MAX_MARKS = 1600;
    const MAX_SMOKE = 100;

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
        polygonOffsetUnits: -2
    });

    const marks = new THREE.InstancedMesh(
        markGeometry,
        markMaterial,
        MAX_MARKS
    );

    marks.count = 0;
    marks.frustumCulled = false;

    marks.instanceMatrix.setUsage(
        THREE.DynamicDrawUsage
    );

    group.add(marks);

    const dummy = new THREE.Object3D();

    const previousContacts = [
        null, null, null, null
    ];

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

        direction.addScaledVector(
            normal,
            -direction.dot(normal)
        ).normalize();

        if (direction.lengthSq() < 0.01) return;

        side.crossVectors(normal, direction).normalize();

        basis.makeBasis(side, normal, direction);

        dummy.position.copy(previous)
            .add(current)
            .multiplyScalar(0.5)
            .addScaledVector(normal, 0.025);

        dummy.quaternion.setFromRotationMatrix(basis);

        dummy.scale.set(0.23, 1, length + 0.03);

        dummy.updateMatrix();

        marks.setMatrixAt(markIndex, dummy.matrix);

        markIndex = (markIndex + 1) % MAX_MARKS;

        markCount = Math.min(
            markCount + 1,
            MAX_MARKS
        );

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

    const gradient = ctx.createRadialGradient(
        32, 32, 0,
        32, 32, 32
    );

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

    const smokeGeometry = new THREE.BufferGeometry();

    smokeGeometry.setAttribute(
        "position",
        new THREE.BufferAttribute(positions, 3)
            .setUsage(THREE.DynamicDrawUsage)
    );

    smokeGeometry.setAttribute(
        "particleSize",
        new THREE.BufferAttribute(sizes, 1)
            .setUsage(THREE.DynamicDrawUsage)
    );

    smokeGeometry.setAttribute(
        "particleAlpha",
        new THREE.BufferAttribute(alphas, 1)
            .setUsage(THREE.DynamicDrawUsage)
    );

    const smokeMaterial = new THREE.ShaderMaterial({

        uniforms: {
            smokeMap: { value: smokeTexture }
        },

        transparent: true,
        depthWrite: false,

        vertexShader: `
            attribute float particleSize;
            attribute float particleAlpha;

            varying float vAlpha;

            void main() {

                vAlpha = particleAlpha;

                vec4 mv = modelViewMatrix *
                    vec4(position, 1.0);

                gl_Position = projectionMatrix * mv;

                gl_PointSize = clamp(
                    particleSize * 500.0 /
                    max(1.0, -mv.z),
                    1.0,
                    110.0
                );

            }
        `,

        fragmentShader: `
            uniform sampler2D smokeMap;

            varying float vAlpha;

            void main() {

                float a = texture2D(
                    smokeMap,
                    gl_PointCoord
                ).a;

                gl_FragColor = vec4(
                    0.78, 0.80, 0.82,
                    a * vAlpha
                );

            }
        `

    });

    const smoke = new THREE.Points(
        smokeGeometry,
        smokeMaterial
    );

    smoke.frustumCulled = false;

    group.add(smoke);

    const particles = Array.from(
        { length: MAX_SMOKE },
        () => ({
            position: new THREE.Vector3(),
            velocity: new THREE.Vector3(),
            age: 0,
            life: 0
        })
    );

    let particleIndex = 0;
    let emissionTime = 0;

    function emitSmoke(position, velocity, intensity) {

        const p = particles[particleIndex];

        particleIndex =
            (particleIndex + 1) % MAX_SMOKE;

        p.position.copy(position);
        p.position.y += 0.15;

        p.velocity.set(
            velocity.x * 0.08 + (Math.random() - 0.5),
            0.45 + Math.random() * 0.5,
            velocity.z * 0.08 + (Math.random() - 0.5)
        );

        p.age = 0;

        p.life = 0.65 + intensity * 0.7
            + Math.random() * 0.35;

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

            alphas[i] =
                Math.sin(progress * Math.PI) * 0.55;

        }

        smokeGeometry.attributes.position.needsUpdate = true;
        smokeGeometry.attributes.particleSize.needsUpdate = true;
        smokeGeometry.attributes.particleAlpha.needsUpdate = true;

    }

    // ========================================
    // BRAKE LIGHT MATERIALS
    // ========================================

    const brakeLights = [];

    const illuminatedMaterials = new Map();

    vehicle.root.updateMatrixWorld(true);

    const inverseRoot = vehicle.root.matrixWorld
        .clone().invert();

    const rearLED = new THREE.MeshBasicMaterial({

        color: 0xff0905,
        toneMapped: false,
        side: THREE.DoubleSide

    });

    const rearLens = new THREE.MeshBasicMaterial({

        color: 0xff160b,
        toneMapped: false,
        side: THREE.DoubleSide,

        transparent: true,
        opacity: 0.95,
        depthWrite: false

    });

    vehicle.model.traverse(object => {

        if (!object.isMesh || !object.geometry) return;

        const original = object.material;

        const materials = Array.isArray(original)
            ? original
            : [original];

        object.geometry.computeBoundingBox();

        const bounds = object.geometry.boundingBox
            .clone()
            .applyMatrix4(object.matrixWorld)
            .applyMatrix4(inverseRoot);

        const center = bounds.getCenter(
            new THREE.Vector3()
        );

        // The vehicle faces +Z.
        // Exclude front lamp geometry.

        const rear = center.z < 0;

        const replacement = materials.map(material => {

            const name = material.name.toLowerCase();

            if (name === "led_red") {

                return rearLED;

            }

            if (
                name === "lens_red" ||
                (name === "lens_smoke" && rear)
            ) {

                return rearLens;

            }

            if (name === "lamp_reddark" && rear) {

                if (!illuminatedMaterials.has(material)) {

                    const illuminated = material.clone();

                    illuminated.color.setHex(0xff0804);

                    illuminated.emissive?.setHex(
                        0xff0804
                    );

                    illuminated.emissiveIntensity = 1.2;

                    illuminated.emissiveMap = null;

                    illuminated.toneMapped = false;

                    illuminatedMaterials.set(
                        material,
                        illuminated
                    );

                }

                return illuminatedMaterials.get(material);

            }

            return material;

        });

        if (!replacement.some(
            (material, i) => material !== materials[i]
        )) return;

        brakeLights.push({

            object,
            original,

            illuminated: Array.isArray(original)
                ? replacement
                : replacement[0],

            material: materials.find(
                (material, i) =>
                    material !== replacement[i]
            )

        });

    });

    let braking = false;

    function setBrakeLights(enabled) {

        if (braking === enabled) return;

        braking = enabled;

        for (const entry of brakeLights) {

            entry.object.material = enabled
                ? entry.illuminated
                : entry.original;

        }

    }

    console.log(
        "VEHICLE EFFECTS READY",
        vehicle.config.name,
        "Brake materials:",
        brakeLights.map(entry => entry.material.name)
    );

    // ========================================
    // EFFECTS CONTROLLER
    // ========================================

    const contact = new THREE.Vector3();
    const contactNormal = new THREE.Vector3();

    const forward = new THREE.Vector3();
    const lateral = new THREE.Vector3();

    function update(dt, state) {

        group.visible = true;

        const {
            controller,
            velocity,
            speed,
            brake,
            handbrake,
            accelerate,
            signedSpeed
        } = state;

        setBrakeLights(

            brake ||
            handbrake ||
            (accelerate && signedSpeed < -0.8)

        );

        emissionTime += dt;

        const emitNow = emissionTime >= 0.055;

        if (emitNow) emissionTime = 0;

        forward.set(0, 0, 1)
            .applyQuaternion(vehicle.root.quaternion);

        lateral.set(1, 0, 0)
            .applyQuaternion(vehicle.root.quaternion);

        const lateralSpeed = Math.abs(
            velocity.x * lateral.x +
            velocity.y * lateral.y +
            velocity.z * lateral.z
        );

        const hardBraking =
            brake && signedSpeed > 0.8 && speed > 18;

        const drifting =
            speed > 25 && lateralSpeed > 2.5;

        const burnout =
            accelerate && speed < 18;

        for (let i = 0; i < 4; i++) {

            if (!controller.wheelIsInContact?.(i)) {

                previousContacts[i] = null;
                continue;

            }

            const point =
                controller.wheelContactPoint?.(i);

            if (!point) {

                previousContacts[i] = null;
                continue;

            }

            contact.set(point.x, point.y, point.z);

            const hitNormal =
                controller.wheelContactNormal?.(i);

            if (hitNormal) {

                contactNormal.set(
                    hitNormal.x,
                    hitNormal.y,
                    hitNormal.z
                );

            } else {

                contactNormal.copy(up);

            }

            const skid =
                hardBraking ||
                drifting ||
                (handbrake && speed > 8 && i >= 2);

            const previous = previousContacts[i];

            if (skid && previous) {

                addMark(
                    previous,
                    contact,
                    contactNormal
                );

            }

            if (skid) {

                if (!previous) {

                    previousContacts[i] = contact.clone();

                } else if (
                    previous.distanceTo(contact) >= 0.12
                ) {

                    previous.copy(contact);

                }

            } else {

                previousContacts[i] = null;

            }

            if (
                emitNow &&
                (skid || (burnout && i >= 2))
            ) {

                emitSmoke(
                    contact,
                    velocity,
                    skid ? 0.9 : 0.3
                );

            }

        }

        updateSmoke(dt);

    }

    function reset() {

        previousContacts.fill(null);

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

    }

    function dispose() {

        reset();

        group.removeFromParent();

        markGeometry.dispose();
        markMaterial.dispose();

        smokeGeometry.dispose();
        smokeMaterial.dispose();
        smokeTexture.dispose();

        rearLED.dispose();
        rearLens.dispose();

        for (const material of illuminatedMaterials.values()) {
            material.dispose();
        }

        illuminatedMaterials.clear();

    }

    return { update, reset, hide, dispose };

}



