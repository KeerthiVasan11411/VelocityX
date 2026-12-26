// A missed rendering deadline is never made up by a burst of renders.
// Preserve cadence on high-refresh screens, but reset phase after a stall.
export class FramePacer {
    constructor() { this.setLimit(0); }
    setLimit(limit) {
        this.interval = Number.isFinite(limit) && limit > 0 ? 1000 / limit : 0;
        this.reset();
    }
    reset() { this.next = null; }
    shouldRender(at) {
        if (!this.interval) return true;
        if (this.next === null || at >= this.next + this.interval) {
            this.next = at + this.interval;
            return true;
        }
        if (at + Math.min(.5, this.interval * .05) < this.next) return false;
        this.next += this.interval;
        return true;
    }
}
