import * as THREE from "three";
import { createBodyCollider } from "../vehicles/bodyCollision.js";

const vec = ([x, y, z]) => ({ x, y, z });
const rot = ([x, y, z, w]) => ({ x, y, z, w });
const distance = (p, q) => Math.hypot(p.x - q[0], p.y - q[1], p.z - q[2]);
const ACTIVE_RANGE = 32;
const CONTACT_RANGE = 12;

// Prediction-only opponents: the real server still resolves all car-to-car
// momentum and owns every result. These kinematic hulls exist only in the
// local prediction world and only near the controlled car. Wheel rays and
// static geometry cannot hit them (membership 2, filter 2).
export class PeerContacts {
    constructor(physics) {
        this.physics = physics;
        this.peers = new Map();
        this.nearContact = false;
        this.qa = new THREE.Quaternion();
        this.qb = new THREE.Quaternion();
    }

    add(id, vehicle) {
        if (this.peers.has(id)) this.remove(id);
        const { world, RAPIER } = this.physics;
        const desc = createBodyCollider(RAPIER, vehicle).setCollisionGroups(0x00020002);
        const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setEnabled(false));
        try {
            const collider = world.createCollider(desc, body);
            this.peers.set(id, { body, collider, active: false, previous: null, current: null });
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
    }

    step(tick, position, sample) {
        this.nearContact = false;
        let moved = false;
        for (const [id, p] of this.peers) {
            const next = sample(id, tick);
            const prev = sample(id, tick - 1);
            const eligible = next && prev && next.generation === prev.generation &&
                distance(position, next.p) < ACTIVE_RANGE;
            if (!eligible) {
                if (p.active) p.body.setEnabled(false);
                p.active = false;
                p.previous = p.current = null;
                continue;
            }
            // Rebase the previous pose on every step, including rollback.
            // A late authoritative packet must never become artificial
            // kinematic velocity/impulse; only motion over one actual tick does.
            const old = p.body.translation();
            const q = p.body.rotation();
            const dot = Math.abs(q.x * prev.q[0] + q.y * prev.q[1] + q.z * prev.q[2] + q.w * prev.q[3]);
            if (!p.active || distance(old, prev.p) > 0.001 || dot < 0.999999) {
                p.body.setTranslation(vec(prev.p), true);
                p.body.setRotation(rot(prev.q), true);
                moved = true;
            }
            if (!p.active) { p.body.setEnabled(true); moved = true; }
            p.active = true;
            p.previous = prev;
            p.current = next;
            p.body.setNextKinematicTranslation(vec(next.p));
            p.body.setNextKinematicRotation(rot(next.q));
            if (distance(position, next.p) < CONTACT_RANGE) this.nearContact = true;
        }
        if (moved) this.physics.world.propagateModifiedBodyPositionsToColliders();
    }

    // Render contact-critical cars on precisely the same timeline as their
    // hulls. In the outer range, smoothly blend from delayed presentation.
    visual(id, alpha, localPosition, buffered) {
        const p = this.peers.get(id);
        if (!p?.active || !p.previous || !p.current) return buffered;
        const d = distance(localPosition, p.current.p);
        const f = THREE.MathUtils.smoothstep(d, CONTACT_RANGE, ACTIVE_RANGE);
        const { previous, current } = p;
        const pos = previous.p.map((x, i) => THREE.MathUtils.lerp(x, current.p[i], alpha));
        const q = this.qa.fromArray(previous.q).slerp(this.qb.fromArray(current.q), alpha);
        return {
            ...current,
            p: pos.map((x, i) => THREE.MathUtils.lerp(x, buffered.p[i], f)),
            q: q.slerp(this.qb.fromArray(buffered.q), f).normalize().toArray(),
        };
    }

    isCollider(handle) {
        for (const p of this.peers.values()) if (p.collider.handle === handle) return true;
        return false;
    }
}
