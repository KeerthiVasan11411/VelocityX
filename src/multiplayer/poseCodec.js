export function encodePose(d) {
    const mask = d.contacts.reduce((m, c, i) => m | (c ? 1 << i : 0), 0);
    const b = new ArrayBuffer(108 + 24 * d.contacts.filter(Boolean).length),
        v = new DataView(b);
    v.setUint8(0, 1);
    v.setUint8(1, mask);
    v.setUint8(2, d.flags.reduce((m, f, i) => m | (f ? 1 << i : 0), 0) | (d.headlights ? 8 : 0));
    v.setFloat64(4, d.seq, true);
    v.setFloat64(12, d.generation, true);
    v.setFloat64(20, d.captured ?? NaN, true);
    v.setFloat64(28, d.sent ?? NaN, true);
    let o = 36;
    for (const x of [...d.p, ...d.q, ...d.v, ...d.size, d.steer, ...d.spin]) {
        v.setFloat32(o, x, true);
        o += 4;
    }
    for (const c of d.contacts)
        if (c)
            for (const x of c) {
                v.setFloat32(o, x, true);
                o += 4;
            }
    return b;
}
export function decodePose(b) {
    if (!(b instanceof ArrayBuffer) && !ArrayBuffer.isView(b)) return null;
    const v =
        b instanceof ArrayBuffer
            ? new DataView(b)
            : new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (v.byteLength < 108 || v.getUint8(0) !== 1 || v.getUint8(3) !== 0) return null;
    const mask = v.getUint8(1),
        flags = v.getUint8(2);
    if (
        mask > 15 ||
        flags > 15 ||
        v.byteLength !== 108 + 24 * [0, 1, 2, 3].filter((i) => mask & (1 << i)).length
    )
        return null;
    const seq = v.getFloat64(4, true),
        generation = v.getFloat64(12, true),
        captured = v.getFloat64(20, true),
        sent = v.getFloat64(28, true);
    if (
        !Number.isSafeInteger(seq) ||
        seq < 0 ||
        !Number.isSafeInteger(generation) ||
        generation < 0
    )
        return null;
    let o = 36;
    const read = (n) =>
        Array.from({ length: n }, () => {
            const x = v.getFloat32(o, true);
            o += 4;
            return x;
        });
    const p = read(3),
        q = read(4),
        vel = read(3),
        size = read(3),
        steer = read(1)[0],
        spin = read(4);
    const contacts = Array.from({ length: 4 }, (_, i) => (mask & (1 << i) ? read(6) : null));
    if (
        ![...p, ...q, ...vel, ...size, steer, ...spin, ...contacts.flatMap((c) => c ?? [])].every(
            Number.isFinite
        )
    )
        return null;
    return {
        seq,
        generation,
        captured: Number.isFinite(captured) ? captured : null,
        sent: Number.isFinite(sent) ? sent : null,
        p,
        q,
        v: vel,
        size,
        steer,
        spin,
        flags: [0, 1, 2].map((i) => !!(flags & (1 << i))),
        headlights: !!(flags & 8),
        contacts,
    };
}
