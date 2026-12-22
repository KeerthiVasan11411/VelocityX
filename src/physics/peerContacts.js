import * as THREE from "three";
import { createBodyCollider } from "../vehicles/bodyCollision.js";
import { vehicleBodyDescription } from "./vehicleChassis.js";
import { ONLINE_DT } from "../multiplayer/authoritativeProtocol.js";

const vec = ([x, y, z]) => ({ x, y, z });
const rot = ([x, y, z, w]) => ({ x, y, z, w });
const distance = (p, q) => Math.hypot(p.x - q[0], p.y - q[1], p.z - q[2]);
const ACTIVE_RANGE = 32;
const CONTACT_RANGE = 12;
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
            this.peers.set(id, { body, collider, active: false, previous: null, current: null, generation: null });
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
            const next = sample(id, tick), prev = sample(id, tick - 1);
            const eligible = next && prev && next.generation === prev.generation &&
                distance(position, next.p) < ACTIVE_RANGE;
            if (!eligible) {
                if (p.active) p.body.setEnabled(false);
                p.active = false;
                p.previous = p.current = null;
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
                // Do not materialize a stale opponent deep inside our own car.
                // Normal shallow physical contact remains enabled.
                const overlap = this.localCollider?.contactShape(p.collider.shape, vec(prev.p), rot(prev.q), 0);
                if (overlap && overlap.distance < -0.15) {
                    if (p.active) p.body.setEnabled(false);
                    p.active = false;
                    p.previous = p.current = null;
                    continue;
                }
                p.body.setTranslation(vec(prev.p), true);
                p.body.setRotation(rot(prev.q), true);
                p.body.setLinvel(this.targetVelocity, true);
                p.body.setAngvel(this.angular, true);
                p.body.setEnabled(true);
                p.generation = next.generation;
                moved = true;
            }
            p.active = true;
            p.previous = physicalPose(p, prev);
            const close = distance(position, p.previous.p) < CONTACT_RANGE;
            // A finite-mass body keeps its impact velocity instead of being
            // instantly driven back into our chassis by a delayed snapshot.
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
            p.target = next;
            if (close) this.nearContact = true;
        }
        if (moved) this.physics.world.propagateModifiedBodyPositionsToColliders();
    }

    afterStep() {
        for (const p of this.peers.values()) {
            if (p.active && p.target) p.current = physicalPose(p, p.target);
        }
    }

    // A common presentation transform preserves local/peer separation while
    // smoothing a rollback. It fades out towards the distant buffered cars.
    visual(id, alpha, localPosition, buffered, correction = null, rotation = null) {
        const p = this.peers.get(id);
        if (!p?.active || !p.previous || !p.current) return buffered;
        const d = distance(localPosition, p.current.p);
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
