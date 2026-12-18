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