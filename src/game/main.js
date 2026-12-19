import "@fontsource-variable/orbitron";
import { installLobby } from "../multiplayer/lobby.js";

// VX_GARAGE_FIRST_BOOTSTRAP_V1
// Startup contains the Garage only.
// Gameplay world code is imported only when requested.

installLobby();

// VX_GARAGE_READY_V1
// Core Garage/lobby startup is installed.
// This does NOT mean a gameplay map has been loaded.
window.dispatchEvent(new Event("vx:garage-ready"));

// VX_GARAGE_MAP_TRANSFER_PRELOAD_V2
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

    console.info(
        "[VX MAP PRELOAD] transfer warm-up requested:",
        selectedMap
    );
}

function scheduleSelectedMapTransferPreload() {
    const start = () => {
        try {
            preloadSelectedMapTransfer();
        } catch (error) {
            console.warn(
                "[VX MAP PRELOAD] transfer warm-up skipped:",
                error
            );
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

scheduleSelectedMapTransferPreload();

// VX_GARAGE_PARSED_MAP_PRELOAD_V1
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

    console.info(
        "[VX MAP PRELOAD] parsed GLB warm-up started:",
        map
    );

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
            console.info(
                "[VX MAP PRELOAD] parsed GLB ready:",
                map
            );

            return gltf;
        })
        .catch((error) => {
            cache.delete(url);

            console.warn(
                "[VX MAP PRELOAD] parsed GLB warm-up skipped:",
                error
            );

            throw error;
        });

    cache.set(url, task);

    return task;
}

function scheduleSelectedMapParsePreload() {
    const start = () => {
        void prepareSelectedMapGLB().catch(() => {
            // Normal world loading remains the fallback.
        });
    };

    if ("requestIdleCallback" in window) {
        window.requestIdleCallback(
            start,
            { timeout: 2500 }
        );

        return;
    }

    setTimeout(start, 1500);
}

scheduleSelectedMapParsePreload();

// Retarget preparation as soon as the Garage map selector changes.
// The prepared GLTF remains in memory and is consumed by worldRuntime.
window.addEventListener("vx:map-selection-changed", (event) => {
    const map = event.detail?.map;

    if (!["chamonix", "pacific-rush"].includes(map)) return;

    void prepareSelectedMapGLB(map).catch(() => {
        // Normal world loading remains the fallback.
    });
});

let worldRuntimePromise = null;

function loadWorldRuntime() {
    if (worldRuntimePromise) return worldRuntimePromise;

    console.info("[VelocityX] Gameplay world requested.");

    worldRuntimePromise = import("./worldRuntime.js").catch((error) => {
        worldRuntimePromise = null;

        console.error("[VelocityX] World runtime failed:", error);

        window.dispatchEvent(
            new CustomEvent("vx:world-load-error", {
                detail: { error },
            })
        );

        throw error;
    });

    return worldRuntimePromise;
}

window.addEventListener(
    "vx:load-world",
    () => {
        void loadWorldRuntime();
    }
);

// Existing URL-transition flows may arrive here specifically to build
// the selected gameplay world.
const gameplayTransition = (() => {
    try {
        return JSON.parse(
            sessionStorage.getItem("vx-gameplay-transition-v4") || "null"
        );
    } catch {
        return null;
    }
})();

if (gameplayTransition) {
    console.info(
        "[VelocityX] Internal gameplay transition:",
        gameplayTransition.map
    );

    void loadWorldRuntime();
}

// Normal initial VelocityX startup intentionally does NOT load a map.