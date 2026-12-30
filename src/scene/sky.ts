import * as THREE from 'three';
import type { TimePresetDef } from './types';

export interface SkyAtmosphereSystem {
  skyMesh: THREE.Mesh;
  shaftsGroup: THREE.Group;
  sunDirection: THREE.Vector3;
  applyTimePreset: (
    preset: TimePresetDef,
    sunShaftMultiplier: number,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
  ) => void;
  updateTime: (elapsed: number, cameraPos: THREE.Vector3, shaftMult: number) => void;
  dispose: () => void;
}

const SKY_VERT = `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SKY_FRAG = `
  uniform vec3 uTopColor;
  uniform vec3 uMidColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform float uStarVis;
  varying vec3 vWorldDir;

  float hash3(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float cloudNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
    float b = fract(sin(dot(i + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
    float c = fract(sin(dot(i + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    float d = fract(sin(dot(i + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * cloudNoise(p);
      p = p * 2.04 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float elev = clamp(dir.y, -0.15, 1.0);
    float up = max(elev, 0.0);

    // Rich Rayleigh vertical sky gradient
    vec3 sky = mix(uHorizonColor, uMidColor, pow(up, 0.42));
    sky = mix(sky, uTopColor, smoothstep(0.18, 0.85, up));

    // Warm horizon dust scattering band
    float dustBand = exp(-abs(elev) * 9.0);
    sky = mix(sky, uHorizonColor * 1.15, dustBand * 0.55);

    // Mie solar forward scattering glow
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float halo = pow(sunDot, 6.0) * 0.55 + pow(sunDot, 42.0) * 0.85;
    float sunDisc = smoothstep(0.9985, 0.9995, sunDot) * 4.5;
    float sunAbove = smoothstep(-0.1, 0.04, uSunDir.y);
    sky += uSunColor * (halo + sunDisc) * sunAbove;

    // Subtle wispy desert cirrus clouds lit from underneath by Jaisalmer evening sun
    if (dir.y > 0.03) {
      vec2 cloudUv = dir.xz / (dir.y + 0.16) * 1.45 + vec2(uTime * 0.004, -uTime * 0.002);
      float c = fbm(cloudUv);
      float cloudMask = smoothstep(0.46, 0.78, c) * smoothstep(0.03, 0.24, dir.y) * (1.0 - smoothstep(0.75, 1.0, dir.y));
      vec3 cloudBase = mix(uMidColor * 0.92, uSunColor * 1.25, pow(sunDot, 2.2) * 0.8 + 0.18);
      sky = mix(sky, cloudBase, cloudMask * 0.52);
    }

    // Crisp desert twilight stars
    if (uStarVis > 0.01 && dir.y > 0.08) {
      float star = hash3(floor(dir * 260.0));
      float sMask = smoothstep(0.994, 0.9995, star) * smoothstep(0.08, 0.45, dir.y) * uStarVis;
      sky += vec3(0.95, 0.94, 1.0) * sMask * 1.6;
    }

    // Smooth ground bounce below horizon
    if (dir.y < 0.0) {
      vec3 groundBounce = uHorizonColor * 0.45;
      sky = mix(sky, groundBounce, smoothstep(0.0, -0.25, dir.y));
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

export function createSkyAtmosphere(): SkyAtmosphereSystem {
  const sunDirection = new THREE.Vector3(-0.7, 0.22, -0.65).normalize();

  const skyGeo = new THREE.SphereGeometry(560, 48, 32);
  const skyUniforms = {
    uTopColor: { value: new THREE.Color('#2c4678') },
    uMidColor: { value: new THREE.Color('#c47952') },
    uHorizonColor: { value: new THREE.Color('#f8bd6b') },
    uSunColor: { value: new THREE.Color('#ffb55a') },
    uSunDir: { value: sunDirection.clone() },
    uTime: { value: 0 },
    uStarVis: { value: 0.05 },
  };

  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;

  // --- Volumetric Sun God-Ray Shafts ---
  const shaftsGroup = new THREE.Group();
  const shaftMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#ffc473') },
      uOpacity: { value: 0.14 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying float vViewDot;
      void main() {
        vUv = uv;
        vec3 n = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewDot = abs(dot(n, normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying float vViewDot;
      void main() {
        float vertical = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        float edge = pow(vViewDot, 1.5);
        float alpha = vertical * edge * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const shaftGeos: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) {
    const g = new THREE.ConeGeometry(16 + i * 5, 190, 14, 1, true);
    shaftGeos.push(g);
    const cone = new THREE.Mesh(g, shaftMat);
    cone.position.set((i - 2.5) * 28, 36 + (i % 2) * 10, -45 + (i % 3) * 26);
    cone.rotation.z = 0.92;
    cone.rotation.y = 0.25 * (i - 2.5);
    cone.frustumCulled = false;
    shaftsGroup.add(cone);
  }

  let currentEnvRT: THREE.WebGLRenderTarget | null = null;
  let baseShaftOpacity = 0.58;

  // Bake procedural Jaisalmer sky into scene.environment using PMREMGenerator
  // (compact radius fits safely inside PMREMGenerator's internal far clip plane)
  const bakeEnv = (renderer: THREE.WebGLRenderer, scene: THREE.Scene) => {
    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(12, 32, 20);
    const envSky = new THREE.Mesh(envGeo, skyMat);
    envScene.add(envSky);

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    const nextRT = pmrem.fromScene(envScene, 0.035);
    scene.environment = nextRT.texture;
    if (currentEnvRT) currentEnvRT.dispose();
    currentEnvRT = nextRT;
    envGeo.dispose();
    pmrem.dispose();
  };

  const applyTimePreset = (
    preset: TimePresetDef,
    sunShaftMultiplier: number,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
  ) => {
    const el = THREE.MathUtils.degToRad(preset.sunElevationDeg);
    const az = THREE.MathUtils.degToRad(preset.sunAzimuthDeg);
    sunDirection
      .set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az))
      .normalize();

    skyUniforms.uTopColor.value.set(preset.skyTop);
    skyUniforms.uMidColor.value.set(preset.skyMid);
    skyUniforms.uHorizonColor.value.set(preset.skyHorizon);
    skyUniforms.uSunColor.value.set(preset.sunColor);
    skyUniforms.uSunDir.value.copy(sunDirection);
    skyUniforms.uStarVis.value = preset.starVisibility;

    shaftMat.uniforms.uColor.value.set(preset.sunColor);
    baseShaftOpacity = preset.shaftOpacity;
    shaftMat.uniforms.uOpacity.value = baseShaftOpacity * sunShaftMultiplier * 0.14;

    // Align volumetric shafts toward sun direction
    shaftsGroup.lookAt(
      sunDirection.x * 200,
      Math.max(12, sunDirection.y * 200),
      sunDirection.z * 200,
    );

    bakeEnv(renderer, scene);
  };

  const updateTime = (
    elapsed: number,
    cameraPos: THREE.Vector3,
    shaftMult: number,
  ) => {
    skyUniforms.uTime.value = elapsed;
    skyMesh.position.copy(cameraPos);
    shaftsGroup.position.set(
      cameraPos.x + sunDirection.x * 95,
      cameraPos.y + Math.max(8, sunDirection.y * 45),
      cameraPos.z + sunDirection.z * 95,
    );
    shaftMat.uniforms.uOpacity.value = baseShaftOpacity * shaftMult * 0.13;
    shaftsGroup.visible = shaftMult > 0.02 && baseShaftOpacity > 0.05;
  };

  return {
    skyMesh,
    shaftsGroup,
    sunDirection,
    applyTimePreset,
    updateTime,
    dispose: () => {
      skyGeo.dispose();
      skyMat.dispose();
      shaftGeos.forEach((g) => g.dispose());
      shaftMat.dispose();
      if (currentEnvRT) currentEnvRT.dispose();
    },
  };
}
