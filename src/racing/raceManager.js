import * as T from "three";
import { points as chamonixPoints, gates as chamonixGates } from "../maps/chamonix/raceRoute.js";
import { PACIFIC_ROUTE_UV } from "../maps/pacificRush/raceRoute.js";
const geometryCache = new WeakMap();
const vec = (a) => new T.Vector3(...a);
function nearestRoadY(track, x, z, fallback = 0) {
    let best = Infinity,
        y = fallback;
    for (const s of track.samples) {
        const d = (s.p.x - x) ** 2 + (s.p.z - z) ** 2;
        if (d < best) {
            best = d;
            y = s.p.y;
        }
    }
    return y;
}
function raceGeometry(track) {
    if (geometryCache.has(track.roadTriangles)) return geometryCache.get(track.roadTriangles);
    const pacific = !!track.pacificRoute;
    let points, gs, start, spawn;
    if (pacific) {
        const r = track.pacificRoute;
        points = PACIFIC_ROUTE_UV.map(([u, v]) => {
            const x = r.x + u * r.span,
                z = r.z + v * r.span;
            return [x, nearestRoadY(track, x, z, track.getFrame().p.y), z];
        });
        const safe = { p: new T.Vector3(-70.7447738647461, 3.673441171646118, 112.82101440429688) };
        let oi = 0,
            bd = Infinity;
        for (let i = 0; i < points.length; i++) {
            const p = points[i],
                d = (p[0] - safe.p.x) ** 2 + (p[2] - safe.p.z) ** 2;
            if (d < bd) {
                bd = d;
                oi = i;
            }
        }
        points = points.slice(oi).concat(points.slice(0, oi));
        // Keep gates in the direction of the approved start orientation.
        const forward = new T.Vector3(0, 0, 1).applyQuaternion(
            new T.Quaternion(0.006532114464789629, -0.7053436636924744, 0.007057649549096823, -0.7088003158569336)
        );
        const tangent = vec(points[2]).sub(vec(points[points.length - 2]));
        if (tangent.dot(forward) < 0) points = [points[0], ...points.slice(1).reverse()];

        // The approved UV trace and the in-world Pacific start transform have
        // a small registration offset. Anchor the ordered route to the actual
        // start line before generating gates; otherwise progress starts tens
        // of metres away and the player is incorrectly classified as off-route.
        const PACIFIC_START = new T.Vector3(
            -70.7447738647461,
            3.673441171646118,
            112.82101440429688
        );
        const routeAnchor = vec(points[0]);
        const routeOffset = new T.Vector3(
            PACIFIC_START.x - routeAnchor.x,
            0,
            PACIFIC_START.z - routeAnchor.z
        );
        points = points.map(([x, y, z]) => {
            const px = x + routeOffset.x;
            const pz = z + routeOffset.z;
            return [px, nearestRoadY(track, px, pz, y), pz];
        });

        const gateCount = 25;
        gs = Array.from({ length: gateCount }, (_, j) => {
            const i = Math.floor((j * points.length) / gateCount),
                a = vec(points[(i - 2 + points.length) % points.length]),
                b = vec(points[(i + 2) % points.length]);
            const f = b.sub(a).setY(0).normalize(),
                p = vec(points[i]);
            return { p, f, n: new T.Vector3(-f.z, 0, f.x), lo: -9, hi: 9 };
        });
        start = gs[0];
        // The route was anchored to this approved start location above.
        const PACIFIC_ROTATION = new T.Quaternion(
            0.006532114464789629,
            -0.7053436636924744,
            0.007057649549096823,
            -0.7088003158569336
        );

        const pacificForward = new T.Vector3(0, 0, 1)
            .applyQuaternion(PACIFIC_ROTATION)
            .setY(0)
            .normalize();

        const pacificRight = new T.Vector3()
            .crossVectors(new T.Vector3(0, 1, 0), pacificForward)
            .normalize();

        start.p.copy(PACIFIC_START);
        start.f.copy(pacificForward);
        start.n.copy(pacificRight);
        start.lo = -8;
        start.hi = 8;

        spawn = {
            p: start.p.clone().addScaledVector(start.f, -7),
            tangent: start.f.clone(),
            normal: start.n.clone(),
        };
    } else {
        points = chamonixPoints;
        gs = chamonixGates.map((g) => ({
            ...g,
            p: vec(g.p),
            f: vec(g.f),
            n: new T.Vector3(-g.f[2], 0, g.f[0]),
        }));
        start = gs[0];
        start.p.set(46.3145, 36.38, 389.6796);
        start.f.set(-0.9511, 0, -0.3089).normalize();
        start.n.set(-start.f.z, 0, start.f.x);
        start.lo = -14.9;
        start.hi = 14.9;
        spawn = {
            p: new T.Vector3(53.9233, 35.8592, 392.1508),
            tangent: start.f.clone(),
            normal: start.n.clone(),
        };
    }
    const grid = Array.from({ length: 8 }, (_, i) => ({
        p: start.p
            .clone()
            .addScaledVector(start.f, -8 - Math.floor(i / 2) * 8)
            .addScaledVector(start.n, i % 2 ? 2 : -2),
        tangent: start.f.clone(),
    }));

    const geometry = { points, gs, start, spawn, grid };
    geometryCache.set(track.roadTriangles, geometry);
    return geometry;
}
export function createRace(scene, track, { headless = false, now = Date.now } = {}) {
    const panel = headless ? { hidden: true } : document.createElement("div");
    if (!headless) {
        panel.style.cssText = "position:fixed;top:100px;right:16px;z-index:40;background:#101923ed;color:white;padding:12px;border-radius:10px;font:14px Orbitron Variable, sans-serif;max-width:240px";
        panel.className = "vx-old-race";
        panel.hidden = true;
        panel.innerHTML = "<div data-hud hidden></div>";
        document.body.append(panel);
    }
    let mode = "free";
    const hud = headless ? { hidden: true } : panel.querySelector("[data-hud]");
    const group = new T.Group();
    if (!headless) scene.add(group);
    group.visible = false;
    const material = new T.MeshBasicMaterial({ color: 0x55e6ff });
    const pacific = !!track.pacificRoute;
    const { points, gs, start, spawn, grid } = raceGeometry(track);
    let online = null;
    const originalFrame = track.getFrame;
    const currentPosition = new T.Vector3();
    const previousPosition = new T.Vector3();
    let hasPrevious = false;

    let state = "idle",
        next = 1,
        lap = 1,
        clock = 0,
        count = 3,
        lapStart = 0,
        best = Infinity,
        wrong = 0,
        off = 0,
        invalid = false,
        started = false,
        refresh = 0;
    if (pacific && !headless) {
        const startVisual = new T.Group();
        startVisual.name = "VX_PACIFIC_START_FINISH";

        // Keep markings slightly above the road to prevent z-fighting.
        const roadY = start.p.y + 0.055;

        // ----- CHECKERED START / FINISH STRIP -----
        const stripWidth = 12;
        const stripDepth = 2.4;
        const cols = 12;
        const rows = 3;
        const cellW = stripWidth / cols;
        const cellD = stripDepth / rows;

        const whiteMat = new T.MeshBasicMaterial({
            color: 0xf4f4f4,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
        });

        const darkMat = new T.MeshBasicMaterial({
            color: 0x111111,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
        });

        for (let row = 0; row < rows; row++) {
            for (let col = 0; col < cols; col++) {
                const tile = new T.Mesh(
                    new T.PlaneGeometry(cellW, cellD),
                    (row + col) & 1 ? darkMat : whiteMat
                );

                tile.rotation.x = -Math.PI / 2;

                const lateral = -stripWidth / 2 + cellW / 2 + col * cellW;
                const forward = -stripDepth / 2 + cellD / 2 + row * cellD;

                tile.position
                    .copy(start.p)
                    .addScaledVector(start.n, lateral)
                    .addScaledVector(start.f, forward);

                tile.position.y = roadY;
                startVisual.add(tile);
            }
        }

        // Orient all PlaneGeometry markings with the road heading.
        // Tiles were already positioned in world space using start.f/start.n.
        // Only rotate each horizontal plane around Y to match the road heading.
        const markingYaw = Math.atan2(start.f.x, start.f.z);

        for (const marking of startVisual.children) {
            marking.rotation.set(-Math.PI / 2, 0, markingYaw);
        }

        scene.add(startVisual);
    }
    const marker = new T.Group();
    group.add(marker);
    for (const side of headless ? [] : [-1, 1]) {
        const pole = new T.Mesh(new T.BoxGeometry(0.25, 5, 0.25), material);
        pole.position.set(side, 2.5, 0);
        marker.add(pole);
    }
    const beam = new T.Mesh(new T.BoxGeometry(1, 0.3, 0.3), material);
    beam.position.y = 5;
    marker.add(beam);

    // Original map supplies the only visible finish marking.
    function showGate() {
        if (headless) return;
        marker.visible = next !== 0;
        const g = gs[next];
        marker.position.copy(g.p);
        marker.rotation.y = Math.atan2(g.n.x, g.n.z) - Math.PI / 2;
        marker.children[0].position.x = g.lo;
        marker.children[1].position.x = g.hi;
        beam.position.x = (g.lo + g.hi) / 2;
        beam.scale.x = g.hi - g.lo;
    }
    const fmt = (s) =>
        Number.isFinite(s) ? `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, "0")}` : "--";
    function display(p) {
        if (headless) return;
        hud.hidden = state === "idle";

        if (state === "idle") return;

        const g = gs[next];

        if (state === "countdown") {
            hud.innerHTML = `<div class="vx-race-lap">STARTING IN</div>
             <div class="vx-race-time">${
                 Number.isFinite(count) ? Math.max(1, Math.ceil(count)) : "LOADING"
             }</div>`;
            return;
        }

        if (state === "finished") {
            hud.innerHTML = `<div class="vx-race-lap">FINISHED</div>
             <div class="vx-race-time">${fmt(clock)}</div>
             <div class="vx-race-best">BEST ${fmt(best)}</div>
             <div class="vx-race-checkpoint">PRESS R TO RACE AGAIN</div>`;
            return;
        }

        const distance = p ? Math.round(p.distanceTo(g.p)) + " m" : "--";

        const checkpoint =
            next === 0
                ? "FINISH LINE"
                : "CP " +
                  String(next).padStart(2, "0") +
                  "/" +
                  String(gs.length - 1).padStart(2, "0");

        const progress =
            next === 0 ? 100 : Math.min(100, Math.max(0, ((next - 1) / (gs.length - 1)) * 100));

        const warning = invalid ? "OFF ROUTE / INVALID LAP" : wrong > 1 ? "WRONG WAY" : "";

        if (!hud.querySelector(".vx-race-time") || !hud.querySelector(".vx-race-progress")) {
            hud.innerHTML = `
             <div class="vx-race-lap"></div>
             <div class="vx-race-time"></div>
             <div class="vx-race-checkpoint"></div>
             <div class="vx-race-progress"><span></span></div>
             <div class="vx-race-best"></div>
             <div class="vx-race-warning" hidden></div>
         `;
        }

        const set = (selector, value) => {
            const el = hud.querySelector(selector);
            if (el.textContent !== value) el.textContent = value;
        };

        set(
            ".vx-race-lap",
            "LAP " + String(lap).padStart(2, "0") + "/" + String(online?.laps ?? 3).padStart(2, "0")
        );

        set(".vx-race-time", fmt(clock));
        set(".vx-race-checkpoint", checkpoint + " / " + distance);
        set(".vx-race-best", "BEST " + fmt(best));
        set(".vx-race-warning", warning);

        hud.querySelector(".vx-race-progress span").style.width = progress + "%";

        hud.querySelector(".vx-race-warning").hidden = !warning;
    }
    const origin = points.reduce(
        (best, p, i) =>
            Math.hypot(p[0] - start.p.x, p[1] - start.p.y, p[2] - start.p.z) <
            Math.hypot(
                points[best][0] - start.p.x,
                points[best][1] - start.p.y,
                points[best][2] - start.p.z
            )
                ? i
                : best,
        0
    );
    const arc = [0];
    for (let i = 1; i <= points.length; i++) {
        const a = points[(origin + i - 1) % points.length],
            b = points[(origin + i) % points.length];
        arc.push(arc[i - 1] + Math.hypot(...a.map((x, j) => x - b[j])));
    }
    const length = arc.at(-1);
    const boundaries = gs.map((g, j) =>
        j === 0
            ? 0
            : arc[
                  (points.reduce(
                      (best, p, i) =>
                          g.p.distanceToSquared(vec(p)) < g.p.distanceToSquared(vec(points[best]))
                              ? i
                              : best,
                      0
                  ) -
                      origin +
                      points.length) %
                      points.length
              ]
    );
    let lastLap = null,
        progress = 0,
        attempt = 0;
    function measure(near) {
        if (!started) {
            progress = 0;
            return;
        }
        if (near.index < 0 || near.distance > 28) return;
        const lo = boundaries[next === 0 ? gs.length - 1 : next - 1],
            hi = next === 0 ? length : boundaries[next];
        let x = arc[(near.index - origin + points.length) % points.length];
        if (next === 1 && x > length - 50) x = 0;
        if (next === 0 && x < 50) x = length;
        progress = Math.max(lo, Math.min(hi - 0.01, x)) / length;
    }
    let audioCount = null;
    function reset() {
        audioCount = null;
        lastLap = null;
        progress = 0;
        attempt = 0;
        if (mode !== "race") {
            stop();
            return;
        }
        state = "countdown";
        panel.hidden = false;
        group.visible = true;
        next = 1;
        lap = 1;
        clock = 0;
        count = 3;
        hasPrevious = false;
        lapStart = 0;
        best = Infinity;
        wrong = off = 0;
        invalid = false;
        started = false;
        refresh = 0;
        showGate();
        display();
    }
    function stop() {
        state = "idle";
        panel.hidden = true;
        group.visible = false;
        hud.hidden = true;
        hasPrevious = false;
    }
    track.getFrame = (...args) =>
        online ? online.frame : mode === "race" ? spawn : originalFrame(...args);
    function prepare(slot, laps) {
        const frame = { ...grid[slot], p: grid[slot].p.clone(), normal: start.n.clone() };
        let best = Infinity;
        for (const [a, b, c] of track.roadTriangles) {
            const den = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
            if (Math.abs(den) < 1e-9) continue;
            const u = ((b.z - c.z) * (frame.p.x - c.x) + (c.x - b.x) * (frame.p.z - c.z)) / den;
            const v = ((c.z - a.z) * (frame.p.x - c.x) + (a.x - c.x) * (frame.p.z - c.z)) / den;
            if (u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001) {
                const y = u * a.y + v * b.y + (1 - u - v) * c.y;
                const d = Math.abs(y - start.p.y);
                if (d < best) {
                    best = d;
                    frame.p.y = y;
                }
            }
        }
        if (!Number.isFinite(best)) {
            if (pacific) {
                frame.p.y = nearestRoadY(track, frame.p.x, frame.p.z, start.p.y);
            } else {
                throw Error("Grid road missing");
            }
        }
        online = { frame, laps, startAt: Infinity };
        mode = "race";
        reset();
    }
    function launch(at, authoritative = false) {
        if (online) { online.startAt = at; online.authoritative = authoritative; }
    }
    let authoritativeDisplayAt = -Infinity;
    function applyStandings(s, pos) {
        if (!online?.authoritative || !s || state === "countdown") return;
        const gateChanged = next !== s.next || lap !== s.lap;
        ({ lap, next, progress, attempt, started, invalid, lastLap, clock } = s);
        best = s.best ?? Infinity;
        wrong = s.wrong ? 2 : 0;
        if (s.finished) { state = "finished"; group.visible = false; }
        if (gateChanged) showGate();
        const at = now();
        if (gateChanged || s.finished || at - authoritativeDisplayAt >= 100) {
            authoritativeDisplayAt = at;
            display(currentPosition.set(pos.x, pos.y, pos.z));
        }
    }
    function endOnline() {
        online = null;
        stop();
        mode = "free";
    }

    // Spatial index for the smoothed centerline. No forced vehicle motion.
    const cells = new Map(),
        cell = 40;
    for (let i = 0; i < points.length; i++) {
        const p = points[i],
            key = Math.floor(p[0] / cell) + "," + Math.floor(p[2] / cell);
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(i);
    }
    function nearest(p) {
        let best = Infinity,
            index = -1;
        const x = Math.floor(p.x / cell),
            z = Math.floor(p.z / cell);
        for (let dx = -1; dx <= 1; dx++)
            for (let dz = -1; dz <= 1; dz++)
                for (const i of cells.get(x + dx + "," + (z + dz)) || []) {
                    const q = points[i],
                        d = (p.x - q[0]) ** 2 + (p.z - q[2]) ** 2 + (p.y - q[1]) ** 2;
                    if (d < best) {
                        best = d;
                        index = i;
                    }
                }
        return { distance: Math.sqrt(best), index };
    }
    function crossed(a, b, g) {
        const ax = a.x - g.p.x;
        const ay = a.y - g.p.y;
        const az = a.z - g.p.z;
        const bx = b.x - g.p.x;
        const by = b.y - g.p.y;
        const bz = b.z - g.p.z;

        const da = ax * g.f.x + ay * g.f.y + az * g.f.z;
        const db = bx * g.f.x + by * g.f.y + bz * g.f.z;

        if (!(da < 0 && db >= 0)) return false;

        const t = -da / (db - da);
        const ix = ax + (bx - ax) * t;
        const iy = ay + (by - ay) * t;
        const iz = az + (bz - az) * t;
        const lateral = ix * g.n.x + iy * g.n.y + iz * g.n.z;

        return lateral >= g.lo - 1 && lateral <= g.hi + 1 && Math.abs(iy) < 6;
    }
    function tick(dt, pos, velocity) {
        if (state === "idle" || state === "finished") return;
        const p = currentPosition.set(pos.x, pos.y, pos.z);
        if (state === "countdown") {
            count = online ? (online.startAt - now()) / 1000 : count - dt;
            previousPosition.copy(p);
            hasPrevious = true;
            const audioStep = Math.max(0, Math.ceil(count));
            if (Number.isFinite(audioStep) && audioStep <= 3 && audioStep !== audioCount) {
                audioCount = audioStep;
                if (!headless) window.dispatchEvent(new CustomEvent("vx:countdown-audio", { detail: audioStep }));
            }
            if (count <= 0) {
                state = "running";
                display(p);
            } else if (Math.ceil(count + dt) !== Math.ceil(count)) display(p);
            return;
        }
        if (online?.authoritative) return;
        clock = online ? Math.max(0, (now() - online.startAt) / 1000) : clock + dt;
        const near = nearest(p);
        if (started) {
            off = near.distance > 28 ? off + dt : 0;
            if (off > 2.5) invalid = true;
        }
        if (near.index >= 0) {
            const i = near.index,
                q = points[(i + 2) % points.length],
                r = points[(i + points.length - 2) % points.length];
            wrong = velocity.x * (q[0] - r[0]) + velocity.z * (q[2] - r[2]) < -15 ? wrong + dt : 0;
        }
        if (hasPrevious) {
            if (previousPosition.distanceTo(p) > 12) {
                invalid = true;
            } else if (!started) {
                if (crossed(previousPosition, p, start)) {
                    started = true;
                    lapStart = clock;
                    invalid = false;
                    off = 0;
                    wrong = 0;
                }
            } else if (crossed(previousPosition, p, gs[next])) {
                if (next === 0) {
                    attempt++;
                    if (!invalid) {
                        lastLap = clock - lapStart;
                        best = Math.min(best, clock - lapStart);
                        if (lap === (online?.laps ?? 3)) {
                            state = "finished";
                            group.visible = false;
                        } else lap++;
                    }
                    lapStart = clock;
                    invalid = false;
                    next = 1;
                } else next = (next + 1) % gs.length;
                showGate();
            }
        }
        if (state === "finished") progress = 1;
        else measure(near);
        previousPosition.copy(p);
        hasPrevious = true;
        refresh += dt;
        if (refresh > 0.1 || state === "finished") {
            refresh = 0;
            display(p);
        }
    }
    function recoveryToken(p) {
        if (state === "idle") return null;
        if (state === "finished") return false;
        if (state === "running" && (invalid || nearest(p).distance > 20)) return false;
        return { lap, next, started, invalid };
    }
    function onRecovery(pos, token) {
        if (state !== "running") return;
        previousPosition.set(pos.x, pos.y, pos.z);
        hasPrevious = true;
        if (token && (token.lap !== lap || token.next !== next || token.started !== started)) invalid = true;
        off = 0;
        wrong = 0;
        display(previousPosition);
    }
    return {
        setFreeMode() {
            mode = "free";
        },
        get mode() {
            return mode;
        },
        get circuitLength() {
            return length;
        },
        get standings() {
            return {
                lap,
                next,
                progress,
                attempt,
                started,
                invalid,
                wrong: wrong > 1,
                lastLap,
                best: Number.isFinite(best) ? best : null,
                clock,
                finished: state === "finished",
            };
        },
        reset,
        stop,
        tick,
        grid,
        recoveryToken,
        onRecovery,
        prepare,
        launch,
        applyStandings,
        endOnline,
        get online() {
            return !!online;
        },
        get finished() {
            return state === "finished";
        },
        get locked() {
            return state === "countdown";
        },
        get racing() {
            return state !== "idle";
        },
    };
}
