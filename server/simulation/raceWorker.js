import { loadRaceAssets } from "./preparedAssets.js";
import { AuthoritativeRace } from "./authoritativeRace.js";
import { FixedTickClock, HOST_CLOCK_LIMITS } from "./fixedTickClock.js";
import { monotonicEpoch, ONLINE_HZ } from "../../src/multiplayer/authoritativeProtocol.js";

let race, timer, clock, epoch, finished = false, initialized = false, closing = false;
let snapshotBusy = false;
let stepWindowCount = 0, stepWindowTotalMs = 0, stepWindowMaxMs = 0;
let advanceWindowMaxMs = 0, catchUpWindowTicks = 0, backlogWindowMaxMs = 0;
let snapshotWindowSent = 0, snapshotWindowSkippedBusy = 0;
let inputWindowBatches = 0, inputWindowCommands = 0;
const rss = () => process.memoryUsage.rss();
function shutdown() {
    if (closing) return;
    closing = finished = true;
    clearInterval(timer);
    try { race?.dispose(); }
    catch (error) { console.error("Race cleanup:", error.message); }
    // OS exit releases all native allocations, including WASM reserved
    // pages and any allocator caches that JS garbage collection cannot trim.
    process.exit(0);
}
process.on("disconnect", shutdown);
function post(type, data = {}) {
    if (!process.connected || closing) return;
    if (type === "snapshot" && snapshotBusy) return;
    if (type === "snapshot") snapshotBusy = true;
    try {
        process.send({ type, ...data }, (error) => {
            if (type === "snapshot") snapshotBusy = false;
            if (error) shutdown();
        });
    } catch { shutdown(); }
}
function fail(error) {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    post("error", { message: error.message, tick: clock?.tick ?? 0, rss: rss() });
}
function publishResult() {
    post("results", { rows: race.standings(), complete: race.complete });
    if (race.complete) {
        finished = true;
        clearInterval(timer);
    }
}

async function initialize(data) {
    const assets = await loadRaceAssets(data.map, data.players,
        (stage) => post("loading", { stage, rss: rss() }), data.preparedAssets);
    post("loading", { stage: "Creating authoritative grid", rss: rss() });
    race = new AuthoritativeRace({ ...assets, ...data });
    // Mesh input buffers have been copied into the native world. Collect
    // temporary decode objects before countdown, never during physics ticks.
    globalThis.gc?.();
    post("ready", { rss: rss() });
}

process.on("message", (message) => {
    if (message.type === "shutdown") return shutdown();
    if (finished) return;
    try {
        if (message.type === "init" && !initialized) {
            initialized = true;
            void initialize(message.data).catch(fail);
            return;
        }
        if (!race) return;
        if (message.type === "start" && !clock) {
            epoch = message.epoch;
            let snapshotDue = false, standingsDue = false;
            let reportAt = performance.now();
            clock = new FixedTickClock({
                ...HOST_CLOCK_LIMITS, now: monotonicEpoch,
                step: (tick) => {
                    if (finished) return;
                    const stepStarted = performance.now();
                    const result = race.step(tick);
                    const stepMs = performance.now() - stepStarted;
                    stepWindowCount++;
                    stepWindowTotalMs += stepMs;
                    stepWindowMaxMs = Math.max(stepWindowMaxMs, stepMs);
                    snapshotDue ||= result.snapshot;
                    standingsDue ||= tick % Math.max(1, Math.round(ONLINE_HZ / 5)) === 0;
                    if (result.changed) publishResult();
                },
            });
            clock.last = epoch;
            timer = setInterval(() => {
                if (monotonicEpoch() < epoch) return;
                try {
                    snapshotDue = standingsDue = false;
                    const advanceStarted = performance.now();
                    const advancedTicks = clock.advance();
                    advanceWindowMaxMs = Math.max(advanceWindowMaxMs, performance.now() - advanceStarted);
                    catchUpWindowTicks += Math.max(0, advancedTicks - 1);
                    backlogWindowMaxMs = Math.max(backlogWindowMaxMs, clock.accumulator);
                    // The same simulation steps and snapshot timeline, but
                    // no obsolete snapshots queued across a congested pipe.
                    if (!finished && snapshotDue && !snapshotBusy) {
                        post("snapshot", race.snapshot(epoch));
                        snapshotWindowSent++;
                    } else if (!finished && snapshotDue && snapshotBusy) {
                        snapshotWindowSkippedBusy++;
                    }
                    if (!finished && standingsDue) post("standings", { rows: race.standings() });
                    if (!finished && performance.now() - reportAt >= 5000) {
                        reportAt = performance.now();
                        post("metrics", {
                            rss: rss(),
                            tick: clock.tick,
                            backlogMs: Number(clock.accumulator.toFixed(2)),
                            backlogMaxMs: Number(backlogWindowMaxMs.toFixed(2)),
                            stepAvgMs: stepWindowCount ? Number((stepWindowTotalMs / stepWindowCount).toFixed(3)) : 0,
                            stepMaxMs: Number(stepWindowMaxMs.toFixed(3)),
                            advanceMaxMs: Number(advanceWindowMaxMs.toFixed(3)),
                            catchUpTicks: catchUpWindowTicks,
                            snapshotsSent: snapshotWindowSent,
                            snapshotsSkippedBusy: snapshotWindowSkippedBusy,
                            inputBatches: inputWindowBatches,
                            inputCommands: inputWindowCommands,
                        });
                        stepWindowCount = stepWindowTotalMs = stepWindowMaxMs = 0;
                        advanceWindowMaxMs = catchUpWindowTicks = backlogWindowMaxMs = 0;
                        snapshotWindowSent = snapshotWindowSkippedBusy = 0;
                        inputWindowBatches = inputWindowCommands = 0;
                    }
                } catch (error) { fail(error); }
            }, 16);
            post("snapshot", race.snapshot(epoch));
        } else if (message.type === "inputBatch") {
            inputWindowBatches += message.inputs.length;
            for (const input of message.inputs) {
                inputWindowCommands += input.commands.length;
                race.accept(input.id, input.commands);
            }
        } else if (message.type === "depart") {
            race.depart(message.id);
            publishResult();
        }
    } catch (error) { fail(error); }
});
