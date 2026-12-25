import * as T from "three";

import { PROTOCOL, TICK_MS, monotonicEpoch } from "./authoritativeProtocol.js";
import { decodeWorldPoses } from "./worldSnapshotCodec.js";
import { ClientPrediction } from "./clientPrediction.js";
import { receiveSnapshot, sampleSnapshot, sampleContactPose, hasFreshContact, reconcilePose } from "./networkSync.js";
import { createVehicleEffects } from "../vehicles/vehicleEffects.js";
import { socket } from "./socket.js";
import { loadVehicle, disposeVehicle } from "../vehicles/vehicleLoader.js";
export function installNetworkRace({ scene, camera, renderer, driving, race, environment }) {
    let session = null, offset = 0, rows = [], prediction = null;
    let ping = null, latestRtt = null, lastRttAt = -Infinity, probeAt = 0, probePending = false, statusTimer = 0;
    const netYaw = new T.Quaternion(),
        netRoll = new T.Quaternion(),
        netY = new T.Vector3(0, 1, 0),
        netX = new T.Vector3(1, 0, 0),
        netVel = new T.Vector3(),
        netFwd = new T.Vector3();

    let clockSamples = [];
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
        driving.removeNetworkPeer(p.id);
        p.effects?.dispose();
        if (p.visual) {
            p.visual.label.removeFromParent();
            p.visual.label.material.map.dispose();
            p.visual.label.material.dispose();
        }
        if (p.car) disposeVehicle(p.car);
    }
    function updateVisual(p) {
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
        prediction = null;
        driving.setNetworkPrediction(null);
        offset = 0;
        ping = latestRtt = null;
        lastRttAt = -Infinity;
        probePending = false;
        probeAt = 0;
        for (const p of peers.values()) removePeer(p);
        peers.clear();
        race.endOnline();
        driving.stop();
        if (reason) {
            results.hidden = true;
            status.hidden = false;
            status.textContent = reason;
            // A transport loss can happen after the loader is gone. Restore
            // the multiplayer lobby instead of leaving an empty rendered map.
            window.dispatchEvent(new CustomEvent("vx:return-lobby", { detail: { reason } }));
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
    function reportLoading(d, text, error = false) {
        window.dispatchEvent(new CustomEvent("vx:race-load-stage", { detail: { id: d.id, text, error } }));
    }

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
            ping = latestRtt = bestRtt;
            lastRttAt = performance.now();
            clockSamples = [{ rtt: bestRtt, offset: bestOffset }];
        }
    }
    socket.on("race:prepare", async (d) => {
        clearTimeout(statusTimer);
        results.hidden = true;
        session = d;
        clockSamples = [];
        prediction = null;
        ping = latestRtt = null;
        lastRttAt = -Infinity;
        offset = 0;
        probePending = false;
        probeAt = 0;
        rows = [];
        status.hidden = false;
        status.textContent = "Loading multiplayer race...";
        try {
            if (d.protocol !== PROTOCOL) throw Error("Incompatible race protocol: " + String(d.protocol));
            const localMap =
                new URLSearchParams(location.search).get("vxMap") === "pacific-rush"
                    ? "pacific-rush"
                    : "chamonix";
            if (d.map && d.map !== localMap) throw Error("Race map mismatch. Rejoin the room.");
            const me = d.players.find((p) => p.id === socket.id);
            driving.selectCar(me.car);
            race.prepare(me.slot, d.laps);
            environment.setMode(d.weather ?? "day");
            reportLoading(d, "Preparing your vehicle...");
            // Start the clock probes and peer model transfers concurrently
            // with the already-prepared local physics/chassis setup.
            const localSetup = driving.start(true);
            const clockSetup = syncServerClock();
            const peerSetup = Promise.all(d.players.filter((p) => p.id !== socket.id).map(async (p) => {
                const peer = { id: p.id, seen: false, car: null, buffer: [], delay: 30, jitter: 0, lastSeq: -1 };
                peers.set(p.id, peer);
                const car = await loadVehicle(p.car);
                if (session !== d || peers.get(p.id) !== peer) {
                    disposeVehicle(car);
                    return;
                }
                peer.car = car;
                car.root.visible = false;
                scene.add(car.root);
                peer.visual = decorate(car, p.callSign);
                peer.effects = createVehicleEffects(scene, car, { worldHeadlights: false });
                void peer.effects.warmHeadlights?.(renderer, scene, camera);
            }));
            await Promise.all([localSetup, clockSetup, peerSetup]);
            if (session !== d) return;
            if (!driving.active) throw Error("Vehicle unavailable");
            if (!Number.isFinite(ping)) throw Error("Server clock synchronization failed.");
            // Prepare exact opponent body hulls before acknowledging load.
            driving.configureNetworkPeers((id, tick) => {
                const peer = peers.get(id);
                if (!prediction || !peer?.seen || rows.some((row) => row.id === id && row.status !== "RACING")) return null;
                const last = peer.buffer.at(-1);
                if (!last || !Number.isFinite(last.d.captured)) return null;
                // Use the peer's most recent server-timeline mapping; clock
                // offset slewing must not teleport collision proxies.
                const target = last.t + (prediction.epoch + tick * TICK_MS - last.d.captured);
                return sampleContactPose(peer, target, performance.now());
            });
            for (const [id, peer] of peers) if (peer.car) driving.addNetworkPeer(id, peer.car);
            reportLoading(d, "Vehicle and opponents ready. Waiting for grid...");
            await new Promise((resolve, reject) => {
                socket.timeout(8000).emit("race:loaded", { id: d.id, car: driving.selectedCar, protocol: PROTOCOL }, (error, reply) => {
                    if (error || !reply?.ok) reject(Error(reply?.error ?? "Server did not acknowledge race readiness."));
                    else resolve();
                });
            });
        } catch (e) {
            if (session !== d) return;
            reportLoading(d, "Race preparation failed: " + e.message, true);
            socket.emit("race:cancel", { id: d.id, reason: "client-preparation" });
            cleanup(e.message);
        }
    });
    socket.on("race:go", (d) => {
        if (session?.id !== d.id || !Number.isFinite(d.epoch)) return;
        race.launch(Date.now() + d.startAt - offset - monotonicEpoch(), true);
        prediction = new ClientPrediction({
            epoch: d.epoch,
            clock: () => monotonicEpoch() + offset,
            rtt: () => ping,
            adapter: driving.predictionAdapter,
            send: (packet) => socket.volatile.emit("race:input:v7", { id: d.id, packet }),
        });
        driving.setNetworkPrediction(prediction);
        status.hidden = false;
        status.textContent = "Multiplayer race | " + session.laps + " laps";
        clearTimeout(statusTimer);
        statusTimer = setTimeout(() => { status.hidden = true; }, 2200);
    });
    socket.on("race:snapshot:v7", (d) => {
        if (session?.id !== d.id || !prediction) return;
        prediction.receive(d);
        const poses = decodeWorldPoses(d.packet);
        if (!poses) return;
        const now = performance.now();
        for (const [slot, pose] of poses) {
            const driver = session.players.find((p) => p.slot === slot);
            const peer = peers.get(driver?.id);
            if (!peer || !validPose(pose) || pose.seq <= peer.lastSeq ||
                pose.generation < (peer.generation ?? 0)) continue;
            if (peer.generation !== undefined && peer.generation !== pose.generation) peer.effects?.reset();
            peer.networkRtt = ping;
            const timelineTime = Number.isFinite(pose.captured)
                ? pose.captured - offset - performance.timeOrigin
                : undefined;
            receiveSnapshot(peer, pose, now, timelineTime);
        }
    });
    socket.on("race:peer-left", (d) => {
        if (session?.id !== d.id) return;
        const p = peers.get(d.peer);
        if (p) {
            removePeer(p);
            peers.delete(d.peer);
        }
        notice.textContent = d.name + " LEFT THE RACE";
        notice.hidden = false;
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => (notice.hidden = true), 3000);
    });
    socket.on("race:abort", (reason) => { if (session) cleanup(reason); });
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
        const circuitName =
            session?.map === "pacific-rush" ? "PACIFIC RUSH" : "CHAMONIX GRAND CIRCUIT";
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
        add("small", me.survivor ? "LAST DRIVER STANDING" : circuitName, hero);
        if (me.survivor) add("small", circuitName, hero);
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
        get running() { return !!prediction; },
        get pingReading() {
            return session && performance.now() - lastRttAt <= 6000 ? latestRtt : null;
        },
        get diagnostics() {
            return {
                protocol: PROTOCOL, session: session?.id ?? null,
                rttMs: ping, latestRttMs: this.pingReading, clockOffsetMs: offset,
                predictedTick: prediction?.tick ?? null, confirmedTick: prediction?.confirmed ?? null,
                inputLeadTicks: prediction?.leadTicks ?? null,
                corrections: prediction?.corrections ?? 0, hardResyncs: prediction?.hardResyncs ?? 0,
                replayedTicks: prediction?.replayedTicks ?? 0,
                maxPhysicsStepsPerFrame: prediction?.maxFrameSteps ?? 0,
                inputPumpGapMs: prediction?.inputPumpGap ?? null,
                scheduledInputTick: prediction?.scheduledUntil ?? null,
                lastPredictionError: prediction?.lastError ?? null,
                maxPositionError: prediction?.maxPositionError ?? 0,
                frameGapMs: prediction?.frameGap ?? null,
                lastVisualCorrectionM: prediction?.lastVisualCorrection ?? 0,
                maxVisualCorrectionM: prediction?.maxVisualCorrection ?? 0,
                local: driving.networkLocalState,
                peers: [...peers].map(([id, p]) => ({
                    id, interpolationDelayMs: p.delay, transitMs: p.transit ?? null,
                    snapshotAgeMs: p.received === undefined ? null : performance.now() - p.received,
                    jitterMs: p.jitter, lossRatio: p.lossRatio ?? 0, mode: p.mode ?? "WAITING",
                })),
            };
        },
        get audioStates() {
            return [...peers]
                .filter(
                    ([id, p]) => p.car && p.seen && p.state && p.car.root.visible && hasFreshContact(p, performance.now())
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
                    if (err || !Number.isFinite(server)) return;
                    latestRtt = rtt;
                    lastRttAt = performance.now();
                    ping = ping === null ? rtt : ping + (rtt < ping ? 0.35 : 0.20) * (rtt - ping);
                    clockSamples.push({ rtt, offset: server - t0 - rtt / 2 });
                    if (clockSamples.length > 12) clockSamples.shift();
                    const best = clockSamples.reduce((a, b) => (a.rtt <= b.rtt ? a : b));
                    offset += Math.max(-5, Math.min(5, (best.offset - offset) * 0.2));
                });
            }
            for (const p of peers.values()) {
                if (!p.car || !p.seen) continue;
                const root = p.car.root;
                const age = now - p.received;
                if (!hasFreshContact(p, now) || rows.some(row => row.id === p.id && row.status !== "RACING")) {
                    root.visible = false;
                    updateVisual(p);
                    p.effects?.setHeadlights(false);
                    p.effects?.reset();
                    p.buffer.length = 0;
                    p.renderPosition = null;
                    p.renderRotation = null;
                    p.correction = null;
                    p.rotationCorrection = null;
                    p.lastMode = undefined;
                    continue;
                }
                // Feed measured RTT into the adaptive interpolation buffer.
                p.networkRtt = ping;

                const sampled = sample(p, now, dt);
                if (!sampled) continue;
                const s = driving.networkPeerVisual(p.id, reconcilePose(p, sampled, dt));
                if (!s) {
                    root.visible = false;
                    updateVisual(p);
                    p.effects?.reset();
                    continue;
                }
                root.position.fromArray(s.p);
                root.quaternion.fromArray(s.q).normalize();
                root.visible = true;
                updateVisual(p);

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
        },
    };
}
