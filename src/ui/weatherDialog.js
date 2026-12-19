export function createWeatherDialog(panel) {
    if (!panel) {
        throw new Error("VelocityX weather dialog requires a lobby panel.");
    }

    const weatherDialog = document.createElement("dialog");

    weatherDialog.id = "vx-weather-dialog";
    weatherDialog.setAttribute("aria-labelledby", "vx-weather-title");
    
    weatherDialog.innerHTML = `
        <div class="vx-weather-heading">
            <small>VELOCITYX / CHAMONIX ALPS</small>
            <h2 id="vx-weather-title">WEATHER</h2>
            <p>Select your driving environment</p>
        </div>
    
        <div class="vx-weather-grid">
            <button type="button" data-weather="day">
                <span class="vx-weather-symbol">&#9728;</span>
                <strong>DAY</strong>
                <small>Clear daylight</small>
            </button>
    
            <button type="button" data-weather="night">
                <span class="vx-weather-symbol">&#9789;</span>
                <strong>NIGHT</strong>
                <small>Dark surroundings</small>
            </button>
    
            <button type="button" data-weather="evening">
                <span class="vx-weather-symbol">&#9728;</span>
                <strong>EVENING</strong>
                <small>Golden sunset</small>
            </button>
    
            <button type="button" data-weather="snow">
                <span class="vx-weather-symbol">&#10052;</span>
                <strong>SNOW</strong>
                <small>Heavy snowfall</small>
            </button>
        </div>
    
        <p class="vx-weather-note">
            Weather is locked once driving begins.
        </p>
    
        <button type="button" data-weather-close>
            BACK
        </button>
    `;
    
    panel.appendChild(weatherDialog);
    
    const weatherStyle = document.createElement("style");
    
    weatherStyle.textContent = `
        #vx-weather-dialog {
            width:min(510px,90vw);
            max-height:88dvh;
            overflow:auto;
            box-sizing:border-box;
            padding:clamp(12px,3vw,26px);
            background:linear-gradient(145deg,#301727,#110e1a);
            border:1px solid #94405d;
            border-top:3px solid #ff5275;
            color:#fff5f6;
            font:14px Orbitron Variable,sans-serif;
            box-shadow:0 20px 80px #0009;
        }
    
        #vx-weather-dialog::backdrop {
            background:#090711c9;
            backdrop-filter:blur(5px);
        }
    
        #vx-weather-dialog h2 {
            font-size:clamp(20px,4vw,32px);
            margin:8px 0;
        }
    
        .vx-weather-heading small {
            color:#ff91ab;
            letter-spacing:.15em;
            font-size:10px;
        }
    
        .vx-weather-heading p,
        .vx-weather-note {
            font-size:11px;
            color:#c9b9c6;
        }
    
        .vx-weather-grid {
            display:grid;
            grid-template-columns:repeat(2,minmax(0,1fr));
            gap:10px;
            margin:16px 0;
        }
    
        #vx-weather-dialog [data-weather] {
            display:grid;
            justify-items:center;
            gap:6px;
            padding:14px 8px;
            min-width:0;
            background:#211d2b;
            border:1px solid #ffffff26;
            border-radius:3px;
        }
    
        #vx-weather-dialog [data-weather].active {
            border-color:#ff5275;
            background:#492336;
            box-shadow:inset 0 0 18px #ff52751a;
        }
    
        .vx-weather-symbol {
            font:34px/1 Arial,sans-serif;
            color:#ffd074;
        }
    
        [data-weather="night"] .vx-weather-symbol {
            color:#a9baff;
        }
    
        [data-weather="evening"] .vx-weather-symbol {
            color:#ff935a;
        }
    
        [data-weather="snow"] .vx-weather-symbol {
            color:#c4eaff;
        }
    
        #vx-weather-dialog [data-weather] small {
            font-size:10px;
            color:#c9b9c6;
        }
    
        #vx-weather-dialog [data-weather-close] {
            width:100%;
            min-height:36px;
        }
    
        #vx-multiplayer #vx-weather {
            white-space:nowrap;
            font-size:11px;
        }
    
        @media (any-pointer:coarse) and (orientation:landscape) {
            #vx-weather-dialog {
                width:min(600px,90vw);
                max-height:90dvh;
                padding:12px;
            }
    
            .vx-weather-grid {
                grid-template-columns:repeat(4,minmax(0,1fr));
                gap:6px;
                margin:8px 0;
            }
    
            #vx-weather-dialog [data-weather] {
                padding:8px 4px;
            }
    
            .vx-weather-symbol {
                font-size:25px;
            }
    
            #vx-weather-dialog h2 {
                font-size:20px;
                margin:4px 0;
            }
    
            #vx-weather-dialog [data-weather] strong {
                font-size:11px;
            }
    
            #vx-multiplayer #vx-weather {
                font-size:9px;
                padding:5px 6px;
            }
        }
    `;
    
    document.head.appendChild(weatherStyle);

    return weatherDialog;
}
