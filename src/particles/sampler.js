import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import {
  CATALOG,
  KINDS,
  hexToLinear,
  srgbToLinear,
} from './catalog.js';
import { DEFAULT_THEME, getTheme } from './themes.js';
import { RNG } from './random.js';

const ASSET_ROOT = new URL('models/su7/', document.baseURI).href;
// The portable single-file build injects a geometry-only glTF (plus the one
// wheel colour map it needs) as data URLs, so the page also works from file://.
const EMBEDDED = typeof globalThis !== 'undefined' ? globalThis.__SU7_EMBEDDED__ : undefined;

/**
 * Contour-only sculpture (v0.6).
 *
 * Particles no longer fill the painted surfaces.  Every awarded point lies on
 * a welded mesh edge: open panel/part boundaries or crease lines whose dihedral
 * angle exceeds a per-part threshold.  Budgets are deliberately tiny compared
 * with the previous 32,000-point surface cloud; sampling is systematic along
 * the concatenated edge length, so curves read as continuous strands of beads
 * instead of random clumps.
 */
export const CONTOUR_RULES = Object.freeze({
  // Painted panels: the whole panel outline plus the sharp shoulder/hood folds.
  paint: { boundary: true, minCrease: 30 },
  // Window perimeter only.
  glass: { boundary: true, minCrease: null },
  // Dark trim: outer seams are already rich; internal facets would look noisy.
  trim: { boundary: true, minCrease: null },
  // Tyre / rim / spoke component contours, without thousands of tiny creases.
  wheel: { boundary: true, minCrease: null },
  // Lamps: only the lens and emissive signatures, not the dense reflector mesh.
  frontLight: { boundary: true, minCrease: null, materials: ['Car_window', 'Car_ight'] },
  rearLight: { boundary: true, minCrease: 45, materials: ['Car_window', 'Car_ight'] },
  emblem: { boundary: true, minCrease: 35 },
  plate: { boundary: true, minCrease: null },
});

export const CONTOUR_BUDGETS = Object.freeze({
  paint: 2000,
  glass: 430,
  trim: 1100,
  wheel: 1000,
  frontLight: 280,
  rearLight: 420,
  emblem: 160,
  plate: 80,
});

/**
 * Decide which material stream belongs to which visible vehicle part.
 * Interior seats/dashboard and the closed underbody are deliberately skipped:
 * the sculpture is an exterior silhouette, not an X-ray of the whole model.
 */
function classifyPart(mesh) {
  // GLTFLoader puts single-primitive nodes directly under the scene (the mesh
  // itself carries the node name), while multi-primitive nodes become a named
  // Group with Object_* children.  Recover the artist's semantic node name.
  const parent = mesh.parent?.name ?? '';
  const nodeName = parent && parent !== 'Sketchfab_model001' && parent !== 'Scene' ? parent : mesh.name;
  const material = mesh.material?.name ?? '';

  if (nodeName === 'DiPan' || nodeName.startsWith('interior')) return null;
  if (nodeName.startsWith('Light') || material === 'Car_ight') {
    // The model faces +X: large waterdrop headlamp assemblies sit at +X,
    // while the full-width halo tail lamp sits at -X.
    return mesh.userData.worldCenter.x > 0 ? 'frontLight' : 'rearLight';
  }
  if (nodeName === 'Glass') return 'glass';
  if (material === 'M_wheel') return 'wheel';
  if (material === 'Car_body') return 'paint';
  if (material === 'M_body_smoothblack' || material === 'M_body_frostedblack') return 'trim';
  if (material === 'M_logo' || material === 'M_iron') return 'emblem';
  if (material.startsWith('M_ChePai')) return 'plate';
  return 'trim';
}

function normalise(x, y, z, out) {
  const length = Math.hypot(x, y, z) || 1;
  out[0] = x / length;
  out[1] = y / length;
  out[2] = z / length;
  return out;
}

/**
 * Find the lines a draughtsman would keep: welded boundary edges of every
 * exterior part plus sharp creases.  UV/normal seams are welded by world-space
 * position so they do not become fake outlines.
 */
function extractContourEdges(category, material, vertices, vertexNormals, uvs, triangleVertex, faceNormals, triangleCount) {
  const rule = CONTOUR_RULES[category];
  if (!rule) return [];
  if (rule.materials && !rule.materials.includes(material)) return [];
  const quant = 1e-4;
  const keyOf = (i) => `${Math.round(vertices[i * 3] / quant)},${Math.round(vertices[i * 3 + 1] / quant)},${Math.round(vertices[i * 3 + 2] / quant)}`;
  const adjacency = new Map();
  for (let t = 0; t < triangleCount; t++) {
    const ids = [triangleVertex[t * 3], triangleVertex[t * 3 + 1], triangleVertex[t * 3 + 2]];
    if (faceNormals[t * 3] === 0 && faceNormals[t * 3 + 1] === 0 && faceNormals[t * 3 + 2] === 0) continue;
    const keys = ids.map(keyOf);
    for (let k = 0; k < 3; k++) {
      const ka = keys[k];
      const kb = keys[(k + 1) % 3];
      const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      let edge = adjacency.get(key);
      if (!edge) {
        edge = { a: ids[k], b: ids[(k + 1) % 3], faces: [] };
        adjacency.set(key, edge);
      }
      edge.faces.push(t);
    }
  }

  const result = [];
  const normalsValid = Boolean(vertexNormals);
  for (const edge of adjacency.values()) {
    const { a, b, faces } = edge;
    const ax = vertices[a * 3], ay = vertices[a * 3 + 1], az = vertices[a * 3 + 2];
    const bx = vertices[b * 3], by = vertices[b * 3 + 1], bz = vertices[b * 3 + 2];
    const length = Math.hypot(bx - ax, by - ay, bz - az);
    if (length < 1e-5) continue;

    let maxAngle = 0;
    for (let i = 0; i < faces.length; i++) {
      const t1 = faces[i];
      for (let j = i + 1; j < faces.length; j++) {
        const t2 = faces[j];
        const dot = Math.max(-1, Math.min(1,
          faceNormals[t1 * 3] * faceNormals[t2 * 3]
          + faceNormals[t1 * 3 + 1] * faceNormals[t2 * 3 + 1]
          + faceNormals[t1 * 3 + 2] * faceNormals[t2 * 3 + 2]));
        maxAngle = Math.max(maxAngle, Math.acos(dot) * 180 / Math.PI);
      }
    }
    const boundary = faces.length === 1;
    const keep = (boundary && rule.boundary)
      || (Number.isFinite(rule.minCrease) && maxAngle >= rule.minCrease);
    if (!keep) continue;

    const f = faces[0];
    let na = [faceNormals[f * 3], faceNormals[f * 3 + 1], faceNormals[f * 3 + 2]];
    let nb = na;
    if (boundary && normalsValid) {
      const aLen = Math.hypot(vertexNormals[a * 3], vertexNormals[a * 3 + 1], vertexNormals[a * 3 + 2]);
      const bLen = Math.hypot(vertexNormals[b * 3], vertexNormals[b * 3 + 1], vertexNormals[b * 3 + 2]);
      if (aLen > 0.1) na = [vertexNormals[a * 3] / aLen, vertexNormals[a * 3 + 1] / aLen, vertexNormals[a * 3 + 2] / aLen];
      if (bLen > 0.1) nb = [vertexNormals[b * 3] / bLen, vertexNormals[b * 3 + 1] / bLen, vertexNormals[b * 3 + 2] / bLen];
    } else if (!boundary) {
      // Crease line: use the averaged adjacent face normals so the sparkle is
      // stable from either side instead of flickering between facets.
      let nx = 0, ny = 0, nz = 0;
      for (const t of faces) { nx += faceNormals[t * 3]; ny += faceNormals[t * 3 + 1]; nz += faceNormals[t * 3 + 2]; }
      const nl = Math.hypot(nx, ny, nz) || 1;
      na = [nx / nl, ny / nl, nz / nl];
      nb = na;
    }
    const ua = uvs ? [uvs[a * 2], uvs[a * 2 + 1]] : [0.5, 0.5];
    const ub = uvs ? [uvs[b * 2], uvs[b * 2 + 1]] : [0.5, 0.5];
    result.push({
      length, boundary, angle: maxAngle,
      a: [ax, ay, az], b: [bx, by, bz],
      na, nb, ua, ub,
    });
  }
  return result;
}

/**
 * Load the CC BY 4.0 SU7 geometry and prepare world-space sample records.
 * The returned records are reused when theme palettes are recoloured.
 */
export async function loadSu7Surface(onProgress = () => {}) {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  let gltf;
  if (EMBEDDED?.gltf) {
    onProgress(0.35);
    gltf = await loader.parseAsync(JSON.stringify(EMBEDDED.gltf), '');
    onProgress(1);
  } else {
    gltf = await loader.loadAsync(`${ASSET_ROOT}su7.gltf`, (event) => {
      if (event.total) onProgress(Math.min(1, event.loaded / event.total));
    });
  }
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  // Keep an untouched copy of the published PBR model (original materials,
  // textures, glass and interior).  The proxy mask below replaces materials
  // only on `root`, so this clone remains the authentic source asset used by
  // the "原始模型" display mode.
  const originalRoot = root.clone(true);

  const meshes = [];
  root.traverse((node) => {
    if (!node.isMesh) return;
    node.geometry.computeBoundingBox();
    const box = node.geometry.boundingBox.clone().applyMatrix4(node.matrixWorld);
    node.userData.worldCenter = box.getCenter(new THREE.Vector3());
    meshes.push(node);
  });

  const records = [];
  const normalMatrix = new THREE.Matrix3();

  for (const mesh of meshes) {
    const category = classifyPart(mesh);
    mesh.userData.particlePart = category;
    if (!category) continue;
    const material = mesh.material?.name ?? '';
    const geometry = mesh.geometry;
    const position = geometry.attributes.position;
    const normal = geometry.attributes.normal;
    const uv = geometry.attributes.uv;
    if (!position) continue;
    const index = geometry.index;
    const vertexCount = position.count;
    const triangleCount = (index ? index.count : vertexCount) / 3;
    if (!triangleCount) continue;

    normalMatrix.getNormalMatrix(mesh.matrixWorld);
    const worldPos = new Float32Array(vertexCount * 3);
    const worldNormal = new Float32Array(vertexCount * 3);
    const worldUv = new Float32Array(vertexCount * 2);
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    for (let i = 0; i < vertexCount; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      worldPos[i * 3] = v.x;
      worldPos[i * 3 + 1] = v.y;
      worldPos[i * 3 + 2] = v.z;
      if (normal) {
        n.fromBufferAttribute(normal, i).applyMatrix3(normalMatrix).normalize();
        worldNormal[i * 3] = n.x;
        worldNormal[i * 3 + 1] = n.y;
        worldNormal[i * 3 + 2] = n.z;
      }
      if (uv) {
        worldUv[i * 2] = uv.getX(i);
        worldUv[i * 2 + 1] = uv.getY(i);
      }
    }

    // Triangulated faces are used both for welded edge adjacency and area stats.
    const triangleVertex = new Uint32Array(triangleCount * 3);
    const faceNormals = new Float32Array(triangleCount * 3);
    let area = 0;
    for (let t = 0; t < triangleCount; t++) {
      let ia = index ? index.getX(t * 3) : t * 3;
      let ib = index ? index.getX(t * 3 + 1) : t * 3 + 1;
      let ic = index ? index.getX(t * 3 + 2) : t * 3 + 2;
      triangleVertex[t * 3] = ia;
      triangleVertex[t * 3 + 1] = ib;
      triangleVertex[t * 3 + 2] = ic;
      const ax = worldPos[ia * 3];
      const ay = worldPos[ia * 3 + 1];
      const az = worldPos[ia * 3 + 2];
      const bx = worldPos[ib * 3];
      const by = worldPos[ib * 3 + 1];
      const bz = worldPos[ib * 3 + 2];
      const cx = worldPos[ic * 3];
      const cy = worldPos[ic * 3 + 1];
      const cz = worldPos[ic * 3 + 2];
      const e1x = bx - ax;
      const e1y = by - ay;
      const e1z = bz - az;
      const e2x = cx - ax;
      const e2y = cy - ay;
      const e2z = cz - az;
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      const area2 = Math.hypot(nx, ny, nz);
      const invLength = area2 > 1e-12 ? 1 / area2 : 0;
      faceNormals[t * 3] = nx * invLength;
      faceNormals[t * 3 + 1] = ny * invLength;
      faceNormals[t * 3 + 2] = nz * invLength;
      area += area2 * 0.5;
    }
    if (area <= 1e-9) continue;

    const contourEdges = extractContourEdges(
      category, material, worldPos, normal ? worldNormal : null, uv ? worldUv : null,
      triangleVertex, faceNormals, triangleCount,
    );

    records.push({
      category,
      material: mesh.material?.name ?? '',
      source: `${mesh.parent?.name ?? ''}/${mesh.name}`,
      triangles: triangleCount,
      area,
      vertices: worldPos,
      normals: worldNormalsOrNull(worldNormal, normal),
      uvs: uv ? worldUv : null,
      contourEdges,
    });
  }
  records.sort((a, b) => b.area - a.area);
  onProgress(1);
  return { records, root, originalRoot };
}

function worldNormalsOrNull(buffer, hasNormals) {
  if (!hasNormals) return null;
  // Some exporters leave zero-length normals; detect them up-front.
  for (let i = 0; i < buffer.length; i += 3) {
    if (Math.abs(buffer[i]) + Math.abs(buffer[i + 1]) + Math.abs(buffer[i + 2]) > 0.1) return buffer;
  }
  return null;
}

/** Read an image into CPU memory so wheel UVs can borrow the model's baked colours. */
async function loadTexturePixels(file) {
  const image = new Image();
  image.decoding = 'async';
  image.src = file === 'sm_car_img7.webp' && EMBEDDED?.wheelMap
    ? EMBEDDED.wheelMap
    : new URL(file, ASSET_ROOT).href;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return { width: canvas.width, height: canvas.height, data: context.getImageData(0, 0, canvas.width, canvas.height).data };
}

export async function loadMaterialMaps() {
  try {
    return { wheel: await loadTexturePixels('sm_car_img7.webp') };
  } catch (error) {
    console.warn('Wheel colour map unavailable, using warm-metal fallback.', error);
    return { wheel: null };
  }
}

function sampleTexture(texture, u, v, rng) {
  if (!texture) return [0.78, 0.55, 0.28];
  const x = ((u - Math.floor(u)) * texture.width) | 0;
  const y = ((v - Math.floor(v)) * texture.height) | 0;
  const i = (Math.min(texture.height - 1, Math.max(0, y)) * texture.width + Math.min(texture.width - 1, Math.max(0, x))) * 4;
  const d = texture.data;
  const jitter = 0.94 + rng.next() * 0.12;
  return [(d[i] / 255) * jitter, (d[i + 1] / 255) * jitter, (d[i + 2] / 255) * jitter];
}

function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function scale(rgb, k) {
  return [rgb[0] * k, rgb[1] * k, rgb[2] * k];
}

/** Convert one theme's sRGB hex palettes to linear-light working colours once. */
function resolveThemeArt(theme) {
  const linear = (list) => list.map(hexToLinear);
  const p = theme.parts;
  return {
    wheel: p.wheel,
    parts: {
      paint: { ...p.paint, lin: linear(p.paint.colors), intensity: p.paint.intensity ?? CATALOG.paint.intensity },
      glass: { ...p.glass, lin: linear(p.glass.colors), intensity: p.glass.intensity ?? CATALOG.glass.intensity },
      trim: { ...p.trim, lin: linear(p.trim.colors), intensity: p.trim.intensity ?? CATALOG.trim.intensity },
      plate: { ...p.plate, lin: linear(p.plate.colors), intensity: p.plate.intensity ?? CATALOG.plate.intensity },
      emblem: { ...p.emblem, lin: linear(p.emblem.colors), intensity: p.emblem.intensity ?? CATALOG.emblem.intensity },
      frontLight: {
        housing: [...linear(p.frontLight.housing), ...linear(p.frontLight.lens)],
        lens: linear(p.frontLight.lens),
        reflector: linear(p.frontLight.reflector),
        emitter: linear(p.frontLight.emitter),
      },
      rearLight: {
        emitter: linear(p.rearLight.emitter),
        lens: linear(p.rearLight.lens),
      },
    },
  };
}

function themedWheelColor(wheel, texture, u, v, rng) {
  const raw = sampleTexture(texture, u, v, rng);
  const [r, g, b] = raw;
  const max = Math.max(r, g, b);
  const warm = r - b > 0.12 && r > g * 1.06;
  let s;
  let gain;
  if (max < 0.34) {
    // Rubber/carbon black is lifted into the theme's graphite so tyre
    // silhouettes still read against an almost black stage.
    const lift = Math.min(1, max / 0.34);
    s = [wheel.dark[0] + lift * wheel.darkLift[0], wheel.dark[1] + lift * wheel.darkLift[1], wheel.dark[2] + lift * wheel.darkLift[2]];
    gain = wheel.darkGain;
  } else if (warm) {
    s = wheel.warm;
    gain = wheel.warmGain * (0.86 + Math.min(1, (r + g) * 0.55) * 0.22);
  } else if (max > 0.64) {
    s = wheel.bright;
    gain = wheel.brightGain * (0.9 + max * 0.14);
  } else {
    s = wheel.mid;
    gain = wheel.midGain * (0.78 + max * 0.4);
  }
  const k = gain * (0.86 + rng.next() * 0.28);
  return [srgbToLinear(s[0]) * k, srgbToLinear(s[1]) * k, srgbToLinear(s[2]) * k];
}

function themedParticleColor(record, rng, maps, uv, art) {
  const category = record.category;
  const material = record.material;
  const parts = art.parts;
  const u = rng.next();
  const brightness = 0.84 + rng.next() * 0.32;
  let rgb;
  switch (category) {
    case 'paint': {
      const p = parts.paint;
      rgb = mix(p.lin[0], p.lin[1], u * u);
      if (rng.next() < p.highlightChance) rgb = mix(rgb, p.lin[2], 0.62);
      return scale(rgb, p.intensity * brightness);
    }
    case 'glass': {
      const p = parts.glass;
      rgb = mix(p.lin[0], p.lin[1], u * 0.72);
      if (rng.next() < p.highlightChance) rgb = mix(rgb, p.lin[2], 0.38);
      return scale(rgb, p.intensity * brightness);
    }
    case 'trim': {
      const p = parts.trim;
      rgb = mix(p.lin[0], p.lin[1], u * u);
      return scale(rgb, p.intensity * brightness);
    }
    case 'frontLight': {
      const p = parts.frontLight;
      if (material === 'M_body_smoothblack') {
        rgb = mix(p.housing[0], p.housing[1], u * 0.38);
        return scale(rgb, 0.54 * (0.82 + rng.next() * 0.3));
      }
      if (material === 'Car_window') {
        rgb = mix(p.lens[0], p.lens[1], u);
        return scale(rgb, 0.96 * brightness);
      }
      if (material === 'M_iron') {
        rgb = mix(p.reflector[0], p.reflector[1], u * 0.4);
        return scale(rgb, 1.5 * brightness);
      }
      rgb = mix(p.emitter[0], p.emitter[1], u < 0.2 ? 0.55 : u * 0.1);
      return scale(rgb, CATALOG.frontLight.intensity * brightness);
    }
    case 'rearLight': {
      const p = parts.rearLight;
      if (material === 'Car_window') {
        rgb = mix(p.lens[0], p.lens[1], u * 0.8);
        return scale(rgb, 1.0 * (0.82 + rng.next() * 0.3));
      }
      rgb = mix(p.emitter[0], p.emitter[1], u < 0.16 ? 0.58 : u * 0.12);
      if (rng.next() < 0.16) rgb = mix(rgb, p.emitter[2], 0.58);
      return scale(rgb, CATALOG.rearLight.intensity * brightness);
    }
    case 'wheel':
      return themedWheelColor(art.wheel, maps?.wheel ?? null, uv[0], uv[1], rng);
    case 'plate': {
      const p = parts.plate;
      return scale(p.lin[0], p.intensity * brightness);
    }
    case 'emblem': {
      const p = parts.emblem;
      rgb = mix(p.lin[0], p.lin[1], u < 0.22 ? 0.72 : u * 0.16);
      return scale(rgb, p.intensity * brightness);
    }
    default:
      rgb = parts.paint.lin[2];
  }
  return rgb;
}

/**
 * Scatter luminous beads ONLY along extracted contour edges.
 * Counts are fixed per semantic part, then samples are placed systematically
 * along the concatenated edge length (small organic jitter) so every line is
 * evenly legible while remaining unmistakably made of discrete particles.
 */
export function scatterParticles(records, budget, maps, themeOrId = DEFAULT_THEME, seed = 0x51a7c0de) {
  const theme = typeof themeOrId === 'string' ? getTheme(themeOrId) : (themeOrId ?? getTheme(DEFAULT_THEME));
  const art = resolveThemeArt(theme);
  const rng = new RNG(seed);
  // Colour RNG is independent from geometry/jitter, so theme cross-fades keep
  // every particle exactly where it was on the outline.
  const colorRng = new RNG((seed ^ 0x9e3779b9) >>> 0);
  const positions = new Float32Array(budget * 3);
  const normals = new Float32Array(budget * 3);
  const colors = new Float32Array(budget * 3);
  const sizes = new Float32Array(budget);
  const seeds = new Float32Array(budget);
  const kinds = new Float32Array(budget);
  const counts = Object.fromEntries(Object.keys(CATALOG).map((key) => [key, 0]));
  const configuredTotal = Object.values(CONTOUR_BUDGETS).reduce((sum, value) => sum + value, 0);
  const scale = budget / configuredTotal;
  const normalOut = [0, 0, 0];
  let cursor = 0;

  for (const category of Object.keys(CATALOG)) {
    const cfg = CATALOG[category];
    const kind = cfg.id;
    let sizeMin = cfg.size[0];
    let sizeMax = cfg.size[1];
    let sizePower = kind === KINDS.frontLight || kind === KINDS.rearLight ? 1.2 : 1.55;
    if (category === 'frontLight' && cfg) {
      sizeMin *= 1.08;
      sizeMax *= 1.08;
    }
    // A contour reads as a string of light: slightly larger beads, but still
    // allow per-part character (lamps larger, trim restrained).
    const contourScale = category === 'trim' ? 1.04 : category === 'glass' ? 1.16 : 1.25;
    sizeMin *= contourScale;
    sizeMax *= contourScale;

    const strands = [];
    let totalLength = 0;
    for (const record of records) {
      if (record.category !== category) continue;
      for (const edge of record.contourEdges) {
        if (!edge.length) continue;
        strands.push({ record, edge, start: totalLength });
        totalLength += edge.length;
      }
    }
    const targetCount = Math.round((CONTOUR_BUDGETS[category] ?? 0) * scale);
    if (!strands.length || !targetCount || !totalLength) continue;
    counts[category] += targetCount;
    const phase = rng.next();
    const spacing = totalLength / targetCount;

    for (let s = 0; s < targetCount; s++) {
      // Tiny lengthwise jitter keeps the line hand-dusted rather than ruler
      // tick-marks; the spacing itself is systematic so no accidental clusters.
      let distance = (s + phase) * spacing + (rng.next() - 0.5) * spacing * 0.26;
      if (distance < 0) distance += totalLength;
      if (distance >= totalLength) distance -= totalLength;
      let low = 0;
      let high = strands.length - 1;
      while (low < high) {
        const mid = (low + high + 1) >>> 1;
        if (strands[mid].start <= distance) low = mid;
        else high = mid - 1;
      }
      const { record, edge, start } = strands[low];
      const t = Math.max(0, Math.min(1, (distance - start) / edge.length));
      const { a, b, na, nb, ua, ub } = edge;
      positions[cursor * 3] = a[0] + (b[0] - a[0]) * t;
      positions[cursor * 3 + 1] = a[1] + (b[1] - a[1]) * t;
      positions[cursor * 3 + 2] = a[2] + (b[2] - a[2]) * t;

      const nx = na[0] + (nb[0] - na[0]) * t;
      const ny = na[1] + (nb[1] - na[1]) * t;
      const nz = na[2] + (nb[2] - na[2]) * t;
      normalise(nx, ny, nz, normalOut);
      normals[cursor * 3] = normalOut[0];
      normals[cursor * 3 + 1] = normalOut[1];
      normals[cursor * 3 + 2] = normalOut[2];

      const u = ua[0] + (ub[0] - ua[0]) * t;
      const v = ua[1] + (ub[1] - ua[1]) * t;
      const color = themedParticleColor(record, colorRng, maps, [u, v], art);
      colors[cursor * 3] = color[0];
      colors[cursor * 3 + 1] = color[1];
      colors[cursor * 3 + 2] = color[2];

      sizes[cursor] = sizeMin + (sizeMax - sizeMin) * rng.next() ** sizePower;
      seeds[cursor] = rng.next();
      kinds[cursor] = kind;
      cursor++;
    }
  }

  // If budget was changed by a caller, keep arrays exactly sized to the filled
  // prefix.  The authored 5,860-point budget always fills every slot.
  return {
    positions: cursor === budget ? positions : positions.slice(0, cursor * 3),
    normals: cursor === budget ? normals : normals.slice(0, cursor * 3),
    colors: cursor === budget ? colors : colors.slice(0, cursor * 3),
    sizes: cursor === budget ? sizes : sizes.slice(0, cursor),
    seeds: cursor === budget ? seeds : seeds.slice(0, cursor),
    kinds: cursor === budget ? kinds : kinds.slice(0, cursor),
    counts, count: cursor,
  };
}

/** Total surface area that actually contributes to the exterior sculpture. */
export function summariseRecords(records) {
  const summary = {};
  for (const record of records) {
    summary[record.category] ??= { area: 0, triangles: 0, meshes: 0 };
    summary[record.category].area += record.area;
    summary[record.category].triangles += record.triangles;
    summary[record.category].meshes += 1;
  }
  return summary;
}
