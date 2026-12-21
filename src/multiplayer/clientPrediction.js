import { GREEN_TICK, TICK_MS, encodeInputs, packControls, unpackControls } from "./authoritativeProtocol.js";
import { stateError } from "../physics/networkState.js";

const HISTORY_LIMIT = 180;
const MAX_REPLAY = 48;
const MAX_ADVANCE = 12;

// Input prediction is local and immediate; server commands are stamped for a
// near-future tick. Acknowledged tick snapshots provide bounded rollback/replay.
export class ClientPrediction {
    constructor({ epoch, clock, rtt, send, adapter }) {
        Object.assign(this, { epoch, clock, rtt, send, adapter });
        this.tick = 0;
        this.confirmed = -1;
        this.history = new Map([[0, { state: adapter.capture(), mask: 0 }]]);
        this.pending = null;
        this.lastSent = -Infinity;
        this.recoverUntil = 0;
        this.corrections = 0;
        this.hardResyncs = 0;
    }

    requestRecovery() { this.recoverUntil = this.clock() + 250; }

    receive(snapshot) {
        if (!Number.isInteger(snapshot.tick) || snapshot.tick <= this.confirmed ||
            snapshot.tick <= (this.pending?.tick ?? -1)) return;
        this.pending = snapshot;
    }

    reconcile() {
        const packet = this.pending;
        if (!packet) return;
        this.pending = null;
        this.confirmed = packet.tick;
        this.adapter.progress(packet.progress);
        this.adapter.impact?.(packet.impact);
        const predicted = this.history.get(packet.tick)?.state;
        const previous = this.adapter.capture();
        const error = predicted && stateError(predicted, packet.own);
        const reset = !predicted || packet.own.generation !== predicted.generation ||
            this.tick - packet.tick > MAX_REPLAY || packet.tick > this.tick;
        const correction = reset || error.position > 0.15 || error.velocity > 0.6 ||
            error.angularVelocity > 0.6 || error.angle > 0.04 || error.steering > 0.03 || error.driftChanged;
        if (correction) {
            const oldTick = this.tick;
            this.adapter.restore(packet.own);
            this.tick = packet.tick;
            if (!reset) {
                while (this.tick < oldTick) {
                    const command = this.history.get(this.tick + 1);
                    if (!command) break;
                    this.tick++;
                    this.adapter.step(unpackControls(command.mask), this.tick <= GREEN_TICK, true);
                    this.history.set(this.tick, { mask: command.mask, state: this.adapter.capture() });
                }
            } else {
                this.history.clear();
                this.hardResyncs++;
            }
            this.history.set(packet.tick, { mask: 0, state: packet.own });
            this.corrections++;
            this.adapter.correctVisual(previous, this.adapter.capture(), reset);
        }
        for (const tick of this.history.keys()) if (tick < this.confirmed) this.history.delete(tick);
    }

    advance(input) {
        this.reconcile();
        const now = this.clock();
        const serverTick = Math.max(0, Math.floor((now - this.epoch) / TICK_MS));
        const lead = Math.min(36, Math.max(4, Math.ceil(((this.rtt() ?? 40) / 2 + 25) / TICK_MS)));
        const target = serverTick < GREEN_TICK ? Math.min(GREEN_TICK, serverTick + lead) : serverTick + lead;
        const mask = packControls({ ...input, recover: now < this.recoverUntil });
        // Do not attempt hundreds of physics steps after a suspended tab.
        // A fresh snapshot will rebase the timeline on the next frame.
        if (serverTick - this.tick > MAX_REPLAY) return;
        const end = Math.min(target, this.tick + MAX_ADVANCE);
        while (this.tick < end) {
            this.tick++;
            this.adapter.step(unpackControls(mask), this.tick <= GREEN_TICK, false);
            this.history.set(this.tick, { mask, state: this.adapter.capture() });
        }
        while (this.history.size > HISTORY_LIMIT) this.history.delete(this.history.keys().next().value);
        if (now - this.lastSent >= 1000 / 60 - 0.5 && this.tick > this.confirmed) {
            const commands = [];
            for (let tick = Math.max(1, this.confirmed + 1, this.tick - 31); tick <= this.tick; tick++) {
                const command = this.history.get(tick);
                if (command) commands.push({ tick, mask: command.mask });
                else commands.length = 0;
            }
            if (commands.length) {
                this.send(encodeInputs(commands));
                this.lastSent = now;
            }
        }
    }
}
