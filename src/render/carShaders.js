import { GLSL_HASH } from '../particles/random.js';

/** The luminous car itself: geometry rotation, gather intro, theme cross-fade,
 *  comet-flow awakening, facing cull and optional wet-floor mirror pass. */
export const CAR_VERTEX = /* glsl */ `
  precision highp float;

  uniform float uTime;
  uniform float uYaw;
  uniform float uIntro;
  uniform float uFocal;
  uniform float uSizeScale;
  uniform float uCull;
  uniform float uThemeMix;
  uniform float uFlowStrength;
  uniform vec3 uFlowColor;
  uniform float uMirror;
  uniform float uCarOpacity;

  attribute vec3 aNormal;
  attribute vec3 aColor;
  attribute vec3 aColorTo;
  attribute float aSize;
  attribute float aSeed;
  attribute float aKind;

  varying vec3 vColor;
  varying float vKind;
  varying float vSeed;
  varying float vGlint;

  ${GLSL_HASH}

  vec3 rotateY(vec3 p, float angle) {
    float c = cos(angle);
    float s = sin(angle);
    return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  }

  void main() {
    bool mirror = uMirror > 0.5;
    float e = clamp(uIntro, 0.0, 1.0);
    vec3 target = rotateY(position, uYaw);
    vec3 p;

    if (mirror) {
      // A glossy-black-stone reflection.  The tiny time-dependent lateral
      // ripple makes it feel like a polished floor rather than a hard copy.
      float ripple = sin(uTime * 0.8 + target.x * 1.7 + target.z * 2.2) * 0.028 * (1.0 - exp(-max(target.y, 0.0) * 2.0));
      p = vec3(target.x + ripple, -target.y * 0.9 - 0.018, target.z);
    } else {
      // Opening: a wide spiral nebula condenses onto the exact contour-edge bead.
      float scatterAngle = aSeed * 6.2831853 * 2.0 + uTime * 0.085 + (hash11(aSeed * 9.13) - 0.5) * 0.9;
      float radius = 3.0 + hash11(aSeed * 17.17 + 2.0) * 6.9;
      float cloudHeight = (hash11(aSeed * 7.31 + 8.0) - 0.5) * 3.9;
      vec3 dust = vec3(
        cos(scatterAngle) * radius * 1.28,
        0.62 + cloudHeight + sin(scatterAngle * 1.7) * 0.35,
        sin(scatterAngle) * radius * 0.72 - 0.9
      );
      p = mix(dust, target, e);
      float mid = sin(3.14159265 * e);
      float curl = (1.0 - e) * 2.75 * e;
      vec2 rel = p.xz - vec2(0.0, -0.2);
      float cc = cos(curl);
      float ss = sin(curl);
      p.xz = vec2(cc * rel.x + ss * rel.y, -ss * rel.x + cc * rel.y) + vec2(0.0, -0.2);
      p.y += mid * (hash11(aSeed * 13.7) - 0.5) * 0.55;
    }

    vec3 rotatedNormal = normalize(rotateY(aNormal, uYaw));
    vec3 viewNormal = rotatedNormal;
    if (mirror) viewNormal.y = -viewNormal.y;
    vec3 toCamera = normalize(cameraPosition - p);
    float facing = dot(viewNormal, toCamera);
    float cull = smoothstep(-0.055, 0.085, facing);

    // Additive light has no depth buffer. Gate lamps/badges by which end of
    // the car faces the camera so the opposite end cannot ghost through glass.
    float yawSin = sin(uYaw);
    float endVisibility = 1.0;
    if (aKind > 3.5 && aKind < 4.5) {
      endVisibility = smoothstep(-0.58, 0.15, -yawSin);
    } else if (aKind > 4.5 && aKind < 5.5) {
      endVisibility = smoothstep(-0.58, 0.15, yawSin);
    } else if (aKind > 5.5) {
      float toward = position.x > 0.0 ? -yawSin : yawSin;
      endVisibility = smoothstep(-0.58, 0.15, toward);
    }

    float visible = mix(1.0, cull, uCull * e) * endVisibility;
    float mirrorAmount = 1.0;
    if (mirror) {
      mirrorAmount = smoothstep(0.42, 0.98, e) * exp(-max(target.y, 0.0) * 2.25);
      visible *= smoothstep(0.36, 0.9, e);
    }

    float isEmissive = step(3.5, aKind);
    vec3 L = normalize(vec3(-0.38, 0.82, 0.48));
    float key = 0.5 + 0.5 * max(dot(viewNormal, L), 0.0);
    float top = 0.78 + 0.22 * clamp(viewNormal.y * 0.5 + 0.5, 0.0, 1.0);
    float rim = pow(1.0 - clamp(abs(facing), 0.0, 1.0), 2.4);
    float lit = mix(key * top + rim * 0.22, 1.0, isEmissive);
    lit = mix(0.76, 1.12, clamp(lit, 0.0, 1.0));

    float twinkleFreq = mix(0.55, 2.15, hash11(aSeed * 41.0 + 3.0));
    float twinkleWave = sin(uTime * twinkleFreq + aSeed * 54.0);
    float twinkleAmp = aKind < 0.5 ? 0.085 : (aKind > 3.5 ? 0.2 : 0.12);
    float twinkle = 1.0 + twinkleAmp * twinkleWave;
    twinkle = mix(1.0, twinkle, e);

    float glint = 0.0;
    if (aKind < 0.5) glint = step(0.987, aSeed);
    else if (aKind < 1.5) glint = step(0.993, aSeed);
    else if (aKind < 2.5) glint = step(0.994, aSeed);
    else if (aKind < 3.5) glint = step(0.992, aSeed);
    else if (aKind < 4.5) glint = step(0.7, aSeed);
    else if (aKind < 5.5) glint = step(0.86, aSeed);
    else if (aKind < 6.5) glint = step(0.996, aSeed);
    else glint = step(0.42, aSeed);

    // Theme change sweeps from the nose to the tail, briefly making the crest
    // glisten as every grain changes colour.
    float coord = clamp((position.x + 2.7) / 5.4, 0.0, 1.0);
    float themeBlend = smoothstep(0.0, 1.0, uThemeMix * 1.42 - coord * 0.42);
    float themeFlash = sin(3.14159265 * clamp(uThemeMix, 0.0, 1.0));
    vec3 baseColor = mix(aColor, aColorTo, themeBlend);

    // A slow aurora comet travels up the body.  Additive pearly light rides
    // over the existing part hue instead of replacing the colour identity.
    float flowMask = 1.0 - step(3.5, aKind);
    float waveA = max(sin(position.x * 1.13 - uTime * 0.95 + position.z * 0.24 + position.y * 0.35 + 0.64), 0.0);
    float waveB = max(sin(position.x * 2.28 - uTime * 1.34 + position.z * 0.5 + 1.64), 0.0);
    float flow = (pow(waveA, 24.0) + 0.24 * pow(waveB, 32.0)) * flowMask;
    float flowWeight = aKind < 0.5 ? 1.0 : (aKind < 1.5 ? 0.42 : (aKind < 2.5 ? 0.14 : 0.5));
    flow *= flowWeight * uFlowStrength * smoothstep(0.72, 1.0, e);

    // Moonlight polish: lift the existing hue like a grazing reflection; only
    // a restrained pearly tint is added so part colours stay pure.
    vec3 color = baseColor * lit * twinkle * (1.0 + flow * 0.92) + uFlowColor * flow * 0.105;
    color *= 1.0 + themeFlash * themeBlend * 0.42;
    if (mirror) color *= mirrorAmount * 0.245 * (1.0 + 0.32 * isEmissive);
    vColor = color * uCarOpacity;

    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float breathe = 1.0 + 0.025 * sin(uTime * 0.62 + aSeed * 6.2831);
    float gather = mix(1.18, 1.0, e);
    float sizeBoost = 1.0 + 0.12 * flow + 0.09 * themeFlash * themeBlend;
    float pixels = aSize * uFocal * uSizeScale * breathe * gather * sizeBoost
      * mix(1.0, 1.82, glint) * mix(1.0, 0.88, step(0.5, uMirror))
      / max(0.001, -mvPosition.z);
    visible *= smoothstep(0.0, 0.22, e);
    gl_PointSize = clamp(pixels, 1.0, 76.0) * step(0.002, visible);
    if (visible <= 0.002) {
      gl_PointSize = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }

    vKind = aKind;
    vSeed = aSeed;
    vGlint = glint;
  }
`;

export const CAR_FRAGMENT = /* glsl */ `
  precision highp float;

  varying vec3 vColor;
  varying float vKind;
  varying float vSeed;
  varying float vGlint;

  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(p, p);

    if (vGlint > 0.5) {
      float ax = abs(p.x);
      float ay = abs(p.y);
      float horizontal = exp(-ay * ay * 46.0) * exp(-ax * 3.4);
      float vertical = exp(-ax * ax * 46.0) * exp(-ay * 3.4);
      float diag = (exp(-abs(p.x - p.y) * 34.0) * exp(-abs(p.x + p.y) * 8.5)
                  + exp(-abs(p.x + p.y) * 34.0) * exp(-abs(p.x - p.y) * 8.5)) * 0.24;
      float core = exp(-r2 * 34.0) * 1.7;
      float edge = smoothstep(1.0, 0.72, max(ax, ay));
      float profile = (horizontal + vertical + diag) * 0.72 + core;
      gl_FragColor = vec4(vColor * profile * edge, 1.0);
      return;
    }

    if (r2 > 1.0) discard;
    float core = exp(-r2 * 19.0);
    float halo = exp(-r2 * 4.1) * (1.0 - r2);
    float profile = core * 1.32 + halo * 0.48;
    gl_FragColor = vec4(vColor * profile, 1.0);
  }
`;
