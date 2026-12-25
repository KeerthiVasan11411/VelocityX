import * as THREE from "three";
import { createBodyCollider } from "../vehicles/bodyCollision.js";
import { VEHICLE_SPECS } from "../vehicles/vehicleConfig.js";
import { createVehicleDynamics } from "./vehicleDynamics.js";

export function vehicleBodyDescription(RAPIER, vehicle) {
    const spec = VEHICLE_SPECS[vehicle.config.id];
    const size = vehicle.size;
    const comY =
        vehicle.wheels.reduce((sum, w) => sum + w.position.y, 0) / 4 + size.y * 0.08;
    const inertia = {
        x: ((spec.mass * (size.y ** 2 + size.z ** 2)) / 12) * 1.4,
        y: (spec.mass * (size.x ** 2 + size.z ** 2)) / 12,
        z: ((spec.mass * (size.x ** 2 + size.y ** 2)) / 12) * 2.0,
    };

    return RAPIER.RigidBodyDesc.dynamic()
            .setLinearDamping(0.08)
            .setAngularDamping(0.8)
            .setAdditionalMassProperties(spec.mass, { x: 0, y: comY, z: 0 }, inertia, {
                x: 0,
                y: 0,
                z: 0,
                w: 1,
            })
            .setCcdEnabled(true);
}

export function createVehicleChassis(physics, vehicle) {
    const { RAPIER, world } = physics;
    const spec = VEHICLE_SPECS[vehicle.config.id];
    const size = vehicle.size;
    const stiffness = THREE.MathUtils.clamp(26 + (size.y - 1.4) * 4, 24, 34);
    const rest = THREE.MathUtils.clamp(size.y * 0.22, 0.3, 0.42);
    const wheelRestLength = rest;
    const wheelStaticEq = rest - 9.81 / (4 * stiffness);
    const body = world.createRigidBody(vehicleBodyDescription(RAPIER, vehicle));
    let controller = null;

    try {

    // Wheels use raycast suspension.

    const chassis = createBodyCollider(RAPIER, vehicle);

    const collider = world.createCollider(
        chassis
            .setActiveEvents(
                RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS |
                    0,
            )
            .setContactForceEventThreshold(1000)
            .setCollisionGroups(0x0002ffff),
        body
    );

        controller = world.createVehicleController(body);

    controller.indexUpAxis = 1;
    controller.setIndexForwardAxis = 2;

    for (let i = 0; i < vehicle.wheels.length; i++) {
        const wheel = vehicle.wheels[i];

        const restLength = rest;

        const connection = {
            x: wheel.position.x,

            y: wheel.position.y + restLength - 9.81 / (4 * stiffness),

            z: wheel.position.z,
        };

        controller.addWheel(
            connection,
            { x: 0, y: -1, z: 0 },
            { x: -1, y: 0, z: 0 },
            restLength,
            wheel.radius
        );

        controller.setWheelSuspensionStiffness(i, stiffness);

        controller.setWheelSuspensionCompression(i, 2 * Math.sqrt(stiffness) * 1.05);

        controller.setWheelSuspensionRelaxation(i, 2 * Math.sqrt(stiffness) * 1.12);

        controller.setWheelMaxSuspensionForce(i, spec.mass * 9.81 * 0.85);

        controller.setWheelMaxSuspensionTravel(i, rest * 0.66);

        controller.setWheelFrictionSlip(i, 2.2);

        controller.setWheelSideFrictionStiffness(i, 1.15);
    }

    const dynamics = createVehicleDynamics({ vehicle, body, controller, step: world.timestep });

        return { body, controller, collider, dynamics, wheelRestLength, wheelStaticEq };
    } catch (error) {
        if (controller) world.removeVehicleController(controller);
        world.removeRigidBody(body);
        throw error;
    }
}
