# VelocityX

### Browser-Based 3D Multiplayer Racing Game

**VelocityX** is a real-time 3D racing game built for the web using **Three.js, Rapier Physics, Socket.IO, Express, Vite, and the Web Audio API**.

It combines physics-based vehicle handling, open-world free driving, synchronized multiplayer racing, dynamic environments, multiple vehicles, racing HUD systems, audio, and responsive controls in a browser-based experience.

Players can explore the maps in **Free Drive** or create and join multiplayer rooms to race together in real time.

---

## Features

### Driving & Vehicle Physics

- Physics-based vehicle movement powered by **Rapier**
- Acceleration, braking and reverse
- Steering with speed-dependent handling
- Handbrake and controlled drifting
- Vehicle suspension and wheel contact
- Collision handling
- Vehicle recovery and respawn systems
- Headlights
- Brake effects
- Tyre skid effects
- First-person cockpit camera
- Third-person chase camera

---

### Racing Maps

VelocityX currently includes two playable environments.

#### Chamonix Alps

A large mountainous racing environment featuring:

- Elevation changes
- Mountain roads
- Curved racing sections
- Off-road terrain
- Dedicated race route
- Map-specific collision handling
- Map-specific spawn logic

#### Pacific Rush

A tropical road network based on the Tahiti Maze environment featuring:

- Wide road networks
- Multiple driving sections
- Dedicated race route
- Safe-spawn detection
- Map-specific surface identification
- Optimized static environment handling

Map-specific runtime code is organized independently:

```text
src/maps/
├── chamonix/
│   ├── chamonix.js
│   ├── raceRoute.js
│   └── spawn.js
│
├── pacificRush/
│   ├── pacificRush.js
│   ├── raceRoute.js
│   └── spawn.js
│
└── staticBatching.js
```

---

## Vehicles

VelocityX currently includes **9 selectable vehicles**, each with its own mass, acceleration characteristics, maximum speed and audio profile.

| Vehicle | Top Speed |
|---|---:|
| Executive Sedan | 240 km/h |
| Sport Sedan | 260 km/h |
| Luxury Limousine | 220 km/h |
| Boxy Off-Roader | 180 km/h |
| Muscle Coupe | 280 km/h |
| Retro City Car | 150 km/h |
| Electric Fastback | 250 km/h |
| Mid-Engine Supercar | 320 km/h |
| Rear-Engine Sports Coupe | 300 km/h |

Vehicle physics configuration is centralized in:

```text
src/vehicles/vehicleConfig.js
```

---

## Dynamic Environments

VelocityX supports multiple environment modes that change lighting, sky color, reflections, fog and atmospheric effects.

Available environments:

- ☀️ **Day**
- 🌇 **Evening**
- 🌙 **Night**
- ❄️ **Snow**

Snow mode includes a dynamic particle-based snowfall system with mobile-aware particle counts.

---

## Multiplayer Racing

VelocityX uses **Socket.IO** for real-time multiplayer communication.

Players can:

- Create multiplayer rooms
- Join using a 6-character room code
- Choose a call sign
- Select a vehicle
- Select a map
- Select an environment
- Configure race laps
- Ready up before the race
- Race against other connected players
- View synchronized race results

### Multiplayer Limits

| Setting | Value |
|---|---|
| Maximum players | 8 |
| Minimum players to start | 2 |
| Lap range | 1–5 |
| Room code | 6 characters |
| Call sign length | 2–16 characters |

The host controls the race configuration and starts the race after the required players are ready.

---

## Multiplayer Synchronization

VelocityX protocol **10** uses an authoritative, input-driven racing simulation.

| Component | Implementation |
|---|---|
| Physics | 60 Hz online (120 Hz offline) Rapier, shared vehicle dynamics and original map/body collision geometry |
| Network snapshots | 30 Hz, server-timestamped, binary world poses and local authoritative state |
| Client inputs | Tick-stamped control masks, redundant recent commands, bounded input queues |
| Local response | Client-side prediction, acknowledged-tick reconciliation, bounded replay and visual-only corrections |
| Remote cars | Adaptive interpolation for distant cars; bounded near-car contact prediction with finite-mass collision bodies |
| Collisions and results | Single server physics world, server checkpoint validation, server-controlled recovery and classification |
| Isolation | One disposable OS process per race; one active race per low-memory host |
| Transport | Existing Socket.IO (WebSocket/TCP); unreliable-style volatile updates, not UDP |

The client never submits a vehicle position, collision impulse, lap result or finish claim. Race workers load trusted assets from the repository; no rendering is performed on the server. Offline mode retains the original shared driving system and camera.

Production builds first compile the client, then prepare trusted compact collision mesh packs and vehicle hulls in `dist/vx-server-assets/` (generated, not committed or served over HTTP). A portable SHA-256 manifest verifies both the packs and their source content independently of filesystem timestamps or checkout path. Server startup validates the deployed artifacts, reports `raceAssets: "prepared"` at `/health`, and refuses an incomplete build; race processes reconstruct the exact original collision meshes from verified packs, with no runtime GLB rebuild fallback. Use `npm ci && npm run build` as the Render build command and `npm start` as the start command. For local development, `npm run server` prepares packs before starting. The multiplayer lobby prepares the selected map before accepting readiness; internal map transitions preserve the room request and skip the VASS startup animation. The loading screen reports server and driver preparation, supports cancellation, and releases the room on timeout or failure.

The server runs a five-second tick-based countdown, after both the server and every participating client have loaded the required assets. The server uses bounded native WebAssembly compilation, memory monitoring, and a separate disposable simulation process. The next match cannot start until the previous simulation process has exited. A simulation overload fails the race safely rather than silently dropping physics ticks or restarting the lobby. All players must use the same multiplayer protocol version.

Reconciliation restores rigid-body state, drift state and the previous tick's suspension support normals, then replays pending commands. Soft corrections are rate-limited; major drift or authoritative recovery still corrects immediately. Close opponents use finite-mass prediction bodies with bounded velocity tracking, and share the local correction transform during close contacts. The server still resolves actual dynamic car-to-car momentum. Rapier's internal solver caches are not fully serialized, and residual corrections during contact or packet loss are expected. The multiplayer HUD displays the latest application RTT from existing clock probes, with stale samples marked unavailable. This is an original architecture inspired by competitive-game networking principles, not a reproduction of any proprietary game's implementation or guaranteed WAN performance.

---

## Racing System

VelocityX includes a complete race-management layer with:

- Starting grid
- Race countdown
- Checkpoints
- Lap tracking
- Race timing
- Best-lap tracking
- Route progress
- Wrong-way detection
- Off-route detection
- Invalid-lap handling
- Multiplayer standings
- Race completion detection
- Winner handling
- DNF handling
- Race result presentation

Race logic is primarily handled by:

```text
src/racing/raceManager.js
server/raceEvents.js
```

---

## Camera System

VelocityX focuses on two driving perspectives:

### Third-Person Chase Camera

Designed for high-speed racing with smooth vehicle tracking and terrain/elevation response.

### First-Person Cockpit Camera

Provides an immersive in-car driving perspective.

Switch between supported driving views using:

```text
C
```

---

## Controls

### Keyboard

| Control | Action |
|---|---|
| `W` / `↑` | Accelerate |
| `S` / `↓` | Brake / Reverse |
| `A` / `←` | Steer Left |
| `D` / `→` | Steer Right |
| `Space` | Handbrake / Drift |
| `C` | Change Camera |
| `T` | Recover Vehicle |
| `R` | Reset / Restart where applicable |
| `L` | Toggle Headlights |
| `Esc` | Menu / Pause interface |

---

## Mobile Support

VelocityX includes responsive mobile support with touch-based driving controls.

Mobile gameplay supports:

- Steering
- Accelerator
- Brake / reverse
- Handbrake
- HUD interaction
- Landscape-oriented gameplay
- Mobile-aware rendering
- Dynamic resolution handling
- Device-aware environmental effects

The rendering system adjusts workload based on screen size and device characteristics.

---

## Audio System

VelocityX uses the **Web Audio API** for its vehicle and environmental audio system.

Audio includes:

- Engine idle
- Engine acceleration
- Engine RPM response
- Electric motor sound
- Ignition
- Engine shutdown
- Gear shifting
- Normal braking
- Hard braking
- Handbrake
- Tyre skid
- Burnout
- Asphalt road noise
- Off-road noise
- Wind
- Collision impact
- Lobby audio

Different vehicles use different audio profiles to better match their driving characteristics.

---

## Graphics & Performance

VelocityX uses **Three.js/WebGL** for real-time rendering.

Graphics features include:

- Real-time 3D rendering
- GLTF/GLB map loading
- GLTF/GLB vehicle loading
- Dynamic lighting
- Environment reflections
- Fog
- Snow particles
- Texture anisotropic filtering
- Dynamic render resolution
- Configurable graphics quality
- FPS limiting
- Static map optimization
- Mobile-aware rendering
- High-performance WebGL renderer configuration

Available rendering quality levels:

```text
Low
Medium
High
Ultra
```

---

## Motorsport HUD

VelocityX includes a custom motorsport-style HUD for presenting important racing and vehicle information while keeping the driving view readable.

The UI integrates information such as:

- Vehicle speed
- Race state
- Lap information
- Checkpoint progress
- Race timing
- Best lap
- Multiplayer status
- Performance information
- Map information

---

## Technology Stack

### Frontend

- HTML5
- CSS3
- JavaScript ES Modules
- Three.js
- Rapier 3D
- Socket.IO Client
- Web Audio API
- Vite

### Backend

- Node.js
- Express
- Socket.IO
- Node HTTP Server

### Development

- npm
- Vite
- Nodemon
- Git
- GitHub
- GitHub Actions

---

## Project Architecture

```text
VelocityX/
│
├── .github/
│   └── workflows/
│       └── ci.yml
│
├── public/
│   └── assets/
│       ├── audio/
│       │   ├── lobby/
│       │   └── v3/
│       ├── branding/
│       ├── maps/
│       │   ├── chamonix/
│       │   └── pacific-rush/
│       └── vehicles/
│
├── server/
│   ├── index.js
│   ├── originPolicy.js
│   ├── roomState.js
│   └── raceEvents.js
│
├── src/
│   ├── audio/
│   │   ├── audioEngine.js
│   │   └── lobbyAudio.js
│   │
│   ├── camera/
│   │   └── cockpit.js
│   │
│   ├── environment/
│   │   ├── environmentConfig.js
│   │   └── environmentManager.js
│   │
│   ├── game/
│   │   ├── main.js
│   │   └── worldRuntime.js
│   │
│   ├── graphics/
│   │   └── ultraGraphics.js
│   │
│   ├── maps/
│   │   ├── chamonix/
│   │   │   ├── chamonix.js
│   │   │   ├── raceRoute.js
│   │   │   └── spawn.js
│   │   │
│   │   ├── pacificRush/
│   │   │   ├── pacificRush.js
│   │   │   ├── raceRoute.js
│   │   │   └── spawn.js
│   │   │
│   │   └── staticBatching.js
│   │
│   ├── multiplayer/
│   │   ├── lobby.js
│   │   ├── networkRace.js
│   │   ├── networkSync.js
│   │   ├── poseCodec.js
│   │   ├── showroom.js
│   │   └── socket.js
│   │
│   ├── physics/
│   │   ├── driving.js
│   │   ├── roadSafety.js
│   │   └── vehiclePhysics.js
│   │
│   ├── racing/
│   │   └── raceManager.js
│   │
│   ├── styles/
│   │   ├── lobby.css
│   │   ├── lobbyRuntime.css
│   │   ├── mobile.css
│   │   └── typography.css
│   │
│   ├── ui/
│   │   ├── fullscreenController.js
│   │   ├── motorsportHUD.js
│   │   ├── roomPlayerList.js
│   │   └── weatherDialog.js
│   │
│   └── vehicles/
│       ├── bodyCollision.js
│       ├── vehicleConfig.js
│       ├── vehicleEffects.js
│       └── vehicleLoader.js
│
├── .gitignore
├── index.html
├── LICENSE
├── package.json
├── package-lock.json
└── THIRD_PARTY_LICENSES.md
```

---

## Requirements

VelocityX requires:

```text
Node.js 24.x
npm
Modern WebGL-capable browser
```

For multiplayer testing across devices, all devices must be able to reach the machine running the VelocityX server.

---

## Installation

### 1. Clone the Repository

```bash
git clone https://github.com/KeerthiVasan11411/VelocityX.git
cd VelocityX
```

### 2. Install Dependencies

```bash
npm install
```

---

## Development

Start the Vite development server:

```bash
npm run dev
```

Vite is configured with:

```text
--host 0.0.0.0
```

which allows the development server to listen on available network interfaces.

---

## Multiplayer Server

Start the Socket.IO / Express server with:

```bash
npm run server
```

For backend development with automatic restart:

```bash
npm run server:dev
```

The server uses port:

```text
3000
```

by default.

A different port can be provided through the `PORT` environment variable.

---

## CORS Configuration

VelocityX automatically permits local development origins including:

- `localhost`
- `127.0.0.1`
- `::1`
- `192.168.x.x`
- `10.x.x.x`
- Private `172.16.x.x` – `172.31.x.x` networks

Additional public origins can be explicitly configured using:

```text
CORS_ORIGINS
```

Multiple origins should be comma-separated.

Example:

```bash
CORS_ORIGINS=https://example.com,https://game.example.com npm start
```

---

## 🩺 Server Health Check

The backend exposes:

```text
GET /health
```

The endpoint reports information including:

```json
{
  "status": "online",
  "game": "VelocityX",
  "multiplayer": "online",
  "activeRooms": 0,
  "connectedPlayers": 0
}
```

---

## Validation

Run the project's source validation:

```bash
npm test
```

Validation includes syntax checks, snapshot interpolation, input protocol bounds, fixed-clock behavior, eight-player Rapier simulation, actual car-car collisions, deterministic latency/jitter/loss/recovery simulations, independent steering response and near-peer hull separation. Run `node tools/gameplayPrediction.test.js --real` after preparing the real assets to also exercise both maps. When the public GLBs are present, it also loads both real maps and all nine vehicle hulls for an eight-car smoke test. CI requires the assets. Run the real-asset test explicitly with `npm run test:assets`. The live integration test drives eight Socket.IO clients through the real race process, snapshots and disconnect cleanup. Use `npm run test:race-endurance` for repeated sessions and `npm run test:browser-race` for graphical Chromium integration. For live browser playtests, run `vxNetcodeDiagnostics()` in the developer console to inspect RTT, input lead, acknowledged/predicted ticks, corrections and per-peer buffer metrics.

---

## Production Build

Create an optimized production build:

```bash
npm run build
```

The generated application is placed in:

```text
dist/
```

Preview the production build using:

```bash
npm run preview
```

---

## Continuous Integration

VelocityX uses **GitHub Actions** for automated validation.

The CI workflow performs:

1. Repository checkout
2. Node.js setup
3. Dependency installation
4. Lint, syntax, protocol, physics and actual-asset tests
5. Production build

Workflow configuration:

```text
.github/workflows/ci.yml
```

This helps prevent broken source changes from being merged without basic validation.

---

## Multiplayer Validation & Safety

The VelocityX backend validates multiplayer data before accepting it.

Server-side protections include:

- Vehicle whitelist validation
- Call-sign validation
- Lap-count validation
- Map validation
- Environment validation
- Room-state validation
- Host permission checks
- Race-state checks
- Race ID and protocol validation
- Bounded input ticks, redundant batches, per-socket input rate limits
- Neutral controls after stale input
- Trusted server map and vehicle physics; no client-supplied position or finishing claims
- Worker capacity limit and loading/runtime watchdog
- Restricted Socket.IO message size
- Explicit CORS handling

These checks help reject malformed or invalid multiplayer state.

---

## npm Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Start Vite development server |
| `npm run build` | Create production build |
| `npm run preview` | Preview production build |
| `npm run server` | Start multiplayer server |
| `npm run server:dev` | Start server using Nodemon |
| `npm start` | Start multiplayer server |
| `npm test` | Run source syntax validation |

---

## Main Dependencies

| Technology | Purpose |
|---|---|
| Three.js | 3D rendering and scene management |
| Rapier 3D | Vehicle and collision physics |
| Socket.IO | Real-time multiplayer communication |
| Socket.IO Client | Browser multiplayer client |
| Express | Backend HTTP server |
| Vite | Development and production build tooling |
| Orbitron | Motorsport/game typography |
| Barlow Condensed | Interface typography |

---

## Asset Organization

Runtime assets are separated from application source code.

```text
public/assets/
├── audio/
│   ├── lobby/
│   └── v3/
│
├── branding/
│
├── maps/
│   ├── chamonix/
│   └── pacific-rush/
│
└── vehicles/
```

This keeps application logic under `src/` while static game assets remain under `public/assets/`.

---

## License

VelocityX source code is released under the **ISC License**.

```text
Copyright (c) 2026 Keerthi Vasan S.
```

See:

```text
LICENSE
```

for the complete software license.

### Important

The VelocityX software license does **not** replace the licenses of third-party assets included in the project.

Maps, vehicle models and source audio recordings remain subject to their respective licenses.

See:

```text
THIRD_PARTY_LICENSES.md
```

and:

```text
public/assets/vehicles/CREDITS.txt
```

for attribution and licensing information.

---

## Third-Party Assets

VelocityX uses third-party assets from their respective creators.

### Map Assets

**Chamonix Alps** and **Pacific Rush / Tahiti Maze**

Creator:

**amogusstrikesback2**

License:

**Creative Commons Attribution 4.0 International — CC BY 4.0**

### Vehicle Models

Creator:

**Vinish.Dev**

License:

**Creative Commons Attribution 4.0 International — CC BY 4.0**

### Driving Audio Sources

The VelocityX V3 driving audio system uses processed recordings sourced from **Freesound**.

The documented source recordings are licensed under:

**Creative Commons Zero 1.0 Universal — CC0 1.0**

Complete creator information, source IDs and licensing details are preserved in:

```text
THIRD_PARTY_LICENSES.md
```

VelocityX does not claim ownership of third-party assets.

---

## Author

### Keerthi Vasan S.

VelocityX is developed as a browser-based 3D racing project focused on combining:

- Real-time 3D graphics
- Vehicle physics
- Multiplayer networking
- Racing systems
- Game UI/UX
- Audio engineering
- Responsive gameplay
- Performance optimization

---

## Project Status

**VelocityX v1.0.0**

Current major systems include:

- Two playable maps
- Nine selectable vehicles
- Physics-based driving
- Free Drive
- Multiplayer rooms
- Real-time multiplayer races
- Up to eight players
- Race checkpoints and lap validation
- Multiplayer standings and results
- First-person cockpit view
- Third-person chase view
- Dynamic Day / Evening / Night / Snow environments
- Vehicle audio system
- Motorsport HUD
- Mobile-aware interface and rendering
- Production build pipeline
- GitHub Actions CI
- Third-party asset attribution

---

<div align="center">

# VELOCITYX

### DRIVE • COMPETE • DOMINATE

**Built with Three.js • Rapier • Socket.IO • Node.js**

</div>
