import { GLSL_HASH } from '../particles/random.js';

/* ------------------------------------------------------------------ */
/*  Spiral galaxy plinth                                               */
/* ------------------------------------------------------------------ */

export const STAR_VERTEX = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uFocal;
  uniform vec3 uStarCool;
  uniform vec3 uStarWarm;
  uniform vec3 uStarRose;
  attribute float aSize;
  attribute float aSeed;
  attribute float aMix;
  attribute float aBright;
  varying vec3 vColor;
  varying float vSeed;
  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.12 + aSeed * 31.0) * 0.08;
    p.y += cos(uTime * 0.16 + aSeed * 17.0) * 0.07;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float wave = 0.55 + 0.45 * sin(uTime * mix(0.4, 1.9, aSeed) + aSeed * 77.0);
    float twinkle = 0.62 + 0.48 * wave;
    vec3 coolToWarm = mix(uStarCool, uStarWarm, smoothstep(0.34, 0.70, aMix));
    vec3 color = mix(coolToWarm, uStarRose, smoothstep(0.74, 0.98, aMix) * 0.8);
    vColor = color * aBright * twinkle;
    vSeed = aSeed;
    gl_PointSize = clamp(aSize * uFocal * (0.82 + 0.18 * wave) / max(0.001, -mv.z), 1.0, 46.0);
  }
`;

export const STAR_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D tCarMask;
  uniform vec2 uResolution;
  uniform float uMaskStrength;
  varying vec3 vColor;
  varying float vSeed;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float visibility = 1.0 - texture2D(tCarMask, gl_FragCoord.xy / uResolution).r * uMaskStrength;
    if (vSeed > 0.895) {
      float rays = exp(-abs(p.y) * 34.0) * exp(-abs(p.x) * 4.0) + exp(-abs(p.x) * 34.0) * exp(-abs(p.y) * 4.0);
      float profile = exp(-r2 * 24.0) * 1.2 + rays * 0.58;
      float edge = smoothstep(1.0, 0.68, max(abs(p.x), abs(p.y)));
      gl_FragColor = vec4(vColor * profile * edge * visibility, 1.0);
    } else {
      float profile = exp(-r2 * 15.0) * 1.24 + exp(-r2 * 4.2) * (1.0 - r2) * 0.28;
      gl_FragColor = vec4(vColor * profile * visibility, 1.0);
    }
  }
`;

/* ------------------------------------------------------------------ */
/*  Drifting star-snow                                                */
/* ------------------------------------------------------------------ */

export const DRIFT_VERTEX = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uFocal;
  uniform float uSizeScale;
  uniform float uDustGain;
  uniform vec3 uDustCool;
  uniform vec3 uDustWarm;
  uniform vec3 uDustAccent;
  attribute float aSize;
  attribute float aSeed;
  attribute float aTint;
  attribute float aBright;
  attribute float aSpeed;
  varying vec3 vColor;
  varying float vSeed;
  varying float vKind;

  void main() {
    float range = 5.5;
    float fall = mod(position.y - uTime * aSpeed + 11.0, range) + 0.035;
    vec3 p = vec3(
      position.x + sin(uTime * 0.17 + aSeed * 18.0) * 0.42 + sin(uTime * 0.07 + position.z) * 0.28,
      fall,
      position.z + cos(uTime * 0.13 + aSeed * 23.0) * 0.3
    );
    // Gentle carousel drift around the centrepiece.
    float orbit = uTime * 0.018 + position.z * 0.016;
    float c = cos(orbit);
    float s = sin(orbit);
    p.xz = vec2(c * p.x + s * p.z, -s * p.x + c * p.z);

    float warmMix = smoothstep(0.24, 0.76, aTint);
    vec3 color = mix(uDustCool, uDustWarm, warmMix);
    color = mix(color, uDustAccent, smoothstep(0.7, 0.98, aTint) * 0.88);
    float wave = 0.5 + 0.5 * sin(uTime * mix(0.7, 2.3, aSeed) + aSeed * 69.0);
    float edgeFade = smoothstep(0.0, 0.2, fall) * smoothstep(range, range - 0.45, fall);
    vColor = color * aBright * (0.58 + 0.48 * wave) * edgeFade * uDustGain;
    vSeed = aSeed;
    vKind = aTint;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * uFocal * uSizeScale * (0.9 + 0.1 * wave) / max(0.001, -mv.z), 1.0, 64.0);
  }
`;

export const DRIFT_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D tCarMask;
  uniform vec2 uResolution;
  uniform float uMaskStrength;
  varying vec3 vColor;
  varying float vSeed;
  varying float vKind;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    // Star-snow lives between the lens and the stage.  Near the sculpture we
    // soften it strongly so flakes become a few deliberate foreground pearls,
    // not noise across the paint.
    float visibility = 1.0 - 0.88 * texture2D(tCarMask, gl_FragCoord.xy / uResolution).r * uMaskStrength;

    if (vSeed > 0.88) {
      // Crystalline star-snow: fine hexagonal sparkle.
      float angle = atan(p.y, p.x) + vSeed * 3.1;
      float spokes = pow(abs(cos(angle * 3.0)), 18.0);
      float rays = spokes * exp(-r2 * 4.8) * (1.0 - r2);
      float core = exp(-r2 * 24.0) * 1.05;
      float halo = exp(-r2 * 5.0) * (1.0 - r2) * 0.24;
      gl_FragColor = vec4(vColor * (core + rays * 0.7 + halo) * 1.35 * visibility, 1.0);
      return;
    }
    float core = exp(-r2 * 13.0) * 1.0;
    float halo = exp(-r2 * 3.6) * (1.0 - r2) * 0.44;
    gl_FragColor = vec4(vColor * (core + halo) * visibility, 1.0);
  }
`;

/* ------------------------------------------------------------------ */
/*  Foreground lens bokeh                                              */
/* ------------------------------------------------------------------ */

export const BOKEH_VERTEX = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uFocal;
  uniform float uSizeScale;
  uniform float uBokehGain;
  uniform vec3 uBokehA;
  uniform vec3 uBokehB;
  uniform vec3 uBokehC;
  attribute float aSize;
  attribute float aSeed;
  attribute float aTint;
  attribute float aAlpha;
  attribute float aPhase;
  attribute float aSpeed;
  varying vec3 vColor;
  varying float vSeed;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    p.x += sin(uTime * 0.065 * aSpeed + aSeed * 21.0) * 0.62;
    p.y += sin(uTime * 0.095 * aSpeed + aPhase * 6.2831) * 0.28 + cos(uTime * 0.042 + aSeed * 13.0) * 0.24;
    p.z += cos(uTime * 0.07 * aSpeed + aSeed * 17.0) * 0.34;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float wave = 0.65 + 0.35 * sin(uTime * 0.24 + aPhase * 9.0 + aSeed * 4.0);
    vec3 color = mix(uBokehA, uBokehB, smoothstep(0.12, 0.68, aTint));
    color = mix(color, uBokehC, smoothstep(0.62, 0.98, aTint) * 0.88);
    vColor = color * aAlpha * wave * uBokehGain;
    vSeed = aSeed;
    vAlpha = wave;
    gl_PointSize = clamp(aSize * uFocal * uSizeScale * (0.94 + 0.06 * wave) / max(0.001, -mv.z), 2.0, 118.0);
  }
`;

export const BOKEH_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec3 vColor;
  varying float vSeed;
  varying float vAlpha;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);
    if (r2 > 1.0) discard;
    float r = sqrt(r2);
    float disc = smoothstep(1.0, 0.72, r2);
    float rim = exp(-pow((r - 0.8) * 7.0, 2.0));
    float inner = exp(-r2 * 3.2) * (1.0 - r2);
    // Some lenses are glassier (rim), others are soft breath-like glows.
    float glass = step(0.45, vSeed);
    float profile = mix(inner * 0.76 + disc * 0.13, disc * 0.19 + rim * 0.34 + inner * 0.2, glass);
    gl_FragColor = vec4(vColor * profile, 1.0);
  }
`;

/* ------------------------------------------------------------------ */
/*  Occasional shooting stars (rendered into the HDR target for bloom) */
/* ------------------------------------------------------------------ */

export const METEOR_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uAspect;
  uniform vec3 uMeteorColor;
  uniform float uMeteorGain;
  uniform sampler2D tCarMask;
  uniform vec2 uResolution;
  uniform float uMaskStrength;
  varying vec2 vUv;

  float meteor(vec2 p, float tau, float life, vec2 start, vec2 dir, float travel, float tailLen, float width) {
    if (tau < 0.0 || tau > life) return 0.0;
    float u = tau / life;
    float speed = 1.0 - pow(1.0 - u, 1.35);
    vec2 head = start + dir * travel * speed;
    vec2 normal = vec2(-dir.y, dir.x);
    vec2 rel = p - head;
    float along = dot(rel, dir);
    float across = dot(rel, normal);
    float back = -along;
    float line = 0.0;
    if (back > -0.008) {
      float n = clamp(back / tailLen, 0.0, 1.0);
      float w = width * mix(1.0, 0.3, n) * (0.7 + 0.5 * sin(3.14159 * u));
      float shimmer = 0.84 + 0.16 * sin(back * 210.0 - uTime * 18.0);
      line = exp(-across * across / (w * w)) * pow(1.0 - n, 2.15) * shimmer;
      line *= step(back, tailLen) * smoothstep(tailLen, tailLen * 0.82, back);
    }
    float d2 = dot(rel, rel);
    float core = exp(-d2 / (width * width * 24.0));
    float headHalo = exp(-d2 / (width * width * 170.0)) * 0.24;
    float envelope = smoothstep(0.0, 0.08, u) * smoothstep(1.0, 0.82, u);
    return (line * 0.92 + core * 1.75 + headHalo) * envelope;
  }

  void main() {
    float a = uAspect;
    vec2 p = vec2(vUv.x * a, vUv.y);
    float m = 0.0;
    m += meteor(p, mod(uTime - 4.4, 11.6), 1.45, vec2(a * 1.01, 0.845), normalize(vec2(-0.965, -0.262)), a * 0.53, 0.36, 0.00115);
    m += meteor(p, mod(uTime - 8.6, 15.9), 1.62, vec2(a * 0.215, 0.955), normalize(vec2(0.975, -0.185)), a * 0.5, 0.42, 0.00105);
    m += meteor(p, mod(uTime - 13.7, 21.3), 1.28, vec2(a * 0.995, 0.70), normalize(vec2(-0.88, -0.455)), a * 0.42, 0.3, 0.001);
    float visibility = 1.0 - texture2D(tCarMask, gl_FragCoord.xy / uResolution).r * uMaskStrength;
    gl_FragColor = vec4(uMeteorColor * m * uMeteorGain * visibility, 1.0);
  }
`;

/* ------------------------------------------------------------------ */
/*  Fullscreen pass plumbing                                           */
/* ------------------------------------------------------------------ */

export const QUAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

export const EXTRACT_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D tInput;
  uniform vec2 uTexel;
  uniform float uThreshold;
  varying vec2 vUv;
  void main() {
    vec3 color = texture2D(tInput, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
    color += texture2D(tInput, vUv + uTexel * vec2(1.0, -1.0)).rgb;
    color += texture2D(tInput, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
    color += texture2D(tInput, vUv + uTexel * vec2(1.0, 1.0)).rgb;
    color *= 0.25;
    float brightness = max(color.r, max(color.g, color.b));
    float contribution = smoothstep(uThreshold, uThreshold + 0.55, brightness);
    gl_FragColor = vec4(color * contribution, 1.0);
  }
`;

export const BLUR_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D tInput;
  uniform vec2 uDirection;
  varying vec2 vUv;
  void main() {
    vec3 sum = texture2D(tInput, vUv).rgb * 0.2270270270;
    sum += texture2D(tInput, vUv + uDirection * 1.3846153846).rgb * 0.3162162162;
    sum += texture2D(tInput, vUv - uDirection * 1.3846153846).rgb * 0.3162162162;
    sum += texture2D(tInput, vUv + uDirection * 3.2307692308).rgb * 0.0702702703;
    sum += texture2D(tInput, vUv - uDirection * 3.2307692308).rgb * 0.0702702703;
    gl_FragColor = vec4(sum, 1.0);
  }
`;

/**
 * Procedural nocturne: softly flowing aurora silk, fbm nebula volumes,
 * milky-way dust, an elliptical light pool beneath the car and film texture.
 * Evaluated in linear light before exposure + tone mapping.
 */
export const COMPOSITE_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float uTime;
  uniform float uExposure;
  uniform float uBloomStrength;
  uniform vec2 uResolution;
  uniform float uAspect;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyBottom;
  uniform vec3 uHalo;
  uniform vec3 uHaloWarm;
  uniform vec3 uPool;
  uniform vec3 uWarmPool;
  uniform vec3 uAuroraA;
  uniform vec3 uAuroraB;
  uniform vec3 uNebulaA;
  uniform vec3 uNebulaB;
  uniform vec3 uGalaxyCore;
  uniform vec3 uGalaxyMid;
  uniform sampler2D tCarMask;
  uniform float uMaskStrength;
  varying vec2 vUv;

  vec3 linearToSrgb(vec3 c) {
    vec3 low = c * 12.92;
    vec3 high = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(high, low, step(c, vec3(0.0031308)));
  }

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise21(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm3(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise21(p);
      p = mat2(1.62, 1.18, -1.18, 1.62) * p + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  float fbm4(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise21(p);
      p = mat2(1.62, 1.18, -1.18, 1.62) * p + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec3 scene = texture2D(tScene, vUv).rgb;
    vec3 bloom = texture2D(tBloom, vUv).rgb;
    vec3 color = scene + bloom * uBloomStrength;
    float t = uTime;
    float a = uAspect;
    vec2 uv = vUv;
    vec2 p = vec2((uv.x - 0.5) * a, uv.y);

    // ---- Deep sky gradient ------------------------------------------------
    vec3 background = mix(uSkyBottom, uSkyTop, smoothstep(0.0, 1.0, uv.y));
    float upperFade = smoothstep(0.24, 0.87, uv.y);
    // Warm/cool atmospheric scattering behind the car.
    vec2 haloDelta = (uv - vec2(0.50, 0.54)) * vec2(1.24, 1.68);
    float halo = exp(-dot(haloDelta, haloDelta) * 3.25);
    background += uHalo * halo * 0.25;
    vec2 roseDelta = (uv - vec2(0.64, 0.59)) * vec2(1.55, 2.15);
    background += uHaloWarm * exp(-dot(roseDelta, roseDelta) * 3.6) * 0.25;

    // ---- Spiral galaxy breath behind the car -----------------------------
    vec2 g = (uv - vec2(0.50, 0.56)) * vec2(a * 0.82, 1.42);
    float gr = length(g);
    float ga = atan(g.y, g.x);
    float spiral = ga * 1.7 + gr * 6.5 - t * 0.035;
    float clouds = fbm4(vec2(spiral, gr * 3.0 - t * 0.022) + vec2(2.1, 7.4));
    float folds = fbm3(g * 3.3 + vec2(t * 0.008, -t * 0.012) + vec2(4.8, 1.3));
    float galaxyGas = smoothstep(0.34, 0.79, clouds * 0.72 + folds * 0.37);
    float galaxyReach = exp(-gr * gr * 2.35);
    background += mix(uNebulaA, uNebulaB, smoothstep(0.22, 0.8, folds + gr * 0.24))
      * galaxyGas * galaxyReach * 0.095;

    // ---- Aurora curtains --------------------------------------------------
    vec2 flowUv = vec2(p.x * 1.02 + t * 0.016, p.y * 0.78 - t * 0.011);
    float windA = fbm3(flowUv * vec2(1.12, 0.85) + vec2(0.0, 1.7));
    float windB = fbm3(flowUv * vec2(2.05, 1.55) + vec2(4.2, 8.3) + windA * 0.55);
    float wind = windA * 0.69 + windB * 0.31;

    float yc = 0.742 + 0.105 * sin(p.x * 1.42 + 0.65 + t * 0.050) + 0.072 * sin(p.x * 2.64 - t * 0.061 + 1.25);
    float width = 0.09 + 0.032 * sin(p.x * 3.2 + windA * 2.1 + 0.4);
    float band = exp(-pow((p.y - yc) / width, 2.0));
    float rays = 0.55 + 0.45 * sin(p.x * 21.0 + windA * 10.0 + sin(p.x * 4.1) * 2.0 + t * 0.06);
    rays *= 0.68 + 0.32 * sin(p.x * 47.0 - t * 0.048 + windB * 7.0);
    float curtainA = band * smoothstep(0.29, 0.72, wind + 0.08) * (0.37 + 0.63 * rays) * upperFade;

    float yc2 = 0.82 + 0.083 * sin(p.x * 1.08 - t * 0.042 + 2.35) + 0.052 * (windB - 0.5);
    float band2 = exp(-pow((p.y - yc2) / (width * 1.22 + 0.014), 2.0));
    float rays2 = 0.56 + 0.44 * sin(p.x * 16.0 + windB * 9.0 - t * 0.052 + 0.7);
    float curtainB = band2 * smoothstep(0.34, 0.76, windA * 0.55 + windB * 0.6) * (0.35 + 0.65 * rays2) * upperFade;
    background += uAuroraA * curtainA * 0.54 + uAuroraB * curtainB * 0.31;

    // ---- Milky-way dust veil above the horizon ---------------------------
    float milkyLine = 0.805 + p.x * 0.115 + 0.05 * sin(p.x * 2.2 + t * 0.015);
    float milky = exp(-pow((p.y - milkyLine) / 0.095, 2.0));
    float dustCloud = fbm3(vec2(p.x * 3.3 + t * 0.008, p.y * 8.3 - t * 0.01) + vec2(8.1, 2.4));
    background += mix(uNebulaA, uGalaxyCore * 0.32, 0.32) * milky * smoothstep(0.36, 0.8, dustCloud) * 0.105;

    // ---- Stage light pool under the car ----------------------------------
    vec2 poolDelta = (uv - vec2(0.50, 0.235)) * vec2(2.14, 12.0);
    float pool = exp(-dot(poolDelta, poolDelta));
    background += uPool * pool * 0.43;
    vec2 warmDelta = (uv - vec2(0.77, 0.33)) * vec2(2.2, 2.65);
    background += uWarmPool * exp(-dot(warmDelta, warmDelta)) * 0.38;

    // Soft volumetric beam rising behind the roof like light through glass.
    vec2 beamDelta = p - vec2(0.0, 0.43);
    float beamWidth = 0.13 + beamDelta.y * 0.3;
    float beam = exp(-pow(beamDelta.x / max(0.05, beamWidth), 2.0)) * smoothstep(-0.12, 0.48, beamDelta.y) * exp(-max(beamDelta.y, 0.0) * 2.25);
    background += mix(uHalo, uGalaxyCore * 0.28, 0.35) * beam * 0.055;

    // The velvet darkness behind the sculpture: procedural sky is suppressed
    // inside the car silhouette so no aurora bleeds through its star-dust.
    float cover = texture2D(tCarMask, vUv).r * uMaskStrength;
    background *= 1.0 - 0.94 * cover;
    color += background;
    color = 1.0 - exp(-max(color, vec3(0.0)) * uExposure);

    // Gentle halation on the highlights; keeps the centre luminous, not grey.
    vec3 glow = pow(max(color, vec3(0.0)), vec3(1.22));
    color = mix(color, glow, 0.11);

    vec2 screen = (uv - 0.5) * vec2(mix(1.0, 0.88, smoothstep(1.1, 2.4, a)), 1.0);
    float vignette = smoothstep(0.775, 0.235, length(screen));
    color *= mix(0.48, 1.0, vignette);

    color = linearToSrgb(max(color, vec3(0.0)));
    float grain = hash12(gl_FragCoord.xy + fract(t) * 17.0) - 0.5;
    color += grain * (1.45 / 255.0);
    gl_FragColor = vec4(color, 1.0);
  }
`;
