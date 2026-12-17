/**
 * Package the production build into ONE self-contained, interactive HTML.
 *
 * - inlines the hashed Vite JS and CSS
 * - embeds the complete original glTF/PBR asset (buffer + all nine textures)
 *   so BOTH the contour particle sampler and the 「展台模型」 can run offline
 * - no external scripts, styles, audio or asset fetches: works by double-click
 *   from file:// and offline.
 *
 * Usage: node tools/build-standalone.mjs [output.html]
 * Default output: <repo>/SU7星尘环影.html
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const project = path.dirname(here);
const dist = path.join(project, 'dist');
const output = path.resolve(process.argv[2] || path.join(project, 'SU7星尘环影.html'));

const modelDir = path.join(project, 'public/models/su7');
const src = JSON.parse(fs.readFileSync(path.join(modelDir, 'su7.gltf'), 'utf8'));

// Keep every material, map and UV channel of the published asset untouched:
// the "原始模型" mode renders this original PBR glTF, while the particle stage
// reads the very same hierarchy for surface sampling.
const bin = fs.readFileSync(path.join(modelDir, src.buffers[0].uri));
src.buffers[0].uri = `data:application/octet-stream;base64,${bin.toString('base64')}`;
for (const image of src.images) {
  const mime = image.mimeType || (image.uri.endsWith('.webp') ? 'image/webp' : 'image/png');
  image.mimeType = mime;
  image.uri = `data:${mime};base64,${fs.readFileSync(path.join(modelDir, image.uri)).toString('base64')}`;
}
const wheelSource = fs.readFileSync(path.join(modelDir, 'sm_car_img7.webp'));
const wheelData = `data:image/webp;base64,${wheelSource.toString('base64')}`;
const embedded = JSON.stringify({ gltf: src, wheelMap: wheelData }).replace(/</g, '\\u003c');

let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');

const cssMatch = html.match(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"[^>]*>/i);
if (!cssMatch) throw new Error('Stylesheet link not found in dist/index.html — run vite build first.');
const cssText = fs.readFileSync(path.join(dist, cssMatch[1]), 'utf8');
html = html.replace(cssMatch[0], () => `<style>\n${cssText}\n</style>`);

const jsMatch = html.match(/<script[^>]*type="module"[^>]*src="([^"]+)"[^>]*><\/script>/i);
if (!jsMatch) throw new Error('Module script not found in dist/index.html — run vite build first.');
let jsText = fs.readFileSync(path.join(dist, jsMatch[1]), 'utf8');
jsText = jsText.replace(/<\/script/gi, '<\\/script');
const banner = `
/* ==========================================================================
   SU7 · 星尘环影 / STARDUST ORRERY — single-file interactive edition
   Inline module + complete original PBR glTF textures. Works offline/file://.
   Model attribution: "SU7" by s1657270997 (CC BY 4.0), via alphardex/su7-replica.
   See public/models/su7/NOTICE.md. Fan-made prototype, not affiliated with Xiaomi.
   ========================================================================== */
`;
const payload = `<script>\nwindow.__SU7_EMBEDDED__=${embedded};\n</script>\n<script type="module">\n${banner}\n${jsText}\n</script>`;
html = html.replace(jsMatch[0], () => payload);
html = html.replace(/<link[^>]+rel="modulepreload"[^>]*>\s*/gi, '');
html = html.replace('</head>', `<!-- SU7 Stardust Orrery | Model "SU7" by s1657270997, CC BY 4.0, modified via alphardex/su7-replica. Fan-made, not affiliated with Xiaomi. -->\n</head>`);

fs.writeFileSync(output, html, 'utf8');
const size = fs.statSync(output).size;
console.log(`Standalone: ${output}`);
console.log(`Size: ${(size / 1048576).toFixed(2)} MiB (${size.toLocaleString('en-US')} bytes)`);
console.log('External script/link references:', (html.match(/<(?:script[^>]+src|link[^>]+href)="(?!data:)/gi) || []).length);
