import { encodePose, decodePose } from "./poseCodec.js";

// One binary attachment per world snapshot, indexed by the frozen grid slots.
export function encodeWorldPoses(drivers, slots) {
    const packets = drivers.map((d) => ({ slot: slots.get(d.id), bytes: new Uint8Array(encodePose(d.pose)) }));
    const out = new Uint8Array(1 + packets.reduce((n, p) => n + 3 + p.bytes.length, 0));
    out[0] = packets.length;
    const view = new DataView(out.buffer);
    let offset = 1;
    for (const { slot, bytes } of packets) {
        view.setUint8(offset, slot);
        view.setUint16(offset + 1, bytes.length, true);
        out.set(bytes, offset + 3);
        offset += 3 + bytes.length;
    }
    return out;
}
export function decodeWorldPoses(packet) {
    if (!(packet instanceof ArrayBuffer) && !ArrayBuffer.isView(packet)) return null;
    const bytes = packet instanceof ArrayBuffer ? new Uint8Array(packet)
        : new Uint8Array(packet.buffer, packet.byteOffset, packet.byteLength);
    if (!bytes.length || bytes[0] > 8 || bytes.length > 1 + 8 * 207) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const poses = new Map();
    let offset = 1;
    for (let i = 0; i < bytes[0]; i++) {
        if (offset + 3 > bytes.length) return null;
        const slot = view.getUint8(offset), size = view.getUint16(offset + 1, true);
        offset += 3;
        if (slot >= 8 || poses.has(slot) || offset + size > bytes.length) return null;
        const pose = decodePose(bytes.subarray(offset, offset + size));
        if (!pose) return null;
        poses.set(slot, pose);
        offset += size;
    }
    return offset === bytes.length ? poses : null;
}
