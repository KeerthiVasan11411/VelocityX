import { VEHICLE_SPECS } from "../vehicles/vehicleConfig.js";

export async function installMotorsportHUD({
    driving,
    race,
    track,
    renderer,
    audio,
    setRenderQuality,
    setFpsLimit,
    setMotionBlurQuality,
    getPerformanceText,
}) {
    const $ = (id) => document.getElementById(id);
    const isPacific = new URLSearchParams(location.search).get("vxMap") === "pacific-rush";
    const isParking = track.parking === true;

    let installParkingHUD = null;
    let parkingMenu = null;
    let parkingResultMenu = null;
    let drawParkingMapTarget = null;

    if (isParking) {
        ({
            installParkingHUD,
            parkingMenu,
            parkingResultMenu,
            drawParkingMapTarget,
        } = await import("../parking/parkingHUD.js"));
    }

    const mapName = isParking ? "PARKING LOT UF" : isPacific ? "PACIFIC RUSH" : "CHAMONIX ALPS";
    const localMode = isParking ? "CAR PARKING" : "FREE RIDE";
    if (isParking) document.title = "VelocityX - Car Parking";
    else if (isPacific) document.title = "VelocityX - Pacific Rush";
    const root = document.createElement("section");
    root.id = "vx-motorsport";
    root.hidden = true;
    root.innerHTML = `<div class="vx-location"><small>${mapName}</small><strong id="vx-session">${localMode}</strong><small id="vx-fps"></small></div>

 <div class="vx-minimap"><canvas id="vx-mini" width="240" height="240"></canvas><span>N</span></div>
 <div class="vx-instrument"><svg viewBox="0 0 200 200"><path d="M38 159 A80 80 0 1 1 162 159" fill="none" stroke="#ffffff30" stroke-width="9"/><path id="vx-speed-arc" d="M38 159 A80 80 0 1 1 162 159" fill="none" stroke="#ff713a" stroke-width="6" stroke-linecap="round" pathLength="100" stroke-dasharray="0 100"/>${Array.from(
     { length: 21 },
     (_, i) => {
         const a = ((140 + i * 13) * Math.PI) / 180;
         return `<line x1="${100 + 70 * Math.cos(a)}" y1="${100 + 70 * Math.sin(a)}" x2="${100 + 76 * Math.cos(a)}" y2="${100 + 76 * Math.sin(a)}" stroke="#ffffff90"/>`;
     }
 ).join(
     ""
 )}</svg><div class="vx-reading"><b id="vx-speed">0</b><small>KM/H</small><strong id="vx-gear">N</strong><small id="vx-distance">0.00 KM</small></div></div>
 <div class="vx-quick" aria-label="Driving controls">${[
     ["camera", "Camera", '<path d="M3 7h4l2-3h6l2 3h4v13H3z"/><circle cx="12" cy="13" r="4"/>'],
     ["map", "Map", '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15"/>'],
     [
         "recover",
         "Recover",
         '<path d="M3 16v-5l3-6h12l3 6v5M3 11h18M5 16v3M19 16v3"/><circle cx="7" cy="14" r="1"/><circle cx="17" cy="14" r="1"/>',
     ],
     ["lights", "Lights", '<path d="M12 5Q22 5 22 12Q22 19 12 19Z M2 8L8 5M2 13L8 10M2 18L8 15"/>'],
     ["engine-toggle", "Engine", '<path d="M12 2v10M6 5a9 9 0 1 0 12 0"/>'],
     ["reset", "Reset", '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/>'],
     ["pause", "Pause", '<path d="M9 5v14M15 5v14"/>'],
 ]
     .map(
         ([a, t, d]) =>
             `<button type="button" ${a === "pause" ? 'id="vx-pause"' : ""} data-action="${a}" title="${t}" aria-label="${t}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg><span class="vx-icon-label">${t}</span></button>`
     )
     .join("")}</div>
 <div id="vx-pause-overlay" hidden><article><header>VELOCITY<i>X</i><small id="vx-pause-mode"></small></header><div id="vx-menu-content"></div></article></div>`;
    document.body.append(root);
    const style = document.createElement("style");
    style.textContent = `
 #vx-motorsport [data-action="lights"][aria-pressed="true"] {
     color: #86efac !important;
 }
 #vx-motorsport [data-action="lights"][aria-pressed="true"] svg {
     color: #86efac !important;
     border-color: #86efac !important;
     filter: drop-shadow(0 0 4px #86efac88);
 }
 body:not(.vx-hud-active) .vx-old-race,body.vx-hud-free .vx-old-race{display:none!important}
 body.vx-menu-open #drive-touch{visibility:hidden!important}
 #vx-motorsport{position:fixed;inset:0;z-index:80;pointer-events:none;color:white;font:14px Orbitron Variable, sans-serif;text-shadow:0 2px 8px #000}
 #vx-motorsport[hidden],#vx-motorsport [hidden]{display:none!important}
 #vx-motorsport button,#vx-motorsport select{pointer-events:auto;font:inherit;color:white;background:#18212de8;border:1px solid #ffffff30;border-radius:4px;padding:12px;cursor:pointer}
 #vx-motorsport button:hover{background:#ff713a;color:#111}
 .vx-location{position:absolute;top:22px;left:24px;display:grid;gap:4px}
 .vx-location small{letter-spacing:3px;font-size:10px}.vx-location strong{font:900 22px Orbitron Variable, sans-serif}
 .vx-minimap{position:absolute;bottom:24px;left:24px;width:150px;height:150px;border-radius:50%;overflow:hidden;background:#101820b8;border:1px solid #ffffff40}
 .vx-minimap canvas{width:100%;height:100%}.vx-minimap span{position:absolute;top:5px;left:48%;font-size:10px}
 .vx-instrument{position:absolute;right:22px;bottom:18px;width:200px;height:200px;background:radial-gradient(ellipse,#101820aa,transparent 72%)}
 .vx-instrument svg{width:100%;height:100%;filter:drop-shadow(0 2px 5px #0008)}
 .vx-reading{position:absolute;inset:48px 0 0;display:flex;align-items:center;flex-direction:column;gap:1px}
 .vx-reading b{font:900 48px/1 Orbitron Variable, sans-serif;font-variant-numeric:tabular-nums}.vx-reading small{font-size:10px;letter-spacing:2px}.vx-reading strong{font-size:27px;color:#ff713a}
 #vx-motorsport .vx-quick button:disabled{opacity:.35;cursor:not-allowed;transform:none}
 .vx-quick svg{width:100%;height:100%;display:block}
 body.vx-menu-open .vx-quick{visibility:hidden}
 #vx-pause-overlay{position:absolute;inset:0;background:linear-gradient(100deg,#090e16f5,#101820b8);pointer-events:auto;display:grid;place-items:center;animation:vx-menu-in .25s ease}
 #vx-pause-overlay article{width:min(440px,90vw);max-height:90vh;overflow:auto;padding:24px;box-sizing:border-box}
 #vx-pause-overlay header{font:900 28px Orbitron Variable, sans-serif;border-bottom:1px solid #ffffff30;padding-bottom:16px}
 #vx-pause-overlay header i{color:#ff713a}#vx-pause-overlay header small{float:right;font:11px Orbitron Variable, sans-serif;letter-spacing:2px}
 #vx-menu-content{display:grid;gap:8px;animation:vx-menu-in .2s ease}#vx-menu-content h1{font:900 30px Orbitron Variable, sans-serif;margin:16px 0 4px}
 #vx-menu-content button{text-align:left;letter-spacing:1px;font-weight:700}#vx-menu-content label{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0}
 #vx-menu-content canvas{width:100%;max-height:40vh;object-fit:contain;background:#0a1018}
 @keyframes vx-menu-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
 @media(pointer:coarse){.vx-minimap{width:95px;height:95px;bottom:125px;left:12px}.vx-instrument{width:140px;height:140px;bottom:125px;right:8px}.vx-reading{inset:32px 0 0}.vx-reading b{font-size:32px}.vx-reading strong{font-size:18px}.vx-mobile{display:flex;position:absolute;top:65px;right:10px;gap:4px}.vx-mobile button{font-size:10px!important;padding:7px!important}}
 @media(max-height:450px){.vx-instrument{width:130px;height:130px}.vx-reading{inset:30px 0 0}.vx-reading b{font-size:30px}.vx-reading strong{font-size:17px}.vx-minimap{width:90px;height:90px}}
 @media(prefers-reduced-motion:reduce){#vx-motorsport *{animation:none!important}}



 #vx-motorsport .vx-quick {
     position: absolute;
     top: max(12px, env(safe-area-inset-top));
     right: max(16px, env(safe-area-inset-right));
     display: flex;
     align-items: flex-start;
     justify-content: flex-end;
     gap: 6px;
     padding: 0;
     pointer-events: auto;
 }

 #vx-motorsport .vx-quick button {
     position: relative;
     inset: auto;
     display: flex;
     flex-direction: column;
     align-items: center;
     justify-content: flex-start;
     gap: 4px;
     width: 52px;
     min-width: 0;
     height: 55px;
     padding: 0;
     border: 0;
     border-radius: 0;
     background: transparent;
     box-shadow: none;
     color: white;
     overflow: visible;
     transform: none;
 }

 #vx-motorsport .vx-quick button svg {
     width: 34px;
     height: 34px;
     padding: 7px;
     box-sizing: border-box;
     border-radius: 50%;
     border: 1px solid #ffffff80;
     background: #101820b8;
     filter: drop-shadow(0 2px 3px #0008);
 }

 #vx-motorsport .vx-icon-label {
     position: static;
     transform: none;
     padding: 0;
     background: transparent;
     color: white;
     font: 600 9px/1.2 Orbitron Variable, sans-serif;
     white-space: nowrap;
     text-shadow: 0 1px 3px black, 0 0 4px black;
     pointer-events: none;
 }

 #vx-motorsport .vx-quick button:hover {
     background: transparent;
     color: white;
     transform: none;
 }

 #vx-motorsport .vx-quick button:hover svg {
     background: #ff713a;
     border-color: white;
 }

 #vx-motorsport .vx-quick button:disabled {
     display: none;
 }

 #vx-motorsport .vx-quick #vx-pause svg {
     border-color: #ff8b75;
 }

 body.vx-hud-active .vx-old-race {
     position: fixed !important;
     top: calc(max(12px, env(safe-area-inset-top)) + 63px) !important;
     right: max(16px, env(safe-area-inset-right)) !important;
     background: transparent !important;
     border: 0 !important;
     padding: 0 !important;
     box-shadow: none !important;
     border-radius: 0 !important;
     text-align: right;
     pointer-events: none;
     font-variant-numeric: tabular-nums;
     text-shadow: 0 1px 3px #000, 0 0 5px #000;
 }

 body.vx-hud-active .vx-old-race [data-hud] {
     margin: 0 !important;
     white-space: normal !important;
 }

 .vx-race-lap {
     font-size: 13px;
     font-weight: 800;
     letter-spacing: 1px;
 }

 .vx-race-time {
     font-size: 28px;
     line-height: 1.25;
     font-weight: 900;
     letter-spacing: -0.5px;
 }

 .vx-race-checkpoint {
     font-size: 11px;
     font-weight: 700;
     margin-top: 3px;
 }

 .vx-race-progress {
     width: 135px;
     height: 3px;
     margin: 5px 0 5px auto;
     background: #ffffff50;
     box-shadow: 0 1px 3px #0008;
 }

 .vx-race-progress > span {
     display: block;
     height: 100%;
     background: #ff713a;
 }

 .vx-race-best {
     font-size: 10px;
     font-weight: 600;
 }

 .vx-race-warning {
     color: #ffb080;
     font-size: 12px;
     font-weight: 900;
     margin-top: 5px;
 }

 body.vx-menu-open .vx-old-race {
     visibility: hidden;
 }

 @media (any-pointer: coarse), (max-height: 550px) {
     #vx-motorsport .vx-quick {
         top: max(8px, env(safe-area-inset-top));
         right: max(10px, env(safe-area-inset-right));
         gap: 2px;
     }

     #vx-motorsport .vx-quick button {
         width: 44px;
         height: 48px;
         gap: 2px;
     }

     #vx-motorsport .vx-quick button svg {
         width: 30px;
         height: 30px;
         padding: 6px;
     }

     #vx-motorsport .vx-icon-label {
         font-size: 8px;
     }

     body.vx-hud-active .vx-old-race {
         top: calc(max(8px, env(safe-area-inset-top)) + 53px) !important;
         right: max(10px, env(safe-area-inset-right)) !important;
     }

     .vx-race-lap { font-size: 11px; }
     .vx-race-time { font-size: 22px; }
     .vx-race-checkpoint { font-size: 9px; }
     .vx-race-best { font-size: 9px; }
     .vx-race-progress { width: 110px; }
 }

 @media (max-width: 540px) and (orientation: portrait) {
     #vx-motorsport .vx-quick {
         top: 75px;
     }

     body.vx-hud-active .vx-old-race {
         top: 130px !important;
     }
 }
`;
    document.head.append(style);
    const parkingHUD = isParking ? installParkingHUD(root) : null;
    const overlay = $("vx-pause-overlay"),
        content = $("vx-menu-content");
    let opened = false,
        shown = false,
        displaySpeed = 0,
        mapTime = 0,
        fps = false,
        mini = true,
        quality = "High",
        fpsLimit = 0;

    let motionBlurQuality = quality;
    try {
        const saved = JSON.parse(localStorage.getItem("vx-hud-settings") || "{}");
        if (["Low", "Medium", "High", "Ultra"].includes(saved.quality)) quality = saved.quality;

        motionBlurQuality = ["Off", "Low", "Medium", "High", "Ultra"].includes(
            saved.motionBlurQuality
        )
            ? saved.motionBlurQuality
            : quality;
        if ([0, 60, 120].includes(Number(saved.fpsLimit))) {
            fpsLimit = Number(saved.fpsLimit);
        } else {
            // Old 30 FPS setting must never silently carry into the new renderer.
            fpsLimit = 0;
        }
        if (typeof saved.fps === "boolean") fps = saved.fps;
        if (typeof saved.mini === "boolean") mini = saved.mini;
    } catch {}
    setRenderQuality(quality);
    setFpsLimit?.(fpsLimit);
    setMotionBlurQuality?.(motionBlurQuality);

    function saveHudSettings() {
        try {
            localStorage.setItem(
                "vx-hud-settings",
                JSON.stringify({ quality, fpsLimit, fps, mini, motionBlurQuality })
            );
        } catch {}
    }

    let drawMap;

    if (track.pacificRoute) {
        const route = track.pacificRoute;
        const MAP_SIZE = 2048;

        const scale = MAP_SIZE / route.span;

        const px = (p) => (p.x - route.x) * scale;
        const pz = (p) => (p.z - route.z) * scale;

        const map = document.createElement("canvas");

        map.width = MAP_SIZE;
        map.height = MAP_SIZE;

        const ctx = map.getContext("2d");


        const image = new Image();

        image.onload = () => {
            ctx.clearRect(0, 0, MAP_SIZE, MAP_SIZE);
            ctx.drawImage(image, 0, 0, MAP_SIZE, MAP_SIZE);
        };

        image.onerror = () => {
            console.error("[VelocityX] V7 Bold map failed to load.");
        };

        image.src = route.src;

        const renderedMarker = {
            x: MAP_SIZE / 2,
            y: MAP_SIZE / 2,
        };

        let renderedHeading = 0;
        let headingReady = false;
        let previousTime = 0;

        function updateMarkerState() {
            const p = driving.position;

            if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) {
                return false;
            }

            // Direct world-coordinate projection.
            // No snapping, landmarks or position corrections.

            renderedMarker.x = px(p);
            renderedMarker.y = pz(p);

            const now = performance.now();

            const dt = previousTime ? Math.min((now - previousTime) / 1000, 0.1) : 0;

            previousTime = now;

            const r = driving.rotation;

            if (r) {
                const fx = 2 * (r.x * r.z + r.w * r.y);

                const fz = 1 - 2 * (r.x * r.x + r.y * r.y);

                if (Math.hypot(fx, fz) > 0.001) {
                    const target = Math.atan2(fx, fz);

                    if (!headingReady) {
                        renderedHeading = target;
                        headingReady = true;
                    } else {
                        const difference = Math.atan2(
                            Math.sin(target - renderedHeading),
                            Math.cos(target - renderedHeading)
                        );

                        renderedHeading += difference * (1 - Math.exp(-24 * dt));
                    }
                }
            }

            return true;
        }

        drawMap = function (canvas, full = false) {
            const c = canvas.getContext("2d");

            const w = canvas.width;
            const h = canvas.height;

            if (!updateMarkerState()) return;

            c.clearRect(0, 0, w, h);

            if (route) {
                c.fillStyle = "#000000";
                c.fillRect(0, 0, w, h);
            }

            c.imageSmoothingEnabled = true;
            c.imageSmoothingQuality = "high";

            let x = w / 2;
            let y = h / 2;

            if (full) {
                c.drawImage(map, 0, 0, w, h);

                x = (renderedMarker.x / MAP_SIZE) * w;
                y = (renderedMarker.y / MAP_SIZE) * h;
            } else {
                const span = 620 * scale;

                c.save();

                c.translate(x, y);

                c.rotate(Math.PI + renderedHeading);

                const zoom = Math.min(w, h) / span;

                c.scale(zoom, zoom);

                c.drawImage(map, -renderedMarker.x, -renderedMarker.y);

                c.restore();
            }

            // Vehicle marker

            c.save();
            c.translate(x, y);

            if (full) {
                c.rotate(Math.PI - renderedHeading);
            }

            const markerSize = 0.85;

            c.scale(markerSize, markerSize);

            c.beginPath();
            c.moveTo(0, -13);
            c.lineTo(9, 10);
            c.lineTo(0, 5);
            c.lineTo(-9, 10);
            c.closePath();

            c.fillStyle = "#ff713a";
            c.fill();

            c.strokeStyle = "#ffffff";
            c.lineWidth = 2;
            c.lineJoin = "round";
            c.stroke();

            c.restore();

            if (!full) {
                const north = root.querySelector(".vx-minimap span");

                if (north) {
                    const radius = 42;
                    const angle = renderedHeading + Math.PI;

                    north.style.left = 50 + radius * Math.sin(angle) + "%";

                    north.style.top = 50 - radius * Math.cos(angle) + "%";

                    north.style.transform = "translate(-50%, -50%)";
                }
            }
        };
    } else {
        // Chamonix geometry-based minimap

        const tris = track.roadTriangles;

        let minX = Infinity;
        let minZ = Infinity;
        let maxX = -Infinity;
        let maxZ = -Infinity;

        for (const tri of tris) {
            for (const v of tri) {
                minX = Math.min(minX, v.x);
                minZ = Math.min(minZ, v.z);
                maxX = Math.max(maxX, v.x);
                maxZ = Math.max(maxZ, v.z);
            }
        }

        const MAP_SIZE = 1024;

        const map = document.createElement("canvas");
        map.width = map.height = MAP_SIZE;

        const ctx = map.getContext("2d");

        const scale = 1000 / Math.max(maxX - minX, maxZ - minZ, 1);

        const ox = (MAP_SIZE - (maxX - minX) * scale) / 2;

        const oz = (MAP_SIZE - (maxZ - minZ) * scale) / 2;

        const px = (p) => ox + (p.x - minX) * scale;
        const pz = (p) => oz + (p.z - minZ) * scale;

        ctx.fillStyle = "#b5c4cd";
        ctx.beginPath();

        for (const tri of tris) {
            ctx.moveTo(px(tri[0]), pz(tri[0]));
            ctx.lineTo(px(tri[1]), pz(tri[1]));
            ctx.lineTo(px(tri[2]), pz(tri[2]));
            ctx.closePath();
        }

        ctx.fill();


        let renderedMarker = { x: 512, y: 512 };
        let renderedHeading = 0;
        let previousRaw = null;
        let previousTime = 0;

        function updateMarkerState() {
            const p = driving.position;

            if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) {
                return false;
            }

            const raw = {
                x: px(p),
                y: pz(p),
            };

            if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) {
                return false;
            }

            const now = performance.now();

            const delta = previousRaw
                ? Math.hypot(raw.x - previousRaw.x, raw.y - previousRaw.y)
                : Infinity;

            const elapsed = previousTime
                ? Math.max(0, Math.min(0.15, (now - previousTime) / 1000))
                : 0;

            if (!previousRaw || delta > 32 || now - previousTime > 1000) {
                renderedMarker = raw;
            } else {
                const blend = 1 - Math.exp(-35 * elapsed);

                renderedMarker = {
                    x: renderedMarker.x + (raw.x - renderedMarker.x) * blend,

                    y: renderedMarker.y + (raw.y - renderedMarker.y) * blend,
                };
            }

            previousRaw = raw;
            previousTime = now;

            const r = driving.rotation;

            if (r) {
                const fx = 2 * (r.x * r.z + r.w * r.y);

                const fz = 1 - 2 * (r.x * r.x + r.y * r.y);

                if (Math.hypot(fx, fz) > 0.001) {
                    const target = Math.atan2(fx, fz);

                    const diff = Math.atan2(
                        Math.sin(target - renderedHeading),
                        Math.cos(target - renderedHeading)
                    );

                    renderedHeading += diff * (1 - Math.exp(-20 * (elapsed || 0.1)));
                }
            }

            return true;
        }

        drawMap = function (canvas, full = false) {
            const c = canvas.getContext("2d");
            const w = canvas.width;
            const h = canvas.height;

            if (!updateMarkerState()) return;

            c.clearRect(0, 0, w, h);

            let x = w / 2;
            let y = h / 2;

            if (full) {
                c.drawImage(map, 0, 0, w, h);
                if (isParking) {
                    c.save();
                    c.scale(w / MAP_SIZE, h / MAP_SIZE);
                    drawParkingMapTarget(c, race.state, px, pz, scale);
                    c.restore();
                }

                x = (renderedMarker.x / MAP_SIZE) * w;
                y = (renderedMarker.y / MAP_SIZE) * h;
            } else {
                const parkingSpan = isParking
                    ? Math.max(45, Math.min(110, 2 * ((race.state.pose?.distance ?? 0) + 5)))
                    : 350;
                const span = parkingSpan * scale;

                c.save();
                c.translate(x, y);
                c.rotate(Math.PI + renderedHeading);
                c.scale(w / span, h / span);

                c.drawImage(map, -renderedMarker.x, -renderedMarker.y);
                if (isParking) {
                    c.translate(-renderedMarker.x, -renderedMarker.y);
                    drawParkingMapTarget(c, race.state, px, pz, scale);
                }

                c.restore();
            }

            c.save();
            c.translate(x, y);

            if (full) {
                c.rotate(Math.PI - renderedHeading);
            }

            c.beginPath();
            c.moveTo(0, -13);
            c.lineTo(9, 10);
            c.lineTo(0, 5);
            c.lineTo(-9, 10);
            c.closePath();

            c.fillStyle = "#ff713a";
            c.fill();

            c.strokeStyle = "#ffffff";
            c.lineWidth = 2;
            c.lineJoin = "round";
            c.stroke();

            c.restore();

            if (!full) {
                const north = root.querySelector(".vx-minimap span");

                if (north) {
                    const radius = 42;
                    const angle = renderedHeading + Math.PI;

                    north.style.left = 50 + radius * Math.sin(angle) + "%";

                    north.style.top = 50 - radius * Math.cos(angle) + "%";

                    north.style.transform = "translate(-50%, -50%)";
                }
            }
        };
    }

    let shownParkingResult = null;
    let nextMissionTime = 0;

    function finishParkingResult() {
        if (!driving.respawnParkingMission(true)) return;
        shownParkingResult = null;
        close();
    }

    function close() {
        if (!opened) return;
        opened = false;
        overlay.hidden = true;
        document.body.classList.remove("vx-menu-open");
    }
    function page(name = "main") {
        const online = !!race.online;
        const buttons = (items) =>
            items.map(([a, t]) => `<button data-action="${a}">${t}</button>`).join("");
        if (name === "main")
            content.innerHTML =
                `<h1>${online ? "RACE MENU" : "GAME PAUSED"}</h1><small>${online ? "Race continues while this menu is open." : mapName}</small>` +
                buttons([
                    ["resume", "RESUME GAME"],
                    ...(isParking ? [["parking", "PARKING MISSIONS"]] : []),
                    ["settings", "SETTINGS"],
                    ["controls", "CONTROLS"],
                    ["exit", online ? "LEAVE RACE" : "RETURN TO LOBBY"],
                ]);
        if (name === "parking" && isParking) content.innerHTML = parkingMenu(race);
        if (name === "settings") {
            content.innerHTML =
                `<h1>SETTINGS</h1><label>Render resolution<select id="vx-quality"><option>Low</option><option>Medium</option><option>High</option><option>Ultra</option></select></label><label>Motion Blur<select id="vx-motion-blur"><option>Off</option><option>Low</option><option>Medium</option><option>High</option><option>Ultra</option></select></label><label>FPS limit<select id="vx-fps-limit"><option value="0">Uncapped</option><option value="120">120 FPS</option><option value="60">60 FPS</option></select></label><label>FPS display<input id="vx-fps-toggle" type="checkbox"></label><label>Minimap<input id="vx-map-toggle" type="checkbox"></label>${["master", "engine", "effects"].map((k) => `<label>${k[0].toUpperCase() + k.slice(1)} volume<input type="range" id="vx-audio-${k}" min="0" max="100" value="${Math.round(audio.volumes[k] * 100)}"></label>`).join("")}` +
                buttons([["main", "BACK"]]);
            for (const k of ["master", "engine", "effects"])
                $("vx-audio-" + k).oninput = (e) =>
                    audio.setVolume(k, Number(e.target.value) / 100);
            $("vx-quality").value = quality;
            $("vx-quality").onchange = (e) => {
                quality = e.target.value;
                setRenderQuality(quality);
                saveHudSettings();
            };
            $("vx-motion-blur").value = motionBlurQuality;
            $("vx-motion-blur").onchange = (e) => {
                motionBlurQuality = e.target.value;
                setMotionBlurQuality?.(motionBlurQuality);
                saveHudSettings();
            };
            $("vx-fps-limit").value = String(fpsLimit);
            $("vx-fps-limit").onchange = (e) => {
                fpsLimit = Number(e.target.value) || 0;
                setFpsLimit?.(fpsLimit);
                saveHudSettings();
            };
            $("vx-fps-toggle").checked = fps;
            $("vx-fps-toggle").onchange = (e) => {
                fps = e.target.checked;
                saveHudSettings();
            };
            $("vx-map-toggle").checked = mini;
            $("vx-map-toggle").onchange = (e) => {
                mini = e.target.checked;
                saveHudSettings();
            };
        }
        if (name === "controls")
            content.innerHTML =
                "<h1>CONTROLS</h1><p>WASD / arrows ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â Drive<br>Space ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â Handbrake<br>C ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â Camera<br>T ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â Recover<br>R ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â Reset (Free Ride)<br>ESC ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â Menu</p>" +
                buttons([["main", "BACK"]]);
        if (name === "map") {
            content.innerHTML =
                '<h1>WORLD MAP</h1><canvas id="vx-full-map" width="480" height="480"></canvas>' +
                buttons([["resume", "BACK TO GAME"]]);
            drawMap($("vx-full-map"), true);
        }
        if (name === "engine")
            content.innerHTML =
                "<h1>ENGINE</h1><p>Stop the car before switching off the engine.</p>" +
                buttons([
                    ["engine-toggle", driving.engineLabel],
                    ["main", "BACK"],
                ]);
        if (name === "exit")
            content.innerHTML =
                `<h1>${online ? "LEAVE RACE?" : "RETURN TO LOBBY?"}</h1><p>${online ? "You will forfeit your current multiplayer race." : isParking ? "Your current Car Parking session will end." : "Your current Free Ride session will end."}</p>` +
                buttons([
                    ["confirm-exit", "CONFIRM"],
                    ["main", "CANCEL"],
                ]);
    }
    function open() {
        if (!shown) return;
        opened = true;
        overlay.hidden = false;
        document.body.classList.add("vx-menu-open");
        $("vx-pause-mode").textContent = race.online ? "MULTIPLAYER" : localMode;
        window.dispatchEvent(new Event("blur"));
        page();
    }
    root.addEventListener("click", (e) => {
        const a = e.target.closest("[data-action]")?.dataset.action;
        if (!a || a === "pause") return;
        if (isParking && race.state.result) {
            if (a === "parking-next" && race.state.result.outcome === "success") {
                finishParkingResult();
            } else if (a === "parking-retry" && race.state.result.outcome === "failed") {
                if (driving.respawnParkingMission()) {
                    shownParkingResult = null;
                    close();
                }
            } else if (a === "parking-quit") {
                shownParkingResult = null;
                close();
                root.hidden = true;
                shown = false;
                document.body.classList.remove("vx-hud-active", "vx-hud-free");
                window.dispatchEvent(new Event("vx:return-lobby"));
            }
            return;
        }
        if (a === "resume") close();
        else if (isParking && a === "parking") {
            open();
            page("parking");
        } else if (isParking && a === "parking-start") {
            if (
                race.select($("vx-parking-type").value, $("vx-parking-difficulty").value) &&
                driving.respawnParkingMission()
            ) {
                close();
            }
        } else if (isParking && a === "parking-practice") {
            if (race.select("practice") && driving.respawnParkingMission()) close();
        } else if (a === "confirm-exit") {
            close();
            window.dispatchEvent(new Event(race.online ? "vx:leave-race" : "vx:return-lobby"));
        } else if (["camera", "recover", "reset", "engine-toggle", "lights"].includes(a)) {
            if (opened) close();
            driving.performAction(a);
        } else if (a === "map" || a === "controls") {
            open();
            page(a);
        } else page(a);
    });
    $("vx-pause").onclick = () => {
        if (isParking && race.state.result) return;
        opened ? close() : open();
    };
    window.addEventListener(
        "keydown",
        (e) => {
            if (!shown) return;
            if (e.code === "Escape") {
                e.preventDefault();
                e.stopImmediatePropagation();
                if (!e.repeat && !(isParking && race.state.result)) opened ? close() : open();
            } else if (
                opened &&
                [
                    "KeyW",
                    "KeyA",
                    "KeyS",
                    "KeyD",
                    "KeyC",
                    "KeyR",
                    "KeyT",
                    "KeyL",
                    "ArrowUp",
                    "ArrowDown",
                    "ArrowLeft",
                    "ArrowRight",
                    "Space",
                ].includes(e.code) &&
                !["INPUT", "SELECT"].includes(e.target?.tagName)
            ) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
        },
        true
    );
    return {
        get paused() {
            return (opened || (isParking && !!race.state.result)) && !race.online;
        },
        update(dt) {
            const active =
                driving.active && !!$("vx-multiplayer")?.hidden && !!$("vx-loading")?.hidden;
            if (active !== shown) {
                shown = active;
                root.hidden = !active;
                document.body.classList.toggle("vx-hud-active", active);
                if (!active) close();
            }
            document.body.classList.toggle("vx-hud-free", active && !race.online);
            if (!active) {
                shownParkingResult = null;
                return;
            }
            if (parkingHUD) {
                parkingHUD.update(dt, race.state);
                const result = race.state.result;
                if (result && result !== shownParkingResult) {
                    shownParkingResult = result;
                    nextMissionTime = 3;
                    open();
                    content.innerHTML = parkingResultMenu(result);
                    content.querySelector(".vx-result-primary")?.focus();
                } else if (result?.outcome === "success") {
                    nextMissionTime -= Math.max(0, dt);
                    const countdown = $("vx-next-countdown");
                    if (countdown) {
                        const value = `Next mission in ${Math.max(1, Math.ceil(nextMissionTime))} s`;
                        if (countdown.textContent !== value) countdown.textContent = value;
                    }
                    if (nextMissionTime <= 0) finishParkingResult();
                }
            }
            for (const b of root.querySelectorAll(".vx-quick button")) {
                if (
                    !["camera", "recover", "reset", "engine-toggle", "lights"].includes(
                        b.dataset.action
                    )
                )
                    continue;
                const disabled = driving.actionDisabled(b.dataset.action);
                if (b.disabled !== disabled) b.disabled = disabled;
                if (b.dataset.action === "lights") {
                    const enabled = driving.headlightsEnabled;
                    const state = String(enabled);
                    if (b.getAttribute("aria-pressed") !== state) {
                        b.setAttribute("aria-pressed", state);
                        b.title = enabled ? "Turn lights off" : "Turn lights on";
                        b.setAttribute("aria-label", b.title);
                    }
                }
                if (b.dataset.action === "engine-toggle") {
                    const title = driving.engineLabel;
                    if (b.title !== title) {
                        b.title = title;
                        b.setAttribute("aria-label", title);
                    }
                }
            }
            $("vx-session").textContent = race.online
                ? "MULTIPLAYER"
                : race.mode === "race"
                  ? "GRAND CIRCUIT"
                  : localMode;
            $("vx-fps").textContent = fps ? getPerformanceText() : "";
            root.querySelector(".vx-minimap").hidden = !mini;
            const speed = driving.telemetry.speed;
            displaySpeed += (speed - displaySpeed) * (1 - Math.exp(-12 * dt));
            $("vx-speed").textContent = Math.round(displaySpeed);
            $("vx-gear").textContent = driving.telemetry.gear;
            $("vx-distance").textContent = driving.telemetry.distance;
            const max = VEHICLE_SPECS[driving.selectedCar]?.speed || 320;
            $("vx-speed-arc").setAttribute(
                "stroke-dasharray",
                `${Math.min(100, Math.max(0, (displaySpeed / max) * 100))} 100`
            );
            mapTime += dt;
            if (mapTime > 0.1) {
                mapTime = 0;
                if (mini) drawMap($("vx-mini"));
                if ($("vx-full-map")) drawMap($("vx-full-map"), true);
            }
        },
    };
}
