import "../styles/lobby.css";
import { installLobbyAudio } from "../audio/lobbyAudio.js";
import { installShowroom } from "./showroom.js";
import { socket } from "./socket.js";
import { ENVIRONMENTS } from "../environment/environmentConfig.js";

export function installLobby() {
    let room = null;
    let busy = false;

    let selectedWeather = "day";

    // VX_MAP_SELECTION_ARCHITECTURE_V1
    // currentMap = world currently loaded by Three.js.
    // selectedMap = map chosen in the lobby.
    const maps = Object.freeze({
        chamonix: "CHAMONIX ALPS",
        "pacific-rush": "PACIFIC RUSH",
        parking: "PARKING LOT UF",
    });
    const currentMap = () => {
        const map = new URLSearchParams(location.search).get("vxMap");
        return Object.hasOwn(maps, map) ? map : "chamonix";
    };

    let selectedMap = sessionStorage.getItem("vx-selected-map") || currentMap();

    if (currentMap() === "parking" || !Object.hasOwn(maps, selectedMap)) {
        selectedMap = currentMap();
    }

    const mapName = (map) => maps[map] ?? maps.chamonix;

    function mapUrl(map) {
        const url = new URL(location.href);

        if (map === "pacific-rush" || map === "parking") {
            url.searchParams.set("vxMap", map);
        } else {
            url.searchParams.delete("vxMap");
        }

        return url;
    }

    function rememberSelectedMap(map) {
        selectedMap = map;
        sessionStorage.setItem("vx-selected-map", map);
    }

    const weatherNames = Object.freeze({
        day: "Day",
        night: "Night",
        evening: "Evening",
        snow: "Snow",
    });

    const panel = document.createElement("section");
    panel.id = "vx-multiplayer";

    panel.innerHTML = `
      <div id="vx-showroom"></div><div id="vx-current-map" aria-live="polite"></div>
      <header><div class="vx-brand">VELOCITY<span>X</span><small>CHAMONIX ALPS</small></div><button id="vx-garage-tab" hidden>GARAGE</button><button id="vx-multi-tab" hidden>MULTIPLAYER</button><div id="vx-map-control">
    <button id="vx-map-button" type="button" aria-haspopup="true" aria-expanded="false">
        MAP
    </button>
    <div id="vx-map-menu" hidden>
        <button type="button" data-map="chamonix">
            <span>CHAMONIX ALPS</span>
        </button>
        <button type="button" data-map="pacific-rush">
            <span>PACIFIC RUSH</span>
        </button>
        <button type="button" data-map="parking" title="Single-player parking practice">
            <span>CAR PARKING</span>
        </button>
    </div>
</div><button id="vx-weather" type="button">WEATHER: DAY</button><div id="vx-connection">Disconnected</div><button id="vx-fullscreen" type="button" title="Enter fullscreen" aria-label="Enter fullscreen"><span class="vx-fullscreen-icon" aria-hidden="true"></span></button><button id="vx-free">FREE DRIVE</button></header><footer id="vx-footer" hidden></footer>
      <aside id="vx-console" hidden>
        <div id="vx-entry"><small>01 / DRIVER IDENTITY</small><h2>GET ON GRID</h2><label>CALL SIGN<input id="vx-callsign" placeholder="Your racing alias" maxlength="16" autocomplete="off"></label><button id="vx-create">CREATE ROOM</button><label>ROOM CODE<input id="vx-code" placeholder="Six character code" maxlength="6" autocomplete="off"></label><button id="vx-join">JOIN ROOM</button></div>
        <div id="vx-room" hidden>
    <div class="vx-room-heading">
        <div>
            <small>02 / MULTIPLAYER</small>
            <h2>RACE LOBBY</h2>
        </div>
        <div id="vx-count" class="vx-player-count">0 / 8</div>
    </div>

    <section class="vx-room-code-card">
        <div class="vx-room-label">ROOM CODE</div>
        <div class="vx-room-code-row">
            <strong id="vx-room-code"></strong>
            <button id="vx-copy-room" type="button">COPY</button>
        </div>
    </section>

    <section class="vx-room-section">
        <div class="vx-section-heading">DRIVERS</div>
        <div id="vx-players" class="vx-driver-list"></div>
    </section>

    <section class="vx-room-section">
        <div class="vx-section-heading">RACE SETTINGS</div>

        <div class="vx-race-settings">
            <label class="vx-setting-card">
                <span>LAPS</span>
                <select id="vx-laps">
                    <option>1</option>
                    <option>2</option>
                    <option selected>3</option>
                    <option>4</option>
                    <option>5</option>
                </select>
            </label>

            <div class="vx-setting-card">
                <span>WEATHER</span>
                <button id="vx-room-weather" type="button">DAY</button>
            </div>
        </div>
    </section>

    <div class="vx-room-actions">
        <button id="vx-ready">READY</button>
        <button id="vx-start">START RACE</button>
        <button id="vx-leave">LEAVE ROOM</button>
    </div>
</div>
        <p id="vx-message" role="status"></p>
      </aside>`;
    const style = document.createElement("style");
    style.textContent = `
#vx-multiplayer{position:fixed;inset:0;z-index:10000;overflow:hidden;color:#f4f5f7;background:#151b23 url('/assets/branding/studio.svg') center/100% 100% no-repeat;font:14px Orbitron Variable, sans-serif;isolation:isolate}
#vx-multiplayer [hidden],#vx-multiplayer[hidden],#vx-loading[hidden]{display:none!important}
#vx-multiplayer *{box-sizing:border-box}
#vx-multiplayer header{position:absolute;inset:0 0 auto;height:9%;display:flex;align-items:center;gap:1.2vw;padding:0 3%;background:linear-gradient(110deg,#22272f,#0e1218);border-bottom:1px solid #ffffff26;z-index:5}
.vx-brand{font:900 clamp(20px,2.8vw,46px)/.9 Orbitron Variable, sans-serif;letter-spacing:-.06em;margin-right:3vw}.vx-brand span{color:#ed2638}.vx-brand small{display:block;font:9px Orbitron Variable, sans-serif;letter-spacing:.32em;margin-top:6px;text-align:center}
#vx-multiplayer button,#vx-multiplayer input,#vx-multiplayer select{font:inherit;color:inherit;background:#202630;border:1px solid #ffffff26;padding:10px;border-radius:4px}
#vx-multiplayer button{cursor:pointer;font-weight:650;transition:background .15s,border-color .15s}#vx-multiplayer button:hover:not(:disabled){border-color:#ff5361;background:#343b46}#vx-multiplayer button:disabled{opacity:.48;cursor:default}
#vx-garage-tab{background:linear-gradient(#8a1724,#e22236)!important}

/* VX_MAP_MENU_V4 */

#vx-map-control{
    position:relative;
    display:flex;
    align-items:center;
    flex:0 0 auto;
    z-index:120;
}

#vx-map-button{
    min-width:96px;
    height:38px;
    padding:0 20px!important;

    display:flex;
    align-items:center;
    justify-content:center;

    color:#f4f5f7!important;
    background:linear-gradient(
        180deg,
        #252c35 0%,
        #1a2028 100%
    )!important;

    border:1px solid #ffffff24!important;
    border-radius:3px!important;

    font:700 11px Orbitron Variable,sans-serif!important;
    letter-spacing:.08em;

    box-shadow:
        inset 0 1px 0 #ffffff0d,
        0 4px 14px #00000020;

    transition:
        border-color .15s,
        background .15s,
        box-shadow .15s,
        transform .15s!important;
}

#vx-map-button:hover:not(:disabled){
    border-color:#ff5361!important;

    background:linear-gradient(
        180deg,
        #303844 0%,
        #20262f 100%
    )!important;

    box-shadow:
        inset 0 1px 0 #ffffff12,
        0 0 0 1px #ff536126,
        0 5px 18px #00000035;
}

#vx-map-button[aria-expanded="true"]{
    border-color:#ff4054!important;

    background:linear-gradient(
        180deg,
        #34232b 0%,
        #22191e 100%
    )!important;

    box-shadow:
        inset 0 -2px 0 #ff4054,
        0 5px 18px #00000040;
}

#vx-map-button:disabled{
    opacity:.48;
    cursor:default;
}

#vx-map-menu{
    position:absolute;
    top:calc(100% + 8px);
    left:0;

    width:210px;
    padding:6px;

    background:
        linear-gradient(
            160deg,
            #202630 0%,
            #11161d 100%
        );

    border:1px solid #ffffff24;
    border-radius:4px;

    box-shadow:
        0 16px 40px #00000085,
        inset 0 1px 0 #ffffff0b;

    backdrop-filter:blur(12px);
    overflow:hidden;
}

#vx-map-menu[hidden]{
    display:none!important;
}

#vx-map-menu::before{
    content:"SELECT MAP / MODE";
    display:block;

    padding:7px 9px 9px;

    color:#8e97a4;

    font:700 8px Orbitron Variable,sans-serif;
    letter-spacing:.17em;

    border-bottom:1px solid #ffffff12;
    margin-bottom:4px;
}

#vx-map-menu [data-map]{
    position:relative;

    width:100%;
    min-height:42px;

    display:flex;
    align-items:center;

    padding:0 12px 0 17px!important;

    color:#dce1e7!important;
    background:transparent!important;

    border:0!important;
    border-radius:2px!important;

    text-align:left;

    font:700 10px Orbitron Variable,sans-serif!important;
    letter-spacing:.06em;

    transition:
        color .15s,
        background .15s!important;
}

#vx-map-menu [data-map]::before{
    content:"";

    position:absolute;
    left:5px;
    top:50%;

    width:3px;
    height:0;

    background:#ff4054;

    transform:translateY(-50%);
    transition:height .15s;
}

#vx-map-menu [data-map]:hover{
    color:#fff!important;
    background:#ffffff0b!important;
}

#vx-map-menu [data-map]:hover::before{
    height:18px;
}

#vx-map-menu [data-map].active{
    color:#fff!important;
    background:
        linear-gradient(
            90deg,
            #ff40541c,
            transparent
        )!important;
}

#vx-map-menu [data-map].active::before{
    height:24px;
}

#vx-connection{margin-left:auto;font-size:11px}

#vx-fullscreen{
    position:relative;
    flex:0 0 auto;
    width:42px;
    height:38px;
    min-width:42px;
    padding:0!important;
    display:flex;
    align-items:center;
    justify-content:center;
    background:linear-gradient(180deg,#202630,#171c24)!important;
    border:1px solid #ffffff26!important;
    border-radius:4px!important;
}

#vx-fullscreen:hover{
    background:#343b46!important;
    border-color:#ff5361!important;
}

.vx-fullscreen-icon{
    position:relative;
    display:block;
    width:17px;
    height:17px;
}

.vx-fullscreen-icon::before,
.vx-fullscreen-icon::after{
    content:"";
    position:absolute;
    inset:0;
}

.vx-fullscreen-icon::before{
    background:
        linear-gradient(#f4f5f7,#f4f5f7) left top/6px 2px no-repeat,
        linear-gradient(#f4f5f7,#f4f5f7) left top/2px 6px no-repeat,
        linear-gradient(#f4f5f7,#f4f5f7) right top/6px 2px no-repeat,
        linear-gradient(#f4f5f7,#f4f5f7) right top/2px 6px no-repeat,
        linear-gradient(#f4f5f7,#f4f5f7) left bottom/6px 2px no-repeat,
        linear-gradient(#f4f5f7,#f4f5f7) left bottom/2px 6px no-repeat,
        linear-gradient(#f4f5f7,#f4f5f7) right bottom/6px 2px no-repeat,
        linear-gradient(#f4f5f7,#f4f5f7) right bottom/2px 6px no-repeat;
}

#vx-fullscreen.is-fullscreen .vx-fullscreen-icon{
    transform:scale(.88);
}

#vx-fullscreen.is-fullscreen{
    border-color:#ff5361!important;
}
#vx-showroom{position:absolute;inset:0;pointer-events:none}
#vx-current-map{
    position:absolute;
    left:max(26px,2.8vw);
    bottom:max(22px,3.5vh);
    z-index:15;
    pointer-events:none;
    color:#f5f7fa;
    font:800 13px Orbitron Variable,sans-serif;
    letter-spacing:.15em;
    text-transform:uppercase;
    text-shadow:0 2px 12px #000;
}
#vx-current-map::before{
    content:"CURRENT MAP";
    display:block;
    margin-bottom:5px;
    color:#ff5361;
    font-size:8px;
    letter-spacing:.25em;
}
#vx-multiplayer[data-screen="multi"] #vx-current-map,
#vx-multiplayer[hidden] #vx-current-map{
    display:none!important;
}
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
    const loading = document.getElementById("vx-loading");

    if (!loading) {
        throw new Error("VelocityX match loader is missing");
    }
    let loadingId = null;
    let revealToken = 0;
    function hideLoading() {
        loadingId = null;
        ++revealToken;
        loading.hidden = true;
    }
    function revealWorld() {
        const t = ++revealToken;
        loadingId = null;
        const anim = loading.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 450,
            easing: "ease-out",
        });
        anim.finished
            .then(() => {
                if (t === revealToken) loading.hidden = true;
            })
            .catch(() => {});
    }

    panel.hidden = false;

    const $ = (id) => document.getElementById(id);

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

    function canChangeWeather() {
        if (panel.hidden || departing || busy) {
            return false;
        }

        if (!room) return true;

        return socket.connected && room.hostId === socket.id && room.status === "waiting";
    }

    function currentWeather() {
        const mode = room ? room.weather : selectedWeather;

        return Object.hasOwn(ENVIRONMENTS, mode) ? mode : "day";
    }

    function renderWeather() {
        const mode = currentWeather();
        const label = "WEATHER: " + weatherNames[mode].toUpperCase();

        $("vx-weather").textContent = label;
        $("vx-room-weather").textContent = label;

        $("vx-weather").hidden = panel.dataset.screen !== "garage";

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

    weatherDialog.querySelector("[data-weather-close]").onclick = () => weatherDialog.close();

    for (const button of weatherDialog.querySelectorAll("[data-weather]")) {
        button.onclick = () => {
            const mode = button.dataset.weather;

            if (!canChangeWeather()) return;
            if (!Object.hasOwn(ENVIRONMENTS, mode)) return;

            weatherDialog.close();

            if (room) {
                request("room:setWeather", {
                    weather: mode,
                });
            } else {
                selectedWeather = mode;
                render();
            }
        };
    }

    // VX_GLOBAL_MAP_SELECTOR_V1
    //
    // One map selector controls the world used by Free Ride
    // and new multiplayer rooms.
    //
    // Existing multiplayer rooms remain host-controlled.

    const mapButton = $("vx-map-button");
    const mapMenu = $("vx-map-menu");

    function closeMapMenu() {
        mapMenu.hidden = true;
        mapButton.setAttribute("aria-expanded", "false");
    }

    function updateMapMenu() {
        const active = room?.map ?? selectedMap;

        mapMenu.querySelectorAll("[data-map]").forEach((button) => {
            button.classList.toggle("active", button.dataset.map === active);
        });
    }

    mapButton.onclick = (event) => {
        event.stopPropagation();

        if (room || busy || departing) return;

        const opening = mapMenu.hidden;

        if (opening) {
            updateMapMenu();
            mapMenu.hidden = false;
            mapButton.setAttribute("aria-expanded", "true");
        } else {
            closeMapMenu();
        }
    };

    // VX_MAP_SELECTION_NO_RELOAD_V1
    mapMenu.onclick = (event) => {
        const option = event.target.closest("[data-map]");

        if (!option) return;

        const nextMap = option.dataset.map;

        closeMapMenu();

        if (room || busy || departing || !Object.hasOwn(maps, nextMap)) {
            return;
        }

        rememberSelectedMap(nextMap);
        if (nextMap === "parking") screen("garage");

        // Selection is now UI state only.
        // Do NOT reload or rebuild the Three.js world here.
        render();
    };

    document.addEventListener("click", (event) => {
        if (!event.target.closest("#vx-map-control")) {
            closeMapMenu();
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeMapMenu();
        }
    });

    function screen(mode) {
        $("vx-console").hidden = mode !== "multi";
        panel.dataset.screen = mode;
        $("vx-weather").hidden = mode !== "garage";
        for (const id of ["vx-garage-tab", "vx-multi-tab"]) $(id).hidden = false;
        if (typeof showroom !== "undefined") render();
    }
    $("vx-garage-tab").onclick = () => screen("garage");
    // VX_SINGLE_REAL_LOADER_MULTIPLAYER_V4
    $("vx-multi-tab").onclick = () => {
        if (selectedMap === "parking") return;
        if (busy || departing) return;
        if (room) {
            screen("multi");
            return;
        }

        /*
         * Same world already active.
         */
        if (selectedMap === currentMap()) {
            screen("multi");

            // VX_MULTIPLAYER_WORLD_REQUEST_V1
            // Garage-first startup intentionally has no gameplay world.
            // Multiplayer needs the selected track before READY can be used.
            if (!worldReady) {
                worldLoadPercent = 0;
                render();

                console.info(
                    "[VelocityX] Multiplayer requesting world:",
                    selectedMap
                );

                window.dispatchEvent(
                    new CustomEvent("vx:load-world", {
                        detail: {
                            source: "multiplayer",
                            map: selectedMap,
                        },
                    })
                );
            }

            return;
        }

        departing = true;
        render();
        ++revealToken;

        loading.classList.remove("vx-loading-fade");

        loading.hidden = false;

        loading.querySelector("h1").textContent = mapName(selectedMap);

        loading.querySelector("[data-race-info]").textContent = "MULTIPLAYER";

        loading.querySelector("[data-loading-text]").textContent = "Preparing multiplayer world...";

        sessionStorage.setItem(
            "vx-gameplay-transition-v4",
            JSON.stringify({
                mode: "multiplayer",
                map: selectedMap,
            })
        );

        sessionStorage.setItem("vx-open-multiplayer-after-map-load", "1");

        const url = mapUrl(selectedMap);

        /*
         * Loader is already visible.
         *
         * Wait for a paint before changing document.
         */
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                location.replace(url.href);
            });
        });
    };
    let selected = null;
    let worldReady = false,
        departing = false;

    let worldLoadPercent = 0;

    window.addEventListener("vx:asset-progress", (event) => {
        if (worldReady) return;

        const percent = Number(event.detail?.percent);

        if (!Number.isFinite(percent)) return;

        worldLoadPercent = Math.max(
            worldLoadPercent,
            Math.min(100, percent)
        );

        render();
    });
    window.addEventListener("vx:world-ready", () => {
        worldReady = true;

        const openMultiplayer =
            sessionStorage.getItem("vx-open-multiplayer-after-map-load") === "1";

        if (openMultiplayer && currentMap() !== "parking") {
            sessionStorage.removeItem("vx-open-multiplayer-after-map-load");

            selectedMap = currentMap();

            rememberSelectedMap(selectedMap);

            requestAnimationFrame(() => {
                screen("multi");

                sessionStorage.removeItem("vx-gameplay-transition-v4");

                document.documentElement.classList.remove("vx-internal-game-load");

                hideLoading();
            });
        }

        render();
    });
    const showroom = installShowroom($("vx-showroom"), (car) => {
        if (room)
            request("room:car", { car }, () => {
                selected = car;
            });
        else {
            selected = car;
            render();
        }
    });
    screen("garage");
    function message(text) {
        $("vx-message").textContent = text;
    }

    function render() {
        renderWeather();

        // VX_GLOBAL_MAP_SELECTOR_V1
        const activeMap = room?.map ?? selectedMap;

        updateMapMenu();

        $("vx-map-button").disabled = !!room || busy || departing;

        const activeMapName = mapName(activeMap);
        const parking = activeMap === "parking";
        $("vx-multi-tab").disabled = parking || departing;

        const brandMap = panel.querySelector(".vx-brand small");

        if (brandMap) {
            brandMap.textContent = activeMapName;
        }

        $("vx-current-map").textContent = parking ? "CAR PARKING / PARKING LOT UF" : activeMapName;

        // VX_LOADING_MAP_TITLE_LOCK_V1
        // The match loader owns its map title.
        // Normal lobby renders must never rewrite it.
        const me = room?.players.find((p) => p.id === socket.id);
        const resultsOpen = document.getElementById("vx-final-results")?.hidden === false;
        const hideShowroomOnMobile =
            panel.dataset.screen === "multi" && matchMedia("(any-pointer: coarse)").matches;
        showroom.setState({
            selected: me?.car ?? selected,
            locked: busy || !!me?.ready || (!!room && room.status !== "waiting"),
            visible: !panel.hidden && !resultsOpen && !hideShowroomOnMobile,
        });
        $("vx-entry").hidden = !!room;
        $("vx-free").disabled = !!room || !selected || departing;
        $("vx-free").textContent = departing
            ? worldReady
                ? "PREPARING"
                : `LOADING MAP ${worldLoadPercent.toFixed(0)}%`
            : !selected
              ? "SELECT A CAR FIRST"
              : parking
                ? "START PARKING"
                : "FREE RIDE";
        $("vx-room").hidden = !room;

        $("vx-create").disabled = parking || busy || !socket.connected || !selected;
        $("vx-join").disabled = parking || busy || !socket.connected || !selected;
        $("vx-ready").disabled = busy || !socket.connected || !worldReady;
        $("vx-leave").disabled = busy || !socket.connected;

        if (!room) return;
        $("vx-start").hidden = room.hostId !== socket.id;
        $("vx-start").disabled =
            busy ||
            !worldReady ||
            room.status !== "waiting" ||
            room.players.length < 2 ||
            !room.players.every((p) => p.ready);
        $("vx-ready").disabled ||= room.status !== "waiting";

        $("vx-room-code").textContent = room.code;
        $("vx-count").textContent = `${room.players.length} / ${room.maxPlayers}`;

        $("vx-laps").value = String(room.laps);
        $("vx-laps").disabled = busy || room.hostId !== socket.id;

        const list = $("vx-players");
        list.replaceChildren();

        for (const player of room.players) {
            const row = document.createElement("div");
            row.className = "vx-driver-card";

            const info = document.createElement("div");
            info.className = "vx-driver-info";

            const nameRow = document.createElement("div");
            nameRow.className = "vx-driver-name-row";

            const name = document.createElement("strong");
            name.className = "vx-driver-name";
            name.textContent = player.callSign;

            const badges = document.createElement("div");
            badges.className = "vx-driver-badges";

            if (player.id === room.hostId) {
                const host = document.createElement("span");
                host.className = "vx-driver-badge host";
                host.textContent = "HOST";
                badges.appendChild(host);
            }

            if (player.id === socket.id) {
                const you = document.createElement("span");
                you.className = "vx-driver-badge you";
                you.textContent = "YOU";
                badges.appendChild(you);
            }

            nameRow.append(name, badges);

            const car = document.createElement("span");
            car.className = "vx-driver-car";
            car.textContent = showroom.name(player.car);

            info.append(nameRow, car);

            const status = document.createElement("span");
            status.className = "vx-driver-status " + (player.ready ? "ready" : "waiting");

            status.textContent = player.ready ? "READY" : "NOT READY";

            row.append(info, status);
            list.appendChild(row);
        }

        $("vx-ready").textContent = !worldReady
            ? "LOADING TRACK..."
            : me?.ready
              ? "NOT READY"
              : "READY";
    }

    $("vx-copy-room")?.addEventListener("click", async () => {
        if (!room?.code) return;

        try {
            await navigator.clipboard.writeText(room.code);

            const button = $("vx-copy-room");
            button.textContent = "COPIED";

            setTimeout(() => {
                if (button) button.textContent = "COPY";
            }, 1200);
        } catch {
            message("Could not copy room code.");
        }
    });
    function request(event, data, success) {
        if (currentMap() === "parking" || selectedMap === "parking" || busy || !socket.connected) {
            return;
        }

        busy = true;
        render();
        message("");

        const callback = (error, response) => {
            busy = false;

            if (error) {
                message("Server response timed out.");
            } else if (!response?.ok) {
                if (
                    event === "room:join" &&
                    response?.error === "MAP_MISMATCH" &&
                    ["chamonix", "pacific-rush"].includes(response.map)
                ) {
                    sessionStorage.setItem("vx-pending-room-join", JSON.stringify(data));
                    const url = new URL(location.href);
                    if (response.map === "pacific-rush")
                        url.searchParams.set("vxMap", "pacific-rush");
                    else url.searchParams.delete("vxMap");

                    location.replace(url);
                    return;
                }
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
        screen(room ? "multi" : "garage");
        document.body.classList.remove("vx-free-active");

        window.dispatchEvent(new Event("vx:lobby-open"));
        render();

        if (currentMap() !== "parking" && !panel.hidden && !socket.connected) {
            socket.connect();
        }
    });
    // VX_SINGLE_REAL_LOADER_FREE_RIDE_V4

    function showGameplayLoading(map, car) {
        ++revealToken;

        loading.classList.remove("vx-loading-fade");

        loading.hidden = false;

        loading.querySelector("h1").textContent = mapName(map);

        loading.querySelector("[data-race-info]").textContent =
            (map === "parking" ? "CAR PARKING / " : "FREE RIDE / ") + showroom.name(car);

        loading.querySelector("[data-loading-text]").textContent = "Preparing your vehicle...";
    }

    function enterFreeRide(car) {
        if (!car || departing) {
            return;
        }

        departing = true;

        showGameplayLoading(currentMap(), car);

        render();

        window.dispatchEvent(
            new CustomEvent("vx:free-drive", {
                detail: {
                    car,
                    weather: selectedWeather,

                    done(ok) {
                        departing = false;

                        sessionStorage.removeItem("vx-gameplay-transition-v4");

                        sessionStorage.removeItem("vx-free-after-map-load-v4");

                        document.documentElement.classList.remove("vx-internal-game-load");

                        if (ok) {
                            panel.hidden = true;

                            document.body.classList.add("vx-free-active");
                        } else {
                            message("Unable to start vehicle. Please retry.");
                        }

                        render();

                        requestAnimationFrame(() => requestAnimationFrame(() => revealWorld()));
                    },
                },
            })
        );
    }

    $("vx-free").onclick = () => {
        if (room) {
            message("Leave the room before entering free roam.");

            return;
        }

        if (!selected || departing) {
            return;
        }

        /*
         * The REAL match loader becomes visible first.
         */
        showGameplayLoading(selectedMap, selected);

        /*
         * Same world:
         * no navigation required.
         */
        if (selectedMap === currentMap()) {
            if (worldReady) {
                enterFreeRide(selected);

                return;
            }

            departing = true;
            worldLoadPercent = 0;

            sessionStorage.setItem(
                "vx-free-after-map-load-v4",
                JSON.stringify({
                    map: selectedMap,
                    car: selected,
                    weather: selectedWeather,
                })
            );

            render();

            window.dispatchEvent(
                new CustomEvent("vx:load-world", {
                    detail: {
                        mode: selectedMap === "parking" ? "parking" : "free",
                        map: selectedMap,
                        car: selected,
                        weather: selectedWeather,
                    },
                })
            );

            return;
        }

        /*
         * Different map.
         *
         * Save only the gameplay continuation state.
         * There is NO second/fake loading screen.
         */
        departing = true;
        render();
        sessionStorage.setItem(
            "vx-gameplay-transition-v4",
            JSON.stringify({
                mode: selectedMap === "parking" ? "parking" : "free",
                map: selectedMap,
                car: selected,
                carName: showroom.name(selected),
                weather: selectedWeather,
            })
        );

        sessionStorage.setItem(
            "vx-free-after-map-load-v4",
            JSON.stringify({
                map: selectedMap,
                car: selected,
                weather: selectedWeather,
            })
        );

        const url = mapUrl(selectedMap);

        /*
         * Ensure browser paints the real loader
         * before navigation starts.
         */
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                location.replace(url.href);
            });
        });
    };

    // ========================================================
    // CONTINUE FREE RIDE AFTER DESTINATION WORLD IS READY
    // ========================================================

    (() => {
        const raw = sessionStorage.getItem("vx-free-after-map-load-v4");

        if (!raw) return;

        let pending;

        try {
            pending = JSON.parse(raw);
        } catch {
            sessionStorage.removeItem("vx-free-after-map-load-v4");

            sessionStorage.removeItem("vx-gameplay-transition-v4");

            return;
        }

        if (!pending || pending.map !== currentMap()) {
            return;
        }

        if (["day", "night", "evening", "snow", "rain"].includes(pending.weather)) {
            selectedWeather = pending.weather;
        }

        let continueTraceLogged = false;

        const continueFreeRide = () => {
            if (!continueTraceLogged) {
                continueTraceLogged = true;

                console.info(
                    "[VX CONTINUE] started",
                    "worldReady:", worldReady,
                    "departing:", departing,
                    "pendingCar:", pending.car,
                    "selected:", selected
                );
            }

            if (!worldReady) {
                requestAnimationFrame(continueFreeRide);

                return;
            }

            console.info("[VX CONTINUE] world is ready");

            const car = pending.car || selected;

            if (!car) {
                console.info("[VX CONTINUE] waiting for car");

                requestAnimationFrame(continueFreeRide);

                return;
            }

            console.info("[VX CONTINUE] car ready:", car);

            selected = car;

            selectedMap = currentMap();

            rememberSelectedMap(selectedMap);

            sessionStorage.removeItem("vx-free-after-map-load-v4");

            showGameplayLoading(selectedMap, car);

            departing = false;

            console.info(
                "[VX CONTINUE] calling enterFreeRide",
                "departing:", departing,
                "car:", car
            );

            enterFreeRide(car);

            console.info("[VX CONTINUE] enterFreeRide returned");
        };

        console.info("[VX CONTINUE] scheduling continuation");

        requestAnimationFrame(continueFreeRide);
    })();
    socket.on("connect", () => {
        $("vx-connection").textContent = "Server connected";
        $("vx-connection").style.color = "#66e6a5";
        message("");
        const pendingRaw = sessionStorage.getItem("vx-pending-room-join");
        if (pendingRaw) {
            sessionStorage.removeItem("vx-pending-room-join");
            try {
                const pending = JSON.parse(pendingRaw);
                pending.map = currentMap();
                request("room:join", pending);
            } catch {}
        }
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

    socket.on("room:update", (data) => {
        if (!data.players.some((p) => p.id === socket.id)) return;
        room = data;
        render();
    });

    $("vx-create").onclick = () => {
        request("room:create", {
            callSign: $("vx-callsign").value.trim(),
            car: selected,
            laps: 3,
            weather: selectedWeather,
            map: selectedMap,
        });
    };

    $("vx-join").onclick = () => {
        request("room:join", {
            callSign: $("vx-callsign").value.trim(),
            car: selected,
            code: $("vx-code").value.trim().toUpperCase(),
            map: selectedMap,
        });
    };

    $("vx-ready").onclick = () => {
        const me = room?.players.find((p) => p.id === socket.id);
        if (me) request("room:ready", { ready: !me.ready });
    };

    $("vx-laps").onchange = () => {
        request("room:setLaps", {
            laps: Number($("vx-laps").value),
        });
    };

    $("vx-start").onclick = () => request("race:start", undefined);
    socket.on("race:prepare", (d) => {
        loadingId = d.id;
        ++revealToken;
        loading.hidden = false;
        loading.querySelector("[data-race-info]").textContent =
            d.laps + " LAPS / " + d.players.length + " DRIVERS";
        panel.hidden = true;
        render();
    });
    socket.on("race:go", (d) => {
        if (loadingId !== d.id) return;
        loading.querySelector("[data-loading-text]").textContent = "Grid ready";
        requestAnimationFrame(() =>
            requestAnimationFrame(() => {
                if (loadingId === d.id) revealWorld();
            })
        );
    });
    socket.on("race:abort", (reason) => {
        hideLoading();
        panel.hidden = false;
        message(reason);
        render();
    });
    socket.on("race:results", (d) => {
        if (d.complete) {
            hideLoading();
            message("Race completed. Ready up for a rematch.");
            if (document.getElementById("vx-final-results")?.hidden !== false) {
                panel.hidden = false;
                render();
            }
        }
    });
    socket.on("disconnect", () => {
        if (loadingId) {
            hideLoading();
            panel.hidden = false;
            render();
        }
    });
    $("vx-leave").onclick = () => {
        request("room:leave", undefined, () => {
            room = null;
            message("You left the room.");
        });
    };

    render();
    const fullscreenButton = $("vx-fullscreen");

    function updateFullscreenButton() {
        const active = Boolean(document.fullscreenElement);

        fullscreenButton.classList.toggle("is-fullscreen", active);

        fullscreenButton.title = active ? "Exit fullscreen" : "Enter fullscreen";

        fullscreenButton.setAttribute(
            "aria-label",
            active ? "Exit fullscreen" : "Enter fullscreen"
        );
    }

    async function enterFullscreen() {
        if (document.fullscreenElement) return true;

        try {
            await document.documentElement.requestFullscreen();
            return true;
        } catch (error) {
            console.warn("[VelocityX] Browser blocked automatic fullscreen:", error);

            return false;
        }
    }

    fullscreenButton.addEventListener("click", async (event) => {
        event.preventDefault();
        event.stopPropagation();

        try {
            if (document.fullscreenElement) {
                await document.exitFullscreen();
            } else {
                await enterFullscreen();
            }
        } catch (error) {
            console.warn("[VelocityX] Fullscreen toggle failed:", error);
        }

        updateFullscreenButton();
    });

    document.addEventListener("fullscreenchange", updateFullscreenButton);

    updateFullscreenButton();

    // Browsers require a user gesture before fullscreen is allowed.
    // Therefore the first click/tap anywhere in the lobby attempts
    // to put VelocityX into fullscreen automatically.
    const autoFullscreen = async () => {
        if (!document.fullscreenElement) {
            await enterFullscreen();
        }

        document.removeEventListener("pointerdown", autoFullscreen);
    };

    document.addEventListener("pointerdown", autoFullscreen, { once: true });
    installLobbyAudio(panel, socket);
    if (currentMap() === "parking") {
        $("vx-connection").textContent = "Single player";
        sessionStorage.removeItem("vx-open-multiplayer-after-map-load");
        sessionStorage.removeItem("vx-pending-room-join");
    } else {
        socket.connect();
    }
}
