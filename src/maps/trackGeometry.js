import * as T from "three";

export async function prepareTrack(root, map) {
    const pacific = map === "pacific-rush";
    let selectedMapModules;

    if (pacific) {
        const [
            pacificMap,
            pacificSpawn,
        ] = await Promise.all([
            import("./pacificRush/pacificRush.js"),
            import("./pacificRush/spawn.js"),
        ]);

        selectedMapModules = {
            identifySurfaces: pacificMap.identifyPacificSurfaces,
            findSpawn: pacificSpawn.findPacificSafeSpawn,
        };
    } else {
        const [
            chamonixMap,
            chamonixSpawn,
        ] = await Promise.all([
            import("./chamonix/chamonix.js"),
            import("./chamonix/spawn.js"),
        ]);

        selectedMapModules = {
            identifySurfaces: chamonixMap.identifyChamonixSurfaces,
            findSpawn: chamonixSpawn.findChamonixSpawn,
        };
    }

    root.scale.setScalar(pacific ? 1 : 0.01);
    root.updateMatrixWorld(true);
    const roads = [];
    const terrain = [];
    const bounds = new T.Box3();
    selectedMapModules.identifySurfaces(root, roads, terrain, bounds, T);
    if (!roads.length) throw Error("Road meshes not found");

    const center = bounds.getCenter(new T.Vector3());
    root.position.set(-center.x, -bounds.min.y, -center.z);
    root.updateMatrixWorld(true);
    bounds.makeEmpty();
    for (const m of roads) bounds.union(new T.Box3().setFromObject(m));
    function buildRacingTrack() {
        const ray = new T.Raycaster();
        const down = new T.Vector3(0, -1, 0);
        const normalScratch = new T.Vector3();
        const edgeScratch = new T.Vector3();
        const tangentScratch = new T.Vector3();
        const queryPoint = new T.Vector3();
        const rayHeight = new T.Vector3(0, 2, 0);
        const samples = [];
        const roadTriangles = [];
        for (const m of roads) {
            const g = m.geometry,
                p = g.attributes.position,
                idx = g.index;
            const count = idx ? idx.count : p.count;
            for (let i = 0; i + 2 < count; i += 3) {
                const tri = [0, 1, 2].map((k) =>
                    new T.Vector3()
                        .fromBufferAttribute(p, idx ? idx.getX(i + k) : i + k)
                        .applyMatrix4(m.matrixWorld)
                );
                roadTriangles.push(tri);
                const [a, b, c] = tri;
                normalScratch
                    .subVectors(b, a)
                    .cross(edgeScratch.subVectors(c, a))
                    .normalize();
                if (Math.abs(normalScratch.y) < (pacific ? 0.76 : 0.94)) continue;

                // Select the longest edge without allocating and sorting three
                // temporary vectors for every source triangle.
                const ab = a.distanceToSquared(b);
                const bc = b.distanceToSquared(c);
                const ca = c.distanceToSquared(a);
                if (ab >= bc && ab >= ca) tangentScratch.subVectors(b, a);
                else if (bc >= ca) tangentScratch.subVectors(c, b);
                else tangentScratch.subVectors(a, c);

                tangentScratch.normalize();
                tangentScratch.y = 0;
                tangentScratch.normalize();
                if (tangentScratch.lengthSq() < 0.5) continue;

                const point = new T.Vector3()
                    .copy(a)
                    .add(b)
                    .add(c)
                    .multiplyScalar(1 / 3);
                const tangent = tangentScratch.clone();
                const normal = new T.Vector3(-tangent.z, 0, tangent.x);
                let safe = true;
                if (!pacific)
                    for (const x of [-1.25, 0, 1.25])
                        for (const z of [-3, 0, 3]) {
                            queryPoint
                                .copy(point)
                                .addScaledVector(normal, x)
                                .addScaledVector(tangent, z)
                                .add(rayHeight);
                            ray.set(queryPoint, down);
                            ray.far = 4;
                            const hit = ray.intersectObjects(roads, false)[0];
                            if (!hit || Math.abs(hit.point.y - point.y) > 0.6) safe = false;
                        }
                if (safe) samples.push({ p: point, tangent, normal });
            }
        }
        if (!samples.length) throw Error("No usable road spawn candidates in the selected map");
        const spawn = selectedMapModules.findSpawn({
            root,
            samples,
            roadTriangles,
            T,
        });
        return {
            samples,
            roadTriangles,
            checkpoints: [],
            getFrame: () => spawn,
            minY: bounds.min.y,
            limit:
                Math.max(
                    Math.abs(bounds.min.x),
                    Math.abs(bounds.max.x),
                    Math.abs(bounds.min.z),
                    Math.abs(bounds.max.z)
                ) + (pacific ? 8000 : 100),
        };
    }
    const track = buildRacingTrack();

    if (pacific) {
        track.pacificRoute = {
            x: -526.4629736328126 + root.position.x,
            z: -644.6789160156251 + root.position.z,
            span: 1049.4176464843752,
            src: "/assets/maps/pacific-rush/pacific-rush-v7-bold.png?v=71",
        };
    }

    return { track, roads, terrain, bounds };
}
