import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const packageJson = JSON.parse(read("package.json"));
assert.equal(existsSync(new URL("../server", import.meta.url)), false, "no game server remains");
assert.equal(existsSync(new URL("../src/multiplayer", import.meta.url)), false, "no multiplayer client remains");
assert.equal(existsSync(new URL("../src/physics/networkState.js", import.meta.url)), false);
assert.equal(existsSync(new URL("../src/physics/peerContacts.js", import.meta.url)), false);
assert.equal(packageJson.dependencies["socket.io"], undefined);
assert.equal(packageJson.dependencies["socket.io-client"], undefined);
assert.equal(packageJson.dependencies.express, undefined);
assert.equal(packageJson.scripts.server, undefined);

const main = read("src/game/main.js");
const garage = read("src/garage/garage.js");
const world = read("src/game/worldRuntime.js");
const driving = read("src/physics/driving.js");
const race = read("src/racing/raceManager.js");
const hud = read("src/ui/motorsportHUD.js");
const index = read("index.html");

assert.match(main, /installGarage/);
assert.match(garage, /vx:free-drive/);
assert.match(garage, /vx:load-world/);
assert.match(garage, /vx:return-garage/);
assert.match(world, /createDrivingSystem/);
assert.match(world, /vx:world-ready/);
assert.match(driving, /PHYSICS_DT/);
assert.match(race, /get standings/);
assert.match(hud, /RETURN TO GARAGE/);

for (const [name, source] of Object.entries({ main, garage, world, driving, race, hud, index })) {
    assert.doesNotMatch(source, /multiplayer|socket\.io|vx-multiplayer|vx-gameplay-transition|race\.online|networkPrediction|PeerContacts/i, name + " must remain single-player-only");
}
console.log("Single-player architecture checks passed.");
