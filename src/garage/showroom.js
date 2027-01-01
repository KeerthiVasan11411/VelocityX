import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { VEHICLES, loadVehicle, preloadVehicle } from "../vehicles/vehicleLoader.js";
import { VEHICLE_SPECS } from "../vehicles/vehicleConfig.js";
import { FramePacer } from "../graphics/framePacer.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
export function installShowroom(host, onSelect) {
    host.innerHTML = `<div data-view></div>
   <div class="vx-night-title"><h1>STREET <em>RACING</em></h1></div>
   <div data-info><div data-spec></div><div data-status role="status"></div></div>
   <button data-prev aria-label="Previous vehicle"><span aria-hidden="true"></span></button>
   <button data-next aria-label="Next vehicle"><span aria-hidden="true"></span></button>
   <strong data-name aria-live="polite"></strong>`;
    const $ = (key) => host.querySelector(`[data-${key}]`);
    const view = $("view");
    let lastFrame = 0,
        orbitResume = 0,
        pending = false,
        index = 0,
        car = null; // VX_DEFAULT_EXECUTIVE_SEDAN
    let renderer,
        scene,
        camera,
        controls,
        frame = 0,
        token = 0,
        loaded = false,
        visible = false,
        locked = false,
        selected = null;
    let preloadStarted = false;
    const framePacer = new FramePacer();
    let fixedOrbitDistance = 0;
    let cameraPlaced = false;
    const SHOWROOM_CAR_SCALE = 0.5;

    function readFpsLimit() {
        try {
            const saved = JSON.parse(localStorage.getItem("vx-hud-settings") || "{}");
            const limit = Number(saved.fpsLimit);
            return [0, 60, 90, 120].includes(limit) ? limit : 120;
        } catch {
            return 120;
        }
    }

    framePacer.setLimit(readFpsLimit());

    window.addEventListener("vx:fps-limit-changed", (event) => {
        const limit = Number(event.detail?.fpsLimit);
        if (![0, 60, 90, 120].includes(limit)) return;
        framePacer.setLimit(limit);
        lastFrame = 0;
    });

    const name = (id) => VEHICLES.find((v) => v.id === id)?.name ?? "No vehicle";
    function buttons() {
        $("prev").disabled = $("next").disabled = locked || pending;
    }
    function frameCar() {
        if (frameCar.locked) return;
        frameCar.locked = true;
        const bounds = new T.Box3().setFromObject(car.root);
        const mid = bounds.getCenter(new T.Vector3());
        const focus = new T.Vector3(mid.x, bounds.min.y + 0.45, mid.z);
        const { size } = car;
        // Phones are wider than the PC screen (about 2.2 vs 1.8), so the car looks narrower.
        // Scale the framing by the aspect ratio on short screens only, to match the PC lobby.
        const phoneScale = innerHeight <= 500 ? Math.min(1, 1.78 / camera.aspect) : 1;
        const distance = Math.max(size.x, size.y, size.z) * Math.max(1, 1.12 / camera.aspect) * 0.62 * phoneScale;
        controls.target.copy(focus);
        camera.position.set(focus.x, focus.y - 0.5 + distance * 0.04, focus.z + distance * 1.46);
        controls.update();
    }
    function init() {
        renderer = new T.WebGLRenderer({
            antialias: true,
            alpha: true,
            powerPreference: "high-performance",
        });
        renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
        renderer.toneMapping = T.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.85;
        renderer.shadowMap.enabled = false;
        renderer.shadowMap.type = T.PCFSoftShadowMap;
        view.append(renderer.domElement);
        renderer.domElement.style.setProperty(
            "filter",
            "contrast(1.14) saturate(1.16)",
            "important"
        );
        renderer.domElement.style.cssText =
            "position:static;width:100%;height:100%;display:block;touch-action:none;filter:contrast(1.14) saturate(1.16)";
        scene = new T.Scene();
        scene.background = new T.Color(0x120d19);
        camera = new T.PerspectiveCamera(36, 1, 0.05, 400);
        const pm = new T.PMREMGenerator(renderer),
            env = new RoomEnvironment();
        scene.environment = pm.fromScene(env).texture;
        env.dispose();
        pm.dispose();
        scene.add(new T.HemisphereLight(0xffffff, 0x667788, 1.25));
        const sun = new T.DirectionalLight(0xffffff, 2.1);
        sun.position.set(5, 8, 4);
        sun.castShadow = false;
        sun.shadow.mapSize.set(1024, 1024);
        sun.shadow.camera.left = -8;
        sun.shadow.camera.right = 8;
        sun.shadow.camera.top = 8;
        sun.shadow.camera.bottom = -8;
        sun.shadow.normalBias = 0.025;
        scene.add(sun);
        const shadowCanvas = document.createElement("canvas");
        shadowCanvas.width = shadowCanvas.height = 64;
        const ctx = shadowCanvas.getContext("2d"),
            g = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
        g.addColorStop(0, "rgba(0,0,0,.65)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 64, 64);
        const shadow = new T.Mesh(
            new T.PlaneGeometry(7, 7),
            new T.MeshBasicMaterial({
                map: new T.CanvasTexture(shadowCanvas),
                transparent: true,
                depthWrite: false,
            })
        );
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = -0.02;
        scene.add(shadow);
        const gltfLoader = new GLTFLoader();
        gltfLoader.load("/assets/garage/garage.glb", (gltf) => {
            const garage = gltf.scene;
            garage.name = "street-garage";
            const drop = [];
            garage.traverse((child) => {
                if (!child.isMesh) return;
                const mats = Array.isArray(child.material) ? child.material : [child.material];
                const matName = mats[0] && mats[0].name ? mats[0].name : "";
                if (/occluder|godray/i.test(matName)) drop.push(child);
            });
            drop.forEach((mesh) => mesh.removeFromParent());

            // Fit the room around the car and sit the floor on y = 0.
            const bounds = new T.Box3().setFromObject(garage);
            const size = bounds.getSize(new T.Vector3());
            garage.scale.setScalar(1);
            garage.updateMatrixWorld(true);

            const fitted = new T.Box3().setFromObject(garage);
            const center = fitted.getCenter(new T.Vector3());
            garage.position.x -= center.x;
            garage.position.z -= center.z;
            garage.position.y = 0;

            garage.traverse((child) => {
                if (!child.isMesh) return;
                child.castShadow = false;
                child.receiveShadow = true;
                const mats = Array.isArray(child.material) ? child.material : [child.material];
                for (const mat of mats) {
                    if (!mat) continue;
                    mat.side = T.DoubleSide;
                    if (mat.transparent) mat.depthWrite = false;
                }
            });

            scene.add(garage);
        });

        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.enablePan = false;
        controls.enableZoom = false;
        controls.autoRotate = true;
        controls.autoRotateSpeed = 1.2;
        controls.maxPolarAngle = Math.PI * 0.52;
        controls.minPolarAngle = 0.05;
        controls.addEventListener("start", () => {
            controls.autoRotate = false;
            orbitResume = Infinity;
        });
        controls.addEventListener("end", () => {
            orbitResume = performance.now() + 3500;
        });
    }
    // Cache only the parsed GLTF templates, not nine complete showroom
    // vehicle instances. loadVehicle() clones a warm template quickly while
    // avoiding a second full set of Object3D/wheel/bounds metadata in memory.
    const vehicleLoads = new Map();

    function getCachedVehicle(id) {
        if (vehicleLoads.has(id)) {
            return vehicleLoads.get(id);
        }

        const task = loadVehicle(id).finally(() => {
            vehicleLoads.delete(id);
        });

        vehicleLoads.set(id, task);

        return task;
    }

    function waitForShowroomIdle() {
        return new Promise((resolve) => {
            if ("requestIdleCallback" in window) {
                window.requestIdleCallback(
                    () => resolve(),
                    {
                        timeout: 1200,
                    }
                );

                return;
            }

            setTimeout(resolve, 250);
        });
    }

    const canPreloadInGarage = () => visible && !locked && !document.hidden &&
        document.getElementById("vx-garage")?.hidden === false;
    async function preloadRemainingVehicles(activeId) {
        if (preloadStarted || !canPreloadInGarage()) return;

        preloadStarted = true;

        const activeIndex = VEHICLES.findIndex((vehicle) => vehicle.id === activeId);
        const adjacent = activeIndex >= 0
            ? [
                  VEHICLES[(activeIndex + 1) % VEHICLES.length].id,
                  VEHICLES[(activeIndex - 1 + VEHICLES.length) % VEHICLES.length].id,
              ]
            : [];

        // The user's most likely next choices are prepared immediately.
        // Run both downloads together so Next/Previous do not wait behind
        // unrelated cars in the nine-vehicle preload queue.
        await Promise.allSettled(
            adjacent.map((id) => preloadVehicle(id))
        );

        // The visible car and both likely next choices are now warm. Allow
        // the selected map parser to use the next idle slice before we spend
        // time preparing the lower-priority showroom cars.
        window.dispatchEvent(new Event("vx:showroom-priority-ready"));

        // Warm the rest progressively after the adjacent cars are ready.
        const priority = new Set([activeId, ...adjacent]);
        const queue = VEHICLES
            .map((vehicle) => vehicle.id)
            .filter((id) => !priority.has(id));

        for (const id of queue) {
            await waitForShowroomIdle();
            // Defer background asset work while the Garage is not active.
            if (!canPreloadInGarage()) {
                preloadStarted = false;
                return;
            }

            try {
                await preloadVehicle(id);
            } catch (error) {
                // Background preparation is optional.
                // Normal on-demand loading remains available.
                
            }

            // Prevent consecutive GLB preparation tasks from monopolizing
            // the main thread.
            await new Promise((resolve) => setTimeout(resolve, 180));
        }
    }

    const renderSize = new T.Vector2();
    function tick(now = performance.now()) {
        frame = 0;
        if (!visible || !renderer) return;
        frame = requestAnimationFrame(tick);
        if (document.hidden || !framePacer.shouldRender(now)) return;
        const w = view.clientWidth,
            h = view.clientHeight;
        if (!w || !h) return;
        const ratio = Math.min(devicePixelRatio, 2, Math.sqrt(2600000 / (w * h)));
        if (Math.abs(renderer.getPixelRatio() - ratio) > 0.02) renderer.setPixelRatio(ratio);
        const size = renderer.getSize(renderSize);
        if (size.x !== w || size.y !== h) {
            renderer.setSize(w, h, false);
            camera.aspect = w / h;
            camera.filmOffset = 0;
            camera.updateProjectionMatrix();
            if (car) frameCar();
        }
        const dt = Math.min(0.1, (now - (lastFrame || now)) / 1000);
        lastFrame = now;
        if (now > orbitResume) controls.autoRotate = true;
        if (car && car.root) {
            const orbitBox = new T.Box3().setFromObject(car.root);
            const orbitMid = orbitBox.getCenter(new T.Vector3());
            controls.target.set(orbitMid.x, orbitBox.min.y + 0.45, orbitMid.z);
        }
        controls.update(dt);
        renderer.render(scene, camera);
    }
    async function load() {
        const id = VEHICLES[index].id,
            t = ++token;
        loaded = false;
        pending = true;
        view.classList.add("vx-switching");
        buttons();
        const spec = VEHICLE_SPECS[id];
        $("spec").replaceChildren();
        for (const [label, value, max, unit] of [
            ["TOP SPEED", spec.speed, 320, "km/h"],
            ["DRIVE FORCE", spec.force, 15000, "N"],
            ["WEIGHT", spec.mass, 2450, "kg"],
        ]) {
            const el = document.createElement("div");
            el.dataset.stat = "";
            el.innerHTML = `<span>${label}<strong>${value} ${unit}</strong></span><i><b style="width:${Math.min(100, (value / max) * 100)}%"></b></i>`;
            $("spec").append(el);
        }
        $("status").textContent = "Loading vehicle...";
        try {
            if (!renderer) init();
            if (visible && !frame) tick();
            const next = await getCachedVehicle(id);

            if (t !== token) {
                return;
            }

            if (car && car !== next) {
                car.root.removeFromParent();
            }

            car = next;
            car.root.scale.setScalar(SHOWROOM_CAR_SCALE);
            scene.add(car.root);
            car.root.position.z -= 2.2; // VX_GARAGE_CAR_BACK
            frameCar();
            loaded = true;
            $("name").textContent = name(id);
            $("status").textContent = "";
            if (!locked && selected !== id) onSelect(id);
            window.dispatchEvent(new Event("vx:preview-ready"));

            // Start background preparation only after a real showroom
            // vehicle has loaded successfully.
            void preloadRemainingVehicles(id);
        } catch (e) {
            if (t === token) {
                $("status").textContent = "Vehicle preview failed: " + e.message + " - retrying...";
                if (!selected) {
                    onSelect(id);
                    window.dispatchEvent(new Event("vx:preview-ready"));
                }
                setTimeout(() => {
                    if (t === token && !loaded && visible) load();
                }, 2500);
            }
        } finally {
            if (t === token) {
                pending = false;
                view.classList.remove("vx-switching");
            }
            buttons();
        }
    }
    function move(n) {
        if (locked || pending) return;
        index = (index + n + VEHICLES.length) % VEHICLES.length;
        load();
    }
    $("prev").onclick = () => move(-1);
    $("next").onclick = () => move(1);
    return {
        name,
        setState(s) {
            selected = s.selected;
            locked = s.locked;
            const was = visible;
            visible = s.visible;
            if (selected) {
                const idx = VEHICLES.findIndex((v) => v.id === selected);
                if (idx >= 0 && idx !== index && !pending) {
                    index = idx;
                    if (loaded && car?.config.id !== selected) load();
                }
            }
            if (visible && !was) {
                if ((!renderer || !loaded) && !pending) load();
                if (!frame) tick();
            }
            if (canPreloadInGarage() && loaded && car) void preloadRemainingVehicles(car.config.id);
            if (!visible && frame) {
                cancelAnimationFrame(frame);
                frame = 0;
            }
            lastFrame = 0;
            buttons();
        },
    };
}
