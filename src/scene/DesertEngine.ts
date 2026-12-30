import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createDesertAudio, type DesertAudioSystem } from './audio';
import { createParticleSystem, type ParticleSystem } from './particles';
import { createVehiclePhysics, type VehiclePhysicsState } from './physics';
import {
  createPostProcessing,
  type PostProcessingPipeline,
} from './postprocessing';
import { createSkyAtmosphere, type SkyAtmosphereSystem } from './sky';
import { createDesertTerrain, type DesertTerrainSystem } from './terrain';
import {
  createProceduralTextures,
  type ProceduralTextureSet,
} from './textures';
import {
  CAR_PAINTS,
  TIME_PRESETS,
  type CameraMode,
  type InputState,
  type SimSettings,
  type TelemetryData,
  type TimeOfDayPreset,
} from './types';
import { createDesertVehicle, type VehicleRig } from './vehicle';

export interface DesertEngineAPI {
  updateSettings: (next: SimSettings) => void;
  setTouchInput: (patch: Partial<InputState>) => void;
  resetCar: () => void;
  smoothDunes: () => void;
  captureSnapshot: () => void;
  toggleRecording: () => boolean;
  dispose: () => void;
}

const DIRECTOR_SHOTS = [
  'Low Hero Sweep',
  'Sunset Silhouette',
  'Rear Chase Drift',
  'Aerial Drone Arc',
  'Wheel Suspension Close-Up',
];

// Reusable math scratch objects (zero GC in animation loop)
const _desiredCamPos = new THREE.Vector3();
const _desiredLookAt = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3();
const _carForward = new THREE.Vector3();
const _carRight = new THREE.Vector3();
const _sunWorldPos = new THREE.Vector3();
const _sunProj = new THREE.Vector3();
const _tmpSunColor = new THREE.Color();

export function createDesertEngine(
  container: HTMLElement,
  initialSettings: SimSettings,
  onTelemetry: (data: TelemetryData) => void,
  onContextLost: (lost: boolean) => void,
  onRecordStateChange: (recording: boolean, seconds: number) => void,
): DesertEngineAPI {
  // Detect software WebGL strictly from renderer string (per Three.js skill spec)
  const isSoftwareGl = (() => {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  })();

  const width = Math.max(1, container.clientWidth);
  const height = Math.max(1, container.clientHeight);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true, // ensures reliable snapshot capture
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = TIME_PRESETS[initialSettings.timeOfDay].exposure;
  renderer.setPixelRatio(
    isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2),
  );
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  container.appendChild(renderer.domElement);

  const handleContextLost = (e: Event) => {
    e.preventDefault();
    onContextLost(true);
  };
  const handleContextRestored = () => {
    onContextLost(false);
  };
  renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
  renderer.domElement.addEventListener(
    'webglcontextrestored',
    handleContextRestored,
  );

  // Scene & Camera
  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2(
    TIME_PRESETS[initialSettings.timeOfDay].fogColor,
    TIME_PRESETS[initialSettings.timeOfDay].fogDensity,
  );
  scene.fog = fog;
  scene.background = new THREE.Color(
    TIME_PRESETS[initialSettings.timeOfDay].fogColor,
  );

  const camera = new THREE.PerspectiveCamera(54, width / height, 0.15, 720);
  camera.position.set(-7.5, 4.4, 12.8);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.06;
  controls.maxPolarAngle = Math.PI * 0.485;
  controls.minDistance = 3.2;
  controls.maxDistance = 42;
  controls.enabled = initialSettings.cameraMode === 'orbit';

  // Build Procedural Assets
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const textures: ProceduralTextureSet = createProceduralTextures(maxAniso);

  // Sky & HDRI PMREM Environment + Volumetric Sun Shafts
  const sky: SkyAtmosphereSystem = createSkyAtmosphere();
  scene.add(sky.skyMesh);
  scene.add(sky.shaftsGroup);

  // Balanced Lighting Rig (warm Jaisalmer sun key + cool/warm hemisphere fill + subtle rim)
  const hemiLight = new THREE.HemisphereLight(0xb78fa0, 0x9b6432, 0.88);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffb55a, 3.45);
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.set(2048, 2048);
  const shadowSpan = 34;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 160;
  sunLight.shadow.bias = -0.00045;
  sunLight.shadow.normalBias = 0.035;
  sunLight.shadow.radius = 2.6;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Terrain & Real-Time Deformation System
  const terrain: DesertTerrainSystem = createDesertTerrain(
    textures,
    isSoftwareGl,
  );
  scene.add(terrain.group);

  // Hero Desert Off-Road Vehicle
  const paintDef =
    CAR_PAINTS.find((p) => p.id === initialSettings.carPaint) ?? CAR_PAINTS[0];
  const vehicle: VehicleRig = createDesertVehicle(
    textures,
    paintDef,
    isSoftwareGl,
  );
  scene.add(vehicle.root);
  scene.add(vehicle.contactShadowMesh);

  // 4-Wheel Suspension Physics
  const physics: VehiclePhysicsState = createVehiclePhysics(terrain);
  // Seed heroic initial curved tire tracks behind the spawn point so the landing shot immediately showcases real deformation!
  const seedTrack = () => {
    const startX = -10.5;
    const startZ = 22.0;
    const steps = 42;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const sx = THREE.MathUtils.lerp(startX, -0.2, t) + Math.sin(t * Math.PI) * -2.2;
      const sz = THREE.MathUtils.lerp(startZ, 4.4, t);
      const tx = 0.36;
      const tz = -0.93;
      const rx = -tz;
      const rz = tx;
      terrain.stampTireTrack(sx + rx * 0.99, sz + rz * 0.99, tx, tz, 0.42, 0.85, 0.2, 0.72);
      terrain.stampTireTrack(sx - rx * 0.99, sz - rz * 0.99, tx, tz, 0.42, 0.85, 0.2, 0.72);
    }
    terrain.flushDeformation();
  };
  seedTrack();

  // Dust Plume, Sand Roost & Mud Splatter Particle System
  const particles: ParticleSystem = createParticleSystem(textures);
  scene.add(particles.group);

  // Post-Processing (EffectComposer on GPUs; direct renderer on software WebGL)
  const postfx: PostProcessingPipeline | null = isSoftwareGl
    ? null
    : createPostProcessing(renderer, scene, camera, width, height);

  // Procedural Web Audio
  const audio: DesertAudioSystem = createDesertAudio();

  // Live Settings Ref
  let settings: SimSettings = { ...initialSettings };
  let lastTimePreset: TimeOfDayPreset | null = null;
  let lastPaintId = initialSettings.carPaint;

  const applyTimeOfDay = (id: TimeOfDayPreset) => {
    const p = TIME_PRESETS[id];
    sky.applyTimePreset(p, settings.sunShafts, renderer, scene);
    sunLight.color.set(p.sunColor);
    sunLight.intensity = p.sunIntensity;
    hemiLight.color.set(p.hemiSky);
    hemiLight.groundColor.set(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;
    fog.color.set(p.fogColor);
    fog.density = p.fogDensity * settings.fogDensity;
    (scene.background as THREE.Color).set(p.fogColor);
    renderer.toneMappingExposure = p.exposure;
    _tmpSunColor.set(p.sunColor);
    terrain.updateSunUniforms(sky.sunDirection, _tmpSunColor);
    terrain.updateLanternGlow(p.autoGlowStrength);
    lastTimePreset = id;
  };
  applyTimeOfDay(settings.timeOfDay);

  // Pre-warm shaders once on real GPU
  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  // Initial vehicle placement frame
  const zeroInput: InputState = {
    forward: 0,
    backward: 0,
    left: 0,
    right: 0,
    handbrake: false,
    boost: false,
  };
  physics.step(0.016, 0, zeroInput, settings, terrain, vehicle, false);
  vehicle.updateLights(
    settings.lightsOn,
    false,
    0,
    TIME_PRESETS[settings.timeOfDay].autoGlowStrength,
  );
  _currentLookAt.set(physics.position.x, physics.position.y + 0.9, physics.position.z);
  camera.position.set(
    physics.position.x - 5.8,
    physics.position.y + 2.45,
    physics.position.z + 6.9,
  );
  camera.lookAt(_currentLookAt);

  // --- Keyboard & Touch Input State ---
  const keys = new Set<string>();
  const touchInput: Partial<InputState> = {};

  const onKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }
    keys.add(code);
    if (code === 'KeyR') {
      physics.reset();
    }
  };
  const onKeyUp = (e: KeyboardEvent) => {
    keys.delete(e.code);
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  const readInput = (): InputState => ({
    forward:
      touchInput.forward ||
      (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0),
    backward:
      touchInput.backward ||
      (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0),
    left:
      touchInput.left ||
      (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0),
    right:
      touchInput.right ||
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0),
    handbrake: Boolean(touchInput.handbrake || keys.has('Space')),
    boost: Boolean(touchInput.boost || keys.has('ShiftLeft') || keys.has('ShiftRight')),
  });

  // --- Camera Update across 6 Cinematic Modes ---
  let lastCamMode: CameraMode = settings.cameraMode;
  const updateCamera = (dt: number, elapsed: number) => {
    const mode = settings.cameraMode;
    controls.enabled = mode === 'orbit';
    if (mode !== lastCamMode) {
      if (mode === 'orbit') {
        controls.target.set(
          physics.position.x,
          physics.position.y + 0.9,
          physics.position.z,
        );
      }
      lastCamMode = mode;
    }

    _carForward.set(-Math.sin(physics.heading), 0, -Math.cos(physics.heading));
    _carRight.set(Math.cos(physics.heading), 0, -Math.sin(physics.heading));

    // Speed-based FOV widening for exhilarating sense of velocity
    const targetFov = mode === 'hood' ? 62 : 52 + THREE.MathUtils.clamp(physics.speedKmh * 0.14, 0, 14);
    if (Math.abs(camera.fov - targetFov) > 0.05) {
      camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 4.5, dt);
      camera.updateProjectionMatrix();
    }

    if (mode === 'orbit') {
      controls.target.lerp(
        _desiredLookAt.set(
          physics.position.x,
          physics.position.y + 0.85,
          physics.position.z,
        ),
        1 - Math.exp(-8 * dt),
      );
      controls.update();
      return DIRECTOR_SHOTS[0];
    }

    let shotLabel = '';
    let dampPos = 5.5;
    let dampLook = 9.0;

    if (mode === 'chase') {
      // Hero 3/4 rear chase angled subtly to showcase the glowing vehicle, dust & dunes
      _desiredCamPos
        .copy(physics.position)
        .addScaledVector(_carForward, -7.8)
        .addScaledVector(_carRight, 2.25);
      _desiredCamPos.y = Math.max(
        terrain.groundHeightAt(_desiredCamPos.x, _desiredCamPos.z) + 1.35,
        physics.position.y + 2.85,
      );
      _desiredLookAt
        .copy(physics.position)
        .addScaledVector(_carForward, 3.8);
      _desiredLookAt.y += 0.9;
    } else if (mode === 'low') {
      _desiredCamPos
        .copy(physics.position)
        .addScaledVector(_carForward, -5.6)
        .addScaledVector(_carRight, -3.2);
      _desiredCamPos.y = Math.max(
        terrain.groundHeightAt(_desiredCamPos.x, _desiredCamPos.z) + 0.65,
        physics.position.y + 1.05,
      );
      _desiredLookAt.copy(physics.position).addScaledVector(_carForward, 1.5);
      _desiredLookAt.y += 0.7;
    } else if (mode === 'hood') {
      _desiredCamPos
        .copy(physics.position)
        .addScaledVector(_carForward, 0.35);
      _desiredCamPos.y += 1.52;
      _desiredLookAt
        .copy(physics.position)
        .addScaledVector(_carForward, 22);
      _desiredLookAt.y += 0.75;
      dampPos = 24;
      dampLook = 20;
    } else if (mode === 'drone') {
      const ang = elapsed * 0.28 + physics.heading;
      _desiredCamPos.set(
        physics.position.x + Math.sin(ang) * 14,
        physics.position.y + 7.2 + Math.sin(elapsed * 0.5) * 1.2,
        physics.position.z + Math.cos(ang) * 14,
      );
      _desiredCamPos.y = Math.max(
        _desiredCamPos.y,
        terrain.groundHeightAt(_desiredCamPos.x, _desiredCamPos.z) + 3.0,
      );
      _desiredLookAt.copy(physics.position);
      _desiredLookAt.y += 0.85;
    } else if (mode === 'director') {
      // Multi-shot cinematic auto-director sequence
      const shotIdx = Math.floor(elapsed / 7.5) % DIRECTOR_SHOTS.length;
      shotLabel = DIRECTOR_SHOTS[shotIdx];
      const shotT = (elapsed % 7.5) / 7.5;

      if (shotIdx === 0) {
        // Low Hero Sweep from front-quarter
        _desiredCamPos
          .copy(physics.position)
          .addScaledVector(_carForward, 7.6 - shotT * 3.0)
          .addScaledVector(_carRight, 4.4);
        _desiredCamPos.y = terrain.groundHeightAt(_desiredCamPos.x, _desiredCamPos.z) + 1.4;
        _desiredLookAt.copy(physics.position).add(new THREE.Vector3(0, 0.8, 0));
      } else if (shotIdx === 1) {
        // Sunset Silhouette across dune ridge
        _desiredCamPos
          .copy(physics.position)
          .addScaledVector(sky.sunDirection, -10.5);
        _desiredCamPos.y = physics.position.y + 2.1;
        _desiredLookAt.copy(physics.position).add(new THREE.Vector3(0, 1.0, 0));
      } else if (shotIdx === 2) {
        // Rear Chase Drift
        _desiredCamPos
          .copy(physics.position)
          .addScaledVector(_carForward, -8.5)
          .addScaledVector(_carRight, Math.sin(elapsed * 0.9) * 3.6);
        _desiredCamPos.y = Math.max(
          terrain.groundHeightAt(_desiredCamPos.x, _desiredCamPos.z) + 1.5,
          physics.position.y + 2.7,
        );
        _desiredLookAt.copy(physics.position).addScaledVector(_carForward, 2.5);
        _desiredLookAt.y += 0.9;
      } else if (shotIdx === 3) {
        // Aerial Drone Arc
        const a = shotT * Math.PI * 1.4 + physics.heading;
        _desiredCamPos.set(
          physics.position.x + Math.sin(a) * 18,
          physics.position.y + 9.5,
          physics.position.z + Math.cos(a) * 18,
        );
        _desiredLookAt.copy(physics.position);
      } else {
        // Wheel Suspension Close-Up
        _desiredCamPos
          .copy(physics.position)
          .addScaledVector(_carForward, -2.1)
          .addScaledVector(_carRight, 3.2);
        _desiredCamPos.y = terrain.groundHeightAt(_desiredCamPos.x, _desiredCamPos.z) + 0.85;
        _desiredLookAt
          .copy(physics.position)
          .addScaledVector(_carForward, -0.4);
        _desiredLookAt.y += 0.3;
      }
      dampPos = 4.2;
      dampLook = 7.5;
    }

    camera.position.x = THREE.MathUtils.damp(camera.position.x, _desiredCamPos.x, dampPos, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, _desiredCamPos.y, dampPos, dt);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, _desiredCamPos.z, dampPos, dt);
    _currentLookAt.x = THREE.MathUtils.damp(_currentLookAt.x, _desiredLookAt.x, dampLook, dt);
    _currentLookAt.y = THREE.MathUtils.damp(_currentLookAt.y, _desiredLookAt.y, dampLook, dt);
    _currentLookAt.z = THREE.MathUtils.damp(_currentLookAt.z, _desiredLookAt.z, dampLook, dt);
    camera.lookAt(_currentLookAt);
    return shotLabel;
  };

  // --- Video Recorder (Real MediaRecorder capturing WebGL canvas -> .webm download) ---
  let mediaRecorder: MediaRecorder | null = null;
  let recordedChunks: Blob[] = [];
  let isRecording = false;
  let recordStartMs = 0;

  const stopRecording = () => {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      mediaRecorder.stop();
    }
    isRecording = false;
    onRecordStateChange(false, 0);
  };

  const toggleRecording = (): boolean => {
    if (isRecording) {
      stopRecording();
      return false;
    }
    if (
      typeof MediaRecorder === 'undefined' ||
      !renderer.domElement.captureStream
    ) {
      return false;
    }
    try {
      const stream = renderer.domElement.captureStream(30);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      recordedChunks = [];
      mediaRecorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6000000 });
      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunks.push(ev.data);
      };
      mediaRecorder.onstop = () => {
        const blob = new Blob(recordedChunks, { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `jaisalmer-registan-${Date.now()}.webm`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      };
      mediaRecorder.start(200);
      isRecording = true;
      recordStartMs = performance.now();
      onRecordStateChange(true, 0);
      return true;
    } catch {
      return false;
    }
  };

  const captureSnapshot = () => {
    // Render fresh frame immediately before export
    if (postfx) postfx.composer.render();
    else renderer.render(scene, camera);
    const dataUrl = renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `jaisalmer-registan-${Date.now()}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  // --- Resize Handler ---
  const onResize = () => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    if (postfx) postfx.setSize(w, h);
  };
  const resizeObserver = new ResizeObserver(onResize);
  resizeObserver.observe(container);

  // --- Software WebGL Safe Pacing (`afterDraw`) ---
  let frameId = 0;
  let disposed = false;
  let lastTimestamp = performance.now();
  let elapsed = 0;
  let lastTelemetryMs = 0;

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick() {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min((now - lastTimestamp) / 1000, 0.05);
    lastTimestamp = now;
    elapsed += dt;

    // 1. Physics & Suspension Step
    const input = readInput();
    const autoDriveActive =
      settings.autoDrive ||
      (settings.cameraMode === 'director' &&
        !input.forward &&
        !input.backward &&
        !input.left &&
        !input.right);
    physics.step(dt, elapsed, input, settings, terrain, vehicle, autoDriveActive);

    // 2. Dynamic Vehicle Glow & Flag Flutter
    const preset = TIME_PRESETS[settings.timeOfDay];
    vehicle.updateLights(
      settings.lightsOn,
      physics.braking,
      physics.throttle,
      preset.autoGlowStrength,
    );
    vehicle.updateFlag(elapsed, physics.speedMs);

    // 3. Move Shadow Frustum & Key Sun Light with Vehicle
    sunLight.position
      .copy(physics.position)
      .addScaledVector(sky.sunDirection, 68);
    sunLight.target.position.copy(physics.position);
    sunLight.target.updateMatrixWorld();

    // 4. Camera Choreography
    const activeDirectorShot = updateCamera(dt, elapsed);

    // 5. Sky & Volumetric God Rays
    sky.updateTime(elapsed, camera.position, settings.sunShafts);

    // 6. Reactive Dust, Sand Roost & Mud Particles
    particles.update(
      dt,
      elapsed,
      physics,
      vehicle,
      _tmpSunColor,
      settings.sandSoftness,
      camera.position,
    );

    // 7. Audio
    audio.update(
      THREE.MathUtils.clamp(physics.speedKmh / 90, 0, 1),
      physics.rpmRatio,
      physics.driftSlip,
      physics.airborne,
    );

    // 8. Render Frame (with post-processing on real GPU)
    if (postfx) {
      // Project sun direction to screen for anamorphic lens flare
      _sunWorldPos.copy(camera.position).addScaledVector(sky.sunDirection, 300);
      _sunProj.copy(_sunWorldPos).project(camera);
      const sunInFront = _sunProj.z < 1.0 && sky.sunDirection.y > -0.04;
      const sx = _sunProj.x * 0.5 + 0.5;
      const sy = _sunProj.y * 0.5 + 0.5;
      const vis =
        sunInFront && sx > -0.2 && sx < 1.2 && sy > -0.2 && sy < 1.2
          ? Math.max(0, 1 - Math.hypot(sx - 0.5, sy - 0.5) * 0.9) * preset.shaftOpacity
          : 0;

      const speedBlur =
        THREE.MathUtils.clamp(physics.speedKmh / 115, 0, 1) *
        0.015 *
        settings.motionBlur;

      postfx.updateParams(
        settings.bloomStrength * (0.75 + preset.autoGlowStrength * 0.16),
        speedBlur,
        settings.colorGrade,
        elapsed,
        sx,
        sy,
        vis,
      );
      postfx.composer.render();
    } else {
      renderer.render(scene, camera);
    }

    // 9. Throttled Telemetry to React HUD (~10 Hz)
    if (now - lastTelemetryMs > 100) {
      lastTelemetryMs = now;
      const recSec = isRecording ? (now - recordStartMs) / 1000 : 0;
      if (isRecording) onRecordStateChange(true, recSec);

      onTelemetry({
        speedKmh: Math.round(physics.speedKmh),
        gear: physics.gear,
        rpmRatio: physics.rpmRatio,
        isOnPlaya: physics.isOnPlaya,
        airborne: physics.airborne,
        headingDeg: Math.round((((-physics.heading * 180) / Math.PI) % 360 + 360) % 360),
        surfaceTempC: preset.surfaceTempC,
        activeDirectorShot,
        isRecording,
        recordingSeconds: recSec,
      });
    }

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  tick();

  return {
    updateSettings: (next: SimSettings) => {
      settings = { ...next };
      if (next.timeOfDay !== lastTimePreset) {
        applyTimeOfDay(next.timeOfDay);
      } else {
        fog.density =
          TIME_PRESETS[next.timeOfDay].fogDensity * next.fogDensity;
      }
      if (next.carPaint !== lastPaintId) {
        const pd = CAR_PAINTS.find((p) => p.id === next.carPaint) ?? CAR_PAINTS[0];
        vehicle.applyPaint(pd);
        lastPaintId = next.carPaint;
      }
      audio.setEnabled(next.audioEnabled);
    },
    setTouchInput: (patch: Partial<InputState>) => {
      Object.assign(touchInput, patch);
    },
    resetCar: () => {
      physics.reset();
    },
    smoothDunes: () => {
      terrain.resetDeformation();
    },
    captureSnapshot,
    toggleRecording,
    dispose: () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      if (isRecording) stopRecording();
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener(
        'webglcontextlost',
        handleContextLost,
      );
      renderer.domElement.removeEventListener(
        'webglcontextrestored',
        handleContextRestored,
      );
      controls.dispose();
      audio.dispose();
      particles.dispose();
      vehicle.dispose();
      terrain.dispose();
      sky.dispose();
      textures.dispose();
      if (postfx) postfx.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
