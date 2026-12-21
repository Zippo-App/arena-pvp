// Mette nei .glb del gioco le tessiture in stile morbido (da hero_style.py) senza toccare mesh, scheletro e animazioni.
// Superfici opache: niente metallo, rugosità alta.
// Uso: node hero_apply.mjs EROE.glb colore.png normali.png
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'fs';
const [file, basePng, normPng] = process.argv.slice(2);
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(file);
for (const mat of doc.getRoot().listMaterials()) {
  const b = mat.getBaseColorTexture(), n = mat.getNormalTexture();
  if (b) b.setImage(await sharp(fs.readFileSync(basePng)).webp({ quality: 88 }).toBuffer()).setMimeType('image/webp');
  if (n) n.setImage(await sharp(fs.readFileSync(normPng)).webp({ quality: 85 }).toBuffer()).setMimeType('image/webp');
  mat.setMetallicFactor(0).setRoughnessFactor(0.8).setMetallicRoughnessTexture(null);
}
await io.write(file, doc);
console.log('ok', file, fs.statSync(file).size);
