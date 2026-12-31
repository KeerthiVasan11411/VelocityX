export function createWeatherDialog(panel) {
    if (!panel) throw new Error("VelocityX weather dialog requires a Garage panel.");

    document.getElementById("vx-weather-dialog")?.remove();
    document.getElementById("vx-weather-style")?.remove();

    const weatherDialog = document.createElement("dialog");
    weatherDialog.id = "vx-weather-dialog";
    weatherDialog.setAttribute("aria-label", "Weather");
    weatherDialog.innerHTML = `
        <div class="vx-weather-shell">
            <div class="vx-weather-top">
                <div class="vx-weather-brand">VELOCITY<em>X</em></div>
                <span class="vx-weather-kicker">WEATHER</span>
            </div>
            <div class="vx-weather-options">
                <button class="vx-weather-option" type="button" data-weather="day" aria-label="Day, clear skies">
                    <span class="vx-weather-swatch vx-swatch-day"></span>
                    <span class="vx-weather-copy"><strong>DAY</strong><small>Clear skies</small></span>
                    <span class="vx-weather-check" aria-hidden="true"></span>
                </button>
                <button class="vx-weather-option" type="button" data-weather="evening" aria-label="Evening, golden hour">
                    <span class="vx-weather-swatch vx-swatch-evening"></span>
                    <span class="vx-weather-copy"><strong>EVENING</strong><small>Golden hour</small></span>
                    <span class="vx-weather-check" aria-hidden="true"></span>
                </button>
                <button class="vx-weather-option" type="button" data-weather="night" aria-label="Night, after dark">
                    <span class="vx-weather-swatch vx-swatch-night"></span>
                    <span class="vx-weather-copy"><strong>NIGHT</strong><small>After dark</small></span>
                    <span class="vx-weather-check" aria-hidden="true"></span>
                </button>
                <button class="vx-weather-option" type="button" data-weather="snow" aria-label="Snow, winter conditions">
                    <span class="vx-weather-swatch vx-swatch-snow"></span>
                    <span class="vx-weather-copy"><strong>SNOW</strong><small>Winter conditions</small></span>
                    <span class="vx-weather-check" aria-hidden="true"></span>
                </button>
            </div>
            <div class="vx-weather-foot">
                <button class="vx-weather-back" type="button" data-weather-close>BACK</button>
            </div>
        </div>
    `;
    panel.appendChild(weatherDialog);

    const weatherStyle = document.createElement("style");
    weatherStyle.id = "vx-weather-style";
    weatherStyle.textContent = `
        #vx-weather-dialog {
            position: fixed !important; inset: 0; margin: auto; padding: 0;
            width: min(420px, calc(100vw - 32px)); height: fit-content;
            color: #fff; background: #0c0b10;
            border: 1px solid #ffffff18; border-radius: 6px;
            box-shadow: 0 28px 80px #000c; font-family: "Segoe UI", Arial, sans-serif;
        }
        #vx-weather-dialog:not([open]) { display: none; }
        #vx-weather-dialog::backdrop { background: rgb(4 4 8 / 78%); backdrop-filter: blur(10px); }
        #vx-weather-dialog * { box-sizing: border-box; position: static; }
        #vx-weather-dialog .vx-weather-shell { display: block; padding: 18px; }
        #vx-weather-dialog .vx-weather-top {
            display: flex; align-items: center; justify-content: space-between;
            height: 34px; margin: 0 0 14px; padding: 0 0 12px; border-bottom: 1px solid #ffffff14;
        }
        #vx-weather-dialog .vx-weather-brand {
            color: #fff; font: 800 15px/1 "Segoe UI", Arial, sans-serif; letter-spacing: .08em;
        }
        #vx-weather-dialog .vx-weather-brand em { color: #ff2b3d; font-style: normal; }
        #vx-weather-dialog .vx-weather-kicker {
            color: #ff2b3d; font: 800 12px/1 "Segoe UI", Arial, sans-serif; letter-spacing: .18em;
        }
        #vx-weather-dialog .vx-weather-options { display: grid; gap: 8px; }
        #vx-weather-dialog .vx-weather-option {
            display: flex; align-items: center; gap: 14px;
            width: 100%; height: 60px; margin: 0; padding: 0 14px; text-align: left; cursor: pointer;
            color: #fff; background: #141318; border: 1px solid #ffffff16; border-radius: 4px;
        }
        #vx-weather-dialog .vx-weather-option:hover { border-color: #ffffff32; }
        #vx-weather-dialog .vx-weather-option.active { border-color: #ff2b3d; background: #181014; }
        #vx-weather-dialog .vx-weather-swatch { flex: 0 0 46px; width: 46px; height: 30px; border-radius: 3px; }
        #vx-weather-dialog .vx-swatch-day { background: linear-gradient(135deg, #6eb0e8, #f0c27b); }
        #vx-weather-dialog .vx-swatch-evening { background: linear-gradient(135deg, #6a3558, #e07a45 55%, #f2c14e); }
        #vx-weather-dialog .vx-swatch-night { background: linear-gradient(135deg, #0b1020, #243056); }
        #vx-weather-dialog .vx-swatch-snow { background: linear-gradient(135deg, #e7eef4, #8aa4b8); }
        #vx-weather-dialog .vx-weather-copy { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 4px; }
        #vx-weather-dialog .vx-weather-copy strong { color: #fff; font: 800 15px/1 "Segoe UI", Arial, sans-serif; letter-spacing: .08em; }
        #vx-weather-dialog .vx-weather-copy small { color: #9a93a0; font: 600 11px/1 "Segoe UI", Arial, sans-serif; }
        #vx-weather-dialog .vx-weather-check { flex: 0 0 10px; width: 10px; height: 10px; border: 1.5px solid #ffffff30; border-radius: 50%; }
        #vx-weather-dialog .vx-weather-option.active .vx-weather-check { border-color: #ff2b3d; background: #ff2b3d; }
        #vx-weather-dialog .vx-weather-foot { display: flex; justify-content: flex-end; margin-top: 14px; }
        #vx-weather-dialog .vx-weather-back {
            width: 108px; height: 38px; cursor: pointer;
            color: #fff; background: #141318; border: 1px solid #ff2b3d; border-radius: 4px;
            font: 800 13px/1 "Segoe UI", Arial, sans-serif; letter-spacing: .12em;
        }
        #vx-weather-dialog .vx-weather-back:hover { background: #ff2b3d; color: #14080a; }
    `;
    document.head.appendChild(weatherStyle);
    return weatherDialog;
}