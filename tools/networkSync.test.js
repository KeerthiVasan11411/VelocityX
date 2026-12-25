import assert from "node:assert/strict";
import {
    receiveSnapshot,
    sampleSnapshot,
    reconcilePose,
} from "../src/multiplayer/networkSync.js";

const FRAME_MS = 1000 / 60;
const SPEED = 10;

function makePose(seq, generation = 0) {
    const seconds = (seq * FRAME_MS) / 1000;
    return {
        seq,
        generation,
        captured: seq * FRAME_MS,
        sent: seq * FRAME_MS,
        p: [SPEED * seconds, 0, 0],
        q: [0, 0, 0, 1],
        v: [SPEED, 0, 0],
        spin: [0, 0, 0, 0],
        steer: 0,
        flags: [true, false, false],
        headlights: false,
        contacts: [null, null, null, null],
    };
}

const peer = {
    buffer: [],
    delay: 30,
    jitter: 0,
    lastSeq: -1,
};

for (let seq = 0; seq < 6; seq++) {
    receiveSnapshot(peer, makePose(seq), 5 + seq * FRAME_MS);
}

// Missing optional server timestamps must fall back to arrival timing,
// not become a large negative but finite timeline after null arithmetic.
const timestampFallbackPeer = { buffer: [], delay: 30, jitter: 0, lastSeq: -1 };
const snapshotInterval = 1000 / 30;
for (let seq = 0; seq < 6; seq++) {
    const pose = { ...makePose(seq), captured: null, sent: null };
    receiveSnapshot(timestampFallbackPeer, pose, 2000 + seq * snapshotInterval);
}
assert.equal(timestampFallbackPeer.buffer.length, 6);
assert.ok(Math.abs(
    timestampFallbackPeer.buffer.at(-1).t -
    timestampFallbackPeer.buffer[0].t -
    5 * snapshotInterval
) < 1e-6, "missing timestamps use the expected 30 Hz arrival interval");

const normal = sampleSnapshot(peer, 5 + 5 * FRAME_MS);
assert.equal(peer.mode, "INTERP");
assert.ok(normal.p[0] >= makePose(3).p[0] - 0.05);
assert.ok(normal.p[0] <= makePose(5).p[0] + 0.05);

const visual = reconcilePose(peer, normal, 1 / 60);
assert.ok(Math.abs(visual.p[0] - normal.p[0]) < 1e-6);

// A server timestamp mapped into the local performance timeline already
// accounts for packet transit. Rendering must not subtract transit a second
// time, or high-latency opponents appear hundreds of milliseconds behind.
const delayedPeer = { buffer: [], delay: 30, jitter: 0, lastSeq: -1 };
for (let seq = 0; seq < 6; seq++) {
    const timelineTime = 1000 + seq * FRAME_MS;
    const arrivalTime = timelineTime + 134;
    receiveSnapshot(delayedPeer, makePose(seq), arrivalTime, timelineTime);
}
const delayedNow = 1000 + 5 * FRAME_MS + 134;
delayedPeer.delay = 30;
const delayedPose = sampleSnapshot(delayedPeer, delayedNow);
assert.ok(Math.abs(delayedPeer.transit - 134) < 1e-6);
assert.ok(Math.abs(delayedPeer.sampleTime - (delayedNow - 30)) < 1e-6,
    "mapped server timestamps must not have transit subtracted twice");
assert.equal(delayedPeer.mode, "HOLD",
    "prediction must enter HOLD when the required extrapolation exceeds the 80 ms safety horizon");
const delayedLastX = delayedPeer.buffer.at(-1).d.p[0];
assert.ok(delayedPose.p[0] > delayedLastX,
    "the pose should advance only through the bounded forecast, not replay stale buffered poses");
assert.ok(delayedPose.p[0] <= delayedLastX + SPEED * 0.08 + 0.01,
    "high-transit prediction must remain inside the 80 ms forecast bound");

const latestTime = peer.buffer.at(-1).t;
const predicted = sampleSnapshot(peer, latestTime + peer.delay + 50);
assert.equal(peer.mode, "PREDICT");
assert.ok(predicted.p[0] >= peer.buffer.at(-1).d.p[0]);

const held = sampleSnapshot(peer, latestTime + peer.delay + 150);
assert.equal(peer.mode, "HOLD");
assert.deepEqual(held.v, [0, 0, 0]);

peer.renderPosition.x += 0.5;
peer.lastMode = "PREDICT";
peer.lastRenderedSeq = peer.lastSeq;
peer.lastSeq += 1;
peer.mode = "INTERP";
const corrected = reconcilePose(peer, normal, 1 / 60);
assert.ok(corrected.p[0] > normal.p[0]);
assert.ok(corrected.p[0] < normal.p[0] + 0.5);

receiveSnapshot(peer, makePose(7, 1), 250);
assert.equal(peer.generation, 1);
assert.equal(peer.buffer.length, 1);
assert.equal(peer.renderPosition, null);

console.log("Network sync tests passed.");
