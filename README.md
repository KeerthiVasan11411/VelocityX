# VelocityX

### Single-player browser-based 3D driving and racing game

VelocityX is a browser game built with **Three.js**, **Rapier Physics**, and **Vite**. It focuses on responsive vehicle handling, solo racing, and open-road driving across two large environments.

## Features

- Offline single-player Free Drive and Grand Circuit modes
- Nine selectable vehicles with individual handling and audio profiles
- Rapier-based vehicle physics, suspension, steering, braking, drifting, and recovery
- First-person cockpit and third-person chase cameras
- Brake lights, tyre marks, tyre smoke and dust effects
- Race checkpoints, lap timing, best-lap tracking, wrong-way and off-route validation
- Chamonix Alps and Pacific Rush maps
- Day, evening, night and snow environments
- Performance settings, minimap, fullscreen and responsive mobile controls

## Maps

- **Chamonix Alps** — mountainous roads, elevation changes, off-road terrain and dedicated race route.
- **Pacific Rush** — tropical road network, route checkpoints, safe-spawn detection and optimized static environment handling.

## Vehicles

VelocityX includes nine selectable vehicles: Executive Sedan, Sport Sedan, Luxury Limousine, Boxy Off-Roader, Muscle Coupe, Retro City Car, Electric Fastback, Mid-Engine Supercar and Rear-Engine Sports Coupe.

## Development

Requirements: Node.js 24.x and npm.

```bash
npm ci
npm run dev
```

Create a production build:

```bash
npm run build
npm run preview
```

Run validation:

```bash
npm test
npm run lint
```

There is no game server, account system, room system, or network dependency. The game runs locally in the browser after its static assets load.
