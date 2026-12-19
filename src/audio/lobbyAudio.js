// Original VelocityX lobby soundtrack and UI audio.
export function installLobbyAudio(panel, socket) {
    let ctx,
        bus,
        music,
        buffer,
        source,
        loading = false,
        started = false,
        room = null,
        lastHover = 0,
        suspendTimer = 0;
    const settings = { music: 0.45, ui: 0.65, mute: false };
    try {
        const s = JSON.parse(localStorage.getItem("vx-lobby-audio") || "{}");
        for (const k of ["music", "ui"])
            if (Number.isFinite(s[k])) settings[k] = Math.max(0, Math.min(1, s[k]));
        settings.mute = s.mute === true;
    } catch {}
    const visible = () =>
        !panel.hidden &&
        !document.hidden &&
        !document.getElementById("vx-loading")?.matches(":not([hidden])") &&
        document.getElementById("vx-final-results")?.hidden !== false;
    function sync() {
        clearTimeout(suspendTimer);
        if (!ctx) return;
        const active = visible() && !settings.mute;
        if (active && ctx.state === "suspended") ctx.resume().catch(() => {});
        music.gain.setTargetAtTime(
            visible() && !settings.mute ? settings.music * 0.65 : 0,
            ctx.currentTime,
            0.12
        );
        bus.gain.setTargetAtTime(
            document.hidden || settings.mute ? 0 : settings.ui,
            ctx.currentTime,
            0.04
        );
        if (!visible()) {
            suspendTimer = setTimeout(() => {
                if (!visible() && ctx && ctx.state === "running") ctx.suspend().catch(() => {});
            }, 260);
        }
    }
    function tone(hz, d = 0.12, amp = 0.08, delay = 0, end = hz) {
        if (!ctx || ctx.state !== "running" || settings.mute || document.hidden) return;
        const o = ctx.createOscillator(),
            g = ctx.createGain(),
            t = ctx.currentTime + delay;
        o.type = "triangle";
        o.frequency.setValueAtTime(hz, t);
        o.frequency.exponentialRampToValueAtTime(end, t + d);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(amp, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(g);
        g.connect(bus);
        o.start(t);
        o.stop(t + d);
        o.onended = () => {
            o.disconnect();
            g.disconnect();
        };
    }
    function cue(kind) {
        if (kind === "join") {
            tone(440);
            tone(660, 0.18, 0.08, 0.1);
        } else if (kind === "leave") {
            tone(440);
            tone(294, 0.18, 0.07, 0.1);
        } else if (kind === "confirm") {
            tone(523);
            tone(784, 0.22, 0.09, 0.09);
        } else if (kind === "select") {
            tone(240, 0.12, 0.07, 0, 110);
        } else tone(900, 0.055, 0.035, 0, 550);
    }
    async function unlock() {
        if (ctx && ctx.state === "running" && started && source) return;
        if (!visible() && !ctx) return;
        try {
            if (!ctx) {
                const AC = window.AudioContext || window.webkitAudioContext;
                if (!AC) return;
                ctx = new AC({ latencyHint: "interactive" });
                bus = ctx.createGain();
                music = ctx.createGain();
                music.gain.value = 0;
                bus.connect(ctx.destination);
                music.connect(ctx.destination);
            }
            if (ctx.state !== "running") await ctx.resume();
            if (ctx.state !== "running") return;
            sync();
            if (!started) {
                started = true;
                tone(110, 0.65, 0.1, 0, 165);
                tone(330, 0.55, 0.06, 0.12);
                tone(660, 0.5, 0.045, 0.26);
            }
            if (!source && !loading) {
                loading = true;
                try {
                    const r = await fetch("/assets/audio/lobby/lobby-cinematic.ogg");
                    if (!r.ok) throw Error("Lobby soundtrack missing");
                    buffer = await ctx.decodeAudioData(await r.arrayBuffer());
                    source = ctx.createBufferSource();
                    source.buffer = buffer;
                    source.loop = true;
                    source.connect(music);
                    source.start();
                    sync();
                } finally {
                    loading = false;
                }
            }
        } catch (e) {
            
        }
    }
    for (const event of ["pointerdown", "pointerup", "touchend", "click", "keydown"])
        window.addEventListener(event, unlock, { capture: true, passive: true });
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden) unlock();
    });
    document.addEventListener("visibilitychange", sync);
    const observer = new MutationObserver(sync);
    observer.observe(panel, { attributes: true, attributeFilter: ["hidden"] });
    const loader = document.getElementById("vx-loading");
    if (loader) observer.observe(loader, { attributes: true, attributeFilter: ["hidden"] });
    panel.addEventListener("pointerover", (e) => {
        const b = e.target.closest?.("button");
        if (!b || b.disabled || b.contains(e.relatedTarget) || performance.now() - lastHover < 100)
            return;
        lastHover = performance.now();
        tone(1100, 0.045, 0.018);
    });
    panel.addEventListener(
        "click",
        (e) => {
            const b = e.target.closest?.("button");
            if (!b || b.disabled) return;
            cue(
                b.matches("[data-prev],[data-next]")
                    ? "select"
                    : b.matches("[data-confirm]")
                      ? "confirm"
                      : "click"
            );
        },
        true
    );
    socket.on("room:update", (d) => {
        if (!d.players?.some((p) => p.id === socket.id)) return;
        if (!panel.hidden) {
            if (!room || room.code !== d.code) cue("join");
            else if (d.players.length > room.players.length) cue("join");
            else if (d.players.length < room.players.length) cue("leave");
            else if (
                d.players.some((p) => p.ready !== room.players.find((q) => q.id === p.id)?.ready)
            )
                cue("confirm");
        }
        room = d;
    });
    socket.on("disconnect", () => {
        room = null;
    });
    panel.querySelector("#vx-leave")?.addEventListener("click", () => {
        room = null;
        cue("leave");
    });
    window.addEventListener("vx:countdown-audio", (e) => {
        if (e.detail === 0) {
            tone(880, 0.35, 0.16);
            tone(1320, 0.25, 0.08, 0.04);
        } else tone(440, 0.16, 0.12);
    });
    const controls = document.createElement("details");
    controls.id = "vx-lobby-audio";
    controls.innerHTML =
        '<summary aria-label="Lobby audio settings"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3z"/><path d="M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/></svg><span>Audio</span></summary><div><label>Music <input type="range" min="0" max="100" data-volume="music"></label><label>Interface <input type="range" min="0" max="100" data-volume="ui"></label><label><input type="checkbox" data-mute> Mute lobby audio</label></div>';
    const css = document.createElement("style");
    css.textContent = `#vx-lobby-audio{position:relative;flex:none;z-index:30;color:white;font-size:12px}#vx-lobby-audio summary{display:flex;align-items:center;justify-content:center;gap:7px;list-style:none;cursor:pointer;height:34px;padding:0 12px;border:1px solid #ffffff35;border-radius:5px;background:#202832}#vx-lobby-audio summary::-webkit-details-marker{display:none}#vx-lobby-audio summary:hover{border-color:#ff713a}#vx-lobby-audio>div{position:absolute;right:0;top:calc(100% + 8px);width:220px;max-width:75vw;background:#101820;border:1px solid #ffffff40;border-radius:6px;padding:12px;box-shadow:0 8px 24px #0008}#vx-lobby-audio label{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:8px 0}#vx-lobby-audio input[type=range]{width:105px;padding:0;accent-color:#ff713a}#vx-lobby-audio input[type=checkbox]{width:auto} @media(max-width:480px){#vx-lobby-audio summary span{display:none}#vx-lobby-audio summary{padding:0 8px}}`;
    document.head.append(css);
    panel.querySelector("#vx-connection").after(controls);
    document.addEventListener("pointerdown", (e) => {
        if (!controls.contains(e.target)) controls.open = false;
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") controls.open = false;
    });
    for (const input of controls.querySelectorAll("[data-volume]")) {
        input.value = settings[input.dataset.volume] * 100;
        input.addEventListener("input", () => {
            settings[input.dataset.volume] = Number(input.value) / 100;
            save();
        });
    }
    const mute = controls.querySelector("[data-mute]");
    mute.checked = settings.mute;
    mute.onchange = () => {
        settings.mute = mute.checked;
        save();
    };
    function save() {
        try {
            localStorage.setItem("vx-lobby-audio", JSON.stringify(settings));
        } catch {}
        sync();
    }
    unlock();
}
