import * as THREE from "three";
import { createBodyCollider } from "../vehicles/bodyCollision.js";
import { vehicleBodyDescription } from "./vehicleChassis.js";
import { ONLINE_DT } from "../multiplayer/authoritativeProtocol.js";

const vec = ([x, y, z]) => ({ x, y, z });
const rot = ([x, y, z, w]) => ({ x, y, z, w });
const distance = (p, q) => Math.hypot(p.x - q[0], p.y - q[1], p.z - q[2]);
const ACTIVE_RANGE = 32;
const EXIT_RANGE = 40;
const CONTACT_RANGE = 12;
const REBASE_SEPARATION_ATTEMPTS = 12;
const MAX_REBASE_PENETRATION = 0.08;
const CONTACT_IMPULSE_HOLD_TICKS = 18;
const CONTACT_SEPARATION_SLOP = 0.015;
const CONTACT_QUERY_DISTANCE = 0.04;
const MAX_CONTACT_SEPARATION_PER_TICK = 0.35;
const xyz = ({ x, y, z }) => [x, y, z];
const xyzw = ({ x, y, z, w }) => [x, y, z, w];

function physicalPose(peer, meta) {
    return { ...meta, p: xyz(peer.body.translation()), q: xyzw(peer.body.rotation()), v: xyz(peer.body.linvel()) };
}

// A nearby opponent has the same finite mass/inertia and convex body as on
// the server. Only the local driver can collide with it. Unlike a kinematic
// wall, it receives the opposite impulse and retains that momentum; network
// tracking adjusts its velocity gradually rather than teleporting its hull.
export class PeerContacts {
    constructor(physics, localCollider = null) {
        this.physics = physics;
        this.localCollider = localCollider;
        this.peers = new Map();
        this.nearContact = false;
        this.lastTick = null;
        this.qa = new THREE.Quaternion();
        this.qb = new THREE.Quaternion();
        this.angular = new THREE.Vector3();
        this.targetVelocity = new THREE.Vector3();
        this.error = new THREE.Vector3();
        this.velocity = new THREE.Vector3();
        this.position = new THREE.Vector3();
        this.presentation = new THREE.Vector3();
    }

    add(id, vehicle) {
        if (this.peers.has(id)) this.remove(id);
        const { world, RAPIER } = this.physics;
        // Membership 4/filter 2: no road, wheel-ray, or peer-to-peer contacts.
        const desc = createBodyCollider(RAPIER, vehicle).setCollisionGroups(0x00040002);
        const body = world.createRigidBody(vehicleBodyDescription(RAPIER, vehicle)
            .setGravityScale(0).setCanSleep(false).setEnabled(false));
        try {
            const collider = world.createCollider(desc, body);
            this.peers.set(id, { body, collider, active: false, previous: null, current: null, generation: null, unavailable: false, contactHoldUntilTick: -1, tick: 0 });
        } catch (error) {
            world.removeRigidBody(body);
            throw error;
        }
    }

    remove(id) {
        const peer = this.peers.get(id);
        if (!peer) return;
        this.physics.world.removeRigidBody(peer.body);
        this.peers.delete(id);
    }

    clear() {
        for (const id of this.peers.keys()) this.remove(id);
        this.nearContact = false;
        this.lastTick = null;
    }

    rebase() { this.lastTick = null; }

    step(tick, position, sample) {
        this.nearContact = false;
        const sequential = this.lastTick === tick - 1;
        this.lastTick = tick;
        let moved = false;
        for (const [id, p] of this.peers) {
            p.tick = tick;
            const next = sample(id, tick), prev = sample(id, tick - 1);
            const eligible = next && prev && next.generation === prev.generation &&
                (distance(position, next.p) < (p.active ? EXIT_RANGE : ACTIVE_RANGE) ||
                (p.active && distance(position, xyz(p.body.translation())) < CONTACT_RANGE));
            if (!eligible) {
                p.unavailable = !next || !prev || next.generation !== prev.generation;
                p.target = p.unavailable ? null : next;
                if (p.active) p.body.setEnabled(false);
                p.active = false;
                p.previous = p.current = null;
                p.contactHoldUntilTick = -1;
                continue;
            }

            this.targetVelocity.fromArray(next.p).sub(this.position.fromArray(prev.p))
                .multiplyScalar(1 / ONLINE_DT).clampLength(0, 100);
            this.qa.fromArray(prev.q).normalize();
            this.qb.fromArray(next.q).normalize().multiply(this.qa.invert()).normalize();
            if (this.qb.w < 0) this.qb.set(-this.qb.x, -this.qb.y, -this.qb.z, -this.qb.w);
            const sine = Math.hypot(this.qb.x, this.qb.y, this.qb.z);
            this.angular.set(this.qb.x, this.qb.y, this.qb.z)
                .multiplyScalar(sine > 1e-6 ? Math.min(4, 2 * Math.atan2(sine, this.qb.w) / ONLINE_DT) / sine : 0);

            if (!p.active || !sequential || p.generation !== next.generation) {
                // Rebase the opponent, NOT the driver's body. Resolve an
                // overlapping historical forecast by separating its hull
                // along the contact normal before enabling the body.
                const placement = vec(prev.p);
                const rotation = rot(prev.q);
                let overlap = this.localCollider?.contactShape(p.collider.shape, placement, rotation, 0);
                for (let attempt = 0; attempt < REBASE_SEPARATION_ATTEMPTS && overlap && overlap.distance < -0.03; attempt++) {
                    // Prefer horizontal separation; the shallowest normal of
                    // two coincident chassis may point through the roof.
                    this.error.set(overlap.normal1.x, 0, overlap.normal1.z);
                    if (this.error.lengthSq() < 0.1) {
                        this.error.set(placement.x - position.x, 0, placement.z - position.z);
                        if (this.error.lengthSq() < 0.001) this.error.set(1, 0, 0);
                    }
                    this.error.normalize().multiplyScalar(Math.max(0.3, -overlap.distance + 0.03));
                    placement.x += this.error.x;
                    placement.z += this.error.z;
                    overlap = this.localCollider.contactShape(p.collider.shape, placement, rotation, 0);
                }
                // Do not enable a proxy that is still materially embedded in the local
                // chassis. A smaller residual is left to Rapier's contact solver.
                if (overlap && overlap.distance < -MAX_REBASE_PENETRATION) {
                    if (p.active) p.body.setEnabled(false);
                    p.active = false;
                    p.unavailable = true;
                    p.previous = p.current = null;
                    continue;
                }
                p.contactHoldUntilTick = -1;
                p.body.setTranslation(placement, true);
                p.body.setRotation(rot(prev.q), true);
                p.body.setLinvel(this.targetVelocity, true);
                p.body.setAngvel(this.angular, true);
                p.body.setEnabled(true);
                p.generation = next.generation;
                moved = true;
            }
            p.active = true;
            p.unavailable = false;
            p.previous = physicalPose(p, prev);
            const close = distance(position, p.previous.p) < CONTACT_RANGE;
            // A collision impulse is generated locally before the matching
            // authoritative snapshot can traverse the network. Do not steer
            // the proxy back toward that older trajectory during this window.
            if (p.contactHoldUntilTick < tick) {
                this.error.fromArray(prev.p).sub(this.position.fromArray(p.previous.p))
                    .multiplyScalar(close ? 3 : 8).clampLength(0, close ? 2 : 8);
                this.targetVelocity.add(this.error);
                this.velocity.fromArray(p.previous.v);
                this.targetVelocity.sub(this.velocity).clampLength(0, (close ? 12 : 45) * ONLINE_DT);
                p.body.setLinvel(this.velocity.add(this.targetVelocity), true);

                this.qa.fromArray(p.previous.q).invert();
                this.qb.fromArray(prev.q).multiply(this.qa).normalize();
                if (this.qb.w < 0) this.qb.set(-this.qb.x, -this.qb.y, -this.qb.z, -this.qb.w);
                this.error.set(this.qb.x, this.qb.y, this.qb.z).multiplyScalar(close ? 5 : 14).clampLength(0, 3);
                this.angular.add(this.error);
                const av = p.body.angvel();
                this.velocity.set(av.x, av.y, av.z);
                this.angular.sub(this.velocity).clampLength(0, (close ? 14 : 40) * ONLINE_DT);
                p.body.setAngvel(this.velocity.add(this.angular), true);
            }
            p.target = next;
            if (close) this.nearContact = true;
        }
        if (moved) this.physics.world.propagateModifiedBodyPositionsToColliders();
    }

    afterStep() {
        let moved = false;
        for (const p of this.peers.values()) {
            if (!p.active || !p.target) continue;

            // Rapier resolves the impact first. If a small residual overlap
            // remains, project only the remote proxy out of the local hull;
            // never teleport the driver's chassis or discard outward impact
            // momentum. This also prevents a delayed snapshot correction from
            // leaving the two solid hulls interpenetrating for many frames.
            const position = p.body.translation();
            const contact = this.localCollider?.contactShape(
                p.collider.shape, position, p.body.rotation(), CONTACT_QUERY_DISTANCE
            );
            if (contact && contact.distance <= CONTACT_QUERY_DISTANCE) {
                p.contactHoldUntilTick = Math.max(
                    p.contactHoldUntilTick,
                    p.tick + CONTACT_IMPULSE_HOLD_TICKS
                );

                if (contact.distance < -CONTACT_SEPARATION_SLOP) {
                    this.error.set(contact.normal1.x, 0, contact.normal1.z);
                    if (this.error.lengthSq() < 0.1) {
                        this.error.set(position.x - this.localCollider.translation().x, 0,
                            position.z - this.localCollider.translation().z);
                    }
                    if (this.error.lengthSq() < 0.001) this.error.set(1, 0, 0);
                    this.error.normalize();
                    const correction = Math.min(
                        MAX_CONTACT_SEPARATION_PER_TICK,
                        -contact.distance + CONTACT_SEPARATION_SLOP
                    );
                    const rotation = p.body.rotation();
                    const forward = {
                        x: position.x + this.error.x * correction,
                        y: position.y,
                        z: position.z + this.error.z * correction,
                    };
                    const reverse = {
                        x: position.x - this.error.x * correction,
                        y: position.y,
                        z: position.z - this.error.z * correction,
                    };
                    const forwardContact = this.localCollider.contactShape(
                        p.collider.shape, forward, rotation, CONTACT_QUERY_DISTANCE
                    );
                    const reverseContact = this.localCollider.contactShape(
                        p.collider.shape, reverse, rotation, CONTACT_QUERY_DISTANCE
                    );
                    const forwardDistance = forwardContact?.distance ?? Infinity;
                    const reverseDistance = reverseContact?.distance ?? Infinity;
                    if (reverseDistance > forwardDistance) this.error.negate();
                    p.body.setTranslation(reverseDistance > forwardDistance ? reverse : forward, true);

                    // Keep the solver's separating velocity; remove only a
                    // residual component that would drive the proxy inward.
                    const velocity = p.body.linvel();
                    const inward = velocity.x * this.error.x + velocity.z * this.error.z;
                    if (inward < 0) {
                        this.velocity.set(velocity.x, velocity.y, velocity.z)
                            .addScaledVector(this.error, -inward);
                        p.body.setLinvel(this.velocity, true);
                    }
                    moved = true;
                }
            }
            p.current = physicalPose(p, p.target);
        }
        if (moved) this.physics.world.propagateModifiedBodyPositionsToColliders();
    }

    // A common presentation transform preserves local/peer separation while
    // smoothing a rollback. It fades out towards the distant buffered cars.
    visual(id, alpha, localPosition, buffered, correction = null, rotation = null) {
        const p = this.peers.get(id);
        if (!p?.active || !p.previous || !p.current) {
            // Never draw a nearby solid-looking car whose proxy is missing.
            if (p?.unavailable) return null;
            if (p && distance(localPosition, buffered.p) < ACTIVE_RANGE && p.target) {
                // When a distant fast-moving peer's delayed render pose falls
                // near us, use its forecast rather than drawing a ghost hull.
                const blend = 1 - THREE.MathUtils.smoothstep(distance(localPosition, buffered.p), CONTACT_RANGE, ACTIVE_RANGE);
                return {
                    ...buffered,
                    p: this.presentation.fromArray(buffered.p).lerp(this.position.fromArray(p.target.p), blend).toArray(),
                    q: this.qa.fromArray(buffered.q).slerp(this.qb.fromArray(p.target.q), blend).normalize().toArray(),
                };
            }
            if (p && distance(localPosition, buffered.p) < CONTACT_RANGE) return null;
            return buffered;
        }
        const d = Math.min(distance(localPosition, p.current.p), distance(localPosition, buffered.p));
        const f = THREE.MathUtils.smoothstep(d, CONTACT_RANGE, ACTIVE_RANGE);
        const { previous, current } = p;
        this.presentation.fromArray(previous.p).lerp(this.position.fromArray(current.p), alpha);
        const q = this.qa.fromArray(previous.q).slerp(this.qb.fromArray(current.q), alpha);
        if (rotation) {
            this.presentation.sub(localPosition).applyQuaternion(rotation).add(localPosition);
            q.premultiply(rotation);
        }
        if (correction) this.presentation.add(correction);
        return {
            ...current,
            p: this.presentation.lerp(this.position.fromArray(buffered.p), f).toArray(),
            q: q.slerp(this.qb.fromArray(buffered.q), f).normalize().toArray(),
        };
    }

    isCollider(handle) {
        for (const p of this.peers.values()) if (p.collider.handle === handle) return true;
        return false;
    }
}
