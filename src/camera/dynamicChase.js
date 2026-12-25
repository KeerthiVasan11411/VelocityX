// Low-cost, frame-rate-independent camera response for the third-person chase view.
// This module only computes presentation targets; it never changes vehicle physics.
const DEG = Math.PI / 180;
const smoothstep = (value, min, max) => {
    const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
    return t * t * (3 - 2 * t);
};
const damp = (current, target, rate, dt) =>
    current + (target - current) * (1 - Math.exp(-rate * dt));
const wrapAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

export function createDynamicChaseState() {
    return {
        initialized: false,
        lastHeading: 0,
        lastGrounded: true,
        airborneTime: 0,
        speedBlend: 0,
        driftBlend: 0,
        rearDistance: 4.4,
        roofOffset: 1.65,
        lookAhead: 5,
        fov: 60,
        lateralOffset: 0,
        roll: 0,
        airborneLift: 0,
        landingKick: 0,
    };
}

export function updateDynamicChaseState(state, sample) {
    const dt = Math.max(0, Math.min(0.1, Number(sample.dt) || 0));
    const speed = Math.max(0, Number(sample.speedKmh) || 0);
    const slip = Math.abs(Number(sample.slipAngle) || 0);
    const lateralSpeed = Number(sample.lateralSpeed) || 0;
    const heading = Number(sample.heading) || 0;
    const grounded = sample.grounded !== false;
    const snap = !!sample.snap || !state.initialized || dt <= 0;

    const speedBlend = smoothstep(speed, 35, 175);
    const driftBlend = smoothstep(slip, 5, 25) * smoothstep(speed, 30, 75);
    const rearDistance = 4.4 + speedBlend * 1.75 + driftBlend * 0.3;
    const roofOffset = 1.65 + speedBlend * 0.35 + driftBlend * 0.2;
    const lookAhead = 5 + speedBlend * 2.5 + driftBlend * 0.7;
    const fov = 60 + speedBlend * 8.5 + driftBlend * 1.5;
    const lateralOffset = Math.max(-0.7, Math.min(0.7, lateralSpeed * 0.035)) * driftBlend;

    let yawRate = 0;
    if (state.initialized && dt > 0) {
        yawRate = wrapAngle(heading - state.lastHeading) / dt;
    }
    const roll = Math.max(-2.2 * DEG, Math.min(2.2 * DEG, -yawRate * 0.012));

    if (!grounded) {
        state.airborneTime += dt;
    } else {
        if (!state.lastGrounded && state.airborneTime >= 0.12) state.landingKick = 1;
        state.airborneTime = 0;
    }

    if (snap) {
        state.speedBlend = speedBlend;
        state.driftBlend = driftBlend;
        state.rearDistance = rearDistance;
        state.roofOffset = roofOffset;
        state.lookAhead = lookAhead;
        state.fov = fov;
        state.lateralOffset = lateralOffset;
        state.roll = 0;
        state.airborneLift = grounded ? 0 : 0.45;
        state.landingKick = 0;
    } else {
        state.speedBlend = damp(state.speedBlend, speedBlend, 4.5, dt);
        state.driftBlend = damp(state.driftBlend, driftBlend, 6, dt);
        state.rearDistance = damp(state.rearDistance, rearDistance, 3.8, dt);
        state.roofOffset = damp(state.roofOffset, roofOffset, 3.8, dt);
        state.lookAhead = damp(state.lookAhead, lookAhead, 4.2, dt);
        state.fov = damp(state.fov, fov, 3.2, dt);
        state.lateralOffset = damp(state.lateralOffset, lateralOffset, 5.5, dt);
        state.roll = damp(state.roll, roll, 5, dt);
        state.airborneLift = damp(state.airborneLift, grounded ? 0 : 0.45, grounded ? 7 : 3.5, dt);
        state.landingKick *= Math.exp(-6 * dt);
    }

    state.lastHeading = heading;
    state.lastGrounded = grounded;
    state.initialized = true;
    return state;
}
