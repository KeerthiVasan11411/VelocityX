// Online physics runs at 60 Hz; bandwidth stays at 30 world snapshots/sec.
// Rendering remains independent and offline driving retains its 120 Hz step.
export const PROTOCOL = 12;
export const ONLINE_HZ = 60;
export const ONLINE_DT = 1 / ONLINE_HZ;
export const TICK_MS = 1000 / ONLINE_HZ;
export const SNAPSHOT_INTERVAL = 2;
export const GREEN_TICK = ONLINE_HZ * 5;
export const MAX_FUTURE_TICKS = Math.ceil(750 / TICK_MS);
export const INPUT_HOLD_TICKS = Math.ceil(300 / TICK_MS);
export const MAX_BATCH = 32;
export const monotonicEpoch = () => performance.timeOrigin + performance.now();

const keys = ["accelerate", "brake", "left", "right", "handbrake", "headlights", "recover"];
export const packControls = (input) => keys.reduce((mask, key, i) => mask | (input[key] ? 1 << i : 0), 0);
export const unpackControls = (mask) => Object.fromEntries(keys.map((key, i) => [key, !!(mask & (1 << i))]));

// A batch repeats a short contiguous range of recent commands. The first accepted
// command for a tick wins; duplicates and expired ticks cannot change history.
export function encodeInputs(commands) {
    if (!Array.isArray(commands) || !commands.length || commands.length > MAX_BATCH)
        throw Error("Invalid input batch");

    const firstTick = commands[0].tick;
    const lastTick = firstTick + commands.length - 1;
    if (!Number.isInteger(firstTick) || firstTick < 1 || lastTick > 0xffffffff)
        throw Error("Invalid input command");

    const data = new Uint8Array(5 + commands.length);
    const view = new DataView(data.buffer);
    view.setUint32(0, firstTick, true);
    data[4] = commands.length;

    for (let i = 0; i < commands.length; i++) {
        if (commands[i].tick !== firstTick + i || !validMask(commands[i].mask))
            throw Error("Invalid input command");
        data[5 + i] = commands[i].mask;
    }

    return data;
}
const validMask = (mask) => Number.isInteger(mask) && mask >= 0 && mask <= 127;
export function decodeInputs(packet) {
    if (!(packet instanceof ArrayBuffer) && !ArrayBuffer.isView(packet)) return null;
    const view = packet instanceof ArrayBuffer
        ? new DataView(packet) : new DataView(packet.buffer, packet.byteOffset, packet.byteLength);
    if (view.byteLength < 6 || view.byteLength > 5 + MAX_BATCH) return null;
    const first = view.getUint32(0, true), count = view.getUint8(4);
    if (!first || !count || count !== view.byteLength - 5 || first + count > 0x100000000) return null;
    const commands = [];
    for (let i = 0; i < count; i++) {
        const mask = view.getUint8(5 + i);
        if (!validMask(mask)) return null;
        commands.push({ tick: first + i, mask });
    }
    return commands;
}

export class InputQueue {
    pending = new Map();
    mask = 0;
    lastInput = -Infinity;
    // Highest contiguous tick accepted (or already passed by the simulation).
    // Never acknowledge across a future gap: a later packet may still fill it.
    ackTick = 0;
    accept(commands, currentTick) {
        if (!Array.isArray(commands) || commands.length > MAX_BATCH) return;
        this.ackTick = Math.max(this.ackTick, currentTick);
        for (const { tick, mask } of commands) {
            if (!Number.isInteger(tick) || tick <= currentTick ||
                tick > currentTick + MAX_FUTURE_TICKS || !validMask(mask) || this.pending.has(tick)) continue;
            this.pending.set(tick, mask);
        }
        while (this.pending.has(this.ackTick + 1)) this.ackTick++;
    }
    consume(tick) {
        if (this.pending.has(tick)) {
            this.mask = this.pending.get(tick);
            this.lastInput = tick;
            this.pending.delete(tick);
        }
        if (tick - this.lastInput > INPUT_HOLD_TICKS) this.mask &= 32; // keep lights, neutralize motion
        return unpackControls(this.mask);
    }
}
