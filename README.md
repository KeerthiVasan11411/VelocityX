# VelocityX — 3D Single-Player Driving Game

VelocityX is a browser-based 3D driving game built with Three.js, Rapier Physics, Vite and the Web Audio API.

Explore large environments in Free Drive, choose from the vehicle garage, tune the weather and graphics, and drive with keyboard or touch controls.

## Features

- Real-time 3D vehicle rendering and physics-based handling.
- Nine selectable vehicle models with individual specifications.
- Two large environments: Chamonix Alps and Pacific Rush.
- Free Drive with local checkpoint, lap and timing progression.
- Day, night, evening and snow environments.
- Cockpit and chase camera views.
- Vehicle lights, engine controls, recovery and reset.
- Engine, tyre, road, wind and collision audio.
- Speedometer, gear display, distance telemetry and minimap.
- Graphics quality, motion blur, FPS limit and audio settings.
- Keyboard, mouse, touch and fullscreen support.

## Requirements

- Node.js 24.x
- npm
- A modern browser with WebGL 2 support

## Run locally

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite.

## Production build

```bash
npm ci
npm run build
npm run preview
```

The production build is a static browser application. It does not require a game server, room service or network session.

## Controls

| Action | Keyboard |
| --- | --- |
| Accelerate | W / Up Arrow |
| Brake / reverse | S / Down Arrow |
| Steer | A / D or Left / Right Arrow |
| Handbrake | Space |
| Switch camera | C |
| Recover vehicle | T |
| Reset vehicle | R |
| Pause / resume | Escape |

Touch devices display on-screen steering and pedal controls.

## Project structure

```text
src/
  assets/       Smart asset loading
  audio/        Local driving audio
  camera/       Cockpit camera
  environment/  Weather and lighting
  game/         Bootstrap and gameplay world
  garage/       Garage interface and 3D vehicle showroom
  graphics/     Rendering quality and frame pacing
  maps/         Chamonix and Pacific Rush map logic
  physics/      Rapier vehicle physics and driving
  racing/       Local checkpoints, laps and timing
  ui/           Driving HUD, settings and dialogs
  vehicles/     Vehicle models, configuration and effects
public/
  assets/       Maps, vehicles, audio and branding
tools/          Syntax, performance and architecture tests
```

## Validation

```bash
npm run lint
npm run build
npm test
```

The checks cover JavaScript syntax, frame-performance helpers, and the single-player-only application structure.

## Credits

Third-party map, vehicle and audio asset credits and license details are documented in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).
