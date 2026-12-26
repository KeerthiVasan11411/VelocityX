export function createWeatherDialog(panel) {
    if (!panel) {
        throw new Error("VelocityX weather dialog requires a Garage panel.");
    }

    const weatherDialog = document.createElement("dialog");
    weatherDialog.id = "vx-weather-dialog";
    weatherDialog.setAttribute("aria-labelledby", "vx-weather-title");

    const icons = {
        day: `<svg viewBox="0 0 96 64" aria-hidden="true"><circle cx="48" cy="29" r="12" fill="#ffc66d"/><g stroke="#ffc66d" stroke-width="2.5" stroke-linecap="round"><path d="M48 5v7M48 46v7M24 29h7M65 29h7M31 12l5 5M60 41l5 5M65 12l-5 5M36 41l-5 5"/></g><path d="M12 57h72" stroke="#ff8d7c" stroke-width="2" stroke-linecap="round" opacity=".7"/></svg>`,
        night: `<svg viewBox="0 0 96 64" aria-hidden="true"><path d="M57 8a22 22 0 1 0 23 31A24 24 0 0 1 57 8Z" fill="#aebeff"/><g fill="#e2e6ff"><path d="m23 13 2 5 5 2-5 2-2 5-2-5-5-2 5-2zM76 8l1.5 3.5L81 13l-3.5 1.5L76 18l-1.5-3.5L71 13l3.5-1.5zM20 40l1.5 3.5L25 45l-3.5 1.5L20 50l-1.5-3.5L15 45l3.5-1.5z"/></g><path d="M10 57h76" stroke="#899bd8" stroke-width="2" stroke-linecap="round" opacity=".7"/></svg>`,
        evening: `<svg viewBox="0 0 96 64" aria-hidden="true"><path d="M18 49a30 30 0 0 1 60 0" fill="#ff9c69" opacity=".22"/><path d="M28 49a20 20 0 0 1 40 0" fill="#ff9c69"/><path d="M8 51h80" stroke="#ff9c69" stroke-width="2.5" stroke-linecap="round"/><path d="M18 58h60" stroke="#d86b83" stroke-width="2" stroke-linecap="round" opacity=".7"/><path d="M48 5v7M19 19l5 5M77 19l-5 5" stroke="#ffbf83" stroke-width="2.5" stroke-linecap="round"/></svg>`,
        snow: `<svg viewBox="0 0 96 64" aria-hidden="true"><g stroke="#a9dfff" stroke-width="2.4" stroke-linecap="round"><path d="M48 8v42M30 18l36 22M66 18 30 40"/><path d="m48 8-4 5m4-5 4 5m-4 37-4-5m4 5 4-5M30 18l1 6m-1-6 6 1m29 21-1-6m1 6-6-1M66 18l-6 1m6-1-1 6M30 40l6-1m-6 1 1-6"/></g><path d="M10 57h76" stroke="#a9dfff" stroke-width="2" stroke-linecap="round" opacity=".65"/></svg>`
    };

    weatherDialog.innerHTML = `
        <div class="vx-weather-topline"><span>VELOCITYX</span><span>ENVIRONMENT SETTINGS</span></div>
        <div class="vx-weather-heading">
            <div><span class="vx-weather-eyebrow">DRIVE CUSTOMIZATION</span><h2 id="vx-weather-title">Select Weather</h2><p>Set the conditions for your next drive.</p></div>
            <span class="vx-weather-mark" aria-hidden="true"></span>
        </div>
        <div class="vx-weather-grid">
            <button type="button" data-weather="day">
                <span class="vx-weather-art vx-weather-day">${icons.day}</span>
                <span class="vx-weather-copy"><strong>DAY</strong><small>Clear skies</small></span>
                <span class="vx-weather-selected" aria-hidden="true">✓</span>
            </button>
            <button type="button" data-weather="night">
                <span class="vx-weather-art vx-weather-night">${icons.night}</span>
                <span class="vx-weather-copy"><strong>NIGHT</strong><small>After dark</small></span>
                <span class="vx-weather-selected" aria-hidden="true">✓</span>
            </button>
            <button type="button" data-weather="evening">
                <span class="vx-weather-art vx-weather-evening">${icons.evening}</span>
                <span class="vx-weather-copy"><strong>EVENING</strong><small>Golden hour</small></span>
                <span class="vx-weather-selected" aria-hidden="true">✓</span>
            </button>
            <button type="button" data-weather="snow">
                <span class="vx-weather-art vx-weather-snow">${icons.snow}</span>
                <span class="vx-weather-copy"><strong>SNOW</strong><small>Snowfall</small></span>
                <span class="vx-weather-selected" aria-hidden="true">✓</span>
            </button>
        </div>
        <div class="vx-weather-footer"><p>Your selection will be applied when Free Drive starts.</p><button type="button" data-weather-close>BACK TO LOBBY</button></div>
    `;

    panel.appendChild(weatherDialog);

    const weatherStyle = document.createElement("style");
    weatherStyle.textContent = `
        #vx-weather-dialog, #vx-weather-dialog * { box-sizing: border-box; font-weight: 400 !important; }
        #vx-weather-dialog { width:min(650px,93vw); max-height:min(88dvh,760px); overflow:auto; padding:clamp(20px,3.5vw,32px); color:#f4f0f5; background:radial-gradient(ellipse at 92% 0%,#492037 0%,transparent 38%),linear-gradient(145deg,#1b1421 0%,#100e18 72%); border:1px solid #704052; border-top:2px solid #ff5275; border-radius:7px; font:400 14px/1.45 "Barlow Condensed",sans-serif; box-shadow:0 28px 90px #000c; }
        #vx-weather-dialog::backdrop { background:#080610d9; backdrop-filter:blur(7px); }
        .vx-weather-topline { display:flex; justify-content:space-between; gap:12px; padding-bottom:13px; border-bottom:1px solid #ffffff18; color:#a9a0ad; font:500 9px/1 "Barlow Condensed",sans-serif; letter-spacing:.18em; }
        .vx-weather-topline span:first-child { color:#ff6b89; }
        .vx-weather-heading { display:flex; align-items:center; justify-content:space-between; gap:18px; margin:23px 0 20px; }
        .vx-weather-eyebrow { color:#ff7894; font:500 10px/1.2 "Barlow Condensed",sans-serif; letter-spacing:.18em; }
        #vx-weather-dialog h2 { margin:6px 0 3px; color:#fff; font:500 clamp(25px,4vw,34px)/1.1 "Barlow Condensed",sans-serif; letter-spacing:.015em; }
        .vx-weather-heading p,.vx-weather-footer p { margin:0; color:#aaa1af; font:400 13px/1.4 "Barlow Condensed",sans-serif; }
        .vx-weather-mark { flex:0 0 42px; width:42px; height:3px; background:#ff5275; transform:skewX(-25deg); box-shadow:0 0 16px #ff527566; }
        .vx-weather-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }
        #vx-weather-dialog [data-weather] { position:relative; min-width:0; overflow:hidden; display:grid; grid-template-columns:minmax(0,1fr) 24px; grid-template-rows:100px auto; align-items:center; gap:0 10px; padding:0 15px 14px; color:#f4f0f5; text-align:left; background:linear-gradient(145deg,#26202d,#1a1722); border:1px solid #ffffff20; border-radius:5px; cursor:pointer; transition:border-color .18s ease,background .18s ease,transform .18s ease; }
        #vx-weather-dialog [data-weather]:hover { transform:translateY(-2px); border-color:#a85a70; background:linear-gradient(145deg,#302331,#201923); }
        #vx-weather-dialog [data-weather].active { border-color:#ff5275; box-shadow:inset 0 0 0 1px #ff527544,0 7px 24px #ff31551a; background:linear-gradient(145deg,#35202f,#201923); }
        .vx-weather-art { grid-column:1/-1; display:grid; place-items:center; width:calc(100% + 30px); height:100px; margin:0 -15px; overflow:hidden; border-bottom:1px solid #ffffff14; }
        .vx-weather-art svg { width:100%; height:100%; max-width:190px; filter:drop-shadow(0 5px 12px #0006); }
        .vx-weather-day { background:linear-gradient(110deg,#4a342c,#27202b 75%); }
        .vx-weather-night { background:linear-gradient(110deg,#252c49,#201c31 75%); }
        .vx-weather-evening { background:linear-gradient(110deg,#58312f,#2c202f 75%); }
        .vx-weather-snow { background:linear-gradient(110deg,#29404c,#202431 75%); }
        .vx-weather-copy { display:grid; gap:3px; padding-top:11px; }
        #vx-weather-dialog [data-weather] strong { color:#fff; font:500 14px/1.2 "Barlow Condensed",sans-serif; letter-spacing:.13em; }
        #vx-weather-dialog [data-weather] small { color:#aaa1af; font:400 12px/1.3 "Barlow Condensed",sans-serif; }
        .vx-weather-selected { display:none; place-items:center; align-self:center; width:21px; height:21px; margin-top:10px; border:1px solid #ff7894; border-radius:50%; color:#ff8da5; font:500 12px Arial,sans-serif; }
        #vx-weather-dialog [data-weather].active .vx-weather-selected { display:grid; }
        #vx-weather-dialog [data-weather]:focus-visible,#vx-weather-dialog [data-weather-close]:focus-visible { outline:2px solid #ff7894; outline-offset:3px; }
        .vx-weather-footer { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:14px; margin-top:19px; padding-top:15px; border-top:1px solid #ffffff18; }
        #vx-weather-dialog [data-weather-close] { min-height:37px; padding:8px 15px; color:#f6edf1; background:#a51f42; border:1px solid #d84262; border-radius:3px; font:500 10px "Barlow Condensed",sans-serif; letter-spacing:.12em; cursor:pointer; }
        #vx-weather-dialog [data-weather-close]:hover { background:#c12a50; }
        #vx-garage #vx-weather { white-space:nowrap; }
        @media(max-width:480px) { #vx-weather-dialog { width:94vw; padding:18px; } .vx-weather-grid { gap:8px; } #vx-weather-dialog [data-weather] { grid-template-rows:82px auto; padding:0 10px 11px; } .vx-weather-art { height:82px; width:calc(100% + 20px); margin:0 -10px; } .vx-weather-footer { align-items:flex-start; flex-direction:column; } }
        @media(max-width:340px) { .vx-weather-grid { grid-template-columns:1fr; } #vx-weather-dialog [data-weather] { grid-template-rows:76px auto; } }
        @media(any-pointer:coarse) and (orientation:landscape) { #vx-weather-dialog { width:min(720px,94vw); padding:16px 22px; } .vx-weather-heading { margin:14px 0; } .vx-weather-grid { grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; } #vx-weather-dialog [data-weather] { grid-template-rows:80px auto; padding:0 10px 10px; } .vx-weather-art { height:80px; width:calc(100% + 20px); margin:0 -10px; } }
        @media(prefers-reduced-motion:reduce) { #vx-weather-dialog * { transition:none!important; } }
    `;

    document.head.appendChild(weatherStyle);
    return weatherDialog;
}
