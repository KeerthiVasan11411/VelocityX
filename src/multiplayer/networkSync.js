import * as T from "three";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const mix = (a, b, f) =>
    a.map((v, i) => v + (b[i] - v) * f);

// VX_MULTIPLAYER_SMOOTHNESS_V3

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
            150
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
        }
    }

    const last = p.buffer.at(-1);

    let t = now;

    if (last) {

        const interval = snapshotInterval(d, last.d);

        const predicted = last.t + interval;

        // Correct clock drift gradually without
        // compressing snapshots into arrival bursts.

        const correction = clamp(
            (now - predicted) * 0.015,
            -0.35,
            0.35
        );

        t = Math.max(
            last.t + 1,
            predicted + correction
        );
    }

    p.buffer.push({ t, d });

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
            1 + error / 500,
            0.94,
            1.06
        );

        p.playback += advance * rate;
    }

    p.lastPlaybackTime = now;

    const target = p.playback;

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

        const q = new T.Quaternion()
            .fromArray(a.d.q)
            .slerp(
                new T.Quaternion().fromArray(z.d.q),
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

    return {
        ...last.d,

        p: last.d.p.map(
            (v, i) => v + last.d.v[i] * travel
        ),

        v: last.d.v.map(v => v * velocityScale)
    };
}

export function reconcilePose(p, pose, dt) {
    const target = new T.Vector3().fromArray(pose.p);

    const rotation = new T.Quaternion()
        .fromArray(pose.q)
        .normalize();

    if (p.mode === "INTERP") {

        // Normal interpolation already provides
        // a continuous position and rotation.
        // Only decay residual prediction error.

        if (!p.renderPosition || !p.lastTarget) {

            p.renderPosition = target.clone();
            p.renderRotation = rotation.clone();
            p.lastTarget = target.clone();

        } else {

            const offset = p.renderPosition
                .clone()
                .sub(p.lastTarget);

            if (offset.length() > 12 ||
                p.renderPosition.distanceTo(target) > 15) {

                p.renderPosition.copy(target);

            } else {

                offset.multiplyScalar(
                    Math.exp(-12 * Math.max(0, dt))
                );

                p.renderPosition
                    .copy(target)
                    .add(offset);
            }

            p.renderRotation.slerp(
                rotation,
                1 - Math.exp(-45 * Math.max(0, dt))
            );

            p.lastTarget.copy(target);
        }

        return {
            ...pose,
            p: p.renderPosition.toArray(),
            q: p.renderRotation.toArray()
        };
    }

    if (!p.renderPosition) {
        p.renderPosition = target.clone();
        p.renderRotation = rotation.clone();
        p.lastTarget = target.clone();
    } else {
        const displacement = target.clone().sub(p.lastTarget);

        const expected = Math.hypot(...pose.v) * dt;

        if (p.renderPosition.distanceTo(target) > 15) {
            p.renderPosition.copy(target);
            p.renderRotation.copy(rotation);
        } else {
            displacement.clampLength(
                0,
                Math.max(0.1, expected + 0.15)
            );

            p.renderPosition.add(displacement);

            const error = p.renderPosition.distanceTo(target);

            const gain = 1 - Math.exp(
                -clamp(18 + error * 3, 18, 40) * dt
            );

            p.renderPosition.lerp(target, gain);

            p.renderRotation.slerp(
                rotation,
                1 - Math.exp(-35 * dt)
            );
        }

        p.lastTarget.copy(target);
    }

    return {
        ...pose,
        p: p.renderPosition.toArray(),
        q: p.renderRotation.toArray()
    };
}