import "../styles/garage.css";
import { installShowroom } from "./showroom.js";

const MAPS = Object.freeze({
    chamonix: "CHAMONIX ALPS",
    "pacific-rush": "PACIFIC RUSH",
});

export function installGarage() {
    const panel = document.createElement("main");
    panel.id = "vx-garage";
    panel.dataset.screen = "garage";
    panel.innerHTML = `
        <header>
            <strong class="vx-brand">VELOCITY<span>X</span></strong>
            <span id="vx-garage-status" aria-live="polite">SINGLE PLAYER</span>
        </header>
        <div id="vx-showroom"></div>
        <section id="vx-garage-console" aria-label="Race setup">
            <label>WORLD
                <select id="vx-map-select">
                    <option value="chamonix">CHAMONIX ALPS</option>
                    <option value="pacific-rush">PACIFIC RUSH</option>
                </select>
            </label>
            <label>MODE
                <select id="vx-mode-select"><option value="free">FREE DRIVE</option><option value="race">GRAND CIRCUIT</option></select>
            </label>
            <label>ENVIRONMENT
                <select id="vx-weather-select">
                    <option value="day">DAY</option>
                    <option value="evening">EVENING</option>
                    <option value="night">NIGHT</option>
                    <option value="snow">SNOW</option>
                </select>
            </label>
            <button id="vx-free" type="button" disabled>START FREE DRIVE</button>
        </section>`;
    document.body.append(panel);

    const $ = (id) => panel.querySelector("#" + id);
    const selectedMap = () => {
        const stored = sessionStorage.getItem("vx-selected-map");
        const query = new URLSearchParams(location.search).get("vxMap");
        return MAPS[stored] ? stored : MAPS[query] ? query : "chamonix";
    };
    let selectedCar = null;
    let worldReady = false;
    let starting = false;
    let pendingStart = false;
    let weather = localStorage.getItem("vx-weather") || "day";

    $("vx-map-select").value = selectedMap();
    $("vx-weather-select").value = ["day", "evening", "night", "snow"].includes(weather) ? weather : "day";
    weather = $("vx-weather-select").value;

    const showroom = installShowroom($("vx-showroom"), (car) => {
        selectedCar = car;
        $("vx-free").disabled = !selectedCar || starting;
        window.dispatchEvent(new CustomEvent("vx:garage-vehicle-selected", { detail: { car } }));
    });

    function setVisible(visible) {
        panel.hidden = !visible;
        document.body.classList.toggle("vx-garage-active", visible);
        showroom.setState({ selected: selectedCar, locked: starting, visible });
    }

    function beginDrive() {
        if (!selectedCar || starting) return;
        starting = true;
        $("vx-free").disabled = true;
        $("vx-free").textContent = "PREPARING WORLD...";
        $("vx-garage-status").textContent = "LOADING";
        if (worldReady) {
            launchSelectedDrive();
        } else {
            pendingStart = true;
            window.dispatchEvent(new CustomEvent("vx:load-world", {
                detail: { mode: "free", map: selectedMap() },
            }));
        }
    }

    function launchSelectedDrive() {
        if (!pendingStart && !starting) return;
        pendingStart = false;
        const done = (ok) => {
            starting = false;
            $("vx-free").disabled = !selectedCar;
            $("vx-free").textContent = "START FREE DRIVE";
            $("vx-garage-status").textContent = ok ? "SINGLE PLAYER" : "READY";
            if (ok) setVisible(false);
        };
        window.dispatchEvent(new CustomEvent("vx:free-drive", {
            detail: { car: selectedCar, weather, mode: $("vx-mode-select").value, done },
        }));
    }

    $("vx-free").addEventListener("click", beginDrive);
    $("vx-weather-select").addEventListener("change", (event) => {
        weather = event.target.value;
        localStorage.setItem("vx-weather", weather);
    });
    $("vx-map-select").addEventListener("change", (event) => {
        const map = event.target.value;
        if (!MAPS[map]) return;
        sessionStorage.setItem("vx-selected-map", map);
        const target = new URL(location.href);
        if (map === "pacific-rush") target.searchParams.set("vxMap", map);
        else target.searchParams.delete("vxMap");
        if (target.href !== location.href) {
            sessionStorage.setItem("vx-map-switch-reload", "1");
            location.assign(target.href);
        }
    });

    window.addEventListener("vx:world-ready", () => {
        worldReady = true;
        if (pendingStart) launchSelectedDrive();
    }, { once: true });
    window.addEventListener("vx:world-load-error", () => {
        pendingStart = false;
        starting = false;
        $("vx-free").disabled = !selectedCar;
        $("vx-free").textContent = "START FREE DRIVE";
        $("vx-garage-status").textContent = "WORLD LOAD FAILED";
    });
    window.addEventListener("vx:return-garage", () => {
        setVisible(true);
    });
    window.addEventListener("vx:garage-open", () => setVisible(true));

    setVisible(true);
    window.dispatchEvent(new Event("vx:garage-ready"));
}
