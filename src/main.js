import './style.css';
import {
  CATALOG,
  DENSITY_PRESETS,
  LEGEND_ORDER,
} from './particles/catalog.js';
import {
  loadMaterialMaps,
  loadSu7Surface,
  scatterParticles,
} from './particles/sampler.js';
import {
  applyThemeCss,
  DEFAULT_THEME,
  getTheme,
  THEMES,
  THEME_ORDER,
} from './particles/themes.js';
import { StardustStage } from './render/StardustStage.js';
import { AmbientSoundtrack } from './audio/AmbientSoundtrack.js';

const $ = (selector) => document.querySelector(selector);
const canvas = $('#stage');
const loadingScreen = $('#loadingScreen');
const loaderBar = $('#loaderBar');
const loaderCaption = $('#loaderCaption');
const materialKey = $('#materialKey');
const autoButton = $('#autoButton');
const autoButtonLabel = $('#autoButtonLabel');
const autoState = $('#autoState');
const autoLabel = $('#autoLabel');
const resetButton = $('#resetButton');
const replayButton = $('#replayButton');
const particleCountReadout = $('#particleCount');
const yawReadout = $('#yawReadout');
const fpsReadout = $('#fpsReadout');
const coordinateValue = $('.coordinate-value');
const themeOptions = $('#themeOptions');
const hudButton = $('#hudButton');
const hudRestore = $('#hudRestore');
const modeOptions = $('#modeOptions');
const legendKicker = $('#legendKicker');
const tagline = $('.tagline');
const interactionHint = $('.interaction-hint');
const audioButton = $('#audioButton');
const audioButtonLabel = $('#audioButtonLabel');
const fullscreenButton = $('#fullscreenButton');
const fullscreenButtonLabel = $('#fullscreenButtonLabel');

const TAU = Math.PI * 2;
const HOME = Object.freeze({
  // Nose to the left, three-quarter front: -π + 0.62 rad.
  yaw: -Math.PI + 0.62,
  elevation: 0.115,
  distance: 7.6,
});
const INTRO_SECONDS = 3.4;
// After the car settles on its front-left hero angle, hold long enough to let
// the first impression land before the slow automatic orbit begins.
const AUTO_GRACE_SECONDS = 2.4;
const AUTO_SPEED = 0.155;
const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
if (new URLSearchParams(window.location.search).has('debug')) {
  document.body.classList.add('is-debug');
}

const state = {
  stage: null,
  records: null,
  maps: null,
  cloud: null,
  density: 'standard',
  theme: DEFAULT_THEME,
  display: 'particles',
  time: 0,
  introElapsed: 0,
  intro: 0,
  revealed: false,
  introActive: true,
  autoRotate: !prefersReducedMotion,
  dragging: false,
  activePointer: null,
  lastPointerX: 0,
  lastPointerY: 0,
  lastMoveAt: 0,
  yawVelocity: 0,
  targetYaw: HOME.yaw,
  currentYaw: HOME.yaw,
  targetElevation: HOME.elevation,
  currentElevation: HOME.elevation,
  targetDistance: HOME.distance,
  currentDistance: HOME.distance,
  holdUntil: 0,
  previousFrame: 0,
  fps: 0,
  fpsFrames: 0,
  fpsSince: 0,
  lastTelemetryAt: 0,
  cloudBusy: false,
  fullscreenError: null,
};

const soundtrack = new AmbientSoundtrack({ onChange: () => updateAudioUi() });

let resolveReady;
let rejectReady;
const ready = new Promise((resolve, reject) => {
  resolveReady = resolve;
  rejectReady = reject;
});

/** Public research / QA hooks. The interaction itself does not depend on them. */
window.__SU7__ = {
  ready,
  setDensity: (key) => (key === 'standard' ? applyDensity(key) : false),
  setTheme: (id) => switchTheme(id),
  setDisplayMode: (mode, options = {}) => switchDisplayMode(mode, options),
  toggleAudio: () => toggleAudio(),
  toggleFullscreen: () => toggleFullscreen(),
  setView(options = {}) {
    if (Number.isFinite(options.yaw)) {
      state.targetYaw = options.yaw;
      state.currentYaw = options.yaw;
      state.yawVelocity = 0;
    }
    if (Number.isFinite(options.elevation)) {
      state.targetElevation = options.elevation;
      state.currentElevation = options.elevation;
    }
    if (Number.isFinite(options.distance)) {
      state.targetDistance = options.distance;
      state.currentDistance = options.distance;
    }
    if (typeof options.auto === 'boolean') {
      state.autoRotate = options.auto;
      if (options.auto) state.holdUntil = performance.now();
      updateAutoUi();
    } else if (options.auto === undefined) {
      state.holdUntil = performance.now() + 1e9;
    }
    state.stage.updateCamera(state.currentElevation, state.currentDistance);
  },
  replayIntro,
  getState() {
    return {
      density: state.density,
      theme: state.theme,
      display: state.display,
      displayBlend: state.stage?.displayBlend ?? 0,
      particleOpacity: state.stage?.uniforms.uCarOpacity.value ?? 1,
      modelReveal: state.stage?.modelReveal ?? 0,
      modelLoaded: Boolean(state.stage?.modelRoot),
      transitioning: Boolean(state.stage && state.stage.displayBlend > 0.00005 && state.stage.displayBlend < 0.99995),
      showcase: state.stage?.displayTarget === 1 ? 'gallery-turntable' : null,
      turntableYaw: state.stage?.turntableGroup?.rotation.y ?? null,
      audio: soundtrack.getState(),
      fullscreen: Boolean(document.fullscreenElement || document.webkitFullscreenElement),
      fullscreenSupported: Boolean((document.fullscreenEnabled ?? document.webkitFullscreenEnabled) && (document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen)),
      fullscreenError: state.fullscreenError,
      fullscreenActivation: state.fullscreenActivation ?? null,
      particleCount: state.cloud?.count ?? 0,
      partCounts: { ...(state.cloud?.counts ?? {}) },
      intro: state.intro,
      introElapsed: state.introElapsed,
      introActive: state.introActive,
      yaw: state.currentYaw,
      yawDegrees: ((state.currentYaw * 180) / Math.PI) % 360,
      elevation: state.currentElevation,
      distance: state.currentDistance,
      autoRotate: state.autoRotate,
      dragging: state.dragging,
      fps: state.fps,
      colorMix: state.stage?.uniforms.uThemeMix.value ?? 0,
      layerCounts: state.stage?.galaxyInfo ? { galaxy: state.stage.galaxyInfo.total, dais: state.stage.daisInfo?.total ?? 0 } : null,
      hdr: state.stage?.hdrType === 1016 ? 'half-float' : 'uint8-fallback',
      webgl2: state.stage?.renderer.capabilities.isWebGL2 ?? false,
      renderer: (() => {
        const gl = state.stage?.renderer.getContext();
        if (!gl) return null;
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      })(),
      drawingBuffer: state.stage ? [state.stage.renderer.domElement.width, state.stage.renderer.domElement.height] : null,
      galaxy: state.stage?.galaxyInfo ?? null,
      surface: state.records?.map((record) => ({
        category: record.category,
        material: record.material,
        source: record.source,
        area: Number(record.area.toFixed(3)),
      })),
    };
  },
};

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function setLoader(fraction, caption) {
  loaderBar.style.width = `${Math.round(clamp(fraction, 0, 1) * 100)}%`;
  if (caption) loaderCaption.textContent = caption;
}

function showFatal(error) {
  console.error(error);
  loadingScreen.classList.add('is-done');
  const box = $('#fatalError');
  box.hidden = false;
  if (error?.message && !/webgl/i.test(error.message)) {
    $('#fatalMessage').textContent = `星尘引擎启动失败：${error.message}`;
  }
}

function buildLegend() {
  const fragment = document.createDocumentFragment();
  for (const key of LEGEND_ORDER) {
    const meta = CATALOG[key];
    const item = document.createElement('div');
    item.className = 'material-item';
    item.dataset.kind = key;
    item.title = `${meta.label} · ${meta.en}`;
    item.innerHTML = `<i style="--swatch:${meta.swatch}"></i><span>${meta.label}</span><span class="material-count" data-count="${key}">--</span>`;
    fragment.appendChild(item);
  }
  materialKey.replaceChildren(fragment);
}

function themeSwatch(theme, key) {
  const p = theme.parts;
  switch (key) {
    case 'paint': return p.paint.colors[1] ?? p.paint.colors[0];
    case 'glass': return p.glass.colors[0];
    case 'trim': return p.trim.colors[1];
    case 'wheel': return p.wheel.swatch;
    case 'frontLight': return p.frontLight.emitter[0];
    case 'rearLight': return p.rearLight.emitter[0];
    case 'plate': return p.plate.colors[0];
    case 'emblem': return p.emblem.colors[0];
    default: return '#ffffff';
  }
}

function applyLegendTheme(theme) {
  for (const key of LEGEND_ORDER) {
    const dot = materialKey.querySelector(`[data-kind="${key}"] i`);
    if (!dot) continue;
    const swatch = themeSwatch(theme, key);
    if (key === 'wheel') dot.style.background = swatch;
    else dot.style.setProperty('--swatch', swatch);
  }
}

function buildThemeOptions() {
  if (!themeOptions) return;
  const fragment = document.createDocumentFragment();
  for (const id of THEME_ORDER) {
    const theme = THEMES[id];
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme-option';
    button.dataset.theme = id;
    button.title = theme.title;
    button.innerHTML = `<i style="--theme-swatch:${theme.swatch}"></i><span class="theme-index">${theme.index}</span><span class="theme-name">${theme.name}</span><small>${theme.en}</small>`;
    fragment.appendChild(button);
  }
  themeOptions.replaceChildren(fragment);
}

function applyThemeUi(theme) {
  applyThemeCss(theme);
  document.body.dataset.theme = theme.id;
  const tagline = $('.tagline');
  if (tagline) tagline.textContent = theme.title;
  applyLegendTheme(theme);
  themeOptions?.querySelectorAll('.theme-option').forEach((button) => {
    const active = button.dataset.theme === theme.id;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function compactCount(value) {
  if (value >= 10_000) return `${(value / 1000).toFixed(1)}k`;
  if (value >= 1000) return `${(value / 1000).toFixed(2)}k`;
  return String(value);
}

function refreshLegend(cloud) {
  for (const key of LEGEND_ORDER) {
    const node = materialKey.querySelector(`[data-count="${key}"]`);
    const count = cloud.counts[key] ?? 0;
    node.textContent = compactCount(count);
    node.title = `${count.toLocaleString('en-US')} 个粒子`;
  }
  particleCountReadout.textContent = cloud.count.toLocaleString('en-US');
  coordinateValue.textContent = `${cloud.count.toLocaleString('en-US')} 点`;
}

async function applyDensity(key) {
  if (!(key in DENSITY_PRESETS) || !state.records || state.cloudBusy) return false;
  state.cloudBusy = true;
  // Let the pressed state paint before the short CPU sampling burst.
  await new Promise((resolve) => requestAnimationFrame(resolve));
  try {
    const cloud = scatterParticles(state.records, DENSITY_PRESETS[key].count, state.maps, state.theme);
    state.stage.setCloud(cloud);
    state.cloud = cloud;
    state.density = key;
    refreshLegend(cloud);
    return true;
  } finally {
    state.cloudBusy = false;
  }
}

function switchTheme(id) {
  if (state.display !== 'particles' || !(id in THEMES) || id === state.theme || !state.records || !state.cloud || state.cloudBusy) return false;
  const theme = getTheme(id);
  // Geometry RNG is independent from palette RNG: same positions, new roles.
  const recoloured = scatterParticles(state.records, state.cloud.count, state.maps, theme);
  state.stage.beginColorTransition(recoloured.colors);
  state.stage.setTheme(theme);
  state.theme = id;
  applyThemeUi(theme);
  return true;
}

const LEGEND_STARDUST = '<i></i> 八种星尘 <span>·</span> 一束流光';
const LEGEND_SHOWROOM = '<i></i> 展台模型 <span>·</span> SU7 by s1657270997 <span>·</span> CC BY 4.0';
const HINT_PARTICLES = '拖拽环视 <b>·</b> 滚轮远近 <b>·</b> 双击归位 <b>·</b> <kbd>M</kbd> 粒子/展台 <b>·</b> <kbd>1</kbd>–<kbd>3</kbd> 换幕 <b>·</b> <kbd>F</kbd> 全屏 <b>·</b> <kbd>N</kbd> 配乐 <b>·</b> <kbd>H</kbd> 静赏';
const HINT_SHOWROOM = '拖拽转台 <b>·</b> 滚轮远近 <b>·</b> 双击归位 <b>·</b> <kbd>M</kbd> 展台/粒子 <b>·</b> <kbd>空格</kbd> 旋转展台 <b>·</b> <kbd>F</kbd> 全屏 <b>·</b> <kbd>N</kbd> 配乐 <b>·</b> <kbd>H</kbd> 静赏';

function setDisplaySkin(skin) {
  if (document.body.dataset.display !== skin) document.body.dataset.display = skin;
}

function applyDisplayUi({ immediate = false } = {}) {
  const isShowroom = state.display === 'showcase';
  modeOptions?.querySelectorAll('button[data-mode]').forEach((button) => {
    const active = button.dataset.mode === state.display;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  if (legendKicker) legendKicker.innerHTML = isShowroom ? LEGEND_SHOWROOM : LEGEND_STARDUST;
  if (tagline) tagline.textContent = isShowroom ? '白色展厅，旋转展台。' : '极光为幕，星尘成车。';
  if (interactionHint) interactionHint.innerHTML = isShowroom ? HINT_SHOWROOM : HINT_PARTICLES;
  updateAutoUi();
  const blend = state.stage?.displayBlend ?? (isShowroom ? 1 : 0);
  if (immediate || !state.stage || blend >= 0.99995) setDisplaySkin(state.display);
}

// Hysteresis keeps the ink light while night is still visible and switches to
// the charcoal gallery palette only once the light iris covers the viewport.
function syncDisplaySkin() {
  const blend = state.stage?.displayBlend ?? 0;
  document.body.classList.toggle('is-transitioning', blend > 0.00005 && blend < 0.99995);
  if (blend > 0.86 && document.body.dataset.display !== 'showcase') setDisplaySkin('showcase');
  else if (blend < 0.14 && document.body.dataset.display !== 'particles') setDisplaySkin('particles');
}

function switchDisplayMode(mode, { immediate = false } = {}) {
  const canonical = mode === 'model' ? 'showcase' : mode;
  if (!['particles', 'showcase'].includes(canonical) || !state.stage?.modelRoot) return false;
  state.display = canonical;
  state.stage.setDisplayMode(canonical, { immediate });
  soundtrack.setMood(canonical);
  applyDisplayUi({ immediate });
  return true;
}

function updateAudioUi() {
  if (!audioButton) return;
  const audio = soundtrack.getState();
  let uiState = 'unsupported';
  if (audio.supported) {
    if (audio.playing && audio.enabled) uiState = 'playing';
    else if (audio.muted) uiState = 'muted';
    else uiState = 'pending';
  }
  audioButton.dataset.audioState = uiState;
  audioButton.classList.toggle('is-on', uiState === 'playing');
  audioButton.setAttribute('aria-pressed', String(uiState === 'playing'));
  audioButton.disabled = !audio.supported;
  audioButton.style.display = audio.supported ? '' : 'none';
  if (audioButtonLabel) audioButtonLabel.textContent = uiState === 'playing' ? '静音' : '开启音乐';
  audioButton.title = uiState === 'playing'
    ? '关闭背景音乐 / 静音（N）'
    : (audio.supported ? '开启背景音乐（N）' : '当前浏览器不支持背景音乐');
}

async function toggleAudio() {
  if (!soundtrack.supported) return false;
  const result = await soundtrack.toggle();
  updateAudioUi();
  return result;
}

function fullscreenActive() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

function fullscreenSupported() {
  return Boolean((document.fullscreenEnabled ?? document.webkitFullscreenEnabled)
    && (document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen));
}

function updateFullscreenUi() {
  if (!fullscreenButton) return;
  if (!fullscreenSupported()) { fullscreenButton.style.display = 'none'; return; }
  const active = fullscreenActive();
  fullscreenButton.classList.toggle('is-fullscreen', active);
  fullscreenButton.setAttribute('aria-pressed', String(active));
  if (fullscreenButtonLabel) fullscreenButtonLabel.textContent = active ? '退出全屏' : '全屏';
  fullscreenButton.title = active ? '退出全屏（F）' : '进入全屏（F）';
}

async function toggleFullscreen() {
  state.fullscreenError = null;
  state.fullscreenActivation = Boolean(navigator.userActivation?.isActive);
  try {
    if (fullscreenActive()) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } else if (document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    } else if (document.documentElement.webkitRequestFullscreen) {
      document.documentElement.webkitRequestFullscreen();
    }
  } catch (error) {
    // Some embedded previews disallow the Fullscreen API; leave the UI honest.
    state.fullscreenError = error?.message ? `${error.name}: ${error.message}` : String(error);
  }
  updateFullscreenUi();
}

function updateAutoUi() {
  const inShowroom = state.display === 'showcase';
  autoButton.classList.toggle('is-on', state.autoRotate);
  autoButton.setAttribute('aria-pressed', String(state.autoRotate));
  autoButtonLabel.textContent = state.autoRotate
    ? (inShowroom ? '暂停转台' : '暂停环视')
    : (inShowroom ? '自动转台' : '自动环视');
  autoButton.title = inShowroom
    ? '自动旋转展台 / 暂停旋转（空格）'
    : '自动环视 / 暂停环视（空格）';
  autoState.classList.toggle('is-paused', !state.autoRotate);
  autoLabel.textContent = state.autoRotate
    ? (inShowroom ? '转台自动旋转' : '自动环视')
    : (inShowroom ? '转台手动旋转' : '手动环视');
}

function toggleAuto() {
  state.autoRotate = !state.autoRotate;
  state.yawVelocity = 0;
  state.holdUntil = state.autoRotate ? performance.now() : Number.POSITIVE_INFINITY;
  updateAutoUi();
}

function resetView() {
  const turns = Math.round((state.currentYaw - HOME.yaw) / TAU);
  state.targetYaw = HOME.yaw + turns * TAU;
  state.targetElevation = HOME.elevation;
  state.targetDistance = HOME.distance;
  state.yawVelocity = 0;
  state.holdUntil = performance.now() + 1100;
}

function replayIntro() {
  // Replaying the gathering ritual always returns to the star-dust form.
  if (state.display !== 'particles') switchDisplayMode('particles');
  state.introElapsed = 0;
  state.intro = 0;
  state.introActive = true;
  state.holdUntil = performance.now() + (INTRO_SECONDS + AUTO_GRACE_SECONDS) * 1000;
}

function bindInteractions() {
  autoButton.addEventListener('click', toggleAuto);
  resetButton.addEventListener('click', resetView);
  replayButton.addEventListener('click', replayIntro);
  audioButton?.addEventListener('click', () => { toggleAudio(); });
  fullscreenButton?.addEventListener('click', () => { toggleFullscreen(); });
  document.addEventListener('fullscreenchange', updateFullscreenUi);
  document.addEventListener('webkitfullscreenchange', updateFullscreenUi);
  // Any first trusted gesture (drag, key, another button) lets the music begin;
  // the music button itself is handled by its own click so it can start/mute.
  window.addEventListener('pointerdown', (event) => {
    if (event.target instanceof Element && event.target.closest('#audioButton')) return;
    soundtrack.unlock();
  }, { capture: true });
  modeOptions?.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-mode]');
    if (button) switchDisplayMode(button.dataset.mode);
  });
  hudButton?.addEventListener('click', () => document.body.classList.add('hud-hidden'));
  hudRestore?.addEventListener('click', () => document.body.classList.remove('hud-hidden'));
  themeOptions?.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-theme]');
    if (button) switchTheme(button.dataset.theme);
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (state.activePointer !== null) return;
    state.activePointer = event.pointerId;
    state.dragging = true;
    state.lastPointerX = event.clientX;
    state.lastPointerY = event.clientY;
    state.lastMoveAt = performance.now();
    state.yawVelocity = 0;
    canvas.setPointerCapture?.(event.pointerId);
    canvas.classList.add('is-dragging');
  });

  canvas.addEventListener('pointermove', (event) => {
    if (!state.dragging || event.pointerId !== state.activePointer) return;
    const now = performance.now();
    const dx = event.clientX - state.lastPointerX;
    const dy = event.clientY - state.lastPointerY;
    state.lastPointerX = event.clientX;
    state.lastPointerY = event.clientY;
    const deltaYaw = dx * 0.0074;
    state.targetYaw += deltaYaw;
    state.targetElevation = clamp(state.targetElevation - dy * 0.0036, -0.035, 0.41);
    const elapsed = Math.max(8, now - state.lastMoveAt) / 1000;
    const instantaneous = clamp(deltaYaw / elapsed, -8.5, 8.5);
    state.yawVelocity += (instantaneous - state.yawVelocity) * 0.34;
    state.lastMoveAt = now;
  });

  const releasePointer = (event) => {
    if (event.pointerId !== state.activePointer) return;
    if (performance.now() - state.lastMoveAt > 110) state.yawVelocity = 0;
    state.activePointer = null;
    state.dragging = false;
    state.holdUntil = performance.now() + 1700;
    canvas.classList.remove('is-dragging');
    try {
      canvas.releasePointerCapture?.(event.pointerId);
    } catch {
      /* pointer may already be released by the OS */
    }
  };
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('lostpointercapture', (event) => {
    if (event.pointerId === state.activePointer) releasePointer(event);
  });

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 32 : event.deltaY;
      state.targetDistance = clamp(state.targetDistance + delta * 0.0027, 5.4, 10.8);
      state.holdUntil = Math.max(state.holdUntil, performance.now() + 2200);
    },
    { passive: false },
  );

  canvas.addEventListener('dblclick', resetView);

  window.addEventListener('keydown', (event) => {
    if (event.key === 'n' || event.key === 'N') {
      event.preventDefault();
      if (!event.repeat) toggleAudio();
      return;
    }
    if (event.key === 'f' || event.key === 'F') {
      event.preventDefault();
      if (!event.repeat) toggleFullscreen();
      return;
    }
    soundtrack.unlock();
    if (event.key === ' ' && event.target instanceof Element && event.target.closest('button')) return;
    if (event.key === 'ArrowLeft') {
      state.targetYaw -= 0.16;
      state.holdUntil = performance.now() + 1700;
    } else if (event.key === 'ArrowRight') {
      state.targetYaw += 0.16;
      state.holdUntil = performance.now() + 1700;
    } else if (event.key === 'ArrowUp') {
      state.targetElevation = clamp(state.targetElevation + 0.055, -0.035, 0.41);
      state.holdUntil = performance.now() + 1700;
    } else if (event.key === 'ArrowDown') {
      state.targetElevation = clamp(state.targetElevation - 0.055, -0.035, 0.41);
      state.holdUntil = performance.now() + 1700;
    } else if (event.key === ' ' || event.key === 'p' || event.key === 'P') {
      event.preventDefault();
      toggleAuto();
    } else if (event.key === '1' || event.key === '2' || event.key === '3') {
      if (state.display === 'particles') switchTheme(THEME_ORDER[Number(event.key) - 1]);
    } else if (event.key === 'h' || event.key === 'H') {
      document.body.classList.toggle('hud-hidden');
    } else if (event.key === 'm' || event.key === 'M') {
      switchDisplayMode(state.display === 'showcase' ? 'particles' : 'showcase');
    } else if (event.key === 'r' || event.key === 'R') {
      replayIntro();
    } else if (event.key === 'Home' || event.key === '0') {
      resetView();
    }
  });

  window.addEventListener('resize', () => state.stage.resize(window.innerWidth, window.innerHeight));
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    $('#fatalMessage').textContent = '图形上下文被系统回收，请刷新页面重新点亮星尘。';
    $('#fatalError').hidden = false;
  });
}

function updateTelemetry(now) {
  if (now - state.lastTelemetryAt < 100) return;
  state.lastTelemetryAt = now;
  const degrees = ((((state.currentYaw * 180) / Math.PI) % 360) + 360) % 360;
  yawReadout.textContent = `${String(Math.round(degrees)).padStart(3, '0')}°`;
  fpsReadout.textContent = String(state.fps);
}

function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - state.previousFrame) / 1000 || 0.016));
  state.previousFrame = now;
  state.time += dt;

  if (state.revealed) state.introElapsed += dt;
  const introLinear = clamp(state.introElapsed / INTRO_SECONDS, 0, 1);
  state.intro = introLinear * introLinear * (3 - 2 * introLinear);
  if (introLinear >= 1) state.introActive = false;

  if (!state.dragging) {
    if (Math.abs(state.yawVelocity) > 0.002) {
      state.targetYaw += state.yawVelocity * dt;
      state.yawVelocity *= Math.exp(-dt * 3.45);
    } else {
      state.yawVelocity = 0;
    }
    if (state.autoRotate && now >= state.holdUntil) {
      state.targetYaw += AUTO_SPEED * dt;
    }
  }

  const yawFollow = 1 - Math.exp(-dt * 10.5);
  const cameraFollow = 1 - Math.exp(-dt * 8.5);
  state.currentYaw += (state.targetYaw - state.currentYaw) * yawFollow;
  state.currentElevation += (state.targetElevation - state.currentElevation) * cameraFollow;
  state.currentDistance += (state.targetDistance - state.currentDistance) * cameraFollow;

  const stage = state.stage;
  stage.uniforms.uYaw.value = state.currentYaw;
  stage.uniforms.uIntro.value = state.intro;
  stage.updateCamera(state.currentElevation, state.currentDistance);
  stage.render(state.time, dt);
  syncDisplaySkin();

  state.fpsFrames += 1;
  if (!state.fpsSince) state.fpsSince = now;
  if (now - state.fpsSince >= 500) {
    state.fps = Math.round((state.fpsFrames * 1000) / (now - state.fpsSince));
    state.fpsFrames = 0;
    state.fpsSince = now;
  }
  updateTelemetry(now);
  requestAnimationFrame(frame);
}

async function boot() {
  buildLegend();
  buildThemeOptions();
  applyThemeUi(getTheme(state.theme));
  updateAutoUi();
  updateAudioUi();
  updateFullscreenUi();
  applyDisplayUi({ immediate: true });
  setLoader(0.08, '载入车身曲面与材质角色…');

  try {
    state.stage = new StardustStage(canvas, state.theme);
  } catch (error) {
    showFatal(error);
    rejectReady(error);
    return;
  }
  bindInteractions();
  setLoader(0.14, '解码 SU7 三维曲面…');

  try {
    const loaded = await loadSu7Surface((progress) => {
      setLoader(0.14 + progress * 0.4, '解码 SU7 三维曲面…');
    });
    state.records = loaded.records;
    state.stage.setOriginalModel(loaded.originalRoot);
    state.stage.warmOriginalModel();
    state.stage.setCarProxy(loaded.root);
    setLoader(0.58, '识别车漆、玻璃、轮组与灯组…');
    state.maps = await loadMaterialMaps();
    setLoader(0.72, '按部件角色播撒星尘…');
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await applyDensity('standard');
    setLoader(0.94, '点亮第一帧星河…');
    state.previousFrame = performance.now();
    requestAnimationFrame(frame);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    setLoader(1, '星尘已就绪');
    await new Promise((resolve) => setTimeout(resolve, 180));
    loadingScreen.classList.add('is-done');
    state.revealed = true;
    state.introElapsed = 0;
    state.holdUntil = performance.now() + (INTRO_SECONDS + AUTO_GRACE_SECONDS) * 1000;
    resolveReady(window.__SU7__.getState());
  } catch (error) {
    showFatal(error);
    rejectReady(error);
  }
}

boot();
