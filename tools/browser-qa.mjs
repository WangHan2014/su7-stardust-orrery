/**
 * Drive real Chrome through the DevTools protocol: wait for the particle
 * engine, collect console/network errors and capture full-page screenshots.
 *
 * Run with Node 22+ (the bundled DSH runtime works) while Vite is on :5177.
 *   node tools/browser-qa.mjs --out-dir preview --width 1600 --height 1000
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.dirname(here);
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};
const URL_TO_TEST = option('url', 'http://127.0.0.1:5177/');
const width = Number(option('width', '1600'));
const height = Number(option('height', '1000'));
const outDir = path.resolve(option('out-dir', path.join(project, 'preview')));
const only = option('shots', '');
const mode = option('mode', 'shots');
const gpuMode = option('gpu', 'software');
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const HOME_YAW = -Math.PI + 0.62;
const scenarios = {
  'hero-live': { yaw: HOME_YAW, elevation: 0.115, distance: 7.6, auto: false },
  'hero-aurum': { theme: 'aurum', yaw: HOME_YAW, elevation: 0.115, distance: 7.6, auto: false },
  'hero-violet': { theme: 'violet', yaw: HOME_YAW, elevation: 0.115, distance: 7.6, auto: false },
  'art-aurora': { theme: 'aurora', yaw: HOME_YAW, elevation: 0.115, distance: 7.6, auto: false, hideHud: true },
  'artwork-pure': { theme: 'aurora', yaw: HOME_YAW, elevation: 0.115, distance: 7.6, auto: false, hideHud: true, silentUi: true },
  '01-front34': { yaw: HOME_YAW, elevation: 0.115, distance: 7.6 },
  '02-front': { yaw: -1.5708, elevation: 0.115, distance: 7.6 },
  '03-side': { yaw: 0, elevation: 0.09, distance: 7.6 },
  '04-rear34': { yaw: 0.62, elevation: 0.115, distance: 7.6 },
  '05-rear': { yaw: 1.5708, elevation: 0.115, distance: 7.6 },
  '06-other-side': { yaw: Math.PI, elevation: 0.115, distance: 7.6 },
  'showroom-hero': { display: 'showcase', yaw: HOME_YAW, elevation: 0.115, distance: 7.6 },
  'showroom-side': { display: 'showcase', yaw: 0, elevation: 0.09, distance: 7.6 },
  'showroom-rear34': { display: 'showcase', yaw: 0.62, elevation: 0.115, distance: 7.6 },
  'showroom-pure': { display: 'showcase', yaw: HOME_YAW, elevation: 0.115, distance: 7.6, hideHud: true, silentUi: true },
};
const selected = only
  ? only.split(',').map((x) => x.trim()).filter(Boolean).map((name) => [name, scenarios[name] ?? { yaw: Number(name), elevation: 0.115, distance: 7.6 }])
  : Object.entries(scenarios);

fs.mkdirSync(outDir, { recursive: true });
const port = await freePort();
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'su7-stardust-qa-'));
const gpuFlags = gpuMode === 'hardware'
  ? ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization']
  : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const headed = process.env.SU7_QA_HEADED === '1';
const chrome = spawn(chromePath, [
  ...(headed ? ['--window-position=60,40'] : ['--headless=new']),
  '--hide-scrollbars', '--mute-audio', '--no-first-run',
  '--disable-extensions', '--disable-background-networking', '--disable-component-update',
  '--no-default-browser-check', '--disable-features=Translate,MediaRouter',
  '--force-device-scale-factor=1', `--window-size=${width},${height}`,
  ...gpuFlags,
  '--enable-webgl', '--enable-webgl2-compute-context',
  '--remote-allow-origins=*', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  'about:blank',
], { stdio: 'ignore', windowsHide: !headed });

let ws;
const logs = [];
const errors = [];
const failed = [];
let nextId = 1;
const pending = new Map();
let send;

try {
  let version;
  for (let i = 0; i < 160; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) { version = await r.json(); break; }
    } catch {}
    await sleep(100);
  }
  if (!version) throw new Error('Chrome debug endpoint did not start');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((t) => t.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('CDP socket failed')); });
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const handler = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) handler.reject(new Error(message.error.message));
      else handler.resolve(message.result);
      return;
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      const text = message.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      logs.push(`${message.params.type}: ${text}`);
    } else if (message.method === 'Runtime.exceptionThrown') {
      errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    } else if (message.method === 'Log.entryAdded') {
      const entry = message.params.entry;
      if (entry.level === 'error' || entry.level === 'warning') logs.push(`${entry.level}: ${entry.text}`);
    } else if (message.method === 'Network.loadingFailed') {
      failed.push(`${message.params.errorText} ${message.params.type}`);
    }
  };
  send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression, awaitPromise = false, userGesture = false) => {
    const response = await send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true, userGesture });
    if (response.exceptionDetails) {
      throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text);
    }
    return response.result.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: URL_TO_TEST });

  let pageState;
  for (let i = 0; i < 200; i++) {
    try {
      pageState = await evaluate('typeof window.__SU7__ !== "undefined"');
      if (pageState) break;
    } catch {}
    await sleep(150);
  }
  if (!pageState) throw new Error('Prototype boot hook never appeared');
  const readyState = await evaluate('window.__SU7__.ready', true);
  console.log('READY', JSON.stringify(readyState));

  // Wait until the 3.4 s gather animation has settled.
  let settled;
  for (let i = 0; i < 180; i++) {
    settled = await evaluate('window.__SU7__.getState()');
    if (settled.intro >= 0.999 && !settled.introActive) break;
    await sleep(200);
  }
  console.log('SETTLED', JSON.stringify(settled));

  if (mode === 'intro') {
    await evaluate(`window.__SU7__.setView({yaw:${HOME_YAW},elevation:0.115,distance:7.6,auto:false})`);
    await evaluate('window.__SU7__.replayIntro()');
    for (const [label, threshold] of [['early', 0.06], ['swirl', 0.34], ['gather', 0.72], ['settled', 0.995]]) {
      for (let i = 0; i < 160; i++) {
        const snapshot = await evaluate('window.__SU7__.getState()');
        if (snapshot.intro >= threshold) break;
        await sleep(150);
      }
      const introState = await evaluate('window.__SU7__.getState()');
      const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      fs.writeFileSync(path.join(outDir, `intro-${label}.png`), Buffer.from(shot.data, 'base64'));
      console.log(`INTRO ${label} e=${introState.intro.toFixed(3)} elapsed=${introState.introElapsed.toFixed(2)}s fps=${introState.fps}`);
    }
  } else if (mode === 'transition') {
    await evaluate(`window.__SU7__.setView({yaw:${HOME_YAW},elevation:0.115,distance:7.6,auto:false})`);
    await sleep(500);
    await evaluate('window.__SU7__.setTheme("aurum")');
    for (const [label, threshold] of [['sweep-1', 0.12], ['sweep-2', 0.42], ['sweep-3', 0.74], ['arrived', 0.999]]) {
      let snapshot;
      for (let i = 0; i < 120; i++) {
        snapshot = await evaluate('window.__SU7__.getState()');
        if (snapshot.colorMix >= threshold) break;
        await sleep(80);
      }
      snapshot = await evaluate('window.__SU7__.getState()');
      const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      fs.writeFileSync(path.join(outDir, `transition-${label}.png`), Buffer.from(shot.data, 'base64'));
      console.log(`TRANSITION ${label} mix=${snapshot.colorMix.toFixed(3)} theme=${snapshot.theme} fps=${snapshot.fps}`);
    }
  } else if (mode === 'exhibit') {
    await evaluate(`window.__SU7__.setView({yaw:${HOME_YAW},elevation:0.115,distance:7.6,auto:false})`);
    await sleep(500);
    await evaluate('document.querySelector(\'[data-mode="showcase"]\').click()');
    for (const [label, threshold] of [['01-night', 0.04], ['02-opening', 0.26], ['03-halo', 0.50], ['04-gallery', 0.76], ['05-arrived', 0.999]]) {
      let snapshot;
      for (let i = 0; i < 160; i++) {
        snapshot = await evaluate('window.__SU7__.getState()');
        if (snapshot.displayBlend >= threshold) break;
        await sleep(25);
      }
      const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      fs.writeFileSync(path.join(outDir, `exhibit-${label}.png`), Buffer.from(shot.data, 'base64'));
      const currentSkin = await evaluate('document.body.dataset.display');
      console.log(`EXHIBIT ${label} blend=${snapshot.displayBlend.toFixed(3)} skin=${currentSkin} display=${snapshot.display} transitioning=${snapshot.transitioning}`);
    }
    await sleep(900);
    const beforeDrag = await evaluate('window.__SU7__.getState()');
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: width * 0.5, y: height * 0.48, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 14; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: width * 0.5 + i * 10, y: height * 0.48, button: 'left', buttons: 1 });
      await sleep(16);
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: width * 0.5 + 140, y: height * 0.48, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(450);
    const afterDrag = await evaluate('window.__SU7__.getState()');
    const skin = await evaluate('document.body.dataset.display');
    console.log('SHOWROOM_DRAG', JSON.stringify({ beforeYaw: beforeDrag.yaw, afterYaw: afterDrag.yaw, turntableYaw: afterDrag.turntableYaw, deltaYawVsTurntable: afterDrag.yaw - afterDrag.turntableYaw, beforeDeg: beforeDrag.yawDegrees, afterDeg: afterDrag.yawDegrees, display: afterDrag.display, blend: afterDrag.displayBlend, fps: afterDrag.fps, skin }));
    await evaluate('document.querySelector(\'[data-mode="particles"]\').click()');
    for (const [label, threshold] of [['01-iris-closing', 0.76], ['02-stars-return', 0.46], ['03-nightfall', 0.16]]) {
      let snapshot;
      for (let i = 0; i < 160; i++) {
        snapshot = await evaluate('window.__SU7__.getState()');
        if (snapshot.displayBlend <= threshold) break;
        await sleep(25);
      }
      const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      fs.writeFileSync(path.join(outDir, `exhibit-return-${label}.png`), Buffer.from(shot.data, 'base64'));
      console.log(`EXHIBIT_RETURN ${label} blend=${snapshot.displayBlend.toFixed(3)} display=${snapshot.display}`);
    }
    let returned;
    for (let i = 0; i < 160; i++) {
      returned = await evaluate('window.__SU7__.getState()');
      if (returned.displayBlend <= 0.0001) break;
      await sleep(25);
    }
    await sleep(450);
    returned = await evaluate('window.__SU7__.getState()');
    const finalSkin = await evaluate('document.body.dataset.display');
    console.log('RETURN', JSON.stringify({ display: returned.display, blend: returned.displayBlend, fps: returned.fps, skin: finalSkin, density: returned.density, particles: returned.particleCount }));
  } else if (mode === 'media') {
    const snapshotMedia = () => evaluate(`(() => {
      const s = window.__SU7__.getState();
      const a = document.querySelector('#audioButton');
      const f = document.querySelector('#fullscreenButton');
      return {
        audio: s.audio,
        fullscreen: s.fullscreen,
        fullscreenSupported: s.fullscreenSupported,
        fullscreenError: s.fullscreenError,
        fullscreenActivation: s.fullscreenActivation,
        audioUi: { state: a?.dataset.audioState, label: document.querySelector('#audioButtonLabel')?.textContent, pressed: a?.getAttribute('aria-pressed') },
        fullscreenUi: { label: document.querySelector('#fullscreenButtonLabel')?.textContent, pressed: f?.getAttribute('aria-pressed'), cls: f?.classList.contains('is-fullscreen') },
      };
    })()`);
    const clickSelector = async (selector) => {
      const rect = await evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      const x = Math.round(rect.x);
      const y = Math.round(rect.y);
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
      await sleep(55);
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(260);
    };
    console.log('MEDIA initial', JSON.stringify(await snapshotMedia()));
    // A real trusted click starts the deferred AudioContext (autoplay policy).
    await clickSelector('#audioButton');
    for (const wait of [600, 1100, 1700]) { await sleep(wait); console.log(`MEDIA playing+${wait}`, JSON.stringify((await snapshotMedia()).audio)); }
    const started = await snapshotMedia();
    // Second click = mute; allow the master fade to settle.
    await clickSelector('#audioButton');
    await sleep(700);
    const muted = await snapshotMedia();
    console.log('MEDIA muted', JSON.stringify(muted));
    // Third click = unmute.
    await clickSelector('#audioButton');
    await sleep(1500);
    const unmuted = await snapshotMedia();
    console.log('MEDIA unmuted', JSON.stringify(unmuted));
    // Real fullscreen button click, then exit using the same button.
    // Chromium's fullscreen gate also requires the page/window to be focused.
    await send('Page.bringToFront');
    await sleep(350);
    await clickSelector('#fullscreenButton');
    await sleep(650);
    const full = await snapshotMedia();
    console.log('MEDIA fullscreen-in', JSON.stringify({ fullscreen: full.fullscreen, supported: full.fullscreenSupported, error: full.fullscreenError, activation: full.fullscreenActivation, ui: full.fullscreenUi }));
    const hitTest = await evaluate(`(() => { const r = document.querySelector('#fullscreenButton').getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2); return { rect: { x:r.x, y:r.y, w:r.width, h:r.height }, hit: el?.id || el?.tagName, active: navigator.userActivation?.isActive }; })()`);
    console.log('MEDIA fullscreen-hit', JSON.stringify(hitTest));
    await clickSelector('#fullscreenButton');
    await sleep(650);
    const notFull = await snapshotMedia();
    console.log('MEDIA fullscreen-out', JSON.stringify({ fullscreen: notFull.fullscreen, ui: notFull.fullscreenUi }));
    // Trusted keyboard shortcuts: N mutes / unmutes, F enters / exits fullscreen.
    const pressKey = async (key, code, vk) => {
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      await sleep(320);
    };
    await pressKey('n', 'KeyN', 78);
    const keyMuted = await snapshotMedia();
    await pressKey('n', 'KeyN', 78);
    await sleep(1200);
    const keyUnmuted = await snapshotMedia();
    await send('Page.bringToFront');
    await sleep(250);
    await pressKey('f', 'KeyF', 70);
    await sleep(700);
    const keyFull = await snapshotMedia();
    await pressKey('f', 'KeyF', 70);
    await sleep(700);
    const keyOut = await snapshotMedia();
    console.log('MEDIA keys', JSON.stringify({ nMuted: keyMuted.audio.muted, nUnmuted: !keyUnmuted.audio.muted && keyUnmuted.audio.rms > 0, fFullscreen: keyFull.fullscreen, fExit: keyOut.fullscreen === false }));
    // Adaptive mood follows the car display mode without stopping playback.
    await clickSelector('[data-mode="showcase"]');
    await sleep(1900);
    const showroomAudio = await snapshotMedia();
    console.log('MEDIA showroom-mood', JSON.stringify({ audio: showroomAudio.audio, display: (await evaluate('window.__SU7__.getState().display')) }));
    await clickSelector('[data-mode="particles"]');
    await sleep(1700);
    console.log('MEDIA summary', JSON.stringify({ started: started.audio.playing && started.audio.rms > 0, muted: muted.audio.muted && muted.audio.rms < 0.001, unmuted: !unmuted.audio.muted && unmuted.audio.rms > 0, fullscreenIn: full.fullscreen === true, fullscreenOut: notFull.fullscreen === false, keyMute: keyMuted.audio.muted, keyUnmute: !keyUnmuted.audio.muted && keyUnmuted.audio.rms > 0, keyFullscreen: keyFull.fullscreen === true, keyFullscreenExit: keyOut.fullscreen === false, showroomMood: showroomAudio.audio.mood }));
  } else if (mode === 'interact') {
    await evaluate(`window.__SU7__.setView({yaw:${HOME_YAW},elevation:0.115,distance:7.6,auto:false})`);
    await sleep(600);
    const before = await evaluate('window.__SU7__.getState()');
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: width * 0.5, y: height * 0.48, button: 'left', buttons: 1, clickCount: 1 });
    for (let i = 1; i <= 16; i++) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: width * 0.5 + i * 12, y: height * 0.48 - i * 1.5, button: 'left', buttons: 1 });
      await sleep(16);
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: width * 0.5 + 192, y: height * 0.48 - 24, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(600);
    const afterDrag = await evaluate('window.__SU7__.getState()');
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: width * 0.5, y: height * 0.45, deltaX: 0, deltaY: 260 });
    await sleep(600);
    const afterWheel = await evaluate('window.__SU7__.getState()');
    console.log('INTERACT', JSON.stringify({ before: { yaw: before.yaw, elevation: before.elevation, distance: before.distance }, afterDrag: { yaw: afterDrag.yaw, elevation: afterDrag.elevation, distance: afterDrag.distance, dragging: afterDrag.dragging }, afterWheel: { distance: afterWheel.distance } }));
    const uiResult = await evaluate(`(async () => {
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const densityControls = document.querySelectorAll('[data-density]').length;
      const start = window.__SU7__.getState();
      document.querySelector('#autoButton').click();
      await wait(250);
      const auto = window.__SU7__.getState();
      document.querySelector('[data-theme="aurum"]').click();
      await wait(1800);
      const themed = window.__SU7__.getState();
      const activeTheme = document.querySelector('.theme-option.is-active')?.dataset.theme;
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
      document.querySelector('#hudButton').click();
      await wait(180);
      const hudHidden = document.body.classList.contains('hud-hidden');
      document.querySelector('#hudRestore').click();
      await wait(180);
      const hudRestored = !document.body.classList.contains('hud-hidden');
      document.querySelector('[data-mode="showcase"]').click();
      await wait(1800);
      const showroom = window.__SU7__.getState();
      const showroomSkin = document.body.dataset.display;
      const showroomTitleVisibility = getComputedStyle(document.querySelector('.showroom-index')).visibility;
      const showroomKicker = document.querySelector('#legendKicker').textContent;
      const showroomModeLabel = document.querySelector('#modeOptions .is-active')?.dataset.mode;
      const showroomAutoLabel = document.querySelector('#autoLabel').textContent;
      const showroomHint = document.querySelector('.interaction-hint').textContent.replace(/\\s+/g, ' ').trim();
      const themeBeforeHidden = showroom.theme;
      document.querySelector('[data-theme="violet"]').click();
      await wait(250);
      const themeAfterHidden = window.__SU7__.getState().theme;
      document.querySelector('[data-mode="particles"]').click();
      await wait(1800);
      const restored = window.__SU7__.getState();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
      await wait(1800);
      const keyShowroom = window.__SU7__.getState();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'm' }));
      await wait(1800);
      const keyBack = window.__SU7__.getState();
      document.querySelector('[data-mode="showcase"]').click();
      await wait(1800);
      document.querySelector('#replayButton').click();
      await wait(1700);
      const replayFromShowroom = window.__SU7__.getState();
      await wait(2900);
      return {
        densityControls,
        density: start.density,
        particles: start.particleCount,
        autoRotate: auto.autoRotate,
        autoLabel: document.querySelector('#autoButtonLabel').textContent,
        telemetryAuto: document.querySelector('#autoLabel').textContent,
        themeClick: themed.theme,
        activeTheme,
        accent,
        hudHidden,
        hudRestored,
        showroomMode: showroom.display,
        showroomBlend: showroom.displayBlend,
        showroomScene: showroom.showcase,
        showroomSkin,
        showroomTitleVisibility,
        showroomKicker,
        showroomModeLabel,
        showroomAutoLabel,
        showroomHint,
        themeBeforeHidden,
        themeAfterHidden,
        restoredMode: restored.display,
        restoredBlend: restored.displayBlend,
        restoredSkin: document.body.dataset.display,
        keyShowroomMode: keyShowroom.display,
        keyBackMode: keyBack.display,
        replayFromShowroomMode: replayFromShowroom.display,
        replayFromShowroomBlend: replayFromShowroom.displayBlend,
        replayFromShowroomIntroActive: replayFromShowroom.introActive,
        audioAfterFirstDrag: window.__SU7__.getState().audio,
      };
    })()`, true);
    console.log('UI_CLICKS', JSON.stringify(uiResult));
    const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    fs.writeFileSync(path.join(outDir, 'interaction-after-drag.png'), Buffer.from(shot.data, 'base64'));
  } else {
    for (const [name, plan] of selected) {
      const current = await evaluate('window.__SU7__.getState()');
      if (plan.theme && current.theme !== plan.theme) {
        await evaluate(`window.__SU7__.setTheme(${JSON.stringify(plan.theme)})`, true);
        await sleep(1900);
      }
      const displayMode = plan.display || 'particles';
      if (current.display !== displayMode) {
        await evaluate(`window.__SU7__.setDisplayMode(${JSON.stringify(displayMode)}, { immediate: true })`, true);
      }
      await evaluate(`document.body.classList.toggle('hud-hidden', ${Boolean(plan.hideHud)})`);
      await evaluate(`document.getElementById('hudRestore').style.display = ${plan.silentUi ? '"none"' : '""'};`);
      await evaluate(`window.__SU7__.setView(${JSON.stringify({ yaw: plan.yaw, elevation: plan.elevation, distance: plan.distance, auto: Boolean(plan.auto) })})`);
      await sleep(900);
      const snapshot = await evaluate('window.__SU7__.getState()');
      const file = path.join(outDir, `${name}.png`);
      const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
      console.log(`SHOT ${name} -> ${path.basename(file)} (${Math.round(shot.data.length * 0.75 / 1024)} KiB) state=${JSON.stringify({ theme: snapshot.theme, density: snapshot.density, display: snapshot.display, displayBlend: snapshot.displayBlend, particles: snapshot.particleCount, fps: snapshot.fps, yawDeg: Math.round(snapshot.yawDegrees), elevation: snapshot.elevation, distance: snapshot.distance, hdr: snapshot.hdr })}`);
    }
  }
  console.log('CONSOLE', logs.length ? logs.join('\n') : '(clean)');
  console.log('EXCEPTIONS', errors.length ? errors.join('\n') : '(none)');
  console.log('NETWORK_FAILURES', failed.length ? failed.join('\n') : '(none)');
  try { await send('Browser.close'); } catch {}
} catch (error) {
  console.error('QA_FAILED', error);
  console.error('CONSOLE', logs.join('\n'));
  console.error('EXCEPTIONS', errors.join('\n'));
  process.exitCode = 1;
} finally {
  try { ws?.close(); } catch {}
  try { spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  await sleep(250);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch {}
}
