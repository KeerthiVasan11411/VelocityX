import { parentPort, workerData } from "node:worker_threads";
import { loadRaceAssets } from "./preparedAssets.js";
import { AuthoritativeRace } from "./authoritativeRace.js";
import { FixedTickClock } from "./fixedTickClock.js";
import { monotonicEpoch } from "../../src/multiplayer/authoritativeProtocol.js";

let race, timer, clock, epoch, finished = false;
const post = (type, data = {}) => parentPort.postMessage({ type, ...data });
function fail(error) {
    clearInterval(timer);
    post("error", { message: error.message });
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
                clock = new FixedTickClock({
                    now: monotonicEpoch,
                    step: (tick) => {
                        if (finished) return;
                        const result = race.step(tick);
                        if (result.snapshot) post("snapshot", race.snapshot(epoch));
                        if (tick % 24 === 0) post("standings", { rows: race.standings() });
                        if (result.changed) publishResult();
                    },
                });
                clock.last = epoch;
                timer = setInterval(() => {
                    if (monotonicEpoch() < epoch) return;
                    try {
                        clock.advance();
                    } catch (error) { fail(error); }
                }, 4);
                post("snapshot", race.snapshot(epoch));
            } else if (message.type === "inputs") race.accept(message.id, message.commands);
            else if (message.type === "depart") {
                race.depart(message.id);
                publishResult();
            }
        } catch (error) { fail(error); }
    });
} catch (error) { fail(error); }
