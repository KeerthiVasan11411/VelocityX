# VelocityX Architecture

This document describes the runtime boundaries that should be preserved when extending or refactoring VelocityX.

## Runtime flow

1. `src/game/main.js` boots the garage/lobby first.
2. Selected map assets and Rapier are prepared opportunistically while the garage is active.
3. `src/game/worldRuntime.js` is loaded only when gameplay requests the world.
4. `src/physics/driving.js` coordinates the active vehicle, controls, camera, recovery and fixed-step driving runtime.
5. `src/physics/vehiclePhysics.js` owns Rapier world creation and static collision construction.
6. `src/racing/raceManager.js` owns local race route/lap progression.
7. Multiplayer client state is handled by `src/multiplayer/`; authoritative room/race state is handled by `server/`.

## Client responsibilities

### game
Application bootstrap and lazy gameplay-world lifecycle.

### maps
Map-specific surface identification, routes, spawn logic and static batching. Large route-data files are data, not candidates for mechanical splitting.

### physics
Driving orchestration, Rapier integration and road safety. `driving.js` is intentionally treated as a high-risk module because camera, controls, drift, recovery and fixed-step state are tightly coupled.

### multiplayer
Lobby/room UI, showroom, socket transport, race synchronization, snapshot interpolation and pose encoding.

### vehicles
Vehicle configuration, GLB loading, body collision extraction and vehicle visual effects.

### graphics and camera
Rendering-quality features and cockpit presentation. Performance-sensitive shader/warm-up paths should remain isolated from ordinary UI refactors.

### ui and styles
Presentation modules and styling. Prefer moving presentation-only responsibilities here instead of adding more DOM/CSS construction to gameplay orchestrators.

### audio
Lobby and driving audio engines.

## Server responsibilities

### index.js
HTTP/Socket.IO composition root. Creates the server, owns the room collection, wires room events and installs race events.

### roomState.js
Pure room-domain helpers: room codes, validation, public room serialization and ready-state reset.

### originPolicy.js
CORS origin policy for local/LAN and explicitly configured public origins.

### raceEvents.js
Race lifecycle, standings, pose validation/relay and multiplayer collision events. This is latency-sensitive code and should not be reorganized without multiplayer stress testing.

## Protected performance paths

The following areas should be changed only with targeted regression testing:

- garage-first bootstrap and map transfer/parse preload
- Rapier 120 Hz fixed-step driving
- drift and recovery behavior
- cockpit/headlight warm-up
- Ultra graphics adaptive rendering
- multiplayer snapshot interpolation and reconciliation
- bounded/volatile server pose relay
- multiplayer collision compensation

## Refactoring rules

1. Preserve public APIs before moving implementation.
2. Extract presentation and pure-domain code before simulation code.
3. Do not split files only to reduce line count.
4. Keep map route data as data modules.
5. Do not remove `VX_*` markers unless the associated behavior has been proven obsolete.
6. Validate lint, syntax, production build and runtime behavior after structural changes.
7. Stress-test multiplayer changes that touch synchronization, relay, collision or race timing.
