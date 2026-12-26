import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const packageJson = JSON.parse(read("package.json"));
assert.equal(existsSync(new URL("../server", import.meta.url)), false, "no game server remains");
assert.equal(existsSync(new URL("../src/multiplayer", import.meta.url)), false, "no multiplayer client remains");
assert.equal(existsSync(new URL("../src/racing", import.meta.url)), false, "no unimplemented racing system remains");
assert.equal(existsSync(new URL("../src/maps/chamonix/raceRoute.js", import.meta.url)), false);
assert.equal(existsSync(new URL("../src/maps/pacificRush/raceRoute.js", import.meta.url)), false);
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
const hud = read("src/ui/motorsportHUD.js");
const index = read("index.html");
const pacificMap = read("src/maps/pacificRush/pacificRush.js");
const mobile = read("src/styles/mobile.css");
const spatialCulling = read("src/maps/spatialMeshCulling.js");

assert.match(main, /installGarage/);
assert.match(garage, /vx:free-drive/);
assert.match(garage, /vx:load-world/);
assert.match(garage, /vx:return-garage/);
assert.match(world, /createDrivingSystem/);
assert.match(world, /vx:world-ready/);
assert.match(driving, /PHYSICS_DT/);
assert.match(hud, /RETURN TO GARAGE/);
assert.doesNotMatch(pacificMap, /vx-multiplayer|installMapPicker/);
assert.match(spatialCulling, /pacificRush\/roadPathUV\.js/);
assert.equal(existsSync(new URL("../src/maps/pacificRush/roadPathUV.js", import.meta.url)), true);

for (const [name, source] of Object.entries({ main, garage, world, driving, hud, index, pacificMap, mobile })) {
    assert.doesNotMatch(source, /multiplayer|socket\.io|vx-multiplayer|vx-gameplay-transition|raceManager|raceRoute|race\.online|networkPrediction|PeerContacts|vx-old-race|vx-race-/i, name + " must remain single-player free-drive-only");
}
console.log("Single-player free-drive architecture checks passed.");
