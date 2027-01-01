export const ENVIRONMENTS = Object.freeze({
    day: {
        sky: 0x91b9d6,
        ambient: 0xffffff,
        ground: 0x777777,
        ambientIntensity: 2,
        sun: 0xffffff,
        sunIntensity: 2,
        sunPosition: [3000, 6000, 2000],
        reflection: 1,
        fog: null,
    },

    night: {
        sky: 0x071020,
        ambient: 0x8caaff,
        ground: 0x252b40,
        ambientIntensity: 0.32,
        sun: 0xa8c5ff,
        sunIntensity: 0.45,
        sunPosition: [-3000, 4500, 2000],
        reflection: 0.18,
        fog: [0x101a30, 180, 1800],
    },

    evening: {
        sky: 0xe6a07a,
        ambient: 0xffc4a0,
        ground: 0x786b82,
        ambientIntensity: 1.15,
        sun: 0xffa052,
        sunIntensity: 2.6,
        sunPosition: [-6000, 1200, 3000],
        reflection: 0.75,
        fog: [0xc99485, 700, 5500],
    },

    // Bright moonlit snowfall: clearly night-time, but keep the road,
    // vehicles and mountain scenery visible instead of crushing the scene.
    snow: {
        sky: 0x26384f,
        ambient: 0xc0d2f0,
        ground: 0x566477,
        ambientIntensity: 0.78,
        sun: 0xc4d8ff,
        sunIntensity: 0.62,
        sunPosition: [-3000, 2600, 2000],
        reflection: 0.32,
        fog: [0x34465f, 75, 1050],
    },
});
