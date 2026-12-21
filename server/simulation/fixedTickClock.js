// Fixed-step server scheduling. Independent of packet arrival and rendering.
export const TICK_HZ = 60;
export const STEP_MS = 1000 / TICK_HZ;
export const STEP_SECONDS = 1 / TICK_HZ;

export class FixedTickClock {
    constructor({ step, now, maxCatchUp = 4 }) {
        if (typeof step !== "function" || typeof now !== "function")
            throw new TypeError("step and monotonic now are required");
        if (!Number.isSafeInteger(maxCatchUp) || maxCatchUp < 1)
            throw new RangeError("invalid catch-up limit");
        this.step = step;
        this.now = now;
        this.maxCatchUp = maxCatchUp;
        this.tick = 0;
        this.last = null;
        this.accumulator = 0;
        this.droppedMs = 0;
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
        const budget = STEP_MS * this.maxCatchUp;
        if (this.accumulator > budget) {
            this.droppedMs += this.accumulator - budget;
            this.accumulator = budget;
        }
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
