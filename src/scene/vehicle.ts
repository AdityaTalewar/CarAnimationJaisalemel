import * as THREE from 'three';
import type { ProceduralTextureSet } from './textures';
import type { CarPaintDef } from './types';

export interface WheelRig {
  cornerIndex: number; // 0 FL, 1 FR, 2 RL, 3 RR
  isFront: boolean;
  isLeft: boolean;
  restLocalPos: THREE.Vector3;
  knuckleGroup: THREE.Group; // moves Y with suspension + steers Y on front
  spinGroup: THREE.Group; // spins X with rolling angle
  coilMesh: THREE.Mesh; // compresses vertically with suspension travel
  armMesh: THREE.Mesh; // lower control arm pivots with travel
  radius: number;
  width: number;
  worldContactPos: THREE.Vector3;
}

export interface VehicleRig {
  root: THREE.Group; // positioned & rotated by rigid-body chassis transform
  bodyGroup: THREE.Group; // subtle inner body pitch/roll visual
  wheels: WheelRig[];
  contactShadowMesh: THREE.Mesh;
  flagMesh: THREE.Mesh;
  applyPaint: (paint: CarPaintDef) => void;
  updateLights: (
    lightsOn: boolean,
    braking: boolean,
    throttle: number,
    autoGlowMult: number,
  ) => void;
  updateFlag: (elapsed: number, speedMs: number) => void;
  dispose: () => void;
}

export const WHEEL_BASE = 2.86; // front-to-rear distance (m)
export const TRACK_WIDTH = 1.98; // left-to-right distance (m)
export const WHEEL_RADIUS = 0.49;
export const WHEEL_WIDTH = 0.38;

export function createDesertVehicle(
  textures: ProceduralTextureSet,
  initialPaint: CarPaintDef,
  isSoftwareGl: boolean,
): VehicleRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(obj: T): T => {
    disposables.push(obj);
    return obj;
  };

  // --- Shared PBR Materials ---
  const paintMat = track(
    new THREE.MeshPhysicalMaterial({
      color: initialPaint.color,
      metalness: initialPaint.metalness,
      roughness: initialPaint.roughness,
      clearcoat: initialPaint.clearcoat,
      clearcoatRoughness: 0.14,
      envMapIntensity: 1.25,
    }),
  );

  const accentMat = track(
    new THREE.MeshPhysicalMaterial({
      color: initialPaint.accent,
      metalness: 0.55,
      roughness: 0.32,
      clearcoat: 0.8,
    }),
  );

  const matteArmorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1d1a18,
      map: textures.carbonTexture,
      roughness: 0.78,
      metalness: 0.25,
    }),
  );

  const brushedSteelMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x8e867c,
      roughness: 0.28,
      metalness: 0.88,
      envMapIntensity: 1.2,
    }),
  );

  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x1a2028,
      metalness: 0.1,
      roughness: 0.06,
      transmission: isSoftwareGl ? 0 : 0.35,
      transparent: true,
      opacity: isSoftwareGl ? 0.68 : 0.88,
      ior: 1.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.4,
    }),
  );

  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: textures.tireTreadAlbedo,
      normalMap: textures.tireTreadNormal,
      normalScale: new THREE.Vector2(1.5, 1.5),
      roughness: 0.9,
      metalness: 0.04,
    }),
  );

  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2a2521,
      roughness: 0.3,
      metalness: 0.85,
    }),
  );

  const springMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe6842c,
      emissive: 0x521d04,
      emissiveIntensity: 0.35,
      roughness: 0.3,
      metalness: 0.75,
    }),
  );

  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xc93424,
      roughness: 0.35,
      metalness: 0.5,
    }),
  );

  // --- Glowing Automotive Lighting Materials ---
  const headlightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfff8e6,
      emissive: 0xffe2a8,
      emissiveIntensity: 4.5,
      roughness: 0.1,
      toneMapped: false,
    }),
  );

  const haloMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffb84d,
      emissive: 0xff8c1a,
      emissiveIntensity: 3.4,
      roughness: 0.1,
      toneMapped: false,
    }),
  );

  const roofBarMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfff5dc,
      emissive: 0xffd280,
      emissiveIntensity: 4.2,
      roughness: 0.12,
      toneMapped: false,
    }),
  );

  const tailLightMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff3b2f,
      emissive: 0xff1e10,
      emissiveIntensity: 2.2,
      roughness: 0.15,
      toneMapped: false,
    }),
  );

  const underGlowMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xff8c30,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );

  const exhaustGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x47382e,
      emissive: 0xff5a18,
      emissiveIntensity: 0.2,
      roughness: 0.4,
      metalness: 0.8,
    }),
  );

  // --- 1. Sculpted Main Body Shell (ExtrudeGeometry with bevels) ---
  // Note: vehicle faces -Z forward in local space!
  const sideProfile = new THREE.Shape();
  sideProfile.moveTo(-2.15, 0.28); // rear bumper bottom
  sideProfile.lineTo(2.08, 0.28); // front bumper bottom
  sideProfile.lineTo(2.22, 0.56); // front nose slope
  sideProfile.lineTo(2.12, 0.96); // grille top
  sideProfile.lineTo(0.84, 1.05); // hood back / cowl
  sideProfile.lineTo(0.32, 1.62); // windshield top
  sideProfile.lineTo(-1.35, 1.62); // cabin roofline
  sideProfile.lineTo(-1.98, 1.08); // fastback rally rear hatch
  sideProfile.lineTo(-2.22, 0.72); // rear tail ledge
  sideProfile.closePath();

  const bodyGeo = track(
    new THREE.ExtrudeGeometry(sideProfile, {
      depth: 1.68,
      bevelEnabled: true,
      bevelThickness: 0.11,
      bevelSize: 0.08,
      bevelSegments: 4,
    }),
  );
  bodyGeo.center();
  // Rotate so shape +X (nose) maps to local -Z (forward)
  bodyGeo.rotateY(Math.PI / 2);
  const bodyMesh = new THREE.Mesh(bodyGeo, paintMat);
  bodyMesh.position.set(0, 0.76, 0.02);
  bodyMesh.castShadow = !isSoftwareGl;
  bodyMesh.receiveShadow = true;
  bodyGroup.add(bodyMesh);

  // Underbody armored chassis tub
  const tubGeo = track(new THREE.BoxGeometry(1.42, 0.28, 3.85));
  const tubMesh = new THREE.Mesh(tubGeo, matteArmorMat);
  tubMesh.position.set(0, 0.18, 0);
  tubMesh.castShadow = !isSoftwareGl;
  bodyGroup.add(tubMesh);

  // Front aluminum bash / skid plate
  const skidGeo = track(new THREE.BoxGeometry(1.36, 0.08, 0.85));
  const skidMesh = new THREE.Mesh(skidGeo, brushedSteelMat);
  skidMesh.position.set(0, 0.14, -2.02);
  skidMesh.rotation.x = 0.56;
  skidMesh.castShadow = !isSoftwareGl;
  bodyGroup.add(skidMesh);

  // Rear diffuser & twin exhaust tips
  const diffGeo = track(new THREE.BoxGeometry(1.48, 0.22, 0.36));
  const diffMesh = new THREE.Mesh(diffGeo, matteArmorMat);
  diffMesh.position.set(0, 0.26, 2.15);
  bodyGroup.add(diffMesh);

  const exhaustGeo = track(new THREE.CylinderGeometry(0.065, 0.075, 0.32, 12));
  exhaustGeo.rotateX(Math.PI / 2);
  [-0.48, 0.48].forEach((ex) => {
    const tip = new THREE.Mesh(exhaustGeo, exhaustGlowMat);
    tip.position.set(ex, 0.22, 2.28);
    bodyGroup.add(tip);
  });

  // Hood power bulge & racing vent scoop
  const scoopGeo = track(new THREE.BoxGeometry(0.92, 0.12, 1.05));
  const scoop = new THREE.Mesh(scoopGeo, matteArmorMat);
  scoop.position.set(0, 0.87, -1.36);
  scoop.rotation.x = -0.06;
  scoop.castShadow = !isSoftwareGl;
  bodyGroup.add(scoop);

  // Accent rally stripe across hood and roof
  const stripeGeo = track(new THREE.BoxGeometry(0.24, 0.025, 1.28));
  const hoodStripe = new THREE.Mesh(stripeGeo, accentMat);
  hoodStripe.position.set(0, 0.94, -1.34);
  hoodStripe.rotation.x = -0.06;
  bodyGroup.add(hoodStripe);

  // Flared matte wheel arches (all 4 corners)
  const archGeo = track(new THREE.BoxGeometry(0.28, 0.42, 1.18));
  const archCoords: [number, number][] = [
    [-0.94, -WHEEL_BASE * 0.5],
    [0.94, -WHEEL_BASE * 0.5],
    [-0.94, WHEEL_BASE * 0.5],
    [0.94, WHEEL_BASE * 0.5],
  ];
  archCoords.forEach(([ax, az]) => {
    const arch = new THREE.Mesh(archGeo, matteArmorMat);
    arch.position.set(ax, 0.52, az);
    arch.castShadow = !isSoftwareGl;
    bodyGroup.add(arch);
  });

  // Side rock sliders / armor steps
  const sliderGeo = track(new THREE.BoxGeometry(0.18, 0.08, 1.72));
  [-0.96, 0.96].forEach((sx) => {
    const slider = new THREE.Mesh(sliderGeo, matteArmorMat);
    slider.position.set(sx, 0.18, 0);
    bodyGroup.add(slider);
  });

  // --- 2. Tinted Optical Glass Cabin & Side Windows ---
  const windshieldGeo = track(new THREE.BoxGeometry(1.56, 0.58, 0.06));
  const windshield = new THREE.Mesh(windshieldGeo, glassMat);
  windshield.position.set(0, 1.22, -0.64);
  windshield.rotation.x = -0.78;
  bodyGroup.add(windshield);

  const sideWinGeo = track(new THREE.BoxGeometry(0.05, 0.42, 1.38));
  [-0.89, 0.89].forEach((wx) => {
    const sw = new THREE.Mesh(sideWinGeo, glassMat);
    sw.position.set(wx, 1.22, 0.24);
    bodyGroup.add(sw);
  });

  const rearWinGeo = track(new THREE.BoxGeometry(1.42, 0.44, 0.06));
  const rearWin = new THREE.Mesh(rearWinGeo, glassMat);
  rearWin.position.set(0, 1.24, 1.38);
  rearWin.rotation.x = 0.72;
  bodyGroup.add(rearWin);

  // --- 3. Front Armored Bull Bar, Winch & Recovery Shackles ---
  const bumperGeo = track(new THREE.BoxGeometry(1.88, 0.24, 0.28));
  const frontBumper = new THREE.Mesh(bumperGeo, matteArmorMat);
  frontBumper.position.set(0, 0.36, -2.26);
  frontBumper.castShadow = !isSoftwareGl;
  bodyGroup.add(frontBumper);

  const barCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.62, 0.44, -2.32),
    new THREE.Vector3(-0.48, 0.84, -2.36),
    new THREE.Vector3(0.48, 0.84, -2.36),
    new THREE.Vector3(0.62, 0.44, -2.32),
  ]);
  const bullBarGeo = track(new THREE.TubeGeometry(barCurve, 24, 0.045, 8, false));
  const bullBar = new THREE.Mesh(bullBarGeo, brushedSteelMat);
  bullBar.castShadow = !isSoftwareGl;
  bodyGroup.add(bullBar);

  // Front tow shackles (bright burnt-orange steel)
  const shackleGeo = track(new THREE.TorusGeometry(0.065, 0.02, 8, 12));
  [-0.58, 0.58].forEach((sx) => {
    const shackle = new THREE.Mesh(shackleGeo, caliperMat);
    shackle.position.set(sx, 0.34, -2.42);
    bodyGroup.add(shackle);
  });

  // Grille slats
  const grilleGeo = track(new THREE.BoxGeometry(1.22, 0.34, 0.08));
  const grille = new THREE.Mesh(grilleGeo, matteArmorMat);
  grille.position.set(0, 0.68, -2.2);
  bodyGroup.add(grille);

  // --- 4. Glowing LED Headlights, Amber DRL Halos & Roof Light Bar ---
  const headlightHousingGeo = track(new THREE.CylinderGeometry(0.135, 0.145, 0.1, 18));
  headlightHousingGeo.rotateX(Math.PI / 2);
  const headlightLensGeo = track(new THREE.CircleGeometry(0.1, 16));
  const haloRingGeo = track(new THREE.TorusGeometry(0.118, 0.018, 8, 22));

  [-0.64, 0.64].forEach((hx) => {
    const housing = new THREE.Mesh(headlightHousingGeo, matteArmorMat);
    housing.position.set(hx, 0.72, -2.18);
    bodyGroup.add(housing);

    const lens = new THREE.Mesh(headlightLensGeo, headlightMat);
    lens.position.set(hx, 0.72, -2.238);
    lens.rotation.y = Math.PI;
    bodyGroup.add(lens);

    const halo = new THREE.Mesh(haloRingGeo, haloMat);
    halo.position.set(hx, 0.72, -2.24);
    bodyGroup.add(halo);
  });

  // Roof expedition rack & LED light bar
  const rackRailGeo = track(new THREE.BoxGeometry(0.06, 0.06, 1.56));
  [-0.66, 0.66].forEach((rx) => {
    const rail = new THREE.Mesh(rackRailGeo, matteArmorMat);
    rail.position.set(rx, 1.56, 0.38);
    bodyGroup.add(rail);
  });

  const barHousingGeo = track(new THREE.BoxGeometry(1.42, 0.1, 0.1));
  const barHousing = new THREE.Mesh(barHousingGeo, matteArmorMat);
  barHousing.position.set(0, 1.58, -0.36);
  bodyGroup.add(barHousing);

  const barLensGeo = track(new THREE.BoxGeometry(1.32, 0.065, 0.03));
  const barLens = new THREE.Mesh(barLensGeo, roofBarMat);
  barLens.position.set(0, 1.58, -0.415);
  bodyGroup.add(barLens);

  // Rear glowing LED taillight bar + brake segments
  const tailBarGeo = track(new THREE.BoxGeometry(1.66, 0.09, 0.05));
  const tailBar = new THREE.Mesh(tailBarGeo, tailLightMat);
  tailBar.position.set(0, 0.86, 2.22);
  bodyGroup.add(tailBar);

  // --- 5. Rooftop Spare Tire, Sand Recovery Boards & Jerry Can ---
  const spareGeo = track(new THREE.CylinderGeometry(0.38, 0.38, 0.24, 20));
  spareGeo.rotateX(Math.PI / 2);
  const spareTire = new THREE.Mesh(spareGeo, tireMat);
  spareTire.position.set(0, 1.05, 1.88);
  spareTire.rotation.x = 0.68;
  spareTire.castShadow = !isSoftwareGl;
  bodyGroup.add(spareTire);

  const recoveryGeo = track(new THREE.BoxGeometry(0.32, 0.05, 0.96));
  [-0.48, 0.48].forEach((bx) => {
    const board = new THREE.Mesh(recoveryGeo, accentMat);
    board.position.set(bx, 1.62, 0.38);
    bodyGroup.add(board);
  });

  const jerryGeo = track(new THREE.BoxGeometry(0.24, 0.26, 0.4));
  const jerryCan = new THREE.Mesh(jerryGeo, caliperMat);
  jerryCan.position.set(0, 1.68, 0.68);
  bodyGroup.add(jerryCan);

  // Exterior tubular roll-cage pillars
  const cageCurveL = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.78, 0.94, -0.82),
    new THREE.Vector3(-0.74, 1.54, -0.32),
    new THREE.Vector3(-0.74, 1.54, 1.05),
    new THREE.Vector3(-0.78, 0.9, 1.72),
  ]);
  const cageCurveR = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.78, 0.94, -0.82),
    new THREE.Vector3(0.74, 1.54, -0.32),
    new THREE.Vector3(0.74, 1.54, 1.05),
    new THREE.Vector3(0.78, 0.9, 1.72),
  ]);
  const cageGeoL = track(new THREE.TubeGeometry(cageCurveL, 20, 0.036, 8, false));
  const cageGeoR = track(new THREE.TubeGeometry(cageCurveR, 20, 0.036, 8, false));
  bodyGroup.add(new THREE.Mesh(cageGeoL, matteArmorMat));
  bodyGroup.add(new THREE.Mesh(cageGeoR, matteArmorMat));

  // Whip antenna + fluttering red desert dune flag
  const whipGeo = track(new THREE.CylinderGeometry(0.012, 0.022, 1.85, 6));
  const whip = new THREE.Mesh(whipGeo, matteArmorMat);
  whip.position.set(0.78, 1.85, 1.92);
  bodyGroup.add(whip);

  const flagGeo = track(new THREE.PlaneGeometry(0.56, 0.34, 8, 2));
  flagGeo.translate(0.28, 0, 0);
  const flagMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe64123,
      emissive: 0x5c1406,
      emissiveIntensity: 0.25,
      roughness: 0.85,
      side: THREE.DoubleSide,
    }),
  );
  const flagMesh = new THREE.Mesh(flagGeo, flagMat);
  flagMesh.position.set(0.78, 2.6, 1.92);
  bodyGroup.add(flagMesh);

  // --- 6. Real Forward Headlight SpotLights & Volumetric Dust Beam Cones ---
  const headSpotL = new THREE.SpotLight(0xffdfb0, 14, 52, Math.PI / 6.2, 0.58, 1.4);
  headSpotL.position.set(-0.62, 0.78, -2.25);
  headSpotL.target.position.set(-0.5, -0.4, -18);
  bodyGroup.add(headSpotL);
  bodyGroup.add(headSpotL.target);

  const headSpotR = new THREE.SpotLight(0xffdfb0, 14, 52, Math.PI / 6.2, 0.58, 1.4);
  headSpotR.position.set(0.62, 0.78, -2.25);
  headSpotR.target.position.set(0.5, -0.4, -18);
  bodyGroup.add(headSpotR);
  bodyGroup.add(headSpotR.target);

  // Volumetric headlight glow cones piercing through evening dust
  const beamGeo = track(new THREE.ConeGeometry(2.1, 14, 16, 1, true));
  beamGeo.translate(0, -7, 0);
  beamGeo.rotateX(Math.PI / 2);
  const beamMat = track(
    new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#ffd996') },
        uOpacity: { value: 0.11 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float fade = pow(vUv.y, 1.8) * (1.0 - smoothstep(0.85, 1.0, vUv.y));
          gl_FragColor = vec4(uColor, fade * uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  [-0.64, 0.64].forEach((bx) => {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(bx, 0.72, -2.25);
    beam.rotation.x = -0.14;
    bodyGroup.add(beam);
  });

  // Subtle warm amber underbody glow plane (vehicle desert glow!)
  const glowPlaneGeo = track(new THREE.PlaneGeometry(2.2, 3.8));
  glowPlaneGeo.rotateX(-Math.PI / 2);
  const underGlowPlane = new THREE.Mesh(glowPlaneGeo, underGlowMat);
  underGlowPlane.position.set(0, 0.04, 0);
  bodyGroup.add(underGlowPlane);

  // --- 7. 4 Independent Articulating Wheels with Coilover Suspension ---
  const tireGeo = track(
    new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, WHEEL_WIDTH, 28, 1),
  );
  tireGeo.rotateZ(Math.PI / 2);
  const sidewallGeo = track(new THREE.TorusGeometry(WHEEL_RADIUS * 0.78, 0.1, 10, 24));
  sidewallGeo.rotateY(Math.PI / 2);
  const rimGeo = track(new THREE.CylinderGeometry(0.28, 0.28, WHEEL_WIDTH + 0.02, 16));
  rimGeo.rotateZ(Math.PI / 2);
  const beadlockGeo = track(new THREE.TorusGeometry(0.27, 0.032, 8, 18));
  beadlockGeo.rotateY(Math.PI / 2);
  const spokeGeo = track(new THREE.BoxGeometry(0.06, 0.46, 0.06));
  const rotorGeo = track(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 16));
  rotorGeo.rotateZ(Math.PI / 2);
  const calGeo = track(new THREE.BoxGeometry(0.08, 0.16, 0.11));

  // Helical coilover spring geometry
  const springPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 36; i++) {
    const t = i / 36;
    const ang = t * Math.PI * 10;
    springPts.push(new THREE.Vector3(Math.cos(ang) * 0.075, t * 0.52, Math.sin(ang) * 0.075));
  }
  const coilCurve = new THREE.CatmullRomCurve3(springPts);
  const coilGeo = track(new THREE.TubeGeometry(coilCurve, 44, 0.018, 6, false));
  const armGeo = track(new THREE.BoxGeometry(0.68, 0.06, 0.18));

  const wheelDefs = [
    { cornerIndex: 0, isFront: true, isLeft: true, x: -TRACK_WIDTH * 0.5, z: -WHEEL_BASE * 0.5 },
    { cornerIndex: 1, isFront: true, isLeft: false, x: TRACK_WIDTH * 0.5, z: -WHEEL_BASE * 0.5 },
    { cornerIndex: 2, isFront: false, isLeft: true, x: -TRACK_WIDTH * 0.5, z: WHEEL_BASE * 0.5 },
    { cornerIndex: 3, isFront: false, isLeft: false, x: TRACK_WIDTH * 0.5, z: WHEEL_BASE * 0.5 },
  ];

  const wheels: WheelRig[] = wheelDefs.map((wd) => {
    const restLocalPos = new THREE.Vector3(wd.x, -0.02, wd.z);
    const knuckleGroup = new THREE.Group();
    knuckleGroup.position.copy(restLocalPos);
    root.add(knuckleGroup);

    const spinGroup = new THREE.Group();
    knuckleGroup.add(spinGroup);

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = !isSoftwareGl;
    tire.receiveShadow = true;
    spinGroup.add(tire);

    const sideOut = wd.isLeft ? -WHEEL_WIDTH * 0.48 : WHEEL_WIDTH * 0.48;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    spinGroup.add(rim);

    const beadlock = new THREE.Mesh(beadlockGeo, accentMat);
    beadlock.position.x = sideOut * 1.02;
    spinGroup.add(beadlock);

    for (let s = 0; s < 3; s++) {
      const spoke = new THREE.Mesh(spokeGeo, brushedSteelMat);
      spoke.position.x = sideOut * 0.92;
      spoke.rotation.x = (s / 3) * Math.PI;
      spinGroup.add(spoke);
    }

    const rotor = new THREE.Mesh(rotorGeo, brushedSteelMat);
    rotor.position.x = wd.isLeft ? 0.14 : -0.14;
    knuckleGroup.add(rotor);

    const cal = new THREE.Mesh(calGeo, caliperMat);
    cal.position.set(wd.isLeft ? 0.16 : -0.16, 0.08, 0.12);
    knuckleGroup.add(cal);

    // Visible coilover shock absorber mounted between chassis fender and knuckle
    const coilMesh = new THREE.Mesh(coilGeo, springMat);
    coilMesh.position.set(wd.isLeft ? -0.68 : 0.68, 0.02, wd.z);
    root.add(coilMesh);

    // Lower A-arm control arm
    const armMesh = new THREE.Mesh(armGeo, matteArmorMat);
    armMesh.position.set(wd.isLeft ? -0.58 : 0.58, 0.0, wd.z);
    root.add(armMesh);

    return {
      cornerIndex: wd.cornerIndex,
      isFront: wd.isFront,
      isLeft: wd.isLeft,
      restLocalPos,
      knuckleGroup,
      spinGroup,
      coilMesh,
      armMesh,
      radius: WHEEL_RADIUS,
      width: WHEEL_WIDTH,
      worldContactPos: new THREE.Vector3(),
    };
  });

  // --- 8. Soft Grounded Contact Shadow Plane ---
  const csGeo = track(new THREE.PlaneGeometry(3.4, 5.6));
  csGeo.rotateX(-Math.PI / 2);
  const csMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const contactShadowMesh = new THREE.Mesh(csGeo, csMat);
  contactShadowMesh.renderOrder = 2;

  const applyPaint = (paint: CarPaintDef) => {
    paintMat.color.set(paint.color);
    paintMat.metalness = paint.metalness;
    paintMat.roughness = paint.roughness;
    paintMat.clearcoat = paint.clearcoat;
    accentMat.color.set(paint.accent);
  };

  const updateLights = (
    lightsOn: boolean,
    braking: boolean,
    throttle: number,
    autoGlowMult: number,
  ) => {
    const onVal = lightsOn ? 1 : 0.08;
    headlightMat.emissiveIntensity = (lightsOn ? 4.4 : 0.15) * (0.75 + autoGlowMult * 0.4);
    haloMat.emissiveIntensity = (lightsOn ? 3.2 : 0.35) * (0.8 + autoGlowMult * 0.35);
    roofBarMat.emissiveIntensity = (lightsOn ? 4.1 : 0.1) * (0.75 + autoGlowMult * 0.45);
    tailLightMat.emissiveIntensity = braking
      ? 5.2
      : (lightsOn ? 2.1 : 0.45) * (0.75 + autoGlowMult * 0.4);

    headSpotL.intensity = lightsOn ? 16 * autoGlowMult : 0;
    headSpotR.intensity = lightsOn ? 16 * autoGlowMult : 0;
    beamMat.uniforms.uOpacity.value = onVal * Math.min(0.22, 0.055 * autoGlowMult);
    underGlowMat.opacity = lightsOn ? Math.min(0.45, 0.16 * autoGlowMult) : 0.0;
    exhaustGlowMat.emissiveIntensity = 0.2 + throttle * 1.45;
  };

  const baseFlagPos = (flagMesh.geometry.attributes.position as THREE.BufferAttribute).array.slice(0) as Float32Array;
  const updateFlag = (elapsed: number, speedMs: number) => {
    const pos = flagMesh.geometry.attributes.position as THREE.BufferAttribute;
    const flutterAmp = 0.03 + Math.min(speedMs / 25, 1) * 0.12;
    const freq = 6 + speedMs * 0.55;
    for (let i = 0; i < pos.count; i++) {
      const bx = baseFlagPos[i * 3];
      const by = baseFlagPos[i * 3 + 1];
      const wave = Math.sin(bx * 8 - elapsed * freq) * bx * flutterAmp * 2.1;
      pos.setZ(i, wave);
      pos.setY(i, by + Math.cos(bx * 6 - elapsed * freq * 0.7) * bx * 0.04);
    }
    pos.needsUpdate = true;
    flagMesh.geometry.computeVertexNormals();
  };

  return {
    root,
    bodyGroup,
    wheels,
    contactShadowMesh,
    flagMesh,
    applyPaint,
    updateLights,
    updateFlag,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
