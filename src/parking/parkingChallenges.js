export const PARKING_TYPES = Object.freeze({
    forward: {
        label: "Forward parking",
        instruction: "Park completely inside the box and remain stationary for 2 seconds.",
    },
    reverse: {
        label: "Reverse parking",
        instruction: "Park completely inside the box and remain stationary for 2 seconds.",
    },
});

// Difficulty changes the stationary confirmation only. Every level checks
// the same real painted boundaries and accepts a fully contained car.
export const PARKING_DIFFICULTIES = Object.freeze({
    easy: { hold: 0.75, speed: 0.20 },
    medium: { hold: 1.0, speed: 0.16 },
    hard: { hold: 1.25, speed: 0.12 },
});

// Compute the projected 3D vehicle bounding box in bay-local coordinates.
export function evaluateParkingPose(bay, pose, rules) {
    const { position: p, rotation: q, velocity: v, angularVelocity: omega, size } = pose;
    const right = {
        x: 1 - 2 * (q.y * q.y + q.z * q.z),
        z: 2 * (q.x * q.z - q.w * q.y),
    };
    const up = {
        x: 2 * (q.x * q.y - q.w * q.z),
        y: 1 - 2 * (q.x * q.x + q.z * q.z),
        z: 2 * (q.y * q.z + q.w * q.x),
    };
    const forward = {
        x: 2 * (q.x * q.z + q.w * q.y),
        z: 1 - 2 * (q.x * q.x + q.y * q.y),
    };
    const sin = Math.sin(bay.heading);
    const cos = Math.cos(bay.heading);
    const dx = p.x + (up.x * size.y) / 2 - bay.x;
    const dz = p.z + (up.z * size.y) / 2 - bay.z;
    const x = dx * cos - dz * sin;
    const z = dx * sin + dz * cos;
    const halfX =
        (Math.abs(right.x * cos - right.z * sin) * size.x +
            Math.abs(up.x * cos - up.z * sin) * size.y +
            Math.abs(forward.x * cos - forward.z * sin) * size.z) /
        2;
    const halfZ =
        (Math.abs(right.x * sin + right.z * cos) * size.x +
            Math.abs(up.x * sin + up.z * cos) * size.y +
            Math.abs(forward.x * sin + forward.z * cos) * size.z) /
        2;
    const heading = Math.atan2(forward.x, forward.z);
    const tolerance = 0.025;

    const inside =
        Math.abs(x) + halfX <= bay.width / 2 + tolerance &&
        Math.abs(z) + halfZ <= bay.length / 2 + tolerance;
    const grounded = pose.groundedWheels >= 3 && up.y >= 0.965 && Math.abs(p.y - bay.y) <= 0.55;
    const stationary =
        Math.hypot(v.x, v.y, v.z) <= rules.speed && Math.hypot(omega.x, omega.y, omega.z) <= 0.15;

    return {
        x,
        z,
        inside,
        grounded,
        stationary,
        distance: Math.hypot(dx, dz),
        bearing: Math.atan2(bay.x - p.x, bay.z - p.z) - heading,
    };
}
