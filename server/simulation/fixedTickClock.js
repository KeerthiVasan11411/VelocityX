// Fixed-step server scheduling. Independent of packet arrival and rendering.
import { ONLINE_HZ } from "../../src/multiplayer/authoritativeProtocol.js";
export const TICK_HZ = ONLINE_HZ;
export const STEP_MS = 1000 / TICK_HZ;
export const STEP_SECONDS = 1 / TICK_HZ;

// Accommodate short scheduler stalls on CPU-constrained hosts. The fixed
// physics step is unchanged; no elapsed simulation time is discarded.
export const HOST_CLOCK_LIMITS = Object.freeze({ maxCatchUp: 12, maxBacklogMs: 2500 });
export class FixedTickClock {
    constructor({ step, now, maxCatchUp = 8, maxBacklogMs = 250 }) {
        if (typeof step !== "function" || typeof now !== "function")
            throw new TypeError("step and monotonic now are required");
        if (!Number.isSafeInteger(maxCatchUp) || maxCatchUp < 1)
            throw new RangeError("invalid catch-up limit");
        this.step = step;
        this.now = now;
        this.maxCatchUp = maxCatchUp;
        this.maxBacklogMs = maxBacklogMs;
        this.tick = 0;
        this.last = null;
        this.accumulator = 0;

    }

    advance() {
        const current = this.now();
        if (!Number.isFinite(current)) throw new Error("invalid clock");
        if (this.last === null) {
            this.last = current;
            return 0;
        }
        if (current < this.last) throw new Error("clock moved backwards");
        this.accumulator += current - this.last;
        this.last = current;
        // Carry backlog forward instead of discarding simulation time.
        // An unrecoverable deadline miss ends the race explicitly.
        if (this.accumulator > this.maxBacklogMs) throw new Error("Simulation exceeded its tick budget (" + Math.round(this.accumulator) + " ms backlog)");
        let count = 0;
        while (count < this.maxCatchUp && this.accumulator + 1e-9 >= STEP_MS) {
            this.step(this.tick + 1, STEP_SECONDS);
            this.tick++;
            this.accumulator = Math.max(0, this.accumulator - STEP_MS);
            count++;
        }
        return count;
    }
}
