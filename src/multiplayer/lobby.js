import "./nightRun.css";
import {installLobbyAudio} from "../audio/lobbyAudio.js";
import { installShowroom } from "./showroom.js";
import { socket } from "./socket.js";
import { ENVIRONMENTS } from "../environment/environmentConfig.js";

export function installLobby() {
    let room = null;
    let busy = false;

    // VX_LOBBY_WEATHER_V1
    let selectedWeather = "day";

    const weatherNames = Object.freeze({
        day: "Day",
        night: "Night",
        evening: "Evening",
        snow: "Snow"
    });

    const panel = document.createElement("section");
    panel.id = "vx-multiplayer";

    panel.innerHTML = `
      <div id="vx-showroom"></div>
      <header><div class="vx-brand">VELOCITY<span>X</span><small>CHAMONIX ALPS</small></div><button id="vx-garage-tab" hidden>GARAGE</button><button id="vx-multi-tab" hidden>MULTIPLAYER</button><button id="vx-weather" type="button">WEATHER: DAY</button><div id="vx-connection">Disconnected</div><button id="vx-free">FREE DRIVE</button></header><footer id="vx-footer" hidden></footer>
      <aside id="vx-console" hidden>
        <div id="vx-entry"><small>01 / DRIVER IDENTITY</small><h2>GET ON GRID</h2><label>CALL SIGN<input id="vx-callsign" placeholder="Your racing alias" maxlength="16" autocomplete="off"></label><button id="vx-create">CREATE ROOM</button><label>ROOM CODE<input id="vx-code" placeholder="Six character code" maxlength="6" autocomplete="off"></label><button id="vx-join">JOIN ROOM</button></div>
        <div id="vx-room" hidden><small>02 / RACE SESSION</small><h2 id="vx-room-code"></h2><p id="vx-count"></p><div id="vx-players"></div><label>LAPS <select id="vx-laps"><option>1</option><option>2</option><option selected>3</option><option>4</option><option>5</option></select></label><button id="vx-room-weather" type="button">WEATHER: DAY</button><button id="vx-ready">READY</button><button id="vx-start">START RACE</button><button id="vx-leave">LEAVE ROOM</button></div>
        <p id="vx-message" role="status"></p>
      </aside>`;
    const style=document.createElement("style");
    style.textContent=`
#vx-multiplayer{position:fixed;inset:0;z-index:10000;overflow:hidden;color:#f4f5f7;background:#151b23 url('/assets/velocityx/studio.svg') center/100% 100% no-repeat;font:14px Orbitron Variable, sans-serif;isolation:isolate}
#vx-multiplayer [hidden],#vx-multiplayer[hidden],#vx-loading[hidden]{display:none!important}
#vx-multiplayer *{box-sizing:border-box}
#vx-multiplayer header{position:absolute;inset:0 0 auto;height:9%;display:flex;align-items:center;gap:1.2vw;padding:0 3%;background:linear-gradient(110deg,#22272f,#0e1218);border-bottom:1px solid #ffffff26;z-index:5}
.vx-brand{font:900 clamp(20px,2.8vw,46px)/.9 Orbitron Variable, sans-serif;letter-spacing:-.06em;margin-right:3vw}.vx-brand span{color:#ed2638}.vx-brand small{display:block;font:9px Orbitron Variable, sans-serif;letter-spacing:.32em;margin-top:6px;text-align:center}
#vx-multiplayer button,#vx-multiplayer input,#vx-multiplayer select{font:inherit;color:inherit;background:#202630;border:1px solid #ffffff26;padding:10px;border-radius:4px}
#vx-multiplayer button{cursor:pointer;font-weight:650;transition:background .15s,border-color .15s}#vx-multiplayer button:hover:not(:disabled){border-color:#ff5361;background:#343b46}#vx-multiplayer button:disabled{opacity:.48;cursor:default}
#vx-garage-tab{background:linear-gradient(#8a1724,#e22236)!important}#vx-connection{margin-left:auto;font-size:11px}
#vx-showroom{position:absolute;inset:0;pointer-events:none}
#vx-showroom [data-view]{position:absolute;left:27%;top:12%;width:48%;height:49%;pointer-events:auto;touch-action:none;transition:opacity .16s}
#vx-showroom [data-view].vx-switching{opacity:.3}
#vx-showroom [data-info]{position:absolute;left:3%;top:17%;width:25%;text-shadow:0 2px 5px #000}
#vx-showroom [data-name]{display:block;font:800 clamp(19px,2.6vw,43px)/1.05 Orbitron Variable, sans-serif;text-transform:uppercase;margin:10px 0 18px}
#vx-showroom [data-spec]{padding:14px;background:#11151cbb;border:1px solid #ffffff20;border-radius:8px}
#vx-showroom [data-stat]{margin:10px 0 15px}#vx-showroom [data-stat] span{display:flex;justify-content:space-between;font-size:clamp(10px,1vw,15px);gap:5px}#vx-showroom [data-stat] i{display:block;height:6px;background:#555c66;border-radius:8px;margin-top:6px}#vx-showroom [data-stat] b{display:block;height:100%;background:linear-gradient(90deg,#ff6571,#d90c27);border-radius:8px}
#vx-showroom [data-bottom]{position:absolute;left:3%;right:3%;bottom:9%;height:20%;padding-top:8px}
#vx-showroom [data-strip]{display:flex;gap:7px;overflow:auto;height:82%;pointer-events:auto;margin-top:6px}
#vx-showroom [data-strip] button{flex:1 0 9%;min-width:85px;text-align:left;display:flex;flex-direction:column;justify-content:space-between;padding:7px;font-size:clamp(9px,.9vw,13px);background:linear-gradient(#252a32,#15191f)}
#vx-showroom [data-strip] button.active{border:2px solid #ff4657;background:linear-gradient(#53212b,#24151c)}
#vx-showroom [data-strip] img{width:100%;height:65%;object-fit:contain;min-height:0}
#vx-showroom [data-actions]{position:absolute;bottom:calc(100% + 2vh);left:30%;right:30%;display:flex;align-items:center;justify-content:center;gap:8px;white-space:nowrap}
#vx-showroom [data-actions] button{pointer-events:auto}#vx-showroom [data-confirm]{position:absolute;left:calc(100% + 8px);background:#c51d30}
#vx-console{position:absolute;right:2%;top:32%;width:22%;max-height:36%;overflow:auto;padding:12px;background:#11161de8;border:1px solid #ffffff25;border-radius:6px;z-index:4}
#vx-console h2{font-size:17px;margin:4px 0}#vx-console label{display:block;font-size:11px;margin:5px 0}#vx-console input,#vx-console button{width:100%;margin:3px 0;padding:7px}#vx-console .player{font-size:11px;padding:5px 0;border-bottom:1px solid #ffffff20}#vx-message{color:#ffb7b7;font-size:11px}
#vx-free{position:absolute;right:2%;top:19vh;width:22vw;min-height:7vh;background:linear-gradient(110deg,#ed3044,#a70c20)!important;font-size:clamp(13px,1.6vw,24px)!important;font-style:italic;z-index:5}
#vx-footer{position:absolute;bottom:0;left:0;right:0;height:7%;background:#11151c;display:flex;align-items:center;justify-content:space-between;padding:0 3%;border-top:1px solid #ffffff20;color:#d9dde3;font-size:12px}
#vx-loading{position:fixed;inset:0;z-index:20000;background:linear-gradient(125deg,#080b10,#313b49);display:flex;flex-direction:column;justify-content:center;padding:8vw;color:white;font:16px Orbitron Variable, sans-serif}
#vx-loading h1{font:900 clamp(40px,9vw,110px)/1 Orbitron Variable, sans-serif;margin:12px 0}#vx-loading small{letter-spacing:.3em;color:#ff4657}#vx-loading .vx-line{height:4px;background:#ffffff20;overflow:hidden;width:min(480px,90%);margin:24px 0}#vx-loading .vx-line:after{content:'';display:block;width:35%;height:100%;background:#ed2638;animation:vxload 1.4s infinite ease-in-out alternate}@keyframes vxload{to{transform:translateX(185%)}}
@media(max-width:760px),(max-height:480px){#vx-multiplayer{overflow:auto;display:flex;flex-direction:column;background-size:cover}#vx-multiplayer header{position:relative;min-height:65px;flex-wrap:wrap;order:-2;padding:10px}#vx-free{position:static;width:auto;order:-1;margin:8px}#vx-showroom{position:relative;min-height:520px}#vx-showroom [data-view]{left:0;top:0;width:100%;height:250px}#vx-showroom [data-info]{top:250px;left:4%;width:92%}#vx-showroom [data-name]{margin:4px 0}#vx-showroom [data-spec]{display:flex;gap:10px;padding:5px}#vx-showroom [data-stat]{flex:1;margin:4px}#vx-showroom [data-bottom]{bottom:0;height:100px}#vx-showroom [data-actions]{left:0;right:0;bottom:100%}#vx-showroom [data-confirm]{position:static}#vx-console{position:relative;inset:auto;width:94%;max-height:none;margin:10px 3%}#vx-footer{position:relative;min-height:40px}}
@media(prefers-reduced-motion:reduce){#vx-multiplayer *,#vx-loading *{animation:none!important;transition:none!important}}
`;
    style.textContent += `
#vx-multiplayer{background:#14181e;display:grid;grid-template-columns:minmax(0,1.5fr) minmax(260px,1fr);grid-template-rows:64px minmax(0,1fr) 36px;gap:16px;padding:0 24px}
#vx-multiplayer header{position:static;grid-column:1/-1;height:auto;padding:0;background:none}

#vx-showroom{position:relative;inset:auto;grid-column:1;grid-row:2;display:flex;flex-direction:column;min-height:0;pointer-events:auto;background:#20262e;border-radius:8px;padding:12px}
#vx-showroom [data-view]{position:relative;inset:auto;width:100%;height:auto;flex:1;min-height:100px}
#vx-showroom [data-ui]{display:flex;flex-direction:column;gap:8px}
#vx-showroom [data-info],#vx-showroom [data-bottom],#vx-showroom [data-actions]{position:static;width:auto;height:auto;text-shadow:none}
#vx-showroom [data-name]{font:600 clamp(16px,2vw,26px) Orbitron Variable, sans-serif;text-transform:none;margin:4px 0}
#vx-showroom [data-spec]{display:flex;gap:12px;padding:6px;background:none;border:0}
#vx-showroom [data-stat]{flex:1;margin:0}
#vx-showroom [data-stat] span{flex-wrap:wrap}
#vx-showroom [data-stat] i,#vx-showroom [data-strip],#vx-showroom [data-bottom]>small{display:none}
#vx-showroom [data-actions]{white-space:normal;flex-wrap:wrap}
#vx-showroom [data-confirm]{position:static;margin-left:auto}
#vx-console{position:relative;inset:auto;grid-column:2;grid-row:2;width:auto;max-height:none;overflow:auto;align-self:start;padding:16px;margin-top:60px;background:#20262e}
#vx-console input,#vx-console button{padding:10px}
#vx-free{position:relative;inset:auto;grid-column:2;grid-row:2;width:100%;height:46px;min-height:0;align-self:start;font:700 15px Orbitron Variable, sans-serif!important}
#vx-footer{position:static;grid-column:1/-1;grid-row:3;height:auto;padding:0;background:none}
@media(max-width:760px){#vx-multiplayer{display:flex;flex-direction:column;overflow:auto;padding:12px;gap:12px}#vx-multiplayer header{min-height:50px;order:0}#vx-showroom{min-height:350px;flex:none}#vx-showroom [data-view]{height:230px;flex:none}#vx-free{order:1;flex:none}#vx-console{margin:0;width:100%;flex:none;order:1}#vx-footer{order:2;min-height:32px}}
`;
    style.textContent += `
#vx-multiplayer {
    grid-template-columns: minmax(0,1.65fr) minmax(300px,1fr);
    grid-template-rows: 64px minmax(0,1fr) 32px;
    gap: 12px;
    padding: 0 20px;
}

#vx-showroom {
    padding: 18px;
    background: radial-gradient(
        ellipse at 50% 38%,
        #414955 0%,
        #252c35 48%,
        #191e25 100%
    );
    border: 1px solid #ffffff14;
    overflow: hidden;
}

#vx-showroom [data-view] {
    flex: 1;
    min-height: 160px;
}

#vx-showroom [data-name] {
    font-size: clamp(20px,2.3vw,36px);
    font-weight: 850;
    font-style: italic;
    text-transform: uppercase;
    margin: 8px 0 16px;
}

#vx-showroom [data-spec] {
    gap: 20px;
    padding: 10px 0 18px;
}

#vx-showroom [data-stat] i {
    display: block;
    height: 5px;
    margin-top: 10px;
}

#vx-showroom [data-actions] {
    gap: 10px;
    padding-top: 8px;
    border-top: 1px solid #ffffff20;
}

#vx-showroom [data-prev],
#vx-showroom [data-next] {
    min-width: 46px;
    min-height: 44px;
    font-size: 20px;
}

#vx-showroom [data-confirm] {
    min-height: 44px;
    padding: 10px 24px;
}

#vx-console {
    align-self: stretch;
    display: flex;
    flex-direction: column;
    margin-top: 72px;
    padding: 24px;
    gap: 12px;
    background: linear-gradient(
        155deg,#252c35,#191e25
    );
}

#vx-entry,
#vx-room {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

#vx-console h2 {
    font-size: clamp(20px,2vw,30px);
    font-weight: 800;
    font-style: italic;
}

#vx-console label {
    font-size: 12px;
    letter-spacing: .05em;
}

#vx-console input,
#vx-console button {
    min-height: 44px;
    margin-top: 8px;
}

#vx-free {
    height: 58px;
    font-size: 19px!important;
}

#vx-console::after {
    content: "CHAMONIX ALPS / GRAND CIRCUIT";
    display: flex;
    align-items: flex-end;
    flex: 1;
    min-height: 48px;
    padding: 18px 0 4px;
    border-top: 1px solid #ffffff18;
    color: #a4aebb;
    font-size: 12px;
    font-weight: 800;
    letter-spacing: .18em;
}

#vx-footer {
    font-size: 11px;
    letter-spacing: .08em;
}

@media(max-width:760px) {
    #vx-multiplayer {
        padding: 12px;
    }

    #vx-showroom {
        min-height: 420px;
    }

    #vx-showroom [data-view] {
        height: 260px;
        flex: none;
    }

    #vx-console {
        margin-top: 0;
        padding: 16px;
    }

    #vx-showroom [data-spec] {
        gap: 8px;
    }
}
`;
document.head.appendChild(style);
    document.body.appendChild(panel);
    panel.appendChild(panel.querySelector("#vx-free"));
    const loading=document.createElement("section");
    loading.id="vx-loading";loading.hidden=true;
    loading.innerHTML=`<small>VELOCITYX / GRAND CIRCUIT</small><h1>CHAMONIX<br>ALPS</h1><div data-race-info></div><div class="vx-line"></div><div data-loading-text>Preparing starting grid...</div>`;
    document.body.appendChild(loading);
    let loadingId=null;
    let revealToken=0;
    function hideLoading(){loadingId=null;const t=++revealToken;loading.hidden=true;}
    function revealWorld(){const t=++revealToken;loadingId=null;const anim=loading.animate([{opacity:1},{opacity:0}],{duration:450,easing:"ease-out"});anim.finished.then(()=>{if(t===revealToken)loading.hidden=true;}).catch(()=>{});}




    panel.hidden = false;


    const $ = id => document.getElementById(id);

    const weatherDialog = document.createElement("dialog");

    weatherDialog.id = "vx-weather-dialog";
    weatherDialog.setAttribute(
        "aria-labelledby",
        "vx-weather-title"
    );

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

    function canChangeWeather() {
        if (panel.hidden || departing || busy) {
            return false;
        }

        if (!room) return true;

        return socket.connected &&
            room.hostId === socket.id &&
            room.status === "waiting";
    }

    function currentWeather() {
        const mode = room ? room.weather : selectedWeather;

        return Object.hasOwn(ENVIRONMENTS, mode)
            ? mode
            : "day";
    }

    function renderWeather() {
        const mode = currentWeather();
        const label = "WEATHER: " +
            weatherNames[mode].toUpperCase();

        $("vx-weather").textContent = label;
        $("vx-room-weather").textContent = label;

        $("vx-weather").hidden =
            panel.dataset.screen !== "garage";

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

    weatherDialog.querySelector(
        "[data-weather-close]"
    ).onclick = () => weatherDialog.close();

    for (const button of weatherDialog.querySelectorAll("[data-weather]")) {
        button.onclick = () => {
            const mode = button.dataset.weather;

            if (!canChangeWeather()) return;
            if (!Object.hasOwn(ENVIRONMENTS, mode)) return;

            weatherDialog.close();

            if (room) {
                request("room:setWeather", {
                    weather: mode
                });
            } else {
                selectedWeather = mode;
                render();
            }
        };
    }

    function screen(mode){
      $("vx-console").hidden=mode!=="multi";
      panel.dataset.screen=mode;
      $("vx-weather").hidden=mode!=="garage";
      for(const id of ["vx-garage-tab","vx-multi-tab"]) $(id).hidden=false;if(typeof showroom!=="undefined")render();
    }
    $("vx-garage-tab").onclick=()=>screen("garage");
    $("vx-multi-tab").onclick=()=>screen("multi");
    let selected=null;
    let worldReady=false, departing=false;
    window.addEventListener("vx:world-ready",()=>{worldReady=true;render();});
    const showroom=installShowroom($("vx-showroom"), car=>{
        if(room)request("room:car",{car},()=>{selected=car;});
        else {selected=car;render();}
    });
    screen("garage");
    function message(text) {
        $("vx-message").textContent = text;
    }

    function render() {
        renderWeather();
        const me=room?.players.find(p=>p.id===socket.id);
        const resultsOpen=document.getElementById("vx-final-results")?.hidden===false;const hideShowroomOnMobile=panel.dataset.screen==="multi"&&matchMedia("(any-pointer: coarse)").matches;showroom.setState({selected:me?.car??selected,locked:busy||!!me?.ready||!!room&&room.status!=="waiting",visible:!panel.hidden&&!resultsOpen&&!hideShowroomOnMobile});
        $("vx-entry").hidden = !!room;
        $("vx-free").disabled=!!room||!worldReady||!selected||departing; $("vx-free").textContent=departing?"PREPARING":!selected?"SELECT A CAR FIRST":"FREE RIDE";
        $("vx-room").hidden = !room;

        $("vx-create").disabled = busy || !socket.connected || !selected;
        $("vx-join").disabled = busy || !socket.connected || !selected;
        $("vx-ready").disabled = busy || !socket.connected || !worldReady;
        $("vx-leave").disabled = busy || !socket.connected;

        if (!room) return;
        $("vx-start").hidden=room.hostId!==socket.id;
        $("vx-start").disabled=busy||!worldReady||room.status!=="waiting"||room.players.length<2||!room.players.every(p=>p.ready);
        $("vx-ready").disabled ||= room.status!=="waiting";

        $("vx-room-code").textContent = room.code;
        $("vx-count").textContent =
            `${room.players.length}/${room.maxPlayers} players`;

        $("vx-laps").value = String(room.laps);
        $("vx-laps").disabled =
            busy || room.hostId !== socket.id;

        const list = $("vx-players");
        list.replaceChildren();

        for (const player of room.players) {
            const row = document.createElement("div");
            row.className = "player";

            row.textContent =
                player.callSign + " | " + showroom.name(player.car) +
                (player.id === room.hostId ? " [HOST]" : "") +
                (player.id === socket.id ? " [YOU]" : "") +
                (player.ready ? " - READY" : " - NOT READY");

            row.style.color = player.ready
                ? "#66e6a5" : "#c5ced8";

            list.appendChild(row);
        }

        $("vx-ready").textContent =
            !worldReady ? "LOADING TRACK..." : me?.ready ? "NOT READY" : "READY";
    }

    function request(event, data, success) {
        if (busy || !socket.connected) return;

        busy = true;
        render();
        message("");

        const callback = (error, response) => {
            busy = false;

            if (error) {
                message("Server response timed out.");
            } else if (!response?.ok) {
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
        screen(room?"multi":"garage");
        document.body.classList.remove("vx-free-active");

        window.dispatchEvent(new Event("vx:lobby-open"));
        render();

        if (!panel.hidden && !socket.connected) {
            socket.connect();
        }
    });

    $("vx-free").onclick=()=>{if(room){message("Leave the room before entering free roam.");return;}if(!selected||departing)return;
        departing=true;render();
        ++revealToken;loading.hidden=false;
        loading.querySelector("[data-race-info]").textContent="FREE RIDE / "+showroom.name(selected);
        loading.querySelector("[data-loading-text]").textContent="Preparing your vehicle...";
        window.dispatchEvent(new CustomEvent("vx:free-drive",{detail:{car:selected,weather:selectedWeather,done(ok){departing=false;if(ok){panel.hidden=true;document.body.classList.add("vx-free-active");}else message("Unable to start vehicle. Please retry.");render();requestAnimationFrame(()=>requestAnimationFrame(()=>revealWorld()));}}}));
    };
    socket.on("connect", () => {
        $("vx-connection").textContent = "Server connected";
        $("vx-connection").style.color = "#66e6a5";
        message("");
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

    socket.on("room:update", data => {
        if (!data.players.some(p => p.id === socket.id)) return;
        room = data;
        render();
    });

    $("vx-create").onclick = () => {
        request("room:create", {
            callSign: $("vx-callsign").value.trim(),
            car: selected,
            laps: 3,
            weather: selectedWeather
        });
    };

    $("vx-join").onclick = () => {
        request("room:join", {
            callSign: $("vx-callsign").value.trim(),
            car: selected,
            code: $("vx-code").value.trim().toUpperCase()
        });
    };

    $("vx-ready").onclick = () => {
        const me = room?.players.find(p => p.id === socket.id);
        if (me) request("room:ready", { ready: !me.ready });
    };

    $("vx-laps").onchange = () => {
        request("room:setLaps", {
            laps: Number($("vx-laps").value)
        });
    };

    $("vx-start").onclick=()=>request("race:start",undefined);
    socket.on("race:prepare",d=>{loadingId=d.id;++revealToken;loading.hidden=false;loading.querySelector("[data-race-info]").textContent=d.laps+" LAPS / "+d.players.length+" DRIVERS";panel.hidden=true;render();});
    socket.on("race:go",d=>{if(loadingId!==d.id)return;loading.querySelector("[data-loading-text]").textContent="Grid ready";requestAnimationFrame(()=>requestAnimationFrame(()=>{if(loadingId===d.id)revealWorld();}));});
    socket.on("race:abort",reason=>{hideLoading();panel.hidden=false;message(reason);render();});
    socket.on("race:results",d=>{if(d.complete){hideLoading();message("Race completed. Ready up for a rematch.");if(document.getElementById("vx-final-results")?.hidden!==false){panel.hidden=false;render();}}});
    socket.on("disconnect",()=>{if(loadingId){hideLoading();panel.hidden=false;render();}});
    $("vx-leave").onclick = () => {
        request("room:leave", undefined, () => {
            room = null;
            message("You left the room.");
        });
    };

    render();
    installLobbyAudio(panel,socket);
    socket.connect();
}
