import assert from "node:assert/strict";
import { createOriginValidator } from "../server/originPolicy.js";

const validate = createOriginValidator(new Set(["https://velocityx.example"]));

assert.equal(validate(undefined), true, "non-browser clients without an Origin remain supported");
assert.equal(validate("http://localhost:5173"), true);
assert.equal(validate("http://127.0.0.1:5173"), true);
assert.equal(validate("http://[::1]:5173"), true, "IPv6 loopback is a local development origin");
assert.equal(validate("http://192.168.1.20:5173"), true);
assert.equal(validate("http://10.0.0.20:5173"), true);
assert.equal(validate("http://172.16.0.1:5173"), true);
assert.equal(validate("http://172.31.255.254:5173"), true);
assert.equal(validate("http://172.32.0.1:5173"), false, "public 172.x addresses are not private");
assert.equal(validate("https://velocityx.example"), true, "configured origins remain allowed");
assert.equal(validate("https://untrusted.example"), false);
assert.equal(validate("not a URL"), false);

console.log("Origin policy checks passed.");
