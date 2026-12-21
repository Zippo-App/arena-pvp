// Arena, passo 5: dal .glb esportato da Blender ai file del gioco.
//  - Interior: semplificato poco (resta nitido da vicino); Exterior: semplificato molto (non si vede da dentro).
//    I bordi fra le due parti restano bloccati, così non si aprono fessure.
//  - Dettagli: un modello per tipo, ripetuto con l'instancing della GPU (EXT_mesh_gpu_instancing).
// Uso: node build-arena.mjs arena-blender.glb details-protos.glb details.json OUT_DIR
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshGPUInstancing } from '@gltf-transform/extensions';
import { weld, simplifyPrimitive, meshopt, prune, dedup, textureCompress, getBounds } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
import * as THREE from 'three';
import fs from 'fs';

const [srcArena, srcProtos, srcJson, outDir] = process.argv.slice(2);
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

// ---------- arena ----------
const doc = await io.read(srcArena);
await doc.transform(weld());
console.log(doc.getRoot().listMeshes().map((m) => m.getName() + ':' + m.listPrimitives().length));
const TARGET = { Interior: { ratio: 0.17, error: 0.0004 }, Exterior: { ratio: 0.03, error: 0.004 }, Patches: null, Structures: null };
for (const mesh of doc.getRoot().listMeshes()) {
  const t = TARGET[mesh.getName()];
  if (t === undefined) throw new Error('mesh sconosciuta ' + mesh.getName());
  if (t === null) continue; // prati nuovi e pietre del tempio: già leggeri
  for (const prim of mesh.listPrimitives()) {
    const before = prim.getIndices().getCount() / 3;
    simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: t.ratio, error: t.error, lockBorder: true });
    console.log(mesh.getName(), Math.round(before), '->', prim.getIndices().getCount() / 3, 'triangoli');
  }
}
// materiale separato per le montagne lontane (nel gioco non riceve i dettagli)
const ext = doc.getRoot().listMeshes().find((m) => m.getName() === 'Exterior');
const nearMat = ext.listPrimitives()[0].getMaterial();
nearMat.setName('ArenaNear');
const farMat = nearMat.clone().setName('ArenaFar');
for (const p of ext.listPrimitives()) p.setMaterial(farMat);
for (const n of doc.getRoot().listNodes()) n.setName(n.getMesh()?.getName() ?? n.getName());
// texture: colore 4096 (serve nitido), normali e rugosità 2048
await doc.transform(
  textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 88, slots: /baseColor/ }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 85, resize: [2048, 2048], slots: /normal|metallicRoughness/ }),
  prune(), dedup(),
  meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
);
if (!process.env.SKIP_ARENA) await io.write(`${outDir}/arena.glb`, doc);
console.log('arena', getBounds(doc.getRoot().listScenes()[0]));

// ---------- dettagli ----------
const det = await io.read(srcProtos);
const data = JSON.parse(fs.readFileSync(srcJson, 'utf8'));
const inst = det.createExtension(EXTMeshGPUInstancing).setRequired(true);
const buf = det.getRoot().listBuffers()[0];
const scene = det.getRoot().listScenes()[0];
const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), qy = new THREE.Quaternion(), n = new THREE.Vector3();
let total = 0;
for (const node of [...scene.listChildren()]) {
  const d = data[node.getName()];
  scene.removeChild(node);
  if (!d) continue;
  const count = d.yaw.length; total += count;
  const T = new Float32Array(count * 3), R = new Float32Array(count * 4), S = new Float32Array(count * 3), C = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    T.set(d.pos.slice(i * 3, i * 3 + 3), i * 3);
    n.fromArray(d.up, i * 3).normalize();
    q.setFromUnitVectors(up, n).multiply(qy.setFromAxisAngle(up, d.yaw[i]));
    R.set([q.x, q.y, q.z, q.w], i * 4);
    S.fill(d.scale[i], i * 3, i * 3 + 3);
    C.set(d.color.slice(i * 3, i * 3 + 3), i * 3);
  }
  const acc = (type, arr) => det.createAccessor().setType(type).setArray(arr).setBuffer(buf);
  const batch = inst.createInstancedMesh()
    .setAttribute('TRANSLATION', acc('VEC3', T)).setAttribute('ROTATION', acc('VEC4', R))
    .setAttribute('SCALE', acc('VEC3', S)).setAttribute('_COLOR_0', acc('VEC3', C));
  scene.addChild(det.createNode(node.getName()).setMesh(node.getMesh()).setExtension('EXT_mesh_gpu_instancing', batch));
  console.log(node.getName(), count);
}
await det.transform(prune());
await io.write(`${outDir}/arena-details.glb`, det);
console.log('dettagli', total);
