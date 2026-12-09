import * as THREE from "three";

// VX_ULTRA_GRAPHICS_V2

export function createUltraGraphics(renderer) {

    let target = null;
    let lastSceneCalls = 0;
    const supportsHalfFloat =
        renderer.extensions?.has?.("EXT_color_buffer_half_float") ||
        renderer.extensions?.has?.("EXT_color_buffer_float");

    const resolution = new THREE.Vector2();

    const screenScene = new THREE.Scene();

    const screenCamera = new THREE.OrthographicCamera(
        -1, 1, 1, -1, 0, 1
    );

    const geometry = new THREE.PlaneGeometry(2, 2);

    const material = new THREE.ShaderMaterial({

        uniforms: {

            tScene: { value: null },

            uTexel: {
                value: new THREE.Vector2(1, 1)
            },

            uSaturation: { value: 1.12 },

            uContrast: { value: 1.18 },

            uSharpness: { value: 0.18 }

        },

        vertexShader: `
            varying vec2 vUv;

            void main() {
                vUv = uv;
                gl_Position = vec4(position.xy, 0.0, 1.0);
            }
        `,

        fragmentShader: `

            uniform sampler2D tScene;
            uniform vec2 uTexel;

            uniform float uSaturation;
            uniform float uContrast;
            uniform float uSharpness;

            varying vec2 vUv;

            float vxLuminance(vec3 c) {
                return dot(
                    c,
                    vec3(0.2126, 0.7152, 0.0722)
                );
            }

            vec3 grade(vec3 color) {

                float luma = vxLuminance(color);

                color = mix(
                    vec3(luma),
                    color,
                    uSaturation
                );

                color +=
                    (color - 0.5) *
                    (uContrast - 1.0) *
                    4.0 * color * (1.0 - color);

                return clamp(color, 0.0, 1.0);
            }

            void main() {

                vec3 c = texture2D(tScene, vUv).rgb;

                vec3 n = texture2D(
                    tScene,
                    vUv + vec2(0.0, uTexel.y)
                ).rgb;

                vec3 s = texture2D(
                    tScene,
                    vUv - vec2(0.0, uTexel.y)
                ).rgb;

                vec3 e = texture2D(
                    tScene,
                    vUv + vec2(uTexel.x, 0.0)
                ).rgb;

                vec3 w = texture2D(
                    tScene,
                    vUv - vec2(uTexel.x, 0.0)
                ).rgb;

                vec3 average = (n + s + e + w) * 0.25;

                vec3 detail = c - average;

                float edge = abs(
                    vxLuminance(c) -
                    vxLuminance(average)
                );

                float strength =
                    uSharpness *
                    (1.0 - smoothstep(0.04, 0.30, edge));

                c += clamp(
                    detail * strength,
                    vec3(-0.035),
                    vec3(0.035)
                );

                c = max(c, vec3(0.0));

                // Match the existing Neutral tone mapping.
                c = NeutralToneMapping(c);

                // Grade in display colour space.
                c = sRGBTransferOETF(vec4(c, 1.0)).rgb;

                c = grade(c);

                gl_FragColor = vec4(c, 1.0);
            }
        `,

        depthTest: false,
        depthWrite: false,
        toneMapped: true

    });

    // Provide the Three.js colour conversion functions.
    // Three.js provides these shader functions automatically.

    const quad = new THREE.Mesh(geometry, material);

    quad.frustumCulled = false;

    screenScene.add(quad);

    function release() {

        if (target) {
            target.dispose();
            target = null;
            material.uniforms.tScene.value = null;
        }
    }

    function ensureTarget() {

        renderer.getDrawingBufferSize(resolution);

        const width = Math.max(1, resolution.x);
        const height = Math.max(1, resolution.y);

        if (!target) {

            target = new THREE.WebGLRenderTarget(
                width,
                height,
                {
                    type: supportsHalfFloat
                        ? THREE.HalfFloatType
                        : THREE.UnsignedByteType,
                    format: THREE.RGBAFormat,
                    minFilter: THREE.LinearFilter,
                    magFilter: THREE.LinearFilter,
                    depthBuffer: true,
                    stencilBuffer: false
                }
            );

            target.texture.colorSpace =
                THREE.LinearSRGBColorSpace;

            target.samples = renderer.capabilities?.isWebGL2 ? 4 : 0;

        } else if (
            target.width !== width ||
            target.height !== height
        ) {
            target.setSize(width, height);
        }

        material.uniforms.tScene.value =
            target.texture;

        material.uniforms.uTexel.value.set(
            1 / width,
            1 / height
        );
    }

    function render(scene, camera, quality) {

        if (quality !== "Ultra") {

            release();

            renderer.render(scene, camera);
            lastSceneCalls = renderer.info.render.calls;

            return;
        }

        ensureTarget();

        renderer.setRenderTarget(target);

        try {

            renderer.render(scene, camera);
            lastSceneCalls = renderer.info.render.calls;

        } finally {

            renderer.setRenderTarget(null);
        }

        renderer.render(screenScene, screenCamera);
    }

    function dispose() {
        release();
        geometry.dispose();
        material.dispose();
    }

    return {
        render,
        dispose,
        get sceneCalls() {
            return lastSceneCalls;
        }
    };
}