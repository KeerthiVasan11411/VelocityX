import { PARKING_TYPES, PARKING_DIFFICULTIES } from "./parkingChallenges.js";

const titleCase = (name) => name[0].toUpperCase() + name.slice(1);

function headingHint(angle) {
    const degrees = (((angle * 180) / Math.PI + 540) % 360) - 180;
    if (Math.abs(degrees) < 35) return "ahead";
    if (Math.abs(degrees) >= 145) return "behind";
    return degrees < 0 ? "left" : "right";
}

export function installParkingHUD(root) {
    const panel = document.createElement("section");
    panel.id = "vx-parking-challenge";
    panel.innerHTML = `
        <div class="vx-parking-header">
            <strong data-parking-title></strong>
            <button type="button" data-action="parking">MISSIONS</button>
        </div>
        <small data-parking-detail></small>
        <div data-parking-status role="status"></div>
        <progress data-parking-hold value="0" max="1" aria-label="Stationary hold"></progress>
`;
    root.append(panel);

    const style = document.createElement("style");
    style.textContent = `
        #vx-parking-challenge {
            position:absolute;top:max(15px,env(safe-area-inset-top));left:50%;
            transform:translateX(-50%);width:min(360px,31vw);
            padding:10px 12px;box-sizing:border-box;display:grid;gap:6px;
            color:#f4f7f9;background:#111b23df;border:1px solid #ffffff2e;
            border-top:2px solid #ffba52;border-radius:5px;
            font:500 13px/1.3 "Barlow Condensed",sans-serif;text-shadow:none;
        }
        #vx-parking-challenge .vx-parking-header {
            display:flex;align-items:center;justify-content:space-between;gap:6px;
        }
        #vx-parking-challenge [data-parking-title] {
            font:800 12px/1.3 "Orbitron Variable",sans-serif;text-transform:uppercase;
            color:#ffcf84;letter-spacing:.025em;
        }
        #vx-parking-challenge button {
            padding:6px 8px;min-height:30px;font:700 9px "Orbitron Variable",sans-serif;
        }
        #vx-parking-challenge small {font-size:12px;color:#b7c5ce}
        #vx-parking-challenge progress {
            width:100%;height:5px;accent-color:#70efaa;
        }
        #vx-menu-content .vx-parking-popup {
            display:grid;gap:14px;padding:20px 0;color:white;text-align:center;
        }
        #vx-menu-content .vx-parking-popup .vx-result-mark {
            display:grid;place-items:center;width:58px;height:58px;margin:0 auto;
            border-radius:50%;border:2px solid var(--result-color);color:var(--result-color);
            font:900 29px/1 "Barlow Condensed",sans-serif;
            background:#101820aa;
        }
        #vx-menu-content .vx-parking-popup h1 {
            color:var(--result-color);font-size:clamp(20px,4.5vw,30px);margin:0;
        }
        #vx-menu-content .vx-parking-popup p {margin:0;color:#d9e2e8}
        #vx-menu-content .vx-parking-popup small {color:#aebfca}
        #vx-menu-content .vx-parking-popup button {text-align:center}
        #vx-menu-content .vx-parking-popup button.vx-result-primary {
            background:var(--result-color);color:#101820;border-color:transparent;
        }
        #vx-menu-content .vx-parking-popup button.vx-result-primary:hover {
            filter:brightness(1.1);
        }
        #vx-menu-content .vx-parking-popup[data-outcome="success"] {--result-color:#70efaa}
        #vx-menu-content .vx-parking-popup[data-outcome="failed"] {--result-color:#ff756b}
        body.vx-menu-open #vx-parking-challenge {display:none}
        @media(max-width:1350px) {
            #vx-parking-challenge {top:max(66px,calc(env(safe-area-inset-top) + 55px));width:min(340px,58vw)}
        }
        @media(max-height:500px),(pointer:coarse) {
            #vx-parking-challenge {top:max(53px,calc(env(safe-area-inset-top) + 48px));
                width:min(310px,49vw);padding:6px 8px;gap:3px;font-size:12px}
            #vx-parking-challenge [data-parking-title] {font-size:10px}
            #vx-parking-challenge small {font-size:10px}
            #vx-parking-challenge button {padding:4px 6px;min-height:26px;font-size:8px}
        }
        @media(max-width:600px) and (orientation:portrait) {
            #vx-parking-challenge {width:min(340px,92vw);top:max(65px,calc(env(safe-area-inset-top) + 60px))}
        }`;
    document.head.append(style);

    const el = (name) => panel.querySelector("[data-parking-" + name + "]");
    const fields = Object.fromEntries(
        ["title", "detail", "status", "hold"].map(
            (name) => [name, el(name)],
        ),
    );
    let previous = null;
    let timer = 0;
    const set = (key, value) => {
        if (fields[key].textContent !== value) fields[key].textContent = value;
    };

    return {
        update(dt, state) {
            timer += dt;
            const change = previous !== state || panel.dataset.status !== state.status;
            if (!change && timer < 0.1) return;
            timer = 0;
            previous = state;
            panel.dataset.status = state.status;

            const practice = state.type === "practice";
            const result = state.result;
            const pose = state.pose;
            set("title", practice ? "Parking practice" : `Mission ${state.mission} · ${PARKING_TYPES[state.type].label}`);
            set(
                "detail",
                practice
                    ? ""
                    : (state.bay ? `Bay ${state.bay.id} · ` : "") + titleCase(state.difficulty) +
                          (pose && !result
                              ? ` · ${Math.round(pose.distance)} m · ${headingHint(pose.bearing)}`
                              : ""),
            );
            set(
                "status",
                {
                    practice: "Choose a mission when ready.",
                    approach: PARKING_TYPES[state.type]?.instruction,
                    stop: "Brake gently and remain stationary.",
                    exit: "Drive out into the aisle and park again.",
                    holding: "Hold still to complete.",
                    complete: "Parking complete",
                    failed: "Mission failed",
                    unavailable:
                        "This vehicle is too large for the painted bays. Choose a smaller car.",
                }[state.status] ?? "",
            );
            fields.hold.hidden = practice || !!result || state.status === "unavailable";
            fields.hold.value = state.hold;
        },
    };
}

export function parkingMenu(race) {
    const { type, difficulty } = race.state;
    const options = (items, selected) =>
        Object.entries(items)
            .map(
                ([key, value]) =>
                    `<option value="${key}"${key === selected ? " selected" : ""}>${value}</option>`,
            )
            .join("");
    return `
        <h1>PARKING MISSIONS</h1>
        <label>Manoeuvre<select id="vx-parking-type">${options(
            Object.fromEntries(
                Object.entries(PARKING_TYPES).map(([key, value]) => [key, value.label]),
            ),
            type === "practice" ? "forward" : type,
        )}</select></label>
        <label>Difficulty<select id="vx-parking-difficulty">${options(
            Object.fromEntries(
                Object.keys(PARKING_DIFFICULTIES).map((key) => [key, titleCase(key)]),
            ),
            difficulty,
        )}</select></label>
        <small>Park the entire car within the original painted bay and stop.
            A collision or recovery ends the mission. Complete each mission to unlock the next one.</small>
        <button data-action="parking-start">START / RESTART MISSION</button>
        <button data-action="parking-practice">FREE PRACTICE</button>
        <button data-action="main">BACK</button>`;
}

export function parkingResultMenu(result) {
    const success = result.outcome === "success";
    return `
        <section class="vx-parking-popup" data-outcome="${result.outcome}" role="alertdialog" aria-modal="true" aria-labelledby="vx-result-title">
            <div class="vx-result-mark" aria-hidden="true">${success ? "✓" : "!"}</div>
            <small>MISSION ${result.mission}</small>
            <h1 id="vx-result-title">MISSION ${success ? "SUCCESS" : "FAILED"}</h1>
            <p>${success ? "Successfully parked without a collision." : result.reason + ". Try again."}</p>
            ${success
                ? '<small id="vx-next-countdown" aria-live="off">Next mission in 3 s</small><button class="vx-result-primary" data-action="parking-next">NEXT MISSION</button>'
                : '<button class="vx-result-primary" data-action="parking-retry">PLAY AGAIN</button>'}
            <button data-action="parking-quit">QUIT</button>
        </section>`;
}

export function drawParkingMapTarget(ctx, state, px, pz, scale) {
    if (!state.bay) return;
    const bay = state.bay;
    ctx.save();
    ctx.translate(px(bay), pz(bay));
    ctx.rotate(-bay.heading);
    ctx.fillStyle = state.result?.outcome === "failed" ? "#ff756b" :
        state.result?.outcome === "success" ? "#70efaa" : "#ffba52";
    ctx.strokeStyle = "#17232a";
    ctx.lineWidth = 4;
    const width = bay.width * scale;
    const length = bay.length * scale;
    ctx.fillRect(-width / 2, -length / 2, width, length);
    ctx.strokeRect(-width / 2, -length / 2, width, length);
    ctx.restore();
}
