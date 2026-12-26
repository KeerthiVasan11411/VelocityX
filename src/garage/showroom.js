import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { VEHICLES, loadVehicle, preloadVehicle } from "../vehicles/vehicleLoader.js";
import { VEHICLE_SPECS } from "../vehicles/vehicleConfig.js";
import { FramePacer } from "../graphics/frameTiming.js";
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
        const { size } = car;
        const distance = Math.max(size.x, size.y, size.z) * Math.max(1, 1.12 / camera.aspect);
        controls.target.set(0, size.y * 0.52, 0);
        const offset = new T.Vector3(distance * 1.06, distance * 0.27, distance * 1.01);
        controls.minPolarAngle = Math.acos(
            Math.min(1, (5.15 - controls.target.y) / offset.length())
        );
        camera.position.copy(controls.target).add(offset);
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
        camera = new T.PerspectiveCamera(36, 1, 0.05, 100);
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
        const rim = new T.DirectionalLight(0xff1744, 1.35);
        rim.position.set(-4, 3, -5);
        scene.add(rim);
        const floor = new T.MeshStandardMaterial({
            color: 0x1c1922,
            roughness: 0.58,
            metalness: 0.24,
        });
        const concrete = new T.MeshStandardMaterial({ color: 0x191b24, roughness: 0.83 });
        const steel = new T.MeshStandardMaterial({ color: 0x1b1823, roughness: 0.62 });
        const door = new T.MeshStandardMaterial({
            color: 0x181b29,
            roughness: 0.5,
            metalness: 0.37,
        });
        const pink = new T.MeshBasicMaterial({ color: 0xff426c, toneMapped: false });
        const blue = new T.MeshBasicMaterial({ color: 0x8e8bff, toneMapped: false });
        const white = new T.MeshBasicMaterial({ color: 0xe1dfff, toneMapped: false });
        function box(w, h, d, x, y, z, material) {
            const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), material);
            mesh.position.set(x, y, z);
            scene.add(mesh);
        }
        box(42, 0.1, 52, 0, -0.09, 0, floor);
        box(35, 0.4, 40, 0, 6.1, 0, concrete);
        for (const side of [-1, 1]) {
            box(0.48, 6, 38, side * 15, 3, 0, concrete);
            box(30, 6, 0.48, 0, 3, side * 19, concrete);
            for (let z = -14; z <= 14; z += 7) {
                box(0.75, 6, 0.9, side * 13.4, 3, z, steel);
                box(0.08, 3, 0.16, side * 12.97, 2.2, z, side < 0 ? pink : blue);
            }
            for (const x of [-8, 0, 8]) {
                box(6.4, 4.3, 0.19, x, 2.15, side * 18.62, door);
                box(6.5, 0.09, 0.18, x, 4.45, side * 18.48, side < 0 ? blue : pink);
                for (let y = 0.45; y < 4.2; y += 0.5)
                    box(6.23, 0.037, 0.08, x, y, side * 18.45, steel);
            }
        }
        for (let z = -14; z <= 14; z += 7) {
            box(28, 0.24, 0.32, 0, 5.65, z, steel);
            box(10, 0.045, 0.085, 0, 5.48, z, white);
        }
        controls = new OrbitControls(camera, renderer.domElement);
        controls.enableDamping = true;
        controls.enablePan = false;
        controls.enableZoom = false;
        controls.autoRotate = true;
        controls.autoRotateSpeed = 1.2;
        controls.maxPolarAngle = Math.PI * 0.49;
        controls.minPolarAngle = 0.65;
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
        if (sessionStorage.getItem("vx-gameplay-transition-v4")) return;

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
            // Do not begin an unrelated GLB transfer/decode during a race.
            // An already-started shared load may be needed when the player returns to the garage.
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
            camera.filmOffset = w > 850 ? -3.8 : 0;
            camera.updateProjectionMatrix();
            if (car) frameCar();
        }
        const dt = Math.min(0.1, (now - (lastFrame || now)) / 1000);
        lastFrame = now;
        if (now > orbitResume) controls.autoRotate = true;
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
            scene.add(car.root);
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
