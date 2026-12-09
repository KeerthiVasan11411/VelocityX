import * as T from "three";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const mix = (a, b, f) =>
    a.map((v, i) => v + (b[i] - v) * f);

const syncQuatA = new T.Quaternion();
const syncQuatB = new T.Quaternion();
const syncYawQuat = new T.Quaternion();
const motionDelta = new T.Quaternion();
const motionAxis = new T.Vector3();
const motionAcceleration = new T.Vector3();
const syncVecA = new T.Vector3();
const syncVecB = new T.Vector3();

// VX_MULTIPLAYER_NETCODE_V4_STAGE1

function snapshotInterval(current, previous) {

    if (
        Number.isFinite(current.captured) &&
        Number.isFinite(previous.captured)
    ) {
        const interval =
            current.captured - previous.captured;

        if (interval > 0 && interval <= 750) {
            return interval;
        }
    }

    return clamp(
        current.sent - previous.sent,
        1,
        750
    );
}

export function receiveSnapshot(p, d, now) {
    if (p.generation !== undefined && d.generation !== p.generation) {
        p.buffer.length = 0;
        p.playback = undefined;
        p.lastPlaybackTime = undefined;
        p.renderPosition = null;
        p.renderRotation = null;
        p.lastTarget = null;
        p.motion = null;
    }
    p.generation = d.generation;
    const previous = p.buffer.at(-1);

    if (p.lastSeq >= 0) {
        p.missing = (p.missing || 0) +
            Math.max(0, d.seq - p.lastSeq - 1);
    }

    p.count = (p.count || 0) + 1;

    if (previous) {
        const arrivalGap = now - p.received;
        const serverGap = snapshotInterval(d, previous.d);

        const sequenceGap = Math.max(
            1,
            d.seq - previous.d.seq
        );

        const packetInterval = clamp(
            serverGap / sequenceGap,
            8,
            100
        );

        p.sourceInterval = p.sourceInterval === undefined
            ? packetInterval
            : p.sourceInterval +
                0.05 * (packetInterval - p.sourceInterval);

        const variation = Math.abs(arrivalGap - serverGap);

        p.jitter += 0.1 * (variation - p.jitter);

        const desiredDelay = clamp(
            Math.max(
                50,
                (p.sourceInterval || 16.67) * 3
            ) + p.jitter * 3,
            50,
            250
        );

        const gain =
            desiredDelay > p.delay ? 0.12 : 0.015;

        p.delay += gain * (desiredDelay - p.delay);

        const distance = Math.hypot(
            ...d.p.map((v, i) => v - previous.d.p[i])
        );

        const expected = Math.max(
            Math.hypot(...d.v),
            Math.hypot(...previous.d.v)
        ) * serverGap / 1000;

        if (arrivalGap > 750 ||
            distance > Math.max(12, expected + 5)) {

            p.buffer.length = 0;
            p.playback = undefined;
            p.renderPosition = null;
            p.lastTarget = null;
            p.motion = null;
        }
    }

    const last = p.buffer.at(-1);

    let t = now;

    if (last) {

        const interval = snapshotInterval(d, last.d);

        const predicted = last.t + interval;

        const drift = now - predicted;

        // Resync immediately after a stall instead of trapping playback in HOLD.
        if (Math.abs(drift) > 150) {
            t = Math.max(last.t + 1, now);
        } else {
            const correction = clamp(
                drift * 0.025,
                -0.5,
                0.5
            );

            t = Math.max(
                last.t + 1,
                predicted + correction
            );
        }
    }

    // Estimate motion from source timestamps, not packet arrival times.
    if (last) {
        const seconds = snapshotInterval(d, last.d) / 1000;
        if (seconds >= 0.008 && seconds <= 0.15) {
            motionAcceleration.fromArray(d.v)
                .sub(syncVecB.fromArray(last.d.v))
                .multiplyScalar(1 / seconds).clampLength(0, 18);
            motionDelta.fromArray(d.q).normalize().multiply(
                syncQuatB.fromArray(last.d.q).normalize().invert()
            ).normalize();
            if (motionDelta.w < 0) motionDelta.set(-motionDelta.x, -motionDelta.y, -motionDelta.z, -motionDelta.w);
            const sine = Math.hypot(motionDelta.x, motionDelta.y, motionDelta.z);
            const angular = sine > 1e-6
                ? motionAxis.set(motionDelta.x, motionDelta.y, motionDelta.z)
                    .multiplyScalar(Math.min(3, 2 * Math.atan2(sine, motionDelta.w) / seconds) / sine).toArray()
                : [0, 0, 0];
            const acceleration = motionAcceleration.toArray();
            const gain = 1 - Math.exp(-seconds * 18);
            p.motion = p.motion ? {
                acceleration: mix(p.motion.acceleration, acceleration, gain),
                angular: mix(p.motion.angular, angular, gain)
            } : { acceleration, angular };
        } else p.motion = null;
    } else p.motion = null;
    p.buffer.push({ t, d });
    // Bounded received-state history, separate from the playback queue.
    if (!p.history || p.history.at(-1)?.d.generation !== d.generation || !last) p.history = [];
    p.history.push({ t, d });
    while (p.history.length > 128 || t - p.history[0].t > 2000) p.history.shift();

    if (p.buffer.length > 32) {
        p.buffer.shift();
    }

    if (p.received !== undefined) {
        const gap = Math.max(1, now - p.received);

        p.interval = p.interval
            ? p.interval * 0.85 + gap * 0.15
            : gap;

        p.hz = 1000 / p.interval;
    }

    p.lastSeq = d.seq;
    p.state = d;
    p.received = now;
    p.seen = true;
}

function hermite(a, b, va, vb, f, seconds) {
    const f2 = f * f;
    const f3 = f2 * f;

    return a.map((value, i) => {
        const result =
            (2 * f3 - 3 * f2 + 1) * value +
            (f3 - 2 * f2 + f) * va[i] * seconds +
            (-2 * f3 + 3 * f2) * b[i] +
            (f3 - f2) * vb[i] * seconds;

        const margin = Math.abs(b[i] - value) * 0.15 + 0.1;

        return clamp(
            result,
            Math.min(value, b[i]) - margin,
            Math.max(value, b[i]) + margin
        );
    });
}

export function sampleSnapshot(p, now, dt) {
    const b = p.buffer;

    if (!b.length) return null;

    const desired = now - p.delay;

    if (
        p.playback === undefined ||
        p.lastPlaybackTime === undefined ||
        now - p.lastPlaybackTime > 750
    ) {
        p.playback = desired;
    } else {

        const advance = Math.max(
            0,
            now - p.lastPlaybackTime
        );

        const error =
            desired - (p.playback + advance);

        const rate = clamp(
            1 + error / 450,
            0.94,
            1.06
        );

        p.playback += advance * rate;
    }

    p.lastPlaybackTime = now;

    const target = p.playback;
    p.sampleTime = target;

    while (b.length > 2 && b[1].t <= target) {
        b.shift();
    }

    const a = b[0];
    const z = b[1];

    if (target <= a.t) {
        p.mode = "BUFFER";
        return a.d;
    }

    if (z && target <= z.t) {
        p.mode = "INTERP";

        const duration = Math.max(1, z.t - a.t);
        const f = clamp((target - a.t) / duration, 0, 1);

        const q = syncQuatA
            .fromArray(a.d.q)
            .slerp(
                syncQuatB.fromArray(z.d.q),
                f
            )
            .normalize()
            .toArray();

        return {
            ...(f < 0.5 ? a.d : z.d),

            p: hermite(
                a.d.p,
                z.d.p,
                a.d.v,
                z.d.v,
                f,
                duration / 1000
            ),

            q,
            v: mix(a.d.v, z.d.v, f),
            spin: mix(a.d.spin, z.d.spin, f),

            steer:
                a.d.steer +
                (z.d.steer - a.d.steer) * f
        };
    }

    const last = b.at(-1);

    const raw = Math.max(0, (target - last.t) / 1000);
    const t = Math.min(0.3, raw);

    // Full prediction for 100 ms, then gradual slowdown.
    const extra = Math.max(0, t - 0.1);

    const travel =
        Math.min(t, 0.1) +
        extra -
        extra * extra / 0.4;

    const velocityScale = clamp(1 - extra / 0.2, 0, 1);

    p.mode = raw > 0.3 ? "HOLD" : "PREDICT";

    const acceleration = Math.hypot(...last.d.v) > 0.1 ? (p.motion?.acceleration || [0, 0, 0]) : [0, 0, 0];
    const angular = p.motion?.angular || [0, 0, 0];
    // Bound prediction and prevent braking from reversing the car.
    const v = last.d.v;
    const speed = Math.hypot(...v);
    const along = speed > 0.1 ? acceleration.reduce((sum, x, i) => sum + x * v[i], 0) / speed : 0;
    const horizon = along < -0.1 ? Math.min(travel, speed / -along) : travel;
    const axis = motionAxis.fromArray(angular);
    const rate = axis.length();
    const predictedQ = syncQuatA.fromArray(last.d.q).normalize();
    if (rate > 1e-6) predictedQ.premultiply(
        motionDelta.setFromAxisAngle(axis.multiplyScalar(1 / rate), rate * travel)
    ).normalize();
    return {
        ...last.d,
        p: last.d.p.map((x, i) => x + v[i] * horizon + 0.5 * acceleration[i] * horizon * horizon),
        q: predictedQ.toArray(),
        v: v.map((x, i) => (x + acceleration[i] * horizon) * velocityScale)
    };
}

// VX_NETCODE_V4_STAGE3: remote trajectory reconciliation, not local rollback.
export function reconcilePose(p, pose, dt) {
    const target = syncVecA.fromArray(pose.p);
    const rotation = syncYawQuat.fromArray(pose.q).normalize();
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    const reset = !p.renderPosition || !p.lastTarget || !p.correction ||
        p.renderPosition.distanceTo(target) > 15;
    if (reset) {
        p.renderPosition = target.clone();
        p.renderRotation = rotation.clone();
        p.correction = new T.Vector3();
        p.rotationCorrection = new T.Quaternion();
    } else {
        const revised = p.lastRenderedSeq !== p.lastSeq &&
            (p.lastMode === "PREDICT" || p.lastMode === "HOLD" || p.lastMode === "BUFFER");
        if (revised) {
            const advance = clamp((p.sampleTime - p.lastSampleTime) / 1000, 0, 0.1);
            p.correction.copy(p.renderPosition).addScaledVector(
                syncVecB.fromArray(p.lastSampleVelocity), advance
            ).sub(target).clampLength(0, 5);
            p.rotationCorrection.copy(p.renderRotation).multiply(
                syncQuatB.copy(rotation).invert()
            ).normalize();
        }
        const rate = clamp(10 + p.correction.length() * 3, 10, 25);
        p.correction.multiplyScalar(Math.exp(-rate * step));
        p.rotationCorrection.slerp(syncQuatB.identity(), 1 - Math.exp(-18 * step));
        p.renderPosition.copy(target).add(p.correction);
        p.renderRotation.copy(p.rotationCorrection).multiply(rotation).normalize();
    }
    p.lastTarget = target.clone();
    p.lastRenderedSeq = p.lastSeq;
    p.lastMode = p.mode;
    p.lastSampleTime = p.sampleTime;
    p.lastSampleVelocity = pose.v;
    return { ...pose, p: p.renderPosition.toArray(), q: p.renderRotation.toArray() };
}
