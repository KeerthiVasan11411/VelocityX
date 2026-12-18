import { PARKING_TYPES, PARKING_DIFFICULTIES, evaluateParkingPose } from "./parkingChallenges.js";

export function createParkingSession(track, { traffic = null, random = Math.random } = {}) {
    let type = "forward";
    let difficulty = "hard";
    let mission = 1;
    let selectedBayId = null;
    let remainingBays = [];
    let lastCompletedBay = null;
    let elapsed = 0;
    let hold = 0;
    let active = false;
    let state = {};

    function resetAttempt() {
        elapsed = hold = 0;
        state = {
            type,
            difficulty,
            mission,
            bay: null,
            status: type === "practice" ? "practice" : "approach",
            hold: 0,
            result: null,
            pose: null,
        };
    }

    function select(nextType, nextDifficulty = difficulty) {
        if (nextType !== "practice" && !Object.hasOwn(PARKING_TYPES, nextType)) return false;
        if (!Object.hasOwn(PARKING_DIFFICULTIES, nextDifficulty)) return false;
        type = nextType;
        difficulty = nextDifficulty;
        mission = 1;
        selectedBayId = null;
        remainingBays = [];
        lastCompletedBay = null;
        resetAttempt();
        return true;
    }

    function finish(outcome, reason = "") {
        if (state.result) return;
        state.result = { outcome, reason, time: elapsed, mission };
        state.status = outcome === "success" ? "complete" : "failed";
        if (outcome === "failed") state.hold = 0;
    }

    // Randomize a complete bag of fitting spaces, not a new number on every
    // frame. Retries keep their selected bay, and a fresh bag cannot begin
    // with the bay just completed when another choice exists.
    function prepare(size) {
        if (!active || type === "practice") {
            traffic?.setTarget(null, active && type === "practice");
            return;
        }
        if (state.bay || state.result || state.status === "unavailable") return;
        const fitting = track.fittingParkingBays(size);
        if (!fitting.length) {
            state.status = "unavailable";
            traffic?.setTarget(null, true);
            return;
        }
        const byId = new Map(fitting.map((bay) => [bay.id, bay]));
        if (!byId.has(selectedBayId)) {
            remainingBays = remainingBays.filter((id) => byId.has(id));
            if (!remainingBays.length) {
                remainingBays = [...byId.keys()];
                for (let i = remainingBays.length - 1; i > 0; i--) {
                    const j = Math.floor(random() * (i + 1));
                    [remainingBays[i], remainingBays[j]] = [remainingBays[j], remainingBays[i]];
                }
                if (remainingBays.length > 1 && remainingBays[0] === lastCompletedBay) {
                    [remainingBays[0], remainingBays[1]] = [remainingBays[1], remainingBays[0]];
                }
            }
            selectedBayId = remainingBays.shift();
        }
        state.bay = {
            ...byId.get(selectedBayId),
            heading: type === "reverse" ? Math.PI : 0,
        };
        traffic?.setTarget(state.bay.id);
    }

    function update(dt, pose) {
        if (!active || !pose || type === "practice" || state.result || state.status === "unavailable") return;
        prepare(pose.size);
        if (!state.bay) return;

        const rules = PARKING_DIFFICULTIES[difficulty];
        const step = Math.max(0, Math.min(dt, 0.05));
        elapsed += step;
        const current = evaluateParkingPose(state.bay, pose, rules);
        state.pose = current;
        // VX_V1420_IDLE_CONFIRMATION

        const REQUIRED_IDLE_TIME = 2.0;

        // Allow insignificant physics and suspension movement.
        const horizontalSpeed = Math.hypot(
            pose.velocity.x,
            pose.velocity.z
        );

        const yawSpeed = Math.abs(
            pose.angularVelocity.y
        );

        const idle =
            horizontalSpeed <= 0.15 &&
            yawSpeed <= 0.10;

        // Entire vehicle must remain inside the box.
        if (!current.inside) {
            hold = 0;
            state.hold = 0;
            state.status = "approach";
            return;
        }

        // Reset confirmation if the vehicle moves.
        if (!idle) {
            hold = 0;
            state.hold = 0;
            state.status = "stop";
            return;
        }

        // Vehicle is fully contained and stationary.

        hold = Math.min(
            REQUIRED_IDLE_TIME,
            hold + step
        );

        state.status = "holding";

        state.hold = Math.min(
            1,
            hold / REQUIRED_IDLE_TIME
        );

        if (hold + 1e-6 >= REQUIRED_IDLE_TIME) {
            state.hold = 1;
            finish("success");
        }
    }

    resetAttempt();
    return {
        mode: "parking",
        online: false,
        get locked() {
            return !!state.result;
        },
        get state() {
            return state;
        },
        select,
        next() {
            if (state.result?.outcome !== "success") return false;
            lastCompletedBay = state.bay.id;
            mission++;
            selectedBayId = null;
            type = type === "forward" ? "reverse" : "forward";
            resetAttempt();
            return true;
        },
        setFreeMode() {
            active = true;
            select("forward", "hard");
        },
        reset: resetAttempt,
        stop() {
            active = false;
            resetAttempt();
            traffic?.setTarget(null);
        },
        tick() {},
        prepare,
        update,
        recoveryToken() {
            return null;
        },
        onContact(horizontalImpulse) {
            if (!active || type === "practice" || state.result || !state.bay) return;
            if (horizontalImpulse >= 0.025) finish("failed", "Vehicle collision");
        },
        onParkedCarContact() {
            if (!active || type === "practice" || state.result || !state.bay) return;
            finish("failed", "Hit a parked vehicle");
        },
        onRecovery() {
            if (!active || type === "practice" || state.result || !state.bay) return;
            finish("failed", "Vehicle recovery was required");
        },
    };
}
