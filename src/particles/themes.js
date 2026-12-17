/**
 * Three art-directed moods for the Stardust Atelier.
 *
 * `parts` palettes are sRGB hex colours that the sampler converts to linear
 * light for each particle. `stage` values are linear-light intensities for
 * procedural atmosphere and the galaxy plinth. Everything can be cross-faded
 * at runtime; no geometry needs to be fetched or regenerated for the stage.
 */
export const DEFAULT_THEME = 'aurora';

export const THEME_ORDER = ['aurora', 'aurum', 'violet'];

export const THEMES = Object.freeze({
  aurora: {
    id: 'aurora',
    index: '01',
    name: '极光夜航',
    en: 'AURORA NOCTURNE',
    title: '极光为幕，星尘成车。',
    swatch: 'linear-gradient(135deg, #5ce9ff 0%, #657cff 46%, #b995ff 72%, #ffd078 100%)',
    css: {
      accent: '#79e8ff',
      accentRgb: '121, 232, 255',
      accent2: '#b8a1ff',
      accent2Rgb: '184, 161, 255',
      warm: '#ffd27a',
      warmRgb: '255, 210, 122',
    },
    parts: {
      paint: { colors: ['#1fb4ff', '#67e2ff', '#d9f7ff'], intensity: 1.18, highlightChance: 0.09 },
      glass: { colors: ['#8977ff', '#b89eff', '#b9eaff'], intensity: 0.76, highlightChance: 0.08 },
      trim: { colors: ['#788ba5', '#bdcbdc'], intensity: 0.66 },
      frontLight: {
        housing: ['#89a9de', '#b9eaff'], lens: ['#b9eaff', '#77d7ff'],
        reflector: ['#f3fbff', '#ffd078'], emitter: ['#f3fbff', '#b9eaff'],
      },
      rearLight: {
        emitter: ['#ff2e59', '#ff6a4a', '#c81c4c'], lens: ['#c81c4c', '#ff2e59'],
      },
      plate: { colors: ['#d6efff'], intensity: 0.9 },
      emblem: { colors: ['#ffd078', '#fff0c9'], intensity: 2.2 },
      wheel: {
        dark: [0.24, 0.29, 0.42], darkLift: [0.11, 0.13, 0.16], darkGain: 0.72,
        warm: [0.985, 0.84, 0.36], warmGain: 1.46,
        bright: [0.99, 0.93, 0.82], brightGain: 1.12,
        mid: [0.77, 0.71, 0.56], midGain: 0.98,
        swatch: 'conic-gradient(from 205deg, #49637f, #ffd27f, #fff0c4, #ffb354, #586b86, #2e3e52, #ffbb61, #49637f)',
      },
    },
    stage: {
      skyTop: [0.004, 0.0095, 0.032],
      skyBottom: [0.0013, 0.0027, 0.0095],
      halo: [0.0085, 0.038, 0.088],
      haloWarm: [0.035, 0.016, 0.058],
      pool: [0.017, 0.060, 0.122],
      warmPool: [0.040, 0.014, 0.026],
      auroraA: [0.03, 0.425, 0.32],
      auroraB: [0.11, 0.165, 0.57],
      nebulaA: [0.022, 0.125, 0.31],
      nebulaB: [0.145, 0.062, 0.30],
      galaxyCore: [1.25, 0.78, 0.38],
      galaxyMid: [0.055, 0.60, 0.86],
      galaxyOuter: [0.22, 0.32, 0.98],
      galaxyAccent: [1.6, 0.94, 0.46],
      starCool: [0.62, 0.82, 1.0],
      starWarm: [1.0, 0.78, 0.52],
      starRose: [1.0, 0.54, 0.74],
      dustCool: [0.45, 0.78, 1.0],
      dustWarm: [1.0, 0.76, 0.43],
      dustAccent: [0.74, 0.54, 1.0],
      bokehA: [0.25, 0.68, 1.0],
      bokehB: [1.0, 0.63, 0.35],
      bokehC: [0.60, 0.42, 1.0],
      flow: [1.55, 2.15, 2.75],
      meteor: [2.5, 1.88, 1.12],
      ringWarm: [0.79, 0.51, 0.205],
      ringHot: [1.0, 0.81, 0.525],
      ringCool: [0.19, 0.50, 0.80],
    },
  },

  aurum: {
    id: 'aurum',
    index: '02',
    name: '鎏金玫瑰',
    en: 'ROSE AURUM',
    title: '玫瑰与流金，在星夜相逢。',
    swatch: 'linear-gradient(135deg, #ffb184 0%, #ff819f 42%, #ffd77a 78%, #fff2d5 100%)',
    css: {
      accent: '#ffd38a',
      accentRgb: '255, 211, 138',
      accent2: '#ff9ab1',
      accent2Rgb: '255, 154, 177',
      warm: '#ffe7b5',
      warmRgb: '255, 231, 181',
    },
    parts: {
      paint: { colors: ['#ff8b86', '#ffb38c', '#fff0d8'], intensity: 0.98, highlightChance: 0.11 },
      glass: { colors: ['#a56bff', '#d993ff', '#ffd7ff'], intensity: 0.72, highlightChance: 0.09 },
      trim: { colors: ['#b28a9e', '#ecd0d9'], intensity: 0.62 },
      frontLight: {
        housing: ['#d89ca2', '#ffe0d4'], lens: ['#fff0d0', '#ffc987'],
        reflector: ['#fff8e8', '#ffb050'], emitter: ['#fffaf0', '#ffe2b5'],
      },
      rearLight: {
        emitter: ['#ff334d', '#ff7d47', '#c51b3a'], lens: ['#c91b3f', '#ff405c'],
      },
      plate: { colors: ['#ffe8ce'], intensity: 0.86 },
      emblem: { colors: ['#ffd36e', '#fff5cf'], intensity: 2.15 },
      wheel: {
        dark: [0.29, 0.25, 0.39], darkLift: [0.14, 0.11, 0.15], darkGain: 0.73,
        warm: [1.0, 0.82, 0.45], warmGain: 1.55,
        bright: [1.0, 0.94, 0.82], brightGain: 1.16,
        mid: [0.9, 0.75, 0.54], midGain: 1.08,
        swatch: 'conic-gradient(from 205deg, #785b7e, #ffd3ad, #fff6e8, #ff998b, #8e708f, #3d304f, #ffc57c, #785b7e)',
      },
    },
    stage: {
      skyTop: [0.023, 0.0065, 0.025],
      skyBottom: [0.005, 0.0014, 0.006],
      halo: [0.112, 0.030, 0.050],
      haloWarm: [0.112, 0.058, 0.017],
      pool: [0.100, 0.042, 0.020],
      warmPool: [0.072, 0.023, 0.016],
      auroraA: [0.55, 0.125, 0.215],
      auroraB: [0.62, 0.34, 0.075],
      nebulaA: [0.255, 0.050, 0.115],
      nebulaB: [0.42, 0.15, 0.040],
      galaxyCore: [1.25, 0.72, 0.32],
      galaxyMid: [1.04, 0.275, 0.345],
      galaxyOuter: [0.44, 0.145, 0.67],
      galaxyAccent: [1.68, 1.0, 0.46],
      starCool: [0.94, 0.80, 1.0],
      starWarm: [1.0, 0.71, 0.41],
      starRose: [1.0, 0.46, 0.62],
      dustCool: [1.0, 0.72, 0.86],
      dustWarm: [1.0, 0.72, 0.39],
      dustAccent: [1.0, 0.46, 0.57],
      bokehA: [1.0, 0.58, 0.45],
      bokehB: [1.0, 0.76, 0.33],
      bokehC: [0.92, 0.43, 0.62],
      flow: [2.7, 1.70, 0.94],
      meteor: [2.7, 1.62, 0.86],
      ringWarm: [0.82, 0.52, 0.22],
      ringHot: [1.0, 0.84, 0.57],
      ringCool: [0.82, 0.44, 0.36],
    },
  },

  violet: {
    id: 'violet',
    index: '03',
    name: '紫曜星云',
    en: 'VIOLET ECLIPSE',
    title: '穿过紫罗兰色的星云，向光而行。',
    swatch: 'linear-gradient(135deg, #8578ff 0%, #c693ff 42%, #6ee7ff 74%, #ffb891 100%)',
    css: {
      accent: '#bfa9ff',
      accentRgb: '191, 169, 255',
      accent2: '#6fe5ff',
      accent2Rgb: '111, 229, 255',
      warm: '#ffc19a',
      warmRgb: '255, 193, 154',
    },
    parts: {
      paint: { colors: ['#706cff', '#a28dff', '#ead8ff'], intensity: 1.02, highlightChance: 0.1 },
      glass: { colors: ['#39c4ff', '#8ce6ff', '#e0fbff'], intensity: 0.78, highlightChance: 0.09 },
      trim: { colors: ['#8e93bd', '#d5d3f0'], intensity: 0.64 },
      frontLight: {
        housing: ['#9199e0', '#d4dcff'], lens: ['#c1f3ff', '#79ddff'],
        reflector: ['#fff6ff', '#ffd6e8'], emitter: ['#fbf6ff', '#d9e9ff'],
      },
      rearLight: {
        emitter: ['#ff2f73', '#ff6b9a', '#c31a66'], lens: ['#c31a66', '#ff3d8d'],
      },
      plate: { colors: ['#e6e1ff'], intensity: 0.86 },
      emblem: { colors: ['#ffe0a3', '#fff6e6'], intensity: 2.1 },
      wheel: {
        dark: [0.275, 0.285, 0.49], darkLift: [0.12, 0.12, 0.17], darkGain: 0.73,
        warm: [0.995, 0.70, 0.80], warmGain: 1.38,
        bright: [0.91, 0.92, 1.0], brightGain: 1.08,
        mid: [0.72, 0.68, 0.95], midGain: 0.96,
        swatch: 'conic-gradient(from 205deg, #575a8e, #ffd0df, #f4eeff, #ff9fb7, #7774b0, #34345c, #d5b3ff, #575a8e)',
      },
    },
    stage: {
      skyTop: [0.016, 0.006, 0.044],
      skyBottom: [0.0032, 0.0014, 0.013],
      halo: [0.078, 0.026, 0.165],
      haloWarm: [0.085, 0.017, 0.095],
      pool: [0.047, 0.021, 0.123],
      warmPool: [0.052, 0.012, 0.055],
      auroraA: [0.16, 0.17, 0.70],
      auroraB: [0.59, 0.10, 0.48],
      nebulaA: [0.12, 0.065, 0.41],
      nebulaB: [0.40, 0.058, 0.38],
      galaxyCore: [1.28, 0.68, 0.96],
      galaxyMid: [0.46, 0.31, 1.05],
      galaxyOuter: [0.105, 0.41, 0.97],
      galaxyAccent: [1.55, 0.86, 0.58],
      starCool: [0.68, 0.80, 1.0],
      starWarm: [1.0, 0.72, 0.9],
      starRose: [0.58, 0.9, 1.0],
      dustCool: [0.68, 0.56, 1.0],
      dustWarm: [1.0, 0.60, 0.85],
      dustAccent: [1.0, 0.72, 0.44],
      bokehA: [0.66, 0.54, 1.0],
      bokehB: [1.0, 0.55, 0.8],
      bokehC: [0.38, 0.78, 1.0],
      flow: [1.95, 1.55, 2.95],
      meteor: [2.5, 1.62, 2.15],
      ringWarm: [0.82, 0.44, 0.25],
      ringHot: [1.0, 0.745, 0.539],
      ringCool: [0.50, 0.42, 1.0],
    },
  },
});

export function getTheme(id) {
  return THEMES[id] ?? THEMES[DEFAULT_THEME];
}

/** Flat numeric copy of a theme's stage palette, used for smooth interpolation. */
export function resolveStage(theme) {
  const out = {};
  for (const [key, value] of Object.entries(theme.stage)) out[key] = [...value];
  return out;
}

/** Mix every numeric palette entry in place: current += (target - current) * t. */
export function mixStage(current, target, t) {
  for (const key of Object.keys(target)) {
    const a = current[key];
    const b = target[key];
    for (let i = 0; i < b.length; i++) a[i] += (b[i] - a[i]) * t;
  }
}

/** CSS custom properties for the cockpit HUD, interpolated by the browser. */
export function applyThemeCss(theme) {
  const root = document.documentElement.style;
  root.setProperty('--accent', theme.css.accent);
  root.setProperty('--accent-rgb', theme.css.accentRgb);
  root.setProperty('--accent-2', theme.css.accent2);
  root.setProperty('--accent-2-rgb', theme.css.accent2Rgb);
  root.setProperty('--warm', theme.css.warm);
  root.setProperty('--warm-rgb', theme.css.warmRgb);
}
