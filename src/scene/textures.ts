import * as THREE from 'three';

export interface ProceduralTextureSet {
  sandAlbedo: THREE.CanvasTexture;
  sandNormal: THREE.CanvasTexture;
  sandRoughness: THREE.CanvasTexture;
  sandAO: THREE.CanvasTexture;
  tireTreadNormal: THREE.CanvasTexture;
  tireTreadAlbedo: THREE.CanvasTexture;
  dustSprite: THREE.CanvasTexture;
  sandGrainSprite: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  rockAlbedo: THREE.CanvasTexture;
  rockNormal: THREE.CanvasTexture;
  carbonTexture: THREE.CanvasTexture;
  fortTexture: THREE.CanvasTexture;
  dispose: () => void;
}

// Fast deterministic hash for seamless tileable procedural noise
function hash2(x: number, y: number, period: number, seed: number): number {
  const px = ((x % period) + period) % period;
  const py = ((y % period) + period) % period;
  const h = Math.sin(px * 127.1 + py * 311.7 + seed * 74.7) * 43758.5453123;
  return h - Math.floor(h);
}

function tileableValueNoise(
  u: number,
  v: number,
  freq: number,
  seed: number,
): number {
  const x = u * freq;
  const y = v * freq;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, freq, seed);
  const b = hash2(ix + 1, iy, freq, seed);
  const c = hash2(ix, iy + 1, freq, seed);
  const d = hash2(ix + 1, iy + 1, freq, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function tileableFbm(
  u: number,
  v: number,
  baseFreq: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += tileableValueNoise(u, v, freq, seed + i * 19.3) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function buildNormalFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  const sample = (x: number, y: number) =>
    height[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sobel gradient for crisp ripple normals
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1.0 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(
  maxAnisotropy: number,
): ProceduralTextureSet {
  const disposables: THREE.Texture[] = [];
  const register = (tex: THREE.CanvasTexture, isColor: boolean, repeat = 1) => {
    if (isColor) {
      tex.colorSpace = THREE.SRGBColorSpace;
    }
    tex.anisotropy = maxAnisotropy;
    if (repeat > 1) {
      tex.repeat.set(repeat, repeat);
    }
    disposables.push(tex);
    return tex;
  };

  // --- 1. Jaisalmer Wind-Rippled Sand Maps (512x512 seamless) ---
  const sandSize = 512;
  const sandHeight = new Float32Array(sandSize * sandSize);
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = sandSize;
  albedoCanvas.height = sandSize;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(sandSize, sandSize);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = sandSize;
  roughCanvas.height = sandSize;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(sandSize, sandSize);

  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = sandSize;
  aoCanvas.height = sandSize;
  const aoCtx = aoCanvas.getContext('2d')!;
  const aoImg = aoCtx.createImageData(sandSize, sandSize);

  for (let y = 0; y < sandSize; y++) {
    const v = y / sandSize;
    for (let x = 0; x < sandSize; x++) {
      const u = x / sandSize;
      // Domain-warped wind ripples characteristic of Sam Sand Dunes
      const warp =
        (tileableFbm(u, v, 4, 3, 1.7) - 0.5) * 0.24 +
        (tileableValueNoise(u, v, 8, 9.2) - 0.5) * 0.08;
      const phase = (u * 11 + v * 2 + warp * 5.0) * Math.PI * 2;
      // Asymmetric sawtooth-like dune ripple profile (steep lee side)
      const rippleBase =
        Math.sin(phase) * 0.55 + Math.sin(phase * 2.0 - 0.65) * 0.22;
      const secondaryRipple =
        Math.sin((u * 22 - v * 4 + warp * 7.0) * Math.PI * 2) * 0.14;
      const grain =
        (hash2(x, y, sandSize, 42.1) - 0.5) * 0.24 +
        (tileableValueNoise(u, v, 64, 15.8) - 0.5) * 0.16;

      const h = rippleBase * 0.52 + secondaryRipple * 0.22 + grain * 0.26;
      const normH = Math.max(0, Math.min(1, h * 0.5 + 0.5));
      sandHeight[y * sandSize + x] = normH;

      const idx = (y * sandSize + x) * 4;
      // Macro tonal variation across golden quartz & warm amber silt
      const tonal = tileableFbm(u, v, 6, 3, 22.5);
      const crestBoost = Math.pow(normH, 1.45);
      const speckle = hash2(x, y, sandSize, 88.3);
      const isQuartz = speckle > 0.968 ? 1.0 : 0.0;
      const isDarkGrain = speckle < 0.06 ? 1.0 : 0.0;

      // Golden Jaisalmer sand palette (rich honey-gold, never washed pale beige)
      let r = 196 + crestBoost * 28 + (tonal - 0.5) * 26;
      let g = 148 + crestBoost * 22 + (tonal - 0.5) * 22;
      let b = 94 + crestBoost * 14 + (tonal - 0.5) * 16;

      if (isQuartz > 0.5) {
        r += 34;
        g += 28;
        b += 20;
      } else if (isDarkGrain > 0.5) {
        r -= 32;
        g -= 26;
        b -= 20;
      }

      aImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      aImg.data[idx + 3] = 255;

      // Roughness: quartz glints are shinier (0.32), ripple troughs & silt are matte (0.88 - 0.96)
      const rough = isQuartz > 0.5
        ? 0.28 + speckle * 0.06
        : 0.78 + (1.0 - crestBoost) * 0.14 + (tonal - 0.5) * 0.08;
      const rv = Math.max(0, Math.min(255, Math.round(rough * 255)));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;

      // Ambient Occlusion: gently darkened ripple troughs
      const aoVal = 0.68 + normH * 0.32;
      const av = Math.max(0, Math.min(255, Math.round(aoVal * 255)));
      aoImg.data[idx] = av;
      aoImg.data[idx + 1] = av;
      aoImg.data[idx + 2] = av;
      aoImg.data[idx + 3] = 255;
    }
  }
  aCtx.putImageData(aImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);
  aoCtx.putImageData(aoImg, 0, 0);

  const sandAlbedo = register(new THREE.CanvasTexture(albedoCanvas), true);
  sandAlbedo.wrapS = sandAlbedo.wrapT = THREE.RepeatWrapping;

  const sandNormal = buildNormalFromHeight(sandHeight, sandSize, 3.6);
  disposables.push(sandNormal);
  sandNormal.anisotropy = maxAnisotropy;

  const sandRoughness = register(new THREE.CanvasTexture(roughCanvas), false);
  sandRoughness.wrapS = sandRoughness.wrapT = THREE.RepeatWrapping;

  const sandAO = register(new THREE.CanvasTexture(aoCanvas), false);
  sandAO.wrapS = sandAO.wrapT = THREE.RepeatWrapping;

  // --- 2. Deep-Lugged Off-Road Knobby Tire Tread ---
  const tireW = 256;
  const tireH = 256;
  const tireHeight = new Float32Array(tireW * tireH);
  const tireAlbedoCanvas = document.createElement('canvas');
  tireAlbedoCanvas.width = tireW;
  tireAlbedoCanvas.height = tireH;
  const tCtx = tireAlbedoCanvas.getContext('2d')!;
  const tImg = tCtx.createImageData(tireW, tireH);

  for (let y = 0; y < tireH; y++) {
    const v = y / tireH;
    for (let x = 0; x < tireW; x++) {
      const u = x / tireW;
      // Chevron off-road lugs along circumference (v) across tire width (u)
      const row = (v * 14) % 1;
      const centerDist = Math.abs(u - 0.5) * 2.0;
      const chevronOffset = centerDist * 0.42;
      const lugPhase = (row + chevronOffset) % 1;
      const isLug =
        lugPhase > 0.24 &&
        lugPhase < 0.78 &&
        Math.abs(u - 0.5) > 0.04 &&
        Math.abs(centerDist - 0.56) > 0.07;
      const dustInGroove = isLug ? 0.14 : 0.62;
      const micro = (hash2(x, y, tireW, 5.1) - 0.5) * 0.1;

      tireHeight[y * tireW + x] = (isLug ? 0.92 : 0.15) + micro * 0.4;
      const idx = (y * tireW + x) * 4;
      // Charcoal rubber dusted with golden Jaisalmer sand inside the treads
      const r = 24 + dustInGroove * 112 + micro * 18;
      const g = 23 + dustInGroove * 82 + micro * 15;
      const b = 22 + dustInGroove * 48 + micro * 12;
      tImg.data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      tImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      tImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      tImg.data[idx + 3] = 255;
    }
  }
  tCtx.putImageData(tImg, 0, 0);
  const tireTreadAlbedo = register(
    new THREE.CanvasTexture(tireAlbedoCanvas),
    true,
  );
  tireTreadAlbedo.wrapS = tireTreadAlbedo.wrapT = THREE.RepeatWrapping;
  const tireTreadNormal = buildNormalFromHeight(tireHeight, tireW, 4.0);
  disposables.push(tireTreadNormal);
  tireTreadNormal.anisotropy = maxAnisotropy;

  // --- 3. Soft Volumetric Dust Plume Sprite ---
  const dustCanvas = document.createElement('canvas');
  dustCanvas.width = 128;
  dustCanvas.height = 128;
  const dCtx = dustCanvas.getContext('2d')!;
  const dImg = dCtx.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const dx = (x - 64) / 64;
      const dy = (y - 64) / 64;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const radial = Math.max(0, 1 - dist);
      const n = tileableFbm(x / 128, y / 128, 5, 4, 33.2);
      const alpha = Math.pow(radial, 1.85) * (0.45 + n * 0.72);
      const idx = (y * 128 + x) * 4;
      const shade = 225 + Math.round(n * 30);
      dImg.data[idx] = shade;
      dImg.data[idx + 1] = shade - 10;
      dImg.data[idx + 2] = shade - 25;
      dImg.data[idx + 3] = Math.max(0, Math.min(255, Math.round(alpha * 255)));
    }
  }
  dCtx.putImageData(dImg, 0, 0);
  const dustSprite = register(new THREE.CanvasTexture(dustCanvas), true);

  // --- 4. Coarse Sand Grain / Mud Roost Sprite ---
  const grainCanvas = document.createElement('canvas');
  grainCanvas.width = 64;
  grainCanvas.height = 64;
  const gCtx = grainCanvas.getContext('2d')!;
  const gGrad = gCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  gGrad.addColorStop(0, 'rgba(255,245,220,1)');
  gGrad.addColorStop(0.55, 'rgba(220,175,115,0.8)');
  gGrad.addColorStop(1, 'rgba(180,130,80,0)');
  gCtx.fillStyle = gGrad;
  gCtx.fillRect(0, 0, 64, 64);
  const sandGrainSprite = register(new THREE.CanvasTexture(grainCanvas), true);

  // --- 5. Grounded Contact Shadow Plane Texture ---
  const csCanvas = document.createElement('canvas');
  csCanvas.width = 256;
  csCanvas.height = 256;
  const csCtx = csCanvas.getContext('2d')!;
  csCtx.clearRect(0, 0, 256, 256);
  const csGrad = csCtx.createRadialGradient(128, 128, 18, 128, 128, 120);
  csGrad.addColorStop(0, 'rgba(18, 10, 4, 0.86)');
  csGrad.addColorStop(0.52, 'rgba(26, 14, 6, 0.56)');
  csGrad.addColorStop(0.82, 'rgba(34, 20, 9, 0.16)');
  csGrad.addColorStop(1, 'rgba(34, 20, 9, 0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 256, 256);
  const contactShadow = register(new THREE.CanvasTexture(csCanvas), true);

  // --- 6. Jaisalmer Golden Sandstone Rock Texture ---
  const rockSize = 256;
  const rockHeight = new Float32Array(rockSize * rockSize);
  const rockCanvas = document.createElement('canvas');
  rockCanvas.width = rockSize;
  rockCanvas.height = rockSize;
  const rkCtx = rockCanvas.getContext('2d')!;
  const rkImg = rkCtx.createImageData(rockSize, rockSize);
  for (let y = 0; y < rockSize; y++) {
    const v = y / rockSize;
    for (let x = 0; x < rockSize; x++) {
      const u = x / rockSize;
      const strata = Math.sin(v * Math.PI * 16 + tileableFbm(u, v, 4, 3, 7.1) * 3.0);
      const n = tileableFbm(u, v, 8, 4, 61.3);
      const h = n * 0.65 + (strata * 0.5 + 0.5) * 0.35;
      rockHeight[y * rockSize + x] = h;
      const idx = (y * rockSize + x) * 4;
      rkImg.data[idx] = Math.round(135 + h * 68);
      rkImg.data[idx + 1] = Math.round(98 + h * 50);
      rkImg.data[idx + 2] = Math.round(62 + h * 34);
      rkImg.data[idx + 3] = 255;
    }
  }
  rkCtx.putImageData(rkImg, 0, 0);
  const rockAlbedo = register(new THREE.CanvasTexture(rockCanvas), true);
  rockAlbedo.wrapS = rockAlbedo.wrapT = THREE.RepeatWrapping;
  const rockNormal = buildNormalFromHeight(rockHeight, rockSize, 3.2);
  disposables.push(rockNormal);

  // --- 7. Subtle Brushed Carbon/Trim Texture ---
  const cCanvas = document.createElement('canvas');
  cCanvas.width = 64;
  cCanvas.height = 64;
  const cCtx = cCanvas.getContext('2d')!;
  cCtx.fillStyle = '#1b1a19';
  cCtx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 4) {
    for (let x = 0; x < 64; x += 4) {
      cCtx.fillStyle = (x + y) % 8 === 0 ? '#262422' : '#151413';
      cCtx.fillRect(x, y, 2, 2);
    }
  }
  const carbonTexture = register(new THREE.CanvasTexture(cCanvas), true, 8);
  carbonTexture.wrapS = carbonTexture.wrapT = THREE.RepeatWrapping;

  // --- 8. Golden Jaisalmer Fort Masonry Texture ---
  const fCanvas = document.createElement('canvas');
  fCanvas.width = 256;
  fCanvas.height = 256;
  const fCtx = fCanvas.getContext('2d')!;
  fCtx.fillStyle = '#b98b4e';
  fCtx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 16; row++) {
    const y = row * 16;
    const offset = (row % 2) * 16;
    for (let col = -1; col < 9; col++) {
      const x = col * 32 + offset;
      const tone = hash2(col + 10, row, 20, 3.7);
      fCtx.fillStyle = `rgb(${Math.round(168 + tone * 34)}, ${Math.round(126 + tone * 26)}, ${Math.round(70 + tone * 18)})`;
      fCtx.fillRect(x + 1, y + 1, 30, 14);
    }
  }
  // Subtle Rajasthani arch windows glow row
  fCtx.fillStyle = '#4e351e';
  for (let i = 0; i < 6; i++) {
    const ax = 20 + i * 42;
    fCtx.fillRect(ax, 108, 12, 18);
    fCtx.beginPath();
    fCtx.arc(ax + 6, 108, 6, Math.PI, 0);
    fCtx.fill();
  }
  const fortTexture = register(new THREE.CanvasTexture(fCanvas), true, 2);
  fortTexture.wrapS = fortTexture.wrapT = THREE.RepeatWrapping;

  return {
    sandAlbedo,
    sandNormal,
    sandRoughness,
    sandAO,
    tireTreadNormal,
    tireTreadAlbedo,
    dustSprite,
    sandGrainSprite,
    contactShadow,
    rockAlbedo,
    rockNormal,
    carbonTexture,
    fortTexture,
    dispose: () => {
      disposables.forEach((t) => t.dispose());
    },
  };
}
