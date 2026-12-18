import * as THREE from "three";
import { ENVIRONMENTS } from "./environmentConfig.js";

export function createEnvironmentManager({ scene, camera, ambient, sun, parkingEnvironment = null }) {
    let current = "day";
    let elapsed = 0;

    const mobile = matchMedia("(any-pointer: coarse)").matches;

    const count = mobile ? 3500 : 9000;
    const radius = 30;
    const height = 28;

    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);

    const center = new THREE.Vector3();

    function resetFlake(i, top = false) {
        const j = i * 3;

        positions[j] = center.x + (Math.random() * 2 - 1) * radius;

        positions[j + 1] = center.y + (top ? height / 2 : (Math.random() - 0.5) * height);

        positions[j + 2] = center.z + (Math.random() * 2 - 1) * radius;
    }

    for (let i = 0; i < count; i++) {
        sizes[i] = 0.055 + Math.random() * 0.125;
        speeds[i] = 1.4 + Math.random() * 2.4;
        phases[i] = Math.random() * Math.PI * 2;
        resetFlake(i);
    }

    const geometry = new THREE.BufferGeometry();

    const positionAttribute = new THREE.BufferAttribute(positions, 3);

    positionAttribute.setUsage(THREE.DynamicDrawUsage);

    geometry.setAttribute("position", positionAttribute);

    geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));

    const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: true,

        uniforms: {
            uScale: { value: 700 },
            uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 3) },
        },

        vertexShader: `
            attribute float aSize;
            uniform float uScale;
            uniform float uPixelRatio;

            varying float vOpacity;

            void main() {
                vec4 mv = modelViewMatrix *
                    vec4(position, 1.0);

                float distanceToCamera = -mv.z;

                gl_Position = projectionMatrix * mv;

                gl_PointSize = clamp(
                    aSize * uScale * uPixelRatio /
                    max(distanceToCamera, 0.5),
                    1.0,
                    12.0 * uPixelRatio
                );

                vOpacity =
                    smoothstep(0.5, 2.0, distanceToCamera) *
                    (1.0 - smoothstep(
                        35.0, 60.0, distanceToCamera
                    ));
            }
        `,

        fragmentShader: `
            varying float vOpacity;

            void main() {
                vec2 uv = gl_PointCoord - vec2(0.5);
                float d = length(uv);

                float alpha =
                    1.0 - smoothstep(0.12, 0.5, d);

                gl_FragColor = vec4(
                    0.96, 0.98, 1.0,
                    alpha * vOpacity * 0.95
                );
            }
        `,
    });

    const snowfall = new THREE.Points(geometry, material);

    snowfall.frustumCulled = false;
    snowfall.visible = false;

    scene.add(snowfall);

    function setMode(mode) {
        if (!Object.hasOwn(ENVIRONMENTS, mode)) {
            mode = "day";
        }

        const config = ENVIRONMENTS[mode];

        current = mode;

        if (!parkingEnvironment) scene.background.setHex(config.sky);

        ambient.color.setHex(config.ambient);
        ambient.groundColor.setHex(config.ground);
        ambient.intensity = config.ambientIntensity;

        sun.color.setHex(config.sun);
        sun.intensity = config.sunIntensity;
        sun.position.set(...config.sunPosition);

        scene.environmentIntensity = config.reflection;

        scene.fog = config.fog ? new THREE.Fog(...config.fog) : null;

        parkingEnvironment?.setMode(mode);

        // VX_V1413_PARKING_LIGHTING
        if (parkingEnvironment && mode === "day") {
            ambient.color.setHex(0xf1f5ff);
            ambient.groundColor.setHex(0x777568);
            ambient.intensity = 1.05;

            sun.color.setHex(0xfff3df);
            sun.intensity = 2.35;
            sun.position.set(3000, 4500, 2200);

            scene.environmentIntensity = 0.65;
        }

        snowfall.visible = mode === "snow";

        if (snowfall.visible) {
            center.copy(camera.position);

            for (let i = 0; i < count; i++) {
                resetFlake(i);
            }

            positionAttribute.needsUpdate = true;
        }
    }

    function update(dt) {
        if (current !== "snow") return;

        dt = Math.min(Math.max(dt, 0), 0.05);
        elapsed += dt;

        center.copy(camera.position);

        const wind = 1.8 + Math.sin(elapsed * 0.35) * 0.9;

        for (let i = 0; i < count; i++) {
            const j = i * 3;

            positions[j] += (wind + Math.sin(elapsed * 1.3 + phases[i]) * 0.65) * dt;

            positions[j + 1] -= speeds[i] * dt;

            positions[j + 2] += Math.cos(elapsed * 0.9 + phases[i]) * 0.55 * dt;

            if (positions[j + 1] < center.y - height / 2) {
                resetFlake(i, true);
            } else if (
                Math.abs(positions[j] - center.x) > radius ||
                Math.abs(positions[j + 2] - center.z) > radius ||
                positions[j + 1] > center.y + height / 2
            ) {
                resetFlake(i);
            }
        }

        positionAttribute.needsUpdate = true;
    }

    function dispose() {
        setMode("day");

        scene.remove(snowfall);

        geometry.dispose();
        material.dispose();
    }

    function setPixelRatio(ratio) {
        if (Number.isFinite(ratio) && ratio > 0) {
            material.uniforms.uPixelRatio.value = ratio;
        }
    }

    return {
        setMode,
        setPixelRatio,
        update,
        dispose,

        get mode() {
            return current;
        },
    };
}
