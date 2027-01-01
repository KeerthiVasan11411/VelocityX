// Garage lobby music for single-player VelocityX.
// Plays while the Garage is open, fades out when a drive starts or the tab hides.
const SRC = "/assets/audio/lobby/lobby-cinematic.ogg";
const VOLUME = 0.45;
const FADE_MS = 700;

export function installLobbyMusic() {
    const track = new Audio(SRC);
    track.id = "vx-lobby-music";
    track.loop = true;
    track.preload = "auto";
    track.volume = 0;
    document.body.append(track);

    const garage = () => document.getElementById("vx-garage");
    const loader = () => document.getElementById("vx-loading");
    let fadeFrame = 0;

    const garageOpen = () => {
        const g = garage();
        const l = loader();
        return !!g && !g.hidden && (!l || l.hidden) && !document.hidden;
    };

    function fadeTo(target) {
        cancelAnimationFrame(fadeFrame);
        const start = track.volume;
        const t0 = performance.now();
        const step = (now) => {
            const k = Math.max(0, Math.min(1, (now - t0) / FADE_MS));
            track.volume = start + (target - start) * k;
            if (k < 1) {
                fadeFrame = requestAnimationFrame(step);
            } else if (target === 0) {
                track.pause();
            }
        };
        fadeFrame = requestAnimationFrame(step);
    }

    function sync() {
        if (garageOpen()) {
            // Browsers block autoplay until the first user gesture; retried on input.
            if (track.paused) track.play().catch(() => {});
            fadeTo(VOLUME);
        } else if (document.hidden) {
            // Hidden tabs do not run animation frames, so stop immediately.
            cancelAnimationFrame(fadeFrame);
            track.pause();
        } else {
            fadeTo(0);
        }
    }

    for (const type of ["pointerdown", "keydown", "touchend"]) {
        window.addEventListener(type, sync, { capture: true, passive: true });
    }
    document.addEventListener("visibilitychange", sync);
    new MutationObserver(sync).observe(garage(), { attributes: true, attributeFilter: ["hidden"] });
    if (loader()) new MutationObserver(sync).observe(loader(), { attributes: true, attributeFilter: ["hidden"] });
    sync();
}
