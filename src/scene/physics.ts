import * as THREE from 'three';
import type { DesertTerrainSystem } from './terrain';
import type { InputState, SimSettings } from './types';
import type { VehicleRig } from './vehicle';

export interface WheelPhysicsState {
  compression: number; // 0..maxTravel
  prevCompression: number;
  grounded: boolean;
  slip: number; // 0..1
  spinAngle: number;
  worldX: number;
  worldY: number;
  worldZ: number;
  onPlaya: boolean;
}

export interface VehiclePhysicsState {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  quaternion: THREE.Quaternion;
  angularVelocity: THREE.Vector3; // local X pitch, Y yaw, Z roll
  heading: number; // radians
  steerAngle: number;
  speedMs: number;
  speedKmh: number;
  rpmRatio: number;
  gear: string;
  airborne: boolean;
  braking: boolean;
  throttle: number;
  isOnPlaya: boolean;
  driftSlip: number;
  wheels: WheelPhysicsState[];
  reset: () => void;
  step: (
    dt: number,
    elapsed: number,
    input: InputState,
    settings: SimSettings,
    terrain: DesertTerrainSystem,
    rig: VehicleRig,
    autoDriveMode: boolean,
  ) => void;
}

// Reusable scratch vectors to eliminate GC in the physics loop
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _worldCorner = new THREE.Vector3();
const _terrainNormal = new THREE.Vector3();
const _avgNormal = new THREE.Vector3();
const _targetQuat = new THREE.Quaternion();
const _yawQuat = new THREE.Quaternion();
const _tiltQuat = new THREE.Quaternion();
const _worldUp = new THREE.Vector3(0, 1, 0);

const BASE_REST_LEN = 0.56;
const MAX_TRAVEL = 0.52;
const GRAVITY = 15.8; // punchy dune jumps without floaty moon physics
const PLAYABLE_LIMIT = 86;

export function createVehiclePhysics(
  terrain: DesertTerrainSystem,
): VehiclePhysicsState {
  const position = new THREE.Vector3(0, terrain.groundHeightAt(0, 0) + 1.15, 4);
  const velocity = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const angularVelocity = new THREE.Vector3();

  let heading = 0.36; // heroic angled start facing sunset dunes & Golden Fort
  let steerAngle = 0;
  let bodyPitch = 0;
  let bodyRoll = 0;
  let pitchVel = 0;
  let rollVel = 0;

  const wheels: WheelPhysicsState[] = [0, 1, 2, 3].map(() => ({
    compression: 0.2,
    prevCompression: 0.2,
    grounded: true,
    slip: 0,
    spinAngle: 0,
    worldX: 0,
    worldY: 0,
    worldZ: 0,
    onPlaya: false,
  }));

  const state: VehiclePhysicsState = {
    position,
    velocity,
    quaternion,
    angularVelocity,
    heading,
    steerAngle: 0,
    speedMs: 0,
    speedKmh: 0,
    rpmRatio: 0.15,
    gear: '1',
    airborne: false,
    braking: false,
    throttle: 0,
    isOnPlaya: false,
    driftSlip: 0,
    wheels,

    reset: () => {
      heading = 0.36;
      state.heading = heading;
      position.set(0, terrain.groundHeightAt(0, 4) + 1.05, 4);
      velocity.set(0, 0, 0);
      angularVelocity.set(0, 0, 0);
      steerAngle = 0;
      bodyPitch = 0;
      bodyRoll = 0;
      pitchVel = 0;
      rollVel = 0;
      quaternion.setFromAxisAngle(_worldUp, heading);
      wheels.forEach((w) => {
        w.compression = 0.18;
        w.prevCompression = 0.18;
        w.slip = 0;
        w.grounded = true;
      });
    },

    step: (dt, elapsed, rawInput, settings, terrainRef, rig, autoDriveMode) => {
      const clampedDt = Math.min(dt, 0.04);

      // Optional autopilot figure-8 dune run for cinematic video recording / Auto Director
      let forwardIn = rawInput.forward;
      let backwardIn = rawInput.backward;
      let leftIn = rawInput.left;
      let rightIn = rawInput.right;
      const handbrake = rawInput.handbrake;

      if (autoDriveMode) {
        const targetX = Math.sin(elapsed * 0.24) * 44;
        const targetZ = Math.sin(elapsed * 0.48) * 34;
        const dx = targetX - position.x;
        const dz = targetZ - position.z;
        const desiredHeading = Math.atan2(-dx, -dz);
        let diff = desiredHeading - heading;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        forwardIn = 0.72;
        backwardIn = 0;
        leftIn = diff > 0.08 ? Math.min(1, diff * 1.4) : 0;
        rightIn = diff < -0.08 ? Math.min(1, -diff * 1.4) : 0;
      }

      // Compute current basis vectors
      _forward.set(-Math.sin(heading), 0, -Math.cos(heading)).normalize();
      _right.set(Math.cos(heading), 0, -Math.sin(heading)).normalize();

      const forwardSpeed = velocity.dot(_forward);
      const lateralSpeed = velocity.dot(_right);

      // Smooth steering input with speed-sensitive attenuation
      const steerTarget =
        (leftIn - rightIn) *
        (0.56 / (1 + Math.abs(forwardSpeed) * 0.022));
      steerAngle = THREE.MathUtils.damp(steerAngle, steerTarget, 9.0, clampedDt);
      state.steerAngle = steerAngle;

      // Soft dune suspension tuning from user sliders
      const springK = 36 * settings.suspensionStiffness;
      const damperC = 6.4 * settings.suspensionDamping;
      const rideOffset = settings.rideHeight;

      // Evaluate 4 wheel corners against live deformed terrain
      let groundedCount = 0;
      let totalVertAccel = -GRAVITY;
      let pitchTorque = 0;
      let rollTorque = 0;
      let playaHits = 0;
      _avgNormal.set(0, 0, 0);

      for (let i = 0; i < 4; i++) {
        const wr = rig.wheels[i];
        const ws = wheels[i];
        ws.prevCompression = ws.compression;

        // World position of wheel attachment mount
        _worldCorner
          .set(wr.restLocalPos.x, 0, wr.restLocalPos.z)
          .applyQuaternion(quaternion)
          .add(position);

        const gY = terrainRef.groundHeightAt(_worldCorner.x, _worldCorner.z);
        const wheelBottomY = _worldCorner.y - (BASE_REST_LEN + rideOffset) - wr.radius;
        const pen = gY - wheelBottomY;

        ws.worldX = _worldCorner.x;
        ws.worldZ = _worldCorner.z;
        ws.onPlaya = terrainRef.isPlayaAt(_worldCorner.x, _worldCorner.z);
        if (ws.onPlaya) playaHits++;

        if (pen > 0) {
          ws.grounded = true;
          groundedCount++;
          ws.compression = Math.min(MAX_TRAVEL + 0.14, pen);
          const compVel = (ws.compression - ws.prevCompression) / Math.max(clampedDt, 0.008);
          const cornerForce = Math.max(0, ws.compression * springK + compVel * damperC);

          // Sum vertical lift + chassis pitch/roll torque
          totalVertAccel += cornerForce * 0.25;
          pitchTorque += (wr.isFront ? 1 : -1) * cornerForce * 0.042;
          rollTorque += (wr.isLeft ? -1 : 1) * cornerForce * 0.048;

          ws.worldY = gY;
          terrainRef.groundNormalAt(_worldCorner.x, _worldCorner.z, _terrainNormal);
          _avgNormal.add(_terrainNormal);
        } else {
          ws.grounded = false;
          ws.compression = THREE.MathUtils.damp(ws.compression, 0, 12, clampedDt);
          ws.worldY = gY;
        }
      }

      // Anti-roll stabilizer bar reduces excessive tippy wobble
      const frontRollDiff = wheels[0].compression - wheels[1].compression;
      const rearRollDiff = wheels[2].compression - wheels[3].compression;
      rollTorque -= (frontRollDiff + rearRollDiff) * 0.9 * settings.suspensionStiffness;

      const onGround = groundedCount >= 1;
      state.airborne = groundedCount === 0;
      state.isOnPlaya = playaHits >= 2;

      // Vertical spring-damper integration
      velocity.y += totalVertAccel * clampedDt;
      if (onGround) {
        velocity.y *= Math.pow(0.86, clampedDt * 60);
      }
      position.y += velocity.y * clampedDt;

      // Prevent chassis bottom from clipping below sand on massive jumps
      const centerGroundY = terrainRef.groundHeightAt(position.x, position.z);
      const minChassisY = centerGroundY + 0.56 + rideOffset * 0.4;
      if (position.y < minChassisY) {
        position.y = minChassisY;
        if (velocity.y < 0) velocity.y *= -0.18;
      }

      // Drive, Braking, Sand Softness & Drift Physics
      const grip = 1.0 - settings.sandSoftness * 0.36; // softer sand = more slide
      const driveForce = 19.5 * settings.enginePower * (rawInput.boost ? 1.38 : 1.0);
      const throttle = Math.max(forwardIn, 0);
      const braking = backwardIn > 0.1 && forwardSpeed > 1.2 || handbrake;
      state.throttle = throttle;
      state.braking = braking;

      if (onGround) {
        const accel = (forwardIn - backwardIn) * driveForce;
        // Sand drag & mudflat rolling resistance
        const sandDrag =
          0.024 + settings.sandSoftness * 0.032 + (state.isOnPlaya ? 0.018 : 0);
        const aeroDrag = 0.0085 * Math.abs(forwardSpeed);

        const nextForward =
          forwardSpeed +
          (accel - forwardSpeed * (sandDrag + aeroDrag) * 9.5) * clampedDt;

        // Lateral tire grip (allows heroic rally drifting on dunes!)
        const driftFactor = handbrake ? 0.22 : state.isOnPlaya ? 0.68 : 0.86 * grip;
        const latDamp = Math.exp(-driftFactor * 7.8 * clampedDt);
        const nextLateral = lateralSpeed * latDamp;

        // Natural gravity slope pull on steep Sam Sand Dunes
        if (groundedCount > 0) {
          _avgNormal.normalize();
          velocity.x += _avgNormal.x * 6.5 * clampedDt;
          velocity.z += _avgNormal.z * 6.5 * clampedDt;
        }

        const clampedFwd = THREE.MathUtils.clamp(nextForward, -12, 34 * Math.sqrt(settings.enginePower));
        velocity.x = _forward.x * clampedFwd + _right.x * nextLateral;
        velocity.z = _forward.z * clampedFwd + _right.z * nextLateral;

        // Yaw steering response scales with speed and reverses cleanly in reverse gear
        const speedSign = forwardSpeed >= -0.4 ? 1 : -1;
        const turnRate =
          steerAngle *
          THREE.MathUtils.clamp(Math.abs(forwardSpeed) * 0.22, 0, 2.5) *
          (handbrake ? 1.48 : 1.0) *
          speedSign;
        heading += turnRate * clampedDt;
      } else {
        // Subtle mid-air drag
        velocity.x *= Math.pow(0.996, clampedDt * 60);
        velocity.z *= Math.pow(0.996, clampedDt * 60);
      }

      position.x += velocity.x * clampedDt;
      position.z += velocity.z * clampedDt;

      // Smooth soft-boundary turn-back inside the natural outer dune amphitheater
      const distFromOrigin = Math.hypot(position.x, position.z);
      if (distFromOrigin > PLAYABLE_LIMIT) {
        const pull = (distFromOrigin - PLAYABLE_LIMIT) * 2.4;
        velocity.x -= (position.x / distFromOrigin) * pull * clampedDt;
        velocity.z -= (position.z / distFromOrigin) * pull * clampedDt;
      }

      state.heading = heading;
      state.speedMs = Math.hypot(velocity.x, velocity.z);
      state.speedKmh = state.speedMs * 3.6;
      state.driftSlip = onGround
        ? THREE.MathUtils.clamp(
            Math.abs(lateralSpeed) / 7.5 +
              (handbrake ? 0.6 : 0) +
              (throttle > 0.5 && state.speedMs < 12 ? 0.45 : 0),
            0,
            1,
          )
        : 0;

      // Dynamic weight transfer: squat on accel, dive on brake, roll on cornering
      const accelSquat = -throttle * 0.065 + (braking ? 0.085 : 0);
      const cornerRoll = THREE.MathUtils.clamp(-lateralSpeed * 0.016 - steerAngle * state.speedMs * 0.008, -0.14, 0.14);

      const springBodyK = 26 * settings.suspensionStiffness;
      const dampBodyC = 6.2 * settings.suspensionDamping;
      pitchVel += ((accelSquat + pitchTorque * 0.01 - bodyPitch) * springBodyK - pitchVel * dampBodyC) * clampedDt;
      rollVel += ((cornerRoll + rollTorque * 0.01 - bodyRoll) * springBodyK - rollVel * dampBodyC) * clampedDt;
      bodyPitch = THREE.MathUtils.clamp(bodyPitch + pitchVel * clampedDt, -0.22, 0.22);
      bodyRoll = THREE.MathUtils.clamp(bodyRoll + rollVel * clampedDt, -0.24, 0.24);

      // Build smooth orientation quaternion aligned to terrain normal + heading
      _yawQuat.setFromAxisAngle(_worldUp, heading);
      if (groundedCount > 0 && _avgNormal.lengthSq() > 0.01) {
        _avgNormal.normalize();
        _tiltQuat.setFromUnitVectors(_worldUp, _avgNormal);
        _targetQuat.multiplyQuaternions(_tiltQuat, _yawQuat);
        quaternion.slerp(_targetQuat, 1 - Math.exp(-8.5 * clampedDt));
      } else {
        quaternion.slerp(_yawQuat, 1 - Math.exp(-2.0 * clampedDt));
      }

      // Compute realistic gear & RPM ratio
      const absKmh = state.speedKmh;
      if (forwardSpeed < -0.5) {
        state.gear = 'R';
        state.rpmRatio = THREE.MathUtils.clamp(0.25 + absKmh / 45, 0.2, 0.95);
      } else if (absKmh < 18) {
        state.gear = '1';
        state.rpmRatio = THREE.MathUtils.clamp(0.16 + absKmh / 24, 0.15, 0.95);
      } else if (absKmh < 38) {
        state.gear = '2';
        state.rpmRatio = THREE.MathUtils.clamp(0.32 + (absKmh - 18) / 30, 0.3, 0.95);
      } else if (absKmh < 64) {
        state.gear = '3';
        state.rpmRatio = THREE.MathUtils.clamp(0.36 + (absKmh - 38) / 40, 0.34, 0.96);
      } else if (absKmh < 92) {
        state.gear = '4';
        state.rpmRatio = THREE.MathUtils.clamp(0.4 + (absKmh - 64) / 44, 0.38, 0.98);
      } else {
        state.gear = '5';
        state.rpmRatio = THREE.MathUtils.clamp(0.48 + (absKmh - 92) / 55, 0.44, 1.0);
      }

      // Update vehicle rig transforms + live wheel articulation + terrain deformation stamping
      rig.root.position.copy(position);
      rig.root.quaternion.copy(quaternion);
      rig.bodyGroup.rotation.x = bodyPitch;
      rig.bodyGroup.rotation.z = bodyRoll;
      rig.bodyGroup.position.y = rideOffset * 0.65;

      // Grounded contact shadow directly follows terrain surface beneath chassis
      _up.set(0, 1, 0);
      terrainRef.groundNormalAt(position.x, position.z, _terrainNormal);
      rig.contactShadowMesh.position.set(position.x, centerGroundY + 0.06, position.z);
      _tiltQuat.setFromUnitVectors(_worldUp, _terrainNormal);
      rig.contactShadowMesh.quaternion.multiplyQuaternions(_tiltQuat, _yawQuat);
      const shadowHeightFade = THREE.MathUtils.clamp(1 - (position.y - centerGroundY - 0.8) * 0.16, 0.18, 0.78);
      (rig.contactShadowMesh.material as THREE.MeshBasicMaterial).opacity = shadowHeightFade;

      const headingDirX = -Math.sin(heading);
      const headingDirZ = -Math.cos(heading);

      for (let i = 0; i < 4; i++) {
        const wr = rig.wheels[i];
        const ws = wheels[i];
        const wheelSlip = ws.grounded
          ? THREE.MathUtils.clamp(
              state.driftSlip + (throttle > 0.35 && !wr.isFront ? 0.35 * settings.sandSoftness : 0),
              0,
              1,
            )
          : 0;
        ws.slip = wheelSlip;

        // Wheel spin proportional to speed + wheelspin slip in soft sand
        const spinRate =
          (forwardSpeed / wr.radius) * (1 + wheelSlip * 0.65 * throttle);
        ws.spinAngle += spinRate * clampedDt;

        // Position articulating wheel knuckle, coilover spring, and control arm
        const targetKnuckleY = -BASE_REST_LEN - rideOffset + ws.compression + 0.06;
        wr.knuckleGroup.position.y = THREE.MathUtils.clamp(targetKnuckleY, -0.82, 0.28);
        wr.knuckleGroup.rotation.y = wr.isFront ? steerAngle : 0;
        wr.spinGroup.rotation.x = -ws.spinAngle; // negative X rolls forward along -Z

        // Visually compress coilover spring & pivot control arm with travel
        const travelRatio = THREE.MathUtils.clamp(
          (0.68 - wr.knuckleGroup.position.y) / 0.85,
          0.42,
          1.32,
        );
        wr.coilMesh.scale.y = travelRatio;
        wr.coilMesh.position.y = wr.knuckleGroup.position.y + 0.18;
        wr.armMesh.rotation.z =
          (wr.isLeft ? -1 : 1) * (wr.knuckleGroup.position.y + 0.1) * 0.65;

        // Compute world contact point for tracks & particles
        wr.worldContactPos.set(
          ws.worldX,
          ws.worldY + 0.05,
          ws.worldZ,
        );

        // Stamp real-time terrain deformation wherever tires touch the sand!
        if (ws.grounded && (state.speedMs > 0.35 || wheelSlip > 0.15)) {
          terrainRef.stampTireTrack(
            ws.worldX,
            ws.worldZ,
            headingDirX,
            headingDirZ,
            wr.width * 1.15,
            THREE.MathUtils.clamp(0.45 + ws.compression * 1.2, 0.4, 1.0),
            wheelSlip,
            settings.sandSoftness,
          );
        }
      }

      terrainRef.flushDeformation();
    },
  };

  return state;
}
