import "@fontsource-variable/orbitron";
import { installGarage } from "../garage/garage.js";

installGarage();

function selectedMapAsset() {
    const map = new URLSearchParams(location.search).get("vxMap") === "pacific-rush"
        ? "pacific-rush" : "chamonix";
    return {
        map,
        url: map === "pacific-rush"
            ? "/assets/maps/pacific-rush/tahiti_maze.glb"
            : "/assets/maps/chamonix/map.glb",
    };
}

window.__vxPreparedMapGLBs ??= new Map();
let worldRuntimePromise = null;
let requestedMap = null;
const worldRuntimeLoaders = [
    () => import("./worldRuntime.js"),
    () => import("./worldRuntime.js?retry=1"),
    () => import("./worldRuntime.js?retry=2"),
    () => import("./worldRuntime.js?retry=3"),
];
let worldRuntimeAttempt = 0;

function preloadSelectedMapTransfer() {
    const { url } = selectedMapAsset();
    const link = document.createElement("link");
    link.rel = "preload";
    link.as = "fetch";
    link.crossOrigin = "anonymous";
    link.href = url;
    document.head.appendChild(link);
}
function scheduleSelectedMapTransferPreload() {
    const start = () => { try { preloadSelectedMapTransfer(); } catch {} };
    if ("requestIdleCallback" in window) window.requestIdleCallback(start, { timeout: 1500 });
    else setTimeout(start, 700);
}
scheduleSelectedMapTransferPreload();

async function prepareSelectedMapGLB(mapOverride = null) {
    const map = mapOverride === "pacific-rush" ? "pacific-rush" :
        mapOverride === "chamonix" ? "chamonix" : selectedMapAsset().map;
    const url = map === "pacific-rush"
        ? "/assets/maps/pacific-rush/tahiti_maze.glb"
        : "/assets/maps/chamonix/map.glb";
    const cache = window.__vxPreparedMapGLBs;
    if (cache.has(url)) return cache.get(url);
    const task = Promise.all([
        import("three/addons/loaders/GLTFLoader.js"),
        import("../assets/smartAssetLoader.js"),
    ]).then(([{ GLTFLoader }, { loadSmartGLB }]) =>
        loadSmartGLB(new GLTFLoader(), url)
    ).catch((error) => { cache.delete(url); throw error; });
    cache.set(url, task);
    return task;
}
function scheduleSelectedMapParsePreload() {
    let started = false;
    const start = () => {
        if (started) return;
        started = true;
        const prepare = () => {
            if (worldRuntimePromise || document.hidden ||
                document.getElementById("vx-garage")?.hidden) return;
            void prepareSelectedMapGLB().catch(() => {});
        };
        if ("requestIdleCallback" in window) window.requestIdleCallback(prepare, { timeout: 1800 });
        else setTimeout(prepare, 120);
    };
    window.addEventListener("vx:showroom-priority-ready", start, { once: true });
    setTimeout(start, 5000);
}
scheduleSelectedMapParsePreload();
window.addEventListener("vx:map-selection-changed", (event) => {
    const map = event.detail?.map;
    if (["chamonix", "pacific-rush"].includes(map))
        void prepareSelectedMapGLB(map).catch(() => {});
});

function loadWorldRuntime(map) {
    if (worldRuntimePromise) {
        if (requestedMap !== map) {
            window.dispatchEvent(new CustomEvent("vx:world-load-error", {
                detail: { error: Error("A different map is already initialized. Return to the Garage and reload the selected map.") },
            }));
        }
        return worldRuntimePromise;
    }
    requestedMap = map;
    const loadRuntime = worldRuntimeLoaders[Math.min(worldRuntimeAttempt++, worldRuntimeLoaders.length - 1)];
    const attempt = loadRuntime().then((mod) => mod.bootWorld()).catch((error) => {
        console.error("VelocityX world preparation failed", error);

        // Do not leave a rejected promise cached: the Garage can retry after
        // a transient chunk/network failure without requiring a page refresh.
        if (worldRuntimePromise === attempt) {
            worldRuntimePromise = null;
            requestedMap = null;
        }

        window.dispatchEvent(new CustomEvent("vx:world-load-error", { detail: { error } }));
    });
    worldRuntimePromise = attempt;
    return attempt;
}
window.addEventListener("vx:load-world", (event) => {
    void loadWorldRuntime(event.detail?.map || selectedMapAsset().map);
});
window.addEventListener("vx:kill-map", () => {
    try { window.__vxKillMap?.(); } catch {}
    worldRuntimePromise = null;
    requestedMap = null;
    window.dispatchEvent(new Event("vx:world-disposed"));
});
const pending = (() => {
    try { return JSON.parse(sessionStorage.getItem("vx-pending-free-drive") || "null"); }
    catch { return null; }
})();
if (pending?.map === selectedMapAsset().map) void loadWorldRuntime(pending.map);
