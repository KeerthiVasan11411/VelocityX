export function createWeatherDialog(panel) {
    if (!panel) {
        throw new Error("VelocityX weather dialog requires a Garage panel.");
    }

    const weatherDialog = document.createElement("dialog");
    weatherDialog.id = "vx-weather-dialog";
    weatherDialog.setAttribute("aria-labelledby", "vx-weather-title");

    weatherDialog.innerHTML = `
        <div class="vx-weather-heading">
            <span class="vx-weather-eyebrow">DRIVING ENVIRONMENT</span>
            <h2 id="vx-weather-title">Weather</h2>
            <p>Select conditions for your next drive.</p>
        </div>

        <div class="vx-weather-grid">
            <button type="button" data-weather="day">
                <span class="vx-weather-copy"><strong>Day</strong><small>Clear skies</small></span>
                <span class="vx-weather-selected" aria-hidden="true">Selected</span>
            </button>
            <button type="button" data-weather="night">
                <span class="vx-weather-copy"><strong>Night</strong><small>After dark</small></span>
                <span class="vx-weather-selected" aria-hidden="true">Selected</span>
            </button>
            <button type="button" data-weather="evening">
                <span class="vx-weather-copy"><strong>Evening</strong><small>Golden hour</small></span>
                <span class="vx-weather-selected" aria-hidden="true">Selected</span>
            </button>
            <button type="button" data-weather="snow">
                <span class="vx-weather-copy"><strong>Snow</strong><small>Snowfall</small></span>
                <span class="vx-weather-selected" aria-hidden="true">Selected</span>
            </button>
        </div>

        <p class="vx-weather-note">Your selection will be applied when Free Drive starts.</p>
        <button type="button" data-weather-close>Back</button>
    `;

    panel.appendChild(weatherDialog);

    const weatherStyle = document.createElement("style");
    weatherStyle.textContent = `
        /* Override the garage-wide bold typography only inside this dialog. */
        #vx-weather-dialog, #vx-weather-dialog * { font-weight: 400 !important; }
        #vx-weather-dialog h2, #vx-weather-dialog [data-weather] strong { font-weight: 500 !important; }
        #vx-weather-dialog .vx-weather-eyebrow { font-weight: 500 !important; }
        #vx-weather-dialog {
            width: min(520px, 92vw);
            max-height: min(86dvh, 640px);
            overflow: auto;
            box-sizing: border-box;
            padding: clamp(22px, 4vw, 34px);
            color: #eceef1;
            background: #15181d;
            border: 1px solid #343a42;
            border-radius: 8px;
            font: 400 14px/1.5 "Barlow Condensed", sans-serif;
            box-shadow: 0 24px 80px #000a;
        }
        #vx-weather-dialog::backdrop {
            background: #080a0dcc;
            backdrop-filter: blur(5px);
        }
        .vx-weather-heading { margin-bottom: 24px; }
        .vx-weather-eyebrow {
            color: #929ba5;
            font: 500 10px/1.4 "Barlow Condensed", sans-serif;
            letter-spacing: .16em;
            text-transform: uppercase;
        }
        #vx-weather-dialog h2 {
            margin: 8px 0 3px;
            color: #f5f6f7;
            font: 500 clamp(25px, 4vw, 32px)/1.15 "Barlow Condensed", sans-serif;
            letter-spacing: .01em;
        }
        .vx-weather-heading p,
        .vx-weather-note {
            margin: 0;
            color: #9da5ae;
            font: 400 13px/1.5 "Barlow Condensed", sans-serif;
        }
        .vx-weather-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 9px;
            margin: 22px 0 18px;
        }
        #vx-weather-dialog [data-weather] {
            min-width: 0;
            min-height: 82px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 15px 16px;
            color: #e9edf0;
            text-align: left;
            background: #1c2127;
            border: 1px solid #343b43;
            border-radius: 5px;
            cursor: pointer;
            transition: background .16s ease, border-color .16s ease;
        }
        #vx-weather-dialog [data-weather]:hover {
            background: #232a31;
            border-color: #69737e;
        }
        #vx-weather-dialog [data-weather].active {
            background: #202a30;
            border-color: #9aa8b2;
            box-shadow: inset 2px 0 #c4cdd4;
        }
        #vx-weather-dialog [data-weather]:focus-visible,
        #vx-weather-dialog [data-weather-close]:focus-visible {
            outline: 2px solid #c4cdd4;
            outline-offset: 3px;
        }
        .vx-weather-copy { display: grid; gap: 3px; }
        #vx-weather-dialog [data-weather] strong {
            color: #f1f3f5;
            font: 500 16px/1.2 "Barlow Condensed", sans-serif;
            letter-spacing: .015em;
        }
        #vx-weather-dialog [data-weather] small {
            color: #929ca6;
            font: 400 12px/1.3 "Barlow Condensed", sans-serif;
        }
        .vx-weather-selected {
            display: none;
            color: #c4cdd4;
            font: 400 11px/1 "Barlow Condensed", sans-serif;
            white-space: nowrap;
        }
        #vx-weather-dialog [data-weather].active .vx-weather-selected {
            display: inline;
        }
        .vx-weather-note { margin: 0 0 18px; }
        #vx-weather-dialog [data-weather-close] {
            min-width: 88px;
            min-height: 36px;
            padding: 7px 16px;
            color: #dce1e5;
            background: transparent;
            border: 1px solid #424a53;
            border-radius: 4px;
            font: 400 13px "Barlow Condensed", sans-serif;
            cursor: pointer;
        }
        #vx-weather-dialog [data-weather-close]:hover {
            background: #242a31;
            border-color: #78838d;
        }
        #vx-garage #vx-weather { white-space: nowrap; }
        @media (max-width: 420px) {
            #vx-weather-dialog { width: 94vw; padding: 20px; }
            .vx-weather-grid { gap: 7px; }
            #vx-weather-dialog [data-weather] { min-height: 76px; padding: 12px; }
            .vx-weather-selected { font-size: 10px; }
        }
        @media (max-width: 340px) {
            .vx-weather-grid { grid-template-columns: 1fr; }
        }
        @media (any-pointer: coarse) and (orientation: landscape) {
            #vx-weather-dialog { width: min(660px, 92vw); padding: 18px 22px; }
            .vx-weather-heading { margin-bottom: 12px; }
            .vx-weather-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 14px 0; }
            #vx-weather-dialog [data-weather] {
                min-height: 72px;
                align-items: flex-start;
                flex-direction: column;
                gap: 8px;
            }
        }
        @media (prefers-reduced-motion: reduce) {
            #vx-weather-dialog * { transition: none !important; }
        }
    `;

    document.head.appendChild(weatherStyle);
    return weatherDialog;
}
