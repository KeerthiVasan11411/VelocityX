import { io } from "socket.io-client";

export const socket = io(
    import.meta.env.DEV ? `${location.protocol}//${location.hostname}:3000` : location.origin,
    {
        autoConnect: false,
        transports: ["websocket", "polling"],
        reconnection: true,
        timeout: 20000
    }
);
