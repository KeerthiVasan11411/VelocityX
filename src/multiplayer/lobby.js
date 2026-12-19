import "../styles/lobby.css";
import "../styles/lobbyRuntime.css";
import { installLobbyAudio } from "../audio/lobbyAudio.js";
import { installShowroom } from "./showroom.js";
import { socket } from "./socket.js";
import { ENVIRONMENTS } from "../environment/environmentConfig.js";
import { installFullscreenController } from "../ui/fullscreenController.js";
import { createWeatherDialog } from "../ui/weatherDialog.js";
import { renderRoomPlayerList } from "../ui/roomPlayerList.js";

export function installLobby() {
    let room = null;
    let busy = false;

    let selectedWeather = "day";

    // currentMap = world currently loaded by Three.js.
    // selectedMap = map chosen in the lobby.
    const maps = Object.freeze({
        chamonix: "CHAMONIX ALPS",
        "pacific-rush": "PACIFIC RUSH",
    });
    const currentMap = () => {
        const map = new URLSearchParams(location.search).get("vxMap");
        return Object.hasOwn(maps, map) ? map : "chamonix";
    };

    let selectedMap = sessionStorage.getItem("vx-selected-map") || currentMap();

    if (!Object.hasOwn(maps, selectedMap)) {
        selectedMap = currentMap();
    }

    const mapName = (map) => maps[map] ?? maps.chamonix;

    function mapUrl(map) {
        const url = new URL(location.href);

        if (map === "pacific-rush") {
            url.searchParams.set("vxMap", map);
        } else {
            url.searchParams.delete("vxMap");
        }

        return url;
    }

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
    <button id="vx-graphics-button" type="button" aria-haspopup="true" aria-expanded="false" title="Graphics settings" aria-label="Graphics settings"><svg class="vx-settings-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" clip-rule="evenodd" d="M10.325 2.317a1.75 1.75 0 0 1 3.35 0l.202.665c.59.17 1.155.404 1.686.696l.614-.328a1.75 1.75 0 0 1 2.37.72l1.675 2.9a1.75 1.75 0 0 1-.52 2.42l-.56.408c.073.394.108.795.108 1.202 0 .407-.035.808-.108 1.202l.56.408a1.75 1.75 0 0 1 .52 2.42l-1.675 2.9a1.75 1.75 0 0 1-2.37.72l-.614-.328a7.26 7.26 0 0 1-1.686.696l-.202.665a1.75 1.75 0 0 1-1.675 1.24h-3.35a1.75 1.75 0 0 1-1.675-1.24l-.202-.665a7.26 7.26 0 0 1-1.686-.696l-.614.328a1.75 1.75 0 0 1-2.37-.72l-1.675-2.9a1.75 1.75 0 0 1 .52-2.42l.56-.408A6.7 6.7 0 0 1 1.25 11c0-.407.035-.808.108-1.202l-.56-.408a1.75 1.75 0 0 1-.52-2.42l1.675-2.9a1.75 1.75 0 0 1 2.37-.72l.614.328a7.26 7.26 0 0 1 1.686-.696l.202-.665ZM12 7.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5Z"/></svg></button>
    <div id="vx-graphics-menu" hidden>
        <label>RENDER RESOLUTION<select id="vx-lobby-quality"><option>Low</option><option>Medium</option><option>High</option><option>Ultra</option></select></label>
        <label>MOTION BLUR<select id="vx-lobby-motion-blur"><option>Off</option><option>Low</option><option>Medium</option><option>High</option><option>Ultra</option></select></label>
        <small>Applied when the match starts</small>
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
    let loadingId = null;
    let revealToken = 0;
    function hideLoading() {
        loadingId = null;
        ++revealToken;
        loading.hidden = true;
    }
    function revealWorld() {
        const t = ++revealToken;
        loadingId = null;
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

    function readGraphicsSettings() {
        try {
            const saved = JSON.parse(localStorage.getItem("vx-hud-settings") || "{}");
            return {
                quality: ["Low", "Medium", "High", "Ultra"].includes(saved.quality) ? saved.quality : "High",
                motionBlurQuality: ["Off", "Low", "Medium", "High", "Ultra"].includes(saved.motionBlurQuality)
                    ? saved.motionBlurQuality
                    : "Off",
            };
        } catch {
            return { quality: "High", motionBlurQuality: "Off" };
        }
    }

    function saveGraphicsSettings() {
        try {
            const saved = JSON.parse(localStorage.getItem("vx-hud-settings") || "{}");
            saved.quality = lobbyQuality.value;
            saved.motionBlurQuality = lobbyMotionBlur.value;
            localStorage.setItem("vx-hud-settings", JSON.stringify(saved));
        } catch {}
    }

    function syncGraphicsMenu() {
        const saved = readGraphicsSettings();
        lobbyQuality.value = saved.quality;
        lobbyMotionBlur.value = saved.motionBlurQuality;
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
    let selected = null;
    let worldReady = false,
        departing = false;

    let worldLoadPercent = 0;

    // Entering the Multiplayer tab remains UI-only.
    // The gameplay world is requested only after this client actually
    // belongs to a multiplayer room.
    let multiplayerWorldLoadRequested = false;

    function ensureMultiplayerWorldReady() {
        if (
            worldReady ||
            multiplayerWorldLoadRequested ||
            !room ||
            !room.players?.some((player) => player.id === socket.id)
        ) {
            return;
        }

        multiplayerWorldLoadRequested = true;
        worldLoadPercent = 0;

        //
        // Let the newly-created/joined lobby paint before starting the
        // expensive gameplay-world initialization. The actual world,
        // graphics, physics and map setup remain unchanged.
        render();

        const startMultiplayerWorldLoad = () => {
            if (worldReady) {
                multiplayerWorldLoadRequested = false;
                return;
            }

            if (
                !room ||
                !room.players?.some((player) => player.id === socket.id)
            ) {
                multiplayerWorldLoadRequested = false;
                return;
            }

            

            window.dispatchEvent(
                new CustomEvent("vx:load-world", {
                    detail: {
                        mode: "multiplayer",
                        map: currentMap(),
                    },
                })
            );
        };

        // Two frames guarantee the room UI reaches the screen first.
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                if ("requestIdleCallback" in window) {
                    window.requestIdleCallback(
                        startMultiplayerWorldLoad,
                        { timeout: 250 }
                    );

                    return;
                }

                setTimeout(startMultiplayerWorldLoad, 0);
            });
        });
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
    window.addEventListener("vx:world-ready", () => {
        worldReady = true;
        multiplayerWorldLoadRequested = false;

        if (room) {
            
        }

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
    screen("garage");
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
            visible: !panel.hidden && !resultsOpen && !hideShowroomOnMobile,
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
        $("vx-ready").disabled = busy || !socket.connected || !worldReady;
        $("vx-leave").disabled = busy || !socket.connected;

        if (!room) return;
        $("vx-start").hidden = room.hostId !== socket.id;
        $("vx-start").disabled =
            busy ||
            !worldReady ||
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
            ? "LOADING TRACK..."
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
    function request(event, data, success) {
        if (busy || !socket.connected) {
            return;
        }

        busy = true;
        render();
        message("");

        const callback = (error, response) => {
            busy = false;

            if (error) {
                message("Server response timed out.");
            } else if (!response?.ok) {
                if (
                    event === "room:join" &&
                    response?.error === "MAP_MISMATCH" &&
                    ["chamonix", "pacific-rush"].includes(response.map)
                ) {
                    sessionStorage.setItem("vx-pending-room-join", JSON.stringify(data));
                    const url = new URL(location.href);
                    if (response.map === "pacific-rush")
                        url.searchParams.set("vxMap", "pacific-rush");
                    else url.searchParams.delete("vxMap");

                    location.replace(url);
                    return;
                }
                message(response?.error || "Request failed.");
            } else {
                if (response.room) room = response.room;
                success?.();
            }

            render();
        };

        if (data === undefined) {
            socket.timeout(5000).emit(event, callback);
        } else {
            socket.timeout(5000).emit(event, data, callback);
        }
    }

    window.addEventListener("vx:leave-race", () => {
        room = null;
        message("You left the race.");
    });

    window.addEventListener("vx:return-lobby", () => {
        panel.hidden = false;
        screen(room ? "multi" : "garage");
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

        /*
         * The REAL match loader becomes visible first.
         */
        showGameplayLoading(selectedMap, selected);

        /*
         * Same world:
         * no navigation required.
         */
        if (selectedMap === currentMap()) {
            if (worldReady) {
                enterFreeRide(selected);

                return;
            }

            departing = true;
            worldLoadPercent = 0;

            sessionStorage.setItem(
                "vx-free-after-map-load-v4",
                JSON.stringify({
                    map: selectedMap,
                    car: selected,
                    weather: selectedWeather,
                })
            );

            render();

            window.dispatchEvent(
                new CustomEvent("vx:load-world", {
                    detail: {
                        mode: "free",
                        map: selectedMap,
                        car: selected,
                        weather: selectedWeather,
                    },
                })
            );

            return;
        }

        /*
         * Different map.
         *
         * If a gameplay world already exists, worldRuntime and its selected
         * map modules are already instantiated for that map. Rewriting only
         * the URL cannot rebuild Three/Rapier state, and waiting for another
         * vx:world-ready would deadlock the loader. Use the established
         * controlled document transition for this case.
         *
         * Before the first world exists we keep the fast in-document path so
         * the prepared GLTF remains alive and can be consumed immediately.
         */
        departing = true;
        worldLoadPercent = 0;
        render();

        const pendingFree = {
            map: selectedMap,
            car: selected,
            weather: selectedWeather,
        };

        sessionStorage.setItem(
            "vx-free-after-map-load-v4",
            JSON.stringify(pendingFree)
        );

        if (worldReady) {
            sessionStorage.setItem(
                "vx-gameplay-transition-v4",
                JSON.stringify({
                    mode: "free",
                    map: selectedMap,
                    car: selected,
                    weather: selectedWeather,
                })
            );

            document.documentElement.classList.add("vx-internal-game-load");
            location.replace(mapUrl(selectedMap));

            return;
        }

        history.replaceState(history.state, "", mapUrl(selectedMap));

        window.dispatchEvent(
            new CustomEvent("vx:load-world", {
                detail: pendingFree,
            })
        );
    };

    // Free Ride continuation is handled only by the vx:world-ready
    socket.on("connect", () => {
        $("vx-connection").textContent = "Server connected";
        $("vx-connection").style.color = "#66e6a5";
        message("");
        const pendingRaw = sessionStorage.getItem("vx-pending-room-join");
        if (pendingRaw) {
            sessionStorage.removeItem("vx-pending-room-join");
            try {
                const pending = JSON.parse(pendingRaw);
                pending.map = currentMap();
                request("room:join", pending);
            } catch {}
        }
        render();
    });

    socket.on("connect_error", () => {
        $("vx-connection").textContent = "Server unavailable";
        message("Multiplayer server is unavailable or waking up. Retrying automatically.");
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

        // Room membership, not tab navigation, owns multiplayer world loading.
        ensureMultiplayerWorldReady();

        render();
    });

    $("vx-create").onclick = () => {
        request("room:create", {
            callSign: $("vx-callsign").value.trim(),
            car: selected,
            laps: 3,
            weather: selectedWeather,
            map: selectedMap,
        });
    };

    $("vx-join").onclick = () => {
        request("room:join", {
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
        loadingId = d.id;
        ++revealToken;
        loading.hidden = false;
        loading.querySelector("[data-race-info]").textContent =
            d.laps + " LAPS / " + d.players.length + " DRIVERS";
        panel.hidden = true;
        render();
    });
    socket.on("race:go", (d) => {
        if (loadingId !== d.id) return;
        loading.querySelector("[data-loading-text]").textContent = "Grid ready";
        requestAnimationFrame(() =>
            requestAnimationFrame(() => {
                if (loadingId === d.id) revealWorld();
            })
        );
    });
    socket.on("race:abort", (reason) => {
        hideLoading();
        panel.hidden = false;
        message(reason);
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

    render();
    installFullscreenController($("vx-fullscreen"));
    installLobbyAudio(panel, socket);
    socket.connect();
}
