// The target uses a small batch of reusable geometries; no extra asset,
// texture, lights, physics colliders or render passes are required.
export function createParkingGuide(scene, T) {
    const group = new T.Group();
    group.visible = false;
    scene.add(group);

    const plane = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const fillMaterial = new T.MeshBasicMaterial({
        color: 0xffba52,
        transparent: true,
        opacity: 0.13,
        depthWrite: false,
        side: T.DoubleSide,
    });
    const edgeMaterial = new T.MeshBasicMaterial({
        color: 0xffba52,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
        side: T.DoubleSide,
    });
    const fill = new T.Mesh(plane, fillMaterial);
    fill.renderOrder = 2;
    group.add(fill);

    const edges = Array.from({ length: 4 }, () => {
        const mesh = new T.Mesh(plane, edgeMaterial);
        mesh.position.y = 0.005;
        mesh.renderOrder = 3;
        group.add(mesh);
        return mesh;
    });

    const arrowGeometry = new T.BufferGeometry();
    arrowGeometry.setAttribute(
        "position",
        new T.Float32BufferAttribute([-0.4, 0.01, -0.35, 0.4, 0.01, -0.35, 0.0, 0.01, 0.42], 3),
    );
    const arrow = new T.Mesh(arrowGeometry, edgeMaterial);
    arrow.renderOrder = 3;
    group.add(arrow);

    let previousBay = null;
    let previousColor = null;

    return {
        update(state) {
            const bay = state.bay;
            group.visible = !!bay;
            if (!bay) {
                previousBay = null;
                return;
            }

            if (bay !== previousBay) {
                group.position.set(bay.x, bay.y + 0.035, bay.z);
                group.rotation.y = bay.heading;
                fill.scale.set(bay.width, 1, bay.length);
                for (let i = 0; i < 4; i++) {
                    const edge = edges[i];
                    if (i < 2) {
                        edge.scale.set(0.10, 1, bay.length);
                        edge.position.set(((i ? 1 : -1) * bay.width) / 2, 0.005, 0);
                    } else {
                        edge.scale.set(bay.width, 1, 0.10);
                        edge.position.set(0, 0.005, ((i === 3 ? 1 : -1) * bay.length) / 2);
                    }
                }
                arrow.position.z = bay.length * 0.34;
                previousBay = bay;
            }

            const color =
                state.status === "failed" ? 0xff756b :
                state.status === "complete" || state.status === "holding" ? 0x70efaa : 0xffba52;
            if (color !== previousColor) {
                edgeMaterial.color.setHex(color);
                fillMaterial.color.setHex(color);
                previousColor = color;
            }
        },
    };
}
