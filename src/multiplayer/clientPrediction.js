import { GREEN_TICK, TICK_MS, encodeInputs, packControls, unpackControls } from "./authoritativeProtocol.js";
import { stateError } from "../physics/networkState.js";

const HISTORY_LIMIT = 120;
const MAX_REPLAY = 45;
const MAX_ADVANCE = 24;
const CORRECTION_INTERVAL = 67;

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
        this.lastSentTick = -1;
        this.lastError = null;
        this.maxPositionError = 0;
        this.replayedTicks = 0;
        this.recoverUntil = 0;
        this.corrections = 0;
        this.hardResyncs = 0;
        this.renderTick = 0;
        this.renderAlpha = 1;
        this.leadTicks = null;
        this.lastLeadAdjustment = -Infinity;
        this.lastCorrectionAt = -Infinity;
        this.lastFrameAt = null;
        this.frameGap = 16.67;
        this.lastMask = 0;
        this.lastVisualCorrection = 0;
        this.maxVisualCorrection = 0;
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
        this.lastError = error || null;
        if (error) this.maxPositionError = Math.max(this.maxPositionError, error.position);
        const generationChanged = packet.own.generation !== previous.generation;
        const oldTick = this.tick;
        const canReplay = packet.tick <= oldTick && oldTick - packet.tick <= MAX_REPLAY &&
            (packet.tick === oldTick || this.history.has(packet.tick + 1));
        // Different contacts and the iterative physics solver can disagree on
        // small instantaneous angular velocities without a visible pose error.
        // Reconcile meaningful pose/velocity errors, and rate-limit soft
        // rollback so we don't repeatedly restart the solver on road seams.
        const hard = generationChanged || !predicted || !canReplay ||
            error.position > 0.30 || error.velocity > 1.8 || error.angle > 0.16;
        const soft = error && (error.position > 0.15 || error.velocity > 0.65 ||
            error.angle > 0.05 || error.steering > 0.04 || error.driftChanged);
        const now = this.clock();
        if (hard || (soft && now - this.lastCorrectionAt >= CORRECTION_INTERVAL)) {
            this.adapter.restore(packet.own, packet.tick);
            this.tick = packet.tick;
            if (canReplay) {
                while (this.tick < oldTick) {
                    const command = this.history.get(this.tick + 1);
                    if (!command) break;
                    this.tick++;
                    this.adapter.step(unpackControls(command.mask), this.tick <= GREEN_TICK, true, this.tick);
                    this.replayedTicks++;
                    this.history.set(this.tick, { mask: command.mask, state: this.adapter.capture() });
                }
            }
            if (!canReplay || this.tick !== oldTick) {
                // Retain the authoritative anchor; remove only invalid future
                // commands, never overwrite input history with another driver.
                for (const tick of this.history.keys()) if (tick > this.tick) this.history.delete(tick);
            }
            if (generationChanged || !canReplay) this.hardResyncs++;
            this.history.set(packet.tick, { mask: 0, state: packet.own });
            this.corrections++;
            this.lastCorrectionAt = now;
            const corrected = this.adapter.capture();
            this.lastVisualCorrection = Math.hypot(...previous.p.map((value, i) => value - corrected.p[i]));
            this.maxVisualCorrection = Math.max(this.maxVisualCorrection, this.lastVisualCorrection);
            this.adapter.correctVisual(previous, corrected, generationChanged);
        }
        for (const tick of this.history.keys()) if (tick < this.confirmed) this.history.delete(tick);
    }

    advance(input) {
        this.reconcile();
        const now = this.clock();
        const frameGap = this.lastFrameAt === null ? 16.67 : Math.min(250, Math.max(0, now - this.lastFrameAt));
        this.lastFrameAt = now;
        // Include real frame scheduling gaps in command lead. Two browsers on
        // one GPU can have much longer frames than the network RTT alone.
        this.frameGap = Math.max(frameGap, this.frameGap * 0.96);
        const serverTime = Math.max(0, (now - this.epoch) / TICK_MS);
        const serverTick = Math.floor(serverTime);
        const desiredLead = Math.min(24, Math.max(3, Math.ceil(((this.rtt() ?? 40) / 2 + Math.max(35, this.frameGap + TICK_MS)) / TICK_MS)));
        if (this.leadTicks === null) this.leadTicks = desiredLead;
        // Slew the prediction horizon instead of instantly adding/removing
        // several physics ticks when the measured RTT fluctuates.
        else if (desiredLead !== this.leadTicks && now - this.lastLeadAdjustment >= 100) {
            this.leadTicks += Math.sign(desiredLead - this.leadTicks);
            this.lastLeadAdjustment = now;
        }
        const targetTime = serverTime < GREEN_TICK
            ? Math.min(GREEN_TICK, serverTime + this.leadTicks) : serverTime + this.leadTicks;
        const target = Math.floor(targetTime);
        const mask = packControls({ ...input, recover: now < this.recoverUntil });
        // Do not attempt hundreds of physics steps after a suspended tab.
        // A fresh snapshot will rebase the timeline on the next frame.
        if (serverTick - this.tick > MAX_REPLAY) return;
        const end = Math.min(target, this.tick + MAX_ADVANCE);
        while (this.tick < end) {
            this.tick++;
            // Only elapsed server ticks use the previously observed keys.
            // All forward prediction ticks use the newest input, especially
            // after a slow frame; don't waste the entire lead on stale keys.
            const command = this.tick <= serverTick && this.tick < end &&
                frameGap > TICK_MS * 2 ? this.lastMask : mask;
            this.adapter.step(unpackControls(command), this.tick <= GREEN_TICK, false, this.tick);
            this.history.set(this.tick, { mask: command, state: this.adapter.capture() });
        }
        this.lastMask = mask;
        // Interpolate between the last two predicted ticks, even at 144/240 Hz.
        // The presentation timeline never runs backwards when lead changes.
        this.renderTick = Math.min(this.tick, Math.max(this.tick - 1, this.renderTick, targetTime - 1));
        this.renderAlpha = Math.max(0, Math.min(1, this.renderTick - (this.tick - 1)));
        while (this.history.size > HISTORY_LIMIT) this.history.delete(this.history.keys().next().value);
        // Send new commands on the frame that generated them; waiting for a
        // second wall-clock interval could waste most of a tick of lead.
        // Repeat the latest batch after a short stall without growing a queue.
        if ((this.tick > this.lastSentTick || now - this.lastSent >= 33) && this.tick > this.confirmed) {
            const commands = [];
            for (let tick = Math.max(1, this.confirmed + 1, this.tick - 31); tick <= this.tick; tick++) {
                const command = this.history.get(tick);
                if (command) commands.push({ tick, mask: command.mask });
                else commands.length = 0;
            }
            if (commands.length) {
                this.send(encodeInputs(commands));
                this.lastSent = now;
                this.lastSentTick = this.tick;
            }
        }
    }
}
