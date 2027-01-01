import "../styles/garage.css";
import { installShowroom } from "./showroom.js";
import { ENVIRONMENTS } from "../environment/environmentConfig.js";
import { installFullscreenController } from "../ui/fullscreenController.js";
import { createWeatherDialog } from "../ui/weatherDialog.js";

const MAPS = Object.freeze({ chamonix: "CHAMONIX ALPS" });
const WEATHER = Object.freeze(["day", "night", "evening", "snow"]);
const WEATHER_NAMES = Object.freeze({ day: "DAY", night: "NIGHT", evening: "EVENING", snow: "SNOW" });

function readMap() {
    return "chamonix";
}
function mapUrl() {
    const url = new URL(location.href);
    url.searchParams.delete("vxMap");
    return url;
}

export function installGarage() {
    if (!document.getElementById("vx-garage-theme")) {
        const s = document.createElement("style");
        s.id = "vx-garage-theme";
        s.textContent = `
#vx-garage[data-screen] { border-top-color: #ff2b3d !important; }
#vx-garage[data-screen] .vx-brand span { color: #ff2b3d !important; }
.vx-night-title h1 { color: #f4f7fb !important; }
.vx-night-title em { color: #ff5c6a !important; }
#vx-garage[data-screen] #vx-showroom [data-stat],
#vx-garage[data-screen] #vx-showroom [data-stat] span,
#vx-garage[data-screen] #vx-showroom [data-stat] strong { color: #e7eef6 !important; }
#vx-garage[data-screen] #vx-showroom [data-stat] { border-bottom-color: rgba(170,196,220,.28) !important; }
#vx-garage[data-screen] #vx-showroom [data-info] { left: 28px !important; top: 156px !important; bottom: auto !important; }
#vx-current-map { color: #9fb0c3 !important; }
#vx-current-map strong, #vx-current-map b { color: #f4f7fb !important; }
#vx-garage[data-screen] #vx-showroom [data-name] {
  left: 50% !important; bottom: 4.2% !important;
  transform: translateX(-50%) !important; color: #f4f7fb !important;
}
#vx-showroom [data-name]:after { background: #ff2b3d !important; }
#vx-garage[data-screen] header > button,
#vx-garage[data-screen] #vx-graphics-button { color: #f4f7fb !important; }
#vx-garage[data-screen] header > button:hover,
#vx-garage[data-screen] #vx-graphics-button:hover { border-color: #ff2b3d !important; background: #7a1020 !important; }
#vx-garage[data-screen] #vx-free {
  right: 28px !important; bottom: 26px !important;
  background: #9a1224 !important; color: #f4f7fb !important;
  border: 1px solid #ff2b3d !important; border-radius: 4px !important;
}
#vx-garage[data-screen] #vx-showroom :is([data-prev],[data-next]) {
  top: 46% !important; transform: translateY(-50%) !important;
}
#vx-garage[data-screen] #vx-showroom [data-prev] { left: 27% !important; right: auto !important; }
#vx-garage[data-screen] #vx-showroom [data-next] { left: auto !important; right: 18% !important; }
#vx-showroom :is([data-prev],[data-next])::before { background: #ff2b3d !important; }
#vx-showroom :is([data-prev],[data-next])::after { background: linear-gradient(120deg,#d4142c,#4a0812 73%) !important; }
#vx-showroom :is([data-prev],[data-next]) span { background: linear-gradient(90deg,#f4f7fb 0 63%,#ff2b3d 63%) !important; }
/* VX_HUD_ALIGN */
.vx-night-title { left: 32px !important; top: 86px !important; }
#vx-garage[data-screen] #vx-showroom [data-info] { left: 32px !important; top: 178px !important; width: 250px !important; }
#vx-garage[data-screen] #vx-showroom [data-info] { left: 28px !important; top: 156px !important; bottom: auto !important; }
#vx-current-map { left: 32px !important; bottom: 26px !important; }
#vx-garage[data-screen] #vx-showroom [data-name] { left: 50% !important; right: auto !important; bottom: 26px !important; transform: translateX(-50%) !important; }
#vx-garage[data-screen] header { display: flex !important; align-items: center !important; }
#vx-garage[data-screen] #vx-weather { height: 40px !important; margin: 0 0 0 8px !important; align-self: center !important; }
/* VX_NFS_HUD */
#vx-garage[data-screen] { border-top-color: transparent !important; }
.vx-night-title { display: none !important; }
#vx-garage[data-screen] .vx-brand, #vx-garage[data-screen] .vx-brand span { color: #fff !important; font-style: italic !important; }
#vx-garage[data-screen] #vx-showroom [data-stat] {
  display: block !important; width: fit-content !important; margin: 8px 0 !important; padding: 7px 18px !important;
  border: 0 !important; background: #ff1a2a !important; transform: skewX(-16deg) !important;
  color: #fff !important; font: italic 800 15px/1 "Arial Narrow", "Segoe UI", sans-serif !important;
  letter-spacing: 0.04em !important; text-transform: uppercase !important;
}
#vx-garage[data-screen] #vx-showroom [data-stat] span { display: block !important; transform: skewX(16deg) !important; color: #fff !important; }
#vx-garage[data-screen] #vx-showroom [data-stat] i { display: none !important; }
#vx-garage[data-screen] #vx-showroom [data-name] {
  color: #fff !important; background: rgba(0,0,0,.78) !important; padding: 10px 28px !important;
  font: italic 800 clamp(26px, 3vw, 42px)/1 "Arial Narrow", "Segoe UI", sans-serif !important;
  letter-spacing: 0.03em !important; text-transform: uppercase !important;
  left: 28px !important; top: 78px !important; bottom: auto !important; right: auto !important; width: fit-content !important; transform: skewX(-14deg) !important;
}
#vx-garage[data-screen] #vx-showroom [data-name]::after { display: none !important; }
#vx-garage[data-screen] #vx-showroom [data-info] { left: 28px !important; top: 156px !important; bottom: auto !important; }
#vx-current-map {
  background: rgba(0,0,0,.78) !important; color: #fff !important; padding: 10px 16px !important; border: 2px solid #fff !important;
  transform: skewX(-14deg) !important; font: italic 800 12px/1.3 "Arial Narrow", "Segoe UI", sans-serif !important;
}
#vx-garage[data-screen] #vx-weather, #vx-garage[data-screen] #vx-free {
  background: rgba(0,0,0,.82) !important; color: #fff !important; border: 0 !important; border-radius: 0 !important;
  border-left: 4px solid #ff2a2a !important; transform: skewX(-12deg) !important;
  font-style: italic !important; font-weight: 800 !important;
}
/* VX_GROUP_BOX */
#vx-garage[data-screen] #vx-showroom::before {
  content: "" !important; position: absolute !important; z-index: 4 !important; pointer-events: none !important;
  left: 14px !important; top: 66px !important; width: 430px !important; height: 220px !important;
  background: rgba(0,0,0,.5) !important; border: 2px solid rgba(255,255,255,.8) !important; box-sizing: border-box !important;
}
#vx-garage[data-screen] #vx-showroom [data-name],
#vx-garage[data-screen] #vx-showroom [data-info] { position: absolute !important; z-index: 5 !important; }
/* VX_NIGHT_GARAGE */
#vx-garage[data-screen] #vx-showroom::before {
  content: "" !important; position: absolute !important; z-index: 4 !important; pointer-events: none !important;
  left: 22px !important; top: 72px !important; width: 328px !important; height: 196px !important;
  background: rgba(8,8,12,.92) !important; border: 1px solid rgba(255,26,42,.8) !important; border-left: 4px solid #ff1a2a !important;
  border-radius: 4px !important; box-shadow: 0 12px 28px rgba(0,0,0,.35) !important; transform: none !important; box-sizing: border-box !important;
}
#vx-garage[data-screen] #vx-showroom [data-name] {
  left: 40px !important; top: 88px !important; right: auto !important; bottom: auto !important; width: auto !important;
  margin: 0 !important; padding: 0 !important; background: none !important; border: 0 !important; border-radius: 0 !important;
  transform: none !important; color: #fff !important; text-align: left !important;
  font: italic 800 24px/1.1 "Segoe UI", sans-serif !important; letter-spacing: .04em !important; text-transform: uppercase !important;
  z-index: 5 !important;
}
#vx-garage[data-screen] #vx-showroom [data-info] {
  left: 40px !important; top: 132px !important; bottom: auto !important; width: 286px !important;
  margin: 0 !important; padding: 0 !important; background: none !important; border: 0 !important; z-index: 5 !important;
}
#vx-garage[data-screen] #vx-showroom [data-stat] {
  display: flex !important; justify-content: space-between !important; align-items: center !important; gap: 18px !important;
  width: 100% !important; margin: 0 !important; padding: 8px 0 !important; background: none !important; border: 0 !important;
  border-bottom: 1px solid rgba(255,255,255,.1) !important; border-radius: 0 !important; transform: none !important;
  color: #d7d7dc !important; font: 700 12px/1.2 "Segoe UI", sans-serif !important; letter-spacing: .08em !important;
  text-transform: uppercase !important; box-shadow: none !important;
}
#vx-garage[data-screen] #vx-showroom [data-stat] span {
  display: inline !important; transform: none !important; background: none !important; color: #d7d7dc !important;
}
#vx-garage[data-screen] #vx-showroom [data-stat] :is(b, strong, em) {
  margin-left: auto !important; color: #ff4458 !important; font-weight: 800 !important; transform: none !important;
}
#vx-garage[data-screen] #vx-free {
  background: #ff1a2a !important; color: #fff !important; border: 0 !important; border-radius: 4px !important;
  transform: none !important; box-shadow: 0 0 16px rgba(255,26,42,.4) !important;
  font: italic 800 14px/1 "Segoe UI", sans-serif !important;
}
#vx-garage[data-screen] #vx-weather {
  background: #14161c !important; color: #fff !important; border: 1px solid rgba(255,255,255,.1) !important;
  border-radius: 4px !important; transform: none !important; box-shadow: none !important;
  font: italic 800 14px/1 "Segoe UI", sans-serif !important;
}

#vx-current-map {
  background: rgba(8,8,12,.92) !important; color: #fff !important; border: 1px solid rgba(255,26,42,.85) !important;
  border-radius: 4px !important; transform: none !important; box-shadow: none !important; padding: 10px 14px !important;
}
/* VX_CARD_FIT */
#vx-garage[data-screen] #vx-showroom::before {
  width: 470px !important; height: 200px !important;
}
#vx-garage[data-screen] #vx-showroom [data-name] {
  max-width: 430px !important; width: 430px !important; box-sizing: border-box !important;
  overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important;
}
#vx-garage[data-screen] #vx-showroom [data-info] { width: 430px !important; box-sizing: border-box !important; }
/* VX_CARD_OFF */
#vx-garage[data-screen] #vx-showroom::before { display: none !important; content: none !important; }
/* VX_CARD_SOFT */
#vx-garage[data-screen] #vx-showroom::before {
  display: block !important; content: "" !important; position: absolute !important; z-index: 4 !important;
  pointer-events: none !important; left: 24px !important; top: 78px !important; width: 448px !important; height: 152px !important;
  background: rgba(0,0,0,.4) !important; border: 1px solid rgba(255,255,255,.1) !important; border-left: 1px solid rgba(255,255,255,.1) !important;
  border-radius: 4px !important; box-shadow: none !important; transform: none !important; box-sizing: border-box !important;
}
/* VX_HIDE_STATUS */
#vx-garage[data-screen] #vx-showroom [data-status] { display: none !important; }
/* VX_STAT_GAP */
#vx-garage[data-screen] #vx-showroom [data-stat] :is(b, strong, em),
#vx-garage[data-screen] #vx-showroom [data-stat] span + span {
  margin-left: 0.45em !important;
}
/* VX_CARD_TIGHT */
#vx-garage[data-screen] #vx-showroom::before { width: 336px !important; }
#vx-garage[data-screen] #vx-showroom [data-name] {
  width: fit-content !important; max-width: 300px !important;
}
/* VX_CARD_NAME */
#vx-garage[data-screen] #vx-showroom::before { width: 430px !important; }
#vx-garage[data-screen] #vx-showroom [data-name] {
  width: auto !important; max-width: none !important; overflow: visible !important; text-overflow: clip !important;
}
/* VX_CARD_DYNAMIC */
#vx-garage[data-screen] #vx-showroom::before { width: var(--vx-card-w, 280px) !important; }
#vx-garage[data-screen] #vx-showroom [data-name] {
  width: max-content !important; max-width: none !important; overflow: visible !important; text-overflow: clip !important; white-space: nowrap !important;
}
#vx-garage[data-screen] #vx-showroom [data-info],
#vx-garage[data-screen] #vx-showroom [data-spec],
#vx-garage[data-screen] #vx-showroom [data-stat] { width: max-content !important; max-width: none !important; }
/* VX_LOGO_X */
#vx-garage[data-screen] .vx-brand span {
  color: #ff1a2a !important;
  text-shadow: 0 0 8px rgba(255,26,42,.95), 0 0 18px rgba(255,26,42,.55) !important;
}
`;
        document.head.append(s);
        const m = document.createElement("style");
        m.id = "vx-garage-mobile";
        m.textContent = `
@media (max-width: 900px), (any-pointer: coarse) {
:root { --vx-accent: #ff2b3d; --vx-surface: rgba(8,8,12,.94); --vx-line: rgba(255,255,255,.12); --vx-muted: #8f9aa8; --vx-radius: 12px; }
#vx-garage[data-screen] #vx-showroom::before { display: none !important; content: none !important; }

/* Car stats: solid black box on the left, only the corners rounded */
#vx-garage[data-screen] #vx-showroom [data-info] { display: block !important; left: 16px !important; right: auto !important; top: 70px !important; bottom: auto !important; transform: none !important; width: 168px !important; box-sizing: border-box !important; margin: 0 !important; padding: 8px 10px !important; background: var(--vx-surface) !important; border: 1px solid var(--vx-line) !important; border-radius: 4px !important; box-shadow: 0 12px 32px rgba(0,0,0,.45) !important; text-align: left !important; }
#vx-garage[data-screen] #vx-showroom [data-spec] { display: block !important; white-space: normal !important; }
#vx-garage[data-screen] #vx-showroom [data-stat] { display: block !important; width: 100% !important; margin: 0 0 7px !important; padding: 0 !important; background: none !important; border: 0 !important; transform: none !important; box-shadow: none !important; }
#vx-garage[data-screen] #vx-showroom [data-stat]::before { content: none !important; }
#vx-garage[data-screen] #vx-showroom [data-stat] span { display: flex !important; justify-content: space-between !important; align-items: baseline !important; gap: 10px !important; font: 600 8px/1 "Segoe UI", Arial, sans-serif !important; letter-spacing: .08em !important; text-transform: uppercase !important; color: var(--vx-muted) !important; background: none !important; transform: none !important; }
#vx-garage[data-screen] #vx-showroom [data-stat] strong { display: inline !important; margin: 0 !important; font: 700 11px/1 "Segoe UI", Arial, sans-serif !important; letter-spacing: 0 !important; color: #fff !important; }
#vx-garage[data-screen] #vx-showroom [data-stat] i { display: block !important; height: 3px !important; margin: 6px 0 0 !important; background: rgba(255,255,255,.10) !important; border-radius: 3px !important; overflow: hidden !important; }
#vx-garage[data-screen] #vx-showroom [data-stat] i b { display: block !important; height: 100% !important; background: var(--vx-accent) !important; border-radius: 3px !important; }

/* Car name with the arrows on either side: << CAR NAME >> */
#vx-garage[data-screen] #vx-showroom [data-name] { display: flex !important; align-items: center !important; justify-content: center !important; left: 50% !important; right: auto !important; top: auto !important; bottom: 16px !important; height: 48px !important; line-height: 48px !important; transform: translateX(-50%) !important; width: 204px !important; max-width: 204px !important; margin: 0 !important; padding: 0 !important; background: none !important; background-color: transparent !important; backdrop-filter: none !important; -webkit-backdrop-filter: none !important; box-shadow: none !important; filter: none !important; border: 0 !important; color: #fff !important; font: 800 15px/48px "Segoe UI", Arial, sans-serif !important; letter-spacing: .03em !important; text-transform: uppercase !important; text-align: center !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }
#vx-garage[data-screen] #vx-showroom [data-name]::before, #vx-garage[data-screen] #vx-showroom [data-name]::after { content: none !important; display: none !important; }
#vx-garage[data-screen] #vx-showroom [data-prev], #vx-garage[data-screen] #vx-showroom [data-next] { background: none !important; border: 0 !important; box-shadow: none !important; outline: none !important; }
#vx-garage[data-screen] #vx-showroom [data-prev]::before, #vx-garage[data-screen] #vx-showroom [data-prev]::after, #vx-garage[data-screen] #vx-showroom [data-next]::before, #vx-garage[data-screen] #vx-showroom [data-next]::after { content: none !important; display: none !important; }
#vx-garage[data-screen] #vx-showroom [data-prev] span, #vx-garage[data-screen] #vx-showroom [data-next] span { background: #ff1a2a !important; background-image: none !important; box-shadow: 0 0 12px #ff1a2a, 0 0 26px rgba(255,26,42,.75) !important; filter: drop-shadow(0 0 4px #ff1a2a) drop-shadow(0 0 10px #ff1a2a) drop-shadow(0 0 18px rgba(255,26,42,.9)) !important; }
#vx-garage[data-screen] #vx-showroom [data-prev] svg, #vx-garage[data-screen] #vx-showroom [data-next] svg { fill: #ff1a2a !important; stroke: #ff1a2a !important; filter: drop-shadow(0 0 8px #ff1a2a) !important; }
#vx-garage[data-screen] #vx-showroom [data-prev] { left: calc(50% - 160px) !important; right: auto !important; top: auto !important; bottom: 16px !important; width: 48px !important; height: 48px !important; display: flex !important; align-items: center !important; justify-content: center !important; transform: none !important; }
#vx-garage[data-screen] #vx-showroom [data-next] { left: calc(50% + 112px) !important; right: auto !important; top: auto !important; bottom: 16px !important; width: 48px !important; height: 48px !important; display: flex !important; align-items: center !important; justify-content: center !important; transform: none !important; }

/* Bottom bar: map and FREE DRIVE */
#vx-current-map { left: 16px !important; bottom: 16px !important; right: auto !important; top: auto !important; height: 48px !important; box-sizing: border-box !important; padding: 0 14px !important; display: flex !important; flex-direction: column !important; justify-content: center !important; border: 1px solid var(--vx-line) !important; border-radius: 4px !important; background: var(--vx-surface) !important; box-shadow: none !important; transform: none !important; font: 700 13px/1 "Segoe UI", Arial, sans-serif !important; letter-spacing: .04em !important; }
#vx-current-map:before { margin: 0 0 4px !important; font: 700 8px/1 "Segoe UI", Arial, sans-serif !important; letter-spacing: .18em !important; color: var(--vx-accent) !important; }
#vx-garage[data-screen] #vx-free { right: 16px !important; bottom: 16px !important; top: auto !important; height: 48px !important; min-width: 148px !important; padding: 0 22px !important; box-sizing: border-box !important; transform: none !important; border: 0 !important; border-radius: 4px !important; background: var(--vx-accent) !important; box-shadow: none !important; font: 800 13px/1 "Segoe UI", Arial, sans-serif !important; letter-spacing: .1em !important; text-transform: uppercase !important; }
}

/* Desktop: arrows mirrored on both edges, same height, clear of the car */
#vx-garage[data-screen] #vx-showroom [data-prev] { left: 20% !important; right: auto !important; top: 46% !important; bottom: auto !important; transform: translateY(-50%) !important; }
#vx-garage[data-screen] #vx-showroom [data-next] { right: 20% !important; left: auto !important; top: 46% !important; bottom: auto !important; transform: translateY(-50%) !important; }
/* Neon red arrows (desktop and mobile): no frame, solid red with glow */
#vx-garage[data-screen] #vx-showroom [data-prev]::before, #vx-garage[data-screen] #vx-showroom [data-prev]::after, #vx-garage[data-screen] #vx-showroom [data-next]::before, #vx-garage[data-screen] #vx-showroom [data-next]::after { content: none !important; display: none !important; }
#vx-garage[data-screen] #vx-showroom [data-prev], #vx-garage[data-screen] #vx-showroom [data-next] { background: none !important; border: 0 !important; box-shadow: none !important; outline: none !important; }
#vx-garage[data-screen] #vx-showroom [data-prev] span, #vx-garage[data-screen] #vx-showroom [data-next] span { background: #ff1a2a !important; background-image: none !important; box-shadow: 0 0 12px #ff1a2a, 0 0 26px rgba(255,26,42,.75) !important; filter: drop-shadow(0 0 4px #ff1a2a) drop-shadow(0 0 10px #ff1a2a) drop-shadow(0 0 18px rgba(255,26,42,.9)) !important; }
#vx-garage[data-screen] #vx-showroom [data-prev] svg, #vx-garage[data-screen] #vx-showroom [data-next] svg { fill: #ff1a2a !important; stroke: #ff1a2a !important; filter: drop-shadow(0 0 8px #ff1a2a) !important; }

/* Desktop only: arrows symmetric at the screen edges, level with the middle, clear of the car */
@media (min-width: 901px) and (pointer: fine) {
#vx-garage[data-screen] #vx-showroom [data-prev] { left: 3% !important; right: auto !important; top: 50% !important; bottom: auto !important; transform: translateY(-50%) !important; }
#vx-garage[data-screen] #vx-showroom [data-next] { right: 3% !important; left: auto !important; top: 50% !important; bottom: auto !important; transform: translateY(-50%) !important; }
}

/* Desktop: arrows equal distance from car centre, clear of the car body */
@media (min-width: 901px) and (pointer: fine) {
#vx-garage[data-screen] #vx-showroom [data-prev] { left: calc(50% - 582px) !important; right: auto !important; top: 49% !important; width: 64px !important; transform: translateY(-50%) !important; }
#vx-garage[data-screen] #vx-showroom [data-next] { left: calc(50% + 518px) !important; right: auto !important; top: 49% !important; width: 64px !important; transform: translateY(-50%) !important; }
}
`;
        document.head.append(m);



    (function vxFitCard() {
      const start = () => {
        const root = document.querySelector("#vx-showroom");
        if (!root) { requestAnimationFrame(start); return; }
        if (root.dataset.fitCard) return;
        root.dataset.fitCard = "1";
        const fit = () => {
          const base = root.getBoundingClientRect();
          let right = 0;
          root.querySelectorAll("[data-name], [data-info]").forEach((el) => {
            const r = el.getBoundingClientRect();
            if (r.width > 2) right = Math.max(right, r.right);
          });
          if (!right) return;
          const width = Math.ceil(right - base.left - 24 + 18);
          root.style.setProperty("--vx-card-w", Math.max(160, width) + "px");
        };
        new MutationObserver(fit).observe(root, { subtree: true, childList: true, characterData: true });
        fit();
        setTimeout(fit, 80);
        setTimeout(fit, 400);
      };
      start();
    })();



    }
    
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
        '#vx-garage #vx-graphics-menu{position:absolute;z-index:50;top:calc(100% + 8px);right:0;min-width:190px;padding:10px;background:#11161df2;border:1px solid #ffffff30;box-shadow:0 12px 36px #0009}',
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
    function closeGraphicsMenu() {
        $("vx-graphics-menu").hidden = true;
        $("vx-graphics-button").setAttribute("aria-expanded", "false");
    }
    function render() {
        panel.querySelector(".vx-brand small").textContent = MAPS[selectedMap];
        $("vx-current-map").textContent = MAPS[selectedMap];
        $("vx-weather").textContent = "WEATHER: " + WEATHER_NAMES[selectedWeather];
        for (const button of weatherDialog.querySelectorAll("[data-weather]")) {
            const active = button.dataset.weather === selectedWeather;
            button.classList.toggle("active", active);
            button.setAttribute("aria-pressed", String(active));
            button.disabled = panel.hidden;
        }
        showroom.setState({ selected: selectedCar, locked: false, visible: !panel.hidden });
    }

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
        if (!event.target.closest("#vx-graphics-control")) closeGraphicsMenu();
    });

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
    window.addEventListener("vx:world-disposed", () => {
        worldLoaded = false;
        worldLoading = false;
        window.__vxBootedMap = null;
    });

    render();
    window.dispatchEvent(new Event("vx:garage-ready"));
    let pending;
    try { pending = JSON.parse(sessionStorage.getItem("vx-pending-free-drive") || "null"); }
    catch { pending = null; }
    if (pending && pending.map === readMap()) showLoading(pending.car);
    return { panel, get selectedMap() { return selectedMap; } };
}
