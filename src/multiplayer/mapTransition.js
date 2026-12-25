export const MAPS = Object.freeze({ chamonix: "CHAMONIX ALPS", "pacific-rush": "PACIFIC RUSH" });

export function validMap(map) {
    return Object.hasOwn(MAPS, map);
}

export function mapFromUrl(url) {
    const map = new URL(url).searchParams.get("vxMap");
    return validMap(map) ? map : "chamonix";
}

export function mapUrl(url, map) {
    if (!validMap(map)) throw Error("Invalid map");
    const target = new URL(url);
    if (map === "pacific-rush") target.searchParams.set("vxMap", map);
    else target.searchParams.delete("vxMap");
    return target;
}

// A runtime is immutable after its import has been requested, even if the
// request has not completed yet. Change the URL in-place only BEFORE import.
// A document replacement must happen before joining/creating a room so the
// existing Socket.IO membership is never accidentally destroyed.
export function mapLoadAction(requestedMap, targetMap, failed = false) {
    if (!validMap(targetMap)) throw Error("Invalid map");
    if (failed || (requestedMap && requestedMap !== targetMap)) return "navigate";
    return requestedMap ? "reuse" : "initialize";
}

export function roomTransition(event, data) {
    if (!["room:create", "room:join"].includes(event) || !validMap(data?.map))
        throw Error("Invalid room transition");
    return { mode: "multiplayer", map: data.map, request: { event, data } };
}

export function pendingRoomRequest(transition) {
    const { request, map, mode } = transition ?? {};
    if (mode !== "multiplayer" || !validMap(map) ||
        !["room:create", "room:join"].includes(request?.event) || request.data?.map !== map) return null;
    return request;
}
