import test from "node:test";
import assert from "node:assert/strict";
import { createVehicleDynamics, initialDynamics } from "../src/physics/vehicleDynamics.js";

function makeDynamics() {
    const body = {
        linvel: () => ({ x: 0, y: 0, z: 0 }),
        rotation: () => ({ x: 0, y: 0, z: 0, w: 1 }),
        angvel: () => ({ x: 0, y: 0, z: 0 }),
        setLinvel() {},
        setAngvel() {},
    };
    const controller = {
        setWheelSteering() {},
        setWheelEngineForce() {},
        setWheelBrake() {},
        setWheelFrictionSlip() {},
        setWheelSideFrictionStiffness() {},
        updateVehicle() {},
        wheelIsInContact: () => false,
        wheelContactNormal: () => ({ x: 0, y: 1, z: 0 }),
    };
    const vehicle = {
        config: { id: "sport-sedan" },
        wheels: [
            { position: { z: 1.4 } },
            { position: { z: 1.4 } },
            { position: { z: -1.4 } },
            { position: { z: -1.4 } },
        ],
    };
    return createVehicleDynamics({ vehicle, body, controller });
}

test("initial dynamics state starts neutral", () => {
    const state = initialDynamics();
    assert.equal(state.steering, 0);
    assert.equal(state.driftActive, false);
    assert.equal(state.wallCooldown, 0);
    assert.equal(state.supportCount, 0);
});

test("wall impact cancels an active drift and applies cooldown", () => {
    const dynamics = makeDynamics();
    dynamics.state.driftActive = true;
    dynamics.state.driftConsumed = false;

    dynamics.wallHit();

    assert.equal(dynamics.state.driftActive, false);
    assert.equal(dynamics.state.driftConsumed, true);
    assert.equal(dynamics.state.wallCooldown, 0.15);
});

test("reset restores the complete neutral handling state", () => {
    const dynamics = makeDynamics();
    dynamics.state.steering = 0.8;
    dynamics.state.driftActive = true;
    dynamics.state.wallCooldown = 0.12;
    dynamics.state.supportCount = 4;

    dynamics.reset();

    assert.deepEqual(dynamics.state, initialDynamics());
});

test("restore reinstates a saved handling state without sharing its object", () => {
    const dynamics = makeDynamics();
    const saved = { ...initialDynamics(), steering: -0.35, wallCooldown: 0.08 };

    dynamics.restore(saved);
    saved.steering = 1;

    assert.equal(dynamics.state.steering, -0.35);
    assert.equal(dynamics.state.wallCooldown, 0.08);
});
