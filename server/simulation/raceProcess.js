import { fork } from "node:child_process";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./raceWorker.js", import.meta.url));
const MIB = 1024 * 1024;
// Render's memory limit includes both processes and the native WASM compiler.
// Use the baseline WebAssembly compiler, not asynchronous TurboFan tier-up.
// Node 24 is pinned in package.json; these flags do not change Rapier geometry,
// simulation precision, tick rate, or client rendering.
export const RACE_NODE_ARGS = Object.freeze([
    "--max-old-space-size=128", "--max-semi-space-size=4", "--wasm-num-compilation-tasks=1",
    "--liftoff-only", "--no-wasm-tier-up", "--no-wasm-dynamic-tiering", "--expose-gc",
]);
const configured = Number(process.env.VX_RACE_RSS_LIMIT_MIB ?? 432);
export const RACE_RSS_LIMIT = (Number.isFinite(configured) && configured >= 128 ? configured : 432) * MIB;

// Native/WASM allocations live in a separate OS process. Only its exit
// returns the race slot, including after crashes, loading cancellations,
// and forced shutdown. No map or physics objects are shared with the lobby.
export class RaceProcess extends EventEmitter {
    constructor(data) {
        super();
        this.pendingInputs = new Map();
        this.inputBusy = false;
        this.stopping = false;
        this.closed = false;
        this.reportedRss = 0;
        this.peakCombinedRss = 0;
        this.child = fork(script, [], {
            serialization: "advanced",
            stdio: ["ignore", "inherit", "inherit", "ipc"],
            execArgv: [...RACE_NODE_ARGS],
            env: { ...process.env, MALLOC_ARENA_MAX: "2" },
        });
        this.done = new Promise((resolve) => { this.resolveDone = resolve; });
        this.child.on("message", (message) => {
            if (Number.isFinite(message.rss)) this.reportedRss = message.rss;
            if (!this.stopping) this.emit("message", message);
        });
        this.child.on("error", (error) => { if (!this.stopping) this.emit("error", error); });
        this.child.once("close", (code, signal) => {
            this.closed = true;
            this.stopping = true;
            clearTimeout(this.killTimer);
            this.pendingInputs.clear();
            this.resolveDone();
            this.emit("exit", code, signal);
        });
        this.send({ type: "init", data });
    }

    send(message, callback = () => {}) {
        if (!this.child.connected || this.closed) return false;
        try {
            this.child.send(message, (error) => {
                callback();
                if (error && !this.stopping) this.emit("error", error);
            });
            return true;
        } catch (error) {
            if (!this.stopping) this.emit("error", error);
            return false;
        }
    }

    postMessage(message) {
        if (this.stopping) return;
        if (message.type !== "inputs") {
            this.send(message);
            return;
        }
        // The clients repeat recent tick inputs. Under IPC pressure, keep
        // only the most recent redundant batch per driver, never a FIFO
        // of stale input packets competing with the simulation.
        this.pendingInputs.set(message.id, message);
        this.flushInputs();
    }

    flushInputs() {
        if (this.inputBusy || this.stopping || !this.pendingInputs.size) return;
        const inputs = [...this.pendingInputs.values()];
        this.pendingInputs.clear();
        this.inputBusy = true;
        if (!this.send({ type: "inputBatch", inputs }, () => {
            this.inputBusy = false;
            this.flushInputs();
        })) this.inputBusy = false;
    }

    combinedRss() {
        let rss = this.reportedRss;
        if (!this.closed && this.child.pid && process.platform === "linux") {
            try {
                const status = readFileSync("/proc/" + this.child.pid + "/status", "utf8");
                const match = /^VmRSS:\s+(\d+)\s+kB/m.exec(status);
                if (match) rss = Number(match[1]) * 1024;
            } catch { /* Child may be exiting; last report remains conservative. */ }
        }
        const combined = process.memoryUsage.rss() + (this.closed ? 0 : rss);
        this.peakCombinedRss = Math.max(this.peakCombinedRss, combined);
        return combined;
    }

    terminate() {
        if (this.closed || this.stopping) return this.done;
        this.stopping = true;
        this.pendingInputs.clear();
        this.send({ type: "shutdown" });
        // A child stuck inside a native call cannot service IPC. Terminate
        // it independently instead of reusing its memory or blocking lobby.
        this.killTimer = setTimeout(() => { if (!this.closed) this.child.kill("SIGKILL"); }, 1500);
        this.killTimer.unref();
        return this.done;
    }
}
