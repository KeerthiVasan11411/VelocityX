import * as THREE from "three";

export function createCockpitSystem(vehicle, track) {

    const materials = new Set();

    vehicle.model.traverse(object => {

        if (!object.isMesh) return;

        const list = Array.isArray(object.material)
            ? object.material
            : [object.material];

        list.forEach(material => materials.add(material));

    });

    const screens = [...materials].filter(
        material => material.name === "Screens"
            && material.map
    );

    // Gentle vehicle-only material illumination.
    // No additional lights or shadow passes.

    const lighting = [];

    for (const material of materials) {

        if (!material.emissive) continue;

        if (/glass|screen|lamp|light|mirror|^LED_Red$/i.test(
            material.name
        )) continue;

        lighting.push({
            material,
            emissive: material.emissive.clone(),
            intensity: material.emissiveIntensity,
            map: material.emissiveMap
        });

    }

    // COCKPIT_OPTIMIZATION_V2

    const glassMaterials = [...materials]
        .filter(material =>
            material.name === "Glass"
        )
        .map(material => ({
            material,
            opacity: material.opacity,
            color: material.color.clone(),
            transparent: material.transparent,
            depthWrite: material.depthWrite
        }));

    let cockpitActive = false;

    function setCockpit(enabled) {

        if (enabled === cockpitActive) return;

        cockpitActive = enabled;

        for (const entry of glassMaterials) {

            const m = entry.material;

            if (enabled) {

                m.color.setHex(0xffffff);
                m.transparent = true;
                m.opacity = 0.02;
                m.depthWrite = false;

            } else {

                m.color.copy(entry.color);
                m.opacity = entry.opacity;
                m.transparent = entry.transparent;
                m.depthWrite = entry.depthWrite;

            }

            m.needsUpdate = true;

        }

        for (const entry of lighting) {

            const m = entry.material;

            if (enabled) {

                m.emissive.setRGB(
                    Math.max(m.color.r, 0.12),
                    Math.max(m.color.g, 0.12),
                    Math.max(m.color.b, 0.12)
                );
                m.emissiveMap = m.map;
                m.emissiveIntensity = 0.65;

            } else {

                m.emissive.copy(entry.emissive);
                m.emissiveIntensity = entry.intensity;
                m.emissiveMap = entry.map;

            }

            m.needsUpdate = true;

        }

    }

    const displays = [];

    for (const material of screens) {

        const original = material.map;

        const canvas = document.createElement("canvas");

        canvas.width = 1024;
        canvas.height = 1024;

        const ctx = canvas.getContext("2d");

        ctx.drawImage(original.image, 0, 0, 1024, 1024);

        const texture = original.clone();

        texture.image = canvas;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;

        displays.push({
            material,
            original,
            originalEmissiveMap: material.emissiveMap,
            originalEmissive: material.emissive.clone(),
            originalIntensity: material.emissiveIntensity,
            canvas,
            ctx,
            texture
        });

        material.map = texture;
        material.emissiveMap = texture;
        material.emissive.setHex(0xffffff);
        material.emissiveIntensity = 1.0;
        material.needsUpdate = true;

    }

    const forward = new THREE.Vector3();

    const samples = track.samples.map(
        sample => sample.p
    );

    let elapsed = 1;

    function text(ctx, value, x, y, size, color) {

        ctx.fillStyle = color;
        ctx.font = `bold ${size}px Arial`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(value), x, y);

    }

    // VX_COCKPIT_CACHE_V1: rasterize the actual road geometry once.
    let roadMap = null;
    function getRoadMap() {
        if (roadMap) return roadMap;
        let minX=Infinity, minZ=Infinity, maxX=-Infinity, maxZ=-Infinity;
        for (const tri of track.roadTriangles) for (const p of tri) {
            minX=Math.min(minX,p.x); minZ=Math.min(minZ,p.z);
            maxX=Math.max(maxX,p.x); maxZ=Math.max(maxZ,p.z);
        }
        if (!Number.isFinite(minX)) return null;
        minX-=5; minZ-=5; maxX+=5; maxZ+=5;
        const density=Math.min(0.6, 2048/(maxX-minX), 2048/(maxZ-minZ));
        const canvas=document.createElement("canvas");
        canvas.width=Math.ceil((maxX-minX)*density);
        canvas.height=Math.ceil((maxZ-minZ)*density);
        const c=canvas.getContext("2d");
        c.fillStyle="#318cff";
        c.beginPath();
        for (const tri of track.roadTriangles) {
            c.moveTo((tri[0].x-minX)*density,(tri[0].z-minZ)*density);
            c.lineTo((tri[1].x-minX)*density,(tri[1].z-minZ)*density);
            c.lineTo((tri[2].x-minX)*density,(tri[2].z-minZ)*density);
            c.closePath();
        }
        c.fill();
        roadMap={canvas,minX,minZ,density};
        return roadMap;
    }
    const dialCache = document.createElement("canvas");
    dialCache.width=512; dialCache.height=256;
    let dialReady=false;
    let lastDisplayKey="";
    let lastNavPosition=null, lastNavHeading=0;
    let navElapsed=1;

    function drawNavigation(ctx, position, heading) {

        // Navigation artwork occupies the top-right
        // section of the original 1024px atlas.

        const x = 596;
        const y = 0;
        const width = 428;
        const height = 256;

        const cx = x + width / 2;
        const cy = 155;

        const scale = 0.30;

        const sin = Math.sin(heading);
        const cos = Math.cos(heading);

        function project(p) {

            const dx = p.x - position.x;
            const dz = p.z - position.z;

            return {
                x: cx - (dx * cos - dz * sin) * scale,
                y: cy - (dx * sin + dz * cos) * scale
            };

        }

        ctx.save();

        ctx.beginPath();
        ctx.rect(x, y, width, height);
        ctx.clip();

        ctx.fillStyle = "#111d29";
        ctx.fillRect(x, y, width, height);

        const map=getRoadMap();
        if (map) {
            ctx.save();
            ctx.translate(cx,cy);
            ctx.transform(-cos*scale,-sin*scale,sin*scale,-cos*scale,0,0);
            ctx.translate(map.minX-position.x,map.minZ-position.z);
            ctx.scale(1/map.density,1/map.density);
            ctx.drawImage(map.canvas,0,0);
            ctx.restore();
        }

        // Actual checkpoint locations.

        for (const checkpoint of track.checkpoints) {

            const p = project(checkpoint.position);

            ctx.beginPath();
            ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
            ctx.fillStyle = "#ffd166";
            ctx.fill();

        }

        // Current vehicle position.

        ctx.beginPath();
        ctx.moveTo(cx, cy - 13);
        ctx.lineTo(cx + 10, cy + 11);
        ctx.lineTo(cx, cy + 6);
        ctx.lineTo(cx - 10, cy + 11);
        ctx.closePath();

        ctx.fillStyle = "#ffffff";
        ctx.fill();

        ctx.strokeStyle = "#318cff";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = "#09131de8";
        ctx.fillRect(x, 0, width, 30);

        text(
            ctx, "VELOCITY X  |  LIVE GPS",
            cx, 16, 15, "#c3ddff"
        );

        ctx.fillStyle = "#09131de8";
        ctx.fillRect(x, 224, width, 32);

        text(
            ctx, "CHAMONIX ALPS",
            cx, 240, 15, "#ffffff"
        );

        ctx.restore();

    }

    function drawInstruments(ctx, speed, gear, travelled) {

        const value = Math.round(speed);

        // SINGLE_SPEEDOMETER_V1

        ctx.save();

        ctx.beginPath();
        ctx.rect(0, 0, 512, 256);
        ctx.clip();

        ctx.fillStyle = "#080b10";
        ctx.fillRect(0, 0, 512, 256);

        const cx = 256;
        const cy = 123;
        const radius = 112;

        const limits = {
            "executive-sedan": 240,
            "sport-sedan": 260,
            "luxury-limousine": 220,
            "boxy-off-roader": 180,
            "muscle-coupe": 280,
            "retro-city-car": 160,
            "electric-fastback": 260,
            "mid-engine-supercar": 320,
            "rear-engine-sports-coupe": 300
        };

        const maxSpeed =
            limits[vehicle.config.id] || 240;

        const startAngle = Math.PI * 0.75;
        const sweep = Math.PI * 1.5;

        const ratio = THREE.MathUtils.clamp(
            speed / maxSpeed, 0, 1
        );

        const needleAngle =
            startAngle + ratio * sweep;

        if (!dialReady) {
            const ctx=dialCache.getContext("2d");
            ctx.fillStyle="#080b10";
            ctx.fillRect(0,0,512,256);
        // Circular dial background.

        const gradient = ctx.createRadialGradient(
            cx, cy, 0,
            cx, cy, radius
        );

        gradient.addColorStop(0, "#17212c");
        gradient.addColorStop(1, "#080b10");

        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, Math.PI * 2);
        ctx.fillStyle = gradient;
        ctx.fill();

        ctx.strokeStyle = "#65717d";
        ctx.lineWidth = 2;
        ctx.stroke();

        // Tick marks and speed labels.

        const majorSteps = maxSpeed / 20;
        const totalTicks = majorSteps * 4;

        for (let i = 0; i <= totalTicks; i++) {

            const angle =
                startAngle + i / totalTicks * sweep;

            const major = i % 4 === 0;

            const outer = radius - 14;
            const inner = outer - (major ? 13 : 6);

            ctx.beginPath();

            ctx.moveTo(
                cx + Math.cos(angle) * outer,
                cy + Math.sin(angle) * outer
            );

            ctx.lineTo(
                cx + Math.cos(angle) * inner,
                cy + Math.sin(angle) * inner
            );

            ctx.strokeStyle = "#e2e8ef";
            ctx.lineWidth = major ? 2 : 1;
            ctx.stroke();

            if (major) {

                text(
                    ctx,
                    i / 4 * 20,
                    cx + Math.cos(angle) * 70,
                    cy + Math.sin(angle) * 70,
                    13,
                    "#e2e8ef"
                );

            }

        }

            dialReady=true;
        }
        ctx.drawImage(dialCache,0,0);

        // Speed progress arc.

        ctx.beginPath();
        ctx.arc(
            cx, cy, radius - 7,
            startAngle,
            startAngle + sweep
        );

        ctx.strokeStyle = "#27323e";
        ctx.lineWidth = 5;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(
            cx, cy, radius - 7,
            startAngle, needleAngle
        );

        ctx.strokeStyle = "#438fff";
        ctx.lineWidth = 5;
        ctx.stroke();

        // Working analog needle.

        ctx.beginPath();

        ctx.moveTo(
            cx - Math.cos(needleAngle) * 12,
            cy - Math.sin(needleAngle) * 12
        );

        ctx.lineTo(
            cx + Math.cos(needleAngle) * 88,
            cy + Math.sin(needleAngle) * 88
        );

        ctx.strokeStyle = "#ff5148";
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(cx, cy, 7, 0, Math.PI * 2);
        ctx.fillStyle = "#c6cdd5";
        ctx.fill();

        // Live digital speed.

        text(ctx, value, cx, 166, 36, "#ffffff");
        text(ctx, "KM/H", cx, 190, 12, "#aabccc");

        // Live gear indicator.

        ctx.fillStyle = "#17352e";
        ctx.fillRect(cx - 17, 201, 34, 29);

        text(ctx, gear, cx, 216, 23, "#64e4ae");

        text(
            ctx,
            "VELOCITY X",
            cx, 64, 10, "#91a8bf"
        );

        // Distance travelled.

        text(
            ctx,
            (travelled / 1000).toFixed(2) + " km",
            435, 230, 13, "#aabccc"
        );

        ctx.restore();

        // Sports cluster trip distance.

        ctx.fillStyle = "#17221e";
        ctx.fillRect(222, 451, 68, 29);

        text(
            ctx,
            (travelled / 1000).toFixed(1),
            256, 465, 17, "#91d9aa"
        );

        // Performance cluster.

        ctx.fillStyle = "#090b0e";
        ctx.fillRect(24, 597, 110, 88);

        text(ctx, value, 79, 633, 43, "#ffffff");
        text(ctx, "km/h", 79, 670, 17, "#aabccc");

        ctx.fillRect(235, 682, 43, 36);

        text(ctx, gear, 256, 700, 29, "#ffdf55");

        // Electric cluster.

        ctx.fillStyle = "#090b0e";
        ctx.fillRect(560, 570, 185, 135);

        text(ctx, value, 642, 625, 62, "#ffffff");
        text(ctx, "km/h", 642, 674, 20, "#aabccc");

        ctx.fillRect(812, 680, 160, 37);

        text(ctx, gear, 892, 698, 25, "#69c8ff");

        // Retro cluster trip display.

        ctx.fillStyle = "#282822";
        ctx.fillRect(732, 435, 72, 25);

        text(
            ctx,
            (travelled / 1000).toFixed(1),
            768, 447, 16, "#eee9d7"
        );

    }

    function update(dt, state) {

        setCockpit(state.cockpit);

        if (!state.cockpit) {
            lastDisplayKey="";
            lastNavPosition=null;
            return;
        }
        elapsed += dt;
        navElapsed += dt;
        if (elapsed < 0.1) return;
        elapsed = 0;
        forward.set(0,0,1).applyQuaternion(vehicle.root.quaternion);
        const heading=Math.atan2(forward.x,forward.z);
        const position=vehicle.root.position;
        const key=`${Math.round(state.speed)}|${state.gear}|${(state.travelled/1000).toFixed(2)}`;
        const angle=Math.atan2(Math.sin(heading-lastNavHeading),Math.cos(heading-lastNavHeading));
        const navChanged=!lastNavPosition || (navElapsed>=0.2 && (position.distanceToSquared(lastNavPosition)>1 || Math.abs(angle)>0.015));
        const instrumentsChanged=key!==lastDisplayKey;
        if (!navChanged && !instrumentsChanged) return;
        for (const display of displays) {
            if (navChanged) drawNavigation(display.ctx,position,heading);
            if (instrumentsChanged) drawInstruments(display.ctx,state.speed,state.gear,state.travelled);
            display.texture.needsUpdate=true;
        }
        if (navChanged) {
            lastNavPosition=position.clone();
            lastNavHeading=heading;
            navElapsed=0;
        }
        lastDisplayKey=key;
    }

    function dispose() {

        setCockpit(false);

        for (const display of displays) {

            display.material.map = display.original;

            display.material.emissiveMap =
                display.originalEmissiveMap;

            display.material.emissive.copy(
                display.originalEmissive
            );

            display.material.emissiveIntensity =
                display.originalIntensity;

            display.material.needsUpdate = true;

            display.texture.dispose();

        }

    }

    getRoadMap();
    console.log(
        "LIVE COCKPIT READY",
        vehicle.config.name,
        "| Screen materials:", displays.length
    );

    return { update, dispose };

}