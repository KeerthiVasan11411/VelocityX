import * as THREE from "three";
import { createRace } from "../../src/racing/raceManager.js";
import { createVehicleChassis } from "../../src/physics/vehicleChassis.js";
import { captureBody, restoreBody } from "../../src/physics/networkState.js";
import { GREEN_TICK, InputQueue, SNAPSHOT_INTERVAL, TICK_MS, ONLINE_HZ, ONLINE_DT } from "../../src/multiplayer/authoritativeProtocol.js";

const vec = (v) => [v.x, v.y, v.z];
const neutral = { accelerate: false, brake: false, left: false, right: false, handbrake: false };
const up = new THREE.Vector3();
const quat = new THREE.Quaternion();
const MAX_RACE_TICKS = GREEN_TICK + ONLINE_HZ * 60 * 30;

export class AuthoritativeRace {
    constructor({ physics, track, cars, players, laps }) {
        this.physics = physics;
        physics.world.timestep = ONLINE_DT;
        this.track = track;
        this.tick = 0;
        this.drivers = new Map();
        this.colliders = new Set();
        this.queue = new physics.RAPIER.EventQueue(true);
        this.startedAt = 0;
        try {
            for (const p of players) {
                const individualTrack = { ...track };
                const rules = createRace(null, individualTrack, { headless: true, now: () => this.tick * TICK_MS });
                rules.prepare(p.slot, laps);
                rules.launch(GREEN_TICK * TICK_MS);
                const vehicle = cars.get(p.car);
                const chassis = createVehicleChassis(physics, vehicle);
                const frame = individualTrack.getFrame();
                const position = frame.p.clone().add(new THREE.Vector3(0, 0.55, 0));
                const rotation = new THREE.Quaternion().setFromAxisAngle(
                    new THREE.Vector3(0, 1, 0), Math.atan2(frame.tangent.x, frame.tangent.z)
                );
                chassis.body.setTranslation(position, true);
                chassis.body.setRotation(rotation, true);
                const driver = {
                    ...chassis, vehicle, rules, id: p.id, name: p.callSign, slot: p.slot,
                    inbox: new InputQueue(), generation: 0, status: "RACING", top: 0,
                    input: neutral, impactSerial: 0, impact: null, tipped: 0, lastRecovery: -Infinity, recovering: false,
                    safe: { p: position.toArray(), q: rotation.toArray(), token: rules.standings },
                };
                this.colliders.add(chassis.collider.handle);
                this.drivers.set(p.id, driver);
            }
            physics.world.propagateModifiedBodyPositionsToColliders();
        } catch (error) {
            this.queue.free();
            physics.world.free();
            throw error;
        }
    }

    accept(id, commands) {
        const d = this.drivers.get(id);
        if (d?.status === "RACING") d.inbox.accept(commands, this.tick);
    }

    recover(d) {
        if (this.tick - d.lastRecovery < ONLINE_HZ * 2) return;
        const { p, q, token } = d.safe;
        // Do not teleport on top of another live chassis.
        for (const other of this.drivers.values()) {
            if (other === d || other.status !== "RACING") continue;
            const b = other.body.translation();
            if (Math.hypot(b.x - p[0], b.y - p[1], b.z - p[2]) < 5) return;
        }
        d.generation++;
        d.dynamics.reset();
        restoreBody({ ...d, world: this.physics.world }, {
            p, q, v: [0, 0, 0], w: [0, 0, 0], dynamics: { ...d.dynamics.state },
        });
        d.rules.onRecovery(d.body.translation(), token);
        d.lastRecovery = this.tick;
        d.tipped = 0;
    }

    step(tick) {
        if (tick !== this.tick + 1) throw Error("Non-contiguous authoritative tick");
        this.tick = tick;
        const locked = tick <= GREEN_TICK;
        const live = [...this.drivers.values()].filter((d) => d.status === "RACING");
        for (const d of live) {
            d.input = d.inbox.consume(tick);
            d.dynamics.beforeStep(locked ? neutral : d.input, locked);
        }
        // All drivers share one Rapier world. Contacts are resolved once, together.
        this.physics.world.step(this.queue);
        this.queue.drainContactForceEvents((event) => {
            for (const d of live) {
                const a = event.collider1(), b = event.collider2(), h = d.collider.handle;
                if (a !== h && b !== h) continue;
                const strength = event.totalForceMagnitude() * ONLINE_DT / d.body.mass();
                if (this.colliders.has(a === h ? b : a)) {
                    if (strength >= 0.35 && (!d.impact || tick - d.impact.tick >= Math.ceil(ONLINE_HZ * 0.117) || strength > d.impact.strength))
                        d.impact = { serial: ++d.impactSerial, strength, tick };
                } else if (Math.abs(event.maxForceDirection().y) < 0.5 && strength >= 1.1) d.dynamics.wallHit();
            }
        });
        let changed = false;
        for (const d of live) {
            d.dynamics.afterStep(locked);
            const p = d.body.translation(), v = d.body.linvel(), q = d.body.rotation();
            if (![...vec(p), ...vec(v), q.x, q.y, q.z, q.w].every(Number.isFinite))
                throw Error("Non-finite vehicle physics");
            d.rules.tick(ONLINE_DT, p, v);
            if (locked) continue;
            d.top = Math.max(d.top, Math.hypot(v.x, v.z) * 3.6);
            quat.set(q.x, q.y, q.z, q.w);
            up.set(0, 1, 0).applyQuaternion(quat);
            d.tipped = up.y < 0.45 && Math.hypot(v.x, v.z) < 3 ? d.tipped + 1 : 0;
            if (tick % Math.ceil(ONLINE_HZ / 4) === 0 && up.y > 0.8 && d.rules.recoveryToken(p) !== false &&
                [0, 1, 2, 3].every((i) => d.controller.wheelIsInContact(i) &&
                    this.physics.roadColliders.has(d.controller.wheelGroundObject(i)?.handle))) {
                d.safe = { p: [p.x, p.y + 0.15, p.z], q: quat.toArray(), token: d.rules.standings };
            }
            if (d.rules.finished) {
                this.finish(d, "FINISHED");
                changed = true;
            } else if (tick >= MAX_RACE_TICKS) {
                this.finish(d, "DNF");
                changed = true;
            } else {
                if (p.y < this.track.minY - (this.track.recoveryDrop ?? 30) ||
                    Math.abs(p.x) > this.track.limit || Math.abs(p.z) > this.track.limit ||
                    d.tipped > ONLINE_HZ * 1.5 || (d.input.recover && !d.recovering)) this.recover(d);
                d.recovering = d.input.recover;
            }
        }
        return { snapshot: tick % SNAPSHOT_INTERVAL === 0, changed, complete: this.complete };
    }

    finish(d, status, survivor = false) {
        d.status = status;
        d.survivor = survivor;
        d.finishTime = Math.max(0, (this.tick - GREEN_TICK) * ONLINE_DT);
        d.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
        d.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
        d.body.setEnabled(false);
        d.inbox.pending.clear();
    }

    depart(id) {
        const d = this.drivers.get(id);
        if (!d) return;
        if (d.status === "RACING") this.finish(d, "DNF");
        d.departed = true;
        const active = [...this.drivers.values()].filter((p) => p.status === "RACING");
        if (active.length === 1 && ![...this.drivers.values()].some((p) => p.status === "FINISHED"))
            this.finish(active[0], "FINISHED", true);
    }

    get complete() {
        return [...this.drivers.values()].every((d) => d.status !== "RACING");
    }

    standings() {
        return [...this.drivers.values()].map((d) => ({
            ...d.rules.standings, id: d.id, name: d.name, slot: d.slot, status: d.status,
            clock: d.finishTime ?? d.rules.standings.clock, top: d.top, survivor: !!d.survivor,
        })).sort((a, b) => Number(b.status === "FINISHED") - Number(a.status === "FINISHED") ||
            (a.status === "FINISHED" && b.status === "FINISHED" ? a.clock - b.clock : 0) ||
            Number(a.status === "DNF") - Number(b.status === "DNF") ||
            b.lap - a.lap || b.progress - a.progress || a.slot - b.slot);
    }

    snapshot(epoch) {
        const captured = epoch + this.tick * TICK_MS;
        return {
            tick: this.tick, captured,
            drivers: [...this.drivers.values()].filter((d) => !d.departed).map((d) => {
                const state = captureBody(d, d.generation);
                return {
                    id: d.id, state, progress: d.rules.standings, inputAckTick: d.inbox.ackTick,
                    impact: d.impact && this.tick - d.impact.tick <= Math.ceil(ONLINE_HZ / 4) ? d.impact : null,
                    pose: {
                        p: state.p, q: state.q, v: state.v, generation: d.generation,
                        seq: Math.floor(this.tick / SNAPSHOT_INTERVAL), captured, sent: captured,
                        size: d.vehicle.size.toArray(), steer: d.dynamics.state.steering,
                        spin: Array.from({ length: 4 }, (_, i) => d.controller.wheelRotation(i) || 0),
                        headlights: !!d.input.headlights,
                        flags: [!!d.input.accelerate, !!d.input.brake, !!d.input.handbrake],
                        contacts: Array.from({ length: 4 }, (_, i) => {
                            if (!d.controller.wheelIsInContact(i) || d.status !== "RACING") return null;
                            const p = d.controller.wheelContactPoint(i), n = d.controller.wheelContactNormal(i);
                            return p && n ? [...vec(p), ...vec(n)] : null;
                        }),
                    },
                };
            }),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        try {
            for (const driver of this.drivers.values()) {
                this.physics.world.removeVehicleController(driver.controller);
                driver.inbox.pending.clear();
            }
        } finally {
            this.drivers.clear();
            this.colliders.clear();
            this.queue.free();
            this.physics.world.free();
        }
    }
}
