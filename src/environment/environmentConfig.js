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
        fog: null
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
        fog: [0x101a30, 180, 1800]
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
        fog: [0xc99485, 700, 5500]
    },

    snow: {
        sky: 0xb1c1d0,
        ambient: 0xe1edff,
        ground: 0x8c9aa8,
        ambientIntensity: 1.65,
        sun: 0xd9e7ff,
        sunIntensity: 0.65,
        sunPosition: [3000, 6000, 2000],
        reflection: 0.45,
        fog: [0xb1c1d0, 65, 700]
    }
});
