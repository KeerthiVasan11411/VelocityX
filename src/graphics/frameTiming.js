// Measure rendered-frame intervals, not animation-loop callbacks. A long
// frame counts even when the next few frames happen to be fast.
export class FrameTiming {
    constructor(windowMs = 2000) {
        this.windowMs = windowMs;
        this.reset();
    }
    reset() {
        this.previous = null;
        this.samples = [];
        this.lastReport = -Infinity;
        this.report = null;
    }
    record(at, updateMs = 0, renderMs = 0) {
        if (!Number.isFinite(at)) return;
        if (this.previous !== null && at > this.previous) {
            this.samples.push({ at, gap: at - this.previous, updateMs, renderMs });
        }
        this.previous = at;
        const cutoff = at - this.windowMs;
        while (this.samples.length > 1 && this.samples[0].at - this.samples[0].gap < cutoff) this.samples.shift();
        if (at - this.lastReport < 400 || !this.samples.length) return;
        this.lastReport = at;
        const elapsed = this.samples.reduce((sum, frame) => sum + frame.gap, 0);
        const durations = this.samples.map(frame => frame.gap).sort((a, b) => b - a);
        const count = Math.max(1, Math.ceil(durations.length * .01));
        const slowAverage = durations.slice(0, count).reduce((a, b) => a + b, 0) / count;
        const average = key => this.samples.reduce((sum, frame) => sum + frame[key], 0) / this.samples.length;
        this.report = {
            fps: this.samples.length * 1000 / elapsed,
            low1: 1000 / slowAverage,
            p95FrameMs: durations[Math.floor((durations.length - 1) * .05)],
            worstFrameMs: durations[0],
            updateMs: average("updateMs"),
            renderSubmitMs: average("renderMs"),
            frames: durations.length,
        };
    }
    get text() {
        if (!this.report) return "FPS --";
        return `${Math.round(this.report.fps)} FPS · 1% LOW ${Math.round(this.report.low1)}`;
    }
}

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
