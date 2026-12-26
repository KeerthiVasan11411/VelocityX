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
