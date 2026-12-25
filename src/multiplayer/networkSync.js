import * as T from "three";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const percentile = (values, q) => {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const index = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q));
    return sorted[index];
};

const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);

const syncQuatA = new T.Quaternion();
const syncQuatB = new T.Quaternion();
const motionDelta = new T.Quaternion();
const motionAxis = new T.Vector3();
const motionAcceleration = new T.Vector3();
const motionPreviousVelocity = new T.Vector3();
const reconcileTarget = new T.Vector3();
const reconcileRotation = new T.Quaternion();
const reconcileInverse = new T.Quaternion();
const identityQuat = new T.Quaternion();

function snapshotInterval(current, previous) {
    if (Number.isFinite(current.captured) && Number.isFinite(previous.captured)) {
        const interval = current.captured - previous.captured;
        if (interval > 0 && interval <= 750) return interval;
    }
    if (Number.isFinite(current.sent) && Number.isFinite(previous.sent)) {
        const sentInterval = current.sent - previous.sent;
        if (sentInterval > 0) return clamp(sentInterval, 1, 750);
    }
    return 1000 / 30;
}

function resetPlayback(p, resetNetworkMetrics = false) {
    p.buffer.length = 0;
    p.renderPosition = null;
    p.renderRotation = null;
    p.correction = null;
    p.rotationCorrection = null;
    p.lastRenderedSeq = undefined;
    p.lastMode = undefined;
    p.sampleTime = undefined;
    p.motion = null;

    if (resetNetworkMetrics) {
        p.sourceInterval = undefined;
        p.jitter = 0;
        p.jitterWindow = [];
        p.missing = 0;
        p.count = 0;
        p.lossRatio = 0;
        p.hz = undefined;
        p.interval = undefined;
        p.delay = 30;
    }
}

function updateNetworkMetrics(p, d, previous, now) {
    const arrivalGap = Math.max(1, now - p.received);
    const sourceGap = snapshotInterval(d, previous.d);
    const sequenceGap = Math.max(1, d.seq - previous.d.seq);
    const packetInterval = clamp(sourceGap / sequenceGap, 8, 100);

    p.sourceInterval =
        p.sourceInterval === undefined
            ? packetInterval
            : p.sourceInterval + 0.06 * (packetInterval - p.sourceInterval);

    const variation = Math.abs(arrivalGap - sourceGap);
    p.jitter += 0.1 * (variation - p.jitter);

    p.jitterWindow ??= [];
    p.jitterWindow.push(variation);
    if (p.jitterWindow.length > 90) p.jitterWindow.shift();

    const burstJitter = percentile(p.jitterWindow, 0.95);
    const sourceInterval = p.sourceInterval || 16.67;
    const networkRtt = Number.isFinite(p.networkRtt) ? p.networkRtt : 0;

    // Use recent loss pressure for buffer sizing rather than lifetime totals.
    // A short startup/Wi-Fi burst must not keep the interpolation delay high
    // for the remainder of the race.
    const instantLoss = Math.max(0, sequenceGap - 1) / sequenceGap;
    const previousLoss = Number.isFinite(p.lossRatio) ? p.lossRatio : 0;
    const lossGain = instantLoss > previousLoss ? 0.25 : 0.03;
    p.lossRatio = previousLoss + lossGain * (instantLoss - previousLoss);

    const baseDelay = Math.max(24, sourceInterval * 1.25);
    const jitterReserve = Math.max(p.jitter * 1.15, burstJitter * 0.8);
    const rttReserve = clamp((networkRtt - 40) * 0.1, 0, 20);
    const lossReserve = clamp(p.lossRatio * 180, 0, 18);
    const desiredDelay = clamp(
        baseDelay + jitterReserve + rttReserve + lossReserve,
        24,
        100
    );

    p.delay = Number.isFinite(p.delay) ? p.delay : 30;
    const gain = desiredDelay > p.delay ? 0.22 : 0.035;
    p.delay += gain * (desiredDelay - p.delay);

    return { arrivalGap, sourceGap };
}

function updateMotionEstimate(p, d, previous) {
    if (!previous) {
        p.motion = null;
        return;
    }

    const seconds = snapshotInterval(d, previous.d) / 1000;
    if (seconds < 0.008 || seconds > 0.15) {
        p.motion = null;
        return;
    }

    motionAcceleration
        .fromArray(d.v)
        .sub(motionPreviousVelocity.fromArray(previous.d.v))
        .multiplyScalar(1 / seconds)
        .clampLength(0, 14);

    motionDelta
        .fromArray(d.q)
        .normalize()
        .multiply(syncQuatB.fromArray(previous.d.q).normalize().invert())
        .normalize();

    if (motionDelta.w < 0) {
        motionDelta.set(-motionDelta.x, -motionDelta.y, -motionDelta.z, -motionDelta.w);
    }

    const sine = Math.hypot(motionDelta.x, motionDelta.y, motionDelta.z);
    const angular =
        sine > 1e-6
            ? motionAxis
                  .set(motionDelta.x, motionDelta.y, motionDelta.z)
                  .multiplyScalar(
                      Math.min(3, (2 * Math.atan2(sine, motionDelta.w)) / seconds) / sine
                  )
                  .toArray()
            : [0, 0, 0];

    const acceleration = motionAcceleration.toArray();
    const gain = 1 - Math.exp(-seconds * 14);

    p.motion = p.motion
        ? {
              acceleration: mix(p.motion.acceleration, acceleration, gain),
              angular: mix(p.motion.angular, angular, gain),
          }
        : { acceleration, angular };
}

export function receiveSnapshot(p, d, now, timelineTime) {
    const generationChanged = p.generation !== undefined && d.generation !== p.generation;

    if (generationChanged) resetPlayback(p, true);

    p.generation = d.generation;

    if (p.lastSeq >= 0) {
        p.missing = (p.missing || 0) + Math.max(0, d.seq - p.lastSeq - 1);
    }
    p.count = (p.count || 0) + 1;

    let previous = p.buffer.at(-1);

    if (previous) {
        const { arrivalGap, sourceGap } = updateNetworkMetrics(p, d, previous, now);
        const distance = Math.hypot(...d.p.map((v, i) => v - previous.d.p[i]));
        const expected =
            (Math.max(Math.hypot(...d.v), Math.hypot(...previous.d.v)) * sourceGap) / 1000;

        if (arrivalGap > 750 || distance > Math.max(12, expected + 5)) {
            resetPlayback(p, false);
            previous = undefined;
        }
    }

    updateMotionEstimate(p, d, previous);

    let t = now;
    if (Number.isFinite(timelineTime)) {
        p.authoritativeTimeline = true;
        const age = clamp(now - timelineTime, 0, 500);
        p.transit = p.transit === undefined ? age : p.transit + 0.08 * (age - p.transit);
        t = previous ? Math.max(previous.t + 1, timelineTime) : timelineTime;
    } else if (previous) {
        const predicted = previous.t + snapshotInterval(d, previous.d);
        const drift = now - predicted;

        if (Math.abs(drift) <= 180) {
            const correction = clamp(drift * 0.02, -0.35, 0.35);
            t = Math.max(previous.t + 1, predicted + correction);
        }
    }

    p.buffer.push({ t, d });
    if (p.buffer.length > 64) p.buffer.shift();

    if (p.received !== undefined) {
        const gap = Math.max(1, now - p.received);
        p.interval = p.interval ? p.interval * 0.85 + gap * 0.15 : gap;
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
        return clamp(result, Math.min(value, b[i]) - margin, Math.max(value, b[i]) + margin);
    });
}

// Pure sampling lets rollback use the same bounded history without changing
// the render buffer cursor. Retain 64 packets (~2 seconds at 30 snapshots/sec).
export function sampleAt(p, target, horizonLimit = 0.08, accelerationLimit = horizonLimit) {
    const b = p.buffer;
    if (!b.length) return null;
    let index = b.length - 1;
    while (index > 0 && b[index].t > target) index--;
    const a = b[index], z = b[index + 1];

    if (target <= a.t) {
        return { pose: a.d, mode: "BUFFER" };
    }

    if (z && target <= z.t) {
        const duration = Math.max(1, z.t - a.t);
        const f = clamp((target - a.t) / duration, 0, 1);

        const q = syncQuatA
            .fromArray(a.d.q)
            .slerp(syncQuatB.fromArray(z.d.q), f)
            .normalize()
            .toArray();

        return { mode: "INTERP", pose: {
            ...(f < 0.5 ? a.d : z.d),
            p: hermite(a.d.p, z.d.p, a.d.v, z.d.v, f, duration / 1000),
            q,
            v: mix(a.d.v, z.d.v, f),
            spin: mix(a.d.spin, z.d.spin, f),
            steer: a.d.steer + (z.d.steer - a.d.steer) * f,
        } };
    }

    const last = b.at(-1);
    const raw = Math.max(0, (target - last.t) / 1000);
    const horizon = Math.min(raw, horizonLimit);
    const holding = raw > horizonLimit;
    const accelerated = Math.min(horizon, accelerationLimit);


    const acceleration = [...(p.motion?.acceleration || [0, 0, 0])];
    const accelerationLength = Math.hypot(...acceleration);
    if (accelerationLength > 12) {
        const scale = 12 / accelerationLength;
        for (let i = 0; i < 3; i++) acceleration[i] *= scale;
    }

    const v = last.d.v;
    const predictedVelocity = holding
        ? [0, 0, 0]
        : v.map((value, i) => value + acceleration[i] * accelerated);

    const predictedQ = syncQuatA.fromArray(last.d.q).normalize();
    const angular = motionAxis.fromArray(p.motion?.angular || [0, 0, 0]);
    const angularSpeed = angular.length();

    if (angularSpeed > 1e-6 && horizon > 0) {
        const angle = Math.min(angularSpeed * horizon, Math.PI / 18);
        predictedQ
            .premultiply(
                motionDelta.setFromAxisAngle(
                    angular.multiplyScalar(1 / angularSpeed),
                    angle
                )
            )
            .normalize();
    }

    return { mode: holding ? "HOLD" : "PREDICT", pose: {
        ...last.d,
        p: last.d.p.map(
            (value, i) =>
                value + v[i] * horizon + acceleration[i] * accelerated * (horizon - 0.5 * accelerated)
        ),
        q: predictedQ.toArray(),
        v: predictedVelocity,
        flags: holding ? [false, false, false] : last.d.flags,
    } };
}

export function sampleSnapshot(p, now) {
    const delay = clamp(Number.isFinite(p.delay) ? p.delay : 30, 24, 100);
    // Snapshot timestamps are already mapped from the server clock into this
    // client's performance timeline in networkRace.js. Transit is measured for
    // diagnostics/buffer adaptation only; subtracting it again double-counts
    // one-way network delay and makes every opponent render unnecessarily old.
    const target = Math.max(p.sampleTime ?? -Infinity, now - delay);
    p.sampleTime = target;
    const result = sampleAt(p, target);
    if (!result) return null;
    p.mode = result.mode;
    return result.pose;
}

// Receipt age and future prediction horizon are different quantities:
// a perfectly fresh snapshot can be 350–600 ms behind our predicted tick
// at high RTT. Do not silently remove a car's collision hull for that reason.
export const CONTACT_STALE_MS = 550;
export const CONTACT_FORECAST_MS = 750;
export function hasFreshContact(p, now) {
    return p.buffer.length > 0 && Number.isFinite(p.received) && now - p.received <= CONTACT_STALE_MS;
}
export function sampleContactPose(p, target, now) {
    if (!hasFreshContact(p, now) || !Number.isFinite(target)) return null;
    const last = p.buffer.at(-1);
    // Limit how far unverified motion can carry a collider. Acceleration is
    // only trusted briefly, then use constant velocity instead of runaway drift.
    return sampleAt(p, Math.min(target, last.t + CONTACT_FORECAST_MS),
        CONTACT_FORECAST_MS / 1000, 0.18)?.pose ?? null;
}

export function reconcilePose(p, pose, dt) {
    const target = reconcileTarget.fromArray(pose.p);
    const rotation = reconcileRotation.fromArray(pose.q).normalize();
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);

    const missingState =
        !p.renderPosition ||
        !p.renderRotation ||
        !p.correction ||
        !p.rotationCorrection;

    const errorDistance = p.renderPosition
        ? p.renderPosition.distanceTo(target)
        : Infinity;

    const hardReset = missingState || errorDistance > 5;

    if (hardReset) {
        p.renderPosition = target.clone();
        p.renderRotation = rotation.clone();
        p.correction = new T.Vector3();
        p.rotationCorrection = new T.Quaternion();
    } else {
        const recoveredFromPrediction =
            p.lastRenderedSeq !== p.lastSeq &&
            (p.lastMode === "PREDICT" || p.lastMode === "HOLD") &&
            p.mode !== "PREDICT" &&
            p.mode !== "HOLD";

        if (recoveredFromPrediction) {
            p.correction.copy(p.renderPosition).sub(target);

            const correctionDistance = p.correction.length();
            if (correctionDistance < 0.05) {
                p.correction.set(0, 0, 0);
            } else {
                p.correction.clampLength(0, 3);
            }

            p.rotationCorrection
                .copy(p.renderRotation)
                .multiply(reconcileInverse.copy(rotation).invert())
                .normalize();

            const rotationError =
                2 * Math.acos(clamp(Math.abs(p.rotationCorrection.w), 0, 1));

            if (rotationError < Math.PI / 720 || rotationError > Math.PI / 3) {
                p.rotationCorrection.identity();
            }
        }

        const correctionLength = p.correction.length();
        if (correctionLength > 0) {
            const positionRate = clamp(10 + correctionLength * 4, 10, 22);
            p.correction.multiplyScalar(Math.exp(-positionRate * step));
            if (p.correction.lengthSq() < 0.0001) p.correction.set(0, 0, 0);
        }

        const rotationError =
            2 * Math.acos(clamp(Math.abs(p.rotationCorrection.w), 0, 1));

        if (rotationError > 0.0005) {
            const rotationBlend = 1 - Math.exp(-14 * step);
            p.rotationCorrection.slerp(identityQuat, rotationBlend);
        } else {
            p.rotationCorrection.identity();
        }

        p.renderPosition.copy(target).add(p.correction);
        p.renderRotation
            .copy(p.rotationCorrection)
            .multiply(rotation)
            .normalize();
    }

    p.lastRenderedSeq = p.lastSeq;
    p.lastMode = p.mode;

    return {
        ...pose,
        p: p.renderPosition.toArray(),
        q: p.renderRotation.toArray(),
    };
}
