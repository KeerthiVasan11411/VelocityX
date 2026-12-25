import { GREEN_TICK, TICK_MS, encodeInputs, packControls, unpackControls } from "./authoritativeProtocol.js";
import { stateError } from "../physics/networkState.js";

const HISTORY_LIMIT = 120;
const MAX_REPLAY = 45;
const MAX_ADVANCE = 24;
const MAX_FRAME_STEPS = 32;
const CORRECTION_INTERVAL = 67;

// Input prediction is local and immediate; server commands are stamped for a
// near-future tick. Acknowledged tick snapshots provide bounded rollback/replay.
export class ClientPrediction {
    constructor({ epoch, clock, rtt, send, adapter }) {
        Object.assign(this, { epoch, clock, rtt, send, adapter });
        this.tick = 0;
        this.confirmed = -1;
        this.inputAckTick = 0;
        this.history = new Map([[0, { state: adapter.capture(), mask: 0 }]]);
        this.pending = null;
        this.commands = new Map();
        this.scheduledUntil = 0;
        this.lastPumpAt = null;
        this.inputPumpGap = 16.67;
        this.maxFrameSteps = 0;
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
        if (Number.isInteger(snapshot.inputAckTick))
            this.inputAckTick = Math.max(this.inputAckTick, snapshot.inputAckTick);
        this.pending = snapshot;
    }

    reconcile() {
        const packet = this.pending;
        if (!packet) return 0;
        let replaySteps = 0;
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
        // High RTT means more unacknowledged physics ticks per correction.
        // Batch ordinary corrections; recovery and major divergence still rebase.
        const highLatency = (this.rtt() ?? 40) >= 220;
        const immediate = generationChanged || !predicted || !canReplay || error.position > 2 ||
            error.velocity > 5 || error.angle > 0.5;
        const interval = highLatency ? 100 : CORRECTION_INTERVAL;
        if (immediate || (hard && !highLatency) || ((hard || soft) && now - this.lastCorrectionAt >= interval)) {
            this.adapter.restore(packet.own, packet.tick);
            this.tick = packet.tick;
            if (canReplay) {
                while (this.tick < oldTick && replaySteps < MAX_FRAME_STEPS) {
                    const mask = this.commands.get(this.tick + 1) ?? this.history.get(this.tick + 1)?.mask;
                    if (mask === undefined) break;
                    this.tick++;
                    this.adapter.step(unpackControls(mask), this.tick <= GREEN_TICK, true, this.tick);
                    this.replayedTicks++;
                    replaySteps++;
                    this.history.set(this.tick, { mask, state: this.adapter.capture() });
                }
            }
            if (!canReplay || this.tick !== oldTick) {
                // Retain the authoritative anchor; remove only invalid future
                // physics states. The separate command ledger survives rollback.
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
        for (const tick of this.commands.keys()) if (tick <= this.confirmed) this.commands.delete(tick);
        return replaySteps;
    }

    // Sending commands does not require a physics step or a rendered frame.
    // The first command assigned to a tick is immutable, including across
    // rollback, so the server and client replay the same input sequence.
    pump(input) {
        const now = this.clock();
        const gap = this.lastPumpAt === null ? 16.67 : Math.min(250, Math.max(0, now - this.lastPumpAt));
        this.lastPumpAt = now;
        this.inputPumpGap = Math.max(gap, this.inputPumpGap * 0.96);
        const serverTime = Math.max(0, (now - this.epoch) / TICK_MS);
        const serverTick = Math.floor(serverTime);
        const desiredLead = Math.min(24, Math.max(3, Math.ceil(((this.rtt() ?? 40) / 2 +
            Math.max(35, this.inputPumpGap + TICK_MS)) / TICK_MS)));
        if (this.leadTicks === null) this.leadTicks = desiredLead;
        else if (desiredLead !== this.leadTicks && now - this.lastLeadAdjustment >= 100) {
            this.leadTicks += Math.sign(desiredLead - this.leadTicks);
            this.lastLeadAdjustment = now;
        }
        const targetTime = serverTime < GREEN_TICK
            ? Math.min(GREEN_TICK, serverTime + this.leadTicks) : serverTime + this.leadTicks;
        const target = Math.floor(targetTime);
        const mask = packControls({ ...input, recover: now < this.recoverUntil });
        const first = Math.max(1, this.confirmed + 1, this.tick + 1, this.scheduledUntil + 1, target - 31);
        for (let tick = first; tick <= target; tick++) {
            const command = tick <= serverTick && tick < target && gap > TICK_MS * 2 ? this.lastMask : mask;
            this.commands.set(tick, command);
        }
        this.scheduledUntil = Math.max(this.scheduledUntil, this.tick, target);
        this.lastMask = mask;
        // Bound memory even if no snapshot arrives during a network outage.
        for (const tick of this.commands.keys()) if (tick < this.scheduledUntil - HISTORY_LIMIT) this.commands.delete(tick);
        const resendFrom = Math.max(1, this.confirmed + 1, this.inputAckTick + 1, this.scheduledUntil - 31);
        if ((this.scheduledUntil > Math.max(this.lastSentTick, this.inputAckTick) || now - this.lastSent >= 33) &&
            this.scheduledUntil >= resendFrom) {
            const commands = [];
            for (let tick = resendFrom; tick <= this.scheduledUntil; tick++) {
                const command = this.commands.get(tick);
                if (command !== undefined) commands.push({ tick, mask: command });
                else { commands.length = 0; break; }
            }
            if (commands.length) {
                this.send(encodeInputs(commands));
                this.lastSent = now;
                this.lastSentTick = this.scheduledUntil;
            }
        }
        return targetTime;
    }

    advance(input) {
        const now = this.clock();
        const frameGap = this.lastFrameAt === null ? 16.67 : Math.min(250, Math.max(0, now - this.lastFrameAt));
        this.lastFrameAt = now;
        this.frameGap = Math.max(frameGap, this.frameGap * 0.96);
        const targetTime = this.pump(input);
        const replaySteps = this.reconcile();
        const serverTick = Math.floor(Math.max(0, (now - this.epoch) / TICK_MS));
        // Network pumping continues even while waiting for a fresh anchor.
        if (serverTick - this.tick > MAX_REPLAY) return;
        const end = Math.min(this.scheduledUntil, this.tick + MAX_ADVANCE,
            this.tick + MAX_FRAME_STEPS - replaySteps);
        let steps = replaySteps;
        while (this.tick < end) {
            this.tick++;
            const command = this.commands.get(this.tick) ?? this.history.get(this.tick)?.mask ?? this.lastMask;
            this.adapter.step(unpackControls(command), this.tick <= GREEN_TICK, false, this.tick);
            this.history.set(this.tick, { mask: command, state: this.adapter.capture() });
            steps++;
        }
        this.maxFrameSteps = Math.max(this.maxFrameSteps, steps);
        this.renderTick = Math.min(this.tick, Math.max(this.tick - 1, this.renderTick, targetTime - 1));
        this.renderAlpha = Math.max(0, Math.min(1, this.renderTick - (this.tick - 1)));
        while (this.history.size > HISTORY_LIMIT) this.history.delete(this.history.keys().next().value);
    }
}
