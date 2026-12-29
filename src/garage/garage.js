import "../styles/garage.css";
import { installShowroom } from "./showroom.js";
import { ENVIRONMENTS } from "../environment/environmentConfig.js";
import { installFullscreenController } from "../ui/fullscreenController.js";
import { createWeatherDialog } from "../ui/weatherDialog.js";

const MAPS = Object.freeze({ chamonix: "CHAMONIX ALPS", "pacific-rush": "PACIFIC RUSH" });
const WEATHER = Object.freeze(["day", "night", "evening", "snow"]);
const WEATHER_NAMES = Object.freeze({ day: "DAY", night: "NIGHT", evening: "EVENING", snow: "SNOW" });

function readMap() {
    const value = new URLSearchParams(location.search).get("vxMap");
    return Object.hasOwn(MAPS, value) ? value : "chamonix";
}
function mapUrl(map) {
    const url = new URL(location.href);
    if (map === "chamonix") url.searchParams.delete("vxMap");
    else url.searchParams.set("vxMap", map);
    return url;
}

export function installGarage() {
    let selectedMap = readMap();
    let selectedWeather = sessionStorage.getItem("vx-selected-weather") || "day";
    if (!WEATHER.includes(selectedWeather)) selectedWeather = "day";
    let selectedCar = sessionStorage.getItem("vx-selected-car") || null;
    let worldLoaded = false;
    let worldLoading = false;
    let startPending = false;

    const panel = document.createElement("section");
    panel.id = "vx-garage";
    panel.dataset.screen = "garage";
    panel.innerHTML = '<div id="vx-showroom"></div><div id="vx-current-map" aria-live="polite"></div>' +
        '<header><div class="vx-brand">VELOCITY<span>X</span><small></small></div>' +
        '<div id="vx-map-control"><button id="vx-map-button" type="button" aria-haspopup="true" aria-expanded="false">MAP</button>' +
        '<div id="vx-map-menu" hidden><button type="button" data-map="chamonix"><span>CHAMONIX ALPS</span></button>' +
        '<button type="button" data-map="pacific-rush"><span>PACIFIC RUSH</span></button></div></div>' +
        '<button id="vx-weather" type="button">WEATHER: DAY</button>' +
        '<button id="vx-fullscreen" type="button" title="Enter fullscreen" aria-label="Enter fullscreen"><span class="vx-fullscreen-icon" aria-hidden="true"></span></button>' +
        '<div id="vx-graphics-control"><button id="vx-graphics-button" type="button" aria-haspopup="true" aria-expanded="false" title="Graphics settings" aria-label="Graphics settings">' +
        '<svg class="vx-settings-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M9.7 2.8h4.6l.55 2.05c.52.2 1.02.49 1.48.85l2.04-.56 2.3 3.98-1.5 1.5c.04.29.06.59.06.89s-.02.6-.06.89l1.5 1.5-2.3 3.98-2.04-.56c-.46.36-.96.65-1.48.85l-.55 2.05H9.7l-.55-2.05a7.2 7.2 0 0 1-1.48-.85l-2.04.56-2.3-3.98 1.5-1.5a6.5 6.5 0 0 1 0-1.78l-1.5-1.5 2.3-3.98 2.04.56c.46-.36.96-.65 1.48-.85L9.7 2.8Z"/><circle cx="12" cy="11.5" r="3.15"/></svg></button>' +
        '<div id="vx-graphics-menu" hidden><label>RENDER RESOLUTION<select id="vx-garage-quality"><option>Low</option><option>Medium</option><option>High</option><option>Ultra</option></select></label>' +
        '<label>MOTION BLUR<select id="vx-garage-motion-blur"><option>Off</option><option>Low</option><option>Medium</option><option>High</option><option>Ultra</option></select></label>' +
        '<label>FPS LIMIT<select id="vx-garage-fps-limit"><option value="120">Adaptive</option><option value="90">90 FPS</option><option value="60">60 FPS</option><option value="0">Uncapped</option></select></label>' +
        '<small>Applied in the Garage and during driving</small></div></div>' +
        '<button id="vx-free" type="button">FREE DRIVE</button></header><p id="vx-message" role="status" aria-live="polite"></p>';
    document.body.append(panel);

    const $ = (id) => panel.querySelector("#" + id);
    const loading = document.getElementById("vx-loading");
    const loadingText = loading && loading.querySelector("[data-loading-text]");
    const showroom = installShowroom($("vx-showroom"), (car) => {
        selectedCar = car;
        sessionStorage.setItem("vx-selected-car", car);
        render();
    });
    const weatherDialog = createWeatherDialog(panel);
    installFullscreenController($("vx-fullscreen"));

    const style = document.createElement("style");
    style.textContent = [
        '#vx-garage[data-screen]{position:fixed;inset:0;z-index:20;display:block;overflow:hidden;padding:0;background:#120d19 url(/assets/branding/studio.svg) center/100% 100% no-repeat;border-top:3px solid #ff5275}',
        '#vx-garage[hidden]{display:none!important}',
        '#vx-garage[data-screen] header{position:absolute;z-index:30;inset:0 0 auto;min-height:64px;height:auto;display:flex;align-items:center;gap:10px;padding:10px 24px;background:linear-gradient(#100b16ee,#100b1699);box-sizing:border-box}',
        '#vx-garage .vx-brand{margin-right:auto;color:#fff;font:900 20px Orbitron Variable,sans-serif;letter-spacing:.08em}',
        '#vx-garage .vx-brand span{color:#ff5275}#vx-garage .vx-brand small{display:block;color:#d8c6d0;font-size:9px;letter-spacing:.16em}',
        '#vx-garage header button{min-height:38px;color:#fff;background:#202630!important;border:1px solid #ffffff30;border-radius:3px;padding:8px 12px;font:700 10px Orbitron Variable,sans-serif;cursor:pointer}',
        '#vx-garage #vx-free{position:absolute;right:4%;top:auto;bottom:4%;z-index:35;width:auto;min-width:160px;min-height:52px;background:linear-gradient(110deg,#ed3044,#a70c20)!important;font-size:clamp(13px,1.6vw,24px)!important;font-style:italic}',
        '#vx-garage #vx-map-menu,#vx-garage #vx-graphics-menu{position:absolute;z-index:50;top:calc(100% + 8px);right:0;min-width:190px;padding:10px;background:#11161df2;border:1px solid #ffffff30;box-shadow:0 12px 36px #0009}',
        '#vx-garage #vx-map-menu button{display:block;width:100%;text-align:left;margin:3px 0}',
        '#vx-garage #vx-graphics-menu label{display:grid;gap:5px;margin:8px 0;color:#fff;font:10px Orbitron Variable,sans-serif}',
        '#vx-garage #vx-graphics-menu select{min-height:30px;color:#fff;background:#202630;border:1px solid #ffffff30}',
        '#vx-garage #vx-showroom{position:absolute;inset:0;pointer-events:none}',
        '#vx-garage #vx-current-map{position:absolute;z-index:16;left:26px;bottom:22px;color:#f5f7fa;font:800 13px Orbitron Variable,sans-serif;letter-spacing:.15em;text-shadow:0 2px 12px #000;pointer-events:none}',
        '#vx-garage #vx-current-map:before{content:"CURRENT MAP";display:block;margin-bottom:5px;color:#ff5361;font-size:8px;letter-spacing:.25em}',
        '#vx-garage #vx-message{position:absolute;z-index:60;right:4%;bottom:12%;color:#ffb7b7;font:12px Orbitron Variable,sans-serif;text-shadow:0 2px 8px #000}',
        '@media(max-width:760px),(max-height:480px){#vx-garage[data-screen] header{min-height:58px;padding:8px;gap:5px;flex-wrap:wrap}#vx-garage .vx-brand{font-size:14px}#vx-garage header button{min-height:32px;padding:5px 7px;font-size:9px}#vx-garage #vx-free{right:10px;bottom:10px;min-width:120px;min-height:42px;font-size:12px!important}#vx-garage #vx-current-map{left:10px;bottom:10px;font-size:10px}}'
    ].join("\n");
    document.head.append(style);

    function readGraphicsSettings() {
        try {
            const saved = JSON.parse(localStorage.getItem("vx-hud-settings") || "{}");
            return {
                quality: ["Low","Medium","High","Ultra"].includes(saved.quality) ? saved.quality : "High",
                motionBlurQuality: ["Off","Low","Medium","High","Ultra"].includes(saved.motionBlurQuality) ? saved.motionBlurQuality : "Off",
                fpsLimit: [0,60,90,120].includes(Number(saved.fpsLimit)) ? Number(saved.fpsLimit) : 120
            };
        } catch { return { quality:"High", motionBlurQuality:"Off", fpsLimit:120 }; }
    }
    function saveGraphicsSettings() {
        try {
            const saved = JSON.parse(localStorage.getItem("vx-hud-settings") || "{}");
            saved.quality = $("vx-garage-quality").value;
            saved.motionBlurQuality = $("vx-garage-motion-blur").value;
            saved.fpsLimit = Number($("vx-garage-fps-limit").value);
            localStorage.setItem("vx-hud-settings", JSON.stringify(saved));
        } catch {}
    }
    function syncGraphicsMenu() {
        const saved = readGraphicsSettings();
        $("vx-garage-quality").value = saved.quality;
        $("vx-garage-motion-blur").value = saved.motionBlurQuality;
        $("vx-garage-fps-limit").value = String(saved.fpsLimit);
    }
    function closeMapMenu() {
        $("vx-map-menu").hidden = true;
        $("vx-map-button").setAttribute("aria-expanded", "false");
    }
    function closeGraphicsMenu() {
        $("vx-graphics-menu").hidden = true;
        $("vx-graphics-button").setAttribute("aria-expanded", "false");
    }
    function render() {
        panel.querySelector(".vx-brand small").textContent = MAPS[selectedMap];
        $("vx-current-map").textContent = MAPS[selectedMap];
        $("vx-weather").textContent = "WEATHER: " + WEATHER_NAMES[selectedWeather];
        for (const button of $("vx-map-menu").querySelectorAll("[data-map]")) {
            button.classList.toggle("active", button.dataset.map === selectedMap);
            button.disabled = worldLoading || worldLoaded;
        }
        $("vx-map-button").disabled = worldLoading || worldLoaded;
        for (const button of weatherDialog.querySelectorAll("[data-weather]")) {
            const active = button.dataset.weather === selectedWeather;
            button.classList.toggle("active", active);
            button.setAttribute("aria-pressed", String(active));
            button.disabled = panel.hidden;
        }
        showroom.setState({ selected: selectedCar, locked: false, visible: !panel.hidden });
    }

    $("vx-map-button").onclick = (event) => {
        event.stopPropagation();
        closeGraphicsMenu();
        const opening = $("vx-map-menu").hidden;
        $("vx-map-menu").hidden = !opening;
        $("vx-map-button").setAttribute("aria-expanded", String(opening));
    };
    $("vx-map-menu").onclick = (event) => {
        const option = event.target.closest("[data-map]");
        if (!option || !Object.hasOwn(MAPS, option.dataset.map)) return;
        if (worldLoading || worldLoaded) return;
        const nextMap = option.dataset.map;
        closeMapMenu();
        if (nextMap === selectedMap) return;
        selectedMap = nextMap;
        sessionStorage.setItem("vx-selected-map", selectedMap);
        if (worldLoaded) {
            location.replace(mapUrl(selectedMap));
            return;
        }
        history.replaceState(history.state, "", mapUrl(selectedMap));
        window.dispatchEvent(new CustomEvent("vx:map-selection-changed", { detail: { map: selectedMap } }));
        render();
    };
    $("vx-weather").onclick = () => { if (!panel.hidden) weatherDialog.showModal(); };
    weatherDialog.querySelector("[data-weather-close]").onclick = () => weatherDialog.close();
    for (const button of weatherDialog.querySelectorAll("[data-weather]")) {
        button.onclick = () => {
            const next = button.dataset.weather;
            if (!WEATHER.includes(next) || !Object.hasOwn(ENVIRONMENTS, next)) return;
            selectedWeather = next;
            sessionStorage.setItem("vx-selected-weather", next);
            weatherDialog.close();
            render();
        };
    }
    $("vx-graphics-button").onclick = (event) => {
        event.stopPropagation();
        closeMapMenu();
        if ($("vx-graphics-menu").hidden) {
            syncGraphicsMenu();
            $("vx-graphics-menu").hidden = false;
            $("vx-graphics-button").setAttribute("aria-expanded", "true");
        } else closeGraphicsMenu();
    };
    $("vx-garage-quality").onchange = saveGraphicsSettings;
    $("vx-garage-motion-blur").onchange = saveGraphicsSettings;
    $("vx-garage-fps-limit").onchange = () => {
        saveGraphicsSettings();
        window.dispatchEvent(new CustomEvent("vx:fps-limit-changed", { detail: { fpsLimit: Number($("vx-garage-fps-limit").value) } }));
    };
    document.addEventListener("click", (event) => {
        if (!event.target.closest("#vx-map-control")) closeMapMenu();
        if (!event.target.closest("#vx-graphics-control")) closeGraphicsMenu();
    });
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") closeMapMenu(); });

    function showLoading(car) {
        if (!loading) return;
        loading.hidden = false;
        loading.classList.remove("vx-loading-fade");
        loading.querySelector("h1").textContent = MAPS[selectedMap];
        loading.querySelector("[data-race-info]").textContent = "FREE DRIVE / " + showroom.name(car);
        if (loadingText) loadingText.textContent = "Preparing your vehicle...";
    }
    function hideLoading() { if (loading) loading.hidden = true; }

    function startPendingFreeDrive() {
        if (startPending || !worldLoaded) return;
        let pending;
        try { pending = JSON.parse(sessionStorage.getItem("vx-pending-free-drive") || "null"); }
        catch { pending = null; }
        if (!pending || pending.map !== readMap() || !pending.car) return;
        startPending = true;
        selectedCar = pending.car;
        selectedWeather = WEATHER.includes(pending.weather) ? pending.weather : "day";
        window.dispatchEvent(new CustomEvent("vx:free-drive", {
            detail: {
                car: selectedCar,
                weather: selectedWeather,
                done(ok) {
                    startPending = false;
                    sessionStorage.removeItem("vx-pending-free-drive");
                    if (ok) {
                        panel.hidden = true;
                        document.body.classList.add("vx-free-active");
                        hideLoading();
                    } else {
                        hideLoading();
                        panel.hidden = false;
                        $("vx-message").textContent = "Unable to start vehicle. Please retry.";
                        render();
                    }
                }
            }
        }));
    }

    $("vx-free").onclick = () => {
        if (!selectedCar) {
            $("vx-message").textContent = "Select a vehicle before driving.";
            return;
        }
        sessionStorage.setItem("vx-selected-car", selectedCar);
        sessionStorage.setItem("vx-pending-free-drive", JSON.stringify({
            map: selectedMap, car: selectedCar, weather: selectedWeather
        }));
        worldLoading = !worldLoaded;
        closeMapMenu();
        render();
        showLoading(selectedCar);
        if (readMap() !== selectedMap) {
            location.replace(mapUrl(selectedMap));
            return;
        }
        if (worldLoaded) { startPendingFreeDrive(); return; }
        window.dispatchEvent(new CustomEvent("vx:load-world", { detail: { map: selectedMap } }));
    };

    window.addEventListener("vx:world-ready", (event) => {
        worldLoading = false;
        worldLoaded = true;
        if (event.detail && event.detail.map) selectedMap = event.detail.map;
        render();
        startPendingFreeDrive();
    });
    window.addEventListener("vx:world-load-stage", (event) => {
        if (loading && !loading.hidden && loadingText)
            loadingText.textContent = event.detail && event.detail.text || "Preparing track...";
    });
    window.addEventListener("vx:world-load-error", (event) => {
        worldLoading = false;
        sessionStorage.removeItem("vx-pending-free-drive");
        startPending = false;
        hideLoading();
        panel.hidden = false;
        $("vx-message").textContent = "Track preparation failed: " +
            (event.detail && event.detail.error && event.detail.error.message || "Please retry.");
        render();
    });
    window.addEventListener("vx:return-garage", () => {
        panel.hidden = false;
        document.body.classList.remove("vx-free-active");
        hideLoading();
        $("vx-message").textContent = "";
        render();
        window.dispatchEvent(new Event("vx:garage-open"));
    });

    render();
    window.dispatchEvent(new Event("vx:garage-ready"));
    let pending;
    try { pending = JSON.parse(sessionStorage.getItem("vx-pending-free-drive") || "null"); }
    catch { pending = null; }
    if (pending && pending.map === readMap()) showLoading(pending.car);
    return { panel, get selectedMap() { return selectedMap; } };
}
