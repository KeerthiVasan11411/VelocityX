import { VEHICLE_SPECS } from "../src/vehicles/vehicleConfig.js";
import { installRaceEvents, abortRace, departRace } from "./raceEvents.js";
import express from "express";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { Server } from "socket.io";
import {
    MAX_PLAYERS,
    clearReady,
    generateRoomCode,
    publicRoom,
    validCallSign,
    validLaps,
    validMap,
    validWeather,
} from "./roomState.js";

const app = express();
const httpServer = createServer(app);

const configuredOrigins = new Set(
    String(process.env.CORS_ORIGINS || "")
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean)
);

function isAllowedOrigin(origin) {
    if (!origin) return true;

    try {
        const url = new URL(origin);
        const hostname = url.hostname;

        const isLocal =
            hostname === "localhost" ||
            hostname === "127.0.0.1" ||
            hostname === "::1" ||
            hostname.startsWith("192.168.") ||
            hostname.startsWith("10.") ||
            /^172\.(1[6-9]|2\d|3[01])\./.test(hostname);

        return isLocal || configuredOrigins.has(origin);
    } catch {
        return false;
    }
}

const io = new Server(httpServer, {
    cors: {
        origin(origin, callback) {
            callback(null, isAllowedOrigin(origin));
        },
        methods: ["GET", "POST"],
    },
    maxHttpBufferSize: 16384,
});

const PORT = Number(process.env.PORT || 3000);
const rooms = new Map();

function broadcastRoom(room) {
    io.to(room.code).emit("room:update", publicRoom(room));
}

function getRoom(socket) {
    return rooms.get(socket.data.roomCode);
}

function clearReady(room) {
    for (const player of room.players.values()) {
        player.ready = false;
    }
}

function leaveRoom(socket) {
    const room = getRoom(socket);

    if (!room) return;

    if (room.status === "running") departRace(room, io, socket.id, clearReady);
    else if (room.status !== "waiting") abortRace(room, io, "A player left the race.");
    room.players.delete(socket.id);

    socket.leave(room.code);
    delete socket.data.roomCode;

    if (room.players.size === 0) {
        rooms.delete(room.code);
        return;
    }

    if (room.hostId === socket.id) {
        room.hostId = room.players.keys().next().value;
    }

    broadcastRoom(room);
}

app.get("/health", (req, res) => {
    res.json({
        status: "online",
        game: "VelocityX",
        multiplayer: "online",
        activeRooms: rooms.size,
        connectedPlayers: io.engine.clientsCount,
    });
});

io.on("connection", (socket) => {
    console.log("CONNECTED:", socket.id);

    socket.on("room:create", (data, ack) => {
        if (typeof ack !== "function") return;

        if (!Object.hasOwn(VEHICLE_SPECS, data?.car ?? ""))
            return ack({ ok: false, error: "Select a vehicle." });
        if (!validCallSign(data?.callSign)) {
            return ack({
                ok: false,
                error: "Invalid call sign.",
            });
        }

        const laps = data.laps ?? 3;

        const weather = data.weather ?? "day";

        const map = validMap(data?.map) ? data.map : "chamonix";

        if (!validWeather(weather)) {
            return ack({
                ok: false,
                error: "Invalid weather selection.",
            });
        }

        if (!validLaps(laps)) {
            return ack({
                ok: false,
                error: "Lap count must be 1 to 5.",
            });
        }

        leaveRoom(socket);

        const code = generateRoomCode(rooms);

        const room = {
            code,
            hostId: socket.id,
            laps,
            weather,
            map,
            status: "waiting",
            players: new Map(),
        };

        room.players.set(socket.id, {
            id: socket.id,
            callSign: data.callSign.trim(),
            ready: false,
            car: data.car,
        });

        rooms.set(code, room);

        socket.join(code);
        socket.data.roomCode = code;

        ack({
            ok: true,
            room: publicRoom(room),
        });

        broadcastRoom(room);

        console.log("ROOM CREATED:", code);
    });

    socket.on("room:join", (data, ack) => {
        if (typeof ack !== "function") return;

        if (!Object.hasOwn(VEHICLE_SPECS, data?.car ?? ""))
            return ack({ ok: false, error: "Select a vehicle." });
        if (!validCallSign(data?.callSign)) {
            return ack({
                ok: false,
                error: "Invalid call sign.",
            });
        }

        const code = String(data?.code ?? "")
            .trim()
            .toUpperCase();

        const room = rooms.get(code);

        if (!room) {
            return ack({
                ok: false,
                error: "Room not found.",
            });
        }

        if (getRoom(socket) === room) {
            return ack({
                ok: false,
                error: "Already in this room.",
            });
        }

        if (room.status !== "waiting") {
            return ack({
                ok: false,
                error: "Race already started.",
            });
        }

        if (room.players.size >= MAX_PLAYERS) {
            return ack({
                ok: false,
                error: "Room is full.",
            });
        }

        if (validMap(data?.map) && data.map !== room.map) {
            return ack({ ok: false, error: "MAP_MISMATCH", map: room.map });
        }

        const callSign = data.callSign.trim();

        const duplicate = [...room.players.values()].some(
            (player) => player.callSign.toLowerCase() === callSign.toLowerCase()
        );

        if (duplicate) {
            return ack({
                ok: false,
                error: "Call sign already taken.",
            });
        }

        leaveRoom(socket);

        room.players.set(socket.id, {
            id: socket.id,
            callSign,
            ready: false,
            car: data.car,
        });

        socket.join(code);
        socket.data.roomCode = code;

        clearReady(room);

        ack({
            ok: true,
            room: publicRoom(room),
        });

        broadcastRoom(room);
    });

    socket.on("room:setLaps", (data, ack) => {
        if (typeof ack !== "function") return;

        const room = getRoom(socket);

        if (!room || room.hostId !== socket.id) {
            return ack({
                ok: false,
                error: "Only the host can change laps.",
            });
        }

        if (room.status !== "waiting") {
            return ack({
                ok: false,
                error: "Race settings are locked.",
            });
        }

        if (!validLaps(data?.laps)) {
            return ack({
                ok: false,
                error: "Lap count must be 1 to 5.",
            });
        }

        room.laps = data.laps;

        clearReady(room);
        broadcastRoom(room);

        ack({ ok: true });
    });

    socket.on("room:setWeather", (data, ack) => {
        if (typeof ack !== "function") return;

        const room = getRoom(socket);

        if (!room || room.hostId !== socket.id) {
            return ack({
                ok: false,
                error: "Only the host can change weather.",
            });
        }

        if (room.status !== "waiting") {
            return ack({
                ok: false,
                error: "Weather is locked during the race.",
            });
        }

        if (!validWeather(data?.weather)) {
            return ack({
                ok: false,
                error: "Invalid weather selection.",
            });
        }

        if (room.weather !== data.weather) {
            room.weather = data.weather;
            clearReady(room);
            broadcastRoom(room);
        }

        ack({
            ok: true,
            room: publicRoom(room),
        });
    });

    socket.on("room:ready", (data, ack) => {
        if (typeof ack !== "function") return;

        const room = getRoom(socket);

        if (!room || room.status !== "waiting") {
            return ack({
                ok: false,
                error: "Room unavailable.",
            });
        }

        if (typeof data?.ready !== "boolean") {
            return ack({
                ok: false,
                error: "Invalid ready status.",
            });
        }

        room.players.get(socket.id).ready = data.ready;

        broadcastRoom(room);

        ack({ ok: true });
    });

    socket.on("room:car", (data, ack) => {
        if (typeof ack !== "function") return;
        const room = getRoom(socket),
            me = room?.players.get(socket.id);
        if (
            !me ||
            room.status !== "waiting" ||
            me.ready ||
            !Object.hasOwn(VEHICLE_SPECS, data?.car ?? "")
        )
            return ack({ ok: false, error: "Unready before changing vehicles." });
        me.car = data.car;
        broadcastRoom(room);
        ack({ ok: true });
    });
    installRaceEvents(socket, { io, getRoom, broadcastRoom, clearReady });
    socket.on("room:leave", (ack) => {
        leaveRoom(socket);

        if (typeof ack === "function") {
            ack({ ok: true });
        }
    });

    socket.on("disconnect", () => {
        leaveRoom(socket);

        console.log("DISCONNECTED:", socket.id);
    });
});

app.use(express.static(fileURLToPath(new URL("../dist/", import.meta.url))));

httpServer.listen(PORT, "0.0.0.0", () => {
    console.log("==============================");
    console.log("VELOCITYX MULTIPLAYER SERVER");
    console.log("Status: ONLINE");
    console.log("Port:", PORT);
    console.log("Maximum players per room:", MAX_PLAYERS);
    console.log("Supported laps: 1-5");
    console.log("==============================");
});
