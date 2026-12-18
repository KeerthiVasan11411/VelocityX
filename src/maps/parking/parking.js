export const PARKING_MODE = new URLSearchParams(location.search).get("vxMap") === "parking";
export const PARKING_ASSET = "/assets/maps/parking/parking_lot_uf.glb";

// The original stalls are approximately 2.4 x 4.6 m at scale 10.
// Enlarge the parking layout horizontally so full-size player cars fit the
// ORIGINAL painted boundaries. Preserve the model's vertical dimensions.
export const PARKING_SCALE = 14;
export const PARKING_HEIGHT_SCALE = 10;

// Coordinates measured from the original asphalt texture at scale 10.
// Each entry is [left stripe, right stripe, aisle end, safe inside-curb end].
const PAINTED_BAYS = [
    [-8.57, -6.14, 4.05, 8.43],
    [-11.05, -8.57, 4.05, 8.43],
    [-13.41, -11.05, 4.08, 8.46],
    [-15.87, -13.41, 4.08, 8.46],
    [-25.95, -23.49, 4.06, 8.54],
    [-28.40, -25.95, 4.06, 8.54],
    [-30.76, -28.40, 4.08, 8.56],
    [-33.22, -30.76, 4.10, 8.58],
    [-35.51, -33.22, 4.13, 8.60],
    [-37.91, -35.51, 4.17, 8.55],
    [-40.51, -37.91, 4.17, 8.55],
    [-42.97, -40.51, 4.25, 8.53],
    [13.18, 15.57, 4.17, 8.67],
    [15.57, 17.99, 4.23, 8.70],
    [17.99, 20.45, 4.27, 8.75],
    [28.07, 30.53, 4.17, 8.75],
    [30.53, 32.99, 4.17, 8.75],
    [32.99, 35.34, 4.23, 8.70],
    [35.34, 37.82, 4.23, 8.70],
    [37.82, 40.39, 4.25, 8.73],
    [40.39, 42.87, 4.35, 8.73],
];

// Ordinary spaces across the opposite row. Keep accessible spaces, the
// original parked jeeps and pedestrian access clear.
const RESIDENT_BAYS = [
    [-43.16, -40.69, -5.75, -2.15],
    [-35.69, -33.41, -5.75, -2.15],
    [-28.56, -26.12, -5.75, -2.15],
    [-26.12, -23.69, -5.75, -2.15],
    [2.03, 4.50, -5.75, -2.15],
    [9.81, 12.25, -5.75, -2.15],
    [23.55, 26.00, -5.75, -2.15],
    [30.84, 33.25, -5.75, -2.15],
    [38.00, 40.38, -5.75, -2.15],
    [42.97, 45.50, -5.75, -2.15],
];

export function scaleParkingMap(root) {
    root.scale.set(
        PARKING_SCALE,
        PARKING_HEIGHT_SCALE,
        PARKING_SCALE
    );

    // VX_V1412_REMOVE_ORIGINAL_CARS
    for (const name of ["Car_jeep", "Car_jeep1"]) {
        root.getObjectByName(name)?.removeFromParent();
    }

    root.updateMatrixWorld(true);
}

export function identifyParkingSurfaces(root, roads, terrain, bounds, T) {
    root.updateMatrixWorld(true);
    root.traverse((mesh) => {
        if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
        const name = mesh.name;
        // Alpha-cutout foliage, graphic overlays and lamps' light surfaces
        // are visual details, not solid collision surfaces.
        if (
            /^(vegetation|HubLogo|InnovateLogo|Lighting_)/i.test(name) ||
            /_(Window_Img|Default_Material|Grey3|reserved_parking)_0$/i.test(name)
        ) {
            return;
        }

        const road = name === "ParkingLot_lambert1_0";
        mesh.userData.chamonixCollider = true;
        mesh.userData.pacificCollisionV2 = true;
        mesh.userData.pacificRoad = road;
        if (road) {
            roads.push(mesh);
            bounds.union(new T.Box3().setFromObject(mesh));
        } else {
            terrain.push(mesh);
        }
    });
    if (roads.length !== 1 || bounds.isEmpty()) {
        throw Error("Parking Lot UF: expected paved ground mesh not found");
    }
}

export function buildParkingTrack({ root, roads, bounds, T }) {
    // Only the front parking area is used for recovery and the minimap.
    // The building platform and raised pavements remain physical obstacles.
    const scaleX = root.scale.x / 10;
    const scaleZ = root.scale.z / 10;
    const front = -10.39 * scaleZ + root.position.z;
    const roadTriangles = [];
    const mesh = roads[0];
    const g = mesh.geometry;
    const p = g.attributes.position;
    const idx = g.index;
    const count = idx ? idx.count : p.count;
    for (let i = 0; i + 2 < count; i += 3) {
        const tri = [0, 1, 2].map((k) =>
            new T.Vector3()
                .fromBufferAttribute(p, idx ? idx.getX(i + k) : i + k)
                .applyMatrix4(mesh.matrixWorld),
        );
        if (tri.some((v) => v.z < front - 0.03)) continue;
        const n = tri[1].clone().sub(tri[0]).cross(tri[2].clone().sub(tri[0])).normalize();
        if (Math.abs(n.y) < 0.8) continue;
        roadTriangles.push(tri);
    }

    // The clear east-west driving aisle lies at source z=0.5..4.5 m.
    // Sample the actual ground under a long car's footprint, not arbitrary
    // triangle centres (which can be occupied by a parked jeep or curb).
    const ray = new T.Raycaster();
    const down = new T.Vector3(0, -1, 0);
    ray.far = 4;
    const samples = [];
    for (const x of [0, -8, 8, -16, 16, -24, 24, -32, 32, -40, 40]) {
        const px = x * scaleX + root.position.x;
        const pz = 1.5 * scaleZ + root.position.z;
        let groundY = null;
        let safe = true;
        for (const dx of [0, -3.5, 3.5]) {
            for (const dz of [0, -1.35, 1.35]) {
                ray.set(new T.Vector3(px + dx, bounds.max.y + 2, pz + dz), down);
                const hit = ray.intersectObject(mesh, false)[0];
                if (!hit) {
                    safe = false;
                    continue;
                }
                if (groundY === null) groundY = hit.point.y;
                if (Math.abs(hit.point.y - groundY) > 0.13) safe = false;
            }
        }
        if (safe && groundY !== null) {
            samples.push({
                p: new T.Vector3(px, groundY, pz),
                tangent: new T.Vector3(1, 0, 0),
                normal: new T.Vector3(0, 0, 1),
            });
        }
    }
    if (!roadTriangles.length || !samples.length) {
        throw Error("Parking Lot UF: no safe parking aisle found");
    }

    // Fixed entrance spawn on the inbound arrow, immediately left of the
    // drain between the two landscaped islands. Face the building (-Z).
    // Source coordinates are in the same scale-10 units as the painted bays.
    const spawnX = 0.72 * scaleX + root.position.x;
    const spawnZ = 10.45 * scaleZ + root.position.z;
    let spawnY = null;
    const normalMatrix = new T.Matrix3().getNormalMatrix(mesh.matrixWorld);
    // The driveway slopes gently at its entrance. Check the whole car
    // footprint for solid, nearly horizontal road, allowing that slope.
    for (const dx of [0, -1.4, -0.7, 0.7, 1.4]) {
        for (const dz of [0, -3.6, -1.8, 1.8, 3.6]) {
            ray.set(new T.Vector3(spawnX + dx, bounds.max.y + 2, spawnZ + dz), down);
            const hit = ray.intersectObject(mesh, false)[0];
            if (
                !hit ||
                hit.face.normal.clone().applyMatrix3(normalMatrix).normalize().y < 0.9 ||
                (spawnY !== null && Math.abs(hit.point.y - spawnY) > 0.24)
            ) {
                throw Error("Parking Lot UF: entrance spawn is not clear");
            }
            spawnY ??= hit.point.y;
        }
    }
    const spawn = {
        p: new T.Vector3(spawnX, spawnY, spawnZ),
        tangent: new T.Vector3(0, 0, -1),
        normal: new T.Vector3(1, 0, 0),
    };

    // Measure the real painted bays once. Exclude any bay that does not
    // lie wholly on level asphalt (including landscaped curb islands).
    function measureBays(coordinates, prefix) {
        const bays = [];
        for (const [left, right, open, closed] of coordinates) {
            const width = (right - left) * scaleX;
            const length = (closed - open) * scaleZ;
            const x = (left + right) * 0.5 * scaleX + root.position.x;
            const z = (open + closed) * 0.5 * scaleZ + root.position.z;
            let y = null;
            let safe = true;
            for (const u of [-1, -0.5, 0, 0.5, 1]) {
                for (const v of [-1, -0.5, 0, 0.5, 1]) {
                    ray.set(
                        new T.Vector3(x + u * width / 2, bounds.max.y + 2, z + v * length / 2),
                        down,
                    );
                    const hit = ray.intersectObject(mesh, false)[0];
                    if (!hit || (y !== null && Math.abs(hit.point.y - y) > 0.1)) {
                        safe = false;
                        break;
                    }
                    y ??= hit.point.y;
                }
                if (!safe) break;
            }
            if (safe && y !== null) {
                bays.push({ id: prefix + (bays.length + 1), x, y, z, width, length });
            }
        }
        return bays;
    }

    const bays = measureBays(PAINTED_BAYS, "S");
    const residentBays = measureBays(RESIDENT_BAYS, "N");
    if (!bays.length) throw Error("Parking Lot UF: no usable painted parking spaces");

    function fittingParkingBays(size) {
        // A mission never silently expands the target beyond the paint.
        return bays.filter((bay) => size.x + 0.04 <= bay.width && size.z + 0.04 <= bay.length);
    }

    return {
        parking: true,
        fittingParkingBays,
        parkingBays: bays,
        residentBays,
        samples,
        roadTriangles,
        checkpoints: [],
        getFrame: () => spawn,
        minY: bounds.min.y,
        recoveryDrop: 3,
        limit:
            Math.max(
                Math.abs(bounds.min.x),
                Math.abs(bounds.max.x),
                Math.abs(bounds.min.z),
                Math.abs(bounds.max.z),
            ) + 4,
    };
}
