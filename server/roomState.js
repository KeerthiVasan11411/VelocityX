import { randomInt } from "node:crypto";
import { ENVIRONMENTS } from "../src/environment/environmentConfig.js";

export const MAX_PLAYERS = 8;

export function generateRoomCode(rooms) {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

    let code;

    do {
        code = Array.from({ length: 6 }, () => chars[randomInt(chars.length)]).join("");
    } while (rooms.has(code));

    return code;
}

export function validCallSign(value) {
    return typeof value === "string" && /^[a-zA-Z0-9 _-]{2,16}$/.test(value.trim());
}

export function validLaps(value) {
    return Number.isInteger(value) && value >= 1 && value <= 5;
}

export function validMap(value) {
    return value === "chamonix" || value === "pacific-rush";
}

export function validWeather(value) {
    return typeof value === "string" && Object.hasOwn(ENVIRONMENTS, value);
}

export function publicRoom(room) {
    return {
        code: room.code,
        hostId: room.hostId,
        laps: room.laps,
        weather: room.weather,
        map: room.map,
        status: room.status,
        maxPlayers: MAX_PLAYERS,
        players: [...room.players.values()],
    };
}

export function clearReady(room) {
    for (const player of room.players.values()) {
        player.ready = false;
    }
}
