import assert from "node:assert/strict";
import { mapFromUrl, mapLoadAction, mapUrl, validMap } from "../src/maps/mapTransition.js";

const base = "https://velocityx.example/?foo=keep#section";
assert.equal(mapFromUrl(base), "chamonix");
assert.equal(mapFromUrl(mapUrl(base, "pacific-rush")), "pacific-rush");
assert.equal(mapUrl(base, "pacific-rush").searchParams.get("foo"), "keep");
assert.equal(mapUrl(mapUrl(base, "pacific-rush"), "chamonix").searchParams.has("vxMap"), false);
assert.equal(mapLoadAction(null, "pacific-rush"), "initialize");
assert.equal(mapLoadAction("pacific-rush", "pacific-rush"), "reuse");
assert.equal(mapLoadAction("chamonix", "pacific-rush"), "navigate");
assert.equal(mapLoadAction("pacific-rush", "chamonix"), "navigate");
assert.equal(mapLoadAction("chamonix", "chamonix", true), "navigate");
assert.throws(() => mapLoadAction(null, "bad-map"));
assert.equal(validMap("chamonix"), true);
assert.equal(validMap("bad-map"), false);
console.log("Solo map transition tests passed.");
