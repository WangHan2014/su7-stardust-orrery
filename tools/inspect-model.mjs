/**
 * Research-only geometry inspector. Requires the local Vite server on :5177.
 * Loads geometry without textures, prints part bounds, triangle counts and areas.
 */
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
  globalThis.ProgressEvent = class ProgressEvent {
    constructor(type, init = {}) { this.type = type; Object.assign(this, init); }
  };
}

const source = JSON.parse(fs.readFileSync(path.join(project, 'public/models/su7/su7.gltf'), 'utf8'));
// Geometry only: strip texture references so Node does not need an image decoder.
source.images = [];
source.textures = [];
source.samplers = [];
for (const material of source.materials) {
  delete material.occlusionTexture;
  delete material.normalTexture;
  delete material.emissiveTexture;
  if (material.pbrMetallicRoughness) {
    delete material.pbrMetallicRoughness.baseColorTexture;
    delete material.pbrMetallicRoughness.metallicRoughnessTexture;
  }
}

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const gltf = await loader.parseAsync(JSON.stringify(source), 'http://127.0.0.1:5177/models/su7/');
const root = gltf.scene;
root.updateMatrixWorld(true);

const color = (hex) => '#' + new THREE.Color(hex).getHexString();
let totalArea = 0;
let totalTriangles = 0;
const overall = new THREE.Box3();
const rows = [];
const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const e1 = new THREE.Vector3();
const e2 = new THREE.Vector3();
const cross = new THREE.Vector3();

const meshes = [];
root.traverse((node) => { if (node.isMesh) meshes.push(node); });

for (const mesh of meshes) {
  const geometry = mesh.geometry;
  const pos = geometry.attributes.position;
  const index = geometry.index;
  const materialName = Array.isArray(mesh.material) ? mesh.material.map((m) => m.name).join(',') : mesh.material?.name;
  const triangles = (index ? index.count : pos.count) / 3;
  const box = new THREE.Box3();
  let area = 0;
  for (let i = 0; i < pos.count; i++) {
    v[0].fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    box.expandByPoint(v[0]);
  }
  const triCount = index ? index.count / 3 : pos.count / 3;
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = index ? index.getX(t * 3 + k) : t * 3 + k;
      v[k].fromBufferAttribute(pos, vi).applyMatrix4(mesh.matrixWorld);
    }
    e1.subVectors(v[1], v[0]);
    e2.subVectors(v[2], v[0]);
    area += cross.crossVectors(e1, e2).length() * 0.5;
  }
  overall.union(box);
  totalArea += area;
  totalTriangles += triangles;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  rows.push({
    node: mesh.name,
    parent: mesh.parent?.name,
    material: materialName,
    triangles: Math.round(triangles),
    area: area.toFixed(4),
    center: center.toArray().map((x) => x.toFixed(2)).join(','),
    size: size.toArray().map((x) => x.toFixed(2)).join(','),
    color: mesh.material?.color ? color(mesh.material.color) : '?',
  });
}

rows.sort((a, b) => Number(b.area) - Number(a.area));
console.log('node'.padEnd(18), 'mat'.padEnd(22), 'tris'.padStart(8), 'area'.padStart(9), 'center', 'size');
for (const r of rows) {
  console.log(
    `${(r.parent ? r.parent + '/' + r.node : r.node).padEnd(43)} ${String(r.material).padEnd(22)} ${String(r.triangles).padStart(8)} ${r.area.padStart(9)}  [${r.center}] [${r.size}] ${r.color}`,
  );
}
const s = overall.getSize(new THREE.Vector3());
console.log(`\nTOTAL meshes=${rows.length} triangles=${totalTriangles} area=${totalArea.toFixed(3)} m2`);
console.log(`BOUNDS min=${overall.min.toArray().map((x) => x.toFixed(3))} max=${overall.max.toArray().map((x) => x.toFixed(3))} size=${s.toArray().map((x) => x.toFixed(3))}`);
