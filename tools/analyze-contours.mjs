/** Research-only: inspect crease / boundary edges on the public SU7 geometry. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.dirname(here);
globalThis.self = globalThis;
if (typeof globalThis.ProgressEvent === 'undefined') {
  globalThis.ProgressEvent = class ProgressEvent { constructor(type, init = {}) { this.type = type; Object.assign(this, init); } };
}
const modelDir = path.join(project, 'public/models/su7');
const source = JSON.parse(fs.readFileSync(path.join(modelDir, 'su7.gltf'), 'utf8'));
source.images = []; source.textures = []; source.samplers = [];
for (const material of source.materials) {
  delete material.occlusionTexture; delete material.normalTexture; delete material.emissiveTexture;
  if (material.pbrMetallicRoughness) { delete material.pbrMetallicRoughness.baseColorTexture; delete material.pbrMetallicRoughness.metallicRoughnessTexture; }
}
source.buffers[0].uri = `data:application/octet-stream;base64,${fs.readFileSync(path.join(modelDir, source.buffers[0].uri)).toString('base64')}`;
const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
const gltf = await loader.parseAsync(JSON.stringify(source), '');
const root = gltf.scene; root.updateMatrixWorld(true);

function classifyPart(mesh) {
  const parent = mesh.parent?.name ?? '';
  const nodeName = parent && parent !== 'Sketchfab_model001' && parent !== 'Scene' ? parent : mesh.name;
  const material = mesh.material?.name ?? '';
  if (nodeName === 'DiPan' || nodeName.startsWith('interior')) return null;
  if (nodeName.startsWith('Light') || material === 'Car_ight') return (mesh.userData.wx > 0 ? 'frontLight' : 'rearLight');
  if (nodeName === 'Glass') return 'glass';
  if (material === 'M_wheel') return 'wheel';
  if (material === 'Car_body') return 'paint';
  if (material === 'M_body_smoothblack' || material === 'M_body_frostedblack') return 'trim';
  if (material === 'M_logo' || material === 'M_iron') return 'emblem';
  if (material.startsWith('M_ChePai')) return 'plate';
  return 'trim';
}
const thresholds = [18, 25, 35, 45, 55, 65, 75, 85];
const overall = { tris: 0, edges: 0, boundary: 0, lengths: Object.fromEntries(thresholds.map((a) => [a, 0])), boundaryLength: 0 };
const byCat = {};
const meshRows = [];
const q = 1e-4;
const keyOf = (x, y, z) => `${Math.round(x / q)},${Math.round(y / q)},${Math.round(z / q)}`;

root.traverse((mesh) => {
  if (!mesh.isMesh) return;
  const box = new THREE.Box3().setFromObject(mesh);
  mesh.userData.wx = (box.min.x + box.max.x) / 2;
  const category = classifyPart(mesh);
  if (!category) return;
  const geometry = mesh.geometry; const pos = geometry.attributes.position; const idx = geometry.index;
  const triCount = Math.floor((idx ? idx.count : pos.count) / 3);
  const P = new Float32Array(pos.count * 3); const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; }
  const tris = [];
  for (let t = 0; t < triCount; t++) {
    const ia = idx ? idx.getX(t * 3) : t * 3, ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    const ax = P[ia * 3], ay = P[ia * 3 + 1], az = P[ia * 3 + 2], bx = P[ib * 3], by = P[ib * 3 + 1], bz = P[ib * 3 + 2], cx = P[ic * 3], cy = P[ic * 3 + 1], cz = P[ic * 3 + 2];
    const e1x = bx - ax, e1y = by - ay, e1z = bz - az, e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x; const nl = Math.hypot(nx, ny, nz) || 1;
    if (nl < 1e-10) continue; nx /= nl; ny /= nl; nz /= nl;
    tris.push({ n: [nx, ny, nz], area: nl / 2, vs: [ia, ib, ic] });
  }
  const edges = new Map();
  for (const tri of tris) {
    const keys = tri.vs.map((i) => keyOf(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]));
    for (let k = 0; k < 3; k++) {
      const i = tri.vs[k], j = tri.vs[(k + 1) % 3]; const ka = keys[k], kb = keys[(k + 1) % 3];
      const ekey = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      let e = edges.get(ekey);
      if (!e) { e = { a: i, b: j, faces: [] }; edges.set(ekey, e); }
      e.faces.push(tri.n);
    }
  }
  const row = { name: `${mesh.parent?.name ?? ''}/${mesh.name}`, mat: mesh.material?.name, cat: category, tris: tris.length, verts: pos.count, edges: edges.size, boundary: 0, boundaryLen: 0, len: Object.fromEntries(thresholds.map((a) => [a, 0])), count: Object.fromEntries(thresholds.map((a) => [a, 0])) };
  for (const e of edges.values()) {
    const ax = P[e.a * 3], ay = P[e.a * 3 + 1], az = P[e.a * 3 + 2], bx = P[e.b * 3], by = P[e.b * 3 + 1], bz = P[e.b * 3 + 2];
    const len = Math.hypot(bx - ax, by - ay, bz - az); if (len < 1e-6) continue;
    if (e.faces.length === 1) { row.boundary++; row.boundaryLen += len; continue; }
    // accumulate max dihedral across adjacent faces (usually exactly 2)
    let maxAng = 0;
    for (let i = 0; i < e.faces.length; i++) for (let j = i + 1; j < e.faces.length; j++) {
      const a = e.faces[i], b = e.faces[j]; const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
      const ang = Math.acos(dot) * 180 / Math.PI; if (ang > maxAng) maxAng = ang;
    }
    for (const a of thresholds) if (maxAng >= a) { row.len[a] += len; row.count[a] += 1; }
  }
  let c = byCat[category]; if (!c) c = byCat[category] = { meshes: 0, tris: 0, edges: 0, boundary: 0, boundaryLen: 0, len: Object.fromEntries(thresholds.map((a) => [a, 0])), count: Object.fromEntries(thresholds.map((a) => [a, 0])) };
  c.meshes++; c.tris += row.tris; c.edges += row.edges; c.boundary += row.boundary; c.boundaryLen += row.boundaryLen;
  for (const a of thresholds) { c.len[a] += row.len[a]; c.count[a] += row.count[a]; }
  overall.tris += row.tris; overall.edges += row.edges; overall.boundary += row.boundary; overall.boundaryLength += row.boundaryLen;
  for (const a of thresholds) overall.lengths[a] += row.len[a];
  meshRows.push(row);
});
console.log('--- by category ---');
for (const [k, c] of Object.entries(byCat)) console.log(k.padEnd(11), `meshes=${c.meshes} tris=${c.tris} edges=${c.edges} boundary=${c.boundary} bLen=${c.boundaryLen.toFixed(1)}`, 'creaseLen@' + thresholds.join('/') + '=' + thresholds.map((a) => c.len[a].toFixed(1)).join('/'));
console.log('--- overall ---', overall);
console.log('--- largest meshes by triangle count ---');
for (const r of [...meshRows].sort((a, b) => b.tris - a.tris).slice(0, 28)) console.log(r.cat.padEnd(10), r.mat.padEnd(22), String(r.tris).padStart(6), `boundary=${r.boundary} bLen=${r.boundaryLen.toFixed(1)}`, `crease18=${r.count[18]}/${r.len[18].toFixed(1)}`, r.name);
