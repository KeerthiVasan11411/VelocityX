import { captureBody, restoreBody } from "./networkState.js";
import { createVehicleChassis } from "./vehicleChassis.js";
import { PeerContacts } from "./peerContacts.js";
import { PHYSICS_DT } from "./vehicleDynamics.js";
import { ONLINE_DT } from "../multiplayer/authoritativeProtocol.js";
import { createVehicleEffects } from "../vehicles/vehicleEffects.js";
import { createCockpitSystem } from "../camera/cockpit.js";
import * as THREE from "three";

import { VEHICLES, loadVehicle, disposeVehicle } from "../vehicles/vehicleLoader.js";

import { VEHICLE_SPECS } from "../vehicles/vehicleConfig.js";

import { createPhysicsWorld } from "./vehiclePhysics.js";

export function createDrivingSystem({
    scene,
    camera,
    renderer,
    ultraGraphics,
    track,
    controls,
    race,
    onStart,
}) {
    let physics = null;
    let physicsPromise = null;
    let peerContacts = null, peerSampler = null;
    function preparePhysics() {
        if (physics) return Promise.resolve(physics);
        if (!physicsPromise) {
            physicsPromise = createPhysicsWorld(scene).then((prepared) => {
                physics = prepared;
                return physics;
            }).catch((error) => {
                physicsPromise = null;
                throw error;
            });
        }
        return physicsPromise;
    }
    let cockpitWarmupGeneration = 0;

    async function warmCockpitPrograms() {
        if (!renderer || !scene || !camera || !cockpit) return;

        const generation = ++cockpitWarmupGeneration;
        const activeCockpit = cockpit;

        try {
            // Let vehicle creation, physics and the headlight warm-up
            // settle before preparing first-person resources.
            await new Promise((resolve) => {
                if ("requestIdleCallback" in window) {
                    window.requestIdleCallback(
                        () => resolve(),
                        {
                            timeout: 1200,
                        }
                    );

                    return;
                }

                setTimeout(resolve, 300);
            });

            if (
                generation !== cockpitWarmupGeneration ||
                cockpit !== activeCockpit ||
                !vehicle
            ) {
                return;
            }

            // Allocate UltraGraphics cockpit resources first.
            ultraGraphics?.warmCockpitResources?.();

            // Compile the vehicle's cockpit-specific material variants.
            await activeCockpit.warmup?.(
                renderer,
                scene,
                camera
            );
        } catch (error) {
            // Optimization only. Gameplay must remain unaffected.
            
        }
    }
    // Compile the exact first-use headlight state during idle time,
    // including the local SpotLights that change Three.js light programs.
    let headlightWarmupGeneration = 0;

    async function warmHeadlightPrograms() {
        if (!renderer || !scene || !camera || !effects || !vehicle) return;

        const generation = ++headlightWarmupGeneration;
        const activeEffects = effects;
        const vehicleRoot = vehicle.root;

        try {
            await new Promise((resolve) => {
                if ("requestIdleCallback" in window) {
                    window.requestIdleCallback(() => resolve(), { timeout: 700 });
                    return;
                }

                setTimeout(resolve, 120);
            });

            if (
                generation !== headlightWarmupGeneration ||
                effects !== activeEffects ||
                vehicle?.root !== vehicleRoot
            ) {
                return;
            }

            await activeEffects.warmHeadlights?.(renderer, scene, camera);
        } catch (error) {
            // Optimization only. Gameplay must remain unaffected.
            
        }
    }
    let respawnGeneration = 0;
    let audioQueue = null,
        audioCollider = null,
        audioImpact = null,
        audioSerial = 0;
    let lastAuthoritativeImpact = -1;
    let vehicle = null;
    let effects = null;
    let cockpit = null;
    let body = null;
    let controller = null;

    let active = false;
    let loading = false;

    let cameraMode = "chase";
    let inspectionMode = false;


    let inspectionAnimation = null;

    const inspectionDuration = 1.2;

    function getInspectionTarget() {
        return vehicle.root.position.clone().add(new THREE.Vector3(0, vehicle.size.y * 0.55, 0));
    }

    // Road-relative adaptive chase camera.

    const CHASE_CONFIG = {
        roofOffset: 1.65,

        rearDistance: 4.4,

        targetHeight: 0.85,

        lookAhead: 5.0,

        pitchResponse: 3.0,

        maximumPitch: THREE.MathUtils.degToRad(30),

        slopeInfluence: 0.85,

        minimumRoadClearance: 1.5,

        obstacleMargin: 0.35,

        obstacleRecovery: 3.0,
    };
    const chase = {
        ready: false,

        y: 0,

        heading: 0,

        pitch: 0,

        clearance: 1,
    };

    const chaseForward = new THREE.Vector3();

    const chaseRawForward = new THREE.Vector3();

    const chaseRawUp = new THREE.Vector3();

    const chaseRoadNormal = new THREE.Vector3();

    const chaseRayDirection = new THREE.Vector3();

    const chaseAnchor = new THREE.Vector3();

    const chasePosition = new THREE.Vector3();

    const chaseTarget = new THREE.Vector3();

    function getThirdPersonPose(dt = 0, snap = true) {
        const p = vehicle.root.position;

        const size = vehicle.size;

        const rotation = vehicle.root.quaternion;

        const frameTime = THREE.MathUtils.clamp(dt, 0, 0.1);

        // ====================================================
        // VEHICLE HEADING
        // ====================================================

        chaseRawForward.set(0, 0, 1).applyQuaternion(rotation);

        chaseRawUp.set(0, 1, 0).applyQuaternion(rotation);

        const horizontal = Math.hypot(chaseRawForward.x, chaseRawForward.z);

        const heading =
            horizontal > 0.1 ? Math.atan2(chaseRawForward.x, chaseRawForward.z) : chase.heading;

        // ====================================================
        // ROAD INCLINATION
        // ====================================================

        let desiredPitch;

        let contacts = 0;

        chaseRoadNormal.set(0, 0, 0);

        if (controller) {
            for (let i = 0; i < 4; i++) {
                if (!controller.wheelIsInContact(i)) {
                    continue;
                }

                const normal = controller.wheelContactNormal(i);

                if (
                    !normal ||
                    !Number.isFinite(normal.x) ||
                    !Number.isFinite(normal.y) ||
                    !Number.isFinite(normal.z) ||
                    normal.y < 0.35
                ) {
                    continue;
                }

                chaseRoadNormal.x += normal.x;

                chaseRoadNormal.y += normal.y;

                chaseRoadNormal.z += normal.z;

                contacts++;
            }
        }

        if (contacts >= 2 && chaseRoadNormal.lengthSq() > 0.001 && chaseRawUp.y > 0.35) {
            chaseRoadNormal.normalize();

            // Calculate road slope along vehicle heading.

            const slope =
                -(chaseRoadNormal.x * Math.sin(heading) + chaseRoadNormal.z * Math.cos(heading)) /
                Math.max(0.15, chaseRoadNormal.y);

            const roadPitch = Math.atan(slope);

            const bodyPitch = Math.atan2(chaseRawForward.y, horizontal);

            // Prefer road inclination over suspension movement.

            desiredPitch = roadPitch * 0.85 + bodyPitch * 0.15;
        } else if (chaseRawUp.y > 0.5 && horizontal > 0.2) {
            // Limited body-pitch fallback.

            desiredPitch = THREE.MathUtils.clamp(
                Math.atan2(chaseRawForward.y, horizontal),
                -0.2,
                0.2
            );
        } else {
            // Stabilize the camera during rollovers.

            desiredPitch = 0;
        }

        desiredPitch = THREE.MathUtils.clamp(
            desiredPitch,

            -CHASE_CONFIG.maximumPitch,

            CHASE_CONFIG.maximumPitch
        );

        // ====================================================
        // SMOOTH CAMERA TRACKING
        // ====================================================

        const reset = snap || !chase.ready || Math.abs(p.y - chase.y) > 8;

        if (reset) {
            chase.y = p.y;

            chase.heading = heading;

            chase.pitch = desiredPitch;

            chase.clearance = 1;

            chase.ready = true;
        } else {
            const delta = Math.atan2(
                Math.sin(heading - chase.heading),

                Math.cos(heading - chase.heading)
            );

            const velocity = body?.linvel();

            const speed = velocity ? Math.hypot(velocity.x, velocity.z) * 3.6 : 0;

            const speedBlend = THREE.MathUtils.smoothstep(speed, 35, 150);

            const errorBlend = THREE.MathUtils.smoothstep(Math.abs(delta), 0.035, 0.35);

            const turnRate = 2.8 + 2.2 * speedBlend + 4.0 * errorBlend;

            chase.heading += delta * (1 - Math.exp(-turnRate * frameTime));

            const heightError = p.y - chase.y;

            const heightRate = 4 + Math.min(Math.abs(heightError) * 2, 8);

            chase.y += heightError * (1 - Math.exp(-heightRate * frameTime));

            chase.y = THREE.MathUtils.clamp(
                chase.y,

                p.y - 0.45,

                p.y + 0.45
            );

            chase.pitch +=
                (desiredPitch - chase.pitch) *
                (1 - Math.exp(-CHASE_CONFIG.pitchResponse * frameTime));
        }

        // ====================================================
        // ROAD-RELATIVE ADAPTIVE CAMERA
        // ====================================================

        chaseForward.set(Math.sin(chase.heading), 0, Math.cos(chase.heading));

        const distance = size.z / 2 + CHASE_CONFIG.rearDistance;

        const cameraHeight = size.y + CHASE_CONFIG.roofOffset;

        const targetHeight = size.y * CHASE_CONFIG.targetHeight;

        const roadPitch = chase.pitch * CHASE_CONFIG.slopeInfluence;

        const sinPitch = Math.sin(roadPitch);

        const cosPitch = Math.cos(roadPitch);

        // Rotate the camera offset relative to the road.
        // Uphill and downhill use the same geometry.

        const rearOffset = distance * cosPitch + cameraHeight * sinPitch;

        const verticalOffset = cameraHeight * cosPitch - distance * sinPitch;

        // Keep the camera attached to the interpolated
        // vehicle position without excessive vertical lag.

        const stableHeight = THREE.MathUtils.clamp(chase.y, p.y - 0.35, p.y + 0.35);

        chasePosition.set(p.x, stableHeight + verticalOffset, p.z);

        chasePosition.addScaledVector(chaseForward, -rearOffset);

        // ====================================================
        // REAR ROAD CLEARANCE
        // ====================================================

        const rearRoadHeight = roadHeight(chasePosition.x, chasePosition.z, chasePosition.y);

        if (rearRoadHeight !== null) {
            chasePosition.y = Math.max(
                chasePosition.y,

                rearRoadHeight + CHASE_CONFIG.minimumRoadClearance
            );
        }

        // Initial road-relative viewing target.

        const targetForward = CHASE_CONFIG.lookAhead * cosPitch - targetHeight * sinPitch;

        const targetVertical = targetHeight * cosPitch + CHASE_CONFIG.lookAhead * sinPitch;

        chaseTarget.set(p.x, stableHeight + targetVertical, p.z);

        chaseTarget.addScaledVector(chaseForward, targetForward);
        // ====================================================
        // ENVIRONMENT CAMERA COLLISION
        // ====================================================

        if (physics && body) {
            chaseAnchor.set(
                p.x,

                p.y + size.y * 0.85,

                p.z
            );

            chaseRayDirection.subVectors(
                chasePosition,

                chaseAnchor
            );

            const length = chaseRayDirection.length();

            if (length > 0.01) {
                chaseRayDirection.divideScalar(length);

                const ray = new physics.RAPIER.Ray(
                    chaseAnchor,

                    chaseRayDirection
                );

                const hit = physics.world.castRay(
                    ray,

                    length,

                    true,

                    undefined,

                    undefined,

                    undefined,

                    body
                );

                let allowed = 1;

                if (hit && Number.isFinite(hit.timeOfImpact)) {
                    allowed = THREE.MathUtils.clamp(
                        (hit.timeOfImpact - CHASE_CONFIG.obstacleMargin) / length,

                        0.01,

                        1
                    );
                }

                // Retract immediately when blocked.
                // Return smoothly when the obstacle clears.

                if (reset || allowed < chase.clearance) {
                    chase.clearance = allowed;
                } else {
                    chase.clearance +=
                        (allowed - chase.clearance) *
                        (1 - Math.exp(-CHASE_CONFIG.obstacleRecovery * frameTime));
                }

                chasePosition.copy(chaseAnchor).addScaledVector(
                    chaseRayDirection,

                    length * chase.clearance
                );
            }
        }

        // ====================================================
        // ====================================================

        // Use a stable reference point on the vehicle.

        const focusHeight = size.y * 0.55;

        const focusY = p.y + focusHeight;

        // Determine the approved flat-road framing angle.

        const baseFocusAngle = Math.atan2(
            focusHeight - cameraHeight,

            distance
        );

        const baseViewAngle = Math.atan2(
            targetHeight - cameraHeight,

            distance + CHASE_CONFIG.lookAhead
        );

        const framingAngle = baseViewAngle - baseFocusAngle;

        // Recalculate framing using the final camera
        // position after environment collision handling.

        const horizontalDistance = Math.max(
            0.1,

            Math.hypot(
                p.x - chasePosition.x,

                p.z - chasePosition.z
            )
        );

        const actualFocusAngle = Math.atan2(
            focusY - chasePosition.y,

            horizontalDistance
        );

        const viewAngle = THREE.MathUtils.clamp(
            actualFocusAngle + framingAngle,

            THREE.MathUtils.degToRad(-65),

            THREE.MathUtils.degToRad(35)
        );

        const viewDistance = horizontalDistance + CHASE_CONFIG.lookAhead;

        chaseTarget.copy(chasePosition);

        chaseTarget.addScaledVector(
            chaseForward,

            viewDistance
        );

        chaseTarget.y = chasePosition.y + Math.tan(viewAngle) * viewDistance;

        return {
            position: chasePosition.clone(),

            target: chaseTarget.clone(),
        };
    }

    function clearOrbitMomentum() {
        controls.enabled = false;

        const damping = controls.enableDamping;

        controls.enableDamping = false;
        controls.update();
        controls.enableDamping = damping;
    }

    function animateInspectionCamera(destination, destinationTarget, orbit, complete) {
        const position = camera.position.clone();

        const direction = camera.getWorldDirection(new THREE.Vector3());

        const center = getInspectionTarget();

        const fromTarget = position.clone().addScaledVector(direction, position.distanceTo(center));

        const from = new THREE.Spherical().setFromVector3(position.clone().sub(center));

        const to = new THREE.Spherical().setFromVector3(destination.clone().sub(center));

        const angle = Math.atan2(Math.sin(to.theta - from.theta), Math.cos(to.theta - from.theta));

        clearOrbitMomentum();

        camera.position.copy(position);

        camera.up.set(0, 1, 0);
        camera.lookAt(fromTarget);

        inspectionAnimation = {
            elapsed: 0,

            position,
            destination: destination.clone(),

            fromTarget,
            destinationTarget: destinationTarget.clone(),

            center,
            from,
            to,
            angle,
            orbit,
            complete,

            startFov: camera.fov,
            startNear: camera.near,
        };
    }

    function updateInspectionAnimation(dt) {
        const a = inspectionAnimation;

        if (!a) return false;

        a.elapsed += dt;

        const t = THREE.MathUtils.clamp(a.elapsed / inspectionDuration, 0, 1);

        const eased = t * t * (3 - 2 * t);

        if (a.orbit) {
            // Follow an arc around the vehicle.

            const spherical = new THREE.Spherical(
                THREE.MathUtils.lerp(a.from.radius, a.to.radius, eased),

                THREE.MathUtils.lerp(a.from.phi, a.to.phi, eased),

                a.from.theta + a.angle * eased
            );

            camera.position.setFromSpherical(spherical).add(a.center);
        } else {
            camera.position.lerpVectors(a.position, a.destination, eased);
        }

        const target = new THREE.Vector3().lerpVectors(a.fromTarget, a.destinationTarget, eased);

        camera.up.set(0, 1, 0);
        camera.lookAt(target);

        camera.fov = THREE.MathUtils.lerp(a.startFov, 60, eased);

        camera.near = THREE.MathUtils.lerp(a.startNear, 0.15, eased);

        camera.far = 70000;
        camera.updateProjectionMatrix();

        if (t >= 1) {
            camera.position.copy(a.destination);
            camera.lookAt(a.destinationTarget);

            inspectionAnimation = null;

            a.complete();
        }

        return true;
    }
    let previousView = "chase";
    const orbitLimits = {
        min: controls.minDistance,
        max: controls.maxDistance,
        polar: controls.maxPolarAngle,
        minPolar: controls.minPolarAngle,
        minAzimuth: controls.minAzimuthAngle,
        maxAzimuth: controls.maxAzimuthAngle,
        dampingFactor: controls.dampingFactor,
        rotateSpeed: controls.rotateSpeed,
        zoomSpeed: controls.zoomSpeed,
        rotate: controls.enableRotate,
        zoom: controls.enableZoom,
        pan: controls.enablePan,
    };

    let accumulator = 0;
    let dynamics = null;
    let networkPrediction = null;
    const renderCorrection = new THREE.Vector3();
    const rotationCorrection = new THREE.Quaternion();
    const correctionQuat = new THREE.Quaternion();
    const networkVisualPosition = new THREE.Vector3();
    let presentationAt = null;
    let startGeneration = 0;
    let travelled = 0;

    let step = PHYSICS_DT;

    // MOBILITY_RECOVERY
    let stuckTime = 0,
        tippedTime = 0,
        assistTime = 0;
    let safePose = null,
        safeTimer = 0;
    const mobilityUp = new THREE.Vector3();
    const mobilityForward = new THREE.Vector3();
    const mobilityRotation = new THREE.Quaternion();
    const mobilityYaw = new THREE.Quaternion();

    function clearMobility() {
        stuckTime = tippedTime = assistTime = safeTimer = 0;
        safePose = null;
    }

    function recoverMobility(pose) {
        respawnGeneration++;
        body.setTranslation(pose.position, true);
        body.setRotation(pose.rotation, true);
        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        dynamics.state.steering = 0;
        vehicle.root.position.copy(pose.position);
        vehicle.root.quaternion.copy(pose.rotation);
        previousPosition.copy(pose.position);
        synchronizePhysicsState();
        effects?.reset();
        stuckTime = tippedTime = assistTime = 0;
    }

    const roadCells = new Map();
    const cellSize = 24;
    for (const tri of track.roadTriangles) {
        const [a, b, c] = tri;
        for (
            let x = Math.floor(Math.min(a.x, b.x, c.x) / cellSize);
            x <= Math.floor(Math.max(a.x, b.x, c.x) / cellSize);
            x++
        )
            for (
                let z = Math.floor(Math.min(a.z, b.z, c.z) / cellSize);
                z <= Math.floor(Math.max(a.z, b.z, c.z) / cellSize);
                z++
            ) {
                const key = x + "," + z;
                if (!roadCells.has(key)) roadCells.set(key, []);
                roadCells.get(key).push(tri);
            }
    }
    function roadHeight(x, z, y) {
        let best = null,
            error = Infinity;
        for (const [a, b, c] of roadCells.get(
            Math.floor(x / cellSize) + "," + Math.floor(z / cellSize)
        ) || []) {
            const den = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
            if (Math.abs(den) < 1e-8) continue;
            const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / den;
            const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / den;
            if (u < -0.001 || v < -0.001 || u + v > 1.001) continue;
            const h = u * a.y + v * b.y + (1 - u - v) * c.y;
            if (Math.abs(h - y) < error) {
                best = h;
                error = Math.abs(h - y);
            }
        }
        return best;
    }
    let recoveryPose = null,
        recoveryTimer = 0;
    function rememberRecovery() {
        recoveryTimer += step;
        if (recoveryTimer < 0.25) return;
        recoveryTimer = 0;
        const p = body.translation(),
            q = body.rotation();
        const attitude = new THREE.Quaternion(q.x, q.y, q.z, q.w);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(attitude);
        if (up.y < 0.8) return;
        const h = roadHeight(p.x, p.z, p.y);
        if (h === null || Math.abs(p.y - h) > 1.2) return;
        for (let i = 0; i < 4; i++) {
            if (!controller.wheelIsInContact(i)) return;
            const c = controller.wheelContactPoint(i);
            if (!c) return;
            const rh = roadHeight(c.x, c.z, c.y);
            if (rh === null || Math.abs(rh - c.y) > 0.25) return;
        }
        const token = race?.recoveryToken(p);
        if (token === false) return;
        recoveryPose = {
            position: new THREE.Vector3(p.x, p.y + 0.15, p.z),
            rotation: attitude,
            token,
        };
    }
    function recoverTrack() {
        if (race?.online) { networkPrediction?.requestRecovery(); return; }
        if (!active || !body || inspectionMode || inspectionAnimation || race?.locked || !recoveryPose) return;
        resetTransientDrivingState();
        recoverMobility(recoveryPose);
        race?.onRecovery(body.translation(), recoveryPose.token);
        accumulator = 0;
        chase.ready = false;
        headReady = false;
        updateCamera(0, true);
    }
    function mobilityStep(force, handbrake) {
        const p = body.translation(),
            q = body.rotation(),
            v = body.linvel();
        const speed = Math.hypot(v.x, v.z);
        mobilityRotation.set(q.x, q.y, q.z, q.w);
        mobilityUp.set(0, 1, 0).applyQuaternion(mobilityRotation);
        mobilityForward.set(0, 0, 1).applyQuaternion(mobilityRotation);
        let contacts = 0;
        for (let i = 0; i < 4; i++) if (controller.wheelIsInContact(i)) contacts++;
        const upright = mobilityUp.y > 0.85;
        safeTimer += step;
        if (safeTimer >= 0.5 && upright && contacts === 4 && speed > 1.5 && Math.abs(v.y) < 2) {
            safeTimer = 0;
            safePose = {
                position: new THREE.Vector3(p.x, p.y + 0.35, p.z),
                rotation: mobilityYaw
                    .setFromAxisAngle(yAxis, Math.atan2(mobilityForward.x, mobilityForward.z))
                    .clone(),
            };
        }
        tippedTime = mobilityUp.y < 0.45 && speed < 3 ? tippedTime + step : 0;
        const trying = Math.abs(force) > 0 && !handbrake;
        stuckTime = trying && speed < 0.65 ? stuckTime + step : 0;
        if (!trying || speed > 1.5) assistTime = 0;
        if (stuckTime > 1.25 && assistTime === 0 && mobilityUp.y > 0.5 && contacts > 0) {
            // Automatic upward impulse disabled.
            assistTime = step;
        } else if (assistTime > 0) assistTime += step;
        if (
            tippedTime > 1.5 ||
            p.y < track.minY - (track.recoveryDrop ?? 30) ||
            Math.abs(p.x) > track.limit ||
            Math.abs(p.z) > track.limit
        ) {
            let pose = safePose;
            if (!pose || Math.hypot(p.x - pose.position.x, p.z - pose.position.z) > 40) {
                let nearest = null,
                    best = Infinity;
                for (const sample of track.samples) {
                    const d = (sample.p.x - p.x) ** 2 + (sample.p.z - p.z) ** 2;
                    if (d < best) {
                        best = d;
                        nearest = sample;
                    }
                }
                if (!nearest) return;
                pose = {
                    position: nearest.p.clone().add(new THREE.Vector3(0, 0.8, 0)),
                    rotation: mobilityYaw
                        .setFromAxisAngle(yAxis, Math.atan2(nearest.tangent.x, nearest.tangent.z))
                        .clone(),
                };
            }
            const target = recoveryPose || pose;
            recoverMobility(target);
            race?.onRecovery(body.translation(), target.token);
            safePose = null;
        }
    }

    const keys = new Set();

    const xAxis = new THREE.Vector3(1, 0, 0);
    const yAxis = new THREE.Vector3(0, 1, 0);
    const zAxis = new THREE.Vector3(0, 0, 1);

    const yaw = new THREE.Quaternion();
    const roll = new THREE.Quaternion();

    const cameraTarget = new THREE.Vector3();
    const cameraPosition = new THREE.Vector3();

    const previousPosition = new THREE.Vector3();

    // PHYSICS_INTERPOLATION_V1

    const previousPhysicsPosition = new THREE.Vector3();
    const currentPhysicsPosition = new THREE.Vector3();

    const previousPhysicsRotation = new THREE.Quaternion();
    const currentPhysicsRotation = new THREE.Quaternion();

    const previousWheelRotation = new Float64Array(4);
    const currentWheelRotation = new Float64Array(4);

    const previousSuspensionLength = new Float64Array(4);
    const currentSuspensionLength = new Float64Array(4);

    let wheelRestLength = 0.35;
    let wheelStaticEq = 0.26;

    let previousPhysicsSteering = 0;
    let currentPhysicsSteering = 0;

    // Scratch math objects to avoid per-step allocations
    const physForward = new THREE.Vector3();
    function synchronizePhysicsState(reset = true) {
        if (reset) dynamics?.reset();

        const p = body.translation();
        const q = body.rotation();

        currentPhysicsPosition.set(p.x, p.y, p.z);

        currentPhysicsRotation.set(q.x, q.y, q.z, q.w);

        previousPhysicsPosition.copy(currentPhysicsPosition);

        previousPhysicsRotation.copy(currentPhysicsRotation);

        previousPhysicsSteering = dynamics.state.steering;
        currentPhysicsSteering = dynamics.state.steering;

        for (let i = 0; i < 4; i++) {
            const angle = controller.wheelRotation(i) || 0;

            previousWheelRotation[i] = angle;
            currentWheelRotation[i] = angle;

            const susp = controller.wheelSuspensionLength(i) ?? wheelStaticEq;

            previousSuspensionLength[i] = susp;
            currentSuspensionLength[i] = susp;
        }
    }

    function capturePreviousPhysicsState() {
        previousPhysicsPosition.copy(currentPhysicsPosition);

        previousPhysicsRotation.copy(currentPhysicsRotation);

        previousPhysicsSteering = currentPhysicsSteering;

        previousWheelRotation.set(currentWheelRotation);

        previousSuspensionLength.set(currentSuspensionLength);
    }

    function captureCurrentPhysicsState() {
        const p = body.translation();
        const q = body.rotation();

        currentPhysicsPosition.set(p.x, p.y, p.z);

        currentPhysicsRotation.set(q.x, q.y, q.z, q.w);

        currentPhysicsSteering = dynamics.state.steering;

        for (let i = 0; i < 4; i++) {
            currentWheelRotation[i] = controller.wheelRotation(i) || 0;

            currentSuspensionLength[i] = controller.wheelSuspensionLength(i) ?? wheelStaticEq;
        }
    }

    let selectedCar = VEHICLES[0].id;
    let telemetry = { speed: 0, gear: "N", distance: "0.00 km" };
    function stationary() {

        if (!body) return false;

        const v = body.linvel();

        const horizontalSpeed = Math.hypot(v.x, v.z) * 3.6;

        return horizontalSpeed <= 1.0;
    }
    function leaveInspectionMode() {
        if (!inspectionMode) return;
        inspectionMode = false;
        controls.enabled = false;
        controls.minDistance = orbitLimits.min;
        controls.maxDistance = orbitLimits.max;
        controls.maxPolarAngle = orbitLimits.polar;
        controls.enablePan = orbitLimits.pan;
        controls.minPolarAngle = orbitLimits.minPolar;
        controls.minAzimuthAngle = orbitLimits.minAzimuth;
        controls.maxAzimuthAngle = orbitLimits.maxAzimuth;
        controls.dampingFactor = orbitLimits.dampingFactor;
        controls.rotateSpeed = orbitLimits.rotateSpeed;
        controls.zoomSpeed = orbitLimits.zoomSpeed;
        controls.enableRotate = orbitLimits.rotate;
        controls.enableZoom = orbitLimits.zoom;
        cameraMode = previousView;
        resetAllInputs();
        body?.wakeUp();
        accumulator = 0;
        if (body && controller) synchronizePhysicsState();
    }
    function toggleEngine() {
        if (race?.locked || race?.online) return;

        if (!active || loading || !body || inspectionAnimation) return;

        if (inspectionMode) {
            const pose = getThirdPersonPose();

            resetAllInputs();

            animateInspectionCamera(
                pose.position,
                pose.target,
                true,

                () => {
                    leaveInspectionMode();

                    resetAllInputs();

                    previousPosition.copy(vehicle.root.position);

                    touch.hidden = !matchMedia("(any-pointer: coarse)").matches;

                    updateCamera(0, true);
                }
            );

            return;
        }

        if (!stationary()) {
            

            return;
        }

        inspectionMode = true;
        stuckTime = tippedTime = assistTime = 0;
        previousView = cameraMode;

        const wasCockpit = cameraMode === "cockpit";

        resetAllInputs();
        accumulator = 0;

        body.setLinvel({ x: 0, y: 0, z: 0 }, true);

        body.setAngvel({ x: 0, y: 0, z: 0 }, true);

        for (let i = 0; i < 4; i++) {
            controller.setWheelEngineForce(i, 0);
            controller.setWheelBrake(i, 220);
        }

        synchronizePhysicsState();

        // Keep the visible vehicle pose unchanged.

        body.sleep();

        cameraMode = "chase";

        touch.hidden = true;

        const pose = getThirdPersonPose();

        const inspectionPosition = wasCockpit ? pose.position : camera.position.clone();

        const inspectionTarget = getInspectionTarget();

        animateInspectionCamera(
            inspectionPosition,
            inspectionTarget,
            false,

            () => {
                controls.target.copy(inspectionTarget);

                controls.minDistance = Math.max(vehicle.size.z * 0.85, 3);

                controls.maxDistance = 25;

                controls.minPolarAngle = 0.08;

                controls.maxPolarAngle = Math.PI / 2 - 0.02;

                controls.minAzimuthAngle = -Infinity;
                controls.maxAzimuthAngle = Infinity;

                controls.enableRotate = true;
                controls.enableZoom = true;
                controls.enablePan = false;

                controls.enableDamping = true;
                controls.dampingFactor = 0.08;

                controls.rotateSpeed = 0.85;
                controls.zoomSpeed = 0.9;

                controls.enabled = true;
                controls.update();
            }
        );
    }

    const touch = document.createElement("div");

    touch.id = "drive-touch";
    touch.hidden = true;

    touch.innerHTML = `
      <div class="vx-steer"><button type="button" data-key="KeyA" aria-label="Steer left"><svg viewBox="0 0 64 64"><path d="M39 16 22 32 39 48" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button type="button" data-key="KeyD" aria-label="Steer right"><svg viewBox="0 0 64 64"><path d="M25 16 42 32 25 48" fill="none" stroke="currentColor" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>
      <div class="vx-pedals"><button type="button" data-key="Space" aria-label="Handbrake"><svg viewBox="0 0 64 64"
     preserveAspectRatio="xMidYMid meet"
     fill="none"
     stroke="currentColor"
     stroke-width="2.8"
     stroke-linecap="round"
     stroke-linejoin="round"
     aria-hidden="true">

    <circle cx="32" cy="32" r="19"/>

    <path d="M9 16 A28 28 0 0 0 9 48"/>
    <path d="M55 16 A28 28 0 0 1 55 48"/>

    <path d="M26 43 V21 H33
             A6.5 6.5 0 0 1 33 34
             H26"/>
</svg></button><button type="button" data-key="KeyS" aria-label="Brake or reverse"><span class="vx-metal"><i></i><i></i><i></i><i></i><b></b></span></button><button type="button" data-key="KeyW" aria-label="Accelerator"><span class="vx-metal"><i></i><i></i><i></i><i></i><i></i><i></i><b></b></span></button></div>
    `;
    const mobileStyle = document.createElement("style");
    mobileStyle.textContent = `
    #drive-touch{bottom:max(10px,env(safe-area-inset-bottom));left:max(10px,env(safe-area-inset-left));right:max(10px,env(safe-area-inset-right));pointer-events:none;align-items:flex-end;z-index:90;user-select:none;-webkit-user-select:none}
    #drive-touch>div{display:flex;align-items:flex-end;gap:clamp(6px,1.5vw,14px);pointer-events:none}
    #drive-touch button{box-sizing:border-box;pointer-events:auto;display:grid;place-items:center;margin:0;padding:7px;color:white;background:#131b249f;border:1px solid #e1e8eeaa;box-shadow:inset 0 0 0 4px #ffffff0c;border-radius:50%;width:clamp(48px,19vh,84px);height:clamp(48px,19vh,84px);min-height:0;touch-action:none;-webkit-tap-highlight-color:transparent}
    #drive-touch svg{width:100%;height:100%;pointer-events:none}
    #drive-touch button[data-key=Space]{width:clamp(44px,13vh,58px);height:clamp(44px,13vh,58px)}
    #drive-touch button[data-key=KeyS],#drive-touch button[data-key=KeyW]{border-radius:12px;width:clamp(44px,13vw,62px);height:clamp(64px,20vh,86px)}
    #drive-touch button[data-key=KeyW]{height:clamp(88px,28vh,118px)}
    #drive-touch .vx-metal{display:flex;flex-direction:column;justify-content:space-evenly;width:100%;height:100%;border-radius:6px;background:linear-gradient(125deg,#c6cdd4,#68727c,#a4adb7);padding:5px;box-sizing:border-box;pointer-events:none}
    #drive-touch .vx-metal i{height:6px;background:#292f36;border-radius:2px}
    #drive-touch .vx-metal b{height:3px;background:#ff525b;margin:2px 5px}
    #drive-touch [data-key=KeyW] b{background:#75e4ad}
    #drive-touch button.vx-held{background:#42657ddd;border-color:white;box-shadow:inset 0 0 0 3px #ffffff55}
    body:not(.vx-hud-active) #drive-touch,body.vx-menu-open #drive-touch,body:has(#vx-multiplayer:not([hidden])) #drive-touch,body:has(#vx-loading:not([hidden])) #drive-touch{display:none!important}
    @media(pointer:coarse){#vx-motorsport .vx-instrument{left:50%;right:auto;bottom:8px;transform:translateX(-50%);width:100px;height:64px;background:#10151bcc;border-radius:8px}#vx-motorsport .vx-instrument>svg{display:none}#vx-motorsport .vx-reading{inset:4px 0 0;gap:0}#vx-motorsport .vx-reading b{font-size:24px}#vx-motorsport .vx-reading strong{font-size:14px}#vx-motorsport .vx-reading small:last-child{display:none}#vx-motorsport .vx-minimap{bottom:125px;width:76px;height:76px}}
    @media(pointer:coarse) and (orientation:portrait){#drive-touch>div{gap:4px}#drive-touch button{width:46px;height:46px}#vx-motorsport .vx-instrument{bottom:130px}}
    `;
    document.head.appendChild(mobileStyle);

    mobileStyle.textContent += `
        #drive-touch {
            position: fixed;
            overscroll-behavior: none;
            -webkit-user-select: none;
            user-select: none;
            touch-action: none;
            overscroll-behavior: none;
            -webkit-user-select: none;
            user-select: none;
            bottom: 8px;
            left: 8px;
            right: 8px;
            justify-content: space-between;
            z-index: 30;
            touch-action: none;
        }

        #drive-touch:not([hidden]) {
            display: flex;
        }

        #drive-touch button {
            min-height: 56px;
            touch-action: none;
            user-select: none;
        }


    `;

    document.body.appendChild(touch);

    const pressed = (...codes) => codes.some((code) => keys.has(code));

    const drivingKeys = new Set([
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "Space",
        "KeyC",
        "KeyR",
        "KeyT",
        "KeyL",
    ]);

    window.addEventListener("keydown", (event) => {
        if (!active) return;
        if (document.body.classList.contains("vx-menu-open")) return;
        if (!document.getElementById("vx-loading")?.hidden) return;
        if (!document.getElementById("vx-multiplayer")?.hidden) return;

        if (["INPUT", "SELECT", "TEXTAREA"].includes(event.target?.tagName)) return;

        if (!drivingKeys.has(event.code)) return;

        event.preventDefault();

        keyboardHeld.add(event.code);
        syncInput(event.code);

        if (event.repeat) return;

        if (event.code === "KeyC") toggleCamera();
        if (event.code === "KeyL") toggleLights();
        if (event.code === "KeyR") reset();
        if (event.code === "KeyT") recoverTrack();
    });

    window.addEventListener("keyup", (event) => {
        keyboardHeld.delete(event.code);
        syncInput(event.code);
    });

    const heldPointers = new Map();
    const keyboardHeld = new Set();

    const touchButtons = Array.from(touch.querySelectorAll("button[data-key]"));

    function canUseTouch() {
        return (
            active &&
            !inspectionMode &&
            !touch.hidden &&
            !document.hidden &&
            !document.body.classList.contains("vx-menu-open")
        );
    }

    function syncInput(code) {
        const touchHeld = Array.from(heldPointers.values()).some(
            (button) => button.dataset.key === code
        );

        if (touchHeld || keyboardHeld.has(code)) {
            keys.add(code);
        } else {
            keys.delete(code);
        }
    }

    function syncButton(button) {
        const held = Array.from(heldPointers.values()).includes(button);

        button.classList.toggle("vx-held", held);
    }

    function releasePointer(pointerId) {
        const button = heldPointers.get(pointerId);

        if (!button) return;

        heldPointers.delete(pointerId);

        syncButton(button);
        syncInput(button.dataset.key);

        try {
            if (button.hasPointerCapture(pointerId)) {
                button.releasePointerCapture(pointerId);
            }
        } catch (error) {
            // Pointer may already have been released.
        }
    }

    function releaseTouch() {
        const pointers = Array.from(heldPointers.keys());

        for (const pointerId of pointers) {
            releasePointer(pointerId);
        }

        for (const button of touchButtons) {
            button.classList.remove("vx-held");
        }
    }

    function resetTransientDrivingState() {
        dynamics?.reset();
    }

    function resetAllInputs(reason = "explicit") {
        vxReleaseAllFingers();
        keyboardHeld.clear();
        releaseTouch();
        keys.clear();
        if (!networkPrediction) resetTransientDrivingState();
    }

    for (const button of touchButtons) {
        const code = button.dataset.key;

        button.style.touchAction = "none";
        button.style.userSelect = "none";
        button.style.webkitUserSelect = "none";
        button.style.webkitTouchCallout = "none";

        button.addEventListener(
            "pointerdown",
            (event) => {
                if (event.pointerType === "touch") return;
                if (!canUseTouch()) return;

                if (event.pointerType === "mouse" && event.button !== 0) return;

                event.preventDefault();
                event.stopPropagation();

                releasePointer(event.pointerId);

                heldPointers.set(event.pointerId, button);

                syncInput(code);
                syncButton(button);

                try {
                    button.setPointerCapture(event.pointerId);
                } catch (error) {
                    // Global release listeners remain available.
                }
            },
            { passive: false }
        );

        button.addEventListener("lostpointercapture", (event) => {
            if (heldPointers.get(event.pointerId) === button) {
                releasePointer(event.pointerId);
            }
        });

        button.addEventListener("dragstart", (event) => {
            event.preventDefault();
        });
    }

    // One capture-phase touch controller owns all five driving buttons.
    // Finger identity is independent of move target, so steering/pedal holds coexist.
    const vxFingers = new Map();
    const vxCancelGrace = new Map();
    const vxPrefix = "vx-touch:";
    const vxFingerId = (identifier) => vxPrefix + identifier;

    function vxApplyFingers() {
        const eligible = canUseTouch();
        for (const [id, btn] of vxFingers) {
            if (!eligible) break;
            if (heldPointers.get(id) !== btn) heldPointers.set(id, btn);
        }
        if (!eligible) return;
        for (const btn of touchButtons) {
            syncInput(btn.dataset.key);
            syncButton(btn);
        }
    }

    function vxCancelGraceEnd(id) {
        const timer = vxCancelGrace.get(id);
        if (timer !== undefined) {
            clearTimeout(timer);
            vxCancelGrace.delete(id);
        }
    }

    function vxStopFinger(id) {
        vxCancelGraceEnd(id);
        vxFingers.delete(id);
        releasePointer(id);
    }

    function vxReleaseAllFingers() {
        for (const id of Array.from(vxFingers.keys())) vxStopFinger(id);
    }

    function vxButtonAt(x, y) {
        // Hit-test rectangles rather than relying on event.target, which can
        // belong to a nested SVG or another finger's original touch target.
        for (const btn of touchButtons) {
            const r = btn.getBoundingClientRect();
            if (x >= r.left - 3 && x <= r.right + 3 && y >= r.top - 3 && y <= r.bottom + 3)
                return btn;
        }
        return null;
    }

    window.addEventListener(
        "touchstart",
        (event) => {
            if (!canUseTouch()) return;
            let consumed = false;
            for (const finger of event.changedTouches) {
                const btn = vxButtonAt(finger.clientX, finger.clientY);
                if (!btn) continue;
                consumed = true;
                const id = vxFingerId(finger.identifier);
                vxStopFinger(id);
                vxFingers.set(id, btn);
                heldPointers.set(id, btn);
            }
            if (consumed) {
                if (event.cancelable) event.preventDefault();
                vxApplyFingers();
            }
        },
        { capture: true, passive: false }
    );

    window.addEventListener(
        "touchmove",
        (event) => {
            if (!vxFingers.size) return;
            // Prevent pinch, scroll and selection when any driving finger is active.
            if (event.cancelable) event.preventDefault();
            if (!canUseTouch()) {
                vxReleaseAllFingers();
                return;
            }
            vxApplyFingers();
        },
        { capture: true, passive: false }
    );

    window.addEventListener(
        "touchend",
        (event) => {
            let consumed = false;
            for (const finger of event.changedTouches) {
                const id = vxFingerId(finger.identifier);
                if (!vxFingers.has(id)) continue;
                consumed = true;
                vxStopFinger(id);
            }
            if (consumed && event.cancelable) event.preventDefault();
        },
        { capture: true, passive: false }
    );

    window.addEventListener(
        "touchcancel",
        (event) => {
            for (const finger of event.changedTouches) {
                const id = vxFingerId(finger.identifier);
                if (!vxFingers.has(id)) continue;
                // Android may cancel a finger during simultaneous-button gestures.
                // Give a short, strictly bounded grace period rather than instantly
                // dropping steering/throttle. Do not latch acceleration indefinitely.
                vxCancelGraceEnd(id);
                vxCancelGrace.set(
                    id,
                    setTimeout(() => vxStopFinger(id), 240)
                );
            }
            if (event.cancelable && vxFingers.size) event.preventDefault();
        },
        { capture: true, passive: false }
    );

    // Invalidate pending grace holds on a genuinely new touch of the same ID.
    // The browser can reuse numeric touch identifiers after a cancellation.
    function vxSyncFromPhysicalTouches(event) {
        if (!vxFingers.size) return;
        const physical = new Set(Array.from(event.touches, (t) => vxFingerId(t.identifier)));
        for (const id of vxFingers.keys()) {
            if (!physical.has(id) && !vxCancelGrace.has(id)) vxStopFinger(id);
        }
    }
    window.addEventListener("touchmove", vxSyncFromPhysicalTouches, {
        capture: true,
        passive: true,
    });

    // Block scroll/zoom browser gestures on the driving surface, not in menus.
    const vxGestureStyle = document.createElement("style");
    vxGestureStyle.textContent =
        "html.vx-driving-touch-active,html.vx-driving-touch-active body{" +
        "touch-action:none!important;overscroll-behavior:none!important;}" +
        "html.vx-driving-touch-active #drive-touch," +
        "html.vx-driving-touch-active #drive-touch *{" +
        "touch-action:none!important;-webkit-user-select:none!important;user-select:none!important;}";
    document.head.appendChild(vxGestureStyle);

    window.addEventListener(
        "pointerup",
        (event) => {
            releasePointer(event.pointerId);
        },
        true
    );

    window.addEventListener(
        "pointercancel",
        (event) => {
            releasePointer(event.pointerId);
        },
        true
    );

    window.addEventListener(
        "pointermove",
        (event) => {
            if (event.pointerType === "mouse" && event.buttons === 0) {
                releasePointer(event.pointerId);
            }
        },
        true
    );

    window.addEventListener("blur", () => {
        keyboardHeld.clear();
        for (const code of drivingKeys) syncInput(code);
        if (document.hidden) resetAllInputs("hidden-on-blur");
    });

    window.addEventListener("pagehide", () => {
        vxReleaseAllFingers("pagehide");
        resetAllInputs("pagehide");
    });

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) resetAllInputs("visibility-hidden");
    });

    // Fullscreen transitions and orientation changes do not prove fingers lifted.
    // Keep current held inputs unless the document actually becomes hidden.
    document.addEventListener("fullscreenchange", () => {
        if (document.hidden) resetAllInputs("fullscreen-hidden");
    });
    document.addEventListener("webkitfullscreenchange", () => {
        if (document.hidden) resetAllInputs("webkit-fullscreen-hidden");
    });
    window.addEventListener("orientationchange", () => {
        if (document.hidden) resetAllInputs("orientation-hidden");
    });

    touch.addEventListener("contextmenu", (event) => {
        event.preventDefault();
    });

    new MutationObserver(() => {
        if (!canUseTouch()) releaseTouch();
    }).observe(document.body, {
        attributes: true,
        attributeFilter: ["class"],
    });

    new MutationObserver(() => {
        if (touch.hidden) releaseTouch();
    }).observe(touch, {
        attributes: true,
        attributeFilter: ["hidden"],
    });

    function removeCurrentVehicle() {

        if (!vehicle) return;

        if (controller) {
            physics.world.removeVehicleController(controller);
        }

        if (body) {
            physics.world.removeRigidBody(body);
        }

        cockpit?.dispose();
        cockpit = null;
        effects?.dispose();
        effects = null;
        disposeVehicle(vehicle);

        controller = null;
        body = null;
        vehicle = null;
    }

    function reset(initial = false) {
        if (race?.online && initial !== true) return;
        if (!body || !vehicle || inspectionMode) return;
        clearMobility();

        recoveryPose = null;
        recoveryTimer = 0;
        race?.reset();
        const frame = track.getFrame(90);

        const position = frame.p.clone().addScaledVector(frame.normal, 0);

        position.y += 0.55;

        const heading = Math.atan2(frame.tangent.x, frame.tangent.z);

        yaw.setFromAxisAngle(yAxis, heading);

        respawnGeneration++;
        body.setTranslation(position, true);
        body.setRotation(yaw, true);

        body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        body.setAngvel({ x: 0, y: 0, z: 0 }, true);

        dynamics.state.steering = 0;
        accumulator = 0;

        vehicle.root.position.copy(position);
        vehicle.root.quaternion.copy(yaw);

        recoveryPose = {
            position: position.clone(),
            rotation: yaw.clone(),
            token: race?.recoveryToken(position),
        };
        previousPosition.copy(position);
        synchronizePhysicsState();
        effects?.reset();
        updateCamera(0, true);
    }

    async function start(network = false) {
        if (race?.online && network !== true) return;

        if (inspectionAnimation) return;

        if (loading) return;
        leaveInspectionMode();

        loading = true;
        const generation = ++startGeneration;

        let next = null;

        try {
            await preparePhysics();
            if (generation !== startGeneration) return;

            next = await loadVehicle(selectedCar);
            if (generation !== startGeneration) { disposeVehicle(next); return; }

            const { RAPIER } = physics;


            removeCurrentVehicle();

            vehicle = next;
            effects = createVehicleEffects(scene, vehicle);
            cockpit = createCockpitSystem(vehicle, track);
            next = null;

            // Shift first-use shader compilation away from the player's first L press.
            void warmHeadlightPrograms();

            // Prepare first-person resources before the player's first C press.
            void warmCockpitPrograms();

            step = network ? ONLINE_DT : PHYSICS_DT;
            physics.world.timestep = step;
            const chassis = createVehicleChassis(physics, vehicle);
            ({ body, controller, collider: audioCollider, dynamics, wheelRestLength, wheelStaticEq } = chassis);
            audioQueue ??= new RAPIER.EventQueue(true);
            audioImpact = null;
            lastAuthoritativeImpact = -1;

            scene.add(vehicle.root);

            active = true;
            travelled = 0;

            resetAllInputs();

            controls.enabled = false;

            touch.hidden = !matchMedia("(any-pointer: coarse)").matches;

            onStart();

            reset(true);
        } catch (error) {
            if (next) disposeVehicle(next);

            

            if (generation !== startGeneration) return;
            stop();
            throw error;
        } finally {
            loading = false;
        }
    }

    function stop() {
        peerContacts?.clear();
        peerContacts = null;
        peerSampler = null;
        startGeneration++;
        networkPrediction = null;
        renderCorrection.set(0, 0, 0);
        rotationCorrection.identity();
        presentationAt = null;
        race?.stop();

        inspectionAnimation = null;
        leaveInspectionMode();
        effects?.hide();

        active = false;
        document.documentElement.classList.remove("vx-driving-touch-active");

        resetAllInputs();

        touch.hidden = true;

        if (vehicle) {
            vehicle.root.visible = false;
        }

        camera.near = 0.5;
        camera.fov = 60;
        camera.far = 70000;

        camera.updateProjectionMatrix();
    }

    function toggleLights() {
        if (!active || !effects) return;
        if (document.body.classList.contains("vx-menu-open")) return;

        effects.setHeadlights(!effects.headlightsEnabled);
    }

    function toggleCamera() {
        if (inspectionMode) return;

        if (!active) return;

        cameraMode = cameraMode === "cockpit" ? "chase" : "cockpit";

        updateCamera(0, true);
    }

    const head = new THREE.Quaternion();
    const headRaw = new THREE.Quaternion();
    const headYaw = new THREE.Quaternion();
    const headTilt = new THREE.Quaternion();
    const headForward = new THREE.Vector3();
    const cockpitLookOffset = new THREE.Vector3();
    const headView = new THREE.Quaternion();
    let headReady = false;
    function updateCamera(dt, snap = false) {
        if (cameraMode !== "cockpit" || inspectionMode) headReady = false;

        if (inspectionMode && !snap) return;

        if (!vehicle) return;
        const previousNear = camera.near;
        const previousFov = camera.fov;
        const previousFar = camera.far;
        const root = vehicle.root;

        root.updateMatrixWorld(true);

        if (cameraMode === "cockpit") {
            chase.ready = false;
            // Preserve the approved Vehicle Lab angle.

            const cockpitProfile = vehicle.cockpitProfile ?? {
                lookY: -0.35,
                lookDistance: 10,
                fov: 75,
            };

            camera.near = 0.015;
            camera.fov = cockpitProfile.fov;
            camera.far = 3000;

            cameraPosition.copy(vehicle.eye);

            cameraTarget
                .copy(vehicle.eye)
                .add(cockpitLookOffset.set(0, cockpitProfile.lookY, cockpitProfile.lookDistance));

            root.localToWorld(cameraPosition);
            root.localToWorld(cameraTarget);

            camera.position.copy(cameraPosition);

            // Keep eye position attached to the cockpit; filter pitch and roll only.
            headRaw.copy(root.quaternion);
            headForward.set(0, 0, 1).applyQuaternion(headRaw);
            headYaw.setFromAxisAngle(yAxis, Math.atan2(headForward.x, headForward.z));
            headTilt.copy(headYaw).invert().multiply(headRaw);
            if (!headReady || snap || dt <= 0) {
                head.copy(headTilt);
                headReady = true;
            } else {
                head.slerp(headTilt, 1 - Math.exp(-9 * dt));
                // Bound head motion relative to the cabin to avoid clipping.
                const error = head.angleTo(headTilt);
                const limit = THREE.MathUtils.degToRad(3);
                if (error > limit) head.slerp(headTilt, 1 - limit / error);
            }
            headView.copy(headYaw).multiply(head);
            camera.up.set(0, 1, 0).applyQuaternion(headView);
            cameraTarget
                .copy(cameraPosition)
                .add(
                    headForward
                        .set(0, cockpitProfile.lookY, cockpitProfile.lookDistance)
                        .applyQuaternion(headView)
                );
            camera.lookAt(cameraTarget);
        } else {
            camera.near = 0.15;
            camera.fov = 60;
            camera.far = 70000;

            const pose = getThirdPersonPose(dt, snap);
            camera.position.copy(pose.position);
            cameraTarget.copy(pose.target);

            camera.up.set(0, 1, 0);
            camera.lookAt(cameraTarget);
        }
        if (
            previousNear !== camera.near ||
            previousFov !== camera.fov ||
            previousFar !== camera.far
        ) {
            camera.updateProjectionMatrix();
        }
    }

    function readControls() {
        return {
            accelerate: pressed("KeyW", "ArrowUp"),
            brake: pressed("KeyS", "ArrowDown"),
            left: pressed("KeyA", "ArrowLeft"),
            right: pressed("KeyD", "ArrowRight"),
            handbrake: pressed("Space"),
            headlights: !!effects?.headlightsEnabled,
        };
    }
    function physicsStep(input = readControls(), locked = !!race?.locked, replay = false) {
        capturePreviousPhysicsState();
        const force = dynamics.beforeStep(input, locked);
        physics.world.step(audioQueue);
        const spec = VEHICLE_SPECS[vehicle.config.id];
        audioQueue.drainContactForceEvents((event) => {
            if (!audioCollider) return;
            const h = audioCollider.handle;
            const a = event.collider1(),
                b = event.collider2();
            if (a !== h && b !== h) return;
            const n = event.maxForceDirection();
            if (Math.abs(n.y) > 0.85) return;
            const strength = (event.totalForceMagnitude() * step) / Math.max(1, spec.mass);
            const now = performance.now();
            const peerContact = peerContacts?.isCollider(a === h ? b : a);
            if (!peerContact && Math.abs(n.y) < 0.5 && strength >= 1.1) {
                dynamics.wallHit();
            }
            // The authoritative impact event is the source for peer crash audio.
            if (peerContact || replay || strength < 0.35) return;
            if (audioImpact && now - audioImpact.time < 120 && strength <= audioImpact.strength)
                return;
            audioImpact = { serial: ++audioSerial, strength, peer: false, time: now };
        });
        dynamics.afterStep(locked);
        if (!locked && !replay && !networkPrediction) {
            mobilityStep(force, input.handbrake);
            rememberRecovery();
        }
        if (!replay) race?.tick(step, body.translation(), body.linvel());
        captureCurrentPhysicsState();
    }

    function update(dt, paused = false) {
        if (!active || !vehicle || !body) return;
        document.documentElement.classList.toggle("vx-driving-touch-active", canUseTouch());
        if (!canUseTouch() && vxFingers.size) vxReleaseAllFingers();
        vxApplyFingers();
        if (updateInspectionAnimation(dt)) return;

        if (inspectionMode) {
            controls.enabled = true;
            controls.update();
            telemetry = { speed: 0, gear: "P", distance: (travelled / 1000).toFixed(2) + " km" };
            cockpit?.update(dt, { speed: 0, gear: "P", travelled, cockpit: false });
            effects?.update(dt, {
                controller,
                velocity: { x: 0, y: 0, z: 0 },
                speed: 0,
                signedSpeed: 0,
                accelerate: false,
                brake: pressed("KeyS", "ArrowDown"),
                handbrake: pressed("Space"),
            });
            return;
        }

        if (networkPrediction) {
            const now = performance.now();
            const presentationDt = presentationAt === null ? dt : Math.min(0.067, (now - presentationAt) / 1000);
            presentationAt = now;
            const decay = Math.exp(-presentationDt * 10);
            // Decay the OLD debt before rollback. A correction added by this
            // frame's reconciliation must be preserved on its first render.
            renderCorrection.multiplyScalar(decay);
            rotationCorrection.slerp(correctionQuat.identity(), 1 - decay);
            networkPrediction.advance(paused
                ? { headlights: !!effects?.headlightsEnabled } : readControls());
            accumulator = 0;
        } else if (!race?.online) {
            accumulator = Math.min(accumulator + dt, step * 8);
            while (accumulator >= step) {
                physicsStep();
                accumulator -= step;
            }
        }

        const position = body.translation();

        const alpha = networkPrediction ? networkPrediction.renderAlpha : THREE.MathUtils.clamp(accumulator / step, 0, 1);

        vehicle.root.position.lerpVectors(previousPhysicsPosition, currentPhysicsPosition, alpha);

        vehicle.root.quaternion.slerpQuaternions(
            previousPhysicsRotation,
            currentPhysicsRotation,
            alpha
        );

        if (networkPrediction) {
            networkVisualPosition.copy(vehicle.root.position);
            // Nearby peers receive this same transform, keeping the displayed
            // hull separation while corrections fade instead of snapping.
            vehicle.root.position.add(renderCorrection);
            vehicle.root.quaternion.premultiply(rotationCorrection).normalize();
        }

        const visualSteering = THREE.MathUtils.lerp(
            previousPhysicsSteering,
            currentPhysicsSteering,
            alpha
        );

        // Animate wheels using actual suspension
        // rotation and steering values from Rapier.

        for (let i = 0; i < 4; i++) {
            const wheel = vehicle.wheels[i];

            const spin = THREE.MathUtils.lerp(
                previousWheelRotation[i],
                currentWheelRotation[i],
                alpha
            );

            const suspLen = THREE.MathUtils.lerp(
                previousSuspensionLength[i],
                currentSuspensionLength[i],
                alpha
            );

            const suspDelta = THREE.MathUtils.clamp(
                wheelStaticEq - suspLen,
                -wheelRestLength * 0.65,
                wheelRestLength * 0.65
            );

            if (wheel.basePosition && wheel.upAxis) {
                wheel.object.position
                    .copy(wheel.basePosition)
                    .addScaledVector(wheel.upAxis, suspDelta);
            }

            yaw.setFromAxisAngle(yAxis, i < 2 ? visualSteering : 0);

            roll.setFromAxisAngle(xAxis, wheel.right ? -spin : spin);

            wheel.object.quaternion.copy(yaw).multiply(wheel.baseQuaternion).multiply(roll);
        }

        roll.setFromAxisAngle(zAxis, -visualSteering * 2.5);

        vehicle.steering.quaternion.copy(vehicle.steeringBase).multiply(roll);

        if (!race?.online && position.y < track.minY - (track.recoveryDrop ?? 30)) {
            recoverTrack();
            return;
        }

        travelled += previousPosition.distanceTo(vehicle.root.position);

        previousPosition.copy(vehicle.root.position);

        const v = body.linvel();

        const speed = Math.hypot(v.x, v.z) * 3.6;

        const forward = physForward.set(0, 0, 1).applyQuaternion(vehicle.root.quaternion);

        const signedSpeed = v.x * forward.x + v.z * forward.z;

        telemetry = {
            speed: Math.round(speed),
            gear: speed < 1 ? "N" : signedSpeed < 0 ? "R" : "D",
            distance: (travelled / 1000).toFixed(2) + " km",
        };

        cockpit?.update(dt, {
            speed,
            gear: speed < 1 ? "N" : signedSpeed < 0 ? "R" : "D",
            travelled,
            cockpit: cameraMode === "cockpit",
        });

        effects?.update(dt, {
            controller,
            velocity: v,
            speed,
            signedSpeed,
            accelerate: pressed("KeyW", "ArrowUp"),
            brake: pressed("KeyS", "ArrowDown"),
            handbrake: pressed("Space"),
        });

        updateCamera(dt);
    }

    return {
        preparePhysics,
        start,
        stop,
        update,

        setNetworkPrediction(prediction) {
            networkPrediction = prediction;
        },
        configureNetworkPeers(sampler) {
            peerContacts?.clear();
            peerContacts = new PeerContacts(physics, audioCollider);
            peerSampler = sampler;
        },
        addNetworkPeer(id, car) { peerContacts?.add(id, car); },
        removeNetworkPeer(id) { peerContacts?.remove(id); },
        networkPeerVisual(id, buffered) {
            if (!networkPrediction || !body || !peerContacts) return buffered;
            return peerContacts.visual(id, networkPrediction.renderAlpha, networkVisualPosition, buffered, renderCorrection, rotationCorrection);
        },
        get networkLocalState() {
            if (!networkPrediction || !body || !dynamics) return null;
            const state = captureBody({ body, dynamics }, respawnGeneration);
            return { p: state.p, v: state.v, steering: state.dynamics.steering, nearContact: !!peerContacts?.nearContact };
        },
        get predictionAdapter() {
            return {
                capture: () => captureBody({ body, dynamics }, respawnGeneration),
                restore(state) {
                    respawnGeneration = state.generation;
                    restoreBody({ body, dynamics, world: physics.world }, state);
                    peerContacts?.rebase();
                    synchronizePhysicsState(false);
                },
                step(input, locked, replay, tick) {
                    if (peerSampler && peerContacts) peerContacts.step(tick, body.translation(), peerSampler);
                    physicsStep(input, locked, replay);
                    peerContacts?.afterStep();
                },
                progress: (progress) => race?.applyStandings(progress, body.translation()),
                impact(impact) {
                    if (!impact || impact.serial <= lastAuthoritativeImpact) return;
                    lastAuthoritativeImpact = impact.serial;
                    audioImpact = { serial: ++audioSerial, strength: impact.strength, peer: true, time: performance.now() };
                },
                correctVisual(before, after, hard) {
                    const delta = new THREE.Vector3().fromArray(before.p).sub(new THREE.Vector3().fromArray(after.p));
                    if (hard || delta.length() > 10) {
                        renderCorrection.set(0, 0, 0);
                        rotationCorrection.identity();
                        effects?.reset();
                        chase.ready = headReady = false;
                        return;
                    }
                    renderCorrection.add(delta).clampLength(0, 4);
                    rotationCorrection.multiply(new THREE.Quaternion().fromArray(before.q)
                        .multiply(new THREE.Quaternion().fromArray(after.q).invert())).normalize();
                    const angle = rotationCorrection.angleTo(correctionQuat.identity());
                    if (angle > 0.4) rotationCorrection.slerp(correctionQuat.identity(), 1 - 0.4 / angle);
                },
            };
        },
        get selectedCar() {
            return selectedCar;
        },
        selectCar(id) {
            if (!VEHICLES.some((v) => v.id === id)) throw Error("Selected vehicle unavailable");
            selectedCar = id;
        },
        get telemetry() {
            return telemetry;
        },
        get headlightsEnabled() {
            return !!effects?.headlightsEnabled;
        },
        get engineLabel() {
            return inspectionAnimation
                ? inspectionMode
                    ? "STOPPING..."
                    : "STARTING..."
                : inspectionMode
                  ? "START ENGINE"
                  : "STOP ENGINE";
        },
        actionDisabled(action) {
            return (
                !active ||
                (action === "engine-toggle" && (loading || !!inspectionAnimation || !!race?.online)) ||
                (["camera", "reset"].includes(action) && inspectionMode) ||
                (action === "reset" && !!race?.online)
            );
        },
        performAction(action) {
            if (this.actionDisabled(action)) return;
            ({
                camera: toggleCamera,
                recover: recoverTrack,
                reset,
                "engine-toggle": toggleEngine,
                lights: toggleLights,
            })[action]?.();
        },
        get audioState() {
            if (!active || !vehicle || !body || !controller) return null;
            const v = body.linvel(),
                p = body.translation();
            const f = physForward.set(0, 0, 1).applyQuaternion(vehicle.root.quaternion);
            const speed = Math.hypot(v.x, v.z) * 3.6;
            const lateral = Math.abs(v.x * f.z - v.z * f.x);
            let grounded = false,
                roadHits = 0,
                contactHits = 0;
            for (let i = 0; i < 4; i++) {
                if (controller.wheelIsInContact(i)) {
                    grounded = true;
                    contactHits++;
                    const g = controller.wheelGroundObject(i);
                    if (g && physics.roadColliders?.has(g.handle)) roadHits++;
                }
            }
            const surface = grounded && contactHits > 0 && roadHits === 0 ? "offroad" : "asphalt";
            return {
                id: vehicle.config.id,
                running: !inspectionMode,
                interior: cameraMode === "cockpit",
                surface,
                speed,
                throttle:
                    !inspectionMode &&
                    !race?.locked &&
                    (pressed("KeyW", "ArrowUp") || (pressed("KeyS", "ArrowDown") && speed < 8)),
                brake:
                    !inspectionMode && !race?.locked
                        ? pressed("Space")
                            ? 1
                            : (pressed("KeyS", "ArrowDown") && v.x * f.x + v.z * f.z > 0.8) ||
                                (pressed("KeyW", "ArrowUp") && v.x * f.x + v.z * f.z < -0.8)
                              ? 0.75
                              : 0
                        : 0,
                impact: audioImpact,
                grounded,
                slip:
                    grounded && !inspectionMode
                        ? Math.min(1, lateral / 7 + (pressed("Space") ? speed / 80 : 0))
                        : 0,
                position: [p.x, p.y, p.z],
                velocity: [v.x, v.y, v.z],
            };
        },

        get renderProtectionRoot() {
            return vehicle?.root ?? null;
        },

        get rotation() {
            return vehicle?.root.quaternion;
        },
        get respawnGeneration() {
            return respawnGeneration;
        },
        get position() {
            return vehicle?.root.position;
        },

        get active() {
            return active;
        },
    };
}
