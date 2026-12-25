import * as THREE from "three";
import { VEHICLE_SPECS } from "../vehicles/vehicleConfig.js";

export const PHYSICS_HZ = 120;
export const PHYSICS_DT = 1 / PHYSICS_HZ;
export function initialDynamics() {
    return {steering: 0, driftBlend: 0, driftDirection: 0, driftSide: 0, driftActive: false, driftConsumed: false, driftNeutralTime: 0, driftCounterTime: 0, driftSlipFactor: 1, brakeHoldTime: 0, wasBrake: false, wasHandbrake: false, driftSupportGrace: 0, wallCooldown: 0, supportCount: 0, supportX: 0, supportY: 0, supportZ: 0};
}

// Shared physics controller: every driver prepares forces, then the world
// advances exactly once, then each vehicle receives its post-step correction.
export function createVehicleDynamics({ vehicle, body, controller, step = PHYSICS_DT }) {
    const state = initialDynamics();
    const spec = VEHICLE_SPECS[vehicle.config.id];
    const DRIFT_CONFIG = Object.freeze({
        entrySpeed: 35 / 3.6,
        exitSpeed: 18 / 3.6,

        entryResponse: 6.5,
        recoveryResponse: 7.5,
        directionResponse: 8,

        minimumAngle: (10 * Math.PI) / 180,
        maximumAngle: (28 * Math.PI) / 180,

        maximumLateralAcceleration: 18,
        headingResponse: 6,
        yawResponse: 7,

        frontGrip: 1.85,
        rearGrip: 1.15,

        frontStiffness: 1.0,
        rearStiffness: 0.65,

        driftBrake: 2,
        poweredDriftForce: 0.92,
        brakeTapWindow: 0.24,
    });

    const physForward = new THREE.Vector3();
    const physQuat = new THREE.Quaternion();
    const physRoadUp = new THREE.Vector3();
    const physTmpN = new THREE.Vector3();
    const physTangent = new THREE.Vector3();
    const physSide = new THREE.Vector3();
    const physVel = new THREE.Vector3();
    const physAero = new THREE.Vector3();
    const physNormal = new THREE.Vector3();
    const physSurfaceVel = new THREE.Vector3();
    const physDir = new THREE.Vector3();
    const physNextDir = new THREE.Vector3();
    const physTargetVel = new THREE.Vector3();
    const physCorrectedVel = new THREE.Vector3();
    const physChassisFwd = new THREE.Vector3();
    const physDesiredHeading = new THREE.Vector3();
    const physCross = new THREE.Vector3();
    const physOmega = new THREE.Vector3();
    const physUp = new THREE.Vector3();
    const physYawRate = new THREE.Vector3();
    const physTiltRate = new THREE.Vector3();
    const physError = new THREE.Vector3();
    const physDelta = new THREE.Vector3();


    function beforeStep(input, locked = false) {
        state.wallCooldown = Math.max(0, state.wallCooldown - step);
        if (locked) {
            state.steering = 0;
            for (let i = 0; i < 4; i++) {
                controller.setWheelSteering(i, 0);
                controller.setWheelEngineForce(i, 0);
                controller.setWheelBrake(i, 180);
            }
            controller.updateVehicle(step, undefined, 0x00010001);
            return 0;
        }

        const velocity = body.linvel();

        const rotation = body.rotation();

        physQuat.set(rotation.x, rotation.y, rotation.z, rotation.w);
        const forward = physForward.set(0, 0, 1).applyQuaternion(physQuat);

        const signedSpeed =
            velocity.x * forward.x + velocity.y * forward.y + velocity.z * forward.z;

        const speed = Math.abs(signedSpeed) * 3.6;

        const accelerate = !!input.accelerate;
        const brake = !!input.brake;

        const left = !!input.left;
        const right = !!input.right;

        const handbrake = !!input.handbrake;

        let force = 0;
        let braking = 0;

        if (accelerate && !brake) {
            if (signedSpeed < -0.8) {
                braking = 120;
            } else if (speed < spec.speed) {
                force = spec.force;
            }
        } else if (brake) {
            if (signedSpeed > 0.8) {
                braking = 150;
            } else if (speed < 35) {
                force = -spec.force * 0.35;
            }
        } else {
            braking = 2;
        }


        const planarSpeed = Math.hypot(velocity.x, velocity.z);

        const clamp = THREE.MathUtils.clamp;
        const lerp = THREE.MathUtils.lerp;

        const wheelbase = Math.max(
            1.5,
            Math.abs(vehicle.wheels[0].position.z - vehicle.wheels[2].position.z)
        );

        const steerInput = Number(left) - Number(right);

        const maxSteer = Math.min(
            0.48,
            Math.atan((wheelbase * 13.5) / Math.max(1, planarSpeed ** 2))
        );

        // The previous tick's support is part of the rollback state.
        // Rapier's controller cache otherwise still describes a future pose
        // after restoreBody(), causing incorrect grip and drift transitions.
        const roadUp = physRoadUp.set(state.supportX, state.supportY, state.supportZ);
        const grounded = state.supportCount;

        const supported = grounded >= 2 && roadUp.lengthSq() > 0.01;

        //
        // Some road seams/elevation transitions can briefly report
        // fewer than two supported wheels for only a few frames.
        //
        // Do not allow that tiny contact interruption to destroy an
        // already-active drift session.
        //
        // New drifts still require real wheel support.
        if (supported) {
            state.driftSupportGrace = 0.18;
        } else {
            state.driftSupportGrace = Math.max(0, state.driftSupportGrace - step);
        }

        const driftSupportAvailable = supported || (state.driftActive && state.driftSupportGrace > 0);

        // NFS No Limits drift session:
        // - Handbrake (Space) or a quick Brake (S) tap while state.steering initiates drift.
        // - Holding S alone past brakeTapWindow without throttle cancels drift and applies real brakes.
        // - Steering can transition the active drift continuously between left and right.
        const brakeJustPressed = brake && !state.wasBrake;
        const handbrakeJustPressed = handbrake && !state.wasHandbrake;
        state.brakeHoldTime = brake ? state.brakeHoldTime + step : 0;
        state.wasBrake = brake;
        state.wasHandbrake = handbrake;

        const driftButton = handbrake || brake;
        if (!driftButton) state.driftConsumed = false;

        const brakeTapTrigger =
            brake && (brakeJustPressed || state.brakeHoldTime <= DRIFT_CONFIG.brakeTapWindow);
        const intentionalBraking =
            brake && !handbrake && !accelerate && state.brakeHoldTime > DRIFT_CONFIG.brakeTapWindow;

        // During an active drift, W has propulsion priority over S.
        // S can remain held as a drift-control input without applying
        // braking force while throttle is also held.
        const driftThrottlePriority = state.driftActive && accelerate && brake;
        const wallHitRecent = state.wallCooldown > 0;

        const canEnter =
            supported &&
            !wallHitRecent &&
            signedSpeed > 2 &&
            planarSpeed >= DRIFT_CONFIG.entrySpeed &&
            steerInput !== 0;
        // Keep a drift alive while the car is moving forward or nearly
        // broadside. Chassis-forward speed can approach zero during a
        // legitimate high-angle slide even while planar speed is high.
        const canContinue =
            driftSupportAvailable &&
            !wallHitRecent &&
            signedSpeed > -0.8 &&
            planarSpeed >= DRIFT_CONFIG.exitSpeed &&
            !intentionalBraking;

        if (
            !state.driftActive &&
            !state.driftConsumed &&
            canEnter &&
            (handbrakeJustPressed || handbrake || brakeTapTrigger)
        ) {
            //
            // Every drift starts as a clean independent session.
            // Previous trajectory direction and slip memory must
            // never interfere with the next drift.

            state.driftActive = true;
            state.driftConsumed = true;

            state.driftSide = Math.sign(steerInput);

            state.driftNeutralTime = 0;
            state.driftCounterTime = 0;

            // Clear trajectory memory from previous drift.
            state.driftDirection = 0;
            state.driftSlipFactor = 1;
        }

        let targetDriftDir = 0;
        let targetSlipFactor = 1.0; // VX_DRIFT_SESSION_V5 neutral baseline

        if (state.driftActive) {
            //
            // The physical state.steering remains completely controlled
            // by the existing V2/V3/V4 system.
            //
            // This section only allows the DRIFT TRAJECTORY itself
            // to transition from one side to the other.

            const intoDrift = steerInput * state.driftSide;

            if (steerInput === 0) {
                // No state.steering input:
                // gradually allow the drift to finish.

                state.driftNeutralTime += step;
                state.driftCounterTime = 0;

                targetDriftDir = state.driftSide * 0.45;
                targetSlipFactor = 0.6;
            } else if (intoDrift > 0) {
                // Driver is state.steering into the current drift.

                state.driftNeutralTime = 0;
                state.driftCounterTime = 0;

                targetDriftDir = state.driftSide;
                targetSlipFactor = 1.0;
            } else {
                // Driver is state.steering toward the opposite side.
                //
                // Instead of immediately killing the drift,
                // begin a controlled transition.

                state.driftNeutralTime = 0;
                state.driftCounterTime += step;

                const requestedSide = Math.sign(steerInput);

                // During the first part of the transition,
                // reduce the old drift trajectory so the car
                // can naturally cross through the centre.

                targetDriftDir = state.driftSide * 0.1;
                targetSlipFactor = 0.45;

                // Once opposite state.steering has been held long
                // enough, transfer the active drift to that side.
                //
                // This does NOT alter wheel state.steering.

                //
                // During one continuous long drift, opposite state.steering
                // must be able to transfer the slide to the new side.
                //
                // Keep a very short confirmation window so accidental
                // state.steering taps do not flip the drift, but remove most
                // of the old trajectory memory once the driver commits.
                if (state.driftCounterTime >= 0.06) {
                    state.driftSide = requestedSide;

                    state.driftCounterTime = 0;
                    state.driftNeutralTime = 0;

                    // The previous 0.35 retained too much of the old
                    // drift trajectory and could make the new direction
                    // feel locked.
                    //
                    // Preserve only a small amount for continuity.
                    state.driftDirection *= 0.1;

                    // Build the newly requested drift direction quickly
                    // without changing the global directionResponse.
                    targetDriftDir = state.driftSide;
                    targetSlipFactor = 0.9;
                }
            }

            // Counter-state.steering no longer automatically terminates
            // the drift because it is now used for direction changes.
            //
            // Releasing state.steering still exits naturally, and loss of
            // speed/contact still terminates the drift normally.

            if (!canContinue || state.driftNeutralTime >= 0.22) {
                state.driftActive = false;

                state.driftNeutralTime = 0;
                state.driftCounterTime = 0;

                if (driftButton) {
                    state.driftConsumed = true;
                }
            }
        }

        const response = state.driftActive ? DRIFT_CONFIG.entryResponse : DRIFT_CONFIG.recoveryResponse;
        state.driftBlend += ((state.driftActive ? 1 : 0) - state.driftBlend) * (1 - Math.exp(-response * step));
        state.driftDirection +=
            (targetDriftDir - state.driftDirection) *
            (1 - Math.exp(-DRIFT_CONFIG.directionResponse * step));
        state.driftSlipFactor +=
            (targetSlipFactor - state.driftSlipFactor) *
            (1 - Math.exp(-DRIFT_CONFIG.directionResponse * step));
        if (!canContinue || (!state.driftActive && state.driftBlend < 0.01)) {
            state.driftBlend = 0;
            state.driftDirection = 0;
            state.driftSide = 0;

            // Fully clear completed-session state.

            if (!state.driftActive) {
                state.driftSlipFactor = 1;
                state.driftNeutralTime = 0;
                state.driftCounterTime = 0;
            }
        }

        const driftWeight = state.driftBlend * state.driftBlend * (3 - 2 * state.driftBlend);
        const drifting = state.driftActive && canContinue && driftWeight > 0.001; // VX_DRIFT_SESSION_V5

        //
        // Front-wheel state.steering belongs to the DRIVER.
        // The drift controller may control slip/yaw assistance,
        // but it must never lock the physical front wheels to state.driftSide.

        //
        // Normal driving keeps the original speed-sensitive state.steering.
        // Drift mode receives separate state.steering authority so the driver
        // can catch and control the slide even at high speed.

        const driftSpeedKmh = planarSpeed * 3.6;

        const highSpeedDriftBlend = clamp((driftSpeedKmh - 80) / 100, 0, 1);

        const driftMaxSteer = lerp(0.36, 0.3, highSpeedDriftBlend);

        //
        // During an active/transitioning drift the DRIVER owns the
        // physical front-wheel direction.
        //
        // A = guaranteed left state.steering target
        // D = guaranteed right state.steering target
        // no input = wheels may smoothly return toward center

        const brakeDriftSteering =
            brake && steerInput !== 0 && signedSpeed > -0.8 && planarSpeed >= DRIFT_CONFIG.exitSpeed;

        // Detect a real chassis/velocity mismatch independently of the
        // handbrake drift-session flag. This catches a developing slide and
        // the short tail after a drift session transitions out.
        const chassisLateralSpeed = velocity.x * -forward.z + velocity.z * forward.x;
        const chassisForwardSpeed = velocity.x * forward.x + velocity.z * forward.z;
        const physicalSlipAngle = Math.atan2(
            Math.abs(chassisLateralSpeed),
            Math.max(Math.abs(chassisForwardSpeed), 1)
        );
        const physicalSlide =
            planarSpeed >= DRIFT_CONFIG.entrySpeed &&
            physicalSlipAngle >= (6 * Math.PI) / 180;

        const driftSteeringEngaged =
            state.driftActive || driftWeight > 0.01 || brakeDriftSteering || physicalSlide;

        const driverIsSteering = steerInput !== 0;

        let availableSteer;

        if (driftSteeringEngaged && driverIsSteering) {
            // Never allow driftWeight or normal high-speed state.steering
            // reduction to collapse the driver's wheel angle.
            availableSteer = Math.max(maxSteer, driftMaxSteer);
        } else {
            // Outside active state.steering input preserve the normal
            // V3 transition behaviour.
            availableSteer = lerp(maxSteer, Math.max(maxSteer, driftMaxSteer), driftWeight);
        }

        const target = steerInput * availableSteer;

        // Strong response while the player is actively state.steering
        // during a drift. This prevents temporary straight-wheel
        // behaviour during drift state transitions.
        const driftSteeringResponse = lerp(22, 30, highSpeedDriftBlend);

        const steeringResponse =
            driftSteeringEngaged && driverIsSteering
                ? driftSteeringResponse
                : driftSteeringEngaged
                  ? 18
                  : 12;

        //
        // While a drift session is active, physical front-wheel
        // direction belongs completely to the DRIVER.
        //
        // The vehicle may be at any rotation relative to its velocity:
        // 90, 180, 270 or even 360 degrees.
        //
        // Drift trajectory/yaw assistance must never prevent A/D from
        // changing the actual front-wheel state.steering direction.
        if (driftSteeringEngaged && driverIsSteering) {
            // Directly apply the requested front-wheel direction throughout
            // an active drift, a direction transfer, and a measured slide.
            state.steering = steerInput * Math.max(maxSteer, driftMaxSteer);
        } else {
            // Preserve the existing smooth state.steering behaviour outside
            // active driver-controlled drifting.
            state.steering += (target - state.steering) * (1 - Math.exp(-steeringResponse * step));
        }

        if (supported) {
            roadUp.normalize();

            const tangent = physTangent.copy(forward).projectOnPlane(roadUp).normalize();

            const side = physSide.crossVectors(roadUp, tangent).normalize();

            const v = physVel.set(velocity.x, velocity.y, velocity.z);

            const lateral = v.dot(side);

            // Retain normal lateral grip outside drift.
            // Avoid fighting the trajectory controller.

            const driftTransition = state.driftActive || state.driftBlend > 0.01;

            const normalGrip = handbrake && !driftTransition ? 0.35 : 2.6;

            const dv =
                ((clamp(-lateral * (1 - Math.exp(-normalGrip * step)), -4 * step, 4 * step) *
                    grounded) /
                    4) *
                (1 - driftWeight);

            body.applyImpulse(side.multiplyScalar(spec.mass * dv), true);

            // Preserve existing ground-relative downforce.

            const aero =
                (spec.mass *
                    9.81 *
                    0.35 *
                    THREE.MathUtils.smoothstep(planarSpeed, 12, 55) *
                    grounded) /
                4;

            body.applyImpulse(physAero.copy(roadUp).multiplyScalar(-aero * step), true);

            if (!handbrake) {
                const traction = clamp(1 - Math.abs(lateral) / Math.max(planarSpeed, 3), 0.45, 1);

                force *= lerp(traction, 1, state.driftBlend);
            }
        }

        const driftTransition = state.driftActive || state.driftBlend > 0.01;

        const normalForce =
            driftThrottlePriority && speed < spec.speed ? spec.force : handbrake ? 0 : force;

        const driftForce =
            accelerate && speed < spec.speed ? spec.force * DRIFT_CONFIG.poweredDriftForce : 0;

        force = lerp(
            driftTransition && accelerate && speed < spec.speed ? spec.force : normalForce,
            driftForce,
            driftWeight
        );

        for (let i = 0; i < 4; i++) {
            const rear = i >= 2;

            const normalBrake = driftTransition
                ? accelerate
                    ? 0
                    : intentionalBraking
                      ? braking
                      : 2
                : handbrake && rear
                  ? 220
                  : braking;

            const wheelBrake = driftThrottlePriority
                ? 0
                : lerp(
                      normalBrake,
                      intentionalBraking ? braking : accelerate ? DRIFT_CONFIG.driftBrake : 12,
                      driftWeight
                  );

            const normalFriction = handbrake && rear && !driftTransition ? 0.9 : 2.2;

            const wheelGrip = lerp(
                normalFriction,
                rear ? DRIFT_CONFIG.rearGrip : DRIFT_CONFIG.frontGrip,
                driftWeight
            );

            const stiffness = lerp(
                1.15,
                rear ? DRIFT_CONFIG.rearStiffness : DRIFT_CONFIG.frontStiffness,
                driftWeight
            );

            controller.setWheelSteering(i, rear ? 0 : state.steering);

            controller.setWheelEngineForce(i, force / 4);

            controller.setWheelBrake(i, wheelBrake);

            controller.setWheelFrictionSlip(i, wheelGrip);

            controller.setWheelSideFrictionStiffness(i, stiffness);
        }

        controller.updateVehicle(step, undefined, 0x00010001);

        if (drifting && supported) {
            const normal = physNormal.set(0, 0, 0);
            let contacts = 0;

            for (let i = 0; i < 4; i++) {
                if (!controller.wheelIsInContact(i)) {
                    continue;
                }

                const n = controller.wheelContactNormal(i);

                if (n && n.y > 0.65) {
                    normal.add(physTmpN.set(n.x, n.y, n.z).normalize());

                    contacts++;
                }
            }

            if (contacts >= 2 && normal.lengthSq() > 0.01) {
                normal.normalize();

                const current = body.linvel();

                const worldVelocity = physVel.set(current.x, current.y, current.z);

                const surfaceVelocity = physSurfaceVel.copy(worldVelocity).projectOnPlane(normal);

                const surfaceSpeed = surfaceVelocity.length();

                if (surfaceSpeed > 3) {
                    const direction = physDir.copy(surfaceVelocity).normalize();

                    const turnRate = clamp(
                        DRIFT_CONFIG.maximumLateralAcceleration / surfaceSpeed,
                        0,
                        1.35
                    );

                    //
                    // At high speed the normal turnRate becomes smaller
                    // because it is divided by surfaceSpeed.
                    //
                    // That is correct for an established drift, but during
                    // an A <-> D direction transfer it can make the old
                    // velocity direction dominate for too long.
                    //
                    // Give the DRIVER temporary trajectory authority only
                    // while state.steering against the currently established
                    // drift direction.
                    //
                    // Normal same-direction drifting is untouched.

                    const changingDriftDirection =
                        steerInput !== 0 &&
                        Math.abs(state.driftDirection) > 0.05 &&
                        Math.sign(steerInput) !== Math.sign(state.driftDirection);

                    const highSpeedDirectionBlend = changingDriftDirection
                        ? THREE.MathUtils.smoothstep(surfaceSpeed * 3.6, 80, 160)
                        : 0;

                    // Blend the trajectory command toward the driver's
                    // requested side during a high-speed direction change.
                    //
                    // Do not instantly snap to steerInput; retain some
                    // existing drift trajectory for a smooth crossover.
                    const controlledDriftDirection = lerp(
                        state.driftDirection,
                        steerInput,
                        highSpeedDirectionBlend * 0.72
                    );

                    // During the crossover also prevent high speed from
                    // reducing trajectory authority too far.
                    const controlledTurnRate = lerp(
                        turnRate,
                        Math.max(turnRate, 0.58),
                        highSpeedDirectionBlend
                    );

                    const turn = controlledDriftDirection * controlledTurnRate * driftWeight * step;

                    const nextDirection = physNextDir.copy(direction).applyAxisAngle(normal, turn);

                    // Subtle speed scrub proportional to slip tightness; preserves sweeping drift momentum.
                    const scrubRate = 0.04 + 0.14 * Math.max(0, state.driftSlipFactor - 0.35);
                    const targetSpeed = Math.max(
                        DRIFT_CONFIG.exitSpeed,
                        surfaceSpeed * (1 - scrubRate * driftWeight * step)
                    );

                    const targetVelocity = physTargetVel
                        .copy(nextDirection)
                        .multiplyScalar(targetSpeed);

                    const correctedVelocity = physCorrectedVel
                        .copy(worldVelocity)
                        .sub(surfaceVelocity)
                        .add(targetVelocity);

                    body.setLinvel(correctedVelocity, true);

                    const q = body.rotation();
                    physQuat.set(q.x, q.y, q.z, q.w);

                    const chassisForward = physChassisFwd
                        .set(0, 0, 1)
                        .applyQuaternion(physQuat)
                        .projectOnPlane(normal)
                        .normalize();

                    const baseAngle = lerp(
                        DRIFT_CONFIG.minimumAngle,
                        DRIFT_CONFIG.maximumAngle,
                        clamp((surfaceSpeed - 10) / 35, 0, 1)
                    );
                    const angle = baseAngle * clamp(state.driftSlipFactor, 0.2, 1.0);

                    const desiredHeading = physDesiredHeading
                        .copy(nextDirection)
                        .applyAxisAngle(normal, state.driftSide * angle * driftWeight);

                    const cross = physCross.crossVectors(chassisForward, desiredHeading);

                    const headingError = Math.atan2(
                        cross.dot(normal),
                        clamp(chassisForward.dot(desiredHeading), -1, 1)
                    );

                    //
                    // At very large drift angles the chassis can become
                    // almost opposite to the velocity/desired heading.
                    //
                    // In that condition the heading controller can
                    // saturate and fight the driver's A/D state.steering.
                    //
                    // Preserve the normal drift controller at ordinary
                    // angles, but progressively reduce ONLY the heading
                    // correction at extreme angles while the driver is
                    // actively state.steering.
                    //
                    // This does not change physical wheel state.steering,
                    // state.driftSide, state.driftDirection, grip or the 28-degree
                    // normal assisted drift target.

                    const absoluteHeadingError = Math.abs(headingError);

                    const extremeDriftBlend =
                        steerInput !== 0
                            ? clamp(
                                  (absoluteHeadingError - (100 * Math.PI) / 180) /
                                      ((55 * Math.PI) / 180),
                                  0,
                                  1
                              )
                            : 0;

                    const headingAuthority = lerp(1.0, 0.18, extremeDriftBlend);

                    const desiredYaw = clamp(
                        state.driftDirection * turnRate * driftWeight +
                            headingError * DRIFT_CONFIG.headingResponse * headingAuthority,
                        -2.2,
                        2.2
                    );

                    const angular = body.angvel();

                    const omega = physOmega.set(angular.x, angular.y, angular.z);

                    const currentYaw = omega.dot(normal);

                    const correction =
                        clamp(
                            (desiredYaw - currentYaw) *
                                (1 - Math.exp(-DRIFT_CONFIG.yawResponse * step)),
                            -4.5 * step,
                            4.5 * step
                        ) * driftWeight;

                    omega.addScaledVector(normal, correction);

                    body.setAngvel(omega, true);
                }
            }
        }

        return force;
    }
    function afterStep(locked = false) {
        // Capture support even during the grid countdown, for the first
        // unlocked tick and for exact restoration after reconciliation.
        // Fresh contact normals after suspension update. No airborne correction.
        const roadUp = physRoadUp.set(0, 0, 0);
        let grounded = 0;
        for (let i = 0; i < 4; i++) {
            if (!controller.wheelIsInContact(i)) continue;
            const n = controller.wheelContactNormal(i);
            if (n && n.y > 0.65) {
                roadUp.add(physTmpN.set(n.x, n.y, n.z).normalize());
                grounded++;
            }
        }
        state.supportCount = grounded;
        state.supportX = roadUp.x;
        state.supportY = roadUp.y;
        state.supportZ = roadUp.z;
        if (locked) return;
        if (grounded >= 2 && roadUp.lengthSq() > 0.01) {
            roadUp.normalize();
            const q = body.rotation(),
                w = body.angvel();
            physQuat.set(q.x, q.y, q.z, q.w);
            const up = physUp.set(0, 1, 0).applyQuaternion(physQuat);
            const omega = physOmega.set(w.x, w.y, w.z);
            const yawRate = physYawRate.copy(roadUp).multiplyScalar(omega.dot(roadUp));
            const tiltRate = physTiltRate.copy(omega).sub(yawRate);
            const error = physError.crossVectors(up, roadUp);
            const angle = Math.acos(THREE.MathUtils.clamp(up.dot(roadUp), -1, 1));
            const risk = THREE.MathUtils.smoothstep(angle, 0.1, 0.55);
            // Critically damped-style angular feedback, bounded per physics step.
            const delta = physDelta
                .copy(error)
                .multiplyScalar(24 * risk)
                .addScaledVector(tiltRate, -(3 + 7 * risk))
                .multiplyScalar(step)
                .clampLength(0, 0.16);
            const result = yawRate.add(tiltRate).add(delta);
            body.setAngvel(result, true);
        }

    }
    function wallHit() {
        state.wallCooldown = 0.15;
        if (state.driftActive) {
            state.driftActive = false;
            state.driftConsumed = true;
        }
    }
    return { state, beforeStep, afterStep, wallHit,
        reset() { Object.assign(state, initialDynamics()); },
        restore(saved) { Object.assign(state, saved); }
    };
}
