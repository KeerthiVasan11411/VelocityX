export function installFullscreenController(fullscreenButton) {
    if (!fullscreenButton) {
        throw new Error("VelocityX fullscreen button was not found.");
    }

    function updateFullscreenButton() {
        const active = Boolean(document.fullscreenElement);

        fullscreenButton.classList.toggle("is-fullscreen", active);

        fullscreenButton.title = active ? "Exit fullscreen" : "Enter fullscreen";

        fullscreenButton.setAttribute(
            "aria-label",
            active ? "Exit fullscreen" : "Enter fullscreen"
        );
    }

    async function enterFullscreen() {
        if (document.fullscreenElement) return true;

        try {
            await document.documentElement.requestFullscreen();
            return true;
        } catch (error) {
            console.warn("[VelocityX] Browser blocked automatic fullscreen:", error);

            return false;
        }
    }

    fullscreenButton.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();

        try {
            if (document.fullscreenElement) {
                await document.exitFullscreen();
            } else {
                await enterFullscreen();
            }
        } catch (error) {
            console.warn("[VelocityX] Fullscreen toggle failed:", error);
        }

        updateFullscreenButton();
    });

    document.addEventListener("fullscreenchange", updateFullscreenButton);

    updateFullscreenButton();

    // VX_FULLSCREEN_MANUAL_ONLY_V1
    // Garage interaction never forces fullscreen.
    // The fullscreen button remains available to the player.
}