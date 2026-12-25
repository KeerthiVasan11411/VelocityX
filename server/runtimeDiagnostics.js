import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { timingSafeEqual } from "node:crypto";

const MIB = 1024 * 1024;
const delay = monitorEventLoopDelay({ resolution: 20 });
delay.enable();

let previousAt = performance.now();
let previousCpu = process.cpuUsage();
let latest = null;

function sample() {
    const now = performance.now();
    const elapsedMs = Math.max(1, now - previousAt);
    const cpu = process.cpuUsage(previousCpu);
    previousAt = now;
    previousCpu = process.cpuUsage();

    latest = {
        at: new Date().toISOString(),
        pid: process.pid,
        uptimeSeconds: Math.round(process.uptime()),
        rssMiB: Math.round(process.memoryUsage.rss() / MIB),
        heapUsedMiB: Math.round(process.memoryUsage().heapUsed / MIB),
        cpuPercent: Math.round(((cpu.user + cpu.system) / 1000 / elapsedMs) * 100),
        eventLoopDelayMs: {
            mean: Number((delay.mean / 1e6).toFixed(2)),
            p50: Number((delay.percentile(50) / 1e6).toFixed(2)),
            p95: Number((delay.percentile(95) / 1e6).toFixed(2)),
            p99: Number((delay.percentile(99) / 1e6).toFixed(2)),
            max: Number((delay.max / 1e6).toFixed(2)),
        },
    };
    delay.reset();
    return latest;
}

export function installRuntimeDiagnostics(app, getRaceMetrics) {
    const token = String(process.env.VX_DIAGNOSTICS_TOKEN || "");
    app.get("/diagnostics", (req, res) => {
        res.set("Cache-Control", "no-store");
        if (!token) return res.sendStatus(404);
        const authorization = String(req.get("authorization") || "");
        const supplied = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7) : "";
        const expectedBuffer = Buffer.from(token);
        const suppliedBuffer = Buffer.from(supplied);
        if (expectedBuffer.length !== suppliedBuffer.length || !timingSafeEqual(expectedBuffer, suppliedBuffer)) return res.sendStatus(401);
        res.json({
            service: sample(),
            race: typeof getRaceMetrics === "function" ? getRaceMetrics() : null,
        });
    });

    const timer = setInterval(() => {
        const metrics = sample();
        const race = typeof getRaceMetrics === "function" ? getRaceMetrics() : null;
        console.log("[VX_DIAG] Runtime:", { ...metrics, race });
    }, 15000);
    timer.unref();
    return () => {
        clearInterval(timer);
        delay.disable();
    };
}
