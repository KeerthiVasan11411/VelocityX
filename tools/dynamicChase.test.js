import assert from "node:assert/strict";
import { createDynamicChaseState, updateDynamicChaseState } from "../src/camera/dynamicChase.js";

const state = createDynamicChaseState();
updateDynamicChaseState(state, { dt: 0, heading: 0, speedKmh: 0, slipAngle: 0, lateralSpeed: 0, grounded: true, snap: true });
assert.equal(state.rearDistance, 4.4, "low-speed camera should retain the close baseline");
assert.equal(state.fov, 60, "low-speed FOV should retain the baseline");

updateDynamicChaseState(state, { dt: 1 / 60, heading: 0, speedKmh: 180, slipAngle: 0, lateralSpeed: 0, grounded: true });
for (let i = 0; i < 90; i++) updateDynamicChaseState(state, { dt: 1 / 60, heading: 0, speedKmh: 180, slipAngle: 0, lateralSpeed: 0, grounded: true });
assert.ok(state.rearDistance > 5.9 && state.rearDistance <= 6.45, "high speed should pull the camera back smoothly");
assert.ok(state.fov > 67 && state.fov <= 70, "high speed should widen FOV within the designed cap");
assert.ok(state.lookAhead > 7, "high speed should increase road look-ahead");

for (let i = 0; i < 90; i++) updateDynamicChaseState(state, { dt: 1 / 60, heading: 0, speedKmh: 120, slipAngle: 28, lateralSpeed: 12, grounded: true });
assert.ok(state.driftBlend > 0.95, "measured high-speed slip should engage drift camera framing");
assert.ok(state.lateralOffset > 0.35 && state.lateralOffset <= 0.7, "camera should gently frame the direction of the slide");
assert.ok(state.fov <= 70, "drift FOV must remain bounded");

for (let i = 0; i < 30; i++) updateDynamicChaseState(state, { dt: 1 / 60, heading: 0, speedKmh: 90, slipAngle: 0, lateralSpeed: 0, grounded: false });
assert.ok(state.airborneLift > 0.3, "camera should smoothly lift while airborne");
for (let i = 0; i < 2; i++) updateDynamicChaseState(state, { dt: 1 / 60, heading: 0, speedKmh: 90, slipAngle: 0, lateralSpeed: 0, grounded: true });
assert.ok(state.landingKick > 0.8, "a meaningful landing should trigger a damped camera response");
for (let i = 0; i < 120; i++) updateDynamicChaseState(state, { dt: 1 / 60, heading: 0, speedKmh: 90, slipAngle: 0, lateralSpeed: 0, grounded: true });
assert.ok(state.landingKick < 0.01 && state.airborneLift < 0.02, "landing response should settle without persistent camera motion");
assert.ok(Math.abs(state.roll) <= 2.2 * Math.PI / 180, "camera banking must remain subtle and bounded");
console.log("DYNAMIC CHASE CAMERA PASS");
