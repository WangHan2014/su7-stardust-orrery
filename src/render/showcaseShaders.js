/**
 * Bright gallery (展台) pipeline.
 *
 * Everything here is rendered in linear HDR and only tone-mapped once by
 * SHOWCASE_COMPOSITE_FRAGMENT.  The wall/floor is a procedural architectural
 * cyclorama, so the gallery needs no external HDRIs or photographs.
 */

export const SHOWCASE_BACKDROP_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform float uAspect;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise21(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  // Positive inside a round-headed gallery arch with a short straight jamb.
  float archDistance(vec2 p, float radius, float springY) {
    if (p.y > springY) return radius - length(vec2(p.x, p.y - springY));
    return radius - abs(p.x);
  }

  void main() {
    vec2 uv = vUv;
    float aspect = uAspect;
    vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);

    // The seamless cove sits behind the wheels. Above it: warm plaster wall;
    // below it: cool polished-concrete floor, both in linear-light values.
    float cove = 0.286;
    float floorY = cove - 0.5;
    float radius = 0.575;
    float springY = floorY + 0.022;
    float radiusOuter = radius + 0.072;
    float dInner = archDistance(p, radius, springY);
    float dOuter = archDistance(p, radiusOuter, springY);
    float aboveFloor = smoothstep(cove - 0.002, cove + 0.005, uv.y);

    // ---- Outer gallery wall -------------------------------------------------
    vec3 wallLow = vec3(1.16, 1.18, 1.19);
    vec3 wallHigh = vec3(1.62, 1.63, 1.61);
    vec3 wall = mix(wallLow, wallHigh, smoothstep(cove, 0.99, uv.y));
    vec2 wash = (p - vec2(-0.23, 0.22)) * vec2(1.05, 1.62);
    wall += vec3(0.19, 0.175, 0.15) * exp(-dot(wash, wash));
    wall *= mix(1.0, 0.89, smoothstep(0.28, 0.95, abs(p.x)));

    // Recessed vertical joints between plaster bays, visible on the wings.
    float panelX = abs(p.x);
    float grooves = 0.0;
    for (int i = 0; i < 3; i++) {
      float xx = 0.75 + float(i) * 0.235;
      grooves += exp(-pow((panelX - xx) / 0.006, 2.0));
    }
    float panelFade = smoothstep(cove + 0.015, cove + 0.16, uv.y) * (1.0 - 0.45 * smoothstep(0.82, 1.0, uv.y));
    wall *= 1.0 - 0.115 * grooves * panelFade;
    wall *= 1.0 - 0.035 * exp(-pow((panelX - 0.75) / 0.04, 2.0)) * panelFade;

    // ---- Luminous recessed arch --------------------------------------------
    vec3 archLow = vec3(1.44, 1.44, 1.39);
    vec3 archHigh = vec3(1.98, 1.94, 1.86);
    vec3 archColour = mix(archLow, archHigh, smoothstep(cove + 0.02, 0.92, uv.y));
    vec2 archGlowDelta = (p - vec2(0.0, 0.055)) * vec2(1.20, 1.55);
    archColour += vec3(0.23, 0.205, 0.155) * exp(-dot(archGlowDelta, archGlowDelta));
    vec2 haloDelta = (p - vec2(0.0, 0.245)) * vec2(1.08, 1.65);
    archColour += vec3(0.16, 0.15, 0.125) * exp(-dot(haloDelta, haloDelta));

    // Stone trim around the recessed portal.
    vec3 trimColour = mix(vec3(1.23, 1.215, 1.18), vec3(1.50, 1.465, 1.405), smoothstep(cove, 0.60, uv.y));
    float innerMask = smoothstep(-0.0015, 0.0025, dInner) * aboveFloor;
    float outerMask = smoothstep(-0.0015, 0.0025, dOuter) * aboveFloor;
    float trimMask = clamp(outerMask - innerMask, 0.0, 1.0);
    vec3 wallAndArch = mix(wall, trimColour, trimMask);
    wallAndArch = mix(wallAndArch, archColour, innerMask);

    // Chiselled bevel: light catches the outer lip, shade gathers inside it.
    float outerLip = exp(-pow((dOuter - 0.002) / 0.008, 2.0));
    wallAndArch += vec3(0.13, 0.12, 0.10) * outerLip * aboveFloor;
    float innerLip = exp(-pow((dInner + 0.004) / 0.009, 2.0));
    wallAndArch -= vec3(0.18, 0.17, 0.15) * innerLip * aboveFloor;
    wallAndArch -= vec3(0.05, 0.048, 0.043) * innerMask * exp(-max(dInner, 0.0) / 0.045);

    // A shallow ceiling cove at the very top catches the softbox light.
    float ceilingBand = exp(-pow((uv.y - 0.928 - 0.007 * cos(p.x * 2.4)) / 0.048, 2.0));
    wallAndArch *= 1.0 - 0.058 * ceilingBand;

    // ---- Polished grey concrete floor --------------------------------------
    float floorT = smoothstep(cove, 0.0, uv.y);
    vec3 floorTop = vec3(0.955, 0.972, 0.982);
    vec3 floorBottom = vec3(0.475, 0.512, 0.552);
    vec3 floorColour = mix(floorTop, floorBottom, smoothstep(0.0, 1.0, floorT));
    vec2 poolDelta = (p - vec2(0.0, -0.335)) * vec2(0.64, 2.60);
    floorColour += vec3(0.135, 0.135, 0.128) * exp(-dot(poolDelta, poolDelta));
    // Gentle reflection streaks from the luminous wall bay.
    float streak = exp(-pow(p.x / 0.42, 2.0)) * smoothstep(cove - 0.015, cove - 0.12, uv.y);
    floorColour += vec3(0.055, 0.053, 0.047) * streak;

    float floorMix = smoothstep(cove + 0.020, cove - 0.018, uv.y);
    vec3 colour = mix(wallAndArch, floorColour, floorMix);
    // A hairline shadow where the wall meets the floor.
    colour *= 1.0 - 0.115 * exp(-pow((uv.y - cove) / 0.006, 2.0));

    // Fine plaster/paper tooth so the large planes do not look flat-digital.
    float tooth = noise21(gl_FragCoord.xy * 0.63) - 0.5;
    colour *= 1.0 + tooth * 0.032;
    gl_FragColor = vec4(max(colour, vec3(0.0)), 1.0);
  }
`;

export const SHOWCASE_COMPOSITE_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D tScene;
  uniform vec2 uResolution;
  uniform float uExposure;
  uniform float uTime;
  uniform float uAspect;
  varying vec2 vUv;

  vec3 linearToSrgb(vec3 c) {
    vec3 low = c * 12.92;
    vec3 high = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
    return mix(high, low, step(c, vec3(0.0031308)));
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec3 colour = max(texture2D(tScene, vUv).rgb, vec3(0.0));
    colour = 1.0 - exp(-colour * uExposure);
    // A very light gallery print vignette, never a dark night-mode frame.
    vec2 screen = (vUv - 0.5) * vec2(mix(1.0, 0.86, smoothstep(1.1, 2.4, uAspect)), 1.0);
    float vignette = smoothstep(0.86, 0.28, length(screen));
    colour *= mix(0.905, 1.0, vignette);
    colour = linearToSrgb(colour);
    float grain = hash12(gl_FragCoord.xy + fract(uTime) * 17.0) - 0.5;
    colour += grain * (0.95 / 255.0);
    gl_FragColor = vec4(colour, 1.0);
  }
`;

/**
 * Light-iris dissolve. A softly irregular ring of warm light expands from the
 * car to unveil the white gallery; reversing the blend closes it again.
 * Both inputs are already display-referred, so the result writes straight to
 * the canvas without another colour transform.
 */
export const SHOWCASE_TRANSITION_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D tParticles;
  uniform sampler2D tShowcase;
  uniform float uBlend;
  uniform float uAspect;
  uniform float uTime;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise21(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  void main() {
    float s = smoothstep(0.0, 1.0, clamp(uBlend, 0.0, 1.0));
    vec2 q = vUv - 0.5;
    vec2 extent = vec2(uAspect * 0.78, 1.0);
    float radius = length(q * extent) / length(extent * 0.5);
    float angle = atan(q.y, q.x);
    float wobble = (noise21(vec2(angle * 3.2 + uTime * 0.45, uTime * 0.12)) - 0.5) * 0.060
                 + (noise21(vec2(angle * 9.0 - uTime * 0.25, 3.1)) - 0.5) * 0.020;
    float front = mix(-0.15, 1.18, s);
    float edge = radius + wobble - front;
    float reveal = 1.0 - smoothstep(-0.028, 0.028, edge);
    vec3 particles = texture2D(tParticles, vUv).rgb;
    vec3 showcase = texture2D(tShowcase, vUv).rgb;
    vec3 colour = mix(particles, showcase, reveal);
    float pulse = sin(3.14159265 * s);
    float seam = exp(-pow(edge / 0.042, 2.0));
    colour += vec3(1.0, 0.88, 0.69) * seam * pulse * 0.085;
    colour += vec3(0.007, 0.006, 0.005) * pulse;
    gl_FragColor = vec4(min(colour, vec3(1.0)), 1.0);
  }
`;
