export function createWeatherDialog(panel) {
    if (!panel) {
        throw new Error("VelocityX weather dialog requires a Garage panel.");
    }

    const weatherDialog = document.createElement("dialog");

    weatherDialog.id = "vx-weather-dialog";
    weatherDialog.setAttribute("aria-labelledby", "vx-weather-title");

    weatherDialog.innerHTML = `
        <div class="vx-weather-heading">
            <small id="vx-weather-location">VELOCITYX / DRIVING ENVIRONMENT</small>
            <h2 id="vx-weather-title">WEATHER CONDITIONS</h2>
            <p>Choose the atmosphere for your next drive.</p>
        </div>

        <div class="vx-weather-grid">
            <button type="button" data-weather="day">
                <span class="vx-weather-symbol" aria-hidden="true">&#9728;</span>
                <span class="vx-weather-copy"><strong>DAY</strong><small>Bright clear skies</small></span>
                <span class="vx-weather-selected" aria-hidden="true">SELECTED</span>
            </button>

            <button type="button" data-weather="night">
                <span class="vx-weather-symbol" aria-hidden="true">&#9789;</span>
                <span class="vx-weather-copy"><strong>NIGHT</strong><small>Midnight atmosphere</small></span>
                <span class="vx-weather-selected" aria-hidden="true">SELECTED</span>
            </button>

            <button type="button" data-weather="evening">
                <span class="vx-weather-symbol" aria-hidden="true">&#9788;</span>
                <span class="vx-weather-copy"><strong>EVENING</strong><small>Warm golden sunset</small></span>
                <span class="vx-weather-selected" aria-hidden="true">SELECTED</span>
            </button>

            <button type="button" data-weather="snow">
                <span class="vx-weather-symbol" aria-hidden="true">&#10052;</span>
                <span class="vx-weather-copy"><strong>SNOW</strong><small>Snow-covered conditions</small></span>
                <span class="vx-weather-selected" aria-hidden="true">SELECTED</span>
            </button>
        </div>

        <p class="vx-weather-note">
            Your selection will be applied when Free Drive starts.
        </p>

        <button type="button" data-weather-close>
            BACK
        </button>
    `;

    panel.appendChild(weatherDialog);

    const weatherStyle = document.createElement("style");

    weatherStyle.textContent = `
        #vx-weather-dialog{width:min(620px,92vw);max-height:min(88dvh,760px);overflow:auto;box-sizing:border-box;padding:clamp(20px,3.5vw,34px);background:radial-gradient(ellipse at 90% 0%,#593044 0%,transparent 42%),linear-gradient(145deg,#211725 0%,#100e19 72%);border:1px solid #a94a68;border-top:3px solid #ff5275;border-radius:10px;color:#fff5f6;font:14px Orbitron Variable,sans-serif;box-shadow:0 28px 100px #000c}
        #vx-weather-dialog::backdrop{background:#080610d9;backdrop-filter:blur(9px)}
        .vx-weather-heading{margin-bottom:22px}
        .vx-weather-heading small{color:#ff91ab;letter-spacing:.18em;font-size:9px;font-weight:700}
        #vx-weather-dialog h2{font-size:clamp(22px,4vw,34px);letter-spacing:.02em;margin:10px 0 6px}
        .vx-weather-heading p,.vx-weather-note{font-size:11px;line-height:1.6;color:#c9b9c6}
        .vx-weather-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:18px 0}
        #vx-weather-dialog [data-weather]{position:relative;display:grid;grid-template-columns:56px minmax(0,1fr);grid-template-rows:auto auto;align-items:center;justify-items:start;gap:4px 13px;min-width:0;min-height:112px;padding:17px;background:linear-gradient(135deg,#292431,#1b1925);border:1px solid #ffffff22;border-radius:7px;color:#fff;text-align:left;cursor:pointer;transition:border-color .18s ease,background .18s ease,transform .18s ease,box-shadow .18s ease}
        #vx-weather-dialog [data-weather]:hover{transform:translateY(-2px);border-color:#ff7895;background:linear-gradient(135deg,#382432,#211b2a)}
        #vx-weather-dialog [data-weather]:focus-visible,#vx-weather-dialog [data-weather-close]:focus-visible{outline:2px solid #ff7895;outline-offset:3px}
        #vx-weather-dialog [data-weather].active{border-color:#ff5275;background:linear-gradient(135deg,#51263b,#2b1d2e);box-shadow:inset 0 0 0 1px #ff527544,0 8px 24px #ff31551a}
        .vx-weather-symbol{grid-column:1;grid-row:1/3;display:grid;place-items:center;width:54px;height:54px;border-radius:7px;background:#ffd07418;font:32px/1 Arial,sans-serif;color:#ffd074}
        [data-weather="night"] .vx-weather-symbol{background:#a9baff18;color:#a9baff}
        [data-weather="evening"] .vx-weather-symbol{background:#ff935a18;color:#ff935a}
        [data-weather="snow"] .vx-weather-symbol{background:#c4eaff18;color:#c4eaff}
        .vx-weather-copy{display:grid;gap:6px;align-self:end}
        #vx-weather-dialog [data-weather] strong{font-size:13px;letter-spacing:.08em}
        #vx-weather-dialog [data-weather] small{font:10px/1.4 Arial,sans-serif;color:#c9b9c6}
        .vx-weather-selected{display:none;align-self:start;color:#ff91ab;font-size:8px;font-weight:800;letter-spacing:.12em}
        #vx-weather-dialog [data-weather].active .vx-weather-selected{display:block}
        .vx-weather-note{margin:16px 0 12px}
        #vx-weather-dialog [data-weather-close]{width:100%;min-height:42px;border:1px solid #ffffff30;border-radius:4px;background:#24212d;color:#fff;font:700 10px Orbitron Variable,sans-serif;letter-spacing:.12em;cursor:pointer}
        #vx-weather-dialog [data-weather-close]:hover{border-color:#ff5275;background:#342331}
        #vx-garage #vx-weather{white-space:nowrap;font-size:11px}
        @media(max-width:520px){#vx-weather-dialog{width:94vw;padding:18px;border-radius:7px}.vx-weather-grid{gap:8px}#vx-weather-dialog [data-weather]{grid-template-columns:38px minmax(0,1fr);min-height:100px;padding:11px;gap:4px 9px}.vx-weather-symbol{width:38px;height:38px;font-size:25px}#vx-weather-dialog [data-weather] strong{font-size:11px}#vx-weather-dialog [data-weather] small{font-size:9px}}
        @media(max-width:360px){.vx-weather-grid{grid-template-columns:1fr}#vx-weather-dialog [data-weather]{min-height:76px}}
        @media(any-pointer:coarse) and (orientation:landscape){#vx-weather-dialog{width:min(700px,92vw);max-height:90dvh;padding:14px 18px}.vx-weather-heading{margin-bottom:10px}.vx-weather-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:10px 0}.vx-weather-grid [data-weather]{grid-template-columns:1fr;grid-template-rows:auto auto auto;justify-items:center;text-align:center;min-height:112px;padding:10px 5px;gap:7px}.vx-weather-symbol{grid-column:1;grid-row:1;width:38px;height:38px;font-size:24px}.vx-weather-copy{justify-items:center}.vx-weather-selected{align-self:center}}
    `;

    document.head.appendChild(weatherStyle);

    return weatherDialog;
}
