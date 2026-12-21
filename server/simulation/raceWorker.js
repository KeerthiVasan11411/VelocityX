import { parentPort, workerData } from "node:worker_threads";
import { loadRaceAssets } from "./preparedAssets.js";
import { AuthoritativeRace } from "./authoritativeRace.js";
import { FixedTickClock, HOST_CLOCK_LIMITS } from "./fixedTickClock.js";
import { monotonicEpoch, ONLINE_HZ } from "../../src/multiplayer/authoritativeProtocol.js";

let race, timer, clock, epoch, finished = false;
const post = (type, data = {}) => parentPort.postMessage({ type, ...data });
function fail(error) {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    post("error", { message: error.message, tick: clock?.tick ?? 0, rss: process.memoryUsage.rss() });
}
function publishResult() {
    if (!race) return;
    post("results", { rows: race.standings(), complete: race.complete });
    if (race.complete) {
        finished = true;
        clearInterval(timer);
    }
}

try {
    const assets = await loadRaceAssets(workerData.map, workerData.players, (stage) => post("loading", { stage }), workerData.preparedAssets);
    post("loading", { stage: "Creating authoritative grid" });
    race = new AuthoritativeRace({ ...assets, ...workerData });
    post("ready");
    parentPort.on("message", (message) => {
        if (finished) return;
        try {
            if (message.type === "start" && !clock) {
                epoch = message.epoch;
                let snapshotDue = false, standingsDue = false;
                clock = new FixedTickClock({
                    ...HOST_CLOCK_LIMITS,
                    now: monotonicEpoch,
                    step: (tick) => {
                        if (finished) return;
                        const result = race.step(tick);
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
                        clock.advance();
                        // Publish only the newest state after a catch-up batch.
                        // Never flood the parent or socket with obsolete poses.
                        if (!finished && snapshotDue) post("snapshot", race.snapshot(epoch));
                        if (!finished && standingsDue) post("standings", { rows: race.standings() });
                    } catch (error) { fail(error); }
                }, 16);
                post("snapshot", race.snapshot(epoch));
            } else if (message.type === "inputs") race.accept(message.id, message.commands);
            else if (message.type === "depart") {
                race.depart(message.id);
                publishResult();
            }
        } catch (error) { fail(error); }
    });
} catch (error) { fail(error); }
