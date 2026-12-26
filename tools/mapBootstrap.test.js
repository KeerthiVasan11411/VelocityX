import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const main = readFileSync(new URL("../src/game/main.js", import.meta.url), "utf8");
const garage = readFileSync(new URL("../src/garage/garage.js", import.meta.url), "utf8");

assert.match(garage, /value="pacific-rush"/);
assert.match(main, /installGarage/);
assert.match(garage, /vx:free-drive/);
assert.match(garage, /vx:load-world/);
assert.match(garage, /pacific-rush/);
assert.match(garage, /chamonix/);
assert.doesNotMatch(index + main + garage, /multiplayer|socket\.io|room:create|room:join/i);
console.log("Single-player bootstrap checks passed for both maps and garage-to-world flow.");
