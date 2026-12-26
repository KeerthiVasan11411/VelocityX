import assert from "node:assert/strict";
import { mapFromUrl, mapUrl, validMap } from "../src/maps/mapTransition.js";

const base = "https://velocityx.example/?foo=keep#section";
assert.equal(mapFromUrl(base), "chamonix");
assert.equal(mapFromUrl(mapUrl(base, "pacific-rush")), "pacific-rush");
assert.equal(mapUrl(base, "pacific-rush").searchParams.get("foo"), "keep");
assert.equal(mapUrl(mapUrl(base, "pacific-rush"), "chamonix").searchParams.has("vxMap"), false);
assert.equal(validMap("chamonix"), true);
assert.equal(validMap("pacific-rush"), true);
assert.equal(validMap("bad-map"), false);
assert.throws(() => mapUrl(base, "bad-map"));
console.log("Solo map URL tests passed.");
