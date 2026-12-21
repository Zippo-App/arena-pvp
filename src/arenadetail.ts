import * as THREE from 'three';

/**
 * Dettagli nitidi sull'arena: il colore dipinto del modello resta, ma da vicino ci si stende sopra
 * una grana ripetibile di roccia, erba o terra (disegnata in Blender, vedi art/arena).
 * La grana è proiettata dai tre assi del mondo (triplanare), quindi non si stira sulle pareti ripide;
 * sulle pareti il colore dipinto si legge sfocato, così spariscono anche le strisciate verticali del modello.
 */
const uniforms = {
  tLum: { value: null as THREE.Texture | null },
  tNRock: { value: null as THREE.Texture | null },
  tNGrass: { value: null as THREE.Texture | null },
  tNDirt: { value: null as THREE.Texture | null },
};

export async function loadDetailTextures(base: string) {
  const L = new THREE.TextureLoader();
  const load = async (f: string) => {
    const t = await L.loadAsync(base + f);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = THREE.NoColorSpace;
    return t;
  };
  [uniforms.tLum.value, uniforms.tNRock.value, uniforms.tNGrass.value, uniforms.tNDirt.value] =
    await Promise.all(['lum.webp', 'rock-n.webp', 'grass-n.webp', 'dirt-n.webp'].map(load));
}

export function applyArenaDetail(mat: THREE.MeshStandardMaterial) {
  mat.normalMap = null; // la mappa normale del modello è stirata come il colore: la sostituisce la grana
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
        vWNrm = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNrm;
        uniform sampler2D tLum, tNRock, tNGrass, tNDirt;
        vec3 dW, dBw, dMat; float dSteep;
        // normale da mappa tangente, proiettata su un piano del mondo (fusione "whiteout")
        vec3 planeN(sampler2D t, vec2 uv) { return texture2D(t, uv).xyz * 2.0 - 1.0; }`)
      .replace('#include <map_fragment>', `
        dW = normalize(vWNrm) * (gl_FrontFacing ? 1.0 : -1.0);
        dSteep = 1.0 - smoothstep(0.5, 0.82, dW.y);
        dBw = dW * dW; dBw *= dBw; dBw /= dBw.x + dBw.y + dBw.z; // niente pow(0, 4): su alcune schede dà NaN (nero)
        vec4 cSharp = texture2D(map, vMapUv);
        vec4 cBlur = texture2D(map, vMapUv, 3.0);
        vec3 baseC = mix(cSharp.rgb, cBlur.rgb, dSteep * 0.8);
        // che cosa c'è dipinto qui: erba (verde), terra (bruno chiaro) o roccia (grigio)
        vec3 cs = sqrt(cBlur.rgb);
        float gr = smoothstep(0.01, 0.06, cs.g - max(cs.r, cs.b));
        float di = (1.0 - gr) * smoothstep(0.05, 0.14, cs.r - cs.b) * smoothstep(0.3, 0.42, cs.r) * (1.0 - dSteep);
        dMat = vec3(max(0.0, 1.0 - gr - di), gr, di);
        // grana a due scale (2,5 m e 9 m) dai tre assi
        vec3 p1 = vWPos / 2.5, p2 = vWPos / 9.0;
        vec3 l1 = texture2D(tLum, p1.zy).rgb * dBw.x + texture2D(tLum, p1.xz).rgb * dBw.y + texture2D(tLum, p1.xy).rgb * dBw.z;
        vec3 l2 = texture2D(tLum, p2.zy + 0.37).rgb * dBw.x + texture2D(tLum, p2.xz + 0.37).rgb * dBw.y + texture2D(tLum, p2.xy + 0.37).rgb * dBw.z;
        float lum = dot(dMat, l1 + (l2 - 0.5) * 0.55);
        diffuseColor.rgb *= baseC * clamp(lum * 2.0, 0.25, 1.8);`)
      .replace('#include <normal_fragment_maps>', `{
        vec3 pR = vWPos / 2.5;
        vec3 tx = planeN(tNRock, pR.zy), ty = planeN(tNRock, pR.xz), tz = planeN(tNRock, pR.xy);
        tx = vec3(tx.xy + dW.zy, abs(tx.z) * dW.x);
        ty = vec3(ty.xy + dW.xz, abs(ty.z) * dW.y);
        tz = vec3(tz.xy + dW.xy, abs(tz.z) * dW.z);
        vec3 nRock = normalize(tx.zyx * dBw.x + ty.xzy * dBw.y + tz.xyz * dBw.z);
        vec3 tg = planeN(tNGrass, vWPos.xz / 1.6), td = planeN(tNDirt, vWPos.xz / 2.0);
        vec3 tf = (tg * dMat.y + td * dMat.z + vec3(0.0, 0.0, 1e-3)) / (dMat.y + dMat.z + 1e-3); // mai zero: normalize(0) = NaN
        vec3 nFlat = normalize(vec3(tf.x + dW.x, abs(tf.z) * dW.y, tf.y + dW.z));
        vec3 nWd = normalize(mix(nRock, nFlat, (dMat.y + dMat.z) * (1.0 - dSteep)));
        normal = normalize((viewMatrix * vec4(nWd, 0.0)).xyz);
      }`);
  };
  mat.customProgramCacheKey = () => 'arena-detail';
  mat.needsUpdate = true;
}

/** ciuffi d'erba e fiori: ondeggiano un po' col vento */
const wind = { value: 0 };
export function tickArenaDetail(t: number) { wind.value = t; }

export function setupDetails(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.InstancedMesh;
    if (!m.isMesh) return;
    const plant = /Tuft|Flower|Leafy|Fern|Spike/.test(m.name);
    const old = m.material as THREE.MeshStandardMaterial;
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: plant || !!m.geometry.getAttribute('color'),
      roughness: plant ? 0.9 : 0.95,
      metalness: 0,
      side: plant ? THREE.DoubleSide : THREE.FrontSide,
      flatShading: !plant,
    });
    old.dispose();
    if (plant) {
      // luce morbida come un prato: normali verso l'alto
      const nrm = m.geometry.getAttribute('normal') as THREE.BufferAttribute;
      for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uWind = wind;
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nuniform float uWind;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            #ifdef USE_INSTANCING
              vec2 wp = instanceMatrix[3].xz;
            #else
              vec2 wp = vec2(0.0);
            #endif
            float k = max(position.y, 0.0);
            transformed.x += sin(uWind * 1.7 + wp.x * 0.35 + wp.y * 0.2) * 0.12 * k * k;
            transformed.z += sin(uWind * 1.3 + wp.y * 0.3) * 0.08 * k * k;`);
      };
      mat.customProgramCacheKey = () => 'arena-plant';
    }
    m.material = mat;
    m.castShadow = !plant && m.name.startsWith('Pebble');
    m.receiveShadow = true;
    m.frustumCulled = false; // l'instancing copre tutta l'arena
  });
}
