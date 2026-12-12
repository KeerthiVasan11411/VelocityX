// VelocityX map adapter: Pacific Rush (Tahiti Maze) – Free Drive V1.
// The supplied model uses material groups rather than descriptive road object names.
export const PACIFIC_RUSH = new URLSearchParams(location.search).get('vxMap') === 'pacific-rush';

// PACIFIC_RUSH_COLLISION_V2
// Material atlas and mesh-normal classification verified against the supplied Tahiti GLB.
// V1 only recognized ground 0-16 and solid meshes 17-42, omitting road
// extensions, white concrete and many barriers, walls and structural meshes.
function materialNumber(material) {
    const name = material?.name ?? '';
    if (name === 'Merged_materials') return -2;
    const match = /^mat_tex179_cutout(?:_(\d+))?$/.exec(name);
    return match ? (match[1] === undefined ? -1 : Number(match[1])) : -3;
}

const EXTRA_ROAD_MATERIALS = new Set([21,27,28,31,32,33,34,36,40,41,42,94]);
const STRUCTURAL_MATERIALS = new Set([44,60,64,65,74,75,76,77,78,79,80,81,82,83,84,85,87,94,95]);

function groundProfile(mesh, T) {
    const geometry = mesh.geometry;
    const attr = geometry.attributes.position;
    const indices = geometry.index;
    const n = indices ? indices.count : attr.count;
    // Source objects can be rotated via nested GLTF nodes.
    const normalMatrix = new T.Matrix3().getNormalMatrix(mesh.matrixWorld);
    const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3();
    const ab = new T.Vector3(), ac = new T.Vector3(), normal = new T.Vector3();
    let flatArea = 0, totalArea = 0;
    for (let i = 0; i + 2 < n; i += 3) {
        const ia = indices ? indices.getX(i) : i;
        const ib = indices ? indices.getX(i + 1) : i + 1;
        const ic = indices ? indices.getX(i + 2) : i + 2;
        a.fromBufferAttribute(attr, ia);
        b.fromBufferAttribute(attr, ib);
        c.fromBufferAttribute(attr, ic);
        ab.subVectors(b,a); ac.subVectors(c,a); normal.crossVectors(ab,ac);
        const area = normal.length() * .5;
        if (area < 1e-5) continue;
        normal.normalize().applyMatrix3(normalMatrix).normalize();
        totalArea += area;
        if (Math.abs(normal.y) > .78) flatArea += area;
    }
    return totalArea > 0 ? flatArea / totalArea : 0;
}

export function identifyPacificSurfaces(root, roads, terrain, bounds, T) {
    // Remove any legacy tags on repeated use in the same scene.
    root.updateMatrixWorld(true);
    root.userData.pacificRushMap = true;
    let solidCount = 0, omitted = 0, addedRoads = 0;
    const size = new T.Vector3();
    root.traverse(mesh => {
        if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const ids = mats.map(materialNumber);
        const isOcean = ids.some(n => n === 97 || n === 35);
        if (isOcean) { omitted++; return; }
        // The source includes billboard vegetation cards. They're intentionally
        // excluded rather than turning leaves into invisible solid walls.
        const isFoliage = ids.every(n =>
            (n >= 43 && n <= 59 && n !== 44) ||
            (n >= 61 && n <= 73 && n !== 64 && n !== 65) ||
            (n >= 86 && n <= 93 && n !== 87) || n === 96
        );
        const box = new T.Box3().setFromObject(mesh);
        if (box.isEmpty()) return;
        box.getSize(size);
        // Exclude backgrounds / giant non-playable slabs. The 97 ocean tiles
        // are additionally handled above by their actual material number.
        if (size.x > 1500 && size.z > 1500) { omitted++; return; }
        const primaryRoad = ids.some(n => n >= -1 && n <= 16 && n !== -2);
        const candidateRoad = ids.some(n => EXTRA_ROAD_MATERIALS.has(n));
        const merged = ids.includes(-2);
        const profileNeeded = candidateRoad || merged;
        const flatRatio = profileNeeded ? groundProfile(mesh,T) : 0;
        const broadRoad = (candidateRoad || merged) && flatRatio >= .80 &&
            size.y <= 4.0 && (size.x >= 2 || size.z >= 2);
        const road = primaryRoad || broadRoad;
        const structure = ids.some(n => STRUCTURAL_MATERIALS.has(n));
        const solid = road || merged || structure || (!isFoliage && ids.some(n => n >= -1 && n <= 42));
        if (!solid) { omitted++; return; }
        mesh.userData.chamonixCollider = true;
        mesh.userData.pacificCollisionV2 = true;
        mesh.userData.pacificRoad = !!road;
        if (road) {
            roads.push(mesh);
            bounds.union(box);
            addedRoads++;
            for (const mat of mats) if (mat) mat.side = T.DoubleSide;
        } else {
            terrain.push(mesh);
        }
        solidCount++;
    });
    if (!roads.length || !solidCount || bounds.isEmpty())
        throw Error('Pacific Rush V2: No road geometry was found.');
    console.info('[Pacific Rush V2] road meshes:', addedRoads,
        'solid meshes:', solidCount, 'non-solid decorative/background:', omitted);
}

export function installMapPicker() {
    const panel = document.getElementById('vx-multiplayer');
    if (!panel || panel.querySelector('#vx-map-picker')) return;

    const container = document.createElement('div');
    container.id = 'vx-map-picker';
    container.innerHTML = `<label for="vx-map-select">SELECT RACING MAP</label>
      <select id="vx-map-select" aria-label="Select racing map">
        <option value="chamonix">CHAMONIX ALPS</option>
        <option value="pacific-rush">PACIFIC RUSH</option>
      </select>`;
    panel.appendChild(container);

    const select = container.querySelector('select');
    select.value = PACIFIC_RUSH ? 'pacific-rush' : 'chamonix';
    select.addEventListener('change', () => {
        // The world and its static Rapier physics must be rebuilt for a new map.
        // A full reload is safer than swapping the mesh under an active car.
        const url = new URL(location.href);
        if (select.value === 'pacific-rush') url.searchParams.set('vxMap', 'pacific-rush');
        else url.searchParams.delete('vxMap');
        location.assign(url.href);
    });

    const name = PACIFIC_RUSH ? 'PACIFIC RUSH' : 'CHAMONIX ALPS';
    const small = panel.querySelector('.vx-brand small');
    if (small) small.textContent = name;
    const splash = document.querySelector('#vx-loading h1');
    if (splash) splash.textContent = name;

    const style = document.createElement('style');
    style.textContent = `
      #vx-map-picker { position:absolute;left:max(2.8vw,16px);bottom:max(6vh,14px);
        z-index:8;display:flex;flex-direction:column;gap:7px;min-width:190px;
        max-width:230px;pointer-events:auto;filter:drop-shadow(0 3px 12px #0009); }
      #vx-map-picker label {font:700 10px Orbitron Variable,sans-serif;
        color:#d0d6dc;letter-spacing:.16em;text-shadow:0 1px 5px #000;}
      #vx-map-picker select {font:700 13px Orbitron Variable,sans-serif!important;
        background:linear-gradient(135deg,#242c37,#101720)!important;
        border:1px solid #ffffff6a!important;color:white!important;
        width:100%;padding:11px 14px!important;cursor:pointer;
        border-radius:5px;outline-offset:3px;}
      #vx-map-picker option {background:#161d27;color:#fff;}
      #vx-multiplayer[data-screen="multi"] #vx-map-picker,
      #vx-multiplayer[hidden] #vx-map-picker {display:none!important;}
      @media (any-pointer:coarse) and (orientation:landscape) {
        #vx-map-picker {left:max(3vw,env(safe-area-inset-left));bottom:max(4vh,8px);
          min-width:150px;max-width:205px;gap:4px;}
        #vx-map-picker label {font-size:8px;}
        #vx-map-picker select {font-size:11px!important;padding:8px!important;min-height:37px;}
      }
    `;
    document.head.appendChild(style);
}
