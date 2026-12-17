import { GLSL_HASH } from '../particles/random.js';

/**
 * The "eye of the galaxy": a face-on spiral aurora nebula floating behind the
 * car like a celestial jewellery setting.  It is deliberately NOT a second
 * busy dust storm on the floor; the car remains the only foreground sculpture.
 */
export const GALAXY_VERTEX = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uFocal;
  uniform float uSizeScale;
  uniform float uGalaxyGain;
  uniform vec3 uGalaxyCenter;
  uniform float uGalaxyRoll;
  uniform float uGalaxySpeed;
  uniform vec3 uGalaxyCore;
  uniform vec3 uGalaxyMid;
  uniform vec3 uGalaxyOuter;
  uniform vec3 uGalaxyAccent;
  uniform vec3 uGalaxyPearl;
  attribute float aSize;
  attribute float aSeed;
  attribute float aT;
  attribute float aKind;
  varying vec3 vColor;
  varying float vSeed;
  varying float vKind;

  ${GLSL_HASH}

  void main() {
    vec3 p = position;
    float radius = length(p.xy);
    // Slow density-wave rotation: a galaxy is a stately object, never a spinner.
    float angle = uTime * uGalaxySpeed + uGalaxyRoll;
    float c = cos(angle);
    float s = sin(angle);
    vec2 xy = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    xy *= 1.0 + 0.012 * sin(uTime * 0.41 + radius * 2.1 + aSeed * 9.0);
    float wobble = sin(uTime * 0.37 + radius * 1.8 + aSeed * 11.0) * 0.035;
    // Tilt slightly around X so the spiral is a regal ellipse, not a round badge.
    float tilt = 0.16;
    float ct = cos(tilt);
    float st = sin(tilt);
    vec3 local = vec3(xy.x, xy.y * ct - (p.z + wobble) * st, xy.y * st + (p.z + wobble) * ct);
    vec3 world = uGalaxyCenter + local;

    vec3 color;
    float gain;
    if (aKind < 0.5) {
      // Main arms: champagne nucleus -> ionised teal -> ultraviolet rim.
      float inner = smoothstep(0.02, 0.35, aT);
      float outer = smoothstep(0.28, 0.97, aT);
      color = mix(uGalaxyCore, uGalaxyMid, inner);
      color = mix(color, uGalaxyOuter, outer);
      float bead = smoothstep(0.955, 1.0, hash11(aSeed * 71.3 + 2.0));
      color = mix(color, uGalaxyAccent, bead * (0.92 - 0.42 * aT));
      gain = mix(1.02, 0.62, aT);
    } else if (aKind < 1.5) {
      // Two thinner secondary arms, cooler / rosier so the four-arm structure reads.
      color = mix(uGalaxyMid, uGalaxyOuter, smoothstep(0.12, 0.95, aT));
      color = mix(color, uGalaxyAccent, 0.12 + 0.24 * smoothstep(0.3, 0.9, aT));
      gain = 0.55;
    } else if (aKind < 2.5) {
      // Warm bulge: a tight, soft pearl-gold heart behind the roof line.
      color = mix(uGalaxyCore, uGalaxyPearl, 0.22 + 0.58 * smoothstep(0.0, 0.7, aT));
      gain = mix(1.18, 0.68, aT);
    } else {
      // Faint inter-arm plum/indigo haze.
      color = mix(uGalaxyMid, uGalaxyOuter, 0.62 + 0.26 * hash11(aSeed * 23.7 + 5.0));
      gain = 0.32;
    }
    float wave = 0.5 + 0.5 * sin(uTime * mix(0.42, 1.85, hash11(aSeed * 9.7 + 2.0)) + aSeed * 81.0);
    float twinkle = mix(0.68, 1.1, wave);
    vColor = color * gain * twinkle * uGalaxyGain;
    vSeed = aSeed;
    vKind = aKind;

    vec4 mv = modelViewMatrix * vec4(world, 1.0);
    gl_Position = projectionMatrix * mv;
    float breathe = 0.95 + 0.05 * sin(uTime * mix(0.5, 1.8, aSeed) + aSeed * 33.0);
    gl_PointSize = clamp(aSize * uFocal * uSizeScale * breathe / max(0.001, -mv.z), 1.0, 58.0);
  }
`;

export const GALAXY_FRAGMENT = /* glsl */ `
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
    float visibility = 1.0 - texture2D(tCarMask, gl_FragCoord.xy / uResolution).r * uMaskStrength;
    if (vKind < 0.5 && vSeed > 0.934) {
      // Only a sparse jewellery of four-point stars lives on the main arms.
      float ax = abs(p.x);
      float ay = abs(p.y);
      float rays = exp(-ay * ay * 55.0) * exp(-ax * 4.3) + exp(-ax * ax * 55.0) * exp(-ay * 4.3);
      float diag = exp(-abs(p.x - p.y) * 29.0) * exp(-abs(p.x + p.y) * 9.0) * 0.16;
      float core = exp(-r2 * 28.0) * 1.5;
      float edge = smoothstep(1.0, 0.68, max(ax, ay));
      gl_FragColor = vec4(vColor * (rays * 0.68 + diag + core) * edge * visibility, 1.0);
      return;
    }
    if (r2 > 1.0) discard;
    float tight = exp(-r2 * 17.0) * 1.16;
    float halo = exp(-r2 * 4.4) * (1.0 - r2) * 0.28;
    float profile = (tight + halo) * mix(1.0, 1.25, step(vKind, 2.5));
    gl_FragColor = vec4(vColor * profile * visibility, 1.0);
  }
`;

/**
 * Quiet dust on the obsidian floor.  It orbits outside the car's silhouette,
 * adds parallax and the feeling of a stage, but stays far dimmer than the car.
 */
export const DAIS_VERTEX = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uFocal;
  uniform float uSizeScale;
  uniform float uDaisGain;
  uniform vec3 uDaisA;
  uniform vec3 uDaisB;
  uniform vec3 uDaisC;
  attribute float aSize;
  attribute float aSeed;
  attribute float aT;
  attribute float aKind;
  varying vec3 vColor;
  varying float vSeed;
  varying float vKind;

  ${GLSL_HASH}

  void main() {
    vec3 p = position;
    float radius = length(p.xz);
    float angle = uTime * (0.026 + 0.035 / (1.0 + radius * 0.55));
    float c = cos(angle);
    float s = sin(angle);
    p.xz = vec2(c * p.x + s * p.z, -s * p.x + c * p.z);
    p.xz *= 1.0 + 0.018 * sin(uTime * 0.55 + aSeed * 29.0 + radius * 1.6);
    p.y += sin(uTime * 0.62 + aSeed * 53.0 + radius * 1.3) * (0.018 + 0.045 * aT);

    float between = smoothstep(0.12, 0.88, hash11(aSeed * 37.3 + aT * 9.1));
    vec3 color = mix(uDaisA, uDaisB, smoothstep(0.12, 0.92, aT));
    float bead = smoothstep(0.84, 1.0, between);
    color = mix(color, uDaisC, bead * 0.52);
    // A slow ripple of brightness travels outward across the dust like a quiet
    // heartbeat on the polished floor.
    float ripple = pow(0.5 + 0.5 * sin(radius * 3.9 - uTime * 0.78 + 0.35 * sin(angle * 2.0)), 4.0);
    float wave = 0.5 + 0.5 * sin(uTime * mix(0.55, 1.9, hash11(aSeed * 9.7 + 3.0)) + aSeed * 83.0);
    float gain = mix(0.52, 0.96, ripple) * mix(0.62, 1.0, wave);
    if (aKind > 0.5) gain *= 1.35;
    vColor = color * gain * uDaisGain;
    vSeed = aSeed;
    vKind = aKind;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aSize * uFocal * uSizeScale / max(0.001, -mv.z), 1.0, 56.0);
  }
`;

export const DAIS_FRAGMENT = /* glsl */ `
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
    float visibility = 1.0 - texture2D(tCarMask, gl_FragCoord.xy / uResolution).r * uMaskStrength;
    if (vSeed > 0.976) {
      float rays = exp(-abs(p.y) * 38.0) * exp(-abs(p.x) * 4.4) + exp(-abs(p.x) * 38.0) * exp(-abs(p.y) * 4.4);
      float core = exp(-r2 * 27.0) * 1.25;
      float edge = smoothstep(1.0, 0.66, max(abs(p.x), abs(p.y)));
      gl_FragColor = vec4(vColor * (core + rays * 0.55) * edge * 1.3 * visibility, 1.0);
      return;
    }
    float profile = exp(-r2 * 16.0) * 1.08 + exp(-r2 * 4.4) * (1.0 - r2) * 0.3;
    gl_FragColor = vec4(vColor * profile * visibility, 1.0);
  }
`;

/**
 * "Orrery of Light": a single hair-thin champagne orbit inlaid into the black
 * marble floor, with an unhurried comet of light circling it.  Analytic ground
 * distance field => perfectly smooth at any resolution, no dotted shimmer.
 */
export const RING_VERTEX = /* glsl */ `
  varying vec2 vGround;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vGround = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const RING_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uRingRadius;
  uniform float uRingReveal;
  uniform float uRingGain;
  uniform vec3 uRingWarm;
  uniform vec3 uRingHot;
  uniform vec3 uRingCool;
  uniform sampler2D tCarMask;
  uniform vec2 uResolution;
  uniform float uMaskStrength;
  varying vec2 vGround;

  void main() {
    float r = length(vGround);
    float angle = atan(vGround.y, vGround.x);
    float aa = fwidth(r);
    float radius = uRingRadius;
    float delta = abs(r - radius);
    float line = 1.0 - smoothstep(0.0, aa * 1.55 + 0.0006, delta);
    float softEdge = 1.0 - smoothstep(0.0, aa * 2.6 + 0.003, delta);
    float halo = exp(-pow((r - radius) / 0.075, 2.0));
    float hairline = line * 0.84 + softEdge * 0.24 + halo * 0.055;

    // A broken companion orbit, only three gentle arcs visible around the sides.
    float radius2 = radius + 0.58;
    float delta2 = abs(r - radius2);
    float line2 = (1.0 - smoothstep(0.0, aa * 1.0 + 0.0004, delta2)) * 0.34;
    float arcs = smoothstep(0.28, 0.72, 0.5 + 0.5 * sin(angle * 3.0 + 0.4 + uTime * 0.02));
    line2 *= arcs;
    float innerRipple = exp(-pow((r - radius + 0.19) / 0.035, 2.0)) * 0.08;

    // The ring writes itself into existence during the opening.
    float reveal = smoothstep(0.0, 1.0, clamp(uRingReveal * 1.24 - (0.5 - 0.5 * cos(angle + 0.2)) * 0.24, 0.0, 1.0));

    // A lone comet of warm light circles the jewellery setting every ~14 s.
    float headAngle = uTime * 0.448 - 0.65;
    float da = mod(angle - headAngle + 3.14159265, 6.2831853) - 3.14159265;
    float behind = max(-da, 0.0);
    float cometHead = exp(-da * da * 14.0);
    float cometTail = step(da, 0.0) * exp(-behind * 3.0) * 0.74;
    float comet = (cometHead + cometTail) * smoothstep(0.35, 0.9, uRingReveal);
    float sheen = 0.5 + 0.5 * sin(angle * 3.0 - uTime * 0.31 + 0.8);
    float edgeLight = pow(sheen, 6.0) * 0.28;

    vec3 color = uRingWarm * (hairline + line2 * 0.62 + innerRipple) * (0.72 + edgeLight);
    color += uRingCool * halo * 0.03;
    color += uRingHot * (hairline * comet * 1.55 + exp(-pow(delta / 0.14, 2.0)) * cometHead * 0.22);
    color *= uRingGain * reveal;

    float visibility = 1.0 - texture2D(tCarMask, gl_FragCoord.xy / uResolution).r * uMaskStrength;
    gl_FragColor = vec4(color * visibility, 1.0);
  }
`;
