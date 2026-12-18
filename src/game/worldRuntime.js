import { loadSmartGLB } from "../assets/smartAssetLoader.js";
console.info("[VX WORLD] 1 - worldRuntime module started");
import { optimizeStaticMap } from "../maps/staticBatching.js";
import "@fontsource-variable/orbitron";
import { createAudioEngine } from "../audio/audioEngine.js";
import { installMotorsportHUD } from "../ui/motorsportHUD.js";
import { installNetworkRace } from "../multiplayer/networkRace.js";
import { PARKING_MODE } from "../maps/parking/parking.js";

import { installRoadSafety } from "../physics/roadSafety.js";
import * as T from "three";
import { createUltraGraphics } from "../graphics/ultraGraphics.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";


import {
    PACIFIC_RUSH,
    installMapPicker,
} from "../maps/pacificRush/pacificRush.js"; // VX_PACIFIC_RUSH_V1
import { createEnvironmentManager } from "../environment/environmentManager.js";
if (!PARKING_MODE) installMapPicker();
let performanceText = "";

let parkingModules = null;
let selectedMapModules = null;

if (!PARKING_MODE) {
    if (PACIFIC_RUSH) {
        const [
            pacificMap,
            pacificSpawn,
        ] = await Promise.all([
            import("../maps/pacificRush/pacificRush.js"),
            import("../maps/pacificRush/spawn.js"),
        ]);

        selectedMapModules = {
            identifySurfaces: pacificMap.identifyPacificSurfaces,
            findSpawn: pacificSpawn.findPacificSafeSpawn,
        };
    } else {
        const [
            chamonixMap,
            chamonixSpawn,
        ] = await Promise.all([
            import("../maps/chamonix/chamonix.js"),
            import("../maps/chamonix/spawn.js"),
        ]);

        selectedMapModules = {
            identifySurfaces: chamonixMap.identifyChamonixSurfaces,
            findSpawn: chamonixSpawn.findChamonixSpawn,
        };
    }
}

if (PARKING_MODE) {
    const [
        parkingMap,
        parkingEnvironmentModule,
        parkingSessionModule,
        parkingGuideModule,
        parkingTrafficModule,
    ] = await Promise.all([
        import("../maps/parking/parking.js"),
        import("../maps/parking/parkingEnvironment.js"),
        import("../parking/parkingSession.js"),
        import("../parking/parkingGuide.js"),
        import("../parking/parkingTraffic.js"),
    ]);

    parkingModules = {
        PARKING_ASSET: parkingMap.PARKING_ASSET,
        scaleParkingMap: parkingMap.scaleParkingMap,
        identifyParkingSurfaces: parkingMap.identifyParkingSurfaces,
        buildParkingTrack: parkingMap.buildParkingTrack,
        createParkingEnvironment: parkingEnvironmentModule.createParkingEnvironment,
        createParkingSession: parkingSessionModule.createParkingSession,
        createParkingGuide: parkingGuideModule.createParkingGuide,
        createParkingTraffic: parkingTrafficModule.createParkingTraffic,
    };
}

try {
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
            Ultra: PARKING_MODE ? 1.15 : 1,
        },
    };

    let renderQuality = "High";

    // VX_MOTION_BLUR_SETTINGS_V3

    let motionBlurQuality = "High";

    function setMotionBlurQuality(quality) {
        if (["Off", "Low", "Medium", "High", "Ultra"].includes(quality)) {
            motionBlurQuality = quality;
        }
    }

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
    let environmentRef = null;

    function applyRenderQuality(width = innerWidth, height = innerHeight) {
        const ultra = renderQuality === "Ultra";

        const pixelBudget = ultra ? 4100000 : GRAPHICS_CONFIG.maximumRenderPixels;

        const ratio = Math.min(
            (window.devicePixelRatio || 1) * GRAPHICS_CONFIG.qualityScales[renderQuality],

            GRAPHICS_CONFIG.maximumPixelRatio,

            Math.sqrt(pixelBudget / Math.max(1, width * height))
        );

        if (Math.abs(renderer.getPixelRatio() - ratio) > 0.001) {
            renderer.setPixelRatio(ratio);
            environmentRef?.setPixelRatio?.(ratio);
        }
    }

    function setRenderQuality(quality) {
        if (!(quality in GRAPHICS_CONFIG.qualityScales)) return;

        renderQuality = quality;

        const rect = renderer.domElement.getBoundingClientRect();

        applyRenderQuality(rect.width || innerWidth, rect.height || innerHeight);
    }

    function setFpsLimit(limit) {
        const n = Number(limit);
        fpsLimit = Number.isFinite(n) && n > 0 ? n : 0;
    }

    applyRenderQuality();
    renderer.toneMapping = T.NeutralToneMapping;
    renderer.toneMappingExposure = PARKING_MODE ? 0.95 : 0.8;
    renderer.outputColorSpace = T.SRGBColorSpace;

    const ultraGraphics = createUltraGraphics(renderer, PARKING_MODE);
    document.body.appendChild(renderer.domElement);

    renderer.domElement.style.filter = PARKING_MODE ? "none" : "contrast(1.15) saturate(1.12)";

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
    console.info("[VX WORLD] 2 - starting map GLB load");

    const root = (
        await loadSmartGLB(new GLTFLoader(),
            PARKING_MODE
                ? parkingModules.PARKING_ASSET
                : PACIFIC_RUSH
                  ? "/assets/maps/pacific-rush/tahiti_maze.glb"
                  : "/assets/maps/chamonix/map.glb"
        )
    ).scene;

    console.info("[VX WORLD] 3 - map GLB loaded");

    if (PARKING_MODE) parkingModules.scaleParkingMap(root);
    else root.scale.setScalar(PACIFIC_RUSH ? 1 : 0.01);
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

    const roads = [];
    const terrain = [];
    const bounds = new T.Box3();
    if (PARKING_MODE) {
        parkingModules.identifyParkingSurfaces(root, roads, terrain, bounds, T);
    } else {
        selectedMapModules.identifySurfaces(root, roads, terrain, bounds, T);
    }
    if (!roads.length) throw Error("Road meshes not found");

    const center = bounds.getCenter(new T.Vector3());
    root.position.set(-center.x, -bounds.min.y, -center.z);
    scene.updateMatrixWorld(true);
    bounds.makeEmpty();
    for (const m of roads) bounds.union(new T.Box3().setFromObject(m));

    const parkingEnvironment = PARKING_MODE ? parkingModules.createParkingEnvironment({ scene, root }) : null;
    const environment = createEnvironmentManager({
        scene,
        camera,
        ambient,
        sun,
        parkingEnvironment,
    });
    environment.setMode("day");
    environmentRef = environment;
    environment.setPixelRatio(renderer.getPixelRatio());
    function buildRacingTrack() {
        const ray = new T.Raycaster();
        const down = new T.Vector3(0, -1, 0);
        const samples = [];
        const roadTriangles = [];
        for (const m of roads) {
            const g = m.geometry,
                p = g.attributes.position,
                idx = g.index;
            const count = idx ? idx.count : p.count;
            for (let i = 0; i + 2 < count; i += 3) {
                const tri = [0, 1, 2].map((k) =>
                    new T.Vector3()
                        .fromBufferAttribute(p, idx ? idx.getX(i + k) : i + k)
                        .applyMatrix4(m.matrixWorld)
                );
                roadTriangles.push(tri);
                const [a, b, c] = tri;
                const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
                if (Math.abs(n.y) < (PACIFIC_RUSH ? 0.76 : 0.94)) continue;
                const edges = [b.clone().sub(a), c.clone().sub(b), a.clone().sub(c)].sort(
                    (a, b) => b.lengthSq() - a.lengthSq()
                );
                const tangent = edges[0].normalize();
                tangent.y = 0;
                tangent.normalize();
                if (tangent.lengthSq() < 0.5) continue;
                const point = a
                    .clone()
                    .add(b)
                    .add(c)
                    .multiplyScalar(1 / 3);
                const normal = new T.Vector3(-tangent.z, 0, tangent.x);
                let safe = true;
                if (!PACIFIC_RUSH)
                    for (const x of [-1.25, 0, 1.25])
                        for (const z of [-3, 0, 3]) {
                            const q = point
                                .clone()
                                .addScaledVector(normal, x)
                                .addScaledVector(tangent, z);
                            ray.set(q.clone().add(new T.Vector3(0, 2, 0)), down);
                            ray.far = 4;
                            const hit = ray.intersectObjects(roads, false)[0];
                            if (!hit || Math.abs(hit.point.y - point.y) > 0.6) safe = false;
                        }
                if (safe) samples.push({ p: point, tangent, normal });
            }
        }
        if (!samples.length) throw Error("No usable road spawn candidates in the selected map");
        const spawn = selectedMapModules.findSpawn({
            root,
            samples,
            roadTriangles,
            T,
        });
        return {
            samples,
            roadTriangles,
            checkpoints: [],
            getFrame: () => spawn,
            minY: bounds.min.y,
            limit:
                Math.max(
                    Math.abs(bounds.min.x),
                    Math.abs(bounds.max.x),
                    Math.abs(bounds.min.z),
                    Math.abs(bounds.max.z)
                ) + 100,
        };
    }
    const track = PARKING_MODE
        ? parkingModules.buildParkingTrack({ root, roads, bounds, T })
        : buildRacingTrack();

    if (PACIFIC_RUSH) {
        track.pacificRoute = {
            x: -526.4629736328126 + root.position.x,
            z: -644.6789160156251 + root.position.z,
            span: 1049.4176464843752,
            src: "/assets/maps/pacific-rush/pacific-rush-v7-bold.png?v=71",
        };
    }

    // Cache the transformation matrices of the static map.
    root.updateMatrixWorld(true);


    root.traverse((object) => {
        object.matrixAutoUpdate = false;
        object.matrixWorldAutoUpdate = false;


    });
    // VX_PACIFIC_ROAD_LIGHTING_V81

    if (PACIFIC_RUSH) {
        const convertedMaterials = new Map();

        let inspected = 0;
        let converted = 0;

        function makeRoadLightResponsive(material) {
            if (!material) {
                return material;
            }

            inspected++;

            if (!material.isMeshBasicMaterial) {
                return material;
            }

            if (convertedMaterials.has(material)) {
                return convertedMaterials.get(material);
            }

            const replacement = new T.MeshLambertMaterial({
                name: material.name,
                color: material.color.clone(),
                map: material.map,
                lightMap: material.lightMap,
                lightMapIntensity: material.lightMapIntensity,
                aoMap: material.aoMap,
                aoMapIntensity: material.aoMapIntensity,
                transparent: material.transparent,
                opacity: material.opacity,
                alphaMap: material.alphaMap,
                alphaTest: material.alphaTest,
                side: material.side,
                depthWrite: material.depthWrite,
                depthTest: material.depthTest,
                vertexColors: material.vertexColors,
                toneMapped: material.toneMapped,
                fog: material.fog,
                polygonOffset: material.polygonOffset,
                polygonOffsetFactor: material.polygonOffsetFactor,
                polygonOffsetUnits: material.polygonOffsetUnits,
            });

            replacement.userData = {
                ...material.userData,
            };

            convertedMaterials.set(material, replacement);

            converted++;

            return replacement;
        }

        for (const road of roads) {
            if (!road.isMesh || !road.material) {
                continue;
            }

            if (Array.isArray(road.material)) {
                road.material = road.material.map(makeRoadLightResponsive);
            } else {
                road.material = makeRoadLightResponsive(road.material);
            }
        }

        console.info("[VX Pacific Lighting V8.1]", {
            inspected,
            converted,
            roadMeshes: roads.length,
        });
    }

    if (PACIFIC_RUSH) optimizeStaticMap(root, scene);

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
    if (!PACIFIC_RUSH && !PARKING_MODE) installRoadSafety(scene);
    const parkingTraffic = PARKING_MODE ? await parkingModules.createParkingTraffic(scene, root, track) : null;
    let race;

    if (PARKING_MODE) {
        race = parkingModules.createParkingSession(track, {
            traffic: parkingTraffic,
        });
    } else {
        const { createRace } = await import("../racing/raceManager.js");
        race = createRace(scene, track);
    }
    const parkingGuide = PARKING_MODE ? parkingModules.createParkingGuide(scene, T) : null;
    console.info("[VX WORLD] 4 - importing driving system");

    const { createDrivingSystem } = await import("../physics/driving.js");

    console.info("[VX WORLD] 5 - driving system imported");

    const driving = createDrivingSystem({
        scene,
        camera,
        track,
        controls,
        race,
        parkingTraffic,
        onStart: () => {},
    });

    overview();
    const net = PARKING_MODE
        ? { update() {}, audioStates: [] }
        : installNetworkRace({ scene, driving, race, environment });
    window.addEventListener("vx:lobby-open", () => {
        if (!race.online) overview();
    });
    window.addEventListener("vx:free-drive", async (e) => {
        const { car, weather, done } = e.detail;
        try {
            if (race.online || driving.active) throw Error("Driving session active");
            console.info("[VX FREE] 1 - free drive event received", car);

            driving.selectCar(car);
            console.info("[VX FREE] 2 - car selected");

            race.setFreeMode();
            environment.setMode(weather ?? "day");

            console.info("[VX FREE] 3 - starting driving system");

            await driving.start();

            console.info(
                "[VX FREE] 4 - driving start resolved",
                "active:",
                driving.active
            );

            done(driving.active);

            console.info("[VX FREE] 5 - completion callback sent");
        } catch (err) {
            console.error(err);
            done(false);
        }
    }); // VX_WEATHER_LOCK_V1: Weather is selected before driving.

    const audio = createAudioEngine();
    const motorsportHUD = await installMotorsportHUD({
        driving,
        race,
        track,
        renderer,
        audio,
        setRenderQuality,
        setFpsLimit,
        setMotionBlurQuality,
        getPerformanceText: () => performanceText,
    });
    const audioRight = new T.Vector3();
    console.info("[VX WORLD] 6 - WORLD READY");

    window.dispatchEvent(new Event("vx:world-ready"));

    let last = performance.now(),
        lastFrame = last,
        fpsStart = last,
        frames = 0;
    renderer.setAnimationLoop(() => {
        const now = performance.now();
        /* VX_FPS_ENGINE_V2: Simulation independent of render cap */ const dt = Math.min(
            (now - last) / 1000,
            0.05
        );
        last = now;
        if (!document.getElementById("vx-multiplayer")?.hidden && !race.online) {
            audio.update(dt, null);
            return;
        }
        if (driving.active) {
            if (!motorsportHUD.paused) {
                driving.update(dt);
                if (PARKING_MODE) race.update(dt, driving.parkingPose);
            }
            if (parkingGuide) parkingGuide.update(race.state);
        } else controls.update();
        net.update(dt);
        audioRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
        const localAudioState = driving.audioState;
        audio.update(
            dt,
            localAudioState,
            net.audioStates,
            { position: camera.position.toArray(), right: audioRight.toArray() },
            motorsportHUD.paused
        );
        motorsportHUD.update(dt);
        environment.update(dt);
        const frameInterval = fpsLimit > 0 ? 1000 / fpsLimit : 0;

        const elapsedFrame = now - lastFrame;

        const tolerance = Math.min(0.5, frameInterval * 0.05);

        if (fpsLimit === 0 || elapsedFrame >= frameInterval - tolerance) {
            if (fpsLimit > 0) {
                lastFrame =
                    now - Math.min(frameInterval, Math.max(0, elapsedFrame - frameInterval));
            } else {
                lastFrame = now;
            }

            parkingTraffic?.updateLOD(camera);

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
            frames++;
        }
        const wallElapsed = (now - fpsStart) / 1000;
        if (wallElapsed >= 0.5) {
            performanceText = `${Math.round(frames / wallElapsed)} FPS`;
            fpsStart = now;
            frames = 0;
        }
    });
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
    addEventListener("resize", fitGame);
    window.visualViewport?.addEventListener("resize", fitGame);
    document.addEventListener("fullscreenchange", fitGame);
    new ResizeObserver(fitGame).observe(renderer.domElement);
    fitGame();
} catch (e) {
    console.error(e);
    const st = document.getElementById("vass-status"),
        rt = document.getElementById("vass-retry");
    if (st) st.textContent = "FAILED TO INITIALIZE VELOCITYX: " + (e?.message || "Unknown error");
    if (rt) rt.hidden = false;
}
