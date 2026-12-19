import * as THREE from "three";

export function createCockpitSystem(vehicle, track) {
    const materials = new Set();

    vehicle.model.traverse((object) => {
        if (!object.isMesh) return;

        const list = Array.isArray(object.material) ? object.material : [object.material];

        list.forEach((material) => materials.add(material));
    });

    const screens = [...materials].filter(
        (material) => material.name === "Screens" && material.map
    );

    // Gentle vehicle-only material illumination.
    // No additional lights or shadow passes.

    const lighting = [];

    for (const material of materials) {
        if (!material.emissive) continue;

        if (/glass|screen|lamp|light|mirror|^LED_Red$/i.test(material.name)) continue;

        lighting.push({
            material,
            emissive: material.emissive.clone(),
            intensity: material.emissiveIntensity,
            map: material.emissiveMap,
        });
    }

    // COCKPIT_OPTIMIZATION_V2

    const glassMaterials = [...materials]
        .filter((material) => material.name === "Glass")
        .map((material) => ({
            material,
            opacity: material.opacity,
            color: material.color.clone(),
            transparent: material.transparent,
            depthWrite: material.depthWrite,
        }));

    let cockpitActive = false;

    function setCockpit(enabled) {
        if (enabled === cockpitActive) return;

        cockpitActive = enabled;

        for (const entry of glassMaterials) {
            const m = entry.material;

            if (enabled) {
                m.color.setHex(0xffffff);
                m.transparent = true;
                m.opacity = 0.02;
                m.depthWrite = false;
            } else {
                m.color.copy(entry.color);
                m.opacity = entry.opacity;
                m.transparent = entry.transparent;
                m.depthWrite = entry.depthWrite;
            }

            m.needsUpdate = true;
        }

        for (const entry of lighting) {
            const m = entry.material;

            if (enabled) {
                m.emissive.setRGB(
                    Math.max(m.color.r, 0.12),
                    Math.max(m.color.g, 0.12),
                    Math.max(m.color.b, 0.12)
                );
                m.emissiveMap = m.map;
                m.emissiveIntensity = 0.65;
            } else {
                m.emissive.copy(entry.emissive);
                m.emissiveIntensity = entry.intensity;
                m.emissiveMap = entry.map;
            }

            m.needsUpdate = true;
        }
    }

    // VX_VASS_COCKPIT_SHADER_V3

    const displays = [];
    const animationTime = { value: 0 };

    // Create the branding once.
    // No canvas drawing during gameplay.

    function paintBrand(ctx, x, y, w, h) {
        ctx.save();

        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();

        ctx.fillStyle = "#050608";
        ctx.fillRect(x, y, w, h);

        const cx = x + w / 2;

        const logoSize = Math.min(w * 0.34, h * 0.48);

        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        ctx.font = `italic 900 ${logoSize}px Arial`;
        ctx.fillStyle = "#cbd0d6";

        ctx.fillText("VASS", cx, y + h * 0.4);

        ctx.font = `bold ${Math.min(w * 0.052, h * 0.1)}px Arial`;

        ctx.fillStyle = "#d0d3d9";

        ctx.fillText("R A C I N G   G A M E S", cx, y + h * 0.65, w * 0.88);

        ctx.fillStyle = "#25272c";

        ctx.fillRect(x + w * 0.12, y + h * 0.8, w * 0.76, Math.max(2, h * 0.012));

        ctx.restore();
    }

    // Existing screen atlas coordinates.
    // Preserve unrelated dashboard artwork.

    function paintKinetic(ctx, x, y, w, h) {
        ctx.save();

        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();

        // Normalized design coordinates
        ctx.translate(x, y);
        ctx.scale(w / 600, h / 205);

        // Premium black background
        ctx.fillStyle = "#030405";
        ctx.fillRect(0, 0, 600, 205);

        function line(points, color, width = 1.2) {
            ctx.beginPath();

            points.forEach(([px, py], i) => {
                if (i === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
            });

            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.stroke();
        }

        // Perfectly symmetrical racing lines

        line(
            [
                [24, 30],
                [112, 30],
                [146, 60],
                [454, 60],
                [488, 30],
                [576, 30],
            ],
            "#292d33"
        );

        line(
            [
                [24, 175],
                [112, 175],
                [146, 145],
                [190, 145],
            ],
            "#292d33"
        );

        line(
            [
                [576, 175],
                [488, 175],
                [454, 145],
                [410, 145],
            ],
            "#292d33"
        );

        // Metallic silver lettering

        const gradient = ctx.createLinearGradient(0, 78, 0, 128);

        gradient.addColorStop(0, "#f4f5f7");
        gradient.addColorStop(0.55, "#d4d7dc");
        gradient.addColorStop(1, "#9299a3");

        ctx.font = "italic 900 40px Arial";
        ctx.textBaseline = "middle";
        ctx.textAlign = "left";

        const first = "VELOCITY";
        const last = "X";

        const firstWidth = ctx.measureText(first).width;
        const lastWidth = ctx.measureText(last).width;

        const totalWidth = firstWidth + lastWidth;

        const startX = 300 - totalWidth / 2;

        ctx.fillStyle = gradient;
        ctx.fillText(first, startX, 102.5);

        ctx.fillStyle = "#ef233c";
        ctx.fillText(last, startX + firstWidth, 102.5);

        // Mirrored racing chevrons

        function chevron(px, direction) {
            ctx.save();

            ctx.translate(px, 102.5);
            ctx.scale(direction, 1);

            ctx.beginPath();
            ctx.moveTo(-10, -12.5);
            ctx.lineTo(-1, -12.5);
            ctx.lineTo(10, 0);
            ctx.lineTo(-1, 12.5);
            ctx.lineTo(-10, 12.5);
            ctx.lineTo(1, 0);
            ctx.closePath();

            ctx.fillStyle = "#b51b30";
            ctx.fill();

            ctx.restore();
        }

        chevron(58, 1);
        chevron(76, 1);

        chevron(542, -1);
        chevron(524, -1);

        // Minimal central light track

        line(
            [
                [215, 145],
                [385, 145],
            ],
            "#292d33",
            1.4
        );

        ctx.restore();
    }

    const regions = [
        [0, 0, 512, 256],
        [512, 0, 512, 256],
        [0, 256, 512, 256],
        [512, 256, 512, 256],
        [0, 512, 512, 256],
        [512, 512, 512, 256],
        [0, 768, 512, 256],
        [512, 768, 512, 256],
    ];

    for (const material of screens) {
        const original = material.map;

        const canvas = document.createElement("canvas");
        canvas.width = 1024;
        canvas.height = 1024;

        const ctx = canvas.getContext("2d");

        ctx.fillStyle = "#050608";
        ctx.fillRect(0, 0, 1024, 1024);

        for (let i = 0; i < regions.length; i++) {
            const [x, y, w, h] = regions[i];

            // Navigation / infotainment screen
            if (i === 1) {
                paintBrand(ctx, x, y, w, h);
            } else {
                paintKinetic(ctx, x, y, w, h);
            }
        }

        const texture = original.clone();

        texture.image = canvas;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;

        const entry = {
            material,
            original,
            texture,
            originalEmissiveMap: material.emissiveMap,
            originalEmissive: material.emissive.clone(),
            originalIntensity: material.emissiveIntensity,
            originalCompile: material.onBeforeCompile,
            originalCacheKey: material.customProgramCacheKey,
        };

        displays.push(entry);

        material.map = texture;
        material.emissiveMap = texture;
        material.emissive.setHex(0xffffff);
        material.emissiveIntensity = 0.85;

        material.onBeforeCompile = function (shader, renderer) {
            entry.originalCompile.call(this, shader, renderer);

            shader.uniforms.vassTime = animationTime;

            shader.fragmentShader = "uniform float vassTime;\n" + shader.fragmentShader;

            shader.fragmentShader = shader.fragmentShader.replace(
                "#include <emissivemap_fragment>",
                `
                    #include <emissivemap_fragment>

                    #ifdef USE_EMISSIVEMAP

                    vec2 atlas = vEmissiveMapUv;

                    // Convert texture UV to canvas coordinates.
                    #ifdef VX_VASS_FLIP_Y
                        atlas.y = 1.0 - atlas.y;
                    #endif

                    vec2 pixel = atlas * 1024.0;
                    vec2 local = fract(
                        pixel / vec2(512.0, 256.0)
                    );

                    if (
                        local.x >= 0.0 &&
                        local.y >= 0.0
                    ) {

                        
                        bool infotainment =
                            pixel.x >= 512.0 &&
                            pixel.y < 256.0;

                        if (!infotainment) {

                            // Synchronized chevron pulses

                            float leftZone =
                                step(0.07, local.x) *
                                step(local.x, 0.15);

                            float rightZone =
                                step(0.85, local.x) *
                                step(local.x, 0.93);

                            float middleZone =
                                step(0.42, local.y) *
                                step(local.y, 0.58);

                            float redMask = smoothstep(
                                0.08,
                                0.30,
                                totalEmissiveRadiance.r -
                                totalEmissiveRadiance.g
                            );

                            float pulse =
                                0.65 + 0.35 *
                                sin(vassTime * 2.618);

                            totalEmissiveRadiance +=
                                vec3(0.65, 0.006, 0.018)
                                * (leftZone + rightZone)
                                * middleZone
                                * redMask
                                * pulse;

                            // Flowing upper racing line

                            float px = local.x * 600.0;
                            float py = local.y * 205.0;

                            float edgeX = min(
                                px, 600.0 - px
                            );

                            float upperY =
                                30.0 + 30.0 *
                                clamp(
                                    (edgeX - 112.0) / 34.0,
                                    0.0,
                                    1.0
                                );

                            float upperMask =
                                1.0 - smoothstep(
                                    0.4,
                                    1.8,
                                    abs(py - upperY)
                                );

                            upperMask *=
                                step(24.0, px) *
                                step(px, 576.0);

                            float flowPosition =
                                fract(vassTime / 4.0)
                                * 1.2 - 0.1;

                            float flow = 1.0 -
                                smoothstep(
                                    0.0,
                                    0.085,
                                    abs(
                                        local.x -
                                        flowPosition
                                    )
                                );

                            totalEmissiveRadiance +=
                                vec3(1.0, 0.008, 0.035)
                                * upperMask
                                * flow;

                            // Central red light sweep

                            float centerMask =
                                (1.0 - smoothstep(
                                    0.5,
                                    1.5,
                                    abs(py - 145.0)
                                ))
                                * step(215.0, px)
                                * step(px, 385.0);

                            float centerPosition =
                                180.0 +
                                fract(vassTime / 3.0)
                                * 240.0;

                            float centerSweep =
                                1.0 - smoothstep(
                                    0.0,
                                    28.0,
                                    abs(px - centerPosition)
                                );

                            totalEmissiveRadiance +=
                                vec3(1.0, 0.008, 0.035)
                                * centerMask
                                * centerSweep;

                        } else {

                        float phase =
                            fract(vassTime / 5.0);

                        float shinePosition =
                            phase * 1.8 - 0.4;

                        float shineDistance = abs(
                            local.x + local.y * 0.18
                            - shinePosition
                        );

                        float shine = 1.0 -
                            smoothstep(
                                0.0,
                                0.16,
                                shineDistance
                            );

                        float logoMask = smoothstep(
                            0.12,
                            0.55,
                            max(
                                totalEmissiveRadiance.r,
                                max(
                                    totalEmissiveRadiance.g,
                                    totalEmissiveRadiance.b
                                )
                            )
                        );

                        totalEmissiveRadiance *=
                            0.75 + shine * logoMask * 0.65;

                        float lineMask =
                            (1.0 - smoothstep(
                                0.004,
                                0.009,
                                abs(local.y - 0.806)
                            ))
                            * step(0.12, local.x)
                            * step(local.x, 0.88);

                        float sweepPosition =
                            fract(vassTime / 4.0)
                            * 1.2 - 0.1;

                        float sweep = 1.0 -
                            smoothstep(
                                0.0,
                                0.13,
                                abs(local.x - sweepPosition)
                            );

                        totalEmissiveRadiance +=
                            vec3(1.0, 0.008, 0.035)
                            * lineMask * sweep * 1.5;
                        }

                    }

                    #endif
                    `
            );

            if (texture.flipY) {
                shader.fragmentShader = "#define VX_VASS_FLIP_Y\n" + shader.fragmentShader;
            }
        };

        material.customProgramCacheKey = function () {
            return (
                entry.originalCacheKey.call(this) + "|VX_VASS_COCKPIT_SHADER_V3|" + texture.flipY
            );
        };

        material.needsUpdate = true;
    }

    function update(dt, state) {
        setCockpit(state.cockpit);

        if (!state.cockpit) return;

        // Only one shared number changes each frame.
        animationTime.value = (animationTime.value + Math.max(0, dt)) % 60;
    }

    function dispose() {
        setCockpit(false);

        for (const display of displays) {
            const m = display.material;

            m.map = display.original;
            m.emissiveMap = display.originalEmissiveMap;

            m.emissive.copy(display.originalEmissive);
            m.emissiveIntensity = display.originalIntensity;

            m.onBeforeCompile = display.originalCompile;
            m.customProgramCacheKey = display.originalCacheKey;

            m.needsUpdate = true;

            display.texture.dispose();
        }
    }

    // VX_COCKPIT_WARMUP_V1
    // Prepare the cockpit-only material variants once before the
    // player requests first person. No camera mode is changed.
    async function warmup(renderer, scene, camera) {
        if (!renderer || !scene || !camera) return;

        const wasActive = cockpitActive;

        try {
            setCockpit(true);

            if (typeof renderer.compileAsync === "function") {
                await renderer.compileAsync(scene, camera);
            } else if (typeof renderer.compile === "function") {
                renderer.compile(scene, camera);
            }
        } finally {
            setCockpit(wasActive);
        }
    }

    return { update, dispose, warmup };
}
