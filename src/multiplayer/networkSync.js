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
const syncYawQuat = new T.Quaternion();
const motionDelta = new T.Quaternion();
const motionAxis = new T.Vector3();
const motionAcceleration = new T.Vector3();
const syncVecA = new T.Vector3();
const syncVecB = new T.Vector3();

// VX_MULTIPLAYER_NETCODE_V4_STAGE1

function snapshotInterval(current, previous) {
    if (Number.isFinite(current.captured) && Number.isFinite(previous.captured)) {
        const interval = current.captured - previous.captured;

        if (interval > 0 && interval <= 750) {
            return interval;
        }
    }

    return clamp(current.sent - previous.sent, 1, 750);
}

export function receiveSnapshot(p, d, now) {
    if (p.generation !== undefined && d.generation !== p.generation) {
        p.buffer.length = 0;
        p.playback = undefined;
        p.playbackRate = 1;
        p.lastPlaybackTime = undefined;
        p.renderPosition = null;
        p.renderRotation = null;
        p.lastTarget = null;
        p.motion = null;
        p.lateWindow = [];
        p.lateRatio = 0;
    }
    if (p.generation !== d.generation) {
        p.trajectoryLead = 0;
        p.trajectoryOffset = null;
        p.trajectoryRotation = null;
    }

    p.generation = d.generation;
    const previous = p.buffer.at(-1);

    if (p.lastSeq >= 0) {
        p.missing = (p.missing || 0) + Math.max(0, d.seq - p.lastSeq - 1);
    }

    p.count = (p.count || 0) + 1;

    if (previous) {
        const arrivalGap = now - p.received;
        const serverGap = snapshotInterval(d, previous.d);

        const sequenceGap = Math.max(1, d.seq - previous.d.seq);

        const packetInterval = clamp(serverGap / sequenceGap, 8, 100);

        p.sourceInterval =
            p.sourceInterval === undefined
                ? packetInterval
                : p.sourceInterval + 0.05 * (packetInterval - p.sourceInterval);

        const variation = Math.abs(arrivalGap - serverGap);

        p.jitter += 0.1 * (variation - p.jitter);

        // VX_NETCODE_V5_STAGE1
        //
        // Track recent packet timing variation separately from the
        // long-term jitter average. The percentile reacts to short
        // Wi-Fi/LAN bursts without permanently increasing latency.
        p.jitterWindow ??= [];
        p.jitterWindow.push(variation);

        if (p.jitterWindow.length > 90) {
            p.jitterWindow.shift();
        }

        const burstJitter = percentile(p.jitterWindow, 0.95);

        const sourceInterval = p.sourceInterval || 16.67;

        // VX_LAN_SMOOTH_SYNC_V113

        // VX_LOW_LATENCY_SYNC_V121

        // VX_FINAL_MULTIPLAYER_SYNC_V1
        //
        // Low-latency adaptive jitter buffer.
        //
        // At a stable 60 Hz source this settles near 24-30 ms instead
        // of deliberately keeping the remote vehicle 35+ ms behind.
        // Jitter still expands the buffer rapidly when necessary.
        const networkVariation = Math.max(
            p.jitter * 1.55,
            burstJitter * 1.2
        );

        // VX_PUBLIC_NETWORK_SMOOTHING_V1
        //
        // A LAN can safely run close to the source cadence. Public hosting
        // needs a little more reserve when RTT rises, otherwise normal WAN
        // arrival variance repeatedly pushes playback into prediction and
        // visible reconciliation. RTT only adds a bounded reserve; jitter
        // remains the primary driver so clean LAN play stays low-latency.
        const networkRtt = Number.isFinite(p.networkRtt) ? p.networkRtt : 0;
        const wanReserve = clamp((networkRtt - 45) * 0.22, 0, 38);

        const stableBaseDelay = Math.max(
            24,
            sourceInterval * 1.35,
            24 + wanReserve
        );

        // VX_ADVANCED_SYNC_V2
        // Add a measured buffer-health reserve. The receiver expands quickly
        // when packets repeatedly arrive too late for interpolation, then
        // sheds that reserve slowly once the connection becomes stable.
        p.lateWindow ??= [];
        const playbackEdge = Number.isFinite(p.playback) ? p.playback : -Infinity;
        const lateArrival = playbackEdge >= now - sourceInterval * 0.25 ? 1 : 0;
        p.lateWindow.push(lateArrival);
        if (p.lateWindow.length > 120) p.lateWindow.shift();
        p.lateRatio =
            p.lateWindow.reduce((sum, value) => sum + value, 0) /
            Math.max(1, p.lateWindow.length);

        const healthReserve = clamp((p.lateRatio - 0.015) * 260, 0, 28);

        const desiredDelay = clamp(
            stableBaseDelay + networkVariation + healthReserve,
            24,
            180
        );

        // React quickly to packet instability, but recover gradually
        // so temporary Wi-Fi bursts do not create visible oscillation.
        const gain =
            desiredDelay > p.delay
                ? 0.32
                : 0.045;

        p.delay += gain * (desiredDelay - p.delay);

        const distance = Math.hypot(...d.p.map((v, i) => v - previous.d.p[i]));

        const expected =
            (Math.max(Math.hypot(...d.v), Math.hypot(...previous.d.v)) * serverGap) / 1000;

        if (arrivalGap > 750 || distance > Math.max(12, expected + 5)) {
            p.buffer.length = 0;
            p.playback = undefined;
            p.playbackRate = 1;
            p.trajectoryLead = 0;
            p.trajectoryOffset = null;
            p.trajectoryRotation = null;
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
            const correction = clamp(drift * 0.025, -0.5, 0.5);

            t = Math.max(last.t + 1, predicted + correction);
        }
    }

    // Estimate motion from source timestamps, not packet arrival times.
    if (last) {
        const seconds = snapshotInterval(d, last.d) / 1000;
        if (seconds >= 0.008 && seconds <= 0.15) {
            motionAcceleration
                .fromArray(d.v)
                .sub(syncVecB.fromArray(last.d.v))
                .multiplyScalar(1 / seconds)
                .clampLength(0, 18);
            motionDelta
                .fromArray(d.q)
                .normalize()
                .multiply(syncQuatB.fromArray(last.d.q).normalize().invert())
                .normalize();
            if (motionDelta.w < 0)
                motionDelta.set(-motionDelta.x, -motionDelta.y, -motionDelta.z, -motionDelta.w);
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
            const gain = 1 - Math.exp(-seconds * 18);
            p.motion = p.motion
                ? {
                      acceleration: mix(p.motion.acceleration, acceleration, gain),
                      angular: mix(p.motion.angular, angular, gain),
                  }
                : { acceleration, angular };
        } else p.motion = null;
    } else p.motion = null;
    p.buffer.push({ t, d });
    // Bounded received-state history, separate from the playback queue.
    if (!p.history || p.history.at(-1)?.d.generation !== d.generation || !last) p.history = [];
    p.history.push({ t, d });
    while (p.history.length > 128 || t - p.history[0].t > 2000) p.history.shift();

    if (p.buffer.length > 64) {
        p.buffer.shift();
    }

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

// VX_TRAJECTORY_COMPENSATION_V122

const vxLeadVelocity = new T.Vector3();
const vxLeadAcceleration = new T.Vector3();
const vxLeadDisplacement = new T.Vector3();
const vxLeadAxis = new T.Vector3();
const vxLeadRotation = new T.Quaternion();
const vxLeadDelta = new T.Quaternion();

// VX_TRAJECTORY_STABILITY_V123

function compensateTrajectory(p, pose, now, dt) {
    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);

    const velocity = vxLeadVelocity.fromArray(pose.v);

    const speed = velocity.length();

    const age = Math.max(0, now - p.received);

    const grounded = Array.isArray(pose.contacts) && pose.contacts.filter(Boolean).length >= 3;

    const braking = Boolean(pose.flags?.[1]);
    const handbrake = Boolean(pose.flags?.[2]);

    const acceleration = vxLeadAcceleration.fromArray(p.motion?.acceleration || [0, 0, 0]);

    const angular = vxLeadAxis.fromArray(p.motion?.angular || [0, 0, 0]);

    const angularSpeed = angular.length();

    let confidence = 1;

    confidence *= clamp(1 - (p.jitter || 0) / 35, 0, 1);

    confidence *= clamp((100 - age) / 65, 0, 1);

    confidence *= clamp(1 - angularSpeed / 4, 0.25, 1);

    confidence *= clamp(1 - acceleration.length() / 30, 0.35, 1);

    // VX_COLLISION_AWARE_SYNC_V2
    // Close racing favors authoritative accuracy over trajectory lead.
    // Far-away peers can use the full visual compensation budget.
    const collisionDistance = Number.isFinite(p.collisionDistance) ? p.collisionDistance : Infinity;
    confidence *= clamp((collisionDistance - 2.5) / 7.5, 0.12, 1);

    if (braking) confidence *= 0.35;

    if (handbrake || !grounded || !p.motion || p.mode !== "INTERP") {
        confidence = 0;
    }

    // Gradual activation at low speeds.
    confidence *= clamp((speed - 0.15) / 1.5, 0, 1);

    const availableDelay = Math.max(0, now - p.sampleTime);

    const desiredLead = Math.min(0.03, (availableDelay / 1000) * 0.65) * confidence;

    p.trajectoryLead = desiredLead;

    vxLeadDisplacement
        .copy(velocity)
        .multiplyScalar(desiredLead)
        .addScaledVector(acceleration, 0.5 * desiredLead * desiredLead);

    if (vxLeadDisplacement.dot(velocity) < 0) {
        vxLeadDisplacement.set(0, 0, 0);
    }

    const horizontal = Math.hypot(vxLeadDisplacement.x, vxLeadDisplacement.z);

    if (horizontal > 1.8) {
        const scale = 1.8 / horizontal;
        vxLeadDisplacement.x *= scale;
        vxLeadDisplacement.z *= scale;
    }

    vxLeadDisplacement.y = clamp(vxLeadDisplacement.y, -0.12, 0.12);

    // Smooth the actual compensation displacement,
    // not merely the prediction duration.

    p.trajectoryOffset ??= new T.Vector3();
    p.trajectoryRotation ??= new T.Quaternion();

    const positionBlend = 1 - Math.exp(-14 * step);

    p.trajectoryOffset.lerp(vxLeadDisplacement, positionBlend);

    // Smooth rotational compensation independently.

    vxLeadDelta.identity();

    if (angularSpeed > 1e-6) {
        const angle = Math.min(angularSpeed * desiredLead, Math.PI / 45);

        vxLeadDelta.setFromAxisAngle(angular.multiplyScalar(1 / angularSpeed), angle);
    }

    const rotationBlend = 1 - Math.exp(-16 * step);

    p.trajectoryRotation.slerp(vxLeadDelta, rotationBlend);

    vxLeadRotation.fromArray(pose.q).normalize().premultiply(p.trajectoryRotation).normalize();

    return {
        ...pose,

        p: [
            pose.p[0] + p.trajectoryOffset.x,
            pose.p[1] + p.trajectoryOffset.y,
            pose.p[2] + p.trajectoryOffset.z,
        ],

        q: vxLeadRotation.toArray(),
    };
}
export function sampleSnapshot(p, now, dt) {
    const b = p.buffer;

    if (!b.length) return null;

    const latest = b.at(-1);

    const sourceInterval = p.sourceInterval || 16.67;

    // VX_FINAL_MULTIPLAYER_SYNC_V1
    // Preserve the adaptive buffer while allowing the clean-network
    // low-latency target selected above.
    const safeDelay = Math.max(24, p.delay);

    const desired = Math.min(now - safeDelay, latest.t - Math.min(sourceInterval * 0.5, 12));

    if (
        p.playback === undefined ||
        p.lastPlaybackTime === undefined ||
        now - p.lastPlaybackTime > 750
    ) {
        p.playback = desired;
        p.playbackRate = 1;
    } else {
        const advance = Math.max(0, now - p.lastPlaybackTime);

        const error = desired - (p.playback + advance);

        // Small playback-rate adjustments keep playback centred
        // inside the interpolation buffer without hard snapping.
        // VX_ADAPTIVE_PLAYBACK_V124

        const jitter = Math.max(0, p.jitter || 0);

        const snapshotAge = Math.max(0, now - p.received);

        const sourceInterval = p.sourceInterval || 16.67;

        const networkRtt = Number.isFinite(p.networkRtt) ? p.networkRtt : 0;

        const networkStress = clamp(
            Math.max(
                jitter / 25,
                (snapshotAge - sourceInterval * 2) / 100,
                (networkRtt - 55) / 140
            ),
            0,
            1
        );

        // Keep the original response on a stable LAN.
        // Allow a wider adjustment during network instability.

        const adjustment = 0.08 + networkStress * 0.04;

        const responseWindow = 360 - networkStress * 100;

        // Ignore insignificant timing errors.

        const effectiveError = Math.abs(error) < 2 ? 0 : error;

        const desiredRate = clamp(
            1 + effectiveError / responseWindow,
            1 - adjustment,
            1 + adjustment
        );

        // Smooth playback-rate changes to avoid visible
        // acceleration and deceleration oscillations.

        const previousRate = Number.isFinite(p.playbackRate) ? p.playbackRate : 1;

        const step = clamp(advance / 1000, 0, 0.1);

        const blend = 1 - Math.exp(-18 * step);

        p.playbackRate = previousRate + (desiredRate - previousRate) * blend;

        p.playback += advance * p.playbackRate;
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

        return compensateTrajectory(p, a.d, now, dt);
    }

    if (z && target <= z.t) {
        p.mode = "INTERP";

        const duration = Math.max(1, z.t - a.t);
        const f = clamp((target - a.t) / duration, 0, 1);

        const q = syncQuatA
            .fromArray(a.d.q)
            .slerp(syncQuatB.fromArray(z.d.q), f)
            .normalize()
            .toArray();

        return compensateTrajectory(
            p,
            {
                ...(f < 0.5 ? a.d : z.d),

                p: hermite(a.d.p, z.d.p, a.d.v, z.d.v, f, duration / 1000),

                q,
                v: mix(a.d.v, z.d.v, f),
                spin: mix(a.d.spin, z.d.spin, f),

                steer: a.d.steer + (z.d.steer - a.d.steer) * f,
            },
            now,
            dt
        );
    }

    const last = b.at(-1);

    p.trajectoryLead = 0;

    const raw = Math.max(0, (target - last.t) / 1000);

    const t = Math.min(0.26, raw);

    // VX_NETCODE_V5_STAGE1
    //
    // Dead-reckon briefly through a missing packet, then gradually
    // remove velocity instead of allowing a remote vehicle to travel
    // too far before the next authoritative snapshot arrives.
    // Prediction horizon is connection-aware. Stable links can bridge
    // a slightly longer single-packet gap; stressed links stay conservative
    // to avoid long wrong-way extrapolations and rubber-banding.
    const stress = clamp(
        Math.max((p.jitter || 0) / 30, (p.lateRatio || 0) / 0.12),
        0,
        1
    );
    const fullPrediction = 0.105 - stress * 0.035;

    const extra = Math.max(0, t - fullPrediction);

    const travel = Math.min(t, fullPrediction) + extra - (extra * extra) / 0.34;

    const velocityScale = clamp(1 - extra / 0.17, 0, 1);

    p.mode = raw > 0.26 ? "HOLD" : "PREDICT";

    const acceleration =
        Math.hypot(...last.d.v) > 0.1 ? p.motion?.acceleration || [0, 0, 0] : [0, 0, 0];
    const angular = [...(p.motion?.angular || [0, 0, 0])];

    // Steering-aware yaw prediction. Measured angular velocity remains the
    // primary signal; steering only supplies a bounded fallback/assist when
    // packet loss begins during a turn.
    const speedKph = Math.hypot(...last.d.v) * 3.6;
    const steerYaw =
        clamp(last.d.steer || 0, -1, 1) *
        clamp(speedKph / 70, 0, 1) *
        0.72;
    if (Math.abs(angular[1]) < Math.abs(steerYaw)) {
        angular[1] = angular[1] * 0.65 + steerYaw * 0.35;
    }

    // Bound prediction and prevent braking from reversing the car.
    const v = last.d.v;
    const speed = Math.hypot(...v);
    const along = speed > 0.1 ? acceleration.reduce((sum, x, i) => sum + x * v[i], 0) / speed : 0;
    const horizon = along < -0.1 ? Math.min(travel, speed / -along) : travel;
    const axis = motionAxis.fromArray(angular);
    const rate = axis.length();
    const predictedQ = syncQuatA.fromArray(last.d.q).normalize();
    if (rate > 1e-6)
        predictedQ
            .premultiply(motionDelta.setFromAxisAngle(axis.multiplyScalar(1 / rate), rate * travel))
            .normalize();
    return compensateTrajectory(
        p,
        {
            ...last.d,
            p: last.d.p.map(
                (x, i) => x + v[i] * horizon + 0.5 * acceleration[i] * horizon * horizon
            ),
            q: predictedQ.toArray(),
            v: v.map((x, i) => (x + acceleration[i] * horizon) * velocityScale),
        },
        now,
        dt
    );
}

// VX_NETCODE_V5_STAGE2
//
// Smooth remote trajectory reconciliation.
//
// The network pose remains authoritative. Visual correction is
// preserved briefly and decayed smoothly when fresh snapshots
// revise a predicted trajectory.
export function reconcilePose(p, pose, dt) {
    // VX_NETCODE_V5_STAGE2_FLICKER_FIX
    //
    // IMPORTANT:
    // These must be independent objects. Shared scratch vectors/quaternions
    // are reused later in reconciliation and must never mutate the
    // authoritative target being rendered.
    const target = new T.Vector3().fromArray(pose.p);

    const rotation = new T.Quaternion().fromArray(pose.q).normalize();

    const step = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);

    const renderMissing =
        !p.renderPosition ||
        !p.renderRotation ||
        !p.lastTarget ||
        !p.correction ||
        !p.rotationCorrection;

    const errorDistance = p.renderPosition ? p.renderPosition.distanceTo(target) : Infinity;

    // Respawns, teleports and large authoritative corrections
    // should snap directly rather than dragging across the world.
    const hardReset = renderMissing || errorDistance > 15;

    if (hardReset) {
        p.renderPosition = target.clone();

        p.renderRotation = rotation.clone();

        p.correction = new T.Vector3();

        p.rotationCorrection = new T.Quaternion();
    } else {
        const revised =
            p.lastRenderedSeq !== p.lastSeq &&
            (p.lastMode === "PREDICT" || p.lastMode === "HOLD" || p.lastMode === "BUFFER");

        if (revised) {
            // Continue the previously displayed trajectory slightly
            // before calculating correction. This reduces the small
            // backwards snap when packets return after prediction.
            const advance = clamp((p.sampleTime - p.lastSampleTime) / 1000, 0, 0.075);

            const previousVelocity = Array.isArray(p.lastSampleVelocity)
                ? p.lastSampleVelocity
                : pose.v;

            // VX_VISUAL_RECONCILIATION_V125

            const projected = syncVecB
                .copy(p.renderPosition)
                .addScaledVector(syncVecA.fromArray(previousVelocity), advance);

            // Include bounded acceleration when projecting
            // the previously displayed trajectory.

            if (
                p.motion &&
                advance > 0 &&
                Math.hypot(...previousVelocity) > 0.3 &&
                p.lastMode === "PREDICT"
            ) {
                syncVecA.fromArray(p.motion.acceleration).clampLength(0, 12);

                projected.addScaledVector(syncVecA, 0.5 * advance * advance);
            }

            const newCorrection = projected.sub(target);

            const correctionDistance = newCorrection.length();

            // Tiny corrections are below useful visual resolution
            // and can otherwise appear as micro-jitter.
            if (correctionDistance < 0.015) {
                p.correction.set(0, 0, 0);
            } else {
                const maxCorrection =
                    correctionDistance < 1 ? 1.5 : correctionDistance < 3 ? 2.5 : 4;

                newCorrection.clampLength(0, maxCorrection);

                // Do not replace an existing correction instantly.
                // Blending avoids correction-direction oscillation.
                const existingLength = p.correction.length();

                const alignment =
                    existingLength > 0.015 && correctionDistance > 0.015
                        ? clamp(
                              p.correction.dot(newCorrection) /
                                  (existingLength * newCorrection.length()),
                              -1,
                              1
                          )
                        : 1;

                // Opposing small corrections can indicate
                // packet-to-packet prediction oscillation.

                const correctionBlend = correctionDistance > 2 ? 0.88 : alignment < 0 ? 0.45 : 0.72;

                p.correction.lerp(newCorrection, correctionBlend);
            }

            const projectedRotation = syncYawQuat.copy(p.renderRotation);

            if (p.motion && advance > 0 && p.lastMode === "PREDICT") {
                const axis = motionAxis.fromArray(p.motion.angular);

                const angularSpeed = axis.length();

                if (angularSpeed > 1e-6) {
                    const angle = Math.min(angularSpeed * advance, Math.PI / 30);

                    motionDelta.setFromAxisAngle(axis.multiplyScalar(1 / angularSpeed), angle);

                    projectedRotation.premultiply(motionDelta).normalize();
                }
            }

            p.rotationCorrection
                .copy(projectedRotation)
                .multiply(syncQuatB.copy(rotation).invert())
                .normalize();

            // Suppress negligible rotational noise.

            const rotationError = 2 * Math.acos(clamp(Math.abs(p.rotationCorrection.w), 0, 1));

            if (rotationError < Math.PI / 1800) {
                p.rotationCorrection.identity();
            }
        }

        const correctionLength = p.correction.length();

        // Distance-aware convergence:
        // tiny errors = gentle
        // large errors = faster recovery
        const speed = Math.hypot(...pose.v);

        const basePositionRate =
            correctionLength < 0.15
                ? 8
                : correctionLength < 0.75
                  ? 11
                  : correctionLength < 2
                    ? 15
                    : 21;

        // Resolve larger errors faster while retaining
        // gentle convergence for small corrections.

        const urgency = clamp((correctionLength - 0.5) / 3, 0, 1);

        const stationaryRecovery = speed < 0.3 ? 3 : 0;

        const networkRtt = Number.isFinite(p.networkRtt) ? p.networkRtt : 0;
        const reconciliationStress = clamp(
            Math.max((p.jitter || 0) / 28, (networkRtt - 55) / 150),
            0,
            1
        );

        // On public networks, spread non-critical authoritative corrections
        // over more render frames. Large errors still converge quickly and
        // teleports continue to use the hard-reset path above.
        const collisionDistance = Number.isFinite(p.collisionDistance)
            ? p.collisionDistance
            : Infinity;
        const collisionUrgency = clamp((8 - collisionDistance) / 6, 0, 1) * 5;

        const positionRate = clamp(
            (basePositionRate + urgency * 4 + stationaryRecovery + collisionUrgency) *
                (1 - reconciliationStress * 0.38),
            6,
            27
        );

        p.correction.multiplyScalar(Math.exp(-positionRate * step));

        // Slightly gentler rotational correction avoids steering
        // twitch when the remote car is cornering.
        const angularError = 2 * Math.acos(clamp(Math.abs(p.rotationCorrection.w), 0, 1));

        const rotationRate =
            (14 + clamp(angularError / (Math.PI / 6), 0, 1) * 6) *
            (1 - reconciliationStress * 0.32);

        const rotationBlend = 1 - Math.exp(-rotationRate * step);

        p.rotationCorrection.slerp(syncQuatB.identity(), rotationBlend);

        p.renderPosition.copy(target).add(p.correction);

        p.renderRotation.copy(p.rotationCorrection).multiply(rotation).normalize();
    }

    p.lastTarget = target.clone();

    p.lastRenderedSeq = p.lastSeq;

    p.lastMode = p.mode;

    p.lastSampleTime = p.sampleTime;

    p.lastSampleVelocity =
        pose.v && pose.v.length >= 3 ? [pose.v[0], pose.v[1], pose.v[2]] : [0, 0, 0];

    return {
        ...pose,
        p: p.renderPosition.toArray(),
        q: p.renderRotation.toArray(),
    };
}
