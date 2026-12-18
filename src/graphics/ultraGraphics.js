import * as THREE from "three";

export function createUltraGraphics(renderer, parkingMode = false) {
    let target = null;
    let lastSceneCalls = 0;

    // VX_ADAPTIVE_MOTION_BLUR_V3
    // VX_MOTION_BLUR_RENDER_FIX_V31
    // VX_VEHICLE_PROTECTION_V4
    // VX_ORIGINAL_FRAME_PRESERVATION_V5
    // VX_COCKPIT_MOTION_BLUR_V6

    const protectionBox = new THREE.Box3();
    const protectionPoint = new THREE.Vector3();

    function updateVehicleProtection(camera, state) {
        // VX_COCKPIT_RUNTIME_FIX_V61
        // VX_BLUR_PERFORMANCE_V62

        const uniforms = material.uniforms;

        // Initialize uniforms before accessing them.

        if (state?.interior) {
            uniforms.uVehicleRect.value.set(-10, -10, -9, -9);

            return;
        }

        // Fail closed: protect the entire frame until
        // valid vehicle bounds have been calculated.

        uniforms.uVehicleRect.value.set(0, 0, 1, 1);

        if (uniforms.uMotionBlur.value <= 0.005) {
            return;
        }

        // Never blur cockpit glass or interior.
        if (state?.interior) {
            uniforms.uMotionBlur.value = 0;
            return;
        }

        const root = state?.protectionRoot;

        if (!root || !root.visible) {
            uniforms.uMotionBlur.value = 0;
            return;
        }

        root.updateWorldMatrix(true, true);
        camera.updateMatrixWorld(true);

        protectionBox.setFromObject(root);

        if (protectionBox.isEmpty()) {
            uniforms.uMotionBlur.value = 0;
            return;
        }

        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (let i = 0; i < 8; i++) {
            protectionPoint.set(
                i & 1 ? protectionBox.max.x : protectionBox.min.x,

                i & 2 ? protectionBox.max.y : protectionBox.min.y,

                i & 4 ? protectionBox.max.z : protectionBox.min.z
            );

            protectionPoint.applyMatrix4(camera.matrixWorldInverse);

            // Avoid invalid projection when the
            // vehicle intersects the camera near plane.

            if (protectionPoint.z >= -camera.near) {
                uniforms.uMotionBlur.value = 0;
                return;
            }

            protectionPoint.applyMatrix4(camera.projectionMatrix);

            const x = protectionPoint.x * 0.5 + 0.5;
            const y = protectionPoint.y * 0.5 + 0.5;

            if (!Number.isFinite(x) || !Number.isFinite(y)) {
                uniforms.uMotionBlur.value = 0;
                return;
            }

            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
        }

        // Conservative safety padding.
        const paddingX = 0.035;
        const paddingY = 0.045;

        uniforms.uVehicleRect.value.set(
            THREE.MathUtils.clamp(minX - paddingX, 0, 1),
            THREE.MathUtils.clamp(minY - paddingY, 0, 1),
            THREE.MathUtils.clamp(maxX + paddingX, 0, 1),
            THREE.MathUtils.clamp(maxY + paddingY, 0, 1)
        );
    }

    const BLUR_PROFILES = Object.freeze({
        Off: { samples: 0, strength: 0.0 },
        Low: { samples: 2, strength: 0.3 },
        Medium: { samples: 3, strength: 0.55 },
        High: { samples: 4, strength: 0.8 },
        Ultra: { samples: 4, strength: 1.0 },
    });

    let blurStrength = 0;
    let averageFrameTime = 1 / 60;
    let performanceScale = 1;
    let previousGeneration = null;
    let previousInterior = null;
    let previousRenderTime = 0;
    let recoveryTime = 0;

    function updateMotionBlur(quality, state) {
        const blurQuality = state?.blurQuality ?? quality;

        const profile = BLUR_PROFILES[blurQuality] ?? BLUR_PROFILES.Off;

        const now = performance.now();

        const rawDt = previousRenderTime > 0 ? (now - previousRenderTime) / 1000 : 1 / 60;

        previousRenderTime = now;

        const dt = Math.min(Math.max(rawDt, 0.001), 0.1);

        const uniforms = material.uniforms;

        if (
            profile.samples === 0 ||
            !state?.active ||
            state.paused ||
            !state.running ||
            rawDt > 0.25
        ) {
            blurStrength = 0;
            recoveryTime = 0.25;
            averageFrameTime = 1 / 60;
            uniforms.uMotionBlur.value = 0;
            return;
        }

        if (previousGeneration !== state.generation || previousInterior !== state.interior) {
            blurStrength = 0;
            recoveryTime = 0.25;

            previousGeneration = state.generation;
            previousInterior = state.interior;
        }

        recoveryTime = Math.max(0, recoveryTime - dt);

        averageFrameTime = THREE.MathUtils.lerp(averageFrameTime, dt, 1 - Math.exp(-dt * 2));

        const fps = 1 / Math.max(averageFrameTime, 0.001);

        const targetFps = state.fpsLimit > 0 ? Math.min(state.fpsLimit, 60) : 60;

        const performanceRatio = fps / targetFps;

        const targetPerformance = THREE.MathUtils.smoothstep(performanceRatio, 0.55, 0.95);

        performanceScale = THREE.MathUtils.lerp(
            performanceScale,
            targetPerformance,
            1 - Math.exp(-dt * 1.5)
        );

        const speed = Math.max(0, Number(state.speed) || 0);

        const speedFactor = THREE.MathUtils.smoothstep(speed, 35, 180);

        const cameraFactor = state.interior ? 0.7 : 1.0;

        const targetStrength =
            recoveryTime > 0 ? 0 : speedFactor * cameraFactor * performanceScale * profile.strength;

        const response = targetStrength > blurStrength ? 6 : 12;

        blurStrength = THREE.MathUtils.lerp(
            blurStrength,
            targetStrength,
            1 - Math.exp(-dt * response)
        );

        uniforms.uMotionBlur.value = blurStrength < 0.005 ? 0 : blurStrength;

        uniforms.uCockpit.value = state.interior ? 1 : 0;

        let sampleCount = profile.samples;

        if (performanceRatio < 0.85) {
            sampleCount = Math.min(sampleCount, 2);
        } else if (performanceRatio < 0.95) {
            sampleCount = Math.min(sampleCount, 3);
        }

        uniforms.uBlurSamples.value = Math.max(1, sampleCount);

        // VX_MOTION_BLUR_DIAGNOSTICS_V3
        if (window.VX_MOTION_BLUR_DEBUG === true) {
            if (!window.__vxBlurDebugTime || now - window.__vxBlurDebugTime >= 1000) {
                window.__vxBlurDebugTime = now;

                console.table({
                    quality,
                    blurQuality,
                    samples: uniforms.uBlurSamples.value,
                    speed: Math.round(speed),
                    fps: Math.round(fps),
                    cockpit: state.interior,
                    speedFactor: speedFactor.toFixed(3),
                    performanceScale: performanceScale.toFixed(3),
                    blurStrength: blurStrength.toFixed(3),
                });
            }
        }
    }
    let framebufferCopyFailed = false;

    let cockpitCaptureValidated = false;
    let chaseCaptureValidated = false;

    const resolution = new THREE.Vector2();

    const screenScene = new THREE.Scene();

    const screenCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const geometry = new THREE.PlaneGeometry(2, 2);

    const material = new THREE.ShaderMaterial({
        uniforms: {
            tScene: { value: null },

            uTexel: {
                value: new THREE.Vector2(1, 1),
            },

            uSaturation: { value: 1.12 },

            uContrast: { value: 1.18 },

            uSharpness: { value: 0.18 },

            uMotionBlur: { value: 0.0 },

            uCockpit: { value: 0.0 },

            uBlurSamples: { value: 8 },

            uUltraGrade: { value: 1.0 },

            uVehicleRect: {
                value: new THREE.Vector4(0, 0, 1, 1),
            },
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

            uniform float uMotionBlur;
            uniform float uCockpit;
            uniform int uBlurSamples;
            uniform vec4 uVehicleRect;

            varying vec2 vUv;

            float vehicleProtection(vec2 uv) {

                // Cockpit is rendered separately.
                if (uCockpit > 0.5) {
                    return 1.0;
                }

                vec2 outsideDistance = max(
                    max(
                        uVehicleRect.xy - uv,
                        uv - uVehicleRect.zw
                    ),
                    vec2(0.0)
                );

                return smoothstep(
                    0.0,
                    0.035,
                    length(outsideDistance)
                );
            }

            void main() {

                if (uMotionBlur <= 0.005) {
                    discard;
                }

                vec2 radial =
                    vUv - vec2(0.5, 0.52);

                // Skip unaffected central pixels.
                if (abs(radial.x) <= 0.12) {
                    discard;
                }

                // Skip unaffected lower cockpit pixels.
                if (
                    uCockpit > 0.5 &&
                    vUv.y <= 0.35
                ) {
                    discard;
                }

                float protection =
                    vehicleProtection(vUv);

                if (protection <= 0.00001) {
                    discard;
                }

                float aspect = clamp(
                    uTexel.y /
                    max(uTexel.x, 0.00001),
                    1.0,
                    2.5
                );

                vec2 maskPosition =
                    vec2(radial.x * aspect, radial.y);

                float peripheral = smoothstep(
                    0.18,
                    0.60,
                    length(maskPosition)
                );

                float sideMask = smoothstep(
                    0.12,
                    0.35,
                    abs(radial.x)
                );

                float cockpitMask = mix(
                    1.0,
                    smoothstep(0.35, 0.60, vUv.y),
                    uCockpit
                );

                float amount =
                    uMotionBlur *
                    peripheral *
                    sideMask *
                    cockpitMask *
                    protection;

                // Do not fetch textures for pixels
                // that receive no visible motion blur.
                if (amount <= 0.005) {
                    discard;
                }

                vec3 originalColor =
                    texture2D(tScene, vUv).rgb;

                vec2 direction =
                    radial * amount * 0.105;

                vec3 blurred = originalColor * 2.0;

                float totalWeight = 2.0;

                float inverseSamples =
                    1.0 / float(max(uBlurSamples, 1));

                for (int i = 1; i <= 4; i++) {

                    if (i > uBlurSamples) {
                        break;
                    }

                    float t =
                        float(i) * inverseSamples;

                    float weight =
                        1.0 - t * 0.65;

                    vec2 sampleUv = clamp(
                        vUv - direction * t,
                        vec2(0.001),
                        vec2(0.999)
                    );

                    weight *=
                        vehicleProtection(sampleUv);

                    if (weight > 0.00001) {

                        blurred += texture2D(
                            tScene,
                            sampleUv
                        ).rgb * weight;

                        totalWeight += weight;
                    }
                }

                blurred /= totalWeight;

                vec3 result = mix(
                    originalColor,
                    blurred,
                    clamp(amount * 1.25, 0.0, 0.95)
                    * protection
                );

                gl_FragColor = vec4(
                    clamp(result, 0.0, 1.0),
                    1.0
                );
            }
        `,

        depthTest: false,
        depthWrite: false,
        toneMapped: false,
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

        const width = Math.max(1, Math.floor(resolution.x));

        const height = Math.max(1, Math.floor(resolution.y));

        if (target && (target.image.width !== width || target.image.height !== height)) {
            release();
        }

        if (!target) {
            target = new THREE.FramebufferTexture(width, height);

            target.colorSpace = THREE.NoColorSpace;

            target.minFilter = THREE.NearestFilter;
            target.magFilter = THREE.NearestFilter;

            target.generateMipmaps = false;
            target.needsUpdate = true;

            cockpitCaptureValidated = false;
            chaseCaptureValidated = false;
        }

        material.uniforms.tScene.value = target;

        material.uniforms.uTexel.value.set(1 / width, 1 / height);
    }
    // VX_HEADLIGHT_STABILITY_V82

    const cockpitVisibility = [];
    const vxVehicleRenderLayers = [];

    function vxRestoreVehicleLayers() {
        for (const entry of vxVehicleRenderLayers) {
            entry.object.layers.mask = entry.mask;
        }

        vxVehicleRenderLayers.length = 0;
    }

    let cockpitBlurFailed = false;

    function renderCockpitV6(scene, camera, motionState) {
        const root = motionState?.protectionRoot;

        if (
            !root ||
            !root.visible ||
            cockpitBlurFailed ||
            framebufferCopyFailed ||
            material.uniforms.uMotionBlur.value <= 0.005
        ) {
            renderer.render(scene, camera);
            lastSceneCalls = renderer.info.render.calls;
            return;
        }

        const previousAutoClear = renderer.autoClear;
        const previousBackground = scene.background;
        const previousRootVisibility = root.visible;

        let completed = false;
        let environmentCalls;

        cockpitVisibility.length = 0;

        try {
            // -----------------------------------------
            // PASS 1: Original environment rendering
            // -----------------------------------------

            renderer.setRenderTarget(null);
            renderer.autoClear = true;

            // Exclude vehicle geometry from the environment
            // pass without hiding its lights or hierarchy.

            vxVehicleRenderLayers.length = 0;

            root.traverseVisible((object) => {
                if (!object.isMesh && !object.isPoints && !object.isLine && !object.isSprite) {
                    return;
                }

                vxVehicleRenderLayers.push({
                    object,
                    mask: object.layers.mask,
                });

                object.layers.mask = 0;
            });

            renderer.render(scene, camera);

            environmentCalls = renderer.info.render.calls;

            // -----------------------------------------
            // PASS 2: Capture original display pixels
            // -----------------------------------------

            ensureTarget();

            renderer.copyFramebufferToTexture(target);

            if (!cockpitCaptureValidated) {
                const gl = renderer.getContext();

                if (gl.getError() !== gl.NO_ERROR) {
                    throw new Error("Cockpit framebuffer capture failed.");
                }

                cockpitCaptureValidated = true;
            }

            // -----------------------------------------
            // PASS 3: Environment-only motion blur
            // -----------------------------------------

            material.uniforms.uUltraGrade.value = 0;

            renderer.autoClear = false;

            renderer.render(screenScene, screenCamera);

            // -----------------------------------------
            // PASS 4: Restore original cockpit geometry
            // -----------------------------------------

            vxRestoreVehicleLayers();

            root.visible = previousRootVisibility;

            scene.background = null;

            // Hide environment renderables temporarily.
            // Keep scene lighting and vehicle hierarchy.

            scene.traverseVisible((object) => {
                if (!object.isMesh && !object.isPoints && !object.isLine && !object.isSprite) {
                    return;
                }

                let parent = object;

                while (parent) {
                    if (parent === root) {
                        return;
                    }

                    parent = parent.parent;
                }

                cockpitVisibility.push({
                    object,
                    mask: object.layers.mask,
                });
            });

            for (const entry of cockpitVisibility) {
                entry.object.layers.mask = 0;
            }

            // Preserve environment depth.
            // Render original cockpit materials without
            // clearing the framebuffer or depth buffer.

            renderer.render(scene, camera);

            lastSceneCalls = environmentCalls + renderer.info.render.calls;

            completed = true;
        } catch (error) {
            cockpitBlurFailed = true;

            console.warn("[VelocityX V6] Cockpit blur disabled safely.", error);
        } finally {
            vxRestoreVehicleLayers();

            for (const entry of cockpitVisibility) {
                entry.object.layers.mask = entry.mask;
            }

            cockpitVisibility.length = 0;

            root.visible = previousRootVisibility;

            scene.background = previousBackground;

            renderer.autoClear = previousAutoClear;
        }

        // Restore a normal frame if any pass failed.

        if (!completed) {
            renderer.render(scene, camera);

            lastSceneCalls = renderer.info.render.calls;
        }
    }

    // VX_ADAPTIVE_RESOLUTION_V7

    let vxBasePixelRatio = null;
    let vxAppliedPixelRatio = null;
    let vxResolutionScale = 1.0;

    let vxPreviousFrameTime = 0;
    let vxAverageFrameTime = 16.67;
    let vxLastAdjustment = 0;
    let vxStableSince = 0;
    let vxPreviousQuality = null;

    function updateAdaptiveResolutionV7(quality, state) {
        const now = performance.now();
        const currentRatio = renderer.getPixelRatio();

        // Respect external graphics and resolution changes.

        if (
            vxBasePixelRatio === null ||
            vxPreviousQuality !== quality ||
            (vxAppliedPixelRatio !== null && Math.abs(currentRatio - vxAppliedPixelRatio) > 0.001)
        ) {
            vxBasePixelRatio = currentRatio;
            vxAppliedPixelRatio = currentRatio;
            vxResolutionScale = 1.0;
            vxPreviousQuality = quality;
            vxAverageFrameTime = 16.67;
            vxLastAdjustment = now;
            vxStableSince = 0;
        }

        const elapsed = vxPreviousFrameTime > 0 ? now - vxPreviousFrameTime : 16.67;

        vxPreviousFrameTime = now;

        if (!state?.active || state.paused || elapsed > 250 || elapsed <= 0) {
            vxStableSince = 0;
            vxLastAdjustment = now;
            return;
        }

        vxAverageFrameTime += (elapsed - vxAverageFrameTime) * 0.08;

        const targetFps = state.fpsLimit > 0 ? Math.min(state.fpsLimit, 60) : 60;

        const targetFrameTime = 1000 / targetFps;

        let nextScale = vxResolutionScale;

        // Reduce resolution gradually under sustained load.

        if (vxAverageFrameTime > targetFrameTime * 1.12 && now - vxLastAdjustment >= 1500) {
            const reduction = vxAverageFrameTime > targetFrameTime * 1.45 ? 0.1 : 0.05;

            const minimumScale = parkingMode
    ? ({ Low: 0.65, Medium: 0.70, High: 0.75, Ultra: 0.85 }[quality] ?? 0.75)
    : 0.7;

nextScale = Math.max(
    minimumScale,
    vxResolutionScale - reduction
);

            vxStableSince = 0;
        } else if (vxAverageFrameTime <= targetFrameTime * 1.03) {
            if (!vxStableSince) {
                vxStableSince = now;
            }

            // Recover visual quality slowly.

            if (now - vxStableSince >= 8000 && now - vxLastAdjustment >= 8000) {
                nextScale = Math.min(1.0, vxResolutionScale + 0.05);
            }
        } else {
            vxStableSince = 0;
        }

        if (Math.abs(nextScale - vxResolutionScale) < 0.001) {
            return;
        }

        vxResolutionScale = nextScale;

        vxAppliedPixelRatio = vxBasePixelRatio * vxResolutionScale;

        renderer.setPixelRatio(vxAppliedPixelRatio);

        vxLastAdjustment = now;
        vxStableSince = 0;

        if (window.VX_RESOLUTION_DEBUG === true) {
            console.table({
                quality,
                fps: Math.round(1000 / vxAverageFrameTime),
                resolution: Math.round(vxResolutionScale * 100) + "%",
                pixelRatio: vxAppliedPixelRatio.toFixed(2),
            });
        }
    }

        function render(scene, camera, quality, motionState) {

        updateAdaptiveResolutionV7(quality, motionState);

        updateMotionBlur(quality, motionState);

        updateVehicleProtection(camera, motionState);

        const uniforms = material.uniforms;

        if (motionState?.interior) {
            renderCockpitV6(scene, camera, motionState);

            return;
        }

        // Always render the original scene directly.
        // Vehicle transparency and materials follow
        // the same rendering path at every speed.

        renderer.setRenderTarget(null);
        renderer.render(scene, camera);

        lastSceneCalls = renderer.info.render.calls;

        // Never run post-processing over the cockpit.
        // Preserve the original first-person frame.

        if (motionState?.interior) {
            return;
        }

        if (framebufferCopyFailed) {
            return;
        }

        // Preserve original vehicle and environment
        // colours when motion blur is inactive.

        if (uniforms.uMotionBlur.value <= 0.005) {
            return;
        }

        // No additional colour grading.
        // The original renderer has already applied
        // its tone mapping and output colour space.

        uniforms.uUltraGrade.value = 0;

        try {
            ensureTarget();

            renderer.copyFramebufferToTexture(target);

            // Detect framebuffer-copy failure.
            // Fail safely without overwriting the
            // original rendered frame.

            if (!chaseCaptureValidated) {
                const gl = renderer.getContext();
                const error = gl.getError();

                if (error !== gl.NO_ERROR) {
                    throw new Error("Framebuffer copy error: " + error);
                }

                chaseCaptureValidated = true;
            }
        } catch (error) {
            framebufferCopyFailed = true;

            console.warn(
                "[VelocityX V5] Motion blur disabled. " + "Original vehicle rendering preserved.",
                error
            );

            release();

            return;
        }

        // Do not clear the original scene.
        // Protected fragments are discarded by
        // the shader, leaving original pixels intact.

        const previousAutoClear = renderer.autoClear;

        try {
            renderer.autoClear = false;

            renderer.render(screenScene, screenCamera);
        } finally {
            renderer.autoClear = previousAutoClear;
        }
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
        },
    };
}
