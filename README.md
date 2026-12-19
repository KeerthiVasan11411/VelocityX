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

The multiplayer system includes more than basic position broadcasting.

VelocityX implements:

- Vehicle pose synchronization
- Position and rotation synchronization
- Velocity synchronization
- Steering synchronization
- Wheel rotation synchronization
- Vehicle state synchronization
- Headlight synchronization
- Snapshot handling
- Remote vehicle interpolation
- Pose reconciliation
- Server clock synchronization
- Packet sequence validation
- Respawn generation tracking
- Multiplayer collision handling
- Race progress synchronization
- Server-managed race standings
- Network telemetry
- Development network-condition simulation

The current multiplayer race protocol is:

```text
Protocol Version: 4
```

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

The current validation checks the Node.js syntax of the server entry point and main game module.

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
4. Syntax validation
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
- Packet sequence validation
- Position and rotation bounds
- Velocity bounds
- Vehicle-size validation
- Steering validation
- Contact validation
- Respawn generation validation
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
