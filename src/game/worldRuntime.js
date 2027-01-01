import { loadSmartGLB } from "../assets/smartAssetLoader.js";
import { prepareTrack } from "../maps/trackGeometry.js";
import { createAudioEngine } from "../audio/audioEngine.js";
import { installMotorsportHUD } from "../ui/motorsportHUD.js";

import { installRoadSafety } from "../physics/roadSafety.js";
import * as T from "three";
import { createUltraGraphics } from "../graphics/ultraGraphics.js";
import { FramePacer } from "../graphics/framePacer.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

import { createEnvironmentManager } from "../environment/environmentManager.js";

let vxLiveMap = null;

export async function bootWorld() {
    if (vxLiveMap) {
        try { vxLiveMap(); } catch {}
        vxLiveMap = null;
    }
    const abort = new AbortController();
    const signal = abort.signal;
    const scene = new T.Scene();
    scene.background = new T.Color(0x91b9d6);
    const camera = new T.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 70000);
    const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setSize(innerWidth, innerHeight);
    const GRAPHICS_CONFIG = {
        maximumPixelRatio: 3,
        maximumRenderPixels: 4100000,
        qualityScales: {
            Low: 0.6,
            Medium: 0.8,
            High: 1,
            Ultra: 1,
        },
    };

    let renderQuality = "High";
    let motionBlurQuality = "Off";
    // Runtime resolution governor: lower GPU pixel load only after sustained
    // slow frames, then recover gradually after the scene has stayed smooth.
    let adaptiveRenderScale = 1;
    let frameTimeAverage = 1 / 60;
    let slowFrameDuration = 0;
    let smoothFrameDuration = 0;
    let renderScaleCooldown = 0;

    // Graphics are pre-match settings. Read them before renderer setup so the
    // match starts directly at the selected resolution and blur quality.
    try {
        const savedGraphics = JSON.parse(localStorage.getItem("vx-hud-settings") || "{}");

        if (["Low", "Medium", "High", "Ultra"].includes(savedGraphics.quality)) {
            renderQuality = savedGraphics.quality;
        }

        if (["Off", "Low", "Medium", "High", "Ultra"].includes(savedGraphics.motionBlurQuality)) {
            motionBlurQuality = savedGraphics.motionBlurQuality;
        }
    } catch {}

    // Remove the obsolete saved 30 FPS cap once.
    try {
        if (!localStorage.getItem("vx-fps-v3-migrated")) {
            const settings = JSON.parse(localStorage.getItem("vx-hud-settings") || "{}");

            if (Number(settings.fpsLimit) === 30) {
                settings.fpsLimit = 0;
                localStorage.setItem("vx-hud-settings", JSON.stringify(settings));
            }

            localStorage.setItem("vx-fps-v3-migrated", "1");
        }
    } catch {}
    let fpsLimit = 0;
    const framePacer = new FramePacer();
    let environmentRef = null;
    let ultraGraphicsRef = null;

    function applyRenderQuality(width = innerWidth, height = innerHeight) {
        const ultra = renderQuality === "Ultra";

        const pixelBudget =
            GRAPHICS_CONFIG.maximumRenderPixels;

        const ratio = Math.min(
            (window.devicePixelRatio || 1) * GRAPHICS_CONFIG.qualityScales[renderQuality] * adaptiveRenderScale,

            GRAPHICS_CONFIG.maximumPixelRatio,

            Math.sqrt(pixelBudget / Math.max(1, width * height))
        );

        if (Math.abs(renderer.getPixelRatio() - ratio) > 0.001) {
            renderer.setPixelRatio(ratio);
            environmentRef?.setPixelRatio?.(ratio);

            // setPixelRatio changes the drawing-buffer dimensions. Synchronize
            // them now and rebuild blur capture storage outside the live frame.
            const rect = renderer.domElement.getBoundingClientRect();
            renderer.setSize(
                Math.max(1, Math.round(rect.width || width)),
                Math.max(1, Math.round(rect.height || height)),
                false
            );

            ultraGraphicsRef?.handleResolutionChange?.();
        }
    }

    function setFpsLimit(limit) {
        const n = Number(limit);
        fpsLimit = Number.isFinite(n) && n > 0 ? n : 0;
        framePacer.setLimit(fpsLimit);
    }

    applyRenderQuality();
    renderer.toneMapping = T.NeutralToneMapping;
    renderer.toneMappingExposure = 0.8;
    renderer.outputColorSpace = T.SRGBColorSpace;

    const ultraGraphics = createUltraGraphics(renderer, false);
    ultraGraphicsRef = ultraGraphics;
    ultraGraphics.setMotionBlurQuality?.(motionBlurQuality);
    document.body.appendChild(renderer.domElement);
    renderer.domElement.style.filter = "contrast(1.15) saturate(1.12)";

    const pmrem = new T.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    scene.environment = pmrem.fromScene(room).texture;
    room.dispose();
    pmrem.dispose();
    const ambient = new T.HemisphereLight(0xffffff, 0x555555, 1.25);
    scene.add(ambient);
    const sun = new T.DirectionalLight(0xffffff, 1.65);
    sun.position.set(3000, 6000, 2000);
    scene.add(sun);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxDistance = 30000;
    // Start gameplay code + Rapier transfer while the selected map downloads.
    // Physics world creation remains deferred until driving.start().
    const drivingModulePromise = import("../physics/driving.js");

    const rapierPreloadPromise = import("../physics/vehiclePhysics.js")
        .then(({ preloadRapier }) => preloadRapier())
        .catch((error) => {

            return null;
        });

    const mapAssetUrl = "/assets/maps/chamonix/map.glb";

    const preparedMapCache = window.__vxPreparedMapGLBs;
    const preparedMapTask = preparedMapCache?.get(mapAssetUrl);

    let mapGLTF;

    if (preparedMapTask) {

        try {
            mapGLTF = await preparedMapTask;

            // Consume once. worldRuntime mutates this scene from here onward.
            preparedMapCache.delete(mapAssetUrl);
        } catch (error) {
            preparedMapCache.delete(mapAssetUrl);

            mapGLTF = await loadSmartGLB(
                new GLTFLoader(),
                mapAssetUrl
            );
        }
    } else {

        mapGLTF = await loadSmartGLB(
            new GLTFLoader(),
            mapAssetUrl
        );
    }

    const root = mapGLTF.scene;
    window.dispatchEvent(new CustomEvent("vx:world-load-stage", {
        detail: { text: "Opening the map...", percent: 46 },
    }));

    scene.add(root);
    scene.updateMatrixWorld(true);

    // High-quality environment texture filtering.
    const maxAnisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());

    const optimizedTextures = new Set();

    root.traverse((object) => {
        if (!object.isMesh || !object.material) return;

        const materials = Array.isArray(object.material) ? object.material : [object.material];

        for (const material of materials) {
            for (const key of [
                "map",
                "normalMap",
                "roughnessMap",
                "metalnessMap",
                "aoMap",
                "emissiveMap",
            ]) {
                const texture = material[key];

                if (!texture?.isTexture) continue;
                if (optimizedTextures.has(texture)) continue;

                texture.anisotropy = maxAnisotropy;
                texture.needsUpdate = true;

                optimizedTextures.add(texture);
            }
        }
    });

    window.dispatchEvent(new CustomEvent("vx:world-load-stage", {
        detail: { text: "Building the road...", percent: 58 },
    }));
    const { track, roads, bounds } = await prepareTrack(root);
    window.dispatchEvent(new CustomEvent("vx:world-load-stage", {
        detail: { text: "Placing the track...", percent: 74 },
    }));
    const environment = createEnvironmentManager({
        scene,
        camera,
        ambient,
        sun,
    });
    environment.setMode("day");
    environmentRef = environment;
    environment.setPixelRatio(renderer.getPixelRatio());
    // Cache the transformation matrices of the static map.
    root.updateMatrixWorld(true);

    root.traverse((object) => {
        object.matrixAutoUpdate = false;
        object.matrixWorldAutoUpdate = false;

    });


    function overview() {
        driving?.stop();
        controls.enabled = true;
        const c = bounds.getCenter(new T.Vector3());
        const s = bounds.getSize(new T.Vector3());
        const d = Math.max(s.x, s.z);
        controls.target.copy(c);
        camera.position.copy(c).add(new T.Vector3(d * 0.6, d * 0.9, d * 0.6));
        controls.update();
    }
    installRoadSafety(scene);
    const { createDrivingSystem } = await drivingModulePromise;

    // Rapier preload is intentionally not awaited here.
    // createPhysicsWorld() will reuse the cached module promise when driving starts.
    void rapierPreloadPromise;

    const driving = createDrivingSystem({
        scene,
        camera,
        renderer,
        ultraGraphics,
        track,
        controls,
    });

    overview();
    window.addEventListener("vx:free-drive", async (e) => {
        const { car, weather, done } = e.detail;
        try {
            if (driving.active) throw Error("Driving session active");

            driving.selectCar(car);

            environment.setMode(weather ?? "snow");

            await driving.start();

            done(driving.active);
            if (driving.active && !document.hidden) renderer.setAnimationLoop(renderFrame);

        } catch (err) {

            done(false);
        }
    }, { signal });

    const audio = createAudioEngine();
    const motorsportHUD = await installMotorsportHUD({
        driving,
        track,
        renderer,
        audio,
        setFpsLimit,
    });

    window.dispatchEvent(new CustomEvent("vx:world-load-stage", {
        detail: { text: "Building track collision data...", percent: 88 },
    }));
    // The Garage can start driving once the static Rapier world is complete.
    // Keep static collision construction out of the initial Garage experience.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await driving.preparePhysics();
    const activeMap = "chamonix";
    window.dispatchEvent(new CustomEvent("vx:world-ready", { detail: { map: activeMap } }));

    let last = null;
    function renderFrame(timestamp) {
        const now = performance.now();
        const frameAt = Number.isFinite(timestamp) ? timestamp : now;
        const dt = last === null ? 1 / 60 : Math.min(Math.max(0, (frameAt - last) / 1000), 0.05);
        last = frameAt;
        if (driving?.active && !motorsportHUD?.paused && !document.hidden) {
            frameTimeAverage += (dt - frameTimeAverage) * (1 - Math.exp(-dt * 2.5));
            renderScaleCooldown = Math.max(0, renderScaleCooldown - dt);
            if (frameTimeAverage > 0.022) {
                slowFrameDuration += dt;
                smoothFrameDuration = 0;
            } else if (frameTimeAverage < 0.0165) {
                smoothFrameDuration += dt;
                slowFrameDuration = Math.max(0, slowFrameDuration - dt * 0.5);
            } else {
                slowFrameDuration = Math.max(0, slowFrameDuration - dt * 0.5);
                smoothFrameDuration = 0;
            }
            if (renderScaleCooldown <= 0 && slowFrameDuration >= 0.9 && adaptiveRenderScale > 0.64) {
                adaptiveRenderScale = Math.max(0.64, adaptiveRenderScale - 0.12);
                slowFrameDuration = 0;
                smoothFrameDuration = 0;
                renderScaleCooldown = 2;
                applyRenderQuality();
            } else if (renderScaleCooldown <= 0 && smoothFrameDuration >= 4 && adaptiveRenderScale < 1) {
                adaptiveRenderScale = Math.min(1, adaptiveRenderScale + 0.04);
                slowFrameDuration = 0;
                smoothFrameDuration = 0;
                renderScaleCooldown = 4;
                applyRenderQuality();
            }
        } else {
            frameTimeAverage = 1 / 60;
            slowFrameDuration = 0;
            smoothFrameDuration = 0;
        }
        if (document.hidden || !document.getElementById("vx-garage")?.hidden) {
            framePacer.reset();
            last = null;
            renderer.setAnimationLoop(null);
            return;
        }

        if (driving.active) {
            if (!motorsportHUD.paused) {
                driving.update(dt);
            }
        } else controls.update();
        const localAudioState = driving.audioState;
        audio.update(dt, localAudioState, motorsportHUD.paused);
        motorsportHUD.update(dt);
        environment.update(dt);
        if (framePacer.shouldRender(frameAt)) {
            ultraGraphics.render(scene, camera, renderQuality, {
                active: driving.active,
                paused: motorsportHUD.paused,
                running: localAudioState?.running === true,
                speed: localAudioState?.speed ?? 0,
                interior: localAudioState?.interior === true,
                generation: driving.respawnGeneration,
                blurQuality: motionBlurQuality,
                protectionRoot: driving.renderProtectionRoot,
                fpsLimit,
            });
        }
    }
    document.addEventListener("visibilitychange", () => {
        framePacer.reset();
        last = null;
        if (!document.hidden && driving.active && document.getElementById("vx-garage")?.hidden) {
            renderer.setAnimationLoop(renderFrame);
        }
    }, { signal });
    let resizeFrame = 0;
    function fitGame() {
        cancelAnimationFrame(resizeFrame);
        resizeFrame = requestAnimationFrame(() => {
            const r = renderer.domElement.getBoundingClientRect();
            const w = Math.max(1, Math.round(r.width)),
                h = Math.max(1, Math.round(r.height));
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            applyRenderQuality(w, h);
            renderer.setSize(w, h, false);
        });
    }
    addEventListener("resize", fitGame, { signal });
    window.visualViewport?.addEventListener("resize", fitGame, { signal });
    document.addEventListener("fullscreenchange", fitGame, { signal });
    const vxResizeObserver = new ResizeObserver(fitGame);
    vxResizeObserver.observe(renderer.domElement);
    fitGame();
    function killMap() {
        if (vxLiveMap !== killMap) return;
        vxLiveMap = null;
        window.__vxKillMap = null;
        abort.abort();
        try { renderer.setAnimationLoop(null); } catch {}
        try { vxResizeObserver.disconnect(); } catch {}
        try { driving.stop(); } catch {}
        try { motorsportHUD.destroy?.(); } catch {}
        try { audio.stop?.(); } catch {}
        try { driving.destroy(); } catch (error) { console.error(error); }
        try { ultraGraphics.dispose(); } catch {}
        try { environment.dispose(); } catch {}
        try {
            scene.traverse((obj) => {
                obj.geometry?.dispose?.();
                const mats = obj.material ? [].concat(obj.material) : [];
                for (const mat of mats) {
                    if (!mat) continue;
                    for (const key of Object.keys(mat)) {
                        const value = mat[key];
                        if (value && value.isTexture) value.dispose();
                    }
                    mat.dispose?.();
                }
            });
        } catch {}
        try { scene.environment?.dispose?.(); } catch {}
        try { controls.dispose(); } catch {}
        try { renderer.dispose(); } catch {}
        try { renderer.forceContextLoss?.(); } catch {}
        try { renderer.domElement.remove(); } catch {}
    }
    vxLiveMap = killMap;
    window.__vxKillMap = killMap;
}
