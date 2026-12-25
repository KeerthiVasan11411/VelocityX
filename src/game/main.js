import "@fontsource-variable/orbitron";
import { installLobby } from "../multiplayer/lobby.js";

// Startup contains the Garage only.
// Gameplay world code is imported only when requested.

installLobby();

// Core Garage/lobby startup is installed.
// This does NOT mean a gameplay map has been loaded.
window.dispatchEvent(new Event("vx:garage-ready"));

//
// Warm only the selected map's GLB transfer while the player is in Garage.
// This deliberately does NOT import worldRuntime, parse the GLB, create a
// Three.js scene, or modify gameplay state.
//
// The normal GLTFLoader request can then reuse the browser HTTP cache.
function preloadSelectedMapTransfer() {
    const selectedMap =
        sessionStorage.getItem("vx-selected-map") ||
        new URLSearchParams(location.search).get("vxMap") ||
        "chamonix";

    const url =
        selectedMap === "pacific-rush"
            ? "/assets/maps/pacific-rush/tahiti_maze.glb"
            : "/assets/maps/chamonix/map.glb";

    const link = document.createElement("link");

    link.rel = "preload";
    link.as = "fetch";
    link.crossOrigin = "anonymous";
    link.href = url;

    document.head.appendChild(link);

    
}

function scheduleSelectedMapTransferPreload() {
    const start = () => {
        try {
            preloadSelectedMapTransfer();
        } catch (error) {
            
        }
    };

    if ("requestIdleCallback" in window) {
        window.requestIdleCallback(
            start,
            { timeout: 1500 }
        );

        return;
    }

    setTimeout(start, 700);
}

const gameplayTransitionPending = sessionStorage.getItem("vx-gameplay-transition-v4") !== null;

if (!gameplayTransitionPending) {
    scheduleSelectedMapTransferPreload();
}

//
// Prepare the selected map's GLTF during Garage idle.
//
// IMPORTANT:
// - The prepared GLTF is keyed by its exact asset URL.
// - worldRuntime consumes the same parsed object only for that URL.
// - No scene mutation happens here.
// - No worldRuntime import happens here.
// - Failure is non-fatal; normal loading remains the fallback.
window.__vxPreparedMapGLBs ??= new Map();

function selectedMapAsset() {
    const selectedMap =
        sessionStorage.getItem("vx-selected-map") ||
        new URLSearchParams(location.search).get("vxMap") ||
        "chamonix";

    return {
        map: selectedMap,
        url:
            selectedMap === "pacific-rush"
                ? "/assets/maps/pacific-rush/tahiti_maze.glb"
                : "/assets/maps/chamonix/map.glb",
    };
}

async function prepareSelectedMapGLB(mapOverride = null) {
    const selected = mapOverride || selectedMapAsset().map;
    const map = selected === "pacific-rush" ? "pacific-rush" : "chamonix";
    const url =
        map === "pacific-rush"
            ? "/assets/maps/pacific-rush/tahiti_maze.glb"
            : "/assets/maps/chamonix/map.glb";
    const cache = window.__vxPreparedMapGLBs;

    if (cache.has(url)) {
        return cache.get(url);
    }

    

    const task = Promise.all([
        import("three/addons/loaders/GLTFLoader.js"),
        import("../assets/smartAssetLoader.js"),
    ])
        .then(([{ GLTFLoader }, { loadSmartGLB }]) => {
            return loadSmartGLB(
                new GLTFLoader(),
                url
            );
        })
        .then((gltf) => {
            

            return gltf;
        })
        .catch((error) => {
            cache.delete(url);

            

            throw error;
        });

    cache.set(url, task);

    return task;
}

function scheduleSelectedMapParsePreload() {
    let started = false;

    const start = () => {
        if (started) return;
        started = true;

        const prepare = () => {
            if (worldRuntimePromise || document.hidden || document.getElementById("vx-multiplayer")?.hidden) return;
            void prepareSelectedMapGLB().catch(() => {
                // Normal world loading remains the fallback.
            });
        };

        if ("requestIdleCallback" in window) {
            window.requestIdleCallback(prepare, { timeout: 1800 });
            return;
        }

        setTimeout(prepare, 120);
    };

    // Do not let a large map parse race the first visible vehicle and its
    // Next/Previous neighbours. Once those three are warm, map preparation
    // gets priority over the remaining low-probability showroom cars.
    window.addEventListener("vx:showroom-priority-ready", start, { once: true });

    // Safety fallback for unusual startup paths where the showroom is hidden.
    setTimeout(start, 5000);
}

if (!gameplayTransitionPending) {
    scheduleSelectedMapParsePreload();
}

window.addEventListener("vx:map-selection-changed", (event) => {
    const map = event.detail?.map;

    if (!["chamonix", "pacific-rush"].includes(map)) return;

    void prepareSelectedMapGLB(map).catch(() => {
        // Normal world loading remains the fallback.
    });
});

let worldRuntimePromise = null;
let requestedMap = null;

function loadWorldRuntime(map) {
    if (worldRuntimePromise) {
        if (requestedMap !== map) {
            window.dispatchEvent(new CustomEvent("vx:world-load-error", {
                detail: { error: Error("A different map is already initialized.") },
            }));
        }
        return worldRuntimePromise;
    }
    requestedMap = map;
    // A failed ES module evaluation cannot be retried in the same document.
    // Report it to the lobby, which can start a guarded internal transition.
    worldRuntimePromise = import("./worldRuntime.js").catch((error) => {
        console.error("VelocityX world preparation failed", error);
        window.dispatchEvent(new CustomEvent("vx:world-load-error", { detail: { error } }));
    });
    return worldRuntimePromise;
}

window.addEventListener("vx:load-world", (event) => {
    void loadWorldRuntime(event.detail?.map || selectedMapAsset().map);
});

// Only a free-ride continuation starts a world automatically. A multiplayer
// continuation must connect and successfully reissue its room request first.
const gameplayTransition = window.vxGameplayTransitionV4;
if (gameplayTransition?.mode === "free") {
    void loadWorldRuntime(gameplayTransition.map);
}
