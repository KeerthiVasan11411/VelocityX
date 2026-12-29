export function createRoadSurface(track, cellSize = 24) {
    const roadCells = new Map();

    for (const tri of track.roadTriangles) {
        const [a, b, c] = tri;
        for (
            let x = Math.floor(Math.min(a.x, b.x, c.x) / cellSize);
            x <= Math.floor(Math.max(a.x, b.x, c.x) / cellSize);
            x++
        ) {
            for (
                let z = Math.floor(Math.min(a.z, b.z, c.z) / cellSize);
                z <= Math.floor(Math.max(a.z, b.z, c.z) / cellSize);
                z++
            ) {
                const key = x + "," + z;
                if (!roadCells.has(key)) roadCells.set(key, []);
                roadCells.get(key).push(tri);
            }
        }
    }

    return function roadHeight(x, z, y) {
        let best = null;
        let error = Infinity;

        for (const [a, b, c] of roadCells.get(
            Math.floor(x / cellSize) + "," + Math.floor(z / cellSize)
        ) || []) {
            const den = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
            if (Math.abs(den) < 1e-8) continue;

            const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / den;
            const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / den;
            if (u < -0.001 || v < -0.001 || u + v > 1.001) continue;

            const height = u * a.y + v * b.y + (1 - u - v) * c.y;
            const candidateError = Math.abs(height - y);
            if (candidateError < error) {
                best = height;
                error = candidateError;
            }
        }

        return best;
    };
}
