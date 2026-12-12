// VelocityX Audio V4 - Low latency
// Recorded vehicle audio using Web Audio API.

const BASE = "/assets/audio/v3/";

const FILES = {
    idle: "loops/idle.wav",
    petrol: "loops/petrol.wav",
    sports: "loops/sports.wav",
    v8: "loops/v8.wav",
    rev: "loops/rev.wav",
    electric: "loops/electric.wav",
    asphalt: "loops/asphalt.wav",
    offroad: "loops/offroad.wav",
    wind: "loops/wind.wav",
    skid: "loops/skid.wav",
    burnout: "loops/burnout.wav",

    ignition: "engines/ignition.mp3",
    shutdown: "engines/idle-shutdown.mp3",
    shift: "transmission/gear-shifting.mp3",

    brake: "tyres/normal-braking.mp3",
    hardBrake: "tyres/hard-braking.mp3",
    handbrake: "tyres/handbrake.mp3",

    impact: "collisions/minor-impact.mp3"
};

const PROFILES = {
    "executive-sedan": {
        sample: "petrol",
        idle: 750, max: 6500, top: 240,
        pitch: 0.92, gain: 0.75
    },
    "sport-sedan": {
        sample: "sports",
        idle: 850, max: 7400, top: 260,
        pitch: 1.08, gain: 0.88
    },
    "luxury-limousine": {
        sample: "v8",
        idle: 650, max: 5500, top: 220,
        pitch: 0.78, gain: 0.62
    },
    "boxy-off-roader": {
        sample: "petrol",
        idle: 650, max: 4500, top: 180,
        pitch: 0.72, gain: 0.85
    },
    "muscle-coupe": {
        sample: "v8",
        idle: 700, max: 6200, top: 280,
        pitch: 0.90, gain: 1.0
    },
    "retro-city-car": {
        sample: "petrol",
        idle: 900, max: 5200, top: 150,
        pitch: 1.16, gain: 0.62
    },
    "electric-fastback": {
        sample: "electric",
        idle: 0, max: 12000, top: 250,
        pitch: 0.90, gain: 0.65,
        electric: true
    },
    "mid-engine-supercar": {
        sample: "sports",
        idle: 1000, max: 9000, top: 320,
        pitch: 1.24, gain: 1.0
    },
    "rear-engine-sports-coupe": {
        sample: "sports",
        idle: 850, max: 8000, top: 300,
        pitch: 1.12, gain: 0.95
    }
};

const clamp = (x, a = 0, b = 1) =>
    Math.max(a, Math.min(b, x));

const mix = (a, b, t) => a + (b - a) * t;

export function createAudioEngine() {

    let ctx, master, engines, effects;
    let ready = false;
    let loading = false;
    let failed = false;
    let local = null;
    let road, wind, skid, burnout, gravel;
    let lastImpact = 0;
    let lastImpactTime = -Infinity;
    let previousBrake = 0;
    let lastBrakeTime = -Infinity;

    const rawBuffers = new Map();
    const buffers = new Map();
    const sampleOnsets = new Map();

    const assetRequests = new Map(
        Object.entries(FILES).map(([key, path]) => [
            key,
            fetch(BASE + path)
                .then(response => {
                    if (!response.ok) {
                        throw new Error("Missing audio: " + path);
                    }
                    return response.arrayBuffer();
                })
                .catch(() => null)
        ])
    );

    function findOnset(buffer) {

        const channels = Array.from(
            { length: buffer.numberOfChannels },
            (_, i) => buffer.getChannelData(i)
        );

        const limit = Math.min(
            buffer.length,
            Math.floor(buffer.sampleRate * 3)
        );

        let peak = 0;

        for (const channel of channels) {
            for (let i = 0; i < limit; i++) {
                peak = Math.max(peak, Math.abs(channel[i]));
            }
        }

        if (peak < 0.001) return 0;

        const threshold = Math.max(
            0.001,
            peak * 0.015
        );

        for (let i = 0; i < limit; i++) {
            for (const channel of channels) {
                if (Math.abs(channel[i]) >= threshold) {
                    return Math.max(
                        0,
                        i / buffer.sampleRate - 0.008
                    );
                }
            }
        }

        return 0;
    }
    const peers = new Map();
    const oneShots = new Set();

    // Prefetch audio bytes early so unlock() only decodes from memory.
    (async () => {
        const entries = Object.entries(FILES);
        for (let i = 0; i < entries.length; i += 4) {
            await Promise.all(
                entries.slice(i, i + 4).map(async ([key, path]) => {
                    try {
                        const res = await fetch(BASE + path);
                        if (res.ok) rawBuffers.set(key, await res.arrayBuffer());
                    } catch {}
                })
            );
        }
    })();

    const volumes = {
        master: 0.65,
        engine: 0.8,
        effects: 0.65
    };

    try {
        const saved = JSON.parse(
            localStorage.getItem("vx-audio") || "{}"
        );

        for (const key in volumes) {
            if (Number.isFinite(saved[key])) {
                volumes[key] = clamp(saved[key]);
            }
        }
    } catch {}

    function gain(value = 0) {
        const node = ctx.createGain();
        node.gain.value = value;
        return node;
    }

    function smooth(param, value, time = 0.025) {
        if (!Number.isFinite(value)) return;

        param.setTargetAtTime(
            value,
            ctx.currentTime,
            time
        );
    }

    function lowpass(frequency = 16000) {
        const node = ctx.createBiquadFilter();

        node.type = "lowpass";
        node.frequency.value = frequency;
        node.Q.value = 0.5;

        return node;
    }

    async function loadAssets() {
        if (ready || loading) return;
        loading = true;
        try {
            const entries = Object.entries(FILES);

            // Limit concurrent decoding.
            for (let i = 0; i < entries.length; i += 3) {

                await Promise.all(
                    entries.slice(i, i + 3).map(
                        async ([key, path]) => {
                            if (buffers.has(key)) return;
                            let data = rawBuffers.get(key);
                            if (data) {
                                data = data.slice(0);
                            } else {
                                const response = await fetch(BASE + path);

                                if (!response.ok) {
                                    throw new Error(
                                        "Audio asset missing: " + path
                                    );
                                }

                                data = await response.arrayBuffer();
                            }

                            const buffer =
                                await ctx.decodeAudioData(data);

                            buffers.set(key, buffer);
                        }
                    )
                );
            }
            ready = true;
            failed = false;
        } finally {
            loading = false;
        }
    }

    function init() {

        if (ctx) {
            if (!ready && !loading) {
                loadAssets().catch(error => {
                    console.error("VelocityX Audio V3 loading failed", error);
                });
            }
            return;
        }

        try {
            const AC =
                window.AudioContext ||
                window.webkitAudioContext;

            if (!AC) {
                failed = true;
                return;
            }

            ctx = new AC({ latencyHint: "interactive" });

            master = gain(volumes.master);
            engines = gain(volumes.engine);
            effects = gain(volumes.effects);

            const limiter =
                ctx.createDynamicsCompressor();

            limiter.threshold.value = -10;
            limiter.knee.value = 12;
            limiter.ratio.value = 8;
            limiter.attack.value = 0.005;
            limiter.release.value = 0.15;

            engines.connect(master);
            effects.connect(master);

            master.connect(limiter);
            limiter.connect(ctx.destination);

            loadAssets()
                .catch(error => {
                    console.error(
                        "VelocityX Audio V3 loading failed",
                        error
                    );
                });

        } catch (error) {
            failed = true;
            console.error("Audio initialization failed", error);
        }
    }

    function unlock() {
        init();

        if (ctx && ctx.state !== "running") {
            ctx.resume().catch(() => {});
        }
    }

    window.addEventListener(
        "pointerdown", unlock, { passive: true }
    );

    window.addEventListener("keydown", unlock);

    init();

    document.addEventListener("visibilitychange", () => {
        if (!ctx || failed) return;

        smooth(
            master.gain,
            document.hidden ? 0 : volumes.master
        );
    });

    function makeLoop(key, destination) {

        const buffer = buffers.get(key);

        if (!buffer) return null;

        const source = ctx.createBufferSource();
        const volume = gain(0);

        source.buffer = buffer;
        source.loop = true;

        source.connect(volume);
        volume.connect(destination);

        source.start(
            0,
            Math.random() * buffer.duration
        );

        return { source, volume };
    }

    function setLoop(layer, level, rate = 1) {

        if (!layer) return;

        smooth(
            layer.volume.gain,
            clamp(level, 0, 1.5)
        );

        smooth(
            layer.source.playbackRate,
            clamp(rate, 0.4, 2.5),
            0.025
        );
    }

    function stopLoop(layer) {

        if (!layer) return;

        try {
            layer.source.stop();
        } catch {}

        layer.source.disconnect();
        layer.volume.disconnect();
    }

    function play(
        key,
        level = 0.5,
        rate = 1,
        offset = 0,
        duration = null,
        destination = effects
    ) {

        if (!ctx || ctx.state !== "running" || document.hidden) return;

        if (oneShots.size >= 16) {
            const oldest = oneShots.values().next().value;

            if (oldest) {
                oneShots.delete(oldest);
                try { oldest.stop(); } catch {}
            }
        }

        const buffer = buffers.get(key);

        if (!buffer) return;

        if (offset === 0) {
            offset = sampleOnsets.get(key) || 0;
        }

        offset = clamp(
            offset,
            0,
            Math.max(0, buffer.duration - 0.05)
        );

        const source = ctx.createBufferSource();
        const volume = gain(0);

        source.buffer = buffer;
        source.playbackRate.value = rate;

        source.connect(volume);
        volume.connect(destination);

        const now = ctx.currentTime;

        const length = Math.min(
            duration ?? buffer.duration,
            buffer.duration - offset
        );

        const end = now + length / rate;

        volume.gain.setValueAtTime(0, now);

        volume.gain.linearRampToValueAtTime(
            level,
            now + Math.min(0.004, length / rate / 4)
        );

        volume.gain.setTargetAtTime(
            0,
            Math.max(now + 0.025, end - 0.12),
            0.035
        );

        oneShots.add(source);

        source.onended = () => {
            oneShots.delete(source);
            source.disconnect();
            volume.disconnect();
        };

        source.start(now, offset, length);

        return source;
    }

    function stopOneShots() {
        for (const source of oneShots) {
            try {
                source.stop();
            } catch {}
        }
    }

    function makeVoice(id, remote = false) {

        const profile =
            PROFILES[id] ||
            PROFILES["executive-sedan"];

        const filter = lowpass();
        const output = gain(0);
        const pan = ctx.createStereoPanner();

        filter.connect(output);
        output.connect(pan);
        pan.connect(engines);

        return {
            id,
            profile,
            remote,
            filter,
            output,
            pan,

            idle: profile.electric
                ? null
                : makeLoop("idle", filter),

            drive: makeLoop(profile.sample, filter),

            high: profile.electric || remote
                ? null
                : makeLoop("rev", filter),

            rpm: profile.idle,
            gear: 1,
            shiftTimer: 0,
            running: false,
            initialized: false
        };
    }

    function disposeVoice(voice) {

        if (!voice) return;

        stopLoop(voice.idle);
        stopLoop(voice.drive);
        stopLoop(voice.high);

        voice.filter.disconnect();
        voice.output.disconnect();
        voice.pan.disconnect();
    }

    function driveVoice(
        voice,
        state,
        dt,
        attenuation = 1,
        stereo = 0
    ) {

        const p = voice.profile;
        const speed = Math.max(0, Number(state.speed) || 0);
        const load = state.throttle ? 1 : 0;
        const running = !!state.running;

        const ratio = clamp(speed / p.top);

        const gear = p.electric
            ? 1
            : Math.min(
                6,
                Math.floor(ratio * 6) + 1
            );

        const gearFraction = p.electric
            ? ratio
            : clamp(ratio * 6 - (gear - 1));

        let targetRPM;

        if (p.electric) {
            targetRPM = p.max * clamp(
                ratio + load * 0.08
            );
        } else {
            targetRPM = p.idle +
                (p.max - p.idle) *
                clamp(
                    gearFraction * 0.78 +
                    load * 0.20
                );

            if (speed < 3) {
                targetRPM = p.idle +
                    load * (p.max - p.idle) * 0.35;
            }
        }

        if (!running) {
            targetRPM = 0;
        }

        if (
            voice.initialized &&
            running !== voice.running &&
            !voice.remote
        ) {
            if (!p.electric) {
                if (running) {
                    play("ignition", 0.8, p.pitch, 0, 3);
                } else {
                    const b = buffers.get("shutdown");

                    play(
                        "shutdown",
                        0.55,
                        p.pitch,
                        Math.max(0, b.duration - 2.5),
                        2.5
                    );
                }
            }
        }

        if (
            !voice.initialized &&
            running &&
            !voice.remote &&
            !p.electric
        ) {
            play("ignition", 0.8, p.pitch, 0, 3);
        }

        if (
            gear !== voice.gear &&
            voice.running &&
            running &&
            !p.electric
        ) {
            voice.shiftTimer = 0.18;

            if (!voice.remote && speed > 10) {
                play("shift", 0.25, 1, 12, 0.45);
            }
        }

        voice.gear = gear;
        voice.running = running;
        voice.initialized = true;

        voice.shiftTimer = Math.max(
            0,
            voice.shiftTimer - dt
        );

        voice.rpm += (targetRPM - voice.rpm) *
            (1 - Math.exp(-dt * 14));

        const rpmRatio = clamp(
            (voice.rpm - p.idle) /
            Math.max(1, p.max - p.idle)
        );

        const interior = !!state.interior;

        const pitch =
            p.pitch * mix(0.72, 1.85, rpmRatio);

        const shiftGain =
            voice.shiftTimer > 0 ? 0.55 : 1;

        const engineGain = running
            ? attenuation * p.gain * shiftGain
            : 0;

        if (p.electric) {

            setLoop(
                voice.drive,
                clamp(ratio * 0.7 + load * 0.25),
                mix(0.55, 2.1, rpmRatio)
            );

        } else {

            const idleBlend = clamp(
                1 - rpmRatio * 3.5
            );

            const highBlend = voice.high
                ? clamp((rpmRatio - 0.55) / 0.45)
                : 0;

            const driveBlend =
                (1 - idleBlend) * (1 - highBlend * 0.6);

            setLoop(
                voice.idle,
                idleBlend * 0.65,
                p.pitch * mix(0.9, 1.35, rpmRatio)
            );

            setLoop(
                voice.drive,
                driveBlend * mix(0.5, 0.95, load),
                pitch
            );

            setLoop(
                voice.high,
                highBlend * 0.45,
                p.pitch * mix(0.9, 1.45, rpmRatio)
            );
        }

        smooth(
            voice.output.gain,
            engineGain * (interior ? 0.72 : 1)
        );

        smooth(
            voice.filter.frequency,
            interior
                ? mix(1000, 3600, rpmRatio)
                : mix(3500, 12000, rpmRatio)
        );

        smooth(
            voice.pan.pan,
            clamp(stereo, -1, 1)
        );
    }

    function initializeLayers() {

        if (road) return;

        road = makeLoop("asphalt", effects);
        gravel = makeLoop("offroad", effects);
        wind = makeLoop("wind", effects);
        skid = makeLoop("skid", effects);
        burnout = makeLoop("burnout", effects);
    }

    function silence() {

        disposeVoice(local);
        local = null;

        for (const voice of peers.values()) {
            disposeVoice(voice);
        }

        peers.clear();

        for (const layer of [
            road, gravel, wind, skid, burnout
        ]) {
            setLoop(layer, 0);
        }

        stopOneShots();

        previousBrake = 0;
    }

    function update(
        dt,
        state,
        remoteStates = [],
        listener,
        paused = false
    ) {

        if (
            !ctx ||
            !ready ||
            failed ||
            ctx.state !== "running"
        ) return;

        dt = clamp(dt, 0.001, 0.15);

        initializeLayers();

        if (!state) {
            silence();
            return;
        }

        if (paused || document.hidden) {
            smooth(master.gain, 0, 0.04);
            stopOneShots();
            return;
        }

        smooth(master.gain, volumes.master, 0.04);

        if (!local || local.id !== state.id) {
            disposeVoice(local);
            local = makeVoice(state.id);
            previousBrake = 0;
        }

        driveVoice(local, state, dt);

        const speed = Math.max(
            0, Number(state.speed) || 0
        );

        const brake = clamp(state.brake || 0);
        const slip = clamp(state.slip || 0);
        const cabin = state.interior ? 0.5 : 1;
        const grounded = !!state.grounded;

        const offroad =
            state.surface === "gravel" ||
            state.surface === "dirt" ||
            state.surface === "grass" ||
            state.surface === "offroad";

        const moving = clamp(speed / 160);

        setLoop(
            road,
            grounded && !offroad
                ? moving * 0.25 * cabin
                : 0,
            mix(0.65, 1.55, moving)
        );

        setLoop(
            gravel,
            grounded && offroad
                ? moving * 0.42 * cabin
                : 0,
            mix(0.7, 1.4, moving)
        );

        setLoop(
            wind,
            Math.pow(clamp(speed / 240), 1.8) *
                0.45 * cabin,
            mix(0.75, 1.4, moving)
        );

        setLoop(
            skid,
            grounded
                ? Math.max(
                    slip * 0.55,
                    brake > 0.1 ? brake * 0.20 : 0
                ) * clamp(speed / 25) * cabin
                : 0,
            mix(0.8, 1.2, slip)
        );

        const spinning =
            grounded &&
            state.running &&
            state.throttle &&
            speed < 25 &&
            slip > 0.65;

        setLoop(
            burnout,
            spinning ? slip * 0.45 * cabin : 0
        );

        const now = performance.now();

        // VX_AUDIO_V4_BRAKING

        const brakingNow =
            state.running &&
            speed > 3 &&
            brake > 0.1;

        const brakeStarted =
            previousBrake <= 0.1 ||
            brake > previousBrake + 0.2;

        if (
            brakingNow &&
            (
                brakeStarted &&
                now - lastBrakeTime > 90 ||
                now - lastBrakeTime > 850
            )
        ) {

            const key =
                brake >= 0.9
                    ? "handbrake"
                    : speed > 70
                        ? "hardBrake"
                        : "brake";

            const level =
                key === "handbrake"
                    ? 0.95
                    : key === "hardBrake"
                        ? 0.9
                        : 0.8;

            const source = play(
                key,
                level * (state.interior ? 0.8 : 1),
                1,
                0,
                0.8
            );

            if (source) {
                lastBrakeTime = now;
            }
        }

        previousBrake = brakingNow ? brake : 0;

        const hit = state.impact;

        if (
            hit &&
            hit.serial !== lastImpact &&
            now - hit.time < 250
        ) {

            lastImpact = hit.serial;

            if (now - lastImpactTime > 90) {

                const strength = clamp(
                    hit.strength / 7,
                    0.2,
                    1
                );

                // Immediate collision audio.
                play(
                    "impact",
                    mix(0.35, 1.15, strength),
                    mix(1.15, 0.9, strength)
                );

                lastImpactTime = now;
            }
        }

        const seen = new Set();

        for (const remote of remoteStates) {

            if (!listener || !remote.position) continue;

            const delta = remote.position.map(
                (x, i) => x - listener.position[i]
            );

            const distance = Math.hypot(...delta);

            if (distance > 110) continue;

            seen.add(remote.key);

            let voice = peers.get(remote.key);

            if (!voice || voice.id !== remote.id) {
                disposeVoice(voice);

                voice = makeVoice(remote.id, true);

                peers.set(remote.key, voice);
            }

            const attenuation =
                1 / (1 + Math.pow(distance / 9, 2));

            const pan = distance > 0
                ? delta.reduce(
                    (sum, x, i) =>
                        sum + x * listener.right[i],
                    0
                ) / distance
                : 0;

            driveVoice(
                voice,
                remote,
                dt,
                attenuation,
                pan
            );
        }

        for (const [key, voice] of peers) {
            if (!seen.has(key)) {
                disposeVoice(voice);
                peers.delete(key);
            }
        }
    }

    function setVolume(key, value) {

        if (!(key in volumes)) return;

        volumes[key] = clamp(Number(value) || 0);

        try {
            localStorage.setItem(
                "vx-audio",
                JSON.stringify(volumes)
            );
        } catch {}

        if (!ctx || failed) return;

        const node = {
            master,
            engine: engines,
            effects
        }[key];

        smooth(
            node.gain,
            key === "master" && document.hidden
                ? 0
                : volumes[key]
        );
    }

    return {
        update,
        volumes,
        setVolume
    };
}
