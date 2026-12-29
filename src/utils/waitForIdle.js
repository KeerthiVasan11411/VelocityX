export function waitForIdle(timeout, fallbackDelay) {
    return new Promise((resolve) => {
        if ("requestIdleCallback" in window) {
            window.requestIdleCallback(resolve, { timeout });
            return;
        }

        setTimeout(resolve, fallbackDelay);
    });
}
