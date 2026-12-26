export function createWeatherDialog(panel) {
    if (!panel) {
        throw new Error("VelocityX weather dialog requires a Garage panel.");
    }

    const weatherDialog = document.createElement("dialog");
    weatherDialog.id = "vx-weather-dialog";
    weatherDialog.setAttribute("aria-labelledby", "vx-weather-title");

    const scenes = {
        day: `<svg viewBox="0 0 240 112" role="img" aria-label="Clear daytime sky">
            <defs>
                <linearGradient id="vx-day-sky" x2="0" y2="1"><stop stop-color="#547b9a"/><stop offset="1" stop-color="#c58e75"/></linearGradient>
                <linearGradient id="vx-day-sun" x2=".8" y2="1"><stop stop-color="#fff1bd"/><stop offset="1" stop-color="#f3a65e"/></linearGradient>
            </defs>
            <circle cx="174" cy="37" r="34" fill="#ffd69b" opacity=".12"/>
            <circle cx="174" cy="37" r="21" fill="url(#vx-day-sun)"/>
            <path d="M0 85 40 66l27 14 35-30 30 30 28-19 45 23v28H0Z" fill="#263344" opacity=".62"/>
            <path d="M0 94 48 78l34 13 42-20 39 17 38-14 39 15v23H0Z" fill="#182432" opacity=".78"/>
            <path d="M0 103h240" stroke="#f3b17d" stroke-opacity=".45"/>
        </svg>`,
        night: `<svg viewBox="0 0 240 112" role="img" aria-label="Moonlit night sky">
            <defs><linearGradient id="vx-night-sky" x2="0" y2="1"><stop stop-color="#1c294b"/><stop offset="1" stop-color="#59466b"/></linearGradient></defs>
            <circle cx="172" cy="35" r="31" fill="#aebde9" opacity=".12"/>
            <path d="M177 14a24 24 0 1 0 25 38 25 25 0 0 1-25-38Z" fill="#e5e9f6"/>
            <g fill="#f1e9d8"><circle cx="43" cy="26" r="1.7"/><circle cx="91" cy="16" r="1.2"/><circle cx="124" cy="44" r="1.4"/><circle cx="214" cy="17" r="1.3"/><circle cx="71" cy="52" r="1.1"/></g>
            <path d="M0 88 37 71l34 14 34-27 30 26 33-17 36 20 36-12v37H0Z" fill="#1a2135"/>
            <path d="M0 101 49 86l34 12 39-16 40 15 38-12 40 14v13H0Z" fill="#111827"/>
        </svg>`,
        evening: `<svg viewBox="0 0 240 112" role="img" aria-label="Warm sunset">
            <defs><linearGradient id="vx-evening-sky" x2="0" y2="1"><stop stop-color="#67445e"/><stop offset=".58" stop-color="#dc806c"/><stop offset="1" stop-color="#f2b47b"/></linearGradient></defs>
            <circle cx="123" cy="67" r="39" fill="#ffb27b" opacity=".16"/>
            <circle cx="123" cy="67" r="25" fill="#ffc17e"/>
            <path d="M0 75h240" stroke="#ffd2a0" stroke-opacity=".55"/>
            <path d="M0 87 34 72l34 12 36-23 29 23 35-18 36 18 36-10v38H0Z" fill="#38283e"/>
            <path d="M0 100 48 86l36 12 40-16 37 16 38-13 41 13v14H0Z" fill="#201d2b"/>
        </svg>`,
        snow: `<svg viewBox="0 0 240 112" role="img" aria-label="Snowy mountain landscape">
            <defs><linearGradient id="vx-snow-sky" x2="0" y2="1"><stop stop-color="#466579"/><stop offset="1" stop-color="#9dbbc7"/></linearGradient></defs>
            <g fill="#e5f2f3" opacity=".9"><circle cx="42" cy="25" r="1.7"/><circle cx="91" cy="17" r="1.3"/><circle cx="151" cy="30" r="1.5"/><circle cx="207" cy="19" r="1.8"/><circle cx="187" cy="51" r="1.2"/></g>
            <path d="m0 88 49-57 34 40 39-53 48 64 29-34 41 43v21H0Z" fill="#d9e9eb"/>
            <path d="m49 31 13 22-14-7-11 13-8-3Zm73-13 17 28-18-9-15 13-8-2Zm77 30 12 14-13-4-8 9-7-4Z" fill="#f7fbfa"/>
            <path d="M0 91 55 75l39 15 43-18 43 19 30-12 30 14v19H0Z" fill="#526f7d"/>
        </svg>`
    };

    weatherDialog.innerHTML = `
        <div class="vx-weather-shell">
            <header class="vx-weather-header">
                <div class="vx-weather-brand"><span class="vx-weather-brand-mark">V</span><span>VELOCITY<span>X</span></span></div>
                <span class="vx-weather-section">WORLD SETTINGS <i></i> 01 / 01</span>
            </header>
            <main class="vx-weather-main">
                <div class="vx-weather-intro">
                    <span class="vx-weather-kicker">ENVIRONMENT</span>
                    <h2 id="vx-weather-title">Choose your atmosphere</h2>
                    <p>Set the conditions for your next drive.</p>
                </div>
                <div class="vx-weather-options" role="group" aria-label="Weather conditions">
                    <button class="vx-weather-option" type="button" data-weather="day" aria-label="Day, clear skies">
                        <span class="vx-weather-scene vx-scene-day">${scenes.day}</span>
                        <span class="vx-weather-option-info"><strong>DAY</strong><small>Clear skies</small></span>
                        <span class="vx-weather-check" aria-hidden="true">✓</span>
                    </button>
                    <button class="vx-weather-option" type="button" data-weather="evening" aria-label="Evening, golden hour">
                        <span class="vx-weather-scene vx-scene-evening">${scenes.evening}</span>
                        <span class="vx-weather-option-info"><strong>EVENING</strong><small>Golden hour</small></span>
                        <span class="vx-weather-check" aria-hidden="true">✓</span>
                    </button>
                    <button class="vx-weather-option" type="button" data-weather="night" aria-label="Night, moonlit sky">
                        <span class="vx-weather-scene vx-scene-night">${scenes.night}</span>
                        <span class="vx-weather-option-info"><strong>NIGHT</strong><small>After dark</small></span>
                        <span class="vx-weather-check" aria-hidden="true">✓</span>
                    </button>
                    <button class="vx-weather-option" type="button" data-weather="snow" aria-label="Snow, winter conditions">
                        <span class="vx-weather-scene vx-scene-snow">${scenes.snow}</span>
                        <span class="vx-weather-option-info"><strong>SNOW</strong><small>Winter conditions</small></span>
                        <span class="vx-weather-check" aria-hidden="true">✓</span>
                    </button>
                </div>
            </main>
            <footer class="vx-weather-footer">
                <span class="vx-weather-note"><i></i> WEATHER PRESET</span>
                <button class="vx-weather-back" type="button" data-weather-close><span>←</span> BACK TO LOBBY</button>
            </footer>
        </div>
    `;

    panel.appendChild(weatherDialog);

    const weatherStyle = document.createElement("style");
    weatherStyle.textContent = `
        #vx-weather-dialog {
            position: fixed; inset: 0; margin: auto; padding: 0; width: min(680px, calc(100vw - 36px));
            max-width: 680px; max-height: min(620px, calc(100dvh - 36px)); overflow: auto;
            color: #f5f1f5; background: #15121c; border: 1px solid #493342; border-top: 2px solid #f04c70;
            border-radius: 8px; box-shadow: 0 30px 100px #000b; font-family: "Barlow Condensed", Arial, sans-serif;
        }
        #vx-weather-dialog:not([open]) { display: none; }
        #vx-weather-dialog::backdrop { background: rgb(5 5 10 / 82%); backdrop-filter: blur(8px); }
        #vx-weather-dialog *, #vx-weather-dialog *::before, #vx-weather-dialog *::after { box-sizing: border-box; }
        #vx-weather-dialog .vx-weather-shell { padding: 25px 28px 20px; }
        #vx-weather-dialog .vx-weather-header { display:flex; justify-content:space-between; align-items:center; gap:16px; padding-bottom:17px; border-bottom:1px solid #ffffff17; }
        #vx-weather-dialog .vx-weather-brand { display:flex; align-items:center; gap:9px; color:#f7f2f6; font-size:12px; font-weight:600; letter-spacing:.17em; }
        #vx-weather-dialog .vx-weather-brand > span:last-child > span { color:#f15a78; }
        #vx-weather-dialog .vx-weather-brand-mark { display:grid; place-items:center; width:23px; height:23px; color:#fff; background:#e84669; clip-path:polygon(18% 0,100% 0,82% 100%,0 100%); font-size:13px; font-weight:700; }
        #vx-weather-dialog .vx-weather-section { color:#8d8492; font-size:9px; letter-spacing:.16em; white-space:nowrap; }
        #vx-weather-dialog .vx-weather-section i { display:inline-block; width:16px; height:1px; margin:0 7px 3px; background:#f15a78; }
        #vx-weather-dialog .vx-weather-main { padding:27px 0 25px; }
        #vx-weather-dialog .vx-weather-kicker { color:#f36a86; font-size:10px; font-weight:600; letter-spacing:.22em; }
        #vx-weather-dialog h2 { margin:7px 0 5px; color:#fff; font-size:clamp(25px,4vw,33px); line-height:1.08; font-weight:600; letter-spacing:.01em; }
        #vx-weather-dialog .vx-weather-intro p { margin:0; color:#a69daa; font-size:13px; line-height:1.4; }
        #vx-weather-dialog .vx-weather-options { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; margin-top:22px; }
        #vx-weather-dialog .vx-weather-option {
            position:relative; display:grid; grid-template-columns:minmax(0,1fr) 24px; grid-template-rows:96px auto;
            min-width:0; padding:0 14px 13px; overflow:hidden; text-align:left; color:#f7f2f6;
            background:#211d28; border:1px solid #ffffff1c; border-radius:5px; cursor:pointer;
            appearance:none; -webkit-appearance:none; font:inherit; transition:border-color .16s ease,background .16s ease;
        }
        #vx-weather-dialog .vx-weather-option:hover { border-color:#986071; background:#29212d; }
        #vx-weather-dialog .vx-weather-option:focus-visible { outline:2px solid #ff7894; outline-offset:3px; }
        #vx-weather-dialog .vx-weather-option.active { border-color:#f05273; background:#2a202c; box-shadow:inset 0 0 0 1px #f0527333; }
        #vx-weather-dialog .vx-weather-scene { grid-column:1/-1; display:block; width:calc(100% + 28px); height:96px; margin:0 -14px; overflow:hidden; border-bottom:1px solid #ffffff15; }
        #vx-weather-dialog .vx-weather-scene svg { display:block; width:100%; height:100%; }
        #vx-weather-dialog .vx-scene-day { background:linear-gradient(120deg,#34485a,#4b3842); }
        #vx-weather-dialog .vx-scene-evening { background:linear-gradient(120deg,#463044,#70424b); }
        #vx-weather-dialog .vx-scene-night { background:linear-gradient(120deg,#202b48,#3b304d); }
        #vx-weather-dialog .vx-scene-snow { background:linear-gradient(120deg,#304957,#465966); }
        #vx-weather-dialog .vx-weather-option-info { display:grid; gap:4px; align-content:center; padding-top:12px; }
        #vx-weather-dialog .vx-weather-option-info strong { color:#fff; font-size:13px; font-weight:600; letter-spacing:.15em; }
        #vx-weather-dialog .vx-weather-option-info small { color:#a79eaa; font-size:11px; font-weight:400; letter-spacing:.02em; }
        #vx-weather-dialog .vx-weather-check { display:none; place-items:center; align-self:center; width:20px; height:20px; margin-top:12px; color:#fff; background:#e94c70; border-radius:50%; font:600 11px Arial,sans-serif; }
        #vx-weather-dialog .vx-weather-option.active .vx-weather-check { display:grid; }
        #vx-weather-dialog .vx-weather-footer { display:flex; align-items:center; justify-content:space-between; gap:16px; padding-top:16px; border-top:1px solid #ffffff17; }
        #vx-weather-dialog .vx-weather-note { color:#827987; font-size:9px; font-weight:600; letter-spacing:.16em; }
        #vx-weather-dialog .vx-weather-note i { display:inline-block; width:6px; height:6px; margin:0 7px 1px 0; background:#f05273; border-radius:50%; }
        #vx-weather-dialog .vx-weather-back { display:inline-flex; align-items:center; gap:9px; min-height:36px; padding:0 13px; color:#f6edf1; background:#a92e4d; border:1px solid #d64b6a; border-radius:3px; cursor:pointer; font:600 10px "Barlow Condensed",Arial,sans-serif; letter-spacing:.12em; }
        #vx-weather-dialog .vx-weather-back:hover { background:#c23a5b; }
        #vx-weather-dialog .vx-weather-back span { font-size:15px; line-height:1; }
        #vx-garage #vx-weather { white-space:nowrap; }
        @media(max-width:520px) {
            #vx-weather-dialog { width:calc(100vw - 24px); max-height:calc(100dvh - 24px); }
            #vx-weather-dialog .vx-weather-shell { padding:19px 17px 16px; }
            #vx-weather-dialog .vx-weather-header { padding-bottom:13px; }
            #vx-weather-dialog .vx-weather-main { padding:21px 0; }
            #vx-weather-dialog .vx-weather-options { gap:9px; margin-top:17px; }
            #vx-weather-dialog .vx-weather-option { grid-template-rows:76px auto; padding:0 10px 10px; }
            #vx-weather-dialog .vx-weather-scene { width:calc(100% + 20px); height:76px; margin:0 -10px; }
        }
        @media(max-width:360px) {
            #vx-weather-dialog .vx-weather-section { font-size:8px; letter-spacing:.08em; }
            #vx-weather-dialog .vx-weather-options { grid-template-columns:1fr; }
            #vx-weather-dialog .vx-weather-option { grid-template-rows:66px auto; }
            #vx-weather-dialog .vx-weather-scene { height:66px; }
        }
        @media(prefers-reduced-motion:reduce) { #vx-weather-dialog * { transition:none!important; } }
    `;
    document.head.appendChild(weatherStyle);
    return weatherDialog;
}
