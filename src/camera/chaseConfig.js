import * as THREE from "three";

export const CHASE_CONFIG = Object.freeze({
    roofOffset: 0.80,
    rearDistance: 4.4,
    targetHeight: 0.85,
    lookAhead: 5.0,
    pitchResponse: 3.0,
    maximumPitch: THREE.MathUtils.degToRad(30),
    slopeInfluence: 0.85,
    minimumRoadClearance: 1.5,
    obstacleMargin: 0.35,
    obstacleRecovery: 3.0,
});
