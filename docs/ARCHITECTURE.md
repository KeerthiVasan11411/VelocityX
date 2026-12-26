# VelocityX Architecture

VelocityX is a browser-only, single-player driving game. The runtime has no room service, remote players, network simulation, matchmaking or game server.

## Runtime flow

1. `src/game/main.js` installs the Garage and prepares the selected map opportunistically.
2. `src/garage/garage.js` owns vehicle selection, map selection, weather, graphics settings and Free Drive launch.
3. `src/garage/showroom.js` renders the selectable vehicle preview using the original vehicle assets.
4. `src/game/worldRuntime.js` is loaded only when Free Drive is requested.
5. `src/physics/driving.js` coordinates Rapier physics, vehicle controls, camera, recovery and fixed-step simulation.
6. `src/racing/raceManager.js` owns local checkpoint, lap and timing progression.
7. `src/ui/motorsportHUD.js` provides the driving HUD, minimap and pause/settings menus.

## Client responsibilities

### garage
Garage interface, vehicle showroom, map and weather selection, graphics controls and gameplay launch.

### game
Application bootstrap and lazy gameplay-world lifecycle.

### maps
Map-specific surface identification, routes, spawn logic and static batching. Large route-data files are data, not candidates for mechanical splitting.

### physics
Driving orchestration, Rapier integration and road safety. `driving.js` is a high-risk module because camera, controls, drift, recovery and fixed-step state are tightly coupled.

### racing
Local checkpoint gates, lap progression, timing, invalid-lap detection and recovery integration.

### vehicles
Vehicle configuration, GLB loading, body collision extraction and visual effects.

### graphics and camera
Rendering-quality features, frame pacing and cockpit presentation. Performance-sensitive shader and warm-up paths remain isolated from ordinary UI code.

### ui and styles
Driving HUD, settings, fullscreen and weather dialogs.

### audio
Local engine, road, tyre, wind and collision audio.

## Protected performance paths

The following areas should be changed only with targeted regression testing:

- Garage-first bootstrap and map transfer/parse preload
- Rapier fixed-step driving
- Drift and recovery behavior
- Cockpit and headlight warm-up
- Adaptive Ultra graphics rendering
- Audio preloading and spatial local audio
- Vehicle GLB loading and showroom preview

## Refactoring rules

1. Preserve the existing game content, vehicles, maps and driving concepts.
2. Keep map route data as data modules.
3. Do not split files only to reduce line count.
4. Validate lint, syntax, production build and runtime behavior after structural changes.
