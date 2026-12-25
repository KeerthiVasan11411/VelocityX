import assert from "node:assert/strict";
import { mapFromUrl, mapLoadAction, mapUrl, roomTransition, pendingRoomRequest } from "../src/multiplayer/mapTransition.js";

const base = "https://velocityx.example/?foo=keep#section";
assert.equal(mapFromUrl(base), "chamonix");
assert.equal(mapFromUrl(mapUrl(base, "pacific-rush")), "pacific-rush");
assert.equal(mapUrl(base, "pacific-rush").searchParams.get("foo"), "keep");
assert.equal(mapUrl(mapUrl(base, "pacific-rush"), "chamonix").searchParams.has("vxMap"), false);
assert.equal(mapLoadAction(null, "pacific-rush"), "initialize");
assert.equal(mapLoadAction("pacific-rush", "pacific-rush"), "reuse");
// Even an in-flight world import is map-specific.
assert.equal(mapLoadAction("chamonix", "pacific-rush"), "navigate");
assert.equal(mapLoadAction("pacific-rush", "chamonix"), "navigate");
assert.equal(mapLoadAction("chamonix", "chamonix", true), "navigate");
assert.throws(() => mapLoadAction(null, "bad-map"));
const data = { map: "pacific-rush", car: "sport-sedan", code: "ROOM", callSign: "Keerthi" };
const transition = roomTransition("room:join", data);
assert.deepEqual(pendingRoomRequest(JSON.parse(JSON.stringify(transition))), { event: "room:join", data });
assert.deepEqual(pendingRoomRequest(roomTransition("room:create", data)), { event: "room:create", data });
assert.equal(pendingRoomRequest({ ...transition, map: "chamonix" }), null);
assert.equal(pendingRoomRequest({ ...transition, mode: "free" }), null);
console.log("Map transition tests passed: first load, reverse switch, in-flight import, room continuation, and retry.");
