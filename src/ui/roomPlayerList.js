export function renderRoomPlayerList(list, players, hostId, currentPlayerId, getCarName) {
    if (!list) {
        throw new Error("VelocityX room player list element was not found.");
    }

    list.replaceChildren();

    for (const player of players) {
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

        if (player.id === hostId) {
            const host = document.createElement("span");
            host.className = "vx-driver-badge host";
            host.textContent = "HOST";
            badges.appendChild(host);
        }

        if (player.id === currentPlayerId) {
            const you = document.createElement("span");
            you.className = "vx-driver-badge you";
            you.textContent = "YOU";
            badges.appendChild(you);
        }

        nameRow.append(name, badges);

        const car = document.createElement("span");
        car.className = "vx-driver-car";
        car.textContent = getCarName(player.car);

        info.append(nameRow, car);

        const status = document.createElement("span");
        status.className = "vx-driver-status " + (player.ready ? "ready" : "waiting");
        status.textContent = player.ready ? "READY" : "NOT READY";

        row.append(info, status);
        list.appendChild(row);
    }
}
