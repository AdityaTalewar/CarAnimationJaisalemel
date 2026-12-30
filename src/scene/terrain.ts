import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';

export const PLAYABLE_SIZE = 220; // m, deformable core
export const PLAYABLE_HALF = PLAYABLE_SIZE / 2;
export const OUTER_SIZE = 920; // m, vast horizon desert
const DEFORM_RES = 256; // RGBA DataTexture for tire ruts, berms, AO, tread
const MESH_SEGMENTS = 128; // Live deformable vertex grid

// Smooth deterministic 2D noise helpers for dune math
function hash(x: number, y: number): number {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return h - Math.floor(h);
}

function noise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

// Sharp asymmetric ridge wave for wind-carved Sam Sand Dunes
function duneWave(t: number): number {
  const s = Math.sin(t);
  const crest = 1.0 - Math.abs(Math.sin(t * 0.5 + 0.35));
  return s * 0.55 + Math.pow(crest, 1.35) * 0.72;
}

// Playa mudflat mask (0 = soft golden dune sand, 1 = damp compacted clay basin)
export function getPlayaFactor(x: number, z: number): number {
  // Two natural interdune basins for mud/splash physics
  const d1 = Math.hypot((x - 32) / 28, (z - 22) / 18);
  const d2 = Math.hypot((x + 48) / 24, (z + 36) / 22);
  const m1 = 1 - THREE.MathUtils.smoothstep(d1, 0.45, 1.05);
  const m2 = 1 - THREE.MathUtils.smoothstep(d2, 0.45, 1.05);
  return Math.max(m1, m2);
}

// Pure mathematical desert heightfield (used by physics, meshes, and props)
export function baseHeightAt(x: number, z: number): number {
  const playa = getPlayaFactor(x, z);

  // Sweeping Jaisalmer barchan/transverse dunes aligned to desert wind
  const u1 = x * 0.032 + z * 0.018;
  const v1 = -x * 0.012 + z * 0.026;
  const warp = (noise2(x * 0.018 + 3.1, z * 0.018 - 1.7) - 0.5) * 2.2;

  const primary = duneWave(u1 + warp * 0.85) * 5.2;
  const secondary = duneWave(v1 * 1.15 - warp * 0.65 + 1.4) * 2.6;
  const roll = (noise2(x * 0.052, z * 0.052) - 0.5) * 1.35;
  const micro = (noise2(x * 0.16, z * 0.16) - 0.5) * 0.22;

  // Natural starting valley around origin (0, 0) so spawn is heroic & framed
  const centerDist = Math.hypot(x, z);
  const spawnFlatten = THREE.MathUtils.smoothstep(centerDist, 8, 36);

  // Outer perimeter rises gently into majestic horizon dunes (natural amphitheater)
  const rimDist = Math.max(0, Math.hypot(x, z) - 96);
  const rimRise = Math.pow(Math.min(rimDist / 160, 1.8), 1.6) * 24.0;
  const rimRidge =
    (noise2(x * 0.012 + 11.4, z * 0.012 + 5.7) * 0.8 + 0.4) *
    THREE.MathUtils.smoothstep(rimDist, 0, 120) *
    14.0;

  let h = (primary + secondary + roll) * (0.28 + 0.72 * spawnFlatten) + micro;

  // Flatten slightly inside playa mudflats
  h = THREE.MathUtils.lerp(h, -1.6 + micro * 0.25, playa * 0.88);
  return h + rimRise + rimRidge;
}

export interface DesertTerrainSystem {
  group: THREE.Group;
  groundHeightAt: (x: number, z: number) => number;
  groundNormalAt: (x: number, z: number, out: THREE.Vector3) => THREE.Vector3;
  isPlayaAt: (x: number, z: number) => boolean;
  stampTireTrack: (
    x: number,
    z: number,
    headingX: number,
    headingZ: number,
    width: number,
    pressure: number,
    slip: number,
    sandSoftness: number,
  ) => void;
  updateSunUniforms: (sunDir: THREE.Vector3, sunColor: THREE.Color) => void;
  updateLanternGlow: (intensity: number) => void;
  resetDeformation: () => void;
  flushDeformation: () => void;
  dispose: () => void;
}

export function createDesertTerrain(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): DesertTerrainSystem {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  // --- Deformation Buffer ---
  // R = rut depth (0..255 -> 0..0.48m down)
  // G = pushed sand berm height (0..255 -> 0..0.28m up)
  // B = compacted dark sand / AO mask (0..255)
  // A = chevron tread stamp strength (0..255)
  const deformData = new Uint8Array(DEFORM_RES * DEFORM_RES * 4);
  const deformTex = new THREE.DataTexture(
    deformData,
    DEFORM_RES,
    DEFORM_RES,
    THREE.RGBAFormat,
  );
  deformTex.minFilter = THREE.LinearFilter;
  deformTex.magFilter = THREE.LinearFilter;
  deformTex.wrapS = THREE.ClampToEdgeWrapping;
  deformTex.wrapT = THREE.ClampToEdgeWrapping;
  deformTex.needsUpdate = true;
  disposables.push(deformTex);

  // Track dirty rect to only upload changed mesh vertices
  let deformDirty = false;
  let dirtyMinI = MESH_SEGMENTS;
  let dirtyMaxI = 0;
  let dirtyMinJ = MESH_SEGMENTS;
  let dirtyMaxJ = 0;

  // Store baseline heights of playable grid vertices for instant fast updates
  const vertsPerSide = MESH_SEGMENTS + 1;
  const baseHeights = new Float32Array(vertsPerSide * vertsPerSide);

  const sampleDeformDelta = (worldX: number, worldZ: number): number => {
    const u = (worldX + PLAYABLE_HALF) / PLAYABLE_SIZE;
    const v = (worldZ + PLAYABLE_HALF) / PLAYABLE_SIZE;
    if (u <= 0 || u >= 1 || v <= 0 || v >= 1) return 0;
    const px = Math.min(DEFORM_RES - 1, Math.max(0, Math.floor(u * DEFORM_RES)));
    const py = Math.min(DEFORM_RES - 1, Math.max(0, Math.floor(v * DEFORM_RES)));
    const idx = (py * DEFORM_RES + px) * 4;
    const rut = (deformData[idx] / 255) * 0.44;
    const berm = (deformData[idx + 1] / 255) * 0.24;
    return berm - rut;
  };

  const groundHeightAt = (x: number, z: number): number => {
    return baseHeightAt(x, z) + sampleDeformDelta(x, z);
  };

  const groundNormalAt = (
    x: number,
    z: number,
    out: THREE.Vector3,
  ): THREE.Vector3 => {
    const e = 0.55;
    const hL = groundHeightAt(x - e, z);
    const hR = groundHeightAt(x + e, z);
    const hD = groundHeightAt(x, z - e);
    const hU = groundHeightAt(x, z + e);
    out.set(hL - hR, 2 * e, hD - hU).normalize();
    return out;
  };

  // --- Shared Shader Uniforms for sun sparkle + deformation ---
  const shaderUniforms = {
    uDeformMap: { value: deformTex },
    uPlayableHalf: { value: PLAYABLE_HALF },
    uSunDir: { value: new THREE.Vector3(-0.7, 0.22, -0.65).normalize() },
    uSunColor: { value: new THREE.Color('#ffb55a') },
  };

  // --- 1. Playable Deformable Dune Mesh ---
  const playableGeo = new THREE.PlaneGeometry(
    PLAYABLE_SIZE,
    PLAYABLE_SIZE,
    MESH_SEGMENTS,
    MESH_SEGMENTS,
  );
  playableGeo.rotateX(-Math.PI / 2);

  const posAttr = playableGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const uv2 = new Float32Array(posAttr.count * 2);

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const h = baseHeightAt(vx, vz);
    posAttr.setY(i, h);
    baseHeights[i] = h;

    // World-scaled repeating UVs for razor-sharp close-up ripples
    const uvAttr = playableGeo.attributes.uv as THREE.BufferAttribute;
    uvAttr.setXY(i, (vx + PLAYABLE_HALF) * 0.14, (vz + PLAYABLE_HALF) * 0.14);
    uv2[i * 2] = (vx + PLAYABLE_HALF) / PLAYABLE_SIZE;
    uv2[i * 2 + 1] = (vz + PLAYABLE_HALF) / PLAYABLE_SIZE;

    // Vertex color subtly encodes playa mudflat & crest warmth
    const playa = getPlayaFactor(vx, vz);
    const crest = THREE.MathUtils.clamp((h + 2) / 9, 0, 1);
    const r = THREE.MathUtils.lerp(0.95 + crest * 0.08, 0.56, playa);
    const g = THREE.MathUtils.lerp(0.92 + crest * 0.06, 0.45, playa);
    const b = THREE.MathUtils.lerp(0.86 + crest * 0.04, 0.34, playa);
    colors[i * 3] = r;
    colors[i * 3 + 1] = g;
    colors[i * 3 + 2] = b;
  }

  playableGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  playableGeo.setAttribute('uv2', new THREE.BufferAttribute(uv2, 2));
  playableGeo.computeVertexNormals();
  disposables.push(playableGeo);

  const sandMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    map: textures.sandAlbedo,
    normalMap: textures.sandNormal,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: textures.sandRoughness,
    roughness: 0.92,
    metalness: 0.02,
    aoMap: textures.sandAO,
    aoMapIntensity: 0.65,
    envMapIntensity: 0.68,
  });

  sandMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDeformMap = shaderUniforms.uDeformMap;
    shader.uniforms.uPlayableHalf = shaderUniforms.uPlayableHalf;
    shader.uniforms.uSunDir = shaderUniforms.uSunDir;
    shader.uniforms.uSunColor = shaderUniforms.uSunColor;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vDesertWorldPos;
         varying vec2 vDeformUv;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 dWp = modelMatrix * vec4(transformed, 1.0);
         vDesertWorldPos = dWp.xyz;
         vDeformUv = (dWp.xz + ${PLAYABLE_HALF.toFixed(1)}) / ${PLAYABLE_SIZE.toFixed(1)};`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uDeformMap;
         uniform vec3 uSunDir;
         uniform vec3 uSunColor;
         varying vec3 vDesertWorldPos;
         varying vec2 vDeformUv;

         float desertHash(vec2 p) {
           return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
         }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         vec4 dData = vec4(0.0);
         if (vDeformUv.x > 0.002 && vDeformUv.x < 0.998 && vDeformUv.y > 0.002 && vDeformUv.y < 0.998) {
           dData = texture2D(uDeformMap, vDeformUv);
         }
         float dRut = dData.r;
         float dBerm = dData.g;
         float dCompact = dData.b;
         float dTread = dData.a;
         // Freshly churned sand inside tire ruts is deeper, richer golden-brown with crisp AO
         vec3 churnedColor = diffuseColor.rgb * vec3(0.56, 0.49, 0.42);
         diffuseColor.rgb = mix(diffuseColor.rgb, churnedColor, clamp(dCompact * 0.85 + dTread * 0.35, 0.0, 0.88));
         // Displaced edge berms catch slightly lighter powdery sand
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.12, clamp(dBerm * 0.55, 0.0, 0.45));
         // Darken crisp chevron tread grooves inside tire tracks
         diffuseColor.rgb *= (1.0 - dTread * 0.24 * dRut);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         if (vDeformUv.x > 0.004 && vDeformUv.x < 0.996 && vDeformUv.y > 0.004 && vDeformUv.y < 0.996) {
           float texel = 1.0 / ${DEFORM_RES.toFixed(1)};
           vec4 dL = texture2D(uDeformMap, vDeformUv - vec2(texel, 0.0));
           vec4 dR = texture2D(uDeformMap, vDeformUv + vec2(texel, 0.0));
           vec4 dD = texture2D(uDeformMap, vDeformUv - vec2(0.0, texel));
           vec4 dU = texture2D(uDeformMap, vDeformUv + vec2(0.0, texel));
           float hL = dL.g * 0.55 - dL.r * 1.0 - dL.a * 0.28;
           float hR = dR.g * 0.55 - dR.r * 1.0 - dR.a * 0.28;
           float hD = dD.g * 0.55 - dD.r * 1.0 - dD.a * 0.28;
           float hU = dU.g * 0.55 - dU.r * 1.0 - dU.a * 0.28;
           // Perturb normal in view space via world derivatives
           vec3 dGrad = vec3((hL - hR) * 1.9, 0.0, (hD - hU) * 1.9);
           vec3 vGrad = mat3(viewMatrix) * dGrad;
           normal = normalize(normal + vGrad * 0.38);
         }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
         // Compacted tire tracks & damp playa clay show subtle sheen under evening sun
         roughnessFactor = mix(roughnessFactor, 0.54, clamp(dCompact * 0.45, 0.0, 0.42));`,
      )
      .replace(
        '#include <dithering_fragment>',
        `// Micro quartz sand glint sparkling toward the low Jaisalmer sun
         vec3 vToCam = normalize(cameraPosition - vDesertWorldPos);
         vec3 halfVec = normalize(uSunDir + vToCam);
         float sunFacing = pow(max(0.0, dot(vec3(0.0, 1.0, 0.0), halfVec)), 5.0);
         float sparkleCell = desertHash(floor(vDesertWorldPos.xz * 26.0));
         float sparkle = smoothstep(0.985, 1.0, sparkleCell) * sunFacing;
         float nearFade = 1.0 - smoothstep(18.0, 88.0, length(cameraPosition - vDesertWorldPos));
         gl_FragColor.rgb += uSunColor * sparkle * nearFade * 0.55;
         #include <dithering_fragment>`,
      );
  };
  disposables.push(sandMat);

  const playableMesh = new THREE.Mesh(playableGeo, sandMat);
  playableMesh.receiveShadow = true;
  playableMesh.castShadow = !isSoftwareGl;
  group.add(playableMesh);

  // --- 2. Expansive Outer Horizon Desert Skirt ---
  const outerGeo = new THREE.PlaneGeometry(OUTER_SIZE, OUTER_SIZE, 96, 96);
  outerGeo.rotateX(-Math.PI / 2);
  const oPos = outerGeo.attributes.position as THREE.BufferAttribute;
  const oUv = outerGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < oPos.count; i++) {
    const ox = oPos.getX(i);
    const oz = oPos.getZ(i);
    let h = baseHeightAt(ox, oz);
    // Drop slightly inside the playable box so it never z-fights with deformable core
    if (Math.abs(ox) < PLAYABLE_HALF - 4 && Math.abs(oz) < PLAYABLE_HALF - 4) {
      h -= 2.2;
    } else if (Math.abs(ox) < PLAYABLE_HALF + 8 && Math.abs(oz) < PLAYABLE_HALF + 8) {
      const edgeT = Math.max(
        Math.abs(ox) - (PLAYABLE_HALF - 4),
        Math.abs(oz) - (PLAYABLE_HALF - 4),
      ) / 12;
      h -= (1 - THREE.MathUtils.clamp(edgeT, 0, 1)) * 0.45;
    }
    oPos.setY(i, h);
    oUv.setXY(i, ox * 0.08, oz * 0.08);
  }
  outerGeo.computeVertexNormals();
  disposables.push(outerGeo);

  const outerMat = new THREE.MeshStandardMaterial({
    color: 0xdca468,
    map: textures.sandAlbedo,
    normalMap: textures.sandNormal,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.94,
    metalness: 0.01,
    envMapIntensity: 0.55,
  });
  disposables.push(outerMat);
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  outerMesh.receiveShadow = true;
  group.add(outerMesh);

  // --- 3. Distant Jaisalmer Sonar Quila (Golden Fort) Horizon Landmark ---
  const fortGroup = new THREE.Group();
  const fortMat = new THREE.MeshStandardMaterial({
    color: 0xc89352,
    map: textures.fortTexture,
    roughness: 0.86,
    metalness: 0.05,
  });
  const fortDarkMat = new THREE.MeshStandardMaterial({
    color: 0x6b4726,
    roughness: 0.9,
  });
  const fortGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffd288,
    emissive: 0xff9f38,
    emissiveIntensity: 1.8,
    roughness: 0.25,
  });
  disposables.push(fortMat, fortDarkMat, fortGlowMat);

  // Raised golden sandstone plateau
  const hillGeo = new THREE.CylinderGeometry(52, 92, 34, 18);
  const hillMesh = new THREE.Mesh(hillGeo, fortMat);
  hillMesh.position.y = 14;
  fortGroup.add(hillMesh);
  disposables.push(hillGeo);

  // Rampart curtain wall
  const wallGeo = new THREE.BoxGeometry(68, 12, 18);
  const wallMesh = new THREE.Mesh(wallGeo, fortMat);
  wallMesh.position.y = 33;
  fortGroup.add(wallMesh);
  disposables.push(wallGeo);

  // Iconic rounded bastions along the Jaisalmer Fort silhouette
  const bastionGeo = new THREE.CylinderGeometry(5.5, 6.8, 16, 12);
  const domeGeo = new THREE.SphereGeometry(4.2, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const spireGeo = new THREE.ConeGeometry(0.9, 5, 6);
  const windowGeo = new THREE.BoxGeometry(1.4, 2.2, 0.6);
  disposables.push(bastionGeo, domeGeo, spireGeo, windowGeo);

  const bastionXs = [-29, -15, 0, 15, 29];
  bastionXs.forEach((bx, idx) => {
    const hBonus = idx === 2 ? 9 : idx === 1 || idx === 3 ? 4 : 0;
    const bastion = new THREE.Mesh(bastionGeo, fortMat);
    bastion.position.set(bx, 35 + hBonus * 0.5, 7);
    bastion.scale.y = 1 + hBonus / 16;
    fortGroup.add(bastion);

    // Chhatri dome atop bastion
    const dome = new THREE.Mesh(domeGeo, fortDarkMat);
    dome.position.set(bx, 43 + hBonus, 7);
    dome.scale.setScalar(idx === 2 ? 1.15 : 0.78);
    fortGroup.add(dome);

    const spire = new THREE.Mesh(spireGeo, fortMat);
    spire.position.set(bx, 47 + hBonus, 7);
    fortGroup.add(spire);

    // Warm fortress lantern window
    const win = new THREE.Mesh(windowGeo, fortGlowMat);
    win.position.set(bx, 37 + hBonus * 0.4, 13);
    fortGroup.add(win);
  });

  const fx = -165;
  const fz = -245;
  fortGroup.position.set(fx, baseHeightAt(fx, fz) - 8, fz);
  fortGroup.rotation.y = Math.PI * 0.16;
  group.add(fortGroup);

  // --- 4. Sandstone Boulders & Outcrops (InstancedMesh) ---
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 1);
  // Roughen vertices deterministically for layered desert sandstone look
  const rPos = rockGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rPos.count; i++) {
    const x = rPos.getX(i);
    const y = rPos.getY(i);
    const z = rPos.getZ(i);
    const n = 0.78 + hash(x * 3.1 + z * 1.9, y * 4.3) * 0.42;
    rPos.setXYZ(i, x * n, y * n * 0.62, z * n);
  }
  rockGeo.computeVertexNormals();
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.rockAlbedo,
    normalMap: textures.rockNormal,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.9,
    metalness: 0.04,
  });
  disposables.push(rockGeo, rockMat);

  const rockCount = 54;
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rockInst.castShadow = !isSoftwareGl;
  rockInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  for (let i = 0; i < rockCount; i++) {
    const angle = (i / rockCount) * Math.PI * 2 + hash(i, 2.3) * 0.4;
    const dist = 34 + hash(i, 9.7) * 95;
    const rx = Math.cos(angle) * dist;
    const rz = Math.sin(angle) * dist;
    const ry = baseHeightAt(rx, rz);
    const sx = 1.2 + hash(i, 4.1) * 3.8;
    const sy = 0.7 + hash(i, 6.2) * 2.1;
    const sz = 1.2 + hash(i, 8.9) * 3.2;
    dummy.position.set(rx, ry - sy * 0.18, rz);
    dummy.rotation.set(
      (hash(i, 1.1) - 0.5) * 0.28,
      hash(i, 3.3) * Math.PI * 2,
      (hash(i, 5.5) - 0.5) * 0.28,
    );
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);

    const tone = 0.8 + hash(i, 12.1) * 0.35;
    tint.setRGB(tone * 1.0, tone * 0.85, tone * 0.68);
    rockInst.setColorAt(i, tint);
  }
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  group.add(rockInst);

  // --- 5. Arid Thar Desert Scrub Bushes (InstancedMesh) ---
  const bushGeo = new THREE.IcosahedronGeometry(0.45, 0);
  const bushMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0.0,
    flatShading: true,
  });
  disposables.push(bushGeo, bushMat);

  const bushCount = 110;
  const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
  bushInst.castShadow = !isSoftwareGl;
  bushInst.receiveShadow = true;

  let bIdx = 0;
  for (let i = 0; i < bushCount; i++) {
    const angle = hash(i * 1.7, 3.1) * Math.PI * 2;
    const dist = 20 + hash(i * 2.3, 7.9) * 90;
    const bx = Math.cos(angle) * dist;
    const bz = Math.sin(angle) * dist;
    const by = baseHeightAt(bx, bz);
    const s = 0.7 + hash(i, 15.2) * 1.45;
    dummy.position.set(bx, by + s * 0.16, bz);
    dummy.rotation.set(0, hash(i, 2.1) * Math.PI * 2, 0);
    dummy.scale.set(s * 1.25, s * 0.65, s * 1.15);
    dummy.updateMatrix();
    bushInst.setMatrixAt(bIdx, dummy.matrix);
    const gShift = hash(i, 19.7);
    tint.setRGB(0.4 + gShift * 0.16, 0.36 + gShift * 0.14, 0.18 + gShift * 0.08);
    bushInst.setColorAt(bIdx, tint);
    bIdx++;
  }
  bushInst.instanceMatrix.needsUpdate = true;
  if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
  bushInst.computeBoundingSphere();
  group.add(bushInst);

  // --- 6. Weathered Desert Trail Lantern Markers (warm evening glow beacons) ---
  const postGeo = new THREE.CylinderGeometry(0.06, 0.085, 2.2, 6);
  const armGeo = new THREE.BoxGeometry(0.48, 0.06, 0.06);
  const lampGeo = new THREE.OctahedronGeometry(0.16, 1);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1c, roughness: 0.92 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xffdca0,
    emissive: 0xff922e,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  disposables.push(postGeo, armGeo, lampGeo, postMat, lampMat);

  const lanternPositions: [number, number][] = [
    [-14, -22],
    [16, -24],
    [34, -2],
    [42, 28],
    [-2, 46],
    [-38, 22],
    [-32, -8],
    [22, -52],
  ];

  lanternPositions.forEach(([lx, lz]) => {
    const marker = new THREE.Group();
    const ly = baseHeightAt(lx, lz);
    const post = new THREE.Mesh(postGeo, postMat);
    post.position.y = 1.0;
    post.castShadow = !isSoftwareGl;
    marker.add(post);

    const arm = new THREE.Mesh(armGeo, postMat);
    arm.position.set(0.2, 1.98, 0);
    marker.add(arm);

    const lamp = new THREE.Mesh(lampGeo, lampMat);
    lamp.position.set(0.38, 1.78, 0);
    marker.add(lamp);

    marker.position.set(lx, ly - 0.1, lz);
    marker.rotation.y = Math.atan2(-lx, -lz);
    group.add(marker);
  });

  // --- Stamp Real-Time Tire Deformation ---
  const stampTireTrack = (
    worldX: number,
    worldZ: number,
    headingX: number,
    headingZ: number,
    width: number,
    pressure: number,
    slip: number,
    sandSoftness: number,
  ) => {
    const u = (worldX + PLAYABLE_HALF) / PLAYABLE_SIZE;
    const v = (worldZ + PLAYABLE_HALF) / PLAYABLE_SIZE;
    if (u <= 0.01 || u >= 0.99 || v <= 0.01 || v >= 0.99) return;

    const cx = Math.floor(u * DEFORM_RES);
    const cy = Math.floor(v * DEFORM_RES);
    const texelsPerMeter = DEFORM_RES / PLAYABLE_SIZE;
    const radius = Math.max(1.8, width * texelsPerMeter * 1.65);
    const ir = Math.ceil(radius);

    // Normalize heading for chevron tread stamping
    const hLen = Math.hypot(headingX, headingZ) || 1;
    const hx = headingX / hLen;
    const hz = headingZ / hLen;
    const rx = -hz;
    const rz = hx;

    const softFactor = 0.45 + sandSoftness * 0.85;
    const playa = getPlayaFactor(worldX, worldZ);
    const depthStrength = pressure * (0.65 + slip * 0.65) * softFactor * (1 - playa * 0.35);

    const minPx = Math.max(0, cx - ir);
    const maxPx = Math.min(DEFORM_RES - 1, cx + ir);
    const minPy = Math.max(0, cy - ir);
    const maxPy = Math.min(DEFORM_RES - 1, cy + ir);

    for (let py = minPy; py <= maxPy; py++) {
      const wz = (py / DEFORM_RES) * PLAYABLE_SIZE - PLAYABLE_HALF;
      const dz = wz - worldZ;
      for (let px = minPx; px <= maxPx; px++) {
        const wx = (px / DEFORM_RES) * PLAYABLE_SIZE - PLAYABLE_HALF;
        const dx = wx - worldX;

        const along = dx * hx + dz * hz;
        const across = dx * rx + dz * rz;
        const normAcross = Math.abs(across) / (width * 0.58);
        const normAlong = Math.abs(along) / (width * 0.85);
        if (normAlong > 1.3 || normAcross > 2.2) continue;

        const idx = (py * DEFORM_RES + px) * 4;
        const alongFade = Math.max(0, 1 - normAlong * 0.85);

        if (normAcross <= 1.0) {
          // Inside tire contact patch: carve rut + darken + stamp chevron tread
          const profile = Math.pow(1 - normAcross * normAcross, 0.55) * alongFade;
          const newRut = Math.min(255, Math.round(profile * depthStrength * 225));
          if (newRut > deformData[idx]) {
            deformData[idx] = Math.min(255, deformData[idx] + Math.round((newRut - deformData[idx]) * 0.68));
          }
          // Compacted damp darker inner track
          const newCompact = Math.min(255, Math.round(profile * (0.72 + slip * 0.28 + playa * 0.25) * 240));
          if (newCompact > deformData[idx + 2]) {
            deformData[idx + 2] = newCompact;
          }
          // Chevron tire tread pattern
          const treadWave = Math.sin((along * 16 + Math.abs(across) * 18) * 1.0);
          const treadVal = treadWave > 0.1 ? 225 : 28;
          const newTread = Math.round(treadVal * profile * (1.0 - slip * 0.4));
          if (newTread > deformData[idx + 3]) {
            deformData[idx + 3] = newTread;
          }
        } else {
          // Displaced sand berm pushed up along both sides of the tire
          const bermDist = (normAcross - 1.45) / 0.65;
          const bermProfile = Math.max(0, 1 - bermDist * bermDist) * alongFade;
          const newBerm = Math.min(255, Math.round(bermProfile * depthStrength * 210));
          if (newBerm > deformData[idx + 1]) {
            deformData[idx + 1] = Math.min(255, deformData[idx + 1] + Math.round((newBerm - deformData[idx + 1]) * 0.55));
          }
        }
      }
    }

    // Track dirty mesh vertices region
    const cellSize = PLAYABLE_SIZE / MESH_SEGMENTS;
    const mi = Math.floor((worldX + PLAYABLE_HALF) / cellSize);
    const mj = Math.floor((worldZ + PLAYABLE_HALF) / cellSize);
    const pad = 2;
    dirtyMinI = Math.min(dirtyMinI, Math.max(0, mi - pad));
    dirtyMaxI = Math.max(dirtyMaxI, Math.min(MESH_SEGMENTS, mi + pad));
    dirtyMinJ = Math.min(dirtyMinJ, Math.max(0, mj - pad));
    dirtyMaxJ = Math.max(dirtyMaxJ, Math.min(MESH_SEGMENTS, mj + pad));
    deformDirty = true;
  };

  const flushDeformation = () => {
    if (!deformDirty) return;
    deformDirty = false;
    deformTex.needsUpdate = true;

    // Displace actual mesh vertices inside dirty rectangle so tires ride inside real ruts
    for (let j = dirtyMinJ; j <= dirtyMaxJ; j++) {
      for (let i = dirtyMinI; i <= dirtyMaxI; i++) {
        const vi = j * vertsPerSide + i;
        const vx = posAttr.getX(vi);
        const vz = posAttr.getZ(vi);
        const delta = sampleDeformDelta(vx, vz);
        posAttr.setY(vi, baseHeights[vi] + delta);
      }
    }
    posAttr.needsUpdate = true;

    dirtyMinI = MESH_SEGMENTS;
    dirtyMaxI = 0;
    dirtyMinJ = MESH_SEGMENTS;
    dirtyMaxJ = 0;
  };

  const resetDeformation = () => {
    deformData.fill(0);
    deformTex.needsUpdate = true;
    for (let i = 0; i < posAttr.count; i++) {
      posAttr.setY(i, baseHeights[i]);
    }
    posAttr.needsUpdate = true;
    playableGeo.computeVertexNormals();
  };

  const updateSunUniforms = (sunDir: THREE.Vector3, sunColor: THREE.Color) => {
    shaderUniforms.uSunDir.value.copy(sunDir).normalize();
    shaderUniforms.uSunColor.value.copy(sunColor);
  };

  const updateLanternGlow = (intensity: number) => {
    lampMat.emissiveIntensity = intensity * 1.45;
    fortGlowMat.emissiveIntensity = intensity * 1.1;
  };

  return {
    group,
    groundHeightAt,
    groundNormalAt,
    isPlayaAt: (x, z) => getPlayaFactor(x, z) > 0.42,
    stampTireTrack,
    updateSunUniforms,
    updateLanternGlow,
    resetDeformation,
    flushDeformation,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
