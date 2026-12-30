import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import type { VehiclePhysicsState } from './physics';
import type { VehicleRig } from './vehicle';

interface DustParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  startSize: number;
  endSize: number;
  colorR: number;
  colorG: number;
  colorB: number;
}

export interface ParticleSystem {
  group: THREE.Group;
  update: (
    dt: number,
    elapsed: number,
    physics: VehiclePhysicsState,
    rig: VehicleRig,
    sunColor: THREE.Color,
    sandSoftness: number,
    cameraPos: THREE.Vector3,
  ) => void;
  dispose: () => void;
}

const DUST_COUNT = 260;
const ROOST_COUNT = 220;
const WIND_COUNT = 180;

export function createParticleSystem(
  textures: ProceduralTextureSet,
): ParticleSystem {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];

  // --- 1. Billowing Golden Backlit Dust Plumes ---
  const dustPool: DustParticle[] = Array.from({ length: DUST_COUNT }, () => ({
    active: false,
    x: 0,
    y: -100,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 1,
    startSize: 0.8,
    endSize: 4.0,
    colorR: 0.9,
    colorG: 0.7,
    colorB: 0.45,
  }));

  const dustPos = new Float32Array(DUST_COUNT * 3);
  const dustColors = new Float32Array(DUST_COUNT * 3);
  const dustSizes = new Float32Array(DUST_COUNT);
  const dustAlphas = new Float32Array(DUST_COUNT);

  for (let i = 0; i < DUST_COUNT; i++) {
    dustPos[i * 3 + 1] = -999;
    dustAlphas[i] = 0;
  }

  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('aColor', new THREE.BufferAttribute(dustColors, 3));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dustSizes, 1));
  dustGeo.setAttribute('aAlpha', new THREE.BufferAttribute(dustAlphas, 1));
  disposables.push(dustGeo);

  const dustMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: textures.dustSprite },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (340.0 / max(1.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 t = texture2D(uMap, gl_PointCoord);
        float a = t.a * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor * t.rgb, a);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  disposables.push(dustMat);

  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  dustPoints.renderOrder = 3;
  group.add(dustPoints);

  // --- 2. Coarse Sand Roost & Mud Splashes ---
  const roostPool: DustParticle[] = Array.from({ length: ROOST_COUNT }, () => ({
    active: false,
    x: 0,
    y: -100,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    age: 0,
    life: 0.6,
    startSize: 0.25,
    endSize: 0.5,
    colorR: 0.72,
    colorG: 0.52,
    colorB: 0.3,
  }));

  const roostPos = new Float32Array(ROOST_COUNT * 3);
  const roostColors = new Float32Array(ROOST_COUNT * 3);
  const roostSizes = new Float32Array(ROOST_COUNT);
  const roostAlphas = new Float32Array(ROOST_COUNT);

  for (let i = 0; i < ROOST_COUNT; i++) {
    roostPos[i * 3 + 1] = -999;
    roostAlphas[i] = 0;
  }

  const roostGeo = new THREE.BufferGeometry();
  roostGeo.setAttribute('position', new THREE.BufferAttribute(roostPos, 3));
  roostGeo.setAttribute('aColor', new THREE.BufferAttribute(roostColors, 3));
  roostGeo.setAttribute('aSize', new THREE.BufferAttribute(roostSizes, 1));
  roostGeo.setAttribute('aAlpha', new THREE.BufferAttribute(roostAlphas, 1));
  disposables.push(roostGeo);

  const roostMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: textures.sandGrainSprite },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (260.0 / max(1.0, -mv.z));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 t = texture2D(uMap, gl_PointCoord);
        float a = t.a * vAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor, a);
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  disposables.push(roostMat);

  const roostPoints = new THREE.Points(roostGeo, roostMat);
  roostPoints.frustumCulled = false;
  roostPoints.renderOrder = 4;
  group.add(roostPoints);

  // --- 3. Ambient Blowing Desert Wind Sand Streaks ---
  const windOffsets = new Float32Array(WIND_COUNT * 3);
  const windSpeeds = new Float32Array(WIND_COUNT);
  for (let i = 0; i < WIND_COUNT; i++) {
    windOffsets[i * 3] = (Math.random() - 0.5) * 90;
    windOffsets[i * 3 + 1] = 0.25 + Math.random() * 5.2;
    windOffsets[i * 3 + 2] = (Math.random() - 0.5) * 90;
    windSpeeds[i] = 3.2 + Math.random() * 5.5;
  }
  const windGeo = new THREE.BufferGeometry();
  windGeo.setAttribute('position', new THREE.BufferAttribute(windOffsets, 3));
  disposables.push(windGeo);

  const windMat = new THREE.PointsMaterial({
    color: 0xffd59c,
    map: textures.dustSprite,
    size: 0.72,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
  });
  disposables.push(windMat);
  const windPoints = new THREE.Points(windGeo, windMat);
  windPoints.frustumCulled = false;
  group.add(windPoints);

  let dustCursor = 0;
  let roostCursor = 0;
  let emitAccum = 0;

  const spawnDust = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    onPlaya: boolean,
    sunColor: THREE.Color,
    scaleMult: number,
  ) => {
    const p = dustPool[dustCursor];
    dustCursor = (dustCursor + 1) % DUST_COUNT;
    p.active = true;
    p.x = x + (Math.random() - 0.5) * 0.35;
    p.y = y + 0.12;
    p.z = z + (Math.random() - 0.5) * 0.35;
    p.vx = vx + (Math.random() - 0.5) * 1.4;
    p.vy = vy + 0.9 + Math.random() * 1.4;
    p.vz = vz + (Math.random() - 0.5) * 1.4;
    p.age = 0;
    p.life = 1.1 + Math.random() * 1.35;
    p.startSize = (0.75 + Math.random() * 0.5) * scaleMult;
    p.endSize = (3.6 + Math.random() * 2.2) * scaleMult;

    // Warm golden sunlit sand plume vs darker damp playa mud haze
    if (onPlaya) {
      p.colorR = 0.44 * (0.65 + sunColor.r * 0.4);
      p.colorG = 0.33 * (0.65 + sunColor.g * 0.4);
      p.colorB = 0.22 * (0.65 + sunColor.b * 0.4);
    } else {
      p.colorR = 0.88 * (0.62 + sunColor.r * 0.45);
      p.colorG = 0.67 * (0.62 + sunColor.g * 0.42);
      p.colorB = 0.43 * (0.6 + sunColor.b * 0.38);
    }
  };

  const spawnRoost = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    onPlaya: boolean,
  ) => {
    const p = roostPool[roostCursor];
    roostCursor = (roostCursor + 1) % ROOST_COUNT;
    p.active = true;
    p.x = x + (Math.random() - 0.5) * 0.24;
    p.y = y + 0.08;
    p.z = z + (Math.random() - 0.5) * 0.24;
    p.vx = vx + (Math.random() - 0.5) * 2.1;
    p.vy = vy + Math.random() * 2.6;
    p.vz = vz + (Math.random() - 0.5) * 2.1;
    p.age = 0;
    p.life = 0.38 + Math.random() * 0.42;
    p.startSize = onPlaya ? 0.34 : 0.22;
    p.endSize = onPlaya ? 0.62 : 0.38;

    if (onPlaya) {
      // Rich dark wet mud clods
      p.colorR = 0.34;
      p.colorG = 0.23;
      p.colorB = 0.14;
    } else {
      p.colorR = 0.82 + Math.random() * 0.14;
      p.colorG = 0.62 + Math.random() * 0.1;
      p.colorB = 0.36 + Math.random() * 0.08;
    }
  };

  const update = (
    dt: number,
    elapsed: number,
    physics: VehiclePhysicsState,
    rig: VehicleRig,
    sunColor: THREE.Color,
    sandSoftness: number,
    cameraPos: THREE.Vector3,
  ) => {
    const clampedDt = Math.min(dt, 0.05);
    emitAccum += clampedDt;

    const backX = Math.sin(physics.heading);
    const backZ = Math.cos(physics.heading);

    // Emit billowing dust + sand/mud roost from grounded spinning tires
    if (emitAccum > 0.025) {
      emitAccum = 0;
      const speedFactor = THREE.MathUtils.clamp(physics.speedMs / 18, 0, 1.4);
      for (let i = 0; i < 4; i++) {
        const ws = physics.wheels[i];
        const wr = rig.wheels[i];
        if (!ws.grounded) continue;
        const intensity = speedFactor * 0.7 + ws.slip * 1.15;
        if (intensity < 0.09) continue;

        const kickSpeed = 2.6 + intensity * 6.5;
        const scaleMult = 0.75 + intensity * (0.45 + sandSoftness * 0.4);

        spawnDust(
          wr.worldContactPos.x,
          wr.worldContactPos.y,
          wr.worldContactPos.z,
          backX * kickSpeed * 0.45 + 0.9,
          0.6 + intensity * 1.1,
          backZ * kickSpeed * 0.45,
          ws.onPlaya,
          sunColor,
          scaleMult,
        );

        if (intensity > 0.28 || ws.onPlaya) {
          spawnRoost(
            wr.worldContactPos.x,
            wr.worldContactPos.y,
            wr.worldContactPos.z,
            backX * kickSpeed * 0.92,
            2.2 + intensity * 3.1,
            backZ * kickSpeed * 0.92,
            ws.onPlaya,
          );
        }
      }
    }

    // Update billowing dust particles
    for (let i = 0; i < DUST_COUNT; i++) {
      const p = dustPool[i];
      if (!p.active) continue;
      p.age += clampedDt;
      if (p.age >= p.life) {
        p.active = false;
        dustPos[i * 3 + 1] = -999;
        dustAlphas[i] = 0;
        continue;
      }
      const t = p.age / p.life;
      p.x += (p.vx + 1.1) * clampedDt; // desert breeze pushes dust gently east
      p.y += p.vy * clampedDt;
      p.z += p.vz * clampedDt;
      p.vx *= 0.96;
      p.vz *= 0.96;
      p.vy *= 0.975;

      dustPos[i * 3] = p.x;
      dustPos[i * 3 + 1] = p.y;
      dustPos[i * 3 + 2] = p.z;
      dustColors[i * 3] = p.colorR;
      dustColors[i * 3 + 1] = p.colorG;
      dustColors[i * 3 + 2] = p.colorB;
      dustSizes[i] = THREE.MathUtils.lerp(p.startSize, p.endSize, Math.pow(t, 0.72));
      dustAlphas[i] = Math.sin(t * Math.PI) * 0.42 * (1 - t * 0.35);
    }
    (dustGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (dustGeo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (dustGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (dustGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;

    // Update sand roost / mud splatter arcs (ballistic gravity)
    for (let i = 0; i < ROOST_COUNT; i++) {
      const p = roostPool[i];
      if (!p.active) continue;
      p.age += clampedDt;
      if (p.age >= p.life) {
        p.active = false;
        roostPos[i * 3 + 1] = -999;
        roostAlphas[i] = 0;
        continue;
      }
      const t = p.age / p.life;
      p.vy -= 12.5 * clampedDt;
      p.x += p.vx * clampedDt;
      p.y += p.vy * clampedDt;
      p.z += p.vz * clampedDt;

      roostPos[i * 3] = p.x;
      roostPos[i * 3 + 1] = p.y;
      roostPos[i * 3 + 2] = p.z;
      roostColors[i * 3] = p.colorR;
      roostColors[i * 3 + 1] = p.colorG;
      roostColors[i * 3 + 2] = p.colorB;
      roostSizes[i] = THREE.MathUtils.lerp(p.startSize, p.endSize, t);
      roostAlphas[i] = (1 - t) * 0.85;
    }
    (roostGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (roostGeo.attributes.aColor as THREE.BufferAttribute).needsUpdate = true;
    (roostGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (roostGeo.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;

    // Wrap ambient wind-blown sand streaks around camera
    const wAttr = windGeo.attributes.position as THREE.BufferAttribute;
    windMat.color.copy(sunColor).lerp(new THREE.Color('#ffe0ad'), 0.45);
    for (let i = 0; i < WIND_COUNT; i++) {
      let wx = wAttr.getX(i) + windSpeeds[i] * clampedDt;
      let wy = wAttr.getY(i) + Math.sin(elapsed * 1.4 + i) * 0.25 * clampedDt;
      let wz = wAttr.getZ(i) + windSpeeds[i] * 0.22 * clampedDt;
      if (wx - cameraPos.x > 45) wx -= 90;
      if (wx - cameraPos.x < -45) wx += 90;
      if (wz - cameraPos.z > 45) wz -= 90;
      if (wz - cameraPos.z < -45) wz += 90;
      if (wy < cameraPos.y - 4) wy = cameraPos.y + 3.5;
      if (wy > cameraPos.y + 8) wy = cameraPos.y - 2.0;
      wAttr.setXYZ(i, wx, wy, wz);
    }
    wAttr.needsUpdate = true;
  };

  return {
    group,
    update,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
