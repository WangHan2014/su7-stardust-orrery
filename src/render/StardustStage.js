import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { DEFAULT_THEME, getTheme, mixStage, resolveStage } from '../particles/themes.js';
import { RNG } from '../particles/random.js';
import { CAR_FRAGMENT, CAR_VERTEX } from './carShaders.js';
import { DAIS_FRAGMENT, DAIS_VERTEX, GALAXY_FRAGMENT, GALAXY_VERTEX, RING_FRAGMENT, RING_VERTEX } from './backdropShaders.js';
import { SHOWCASE_BACKDROP_FRAGMENT, SHOWCASE_COMPOSITE_FRAGMENT, SHOWCASE_TRANSITION_FRAGMENT } from './showcaseShaders.js';
import {
  BOKEH_FRAGMENT, BOKEH_VERTEX, BLUR_FRAGMENT, COMPOSITE_FRAGMENT,
  DRIFT_FRAGMENT, DRIFT_VERTEX, EXTRACT_FRAGMENT,
  METEOR_FRAGMENT, QUAD_VERTEX, STAR_FRAGMENT, STAR_VERTEX,
} from './sceneShaders.js';

const TAU = Math.PI * 2;
const SHOWCASE_TRANSITION_SECONDS = 1.35;
// Contour-only sculpture: no opaque black silhouette. Sharp star/galaxy points
// behind the linework are softened independently from the smooth aurora veil,
// so the body interior reads as transparent tinted glass with the nebula inside.
const CONTOUR_STAR_OCCLUSION = 0.92;
const CONTOUR_BACKGROUND_VEIL = 0.08;

function makeRenderTarget(width, height, type, depthBuffer = false) {
  return new THREE.WebGLRenderTarget(Math.max(1, width), Math.max(1, height), {
    type,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer,
    stencilBuffer: false,
    generateMipmaps: false,
  });
}

/**
 * The complete Stardust Atelier stage.
 *
 * Layers, from far to near:
 *   procedural nebula/aurora sky -> deep stars -> foreground lens bokeh ->
 *   spiral galaxy plinth -> mirrored car on polished obsidian -> particle car ->
 *   drifting star-snow -> occasional meteors -> HDR bloom -> filmic composite.
 *
 * Only the car colours are per-vertex theme data; the environment is animated
 * entirely through interpolated uniforms.
 */
export class StardustStage {
  constructor(canvas, initialTheme = DEFAULT_THEME) {
    this.canvas = canvas;
    const context = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!context) throw new Error('WebGL2 is required for the stardust renderer.');

    this.renderer = new THREE.WebGLRenderer({
      canvas, context, antialias: false, alpha: false, depth: false, stencil: false,
      preserveDrawingBuffer: true, powerPreference: 'high-performance',
    });
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setClearColor(0x000000, 1);

    const theme = getTheme(initialTheme);
    this.themeCurrent = resolveStage(theme);
    this.themeTarget = resolveStage(theme);
    this.colorsBlending = false;
    this.time = 0;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(33, 16 / 9, 0.1, 90);
    this.target = new THREE.Vector3(0, 0.635, 0);
    this.pixelRatio = 1;
    this.size = { width: 1, height: 1 };
    this.hdrType = this.renderer.extensions.has('EXT_color_buffer_float') || this.renderer.extensions.has('EXT_color_buffer_half_float')
      ? THREE.HalfFloatType
      : THREE.UnsignedByteType;
    this.screenResolution = { value: new THREE.Vector2(1, 1) };
    this.maskStrength = { value: 0 };
    this.veilStrength = { value: 0 };
    this.displayTarget = 0; // 0 = luminous particles, 1 = bright gallery showcase
    this.displayBlend = 0;
    this.modelRoot = null;
    this.modelScene = new THREE.Scene();
    this.modelLights = [];
    this.modelReveal = 0;
    this.showcaseTarget = null;
    this.particleFrame = null;
    this.showcaseFrame = null;
    this.turntableGroup = null;
    this.maskRoot = null;
    this.maskMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
      toneMapped: false,
    });
    this.maskScene = new THREE.Scene();
    const blackPixel = new Uint8Array([0, 0, 0, 255]);
    this.placeholderMask = new THREE.DataTexture(blackPixel, 1, 1, THREE.RGBAFormat);
    this.placeholderMask.needsUpdate = true;
    this.carMaskTexture = this.placeholderMask;

    this.uniforms = {
      uTime: { value: 0 },
      uYaw: { value: 0 },
      uIntro: { value: 0 },
      uFocal: { value: 1000 },
      uSizeScale: { value: 1 },
      uCull: { value: 1 },
      uThemeMix: { value: 0 },
      uFlowStrength: { value: 1 },
      uFlowColor: { value: new THREE.Vector3(...this.themeCurrent.flow) },
      uMirror: { value: 0 },
      uCarOpacity: { value: 1 },
    };
    this.carMaterial = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: CAR_VERTEX,
      fragmentShader: CAR_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.reflectionMaterial = new THREE.ShaderMaterial({
      uniforms: { ...this.uniforms, uMirror: { value: 1 } },
      vertexShader: CAR_VERTEX,
      fragmentShader: CAR_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });

    this.createGalaxyBackdrop();
    this.createDais();
    this.createOrrery();
    this.createStars();
    this.createDrifters();
    this.createBokeh();
    this.createPostPipeline();
    this.syncThemeUniforms();
    this.resize(window.innerWidth, window.innerHeight);
  }

  /* ------------------------------------------------------------------ */
  /*  Face-on spiral galaxy behind the car: "the eye of the galaxy"      */
  /* ------------------------------------------------------------------ */

  createGalaxyBackdrop() {
    const rng = new RNG(0x51a7c0de);
    const CORE = 2600;
    const MAIN_ARMS = 2;
    const MAIN_EACH = 6800;
    const SEC_ARMS = 2;
    const SEC_EACH = 1900;
    const HAZE = 2400;
    const total = CORE + MAIN_ARMS * MAIN_EACH + SEC_ARMS * SEC_EACH + HAZE;
    const positions = new Float32Array(total * 3);
    const sizes = new Float32Array(total);
    const seeds = new Float32Array(total);
    const ts = new Float32Array(total);
    const kinds = new Float32Array(total);
    let cursor = 0;
    const clamp01 = (x) => Math.min(1, Math.max(0, x));
    const put = (x, y, z, size, seed, t, kind) => {
      positions[cursor * 3] = x;
      positions[cursor * 3 + 1] = y;
      positions[cursor * 3 + 2] = z;
      sizes[cursor] = size;
      seeds[cursor] = seed;
      ts[cursor] = clamp01(t);
      kinds[cursor] = kind;
      cursor++;
    };

    // Luminous warm bulge.
    for (let i = 0; i < CORE; i++) {
      const r = Math.abs(rng.gaussian()) * 0.36 + rng.next() * 0.09;
      const theta = rng.next() * TAU;
      const x = r * Math.cos(theta);
      const y = r * Math.sin(theta) * 0.78;
      const z = rng.gaussian() * (0.055 + r * 0.075);
      const q = rng.next();
      const size = q > 0.985 ? 0.058 + rng.next() * 0.04 : 0.015 + rng.next() ** 2.1 * 0.038;
      put(x, y, z, size, rng.next(), clamp01(r / 0.85), 2);
    }

    // Two grand-design spiral arms with natural feathers and dust gaps.
    for (let arm = 0; arm < MAIN_ARMS; arm++) {
      const phase = arm * Math.PI + 0.38;
      for (let i = 0; i < MAIN_EACH; i++) {
        const t = rng.next() ** 0.93;
        const r = 0.3 * (3.12 / 0.3) ** t + rng.gaussian() * (0.035 + 0.17 * t);
        const theta = phase + t * TAU * 1.04 + rng.gaussian() * (0.045 + 0.075 * t);
        const rr = Math.max(0.06, r);
        const x = rr * Math.cos(theta);
        const y = rr * Math.sin(theta) * 0.965;
        const z = rng.gaussian() * (0.028 + 0.055 * t) + 0.035 * Math.sin(theta * 2.7 + r * 2.2);
        const q = rng.next();
        let size;
        if (q > 0.982) size = 0.05 + rng.next() * 0.052;
        else if (q > 0.91) size = 0.032 + rng.next() * 0.028;
        else size = 0.014 + rng.next() ** 2.15 * 0.033;
        put(x, y, z, size, rng.next(), clamp01(t + rng.gaussian() * 0.02), 0);
      }
    }

    // Two finer secondary arms weave between the grand arms.
    for (let arm = 0; arm < SEC_ARMS; arm++) {
      const phase = arm * Math.PI + Math.PI / 2 + 0.15;
      for (let i = 0; i < SEC_EACH; i++) {
        const t = rng.next() ** 0.95;
        const r = 0.52 * (2.94 / 0.52) ** t + rng.gaussian() * (0.05 + 0.18 * t);
        const theta = phase + t * TAU * 0.89 + rng.gaussian() * (0.055 + 0.09 * t);
        const rr = Math.max(0.12, r);
        const x = rr * Math.cos(theta);
        const y = rr * Math.sin(theta) * 0.965;
        const z = rng.gaussian() * (0.04 + 0.07 * t);
        const size = rng.next() > 0.975 ? 0.045 + rng.next() * 0.04 : 0.013 + rng.next() ** 2.1 * 0.031;
        put(x, y, z, size, rng.next(), clamp01(t + rng.gaussian() * 0.025), 1);
      }
    }

    // Inter-arm plum haze / faint star dust.
    for (let i = 0; i < HAZE; i++) {
      const t = rng.next() ** 1.14;
      const r = 0.35 + t * 3.05;
      const theta = rng.next() * TAU + t * 1.1;
      const x = r * Math.cos(theta);
      const y = r * Math.sin(theta) * 0.965;
      const z = rng.gaussian() * (0.045 + 0.08 * t);
      put(x, y, z, 0.011 + rng.next() ** 2.2 * 0.028, rng.next(), clamp01(t * 0.96), 3);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geometry.setAttribute('aT', new THREE.BufferAttribute(ts, 1));
    geometry.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 20);
    this.galaxyUniforms = {
      uTime: this.uniforms.uTime,
      uFocal: this.uniforms.uFocal,
      uSizeScale: this.uniforms.uSizeScale,
      uGalaxyGain: { value: 0.52 },
      uGalaxyCenter: { value: new THREE.Vector3(0.12, 1.04, -3.08) },
      uGalaxyRoll: { value: -0.24 },
      uGalaxySpeed: { value: 0.028 },
      uGalaxyCore: { value: new THREE.Vector3() },
      uGalaxyMid: { value: new THREE.Vector3() },
      uGalaxyOuter: { value: new THREE.Vector3() },
      uGalaxyAccent: { value: new THREE.Vector3() },
      uGalaxyPearl: { value: new THREE.Vector3() },
      tCarMask: { value: this.placeholderMask },
      uResolution: this.screenResolution,
      uMaskStrength: this.maskStrength,
    };
    this.galaxyMaterial = new THREE.ShaderMaterial({
      uniforms: this.galaxyUniforms,
      vertexShader: GALAXY_VERTEX,
      fragmentShader: GALAXY_FRAGMENT,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    this.galaxy = new THREE.Points(geometry, this.galaxyMaterial);
    this.galaxy.frustumCulled = false;
    this.galaxy.renderOrder = -20;
    this.scene.add(this.galaxy);
    this.galaxyInfo = { total, core: CORE, mainArms: MAIN_ARMS, mainArmStars: MAIN_ARMS * MAIN_EACH, secondary: SEC_ARMS * SEC_EACH, haze: HAZE };
  }

  /* ------------------------------------------------------------------ */
  /*  Quiet orbiting dust on the polished floor                          */
  /* ------------------------------------------------------------------ */

  createDais() {
    const rng = new RNG(0x0da15d05);
    const count = 7200;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const seeds = new Float32Array(count);
    const ts = new Float32Array(count);
    const kinds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const t = rng.next();
      const radius = 2.5 + t ** 1.08 * 3.2 + rng.gaussian() * 0.055;
      const theta = rng.next() * TAU + radius * 0.23;
      positions[i * 3] = radius * Math.cos(theta);
      positions[i * 3 + 1] = 0.018 + rng.next() ** 2.15 * 0.105 + Math.abs(rng.gaussian()) * 0.012;
      positions[i * 3 + 2] = radius * Math.sin(theta);
      ts[i] = Math.min(1, Math.max(0, t * 0.92 + rng.gaussian() * 0.03));
      const glint = rng.next() > 0.965;
      kinds[i] = glint ? 1 : 0;
      sizes[i] = glint ? 0.04 + rng.next() * 0.05 : 0.014 + rng.next() ** 2.2 * 0.032;
      seeds[i] = rng.next();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geometry.setAttribute('aT', new THREE.BufferAttribute(ts, 1));
    geometry.setAttribute('aKind', new THREE.BufferAttribute(kinds, 1));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 9);
    this.daisUniforms = {
      uTime: this.uniforms.uTime,
      uFocal: this.uniforms.uFocal,
      uSizeScale: this.uniforms.uSizeScale,
      uDaisGain: { value: 0.44 },
      uDaisA: { value: new THREE.Vector3() },
      uDaisB: { value: new THREE.Vector3() },
      uDaisC: { value: new THREE.Vector3() },
      tCarMask: { value: this.placeholderMask },
      uResolution: this.screenResolution,
      uMaskStrength: this.maskStrength,
    };
    this.daisMaterial = new THREE.ShaderMaterial({
      uniforms: this.daisUniforms,
      vertexShader: DAIS_VERTEX,
      fragmentShader: DAIS_FRAGMENT,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    this.dais = new THREE.Points(geometry, this.daisMaterial);
    this.dais.frustumCulled = false;
    this.dais.renderOrder = -6;
    this.scene.add(this.dais);
    this.daisInfo = { total: count };
  }

  /* ------------------------------------------------------------------ */
  /*  Hair-thin champagne orbit with a circling comet of light            */
  /* ------------------------------------------------------------------ */

  createOrrery() {
    const geometry = new THREE.PlaneGeometry(17, 17);
    geometry.rotateX(-Math.PI / 2);
    this.ringUniforms = {
      uTime: this.uniforms.uTime,
      uRingRadius: { value: 3.18 },
      uRingReveal: { value: 0 },
      uRingGain: { value: 1.05 },
      uRingWarm: { value: new THREE.Vector3() },
      uRingHot: { value: new THREE.Vector3() },
      uRingCool: { value: new THREE.Vector3() },
      tCarMask: { value: this.placeholderMask },
      uResolution: this.screenResolution,
      uMaskStrength: this.maskStrength,
    };
    this.ringMaterial = new THREE.ShaderMaterial({
      uniforms: this.ringUniforms,
      vertexShader: RING_VERTEX,
      fragmentShader: RING_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.orrery = new THREE.Mesh(geometry, this.ringMaterial);
    this.orrery.position.y = 0.024;
    this.orrery.frustumCulled = false;
    this.orrery.renderOrder = 0;
    this.scene.add(this.orrery);
  }

  /* ------------------------------------------------------------------ */
  /*  Deep field                                                         */
  /* ------------------------------------------------------------------ */

  createStars() {
    const rng = new RNG(0x1a2b3c4d);
    const count = 2350;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const seeds = new Float32Array(count);
    const mixes = new Float32Array(count);
    const brights = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const r = Math.sqrt(rng.next()) * 12.6;
      const a = rng.next() * TAU;
      positions[i * 3] = Math.cos(a) * r * 1.14;
      positions[i * 3 + 1] = 0.15 + rng.next() * 6.7;
      positions[i * 3 + 2] = Math.sin(a) * r * 0.42 - 2.65;
      sizes[i] = 0.022 + rng.next() ** 2.05 * 0.123;
      seeds[i] = rng.next();
      mixes[i] = rng.next();
      brights[i] = (0.22 + rng.next() * rng.next() * 0.92) * (0.7 + rng.next() * 0.42);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geometry.setAttribute('aMix', new THREE.BufferAttribute(mixes, 1));
    geometry.setAttribute('aBright', new THREE.BufferAttribute(brights, 1));
    this.starUniforms = {
      uTime: this.uniforms.uTime,
      uFocal: this.uniforms.uFocal,
      uStarCool: { value: new THREE.Vector3() },
      uStarWarm: { value: new THREE.Vector3() },
      uStarRose: { value: new THREE.Vector3() },
      tCarMask: { value: this.placeholderMask },
      uResolution: this.screenResolution,
      uMaskStrength: this.maskStrength,
    };
    this.starMaterial = new THREE.ShaderMaterial({
      uniforms: this.starUniforms,
      vertexShader: STAR_VERTEX,
      fragmentShader: STAR_FRAGMENT,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    this.stars = new THREE.Points(geometry, this.starMaterial);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -10;
    this.scene.add(this.stars);
  }

  /* ------------------------------------------------------------------ */
  /*  Falling star-snow                                                */
  /* ------------------------------------------------------------------ */

  createDrifters() {
    const rng = new RNG(0x7e57c0de);
    const count = 840;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const seeds = new Float32Array(count);
    const tints = new Float32Array(count);
    const brights = new Float32Array(count);
    const speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (rng.next() - 0.5) * 15.8;
      positions[i * 3 + 1] = rng.next() * 5.5;
      positions[i * 3 + 2] = (rng.next() - 0.5) * 10.2 - 0.7;
      const hero = rng.next();
      sizes[i] = hero > 0.955 ? 0.066 + rng.next() * 0.08 : 0.02 + rng.next() ** 2.15 * 0.055;
      speeds[i] = 0.095 + rng.next() * 0.29;
      seeds[i] = rng.next();
      tints[i] = rng.next();
      brights[i] = 0.22 + rng.next() * 0.66;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geometry.setAttribute('aTint', new THREE.BufferAttribute(tints, 1));
    geometry.setAttribute('aBright', new THREE.BufferAttribute(brights, 1));
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    this.driftUniforms = {
      uTime: this.uniforms.uTime,
      uFocal: this.uniforms.uFocal,
      uSizeScale: this.uniforms.uSizeScale,
      uDustGain: { value: 0.92 },
      uDustCool: { value: new THREE.Vector3() },
      uDustWarm: { value: new THREE.Vector3() },
      uDustAccent: { value: new THREE.Vector3() },
      tCarMask: { value: this.placeholderMask },
      uResolution: this.screenResolution,
      uMaskStrength: this.maskStrength,
    };
    this.driftMaterial = new THREE.ShaderMaterial({
      uniforms: this.driftUniforms,
      vertexShader: DRIFT_VERTEX,
      fragmentShader: DRIFT_FRAGMENT,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    this.drifters = new THREE.Points(geometry, this.driftMaterial);
    this.drifters.frustumCulled = false;
    this.drifters.renderOrder = 4;
    this.scene.add(this.drifters);
  }

  /* ------------------------------------------------------------------ */
  /*  Foreground defocused bokeh                                         */
  /* ------------------------------------------------------------------ */

  createBokeh() {
    const rng = new RNG(0xb0cef00d);
    const count = 44;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const seeds = new Float32Array(count);
    const tints = new Float32Array(count);
    const alphas = new Float32Array(count);
    const phases = new Float32Array(count);
    const speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      let x;
      let y;
      if (i % 8 === 0) {
        x = (rng.next() - 0.5) * 5.2;
        y = 2.55 + rng.next() * 2.15;
      } else {
        const side = i % 2 === 0 ? -1 : 1;
        x = side * (1.55 + Math.pow(rng.next(), 0.82) * 5.65);
        y = 0.22 + rng.next() * 4.25;
      }
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = -2.8 + rng.next() * 6.15;
      sizes[i] = 0.068 + Math.pow(rng.next(), 1.45) * 0.152;
      seeds[i] = rng.next();
      tints[i] = rng.next();
      alphas[i] = 0.105 + rng.next() * 0.215;
      phases[i] = rng.next();
      speeds[i] = 0.55 + rng.next() * 1.15;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geometry.setAttribute('aTint', new THREE.BufferAttribute(tints, 1));
    geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    this.bokehUniforms = {
      uTime: this.uniforms.uTime,
      uFocal: this.uniforms.uFocal,
      uSizeScale: this.uniforms.uSizeScale,
      uBokehGain: { value: 1.0 },
      uBokehA: { value: new THREE.Vector3() },
      uBokehB: { value: new THREE.Vector3() },
      uBokehC: { value: new THREE.Vector3() },
    };
    this.bokehMaterial = new THREE.ShaderMaterial({
      uniforms: this.bokehUniforms,
      vertexShader: BOKEH_VERTEX,
      fragmentShader: BOKEH_FRAGMENT,
      transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    this.bokeh = new THREE.Points(geometry, this.bokehMaterial);
    this.bokeh.frustumCulled = false;
    this.bokeh.renderOrder = 6;
    this.scene.add(this.bokeh);
  }

  /* ------------------------------------------------------------------ */
  /*  HDR bloom + procedural nocturne                                    */
  /* ------------------------------------------------------------------ */

  createPostPipeline() {
    this.quadScene = new THREE.Scene();
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeometry = new THREE.PlaneGeometry(2, 2);

    this.extractMaterial = new THREE.ShaderMaterial({
      uniforms: { tInput: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 0.71 } },
      vertexShader: QUAD_VERTEX, fragmentShader: EXTRACT_FRAGMENT, depthTest: false, depthWrite: false,
    });
    this.blurMaterial = new THREE.ShaderMaterial({
      uniforms: { tInput: { value: null }, uDirection: { value: new THREE.Vector2() } },
      vertexShader: QUAD_VERTEX, fragmentShader: BLUR_FRAGMENT, depthTest: false, depthWrite: false,
    });
    this.meteorMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: this.uniforms.uTime,
        uAspect: { value: 16 / 9 },
        uMeteorColor: { value: new THREE.Vector3() },
        uMeteorGain: { value: 0.9 },
        tCarMask: { value: this.placeholderMask },
        uResolution: this.screenResolution,
        uMaskStrength: this.maskStrength,
      },
      vertexShader: QUAD_VERTEX,
      fragmentShader: METEOR_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    this.compositeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uTime: this.uniforms.uTime,
        uExposure: { value: 1.06 },
        uBloomStrength: { value: 0.6 },
        uResolution: this.screenResolution,
        uAspect: { value: 16 / 9 },
        tCarMask: { value: this.placeholderMask },
        uMaskStrength: this.veilStrength,
        uSkyTop: { value: new THREE.Vector3() },
        uSkyBottom: { value: new THREE.Vector3() },
        uHalo: { value: new THREE.Vector3() },
        uHaloWarm: { value: new THREE.Vector3() },
        uPool: { value: new THREE.Vector3() },
        uWarmPool: { value: new THREE.Vector3() },
        uAuroraA: { value: new THREE.Vector3() },
        uAuroraB: { value: new THREE.Vector3() },
        uNebulaA: { value: new THREE.Vector3() },
        uNebulaB: { value: new THREE.Vector3() },
        uGalaxyCore: { value: new THREE.Vector3() },
        uGalaxyMid: { value: new THREE.Vector3() },
      },
      vertexShader: QUAD_VERTEX,
      fragmentShader: COMPOSITE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.showcaseBackdropMaterial = new THREE.ShaderMaterial({
      uniforms: { uAspect: { value: 16 / 9 } },
      vertexShader: QUAD_VERTEX,
      fragmentShader: SHOWCASE_BACKDROP_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.showcaseCompositeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null },
        uResolution: this.screenResolution,
        uExposure: { value: 1.0 },
        uTime: this.uniforms.uTime,
        uAspect: { value: 16 / 9 },
      },
      vertexShader: QUAD_VERTEX,
      fragmentShader: SHOWCASE_COMPOSITE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.transitionMaterial = new THREE.ShaderMaterial({
      uniforms: {
        tParticles: { value: null },
        tShowcase: { value: null },
        uBlend: { value: 0 },
        uAspect: { value: 16 / 9 },
        uTime: this.uniforms.uTime,
      },
      vertexShader: QUAD_VERTEX,
      fragmentShader: SHOWCASE_TRANSITION_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    this.quad = new THREE.Mesh(this.quadGeometry, this.compositeMaterial);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /* ------------------------------------------------------------------ */
  /*  Theme interpolation                                                */
  /* ------------------------------------------------------------------ */

  setTheme(themeOrId, { immediate = false } = {}) {
    const theme = typeof themeOrId === 'string' ? getTheme(themeOrId) : themeOrId;
    this.themeTarget = resolveStage(theme);
    if (immediate) {
      this.themeCurrent = resolveStage(theme);
      this.syncThemeUniforms();
    }
  }

  syncThemeUniforms() {
    const env = this.themeCurrent;
    this.uniforms.uFlowColor.value.fromArray(env.flow);
    const setGalaxy = (key, vec) => vec.fromArray(env[key]);
    setGalaxy('galaxyCore', this.galaxyUniforms.uGalaxyCore.value);
    setGalaxy('galaxyMid', this.galaxyUniforms.uGalaxyMid.value);
    setGalaxy('galaxyOuter', this.galaxyUniforms.uGalaxyOuter.value);
    setGalaxy('galaxyAccent', this.galaxyUniforms.uGalaxyAccent.value);
    setGalaxy('starWarm', this.galaxyUniforms.uGalaxyPearl.value);
    setGalaxy('galaxyMid', this.daisUniforms.uDaisA.value);
    setGalaxy('galaxyOuter', this.daisUniforms.uDaisB.value);
    setGalaxy('galaxyAccent', this.daisUniforms.uDaisC.value);
    setGalaxy('ringWarm', this.ringUniforms.uRingWarm.value);
    setGalaxy('ringHot', this.ringUniforms.uRingHot.value);
    setGalaxy('ringCool', this.ringUniforms.uRingCool.value);
    setGalaxy('starCool', this.starUniforms.uStarCool.value);
    setGalaxy('starWarm', this.starUniforms.uStarWarm.value);
    setGalaxy('starRose', this.starUniforms.uStarRose.value);
    setGalaxy('dustCool', this.driftUniforms.uDustCool.value);
    setGalaxy('dustWarm', this.driftUniforms.uDustWarm.value);
    setGalaxy('dustAccent', this.driftUniforms.uDustAccent.value);
    setGalaxy('bokehA', this.bokehUniforms.uBokehA.value);
    setGalaxy('bokehB', this.bokehUniforms.uBokehB.value);
    setGalaxy('bokehC', this.bokehUniforms.uBokehC.value);
    setGalaxy('meteor', this.meteorMaterial.uniforms.uMeteorColor.value);
    const cu = this.compositeMaterial.uniforms;
    for (const [key, uniform] of [
      ['skyTop', cu.uSkyTop], ['skyBottom', cu.uSkyBottom], ['halo', cu.uHalo], ['haloWarm', cu.uHaloWarm],
      ['pool', cu.uPool], ['warmPool', cu.uWarmPool], ['auroraA', cu.uAuroraA], ['auroraB', cu.uAuroraB],
      ['nebulaA', cu.uNebulaA], ['nebulaB', cu.uNebulaB], ['galaxyCore', cu.uGalaxyCore], ['galaxyMid', cu.uGalaxyMid],
    ]) uniform.value.fromArray(env[key]);
  }

  updateEnvironment(dt) {
    if (dt > 0) mixStage(this.themeCurrent, this.themeTarget, 1 - Math.exp(-dt * 2.55));
    this.syncThemeUniforms();
  }

  /* ------------------------------------------------------------------ */
  /*  Particle car geometry & colour cross-fade                          */
  /* ------------------------------------------------------------------ */

  setCloud(cloud) {
    if (this.points) {
      this.scene.remove(this.points, this.reflection);
      this.points.geometry.dispose();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(cloud.positions, 3));
    geometry.setAttribute('aNormal', new THREE.BufferAttribute(cloud.normals, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(cloud.colors, 3));
    geometry.setAttribute('aColorTo', new THREE.BufferAttribute(cloud.colors.slice(), 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(cloud.sizes, 1));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(cloud.seeds, 1));
    geometry.setAttribute('aKind', new THREE.BufferAttribute(cloud.kinds, 1));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.72, 0), 9);
    this.points = new THREE.Points(geometry, this.carMaterial);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
    this.reflection = new THREE.Points(geometry, this.reflectionMaterial);
    this.reflection.frustumCulled = false;
    this.reflection.renderOrder = 1;
    this.scene.add(this.reflection, this.points);
    this.uniforms.uThemeMix.value = 0;
    this.colorsBlending = false;
  }

  beginColorTransition(newColors) {
    if (!this.points) return;
    const geometry = this.points.geometry;
    const from = geometry.getAttribute('aColor');
    const target = geometry.getAttribute('aColorTo');
    if (this.colorsBlending) {
      from.array.set(target.array);
      from.needsUpdate = true;
    }
    if (!target || target.array.length !== newColors.length) {
      geometry.setAttribute('aColorTo', new THREE.BufferAttribute(newColors.slice(), 3));
    } else {
      target.array.set(newColors);
      target.needsUpdate = true;
    }
    this.uniforms.uThemeMix.value = 0;
    this.colorsBlending = true;
  }

  advanceColorFade(dt) {
    if (!this.colorsBlending) return;
    const next = this.uniforms.uThemeMix.value + dt / 1.5;
    if (next >= 1) {
      const geometry = this.points.geometry;
      const from = geometry.getAttribute('aColor');
      const to = geometry.getAttribute('aColorTo');
      from.array.set(to.array);
      from.needsUpdate = true;
      this.colorsBlending = false;
      this.uniforms.uThemeMix.value = 0;
    } else {
      this.uniforms.uThemeMix.value = next;
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Invisible exterior-only silhouette mask                            */
  /* ------------------------------------------------------------------ */

  /**
   * Re-use the source exterior meshes as a soft coverage matte. The proxy is
   * never shown. In v0.7 contour mode it no longer paints an opaque black
   * silhouette: sharp background star points inside the outline are softened
   * by CONTOUR_STAR_OCCLUSION while the smooth aurora/nebula continues behind
   * the linework with only a tiny tinted-glass veil (CONTOUR_BACKGROUND_VEIL).
   * Interior and underbody meshes were marked null by the sampler.
   */
  setCarProxy(root) {
    this.maskRoot = root;
    root.traverse((node) => {
      if (!node.isMesh) return;
      if (node.userData.particlePart) {
        node.material = this.maskMaterial;
        node.frustumCulled = false;
        node.visible = true;
      } else {
        node.visible = false;
      }
    });
    this.maskScene.add(root);
  }

  /* ------------------------------------------------------------------ */
  /*  White-cube gallery: public PBR model on a rotating plinth           */
  /* ------------------------------------------------------------------ */

  setOriginalModel(root) {
    this.modelRoot = root;
    root.rotation.y = this.uniforms.uYaw.value;
    root.visible = true;
    root.traverse((node) => {
      if (!node.isMesh) return;
      node.frustumCulled = false;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        if (!material) continue;
        // Keep the glTF's original colours, maps, emissive/transmission and
        // opacity. The upstream paint material points its occlusion slot at a
        // very harsh baked mask (red channel: ~54% of texels below 0.13), which
        // reads as blotchy shadows under IBL. Damp only that AO term to 18%
        // on the painted panels so the original cyan paint and reflections
        // shine cleanly; every other texture/channel stays intact.
        if (material.name === 'Car_body') material.aoMapIntensity = 0.18;
        // Render-state safety for transparent glass.
        if (material.transparent) material.depthWrite = false;
        material.needsUpdate = true;
      }
    });
    this.modelScene.add(root);

    // Neutral procedural studio environment -> crisp reflections on paint,
    // wheel metal, glass, dark plastic and the lacquered turntable.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new RoomEnvironment();
    const envTarget = pmrem.fromScene(envScene, 0.035);
    pmrem.dispose();
    this.modelEnvTarget = envTarget;
    this.modelScene.environment = envTarget.texture;
    this.modelScene.environmentIntensity = 0.68;

    const addLight = (light) => {
      this.modelLights.push(light);
      this.modelScene.add(light);
    };
    const key = new THREE.DirectionalLight(0xf2f6ff, 1.85);
    key.position.set(-3.4, 5.8, 4.6);
    addLight(key);
    const warmFill = new THREE.DirectionalLight(0xffdfba, 0.62);
    warmFill.position.set(4.2, 1.6, 3.2);
    addLight(warmFill);
    const rim = new THREE.DirectionalLight(0xc5e4ff, 1.15);
    rim.position.set(1.6, 3.6, -4.5);
    addLight(rim);
    const lowerWarm = new THREE.PointLight(0xffcf9c, 2.0, 7.5, 2);
    lowerWarm.position.set(1.8, 0.48, 2.3);
    addLight(lowerWarm);

    this.createShowcaseStage();
  }

  /**
   * Build the bright gallery set: an inlaid lacquer turntable with engraved
   * radial ticks, a bronze hairline, and two soft contact shadows. Everything
   * except the static floor shadow rotates with the car's yaw.
   */
  createShowcaseStage() {
    const group = new THREE.Group();
    group.name = 'RotatingGalleryPlinth';
    this.turntableGroup = group;

    const topMaterial = new THREE.MeshStandardMaterial({
      color: 0xd6d3cc, roughness: 0.34, metalness: 0.06, envMapIntensity: 0.72,
    });
    const rimMaterial = new THREE.MeshStandardMaterial({
      color: 0x40464b, roughness: 0.26, metalness: 0.72, envMapIntensity: 0.95,
    });
    const baseMaterial = new THREE.MeshStandardMaterial({
      color: 0x4f555b, roughness: 0.36, metalness: 0.55, envMapIntensity: 0.7,
    });
    const inlayMaterial = new THREE.MeshStandardMaterial({
      color: 0x9a805d, roughness: 0.31, metalness: 0.68, envMapIntensity: 0.9,
    });
    const tickMaterial = new THREE.MeshStandardMaterial({
      color: 0x51565b, roughness: 0.42, metalness: 0.5, envMapIntensity: 0.6,
    });

    const top = new THREE.Mesh(new THREE.CylinderGeometry(2.99, 2.99, 0.085, 192, 1, false), topMaterial);
    top.position.y = -0.0425;
    group.add(top);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.988, 0.056, 20, 192), rimMaterial);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.010;
    group.add(rim);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.985, 3.015, 0.108, 192, 1, false), baseMaterial);
    base.position.y = -0.115;
    group.add(base);

    const inlayOuter = new THREE.Mesh(new THREE.TorusGeometry(2.865, 0.0065, 8, 192), inlayMaterial);
    inlayOuter.rotation.x = Math.PI / 2;
    inlayOuter.position.y = 0.0015;
    group.add(inlayOuter);

    const inlayInner = new THREE.Mesh(new THREE.TorusGeometry(2.625, 0.005, 8, 192), inlayMaterial);
    inlayInner.rotation.x = Math.PI / 2;
    inlayInner.position.y = 0.0015;
    group.add(inlayInner);

    const tickGeometry = new THREE.BoxGeometry(0.014, 0.003, 0.060);
    const ticks = new THREE.InstancedMesh(tickGeometry, tickMaterial, 72);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 72; i++) {
      const theta = (i / 72) * TAU;
      const major = i % 6 === 0;
      const radius = major ? 2.785 : 2.77;
      dummy.position.set(Math.cos(theta) * radius, 0.0025, Math.sin(theta) * radius);
      dummy.rotation.set(0, Math.PI / 2 - theta, 0);
      dummy.scale.set(major ? 1.45 : 0.85, 1, major ? 1.5 : 0.9);
      dummy.updateMatrix();
      ticks.setMatrixAt(i, dummy.matrix);
    }
    ticks.instanceMatrix.needsUpdate = true;
    group.add(ticks);

    // Soft contact shadow of the body on the lacquer. It is drawn before the
    // transparent glass and rotates with the car, so wheels stay grounded.
    const contactMaterial = new THREE.ShaderMaterial({
      uniforms: {},
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        varying vec2 vUv;
        void main() {
          vec2 q = (vUv - 0.5) * 2.0;
          float d = length(q * vec2(1.05, 1.0));
          float alpha = exp(-pow(d * 1.68, 2.0)) * smoothstep(1.0, 0.68, d) * 0.46;
          gl_FragColor = vec4(0.035, 0.042, 0.052, alpha);
        }
      `,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      toneMapped: false,
    });
    const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(5.65, 2.95), contactMaterial);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.0035;
    contactShadow.renderOrder = -1;
    group.add(contactShadow);
    this.contactShadowMaterial = contactMaterial;

    this.modelScene.add(group);

    // Static soft occlusion beneath the plinth on the polished concrete floor.
    const floorShadowMaterial = new THREE.ShaderMaterial({
      uniforms: {},
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        precision highp float;
        varying vec2 vUv;
        void main() {
          float r = length(vUv - 0.5) * 2.0;
          float halo = exp(-pow((r - 0.565) / 0.115, 2.0));
          float core = exp(-pow(r / 0.54, 4.0));
          float alpha = (0.20 * halo + 0.09 * core) * smoothstep(1.0, 0.82, r);
          gl_FragColor = vec4(0.045, 0.052, 0.060, alpha);
        }
      `,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      toneMapped: false,
    });
    const floorShadow = new THREE.Mesh(new THREE.PlaneGeometry(10.2, 10.2), floorShadowMaterial);
    floorShadow.rotation.x = -Math.PI / 2;
    floorShadow.position.y = -0.171;
    floorShadow.renderOrder = -2;
    this.modelScene.add(floorShadow);
    this.floorShadowMaterial = floorShadowMaterial;
    this.showcaseDisposables = [topMaterial, rimMaterial, baseMaterial, inlayMaterial, tickMaterial, top.geometry, rim.geometry, base.geometry, inlayOuter.geometry, inlayInner.geometry, tickGeometry];
  }

  /** Switch between glowing stardust (0) and the bright gallery showcase (1). */
  setDisplayMode(mode, { immediate = false } = {}) {
    const showcase = mode === 'showcase' || mode === 'model';
    this.displayTarget = showcase ? 1 : 0;
    if (immediate || !this.modelRoot) this.displayBlend = this.displayTarget;
    this.modelReveal = this.displayBlend;
  }

  /**
   * Compile gallery/PBR shaders and upload textures once while the loading
   * veil is still up, so the first mode change is smooth.
   */
  warmOriginalModel() {
    if (!this.modelRoot) return;
    this.updateCamera(0.115, 7.6);
    this.renderShowcaseFrame(null);
  }

  updateDisplay(dt) {
    if (!this.modelRoot) return;
    if (this.displayTarget === this.displayBlend) return;
    const direction = this.displayTarget > this.displayBlend ? 1 : -1;
    this.displayBlend = THREE.MathUtils.clamp(
      this.displayBlend + direction * dt / SHOWCASE_TRANSITION_SECONDS, 0, 1,
    );
    this.modelReveal = this.displayBlend;
  }

  renderCarMask() {
    if (!this.maskRoot || !this.maskTarget) return;
    this.maskRoot.rotation.y = this.uniforms.uYaw.value;
    this.maskRoot.updateMatrixWorld(true);
    this.renderer.setRenderTarget(this.maskTarget);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(this.maskScene, this.camera);
    this.renderer.setClearColor(0x000000, 1);
  }

  bindMaskTexture(texture) {
    this.carMaskTexture = texture;
    for (const material of [this.galaxyMaterial, this.daisMaterial, this.ringMaterial, this.starMaterial, this.driftMaterial, this.meteorMaterial, this.compositeMaterial]) {
      material.uniforms.tCarMask.value = texture;
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Sizing, camera and render loop                                     */
  /* ------------------------------------------------------------------ */

  resize(width, height) {
    width = Math.max(1, Math.floor(width));
    height = Math.max(1, Math.floor(height));
    this.size.width = width;
    this.size.height = height;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height, false);
    const bw = Math.max(1, Math.floor(width * this.pixelRatio));
    const bh = Math.max(1, Math.floor(height * this.pixelRatio));

    this.hdrTarget?.dispose();
    this.bloomA?.dispose();
    this.bloomB?.dispose();
    this.maskTarget?.dispose();
    this.showcaseTarget?.dispose();
    this.particleFrame?.dispose();
    this.showcaseFrame?.dispose();
    // Particle layers ignore depth and stay additive. The showcase target has
    // depth for the PBR car, lacquer plinth and transparent glazing.
    this.hdrTarget = makeRenderTarget(bw, bh, this.hdrType, true);
    this.showcaseTarget = makeRenderTarget(bw, bh, this.hdrType, true);
    this.particleFrame = makeRenderTarget(bw, bh, THREE.UnsignedByteType);
    this.showcaseFrame = makeRenderTarget(bw, bh, THREE.UnsignedByteType);
    this.maskTarget = makeRenderTarget(bw, bh, THREE.UnsignedByteType, true);
    this.maskTarget.texture.minFilter = THREE.LinearFilter;
    this.maskTarget.texture.magFilter = THREE.LinearFilter;
    this.renderer.setRenderTarget(this.maskTarget);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.setRenderTarget(null);
    this.bindMaskTexture(this.maskTarget.texture);
    const qw = Math.max(2, Math.ceil(bw / 4));
    const qh = Math.max(2, Math.ceil(bh / 4));
    this.bloomWidth = qw;
    this.bloomHeight = qh;
    this.bloomA = makeRenderTarget(qw, qh, this.hdrType);
    this.bloomB = makeRenderTarget(qw, qh, this.hdrType);

    const aspect = width / height;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.uniforms.uFocal.value = bh / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2));
    this.screenScale = aspect < 1.25
      ? aspect / 1.25
      : aspect > 1.8
        ? Math.max(0.56, 1.0 - (aspect - 1.8) * 0.38)
        : 1.0;
    this.uniforms.uSizeScale.value = aspect < 1.25 ? Math.max(0.78, aspect * 0.88) : 1.0;
    this.extractMaterial.uniforms.uTexel.value.set(1 / bw, 1 / bh);
    this.meteorMaterial.uniforms.uAspect.value = aspect;
    this.compositeMaterial.uniforms.uAspect.value = aspect;
    this.showcaseBackdropMaterial.uniforms.uAspect.value = aspect;
    this.showcaseCompositeMaterial.uniforms.uAspect.value = aspect;
    this.transitionMaterial.uniforms.uAspect.value = aspect;
    this.screenResolution.value.set(bw, bh);
  }

  updateCamera(elevation, distance) {
    const adjusted = distance * this.screenScale;
    this.camera.position.set(0, this.target.y + Math.sin(elevation) * adjusted, Math.cos(elevation) * adjusted);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.clear();
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  renderParticleFrame(target) {
    const intro = THREE.MathUtils.clamp(this.uniforms.uIntro.value, 0, 1);
    const maskGate = THREE.MathUtils.smoothstep(intro, 0.38, 0.93);
    this.maskStrength.value = maskGate * CONTOUR_STAR_OCCLUSION;
    this.veilStrength.value = maskGate * CONTOUR_BACKGROUND_VEIL;
    this.ringUniforms.uRingReveal.value = THREE.MathUtils.smoothstep(intro, 0.0, 0.46);
    if (maskGate > 0.002) this.renderCarMask();

    // 1. HDR particle layers.
    this.renderer.setRenderTarget(this.hdrTarget);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);

    // 2. Shooting stars, additively over the sky, still inside HDR for bloom.
    this.quad.material = this.meteorMaterial;
    this.renderer.setRenderTarget(this.hdrTarget);
    this.renderer.render(this.quadScene, this.quadCamera);

    // 3. Highlight extraction at quarter res.
    this.pass(this.extractMaterial, this.bloomA);
    // 4. Two separable Gaussian iterations: tight halo then wide veil.
    for (let iteration = 0; iteration < 2; iteration++) {
      const spread = iteration === 0 ? 0.86 : 1.52;
      this.blurMaterial.uniforms.tInput.value = this.bloomA.texture;
      this.blurMaterial.uniforms.uDirection.value.set(spread / this.bloomWidth, 0);
      this.pass(this.blurMaterial, this.bloomB);
      this.blurMaterial.uniforms.tInput.value = this.bloomB.texture;
      this.blurMaterial.uniforms.uDirection.value.set(0, spread / this.bloomHeight);
      this.pass(this.blurMaterial, this.bloomA);
    }
    // 5. Filmic composite over procedurally painted aurora/nocturne.
    this.compositeMaterial.uniforms.tScene.value = this.hdrTarget.texture;
    this.compositeMaterial.uniforms.tBloom.value = this.bloomA.texture;
    this.pass(this.compositeMaterial, target);
  }

  renderShowcaseFrame(target) {
    // Bright procedural rotunda behind the set. Rendered first into HDR with
    // no depth; the physical set is drawn afterwards over it.
    this.pass(this.showcaseBackdropMaterial, this.showcaseTarget);
    if (this.modelRoot) {
      const yaw = this.uniforms.uYaw.value;
      this.modelRoot.rotation.y = yaw;
      this.modelRoot.updateMatrixWorld(true);
      if (this.turntableGroup) {
        this.turntableGroup.rotation.y = yaw;
        this.turntableGroup.updateMatrixWorld(true);
      }
      this.renderer.setRenderTarget(this.showcaseTarget);
      this.renderer.clearDepth();
      this.renderer.render(this.modelScene, this.camera);
    }
    this.showcaseCompositeMaterial.uniforms.tScene.value = this.showcaseTarget.texture;
    this.pass(this.showcaseCompositeMaterial, target);
  }

  render(time, dt) {
    this.uniforms.uTime.value = time;
    this.advanceColorFade(dt);
    this.updateEnvironment(dt);
    this.updateDisplay(dt);
    const blend = this.displayBlend;

    if (blend <= 0.00005) {
      this.renderParticleFrame(null);
    } else if (blend >= 0.99995) {
      this.renderShowcaseFrame(null);
    } else {
      // Render both worlds during the 1.35 s light-iris transition, then mix
      // their finished display frames in SHOWCASE_TRANSITION_FRAGMENT.
      this.renderParticleFrame(this.particleFrame);
      this.renderShowcaseFrame(this.showcaseFrame);
      this.transitionMaterial.uniforms.tParticles.value = this.particleFrame.texture;
      this.transitionMaterial.uniforms.tShowcase.value = this.showcaseFrame.texture;
      this.transitionMaterial.uniforms.uBlend.value = blend;
      this.pass(this.transitionMaterial, null);
    }
  }

  dispose() {
    for (const object of [this.galaxy, this.dais, this.orrery, this.stars, this.drifters, this.bokeh, this.points, this.reflection]) {
      if (!object) continue;
      this.scene.remove(object);
    }
    this.points?.geometry.dispose();
    this.galaxy.geometry.dispose();
    this.dais.geometry.dispose();
    this.orrery.geometry.dispose();
    this.stars.geometry.dispose();
    this.drifters.geometry.dispose();
    this.bokeh.geometry.dispose();
    for (const material of [
      this.carMaterial, this.reflectionMaterial, this.galaxyMaterial, this.daisMaterial, this.ringMaterial, this.starMaterial, this.driftMaterial,
      this.bokehMaterial, this.extractMaterial, this.blurMaterial, this.meteorMaterial, this.compositeMaterial,
      this.showcaseBackdropMaterial, this.showcaseCompositeMaterial, this.transitionMaterial,
      this.contactShadowMaterial, this.floorShadowMaterial, ...(this.showcaseDisposables ?? []),
    ]) material.dispose();
    this.hdrTarget?.dispose();
    this.bloomA?.dispose();
    this.bloomB?.dispose();
    this.maskTarget?.dispose();
    this.showcaseTarget?.dispose();
    this.particleFrame?.dispose();
    this.showcaseFrame?.dispose();
    this.maskMaterial.dispose();
    this.placeholderMask.dispose();
    this.modelEnvTarget?.dispose();
    this.quadGeometry.dispose();
    this.renderer.dispose();
  }
}
