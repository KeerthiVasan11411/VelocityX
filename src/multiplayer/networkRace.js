import * as T from "three";

import { encodePose, decodePose } from "./poseCodec.js";
import { receiveSnapshot, sampleSnapshot, reconcilePose } from "./networkSync.js";
import { createVehicleEffects } from "../vehicles/vehicleEffects.js";
import { socket } from "./socket.js";
import { loadVehicle, disposeVehicle } from "../vehicles/vehicleLoader.js";
export function installNetworkRace({ scene, camera, renderer, driving, race, environment }) {
    let session = null,
        offset = 0,
        finished = false,
        boardElapsed = 0,
        rows = [],
        seq = 0;
    let lastImpactId = 0,
        lastSentGeneration = -1,
        lastPoseSignature = "",
        lastPoseImpact = -1; // VX_NETCODE_V4_STAGE2A
    let ping = null,
        probeAt = 0,
        probePending = false,
        lastSend = 0,
        statusTimer = 0;
    const netYaw = new T.Quaternion(),
        netRoll = new T.Quaternion(),
        netY = new T.Vector3(0, 1, 0),
        netX = new T.Vector3(1, 0, 0),
        netVel = new T.Vector3(),
        netFwd = new T.Vector3();

    // VX_MULTIPLAYER_SMOOTHNESS_V3
    let lastDiagnosticsUpdate = -Infinity;
    let clockSamples = [];
    const diagnostics = document.createElement("div");
    diagnostics.style.cssText =
        "position:fixed;left:auto;top:auto;right:max(8px,env(safe-area-inset-right));bottom:max(5px,env(safe-area-inset-bottom));z-index:85;background:transparent;padding:2px 4px;font:600 11px Orbitron Variable, sans-serif;pointer-events:none;text-shadow:0 1px 3px #000;font-variant-numeric:tabular-nums;white-space:nowrap";
    diagnostics.hidden = true;
    document.body.append(diagnostics);
    function sample(p, now, dt) {
        return sampleSnapshot(p, now, dt);
    }
    const board = document.createElement("section");
    board.id = "vx-live-standings";
    board.hidden = true;
    document.body.append(board);
    const css = document.createElement("style");
    css.textContent = `#vx-live-standings {
    position: fixed;
    top: 94px;
    left: max(24px, env(safe-area-inset-left));
    width: 175px;
    max-width: 30vw;
    z-index: 85;
    background: transparent;
    color: white;
    border: 0;
    padding: 0;
    font: 600 11px Orbitron Variable, sans-serif;
    pointer-events: none;
    font-variant-numeric: tabular-nums;
    text-shadow: 0 1px 3px #000, 0 0 5px #000;
}

#vx-live-standings[hidden],
body.vx-menu-open #vx-live-standings {
    display: none;
}

#vx-live-standings header {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    margin-bottom: 5px;
}

#vx-live-standings header small {
    font-size: 9px;
    letter-spacing: 1.5px;
}

#vx-live-standings header strong {
    font-size: 30px;
    line-height: 1.1;
    font-weight: 900;
    color: #ff914d;
}

#vx-live-standings .lb-row {
    display: grid;
    grid-template-columns: 16px minmax(0,1fr) auto;
    gap: 5px;
    padding: 2px 0;
    background: transparent;
    margin: 0;
}

#vx-live-standings .lb-row.me {
    color: #ffb080;
    font-weight: 900;
}

#vx-live-standings .lb-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

#vx-live-standings footer {
    margin-top: 5px;
    font-size: 9px;
    white-space: pre-line;
}

@media (any-pointer:coarse), (max-height:550px) {
    #vx-live-standings {
        top: 95px;
        left: max(12px, env(safe-area-inset-left));
        width: 140px;
        font-size: 9px;
        max-height: 30vh;
        overflow: hidden;
    }

    #vx-live-standings header strong {
        font-size: 24px;
    }
}`;
    document.head.append(css);
    const time = (s) =>
        Number.isFinite(s) ? Math.floor(s / 60) + ":" + (s % 60).toFixed(2).padStart(5, "0") : "--";
    let expanded = false;
    window.addEventListener("keydown", (e) => {
        if (
            e.code === "Tab" &&
            session &&
            !board.hidden &&
            !document.body.classList.contains("vx-menu-open") &&
            !e.ctrlKey &&
            !e.altKey &&
            !e.metaKey
        ) {
            e.preventDefault();
            expanded = true;
            renderBoard();
        }
    });
    window.addEventListener("keyup", (e) => {
        if (e.code === "Tab" && expanded) {
            expanded = false;
            renderBoard();
        }
    });
    window.addEventListener("blur", () => {
        expanded = false;
        renderBoard();
    });
    function renderBoard() {
        if (!session) return;
        const s = race.standings,
            rank = rows.findIndex((p) => p.id === socket.id),
            me = rows[rank];
        board.hidden = false;
        board.replaceChildren();
        const h = document.createElement("header");
        const positionLabel = document.createElement("small");
        positionLabel.textContent = "POSITION";
        const positionValue = document.createElement("strong");
        positionValue.textContent = `${rank < 0 ? "--" : String(rank + 1).padStart(2, "0")}/${String(session.players.length).padStart(2, "0")}`;
        h.append(positionLabel, positionValue);
        board.append(h);
        const distance = (p) => (p.lap - 1 + p.progress) * race.circuitLength;
        for (const [i, p] of rows.entries()) {
            if (!expanded && (rank < 0 || Math.abs(i - rank) > 1)) continue;
            const row = document.createElement("div");
            row.className = "lb-row" + (p.id === socket.id ? " me" : "");
            const delta = me ? Math.round(Math.abs(distance(p) - distance(me))) : 0;
            const gap =
                p.status !== "RACING"
                    ? p.status
                    : p.id === socket.id
                      ? "YOU"
                      : !me || !p.started || !me.started
                        ? "--"
                        : `${i < rank ? "+" : "-"}${delta} m`;
            for (const [j, value] of [String(i + 1), p.name, gap].entries()) {
                const span = document.createElement("span");
                if (j === 1) span.className = "lb-name";
                span.textContent = value;
                row.append(span);
            }
            board.append(row);
        }
        if (expanded || s.invalid || s.wrong || s.lap === session.laps) {
            const f = document.createElement("footer");
            f.textContent =
                (expanded ? `LAST ${time(s.lastLap)} | BEST ${time(s.best)}\n` : "") +
                (s.invalid
                    ? "INVALID LAP"
                    : s.wrong
                      ? "WRONG WAY"
                      : s.lap === session.laps
                        ? "FINAL LAP"
                        : "");
            board.append(f);
        }
    }

    socket.on("race:standings", (d) => {
        if (session?.id === d.id && Array.isArray(d.rows)) {
            rows = d.rows;
            renderBoard();
        }
    });
    const peers = new Map();
    const notice = document.createElement("div");
    notice.style.cssText =
        "position:fixed;left:12px;top:45%;z-index:90;background:#151b23cc;color:#ffbf80;padding:6px;pointer-events:none;font:12px Orbitron Variable, sans-serif";
    notice.hidden = true;
    document.body.append(notice);
    let noticeTimer;
    const status = document.createElement("div");
    status.style.cssText =
        "position:fixed;top:55px;left:50%;transform:translateX(-50%);z-index:90;background:#101923e8;color:white;padding:10px;border-radius:8px;white-space:pre-line;pointer-events:none";
    status.hidden = true;
    document.body.append(status);
    function validPose(d) {
        const vec = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
        return (
            !!d &&
            vec(d.p, 3) &&
            vec(d.q, 4) &&
            vec(d.v, 3) &&
            vec(d.spin, 4) &&
            Number.isFinite(d.steer) &&
            Array.isArray(d.flags) &&
            d.flags.length === 3 &&
            (d.headlights === undefined || typeof d.headlights === "boolean") &&
            Array.isArray(d.contacts) &&
            d.contacts.length === 4 &&
            d.contacts.every((c) => c === null || vec(c, 6))
        );
    }
    function decorate(car, name) {
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 96;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#101923e8";
        ctx.fillRect(0, 0, 512, 96);
        ctx.font = "bold 42px Arial";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#ffffff";
        ctx.fillText(name, 256, 48, 480);
        const texture = new T.CanvasTexture(canvas);
        texture.colorSpace = T.SRGBColorSpace;
        const label = new T.Sprite(new T.SpriteMaterial({ map: texture, depthWrite: false }));
        label.scale.set(1.65, 0.31, 1);
        scene.add(label);
        label.visible = false;
        return { label };
    }
    function removePeer(p) {
        p.effects?.dispose();
        if (p.visual) {
            p.visual.label.removeFromParent();
            p.visual.label.material.map.dispose();
            p.visual.label.material.dispose();
        }
        if (p.car) disposeVehicle(p.car);
    }
    function updateVisual(p, pose) {
        const v = p.visual;
        if (!v) return;
        const root = p.car.root;
        v.label.position.copy(root.position);
        v.label.position.y += p.car.size.y + 0.35;
        v.label.visible = root.visible;
    }
    function cleanup(reason) {
        clearTimeout(statusTimer);
        notice.hidden = true;
        board.hidden = true;
        expanded = false;
        rows = [];
        session = null;
        offset = 0;
        probePending = false;
        probeAt = 0;
        diagnostics.hidden = true;
        for (const p of peers.values()) removePeer(p);
        peers.clear();
        race.endOnline();
        driving.stop();
        if (reason) {
            results.hidden = true;
            status.hidden = false;
            status.textContent = reason;
        } else {
            status.hidden = true;
            status.textContent = "";
        }
    }
    window.addEventListener("vx:free-drive", () => {
        status.hidden = true;
    });
    window.addEventListener("vx:return-lobby", () => {
        status.hidden = true;
    });
    window.addEventListener("vx:leave-race", () => {
        if (!session) return;
        socket.emit("room:leave");
        cleanup("");
        window.dispatchEvent(new Event("vx:return-lobby"));
    });
    async function syncServerClock() {
        const clockSession = session;
        let bestRtt = Infinity,
            bestOffset = 0,
            got = false;
        for (let i = 0; i < 4; i++) {
            const t0 = performance.timeOrigin + performance.now();
            const sample = await new Promise((resolve) =>
                socket.timeout(1500).emit("race:clock", (err, server) => {
                    if (err || !Number.isFinite(server)) return resolve(null);
                    const t1 = performance.timeOrigin + performance.now();
                    resolve({ rtt: t1 - t0, offset: server - (t0 + t1) / 2 });
                })
            );
            if (sample && sample.rtt < bestRtt) {
                bestRtt = sample.rtt;
                bestOffset = sample.offset;
                got = true;
            }
        }
        if (got && session === clockSession) {
            offset = bestOffset;
            clockSamples = [{ rtt: bestRtt, offset: bestOffset }];
        }
    }
    socket.on("race:prepare", async (d) => {
        clearTimeout(statusTimer);
        results.hidden = true;
        session = d;
        clockSamples = [];
        seq = 0;
        lastImpactId = 0;
        lastSentGeneration = -1;
        lastPoseSignature = "";
        lastPoseImpact = -1;
        lastSend = 0;
        ping = null;
        offset = 0;
        probePending = false;
        probeAt = 0;
        finished = false;
        rows = [];
        boardElapsed = 0;
        status.hidden = false;
        status.textContent = "Loading multiplayer race...";
        try {
            if (d.protocol !== 4) throw Error("Incompatible race protocol: " + String(d.protocol));
            const localMap =
                new URLSearchParams(location.search).get("vxMap") === "pacific-rush"
                    ? "pacific-rush"
                    : "chamonix";
            if (d.map && d.map !== localMap) throw Error("Race map mismatch. Rejoin the room.");
            const me = d.players.find((p) => p.id === socket.id);
            driving.selectCar(me.car);
            race.prepare(me.slot, d.laps);
            environment.setMode(d.weather ?? "day");
            await driving.start(true);
            if (session !== d) {
                driving.stop();
                return;
            }
            if (!driving.active) throw Error("Vehicle unavailable");
            await syncServerClock();
            if (session === d) socket.emit("race:loaded", { id: d.id, car: driving.selectedCar });
        } catch (e) {
            socket.emit("race:cancel");
            cleanup(e.message);
        }
    });
    socket.on("race:go", (d) => {
        if (session?.id !== d.id) return;
        const current = session;
        race.launch(Date.now() + d.startAt - offset - (performance.timeOrigin + performance.now()));
        status.hidden = false;
        status.textContent = "Multiplayer race | " + session.laps + " laps";
        clearTimeout(statusTimer);
        statusTimer = setTimeout(() => {
            status.hidden = true;
        }, 2200);
        for (const p of session.players) {
            if (p.id === socket.id) continue;
            const peer = {
                p: new T.Vector3(),
                q: new T.Quaternion(),
                seen: false,
                car: null,
                buffer: [],
                // VX_FINAL_MULTIPLAYER_SYNC_V1
                // Start close to the low-latency steady-state target.
                // Adaptive jitter buffering in networkSync.js will
                // increase this automatically when the network needs it.
                delay: 28,
                jitter: 0,
                lastSeq: -1,
            };
            peers.set(p.id, peer);
            loadVehicle(d.cars[p.id])
                .then((car) => {
                    if (session !== current || peers.get(p.id) !== peer) {
                        disposeVehicle(car);
                        return;
                    }
                    peer.car = car;
                    car.root.visible = false;
                    scene.add(car.root);
                    peer.visual = decorate(car, p.callSign);
                    // Remote cars keep their visible LED/volumetric beams but
                    // do not add real world SpotLights. This prevents every
                    // peer headlight toggle from changing the scene light
                    // count and recompiling large material shader sets.
                    peer.effects = createVehicleEffects(scene, car, {
                        worldHeadlights: false,
                    });
                    void peer.effects.warmHeadlights?.(renderer, scene, camera);
                })
                .catch(console.error);
        }
    });
    socket.on("race:pose:v3", (d) => {
        if (d?.packet !== undefined) {
            const decoded = decodePose(d.packet);
            if (!decoded) return;
            d = { ...decoded, id: d.id };
        }
        const p = peers.get(d.id);
        if (
            !p ||
            !validPose(d) ||
            !Number.isSafeInteger(d.seq) ||
            d.seq <= p.lastSeq ||
            !Number.isFinite(d.sent)
        )
            return;
        if (
            !Number.isSafeInteger(d.generation) ||
            d.generation < 0 ||
            (p.generation !== undefined && d.generation < p.generation)
        )
            return;
        if (p.generation !== undefined && d.generation !== p.generation) {
            driving.removeOpponent(d.id);
            p.effects?.reset();
            p.respawnAt = performance.now();
        }
        receiveSnapshot(p, d, performance.now());
    });
    socket.on("race:impact", (d) => {
        if (
            !session ||
            d?.id !== session.id ||
            !Array.isArray(d.dv) ||
            d.dv.length !== 2 ||
            !d.dv.every(Number.isFinite) ||
            Math.hypot(...d.dv) > 7.001 ||
            !Number.isFinite(d.yaw) ||
            Math.abs(d.yaw) > 2.5
        )
            return;
        if (d.generation !== driving.respawnGeneration) return;
        if (d.impactId !== undefined) {
            if (!Number.isSafeInteger(d.impactId) || d.impactId <= lastImpactId) return;
            lastImpactId = d.impactId;
        }
        driving.applyNetworkImpact(d.dv, d.yaw);
    });
    socket.on("race:peer-left", (d) => {
        if (session?.id !== d.id) return;
        const p = peers.get(d.peer);
        if (p) {
            removePeer(p);
            peers.delete(d.peer);
        }
        driving.removeOpponent(d.peer);
        notice.textContent = d.name + " LEFT THE RACE";
        notice.hidden = false;
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => (notice.hidden = true), 3000);
    });
    socket.on("race:abort", (reason) => cleanup(reason));
    socket.on("disconnect", () => {
        if (session) cleanup("Disconnected from race.");
    });
    const results = document.createElement("section");
    results.id = "vx-final-results";
    results.hidden = true;
    results.setAttribute("aria-label", "Race results");
    document.body.append(results);
    const resultStyle = document.createElement("style");
    resultStyle.textContent = `
 #vx-final-results[hidden]{display:none!important}
 #vx-final-results{position:fixed;inset:0;z-index:21000;background:#101318;color:#f4f5f7;overflow:auto;box-sizing:border-box;padding:24px;font:14px Orbitron Variable, sans-serif;display:flex;flex-direction:column;align-items:center;--award:#e9c16d}
 #vx-final-results *{box-sizing:border-box} #vx-final-results .vx-result-wrap{width:min(100%,880px);margin:auto;display:grid;gap:18px}
 #vx-final-results header{display:flex;justify-content:space-between;align-items:center;gap:12px;border-bottom:1px solid #ffffff25;padding-bottom:16px}
 #vx-final-results .brand{font:900 24px Orbitron Variable, sans-serif;letter-spacing:-1px} #vx-final-results .brand span{color:#ff3448}
 #vx-final-results small{color:#aab4c0;font-size:11px;letter-spacing:1px} #vx-final-results .hero{text-align:center;padding:12px 0;display:grid;justify-items:center;gap:5px}
 #vx-final-results .award{color:var(--award);font-weight:750;letter-spacing:2px} #vx-final-results h1{font:900 clamp(36px,6vw,68px)/1 Orbitron Variable, sans-serif;margin:4px 0} #vx-final-results h2{font-size:23px;margin:0;overflow-wrap:anywhere}
 #vx-final-results .stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px} #vx-final-results .stat{background:#1e242c;border-radius:8px;padding:18px 8px;text-align:center;display:grid;gap:5px} #vx-final-results .stat strong{font-size:clamp(19px,3vw,32px);font-variant-numeric:tabular-nums} #vx-final-results .stat:first-child strong{color:var(--award)}
 #vx-final-results .classification{display:grid;gap:6px} #vx-final-results .result-row{display:grid;grid-template-columns:55px minmax(0,1fr) 100px 95px;align-items:center;gap:10px;background:#1e242c;border-radius:6px;padding:12px} #vx-final-results .result-row.heading{background:none;padding:4px 12px;color:#aab4c0;font-size:11px} #vx-final-results .result-row.winner{background:#30291d;color:#e9c16d} #vx-final-results .result-row.self{outline:1px solid #ffffff30} #vx-final-results .driver{overflow-wrap:anywhere;display:grid;gap:3px} #vx-final-results .result-row> :last-child{text-align:right;font-weight:700} #vx-final-results .dnf{color:#ff7777} #vx-final-results .note,#vx-final-results footer{text-align:center;color:#aab4c0;font-size:12px} #vx-final-results button{background:#b91f32;color:white;border:0;border-radius:6px;padding:15px;font:750 14px Orbitron Variable, sans-serif;cursor:pointer;width:100%} #vx-final-results button:disabled{opacity:.5;cursor:default}
 @media(max-width:520px){#vx-final-results{padding:12px}#vx-final-results .vx-result-wrap{gap:12px}#vx-final-results .result-row{grid-template-columns:30px minmax(0,1fr) 70px 62px;gap:5px;padding:9px 6px;font-size:12px}#vx-final-results .stats{gap:6px}#vx-final-results .stat{padding:12px 3px}#vx-final-results small{font-size:9px;letter-spacing:.4px}}
 `;
    document.head.append(resultStyle);
    function showResults(d) {
        const me = d.results.find((p) => p.id === socket.id);
        if (!me || me.status === "RACING") return;
        const winner = me.position === 1,
            podium = me.position === 2 || me.position === 3;
        results.style.setProperty(
            "--award",
            winner
                ? "#e9c16d"
                : me.position === 2
                  ? "#cbd3df"
                  : me.position === 3
                    ? "#ce986a"
                    : "#aab4c0"
        );
        results.hidden = false;
        results.replaceChildren();
        const add = (tag, value, parent, cls) => {
            const e = document.createElement(tag);
            if (cls) e.className = cls;
            e.textContent = value;
            parent.append(e);
            return e;
        };
        const wrap = add("div", "", results, "vx-result-wrap"),
            header = add("header", "", wrap),
            brand = add("div", "VELOCITY", header, "brand");
        add("span", "X", brand);
        add("small", "RACE CLASSIFICATION", header);
        const hero = add("div", "", wrap, "hero");
        if (winner || podium) {
            const trophy = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            trophy.setAttribute("viewBox", "0 0 24 24");
            trophy.setAttribute("width", "48");
            trophy.setAttribute("height", "48");
            trophy.setAttribute("fill", "none");
            trophy.setAttribute("stroke", "var(--award)");
            trophy.setAttribute("stroke-width", "1.6");
            trophy.innerHTML =
                '<path d="M8 3h8v7a4 4 0 0 1-8 0V3ZM8 5H3v2a5 5 0 0 0 5 5m8-7h5v2a5 5 0 0 1-5 5m-4 2v5m-5 2h10m-8-2h6"/>';
            hero.append(trophy);
        }
        add(
            "div",
            winner
                ? "RACE WINNER"
                : podium
                  ? "PODIUM FINISH"
                  : me.position
                    ? "RACE COMPLETED"
                    : "DID NOT FINISH",
            hero,
            "award"
        );
        add(
            "h1",
            winner
                ? "VICTORY"
                : me.position === 2
                  ? "2ND PLACE"
                  : me.position === 3
                    ? "3RD PLACE"
                    : me.position
                      ? "POSITION " + me.position
                      : "DNF",
            hero
        );
        add("h2", String(me.name).toUpperCase(), hero);
        add("small", me.survivor ? "LAST DRIVER STANDING" : "CHAMONIX GRAND CIRCUIT", hero);
        if (me.survivor) add("small", "CHAMONIX GRAND CIRCUIT", hero);
        const fmt = (s) => {
            if (!Number.isFinite(s)) return "--";
            const n = Math.max(0, Math.round(s * 100));
            return (
                String(Math.floor(n / 6000)).padStart(2, "0") +
                ":" +
                ((n % 6000) / 100).toFixed(2).padStart(5, "0")
            );
        };
        const stats = add("div", "", wrap, "stats");
        for (const [label, value, sub] of [
            [
                "FINAL POSITION",
                me.position ? String(me.position).padStart(2, "0") : "--",
                "OF " + String(d.results.length).padStart(2, "0") + " DRIVERS",
            ],
            ["RACE TIME", fmt(me.time), "ELAPSED"],
            ["TOP SPEED", Number.isFinite(me.top) ? String(Math.round(me.top)) : "--", "KM/H"],
        ]) {
            const card = add("div", "", stats, "stat");
            add("small", label, card);
            add("strong", value, card);
            add("small", sub, card);
        }
        const list = add("div", "", wrap, "classification");
        add("b", d.complete ? "FINAL CLASSIFICATION" : "CURRENT CLASSIFICATION", list);
        const heading = add("div", "", list, "result-row heading");
        for (const x of ["POS", "DRIVER", "TIME", "STATUS"]) add("span", x, heading);
        for (const p of d.results) {
            const row = add(
                "div",
                "",
                list,
                "result-row" +
                    (p.position === 1 ? " winner" : "") +
                    (p.id === socket.id ? " self" : "")
            );
            add("strong", p.position ? String(p.position).padStart(2, "0") : "--", row);
            const driver = add("div", "", row, "driver");
            add("b", String(p.name).toUpperCase(), driver);
            const detail = [
                p.id === socket.id ? "YOU" : "",
                p.status === "DNF" ? "Withdrawn" : "",
                Number.isFinite(p.best) ? "Best lap " + fmt(p.best) : "",
            ]
                .filter(Boolean)
                .join(" / ");
            if (detail) add("small", detail, driver);
            add("span", fmt(p.time), row);
            add(
                "span",
                p.position === 1 ? "WINNER" : p.status,
                row,
                p.status === "DNF" ? "dnf" : ""
            );
        }
        add(
            "div",
            !d.complete
                ? "Waiting for remaining drivers..."
                : me.survivor
                  ? "Race ended - all opponents withdrawn"
                  : "Race ended - final classification confirmed",
            wrap,
            "note"
        );
        const b = add("button", "RETURN TO LOBBY", wrap);
        b.disabled = !d.complete;
        b.onclick = () => {
            results.hidden = true;
            status.hidden = true;
            window.dispatchEvent(new Event("vx:return-lobby"));
        };
        add("footer", "VASS RACING GAMES", wrap);
    }
    socket.on("race:results", (d) => {
        if (session?.id !== d.id) return;
        showResults(d);
        if (d.complete) {
            cleanup("");
        }
    });
    return {
        get audioStates() {
            return [...peers]
                .filter(
                    ([id, p]) => p.car && p.seen && p.state && performance.now() - p.received < 1200
                )
                .map(([key, p]) => ({
                    key,
                    id: p.car.config.id,
                    position: p.car.root.position.toArray(),
                    speed: Math.hypot(p.state.v[0], p.state.v[2]) * 3.6,
                    throttle: p.state.flags[0],
                    running: true,
                }));
        },
        update(dt) {
            if (!session) return;
            const now = performance.now();
            if (now - probeAt > 2000 && !probePending) {
                probeAt = now;
                probePending = true;
                const probeSession = session;
                const t0 = performance.timeOrigin + now;
                socket.timeout(3000).emit("race:clock", (err, server) => {
                    if (session !== probeSession) return;
                    probePending = false;
                    const rtt = performance.now() - now;
                    ping = err ? null : Math.round(rtt);
                    if (err || !Number.isFinite(server)) return;
                    clockSamples.push({ rtt, offset: server - t0 - rtt / 2 });
                    if (clockSamples.length > 12) clockSamples.shift();
                    const best = clockSamples.reduce((a, b) => (a.rtt <= b.rtt ? a : b));
                    offset += Math.max(-5, Math.min(5, (best.offset - offset) * 0.2));
                });
            }
            if (now - lastDiagnosticsUpdate >= 250) {
                lastDiagnosticsUpdate = now;
                diagnostics.hidden = false;
                diagnostics.style.color =
                    ping === null
                        ? "#aaaaaa"
                        : ping <= 60
                          ? "#4ade80"
                          : ping <= 120
                            ? "#facc15"
                            : "#ff5252";
                const activePeers = [...peers.values()].filter((p) => p.seen);
                const avg = (key) => {
                    const values = activePeers
                        .map((p) => p[key])
                        .filter((value) => Number.isFinite(value));
                    return values.length
                        ? values.reduce((sum, value) => sum + value, 0) / values.length
                        : null;
                };
                const avgJitter = avg("jitter");
                const avgDelay = avg("delay");
                const avgHz = avg("hz");
                const avgLate = avg("lateRatio");
                const predicting = activePeers.filter(
                    (p) => p.mode === "PREDICT" || p.mode === "HOLD"
                ).length;

                diagnostics.textContent =
                    `${ping ?? "--"} ms | J ${avgJitter === null ? "--" : avgJitter.toFixed(1)}` +
                    ` | B ${avgDelay === null ? "--" : Math.round(avgDelay)}` +
                    ` | RX ${avgHz === null ? "--" : Math.round(avgHz)} Hz` +
                    ` | LATE ${avgLate === null ? "--" : Math.round(avgLate * 100) + "%"}` +
                    ` | PRED ${predicting}/${activePeers.length}`;
            }
            for (const [id, p] of peers) {
                if (!p.car || !p.seen) continue;
                const root = p.car.root;
                const age = now - p.received;
                if (age > 3000) {
                    driving.removeOpponent(id);
                    root.visible = false;
                    updateVisual(p, null);
                    p.effects?.setHeadlights(false);
                    p.effects?.reset();
                    p.renderPosition = null;
                    p.renderRotation = null;
                    p.playback = undefined;
                    p.playbackRate = 1;
                    p.trajectoryLead = 0;
                    p.trajectoryOffset = null;
                    p.trajectoryRotation = null;
                    continue;
                }
                // Feed measured client/server RTT into the adaptive receiver.
                // It is used only as a bounded smoothing reserve; packet
                // arrival jitter remains the main interpolation signal.
                p.networkRtt = ping;

                // Near-car synchronization prioritizes authoritative accuracy.
                const localPose = driving.snapshot;
                p.collisionDistance =
                    localPose?.p && p.state?.p
                        ? Math.hypot(
                              localPose.p[0] - p.state.p[0],
                              localPose.p[1] - p.state.p[1],
                              localPose.p[2] - p.state.p[2]
                          )
                        : Infinity;

                const sampled = sample(p, now, dt);
                if (!sampled) continue;
                const s = reconcilePose(p, sampled, dt);
                root.position.fromArray(s.p);
                root.quaternion.fromArray(s.q).normalize();
                root.visible = true;
                updateVisual(p, null);
                // VX_COLLISION_COMPENSATION_V127

                if (age <= 300 && now - (p.respawnAt ?? -Infinity) >= 180) {
                    driving.syncOpponent(id, s, p.car.size);
                } else {
                    driving.removeOpponent(id);
                }
                if (age < 300) {
                    for (let i = 0; i < 4; i++) {
                        const w = p.car.wheels[i];
                        netYaw.setFromAxisAngle(netY, i < 2 ? s.steer : 0);
                        netRoll.setFromAxisAngle(netX, w.right ? -s.spin[i] : s.spin[i]);
                        w.object.quaternion
                            .copy(netYaw)
                            .multiply(w.baseQuaternion)
                            .multiply(netRoll);
                    }
                    const v = netVel.set(s.v[0], s.v[1], s.v[2]),
                        f = netFwd.set(0, 0, 1).applyQuaternion(root.quaternion);
                    const c = s.contacts;
                    const adapter = {
                        wheelIsInContact: (i) => !!c[i],
                        wheelContactPoint: (i) =>
                            c[i] ? { x: c[i][0], y: c[i][1], z: c[i][2] } : null,
                        wheelContactNormal: (i) =>
                            c[i] ? { x: c[i][3], y: c[i][4], z: c[i][5] } : null,
                    };
                    // VX_DISCRETE_EVENTS_V126

                    const confirmedVisualState =
                        p.state && p.state.generation === p.generation && age < 150 ? p.state : s;

                    p.effects?.setHeadlights(confirmedVisualState.headlights === true);
                    p.effects?.update(dt, {
                        controller: adapter,
                        velocity: v,
                        speed: Math.hypot(v.x, v.z) * 3.6,
                        signedSpeed: v.dot(f),
                        accelerate: s.flags[0],
                        brake: s.flags[1],
                        handbrake: s.flags[2],
                    });
                } else p.effects?.reset();
            }
            boardElapsed += dt;
            if (boardElapsed >= 0.2) {
                boardElapsed = 0;
                if (!race.locked) {
                    socket.volatile.emit("race:progress", {
                        id: session.id,
                        progress: race.standings,
                    });
                    renderBoard();
                }
            } // VX_NETCODE_V4_STAGE4B: conservative adaptive transmission.
            const pose = driving.snapshot;
            if (pose) {

                const changed = pose.generation !== lastSentGeneration;
                const signature = pose.flags.join(":") + ":" + pose.headlights;
                const urgent =
                    changed || signature !== lastPoseSignature || lastImpactId !== lastPoseImpact;
                // VX_FINAL_MULTIPLAYER_SYNC_V1
                //
                // Racing motion is latency-sensitive. Keep the pose source
                // cadence stable so the receiver gets evenly-spaced samples
                // instead of switching between 20 / 30 / 45 / 60 Hz.
                //
                // Normal poses remain volatile and the server already keeps
                // only the latest pending pose when a peer is backpressured.
                const hz = 60;
                const interval = 1000 / hz;
                if (
                    changed ||
                    now - lastSend >= interval - 0.5 ||
                    (urgent && now - lastSend >= 16)
                ) {
                    const channel = changed ? socket : socket.volatile;
                    const packet = encodePose({ seq: seq++, captured: performance.now(), ...pose });
                    const outgoing = { id: session.id, packet };
                    channel.emit("race:pose:v3", outgoing);
                    lastSend = now;
                    lastSentGeneration = pose.generation;
                    lastPoseSignature = signature;
                    lastPoseImpact = lastImpactId;
                }
            }
            if (race.finished && !finished) {
                finished = true;
                socket.emit("race:finish", { id: session.id, progress: race.standings });
            }
        },
    };
}
