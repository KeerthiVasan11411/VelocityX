import "../styles/lobby.css";
import "../styles/lobbyRuntime.css";
import { installLobbyAudio } from "../audio/lobbyAudio.js";
import { installShowroom } from "./showroom.js";
import { socket } from "./socket.js";
import { ENVIRONMENTS } from "../environment/environmentConfig.js";
import { installFullscreenController } from "../ui/fullscreenController.js";
import { createWeatherDialog } from "../ui/weatherDialog.js";
import { renderRoomPlayerList } from "../ui/roomPlayerList.js";
import { MAPS as maps, mapFromUrl, mapUrl as makeMapUrl, mapLoadAction, roomTransition, pendingRoomRequest } from "./mapTransition.js";
import { preloadVehicle } from "../vehicles/vehicleLoader.js";

export function installLobby() {
    let room = null;
    let busy = false;

    let selectedWeather = "day";

    // currentMap = world currently loaded by Three.js.
    // selectedMap = map chosen in the lobby.
    const currentMap = () => mapFromUrl(location.href);
    const restoredRequest = pendingRoomRequest(window.vxGameplayTransitionV4);
    let pendingRequest = restoredRequest;
    let selectedMap = restoredRequest?.data.map || sessionStorage.getItem("vx-selected-map") || currentMap();
    if (!Object.hasOwn(maps, selectedMap)) selectedMap = currentMap();
    const mapName = (map) => maps[map] ?? maps.chamonix;
    const mapUrl = (map) => makeMapUrl(location.href, map);

    function rememberSelectedMap(map) {
        selectedMap = map;
        sessionStorage.setItem("vx-selected-map", map);
    }

    const weatherNames = Object.freeze({
        day: "Day",
        night: "Night",
        evening: "Evening",
        snow: "Snow",
    });

    const panel = document.createElement("section");
    panel.id = "vx-multiplayer";

    panel.innerHTML = `
      <div id="vx-showroom"></div><div id="vx-current-map" aria-live="polite"></div>
      <header><div class="vx-brand">VELOCITY<span>X</span><small>CHAMONIX ALPS</small></div><button id="vx-garage-tab" hidden>GARAGE</button><button id="vx-multi-tab" hidden>MULTIPLAYER</button><div id="vx-map-control">
    <button id="vx-map-button" type="button" aria-haspopup="true" aria-expanded="false">
        MAP
    </button>
    <div id="vx-map-menu" hidden>
        <button type="button" data-map="chamonix">
            <span>CHAMONIX ALPS</span>
        </button>
        <button type="button" data-map="pacific-rush">
            <span>PACIFIC RUSH</span>
        </button>
    </div>
</div><button id="vx-weather" type="button">WEATHER: DAY</button><div id="vx-connection">Disconnected</div><button id="vx-fullscreen" type="button" title="Enter fullscreen" aria-label="Enter fullscreen"><span class="vx-fullscreen-icon" aria-hidden="true"></span></button><div id="vx-graphics-control">
    <button id="vx-graphics-button" type="button" aria-haspopup="true" aria-expanded="false" title="Graphics settings" aria-label="Graphics settings"><svg class="vx-settings-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9.7 2.8h4.6l.55 2.05c.52.2 1.02.49 1.48.85l2.04-.56 2.3 3.98-1.5 1.5c.04.29.06.59.06.89s-.02.6-.06.89l1.5 1.5-2.3 3.98-2.04-.56c-.46.36-.96.65-1.48.85l-.55 2.05H9.7l-.55-2.05a7.2 7.2 0 0 1-1.48-.85l-2.04.56-2.3-3.98 1.5-1.5a6.5 6.5 0 0 1 0-1.78l-1.5-1.5 2.3-3.98 2.04.56c.46-.36.96-.65 1.48-.85L9.7 2.8Z"/><circle cx="12" cy="11.5" r="3.15"/></svg></button>
    <div id="vx-graphics-menu" hidden>
        <label>RENDER RESOLUTION<select id="vx-lobby-quality"><option>Low</option><option>Medium</option><option>High</option><option>Ultra</option></select></label>
        <label>MOTION BLUR<select id="vx-lobby-motion-blur"><option>Off</option><option>Low</option><option>Medium</option><option>High</option><option>Ultra</option></select></label>
        <label>FPS LIMIT<select id="vx-lobby-fps-limit"><option value="120">Adaptive (up to 120 FPS)</option><option value="90">90 FPS</option><option value="60">60 FPS</option><option value="0">Uncapped</option></select></label>
        <small>Applied in the garage and during races</small>
    </div>
</div><button id="vx-free">FREE DRIVE</button></header><footer id="vx-footer" hidden></footer>
      <aside id="vx-console" hidden>
        <div id="vx-entry"><small>01 / DRIVER IDENTITY</small><h2>GET ON GRID</h2><label>CALL SIGN<input id="vx-callsign" placeholder="Your racing alias" maxlength="16" autocomplete="off"></label><button id="vx-create">CREATE ROOM</button><label>ROOM CODE<input id="vx-code" placeholder="Six character code" maxlength="6" autocomplete="off"></label><button id="vx-join">JOIN ROOM</button></div>
        <div id="vx-room" hidden>
    <div class="vx-room-heading">
        <div>
            <small>02 / MULTIPLAYER</small>
            <h2>RACE LOBBY</h2>
        </div>
        <div id="vx-count" class="vx-player-count">0 / 8</div>
    </div>

    <section class="vx-room-code-card">
        <div class="vx-room-label">ROOM CODE</div>
        <div class="vx-room-code-row">
            <strong id="vx-room-code"></strong>
            <button id="vx-copy-room" type="button">COPY</button>
        </div>
    </section>

    <section class="vx-room-section">
        <div class="vx-section-heading">DRIVERS</div>
        <div id="vx-players" class="vx-driver-list"></div>
    </section>

    <section class="vx-room-section">
        <div class="vx-section-heading">RACE SETTINGS</div>

        <div class="vx-race-settings">
            <label class="vx-setting-card">
                <span>LAPS</span>
                <select id="vx-laps">
                    <option>1</option>
                    <option>2</option>
                    <option selected>3</option>
                    <option>4</option>
                    <option>5</option>
                </select>
            </label>

            <div class="vx-setting-card">
                <span>WEATHER</span>
                <button id="vx-room-weather" type="button">DAY</button>
            </div>
        </div>
    </section>

    <div class="vx-room-actions">
        <button id="vx-ready">READY</button>
        <button id="vx-start">START RACE</button>
        <button id="vx-leave">LEAVE ROOM</button>
    </div>
</div>
        <p id="vx-message" role="status"></p>
      </aside>`;

    document.body.appendChild(panel);
    panel.appendChild(panel.querySelector("#vx-free"));
    const loading = document.getElementById("vx-loading");

    if (!loading) {
        throw new Error("VelocityX match loader is missing");
    }
    const loadingText = loading.querySelector("[data-loading-text]");
    const cancelLoading = loading.querySelector("[data-cancel-loading]");
    let loadingId = null;
    let localRaceStage = "";
    let localRaceError = "";
    let serverRaceStage = null;
    let raceLoadTimer = null;
    function updateRaceLoading() {
        if (!loadingId) return;
        const count = serverRaceStage ? " | " + serverRaceStage.loaded + "/" + serverRaceStage.total + " drivers ready" : "";
        const server = serverRaceStage?.ready ? " | Server ready" : serverRaceStage?.stage ? " | " + serverRaceStage.stage : "";
        loadingText.textContent = localRaceStage + count + server;
    }
    function clearRaceLoading() {
        clearTimeout(raceLoadTimer);
        raceLoadTimer = null;
        cancelLoading.hidden = true;
        serverRaceStage = null;
        localRaceStage = "";
    }
    cancelLoading.onclick = () => {
        if (!loadingId) return;
        cancelLoading.disabled = true;
        loadingText.textContent = "Cancelling race...";
        socket.emit("race:cancel", { id: loadingId });
    };
    let revealToken = 0;
    function hideLoading() {
        loadingId = null;
        clearRaceLoading();
        ++revealToken;
        loading.hidden = true;
    }
    function revealWorld() {
        const t = ++revealToken;
        loadingId = null;
        clearRaceLoading();
        const anim = loading.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 450,
            easing: "ease-out",
        });
        anim.finished
            .then(() => {
                if (t === revealToken) loading.hidden = true;
            })
            .catch(() => {});
    }

    panel.hidden = false;

    const $ = (id) => document.getElementById(id);

    const weatherDialog = createWeatherDialog(panel);

    function canChangeWeather() {
        if (panel.hidden || departing || busy) {
            return false;
        }

        if (!room) return true;

        return socket.connected && room.hostId === socket.id && room.status === "waiting";
    }

    function currentWeather() {
        const mode = room ? room.weather : selectedWeather;

        return Object.hasOwn(ENVIRONMENTS, mode) ? mode : "day";
    }

    function renderWeather() {
        const mode = currentWeather();
        const label = "WEATHER: " + weatherNames[mode].toUpperCase();

        $("vx-weather").textContent = label;
        $("vx-room-weather").textContent = label;

        $("vx-weather").hidden = panel.dataset.screen !== "garage";

        $("vx-weather").disabled = !canChangeWeather();
        $("vx-room-weather").disabled = !canChangeWeather();

        for (const button of weatherDialog.querySelectorAll("[data-weather]")) {
            const active = button.dataset.weather === mode;

            button.classList.toggle("active", active);
            button.setAttribute("aria-pressed", String(active));
            button.disabled = !canChangeWeather();
        }

        if (weatherDialog.open && !canChangeWeather()) {
            weatherDialog.close();
        }
    }

    function openWeather() {
        if (!canChangeWeather()) return;

        renderWeather();

        if (!weatherDialog.open) {
            weatherDialog.showModal();
        }
    }

    $("vx-weather").onclick = openWeather;
    $("vx-room-weather").onclick = openWeather;

    weatherDialog.querySelector("[data-weather-close]").onclick = () => weatherDialog.close();

    for (const button of weatherDialog.querySelectorAll("[data-weather]")) {
        button.onclick = () => {
            const mode = button.dataset.weather;

            if (!canChangeWeather()) return;
            if (!Object.hasOwn(ENVIRONMENTS, mode)) return;

            weatherDialog.close();

            if (room) {
                request("room:setWeather", {
                    weather: mode,
                });
            } else {
                selectedWeather = mode;
                render();
            }
        };
    }

    //
    // One map selector controls the world used by Free Ride
    // and new multiplayer rooms.
    //
    // Existing multiplayer rooms remain host-controlled.

    const mapButton = $("vx-map-button");
    const mapMenu = $("vx-map-menu");
    const graphicsButton = $("vx-graphics-button");
    const graphicsMenu = $("vx-graphics-menu");
    const lobbyQuality = $("vx-lobby-quality");
    const lobbyMotionBlur = $("vx-lobby-motion-blur");
    const lobbyFpsLimit = $("vx-lobby-fps-limit");

    function readGraphicsSettings() {
        try {
            const saved = JSON.parse(localStorage.getItem("vx-hud-settings") || "{}");
            return {
                quality: ["Low", "Medium", "High", "Ultra"].includes(saved.quality) ? saved.quality : "High",
                motionBlurQuality: ["Off", "Low", "Medium", "High", "Ultra"].includes(saved.motionBlurQuality)
                    ? saved.motionBlurQuality
                    : "Off",
                fpsLimit: [0, 60, 90, 120].includes(Number(saved.fpsLimit))
                    ? Number(saved.fpsLimit)
                    : 120,
            };
        } catch {
            return { quality: "High", motionBlurQuality: "Off", fpsLimit: 120 };
        }
    }

    function saveGraphicsSettings() {
        try {
            const saved = JSON.parse(localStorage.getItem("vx-hud-settings") || "{}");
            saved.quality = lobbyQuality.value;
            saved.motionBlurQuality = lobbyMotionBlur.value;
            saved.fpsLimit = Number(lobbyFpsLimit.value);
            localStorage.setItem("vx-hud-settings", JSON.stringify(saved));
        } catch {}
    }

    function syncGraphicsMenu() {
        const saved = readGraphicsSettings();
        lobbyQuality.value = saved.quality;
        lobbyMotionBlur.value = saved.motionBlurQuality;
        lobbyFpsLimit.value = String(saved.fpsLimit);
    }

    function closeGraphicsMenu() {
        graphicsMenu.hidden = true;
        graphicsButton.setAttribute("aria-expanded", "false");
    }

    graphicsButton.onclick = (event) => {
        event.stopPropagation();
        closeMapMenu();
        const opening = graphicsMenu.hidden;
        if (opening) {
            syncGraphicsMenu();
            graphicsMenu.hidden = false;
            graphicsButton.setAttribute("aria-expanded", "true");
        } else {
            closeGraphicsMenu();
        }
    };

    lobbyQuality.onchange = saveGraphicsSettings;
    lobbyMotionBlur.onchange = saveGraphicsSettings;
    lobbyFpsLimit.onchange = () => {
        saveGraphicsSettings();
        window.dispatchEvent(new CustomEvent("vx:fps-limit-changed", {
            detail: { fpsLimit: Number(lobbyFpsLimit.value) },
        }));
    };
    syncGraphicsMenu();

    function closeMapMenu() {
        mapMenu.hidden = true;
        mapButton.setAttribute("aria-expanded", "false");
    }

    function updateMapMenu() {
        const active = room?.map ?? selectedMap;

        mapMenu.querySelectorAll("[data-map]").forEach((button) => {
            button.classList.toggle("active", button.dataset.map === active);
        });
    }

    mapButton.onclick = (event) => {
        event.stopPropagation();

        if (room || busy || departing) return;

        const opening = mapMenu.hidden;

        if (opening) {
            updateMapMenu();
            mapMenu.hidden = false;
            mapButton.setAttribute("aria-expanded", "true");
        } else {
            closeMapMenu();
        }
    };

    mapMenu.onclick = (event) => {
        const option = event.target.closest("[data-map]");

        if (!option) return;

        const nextMap = option.dataset.map;

        closeMapMenu();

        if (room || busy || departing || !Object.hasOwn(maps, nextMap)) {
            return;
        }

        rememberSelectedMap(nextMap);

        window.dispatchEvent(
            new CustomEvent("vx:map-selection-changed", {
                detail: { map: nextMap },
            })
        );

        render();
    };

    document.addEventListener("click", (event) => {
        if (!event.target.closest("#vx-map-control")) closeMapMenu();
        if (!event.target.closest("#vx-graphics-control")) closeGraphicsMenu();
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeMapMenu();
        }
    });

    function screen(mode) {
        $("vx-console").hidden = mode !== "multi";
        panel.dataset.screen = mode;
        $("vx-weather").hidden = mode !== "garage";
        for (const id of ["vx-garage-tab", "vx-multi-tab"]) $(id).hidden = false;
        if (typeof showroom !== "undefined") render();
    }
    $("vx-garage-tab").onclick = () => screen("garage");
    // Opening the Multiplayer tab is UI navigation only.
    // Changing maps in the lobby must never trigger a gameplay-world load
    // merely because the player enters or re-enters Multiplayer.
    $("vx-multi-tab").onclick = () => {
        if (busy || departing) return;

        if (panel.dataset.screen === "multi") return;

        screen("multi");
    };
    let selected = restoredRequest?.data.car ?? null;
    let worldReady = false, departing = false;
    let requestedWorldMap = null, worldLoadFailed = false;
    let worldLoadPercent = 0;
    const roomVehicleWarmups = new Map();

    function warmRoomVehicles() {
        if (!room || room.status !== "waiting") return;
        for (const p of room.players) {
            if (roomVehicleWarmups.has(p.car)) continue;
            const task = preloadVehicle(p.car).catch(() => {
                roomVehicleWarmups.delete(p.car); // retry at match setup
            });
            roomVehicleWarmups.set(p.car, task);
        }
    }

    function requestWorld(map, mode) {
        if (mapLoadAction(requestedWorldMap, map, worldLoadFailed) !== "initialize") return;
        // Set the URL BEFORE evaluating map-specific modules. Lobby selection
        // alone does not determine the active world.
        history.replaceState(history.state, "", mapUrl(map));
        requestedWorldMap = map;
        worldReady = false;
        worldLoadPercent = 0;
        render();
        window.dispatchEvent(new CustomEvent("vx:load-world", { detail: { mode, map } }));
    }

    function ensureMultiplayerWorldReady() {
        if (!room || !room.players?.some((player) => player.id === socket.id)) return;
        if (mapLoadAction(requestedWorldMap, room.map, worldLoadFailed) === "navigate") {
            message("Track is unavailable. Leave the room and rejoin to reload it.");
            return;
        }
        if (!requestedWorldMap) requestWorld(room.map, "multiplayer");
        if (worldReady) warmRoomVehicles();
    }

    window.addEventListener("vx:asset-progress", (event) => {
        if (worldReady) return;

        const percent = Number(event.detail?.percent);

        if (!Number.isFinite(percent)) return;

        worldLoadPercent = Math.max(
            worldLoadPercent,
            Math.min(100, percent)
        );

        render();
    });
    window.addEventListener("vx:world-ready", (event) => {
        const loadedMap = event.detail?.map ?? currentMap();
        if (requestedWorldMap && loadedMap !== requestedWorldMap) return;
        requestedWorldMap = loadedMap;
        worldReady = true;
        worldLoadFailed = false;
        warmRoomVehicles();


        // Garage-first Free Ride can request the gameplay world without
        // navigating/reloading the page. Resume that pending session now
        // that worldRuntime has installed the vx:free-drive listener.
        const pendingFreeRaw = sessionStorage.getItem("vx-free-after-map-load-v4");

        if (pendingFreeRaw) {
            try {
                const pendingFree = JSON.parse(pendingFreeRaw);

                if (pendingFree?.map === currentMap()) {
                    if (
                        ["day", "night", "evening", "snow", "rain"].includes(
                            pendingFree.weather
                        )
                    ) {
                        selectedWeather = pendingFree.weather;
                    }

                    const pendingCar = pendingFree.car || selected;

                    if (pendingCar) {
                        selected = pendingCar;
                        selectedMap = currentMap();

                        rememberSelectedMap(selectedMap);

                        sessionStorage.removeItem("vx-free-after-map-load-v4");

                        showGameplayLoading(selectedMap, pendingCar);

                        // The loading branch deliberately set departing=true
                        // while the world was being prepared. Clear that lock
                        // before entering the now-ready gameplay world.
                        departing = false;

                        

                        enterFreeRide(pendingCar);

                        return;
                    }
                }
            } catch (error) {
                

                sessionStorage.removeItem("vx-free-after-map-load-v4");

                departing = false;
            }
        }

        const openMultiplayer =
            sessionStorage.getItem("vx-open-multiplayer-after-map-load") === "1";

        if (openMultiplayer) {
            sessionStorage.removeItem("vx-open-multiplayer-after-map-load");

            selectedMap = currentMap();

            rememberSelectedMap(selectedMap);

            requestAnimationFrame(() => {
                screen("multi");

                sessionStorage.removeItem("vx-gameplay-transition-v4");

                document.documentElement.classList.remove("vx-internal-game-load");

                hideLoading();
            });
        }

        render();
    });
    window.addEventListener("vx:world-load-stage", (event) => {
        if (worldReady || worldLoadFailed) return;
        if (departing || room) message(event.detail?.text ?? "Preparing track...");
        if (departing && !loading.hidden) loadingText.textContent = event.detail?.text ?? "Preparing track...";
    });
    window.addEventListener("vx:world-load-error", (event) => {
        worldReady = false;
        worldLoadFailed = true;
        departing = false;
        sessionStorage.removeItem("vx-free-after-map-load-v4");
        sessionStorage.removeItem("vx-gameplay-transition-v4");
        document.documentElement.classList.remove("vx-internal-game-load");
        hideLoading();
        panel.hidden = false;
        message("Track preparation failed: " + (event.detail?.error?.message ?? "Please retry.") + " Leave the room and rejoin to retry.");
        render();
    });
    const showroom = installShowroom($("vx-showroom"), (car) => {
        if (room)
            request("room:car", { car }, () => {
                selected = car;
            });
        else {
            selected = car;
            render();
        }
    });
    screen(restoredRequest ? "multi" : "garage");
    if (restoredRequest) {
        rememberSelectedMap(restoredRequest.data.map);
        $("vx-callsign").value = restoredRequest.data.callSign ?? "";
        $("vx-code").value = restoredRequest.data.code ?? "";
        if (restoredRequest.data.weather) selectedWeather = restoredRequest.data.weather;
    }
    function message(text) {
        $("vx-message").textContent = text;
    }

    function render() {
        renderWeather();

        const activeMap = room?.map ?? selectedMap;

        updateMapMenu();

        $("vx-map-button").disabled = !!room || busy || departing;

        const activeMapName = mapName(activeMap);
        $("vx-multi-tab").disabled = departing;

        const brandMap = panel.querySelector(".vx-brand small");

        if (brandMap) {
            brandMap.textContent = activeMapName;
        }

        $("vx-current-map").textContent = activeMapName;

        // The match loader owns its map title.
        // Normal lobby renders must never rewrite it.
        const me = room?.players.find((p) => p.id === socket.id);
        const resultsOpen = document.getElementById("vx-final-results")?.hidden === false;
        const hideShowroomOnMobile =
            panel.dataset.screen === "multi" && matchMedia("(any-pointer: coarse)").matches;
        showroom.setState({
            selected: me?.car ?? selected,
            locked: busy || !!me?.ready || (!!room && room.status !== "waiting"),
            visible: !panel.hidden && !resultsOpen && !hideShowroomOnMobile && !pendingRequest,
        });
        $("vx-entry").hidden = !!room;
        $("vx-free").disabled = !!room || !selected || departing;
        $("vx-free").textContent = departing
            ? worldReady
                ? "PREPARING"
                : `LOADING MAP ${worldLoadPercent.toFixed(0)}%`
            : !selected
              ? "SELECT A CAR FIRST"
              : "FREE RIDE";
        $("vx-room").hidden = !room;

        $("vx-create").disabled = busy || !socket.connected || !selected;
        $("vx-join").disabled = busy || !socket.connected || !selected;
        $("vx-ready").disabled = busy || !socket.connected || !worldReady || requestedWorldMap !== room?.map;
        $("vx-leave").disabled = busy || !socket.connected;

        if (!room) return;
        $("vx-start").hidden = room.hostId !== socket.id;
        $("vx-start").disabled =
            busy ||
            !worldReady || requestedWorldMap !== room.map ||
            room.status !== "waiting" ||
            room.players.length < 2 ||
            !room.players.every((p) => p.ready);
        $("vx-ready").disabled ||= room.status !== "waiting";

        $("vx-room-code").textContent = room.code;
        $("vx-count").textContent = `${room.players.length} / ${room.maxPlayers}`;

        $("vx-laps").value = String(room.laps);
        $("vx-laps").disabled = busy || room.hostId !== socket.id;

        renderRoomPlayerList(
            $("vx-players"),
            room.players,
            room.hostId,
            socket.id,
            (car) => showroom.name(car)
        );

        $("vx-ready").textContent = !worldReady
            ? worldLoadFailed ? "TRACK LOAD FAILED" : "LOADING TRACK..."
            : me?.ready
              ? "NOT READY"
              : "READY";
    }

    $("vx-copy-room")?.addEventListener("click", async () => {
        if (!room?.code) return;

        try {
            await navigator.clipboard.writeText(room.code);

            const button = $("vx-copy-room");
            button.textContent = "COPIED";

            setTimeout(() => {
                if (button) button.textContent = "COPY";
            }, 1200);
        } catch {
            message("Could not copy room code.");
        }
    });
    function finishInternalTransition() {
        if (!pendingRequest) return;
        pendingRequest = null;
        sessionStorage.removeItem("vx-gameplay-transition-v4");
        document.documentElement.classList.remove("vx-internal-game-load");
        hideLoading();
    }

    function navigateForRoom(event, data) {
        const transition = roomTransition(event, data);
        rememberSelectedMap(data.map);
        sessionStorage.setItem("vx-gameplay-transition-v4", JSON.stringify(transition));
        document.documentElement.classList.add("vx-internal-game-load");
        loading.hidden = false;
        loading.querySelector("h1").textContent = mapName(data.map);
        loading.querySelector("[data-race-info]").textContent = "MULTIPLAYER";
        loadingText.textContent = "Switching track...";
        departing = true;
        // Request is sent only from the destination document; no live room
        // or race membership is destroyed by this navigation.
        location.replace(mapUrl(data.map));
    }

    function requestRoom(event, data, mismatchRetried = false) {
        rememberSelectedMap(data.map);
        const action = mapLoadAction(requestedWorldMap, data.map, worldLoadFailed);
        if (action === "navigate") {
            navigateForRoom(event, data);
            return;
        }
        request(event, data, undefined, mismatchRetried);
    }

    function request(event, data, success, mismatchRetried = false) {
        if (busy || !socket.connected) return;
        busy = true;
        render();
        message("");
        const callback = (error, response) => {
            busy = false;

            if (error) {
                finishInternalTransition();
                message("Server response timed out.");
            } else if (!response?.ok) {
                if (
                    event === "room:join" && response?.error === "MAP_MISMATCH" &&
                    !mismatchRetried && Object.hasOwn(maps, response.map)
                ) {
                    // Host map is authoritative. Retry in-place if no world
                    // exists, otherwise use the guarded internal transition.
                    requestRoom(event, { ...data, map: response.map }, true);
                    return;
                }
                finishInternalTransition();
                message(response?.error || "Request failed.");
            } else {
                if (response.room) {
                    room = response.room;
                    rememberSelectedMap(room.map);
                    ensureMultiplayerWorldReady();
                }
                finishInternalTransition();
                success?.();
            }
            render();
        };
        if (data === undefined) socket.timeout(5000).emit(event, callback);
        else socket.timeout(5000).emit(event, data, callback);
    }

    window.addEventListener("vx:leave-race", () => {
        room = null;
        message("You left the race.");
    });

    window.addEventListener("vx:return-lobby", (event) => {
        const reason = event.detail?.reason;
        panel.hidden = false;
        hideLoading();
        screen(room || reason ? "multi" : "garage");
        if (reason) message(reason);
        document.body.classList.remove("vx-free-active");

        window.dispatchEvent(new Event("vx:lobby-open"));
        render();

        if (!panel.hidden && !socket.connected) {
            socket.connect();
        }
    });

    function showGameplayLoading(map, car) {
        ++revealToken;

        loading.classList.remove("vx-loading-fade");

        loading.hidden = false;

        loading.querySelector("h1").textContent = mapName(map);

        loading.querySelector("[data-race-info]").textContent =
            "FREE RIDE / " + showroom.name(car);

        loading.querySelector("[data-loading-text]").textContent = "Preparing your vehicle...";
    }

    function enterFreeRide(car) {
        if (!car || departing) {
            return;
        }

        departing = true;

        showGameplayLoading(currentMap(), car);

        render();

        window.dispatchEvent(
            new CustomEvent("vx:free-drive", {
                detail: {
                    car,
                    weather: selectedWeather,

                    done(ok) {
                        departing = false;

                        sessionStorage.removeItem("vx-gameplay-transition-v4");

                        sessionStorage.removeItem("vx-free-after-map-load-v4");

                        document.documentElement.classList.remove("vx-internal-game-load");

                        if (ok) {
                            panel.hidden = true;

                            document.body.classList.add("vx-free-active");
                        } else {
                            message("Unable to start vehicle. Please retry.");
                        }

                        render();

                        requestAnimationFrame(() => requestAnimationFrame(() => revealWorld()));
                    },
                },
            })
        );
    }

    $("vx-free").onclick = () => {
        if (room) {
            message("Leave the room before entering free roam.");

            return;
        }

        if (!selected || departing) {
            return;
        }

        showGameplayLoading(selectedMap, selected);
        const pendingFree = { map: selectedMap, car: selected, weather: selectedWeather };
        const action = mapLoadAction(requestedWorldMap, selectedMap, worldLoadFailed);
        if (action === "reuse" && worldReady) {
            enterFreeRide(selected);
            return;
        }
        departing = true;
        worldLoadPercent = 0;
        sessionStorage.setItem("vx-free-after-map-load-v4", JSON.stringify(pendingFree));
        render();
        if (action === "navigate") {
            sessionStorage.setItem("vx-gameplay-transition-v4", JSON.stringify({ mode: "free", ...pendingFree }));
            document.documentElement.classList.add("vx-internal-game-load");
            location.replace(mapUrl(selectedMap));
            return;
        }
        if (action === "initialize") requestWorld(selectedMap, "free");
    };

    // Free Ride continuation is handled only by the vx:world-ready
    socket.on("connect", () => {
        $("vx-connection").textContent = "Server connected";
        $("vx-connection").style.color = "#66e6a5";
        message("");
        if (pendingRequest && !busy) requestRoom(pendingRequest.event, pendingRequest.data);
        render();
    });

    socket.on("connect_error", () => {
        $("vx-connection").textContent = "Server unavailable";
        message("Multiplayer server is unavailable or waking up. Retrying automatically.");
        if (pendingRequest) loadingText.textContent = "Waiting for multiplayer server to connect...";
        render();
    });

    socket.on("disconnect", () => {
        room = null;
        busy = false;
        $("vx-connection").textContent = "Disconnected";
        message("Connection lost. Rejoin your room.");
        render();
    });

    socket.on("room:update", (data) => {
        if (!data.players.some((p) => p.id === socket.id)) return;

        room = data;
        rememberSelectedMap(room.map);

        // Room membership, not tab navigation, owns multiplayer world loading.
        ensureMultiplayerWorldReady();
        warmRoomVehicles();

        render();
    });

    $("vx-create").onclick = () => {
        requestRoom("room:create", {
            callSign: $("vx-callsign").value.trim(),
            car: selected,
            laps: 3,
            weather: selectedWeather,
            map: selectedMap,
        });
    };

    $("vx-join").onclick = () => {
        requestRoom("room:join", {
            callSign: $("vx-callsign").value.trim(),
            car: selected,
            code: $("vx-code").value.trim().toUpperCase(),
            map: selectedMap,
        });
    };

    $("vx-ready").onclick = () => {
        const me = room?.players.find((p) => p.id === socket.id);
        if (me) request("room:ready", { ready: !me.ready });
    };

    $("vx-laps").onchange = () => {
        request("room:setLaps", {
            laps: Number($("vx-laps").value),
        });
    };

    $("vx-start").onclick = () => request("race:start", undefined);
    socket.on("race:prepare", (d) => {
        if (!worldReady || requestedWorldMap !== d.map) {
            socket.emit("race:cancel", { id: d.id, reason: "track-not-ready" });
            message("Track is not ready. Wait for preparation and retry.");
            return;
        }
        loadingId = d.id;
        ++revealToken;
        loading.hidden = false;
        loading.querySelector("h1").textContent = mapName(d.map);
        loading.querySelector("[data-race-info]").textContent =
            d.laps + " LAPS / " + d.players.length + " DRIVERS";
        localRaceStage = "Preparing your vehicle...";
        localRaceError = "";
        serverRaceStage = null;
        cancelLoading.disabled = false;
        cancelLoading.hidden = false;
        clearTimeout(raceLoadTimer);
        raceLoadTimer = setTimeout(() => {
            if (loadingId !== d.id) return;
            loadingText.textContent = "Race preparation timed out. Cancelling...";
            socket.emit("race:cancel", { id: d.id, reason: "timeout" });
            hideLoading();
            panel.hidden = false;
            message("Race preparation timed out. Please retry.");
            render();
        }, 125000);
        updateRaceLoading();
        panel.hidden = true;
        render();
    });
    window.addEventListener("vx:race-load-stage", (event) => {
        if (event.detail?.id !== loadingId) return;
        localRaceStage = event.detail.text;
        if (event.detail.error) localRaceError = event.detail.text;
        updateRaceLoading();
    });
    socket.on("race:loading", (d) => {
        if (loadingId !== d?.id) return;
        serverRaceStage = d;
        updateRaceLoading();
    });
    socket.on("race:go", (d) => {
        if (loadingId !== d.id) return;
        clearRaceLoading();
        loadingText.textContent = "Grid ready";
        requestAnimationFrame(() =>
            requestAnimationFrame(() => {
                if (loadingId === d.id) revealWorld();
            })
        );
    });
    socket.on("race:abort", (reason) => {
        const failure = localRaceError || reason;
        localRaceError = "";
        hideLoading();
        panel.hidden = false;
        message(failure);
        render();
    });
    socket.on("race:results", (d) => {
        if (d.complete) {
            hideLoading();
            message("Race completed. Ready up for a rematch.");
            if (document.getElementById("vx-final-results")?.hidden !== false) {
                panel.hidden = false;
                render();
            }
        }
    });
    socket.on("disconnect", () => {
        if (loadingId) {
            hideLoading();
            panel.hidden = false;
            render();
        }
    });
    $("vx-leave").onclick = () => {
        request("room:leave", undefined, () => {
            room = null;
            message("You left the room.");
        });
    };

    if (pendingRequest) {
        setTimeout(() => {
            if (!pendingRequest || busy) return;
            finishInternalTransition();
            message("Server connection is taking too long. Retry from the lobby.");
            render();
        }, 30000);
    }
    render();
    installFullscreenController($("vx-fullscreen"));
    installLobbyAudio(panel, socket);
    socket.connect();
}
