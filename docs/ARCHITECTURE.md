# VelocityX Architecture

VelocityX is a client-only, single-player browser game.

## Runtime

- `src/game/main.js` bootstraps the garage and lazily imports the selected world.
- `src/garage/` contains the vehicle showroom and solo game-mode selection.
- `src/game/worldRuntime.js` creates the Three.js scene, map, environment, HUD, audio and local game loop.
- `src/physics/` contains Rapier vehicle simulation, suspension, recovery and road safety.
- `src/racing/raceManager.js` validates local checkpoints, laps, timing and solo race progression.
- `src/maps/` contains map-specific geometry, routes, spawn points and static optimization.
- `src/vehicles/` contains the nine vehicle definitions, loading and visual effects.

## Game flow

1. The garage loads a vehicle preview and lets the player choose a map, environment and game mode.
2. The selected map is loaded only when the player starts.
3. Rapier prepares the local collision world and the selected vehicle is spawned.
4. The browser runs all driving, checkpoint and race timing locally.

## Build

Vite produces a static site. No Node.js application server or multiplayer simulation service is required.
