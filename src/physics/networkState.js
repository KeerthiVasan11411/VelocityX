const xyz = (v) => [v.x, v.y, v.z];
const quaternion = (q) => [q.x, q.y, q.z, q.w];
const vector = ([x, y, z]) => ({ x, y, z });
const rotation = ([x, y, z, w]) => ({ x, y, z, w });

export function captureBody({ body, dynamics }, generation) {
    return {
        p: xyz(body.translation()), q: quaternion(body.rotation()),
        v: xyz(body.linvel()), w: xyz(body.angvel()),
        dynamics: { ...dynamics.state }, generation,
    };
}

export function restoreBody({ body, dynamics, world }, state) {
    body.setTranslation(vector(state.p), true);
    body.setRotation(rotation(state.q), true);
    body.setLinvel(vector(state.v), true);
    body.setAngvel(vector(state.w), true);
    body.resetForces(true);
    body.resetTorques(true);
    dynamics.restore(state.dynamics);
    world.propagateModifiedBodyPositionsToColliders();
}

// Compare the same simulation tick, not the newest predicted position.
export function stateError(predicted, authoritative) {
    const delta = (a, b) => Math.hypot(...a.map((x, i) => x - b[i]));
    const dot = Math.abs(predicted.q.reduce((sum, x, i) => sum + x * authoritative.q[i], 0));
    return {
        position: delta(predicted.p, authoritative.p),
        velocity: delta(predicted.v, authoritative.v),
        angularVelocity: delta(predicted.w, authoritative.w),
        angle: 2 * Math.acos(Math.min(1, dot)),
        steering: Math.abs(predicted.dynamics.steering - authoritative.dynamics.steering),
        driftChanged: predicted.dynamics.driftActive !== authoritative.dynamics.driftActive ||
            predicted.dynamics.driftConsumed !== authoritative.dynamics.driftConsumed ||
            predicted.dynamics.driftSide !== authoritative.dynamics.driftSide ||
            Math.abs(predicted.dynamics.driftBlend - authoritative.dynamics.driftBlend) > 0.15 ||
            Math.abs(predicted.dynamics.driftDirection - authoritative.dynamics.driftDirection) > 0.15 ||
            Math.abs(predicted.dynamics.driftSlipFactor - authoritative.dynamics.driftSlipFactor) > 0.2,
    };
}
