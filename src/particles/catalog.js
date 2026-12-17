/**
 * Art-direction catalogue for the SU7 stardust study.
 *
 * The source glTF is a PBR mesh with nine materials.  For a particle-first
 * contour look we remap its materials to semantic vehicle parts, each with its
 * own luminous role, contour sampling budget and particle size range.
 */
export const KINDS = Object.freeze({
  paint: 0,
  glass: 1,
  trim: 2,
  wheel: 3,
  frontLight: 4,
  rearLight: 5,
  plate: 6,
  emblem: 7,
});

/** Order shown in the on-screen material key. */
export const LEGEND_ORDER = [
  'paint',
  'glass',
  'trim',
  'wheel',
  'frontLight',
  'rearLight',
  'emblem',
  'plate',
];

export const CATALOG = Object.freeze({
  paint: {
    id: KINDS.paint,
    label: '车漆',
    en: 'AURORA PAINT',
    swatch: '#39c9ff',
    weight: 1.08,
    size: [0.017, 0.031],
    intensity: 1.18,
    twinkle: 0.11,
  },
  glass: {
    id: KINDS.glass,
    label: '玻璃',
    en: 'SAPPHIRE GLASS',
    swatch: '#9583ff',
    weight: 0.9,
    size: [0.016, 0.028],
    intensity: 0.76,
    twinkle: 0.16,
  },
  trim: {
    id: KINDS.trim,
    label: '饰件',
    en: 'GRAPHITE TRIM',
    swatch: '#adc0d8',
    weight: 0.48,
    size: [0.015, 0.027],
    intensity: 0.66,
    twinkle: 0.1,
  },
  wheel: {
    id: KINDS.wheel,
    label: '轮组 · 制动',
    en: 'FORGED WHEEL',
    swatch: '#ffb65c',
    weight: 0.62,
    size: [0.015, 0.028],
    intensity: 1.06,
    twinkle: 0.1,
  },
  frontLight: {
    id: KINDS.frontLight,
    label: '前灯',
    en: 'STARLIGHT LENS',
    swatch: '#f1fbff',
    weight: 3.0,
    size: [0.021, 0.05],
    intensity: 2.3,
    twinkle: 0.2,
  },
  rearLight: {
    id: KINDS.rearLight,
    label: '尾灯',
    en: 'HALO TAIL',
    swatch: '#ff365f',
    weight: 3.2,
    size: [0.019, 0.046],
    intensity: 1.5,
    twinkle: 0.17,
  },
  plate: {
    id: KINDS.plate,
    label: '牌照',
    en: 'DISPLAY PLATE',
    swatch: '#d9efff',
    weight: 1.4,
    size: [0.014, 0.024],
    intensity: 0.9,
    twinkle: 0.08,
  },
  emblem: {
    id: KINDS.emblem,
    label: '标识',
    en: 'STAR EMBLEM',
    swatch: '#ffd27a',
    weight: 10.0,
    size: [0.026, 0.062],
    intensity: 2.2,
    twinkle: 0.24,
  },
});

/** One authored contour density only: 5,470 particles traced along part edges. */
export const DENSITY_PRESETS = Object.freeze({
  standard: { label: '轮廓', count: 5_470 },
});

/** Convert an sRGB hex colour to linear-light RGB, ready for a float buffer. */
export function hexToLinear(hex) {
  const value = String(hex).replace('#', '');
  const number = Number.parseInt(value, 16);
  return [
    srgbToLinear(((number >> 16) & 255) / 255),
    srgbToLinear(((number >> 8) & 255) / 255),
    srgbToLinear((number & 255) / 255),
  ];
}

export function srgbToLinear(channel) {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgb(channel) {
  return channel <= 0.0031308 ? channel * 12.92 : 1.055 * channel ** (1 / 2.4) - 0.055;
}
