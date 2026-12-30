export type CameraMode =
  | 'chase'
  | 'orbit'
  | 'low'
  | 'hood'
  | 'drone'
  | 'director';

export type TimeOfDayPreset =
  | 'afternoon'
  | 'golden'
  | 'sunset'
  | 'twilight';

export type ColorGradePreset =
  | 'registan'
  | 'portra'
  | 'tealAmber'
  | 'mono';

export type CarPaintPreset =
  | 'copper'
  | 'obsidian'
  | 'ivory'
  | 'saffron'
  | 'cobalt';

export interface SimSettings {
  cameraMode: CameraMode;
  timeOfDay: TimeOfDayPreset;
  colorGrade: ColorGradePreset;
  carPaint: CarPaintPreset;
  lightsOn: boolean;
  autoDrive: boolean;
  suspensionStiffness: number; // 0.5 - 2.0 multiplier
  suspensionDamping: number; // 0.5 - 2.0 multiplier
  rideHeight: number; // -0.22 to +0.28 m offset
  sandSoftness: number; // 0.0 (firm trail) to 1.0 (deep soft dune)
  enginePower: number; // 0.6 - 1.8 multiplier
  fogDensity: number; // 0.2 - 2.0 multiplier
  motionBlur: number; // 0.0 - 1.5
  bloomStrength: number; // 0.0 - 1.4
  sunShafts: number; // 0.0 - 1.5
  audioEnabled: boolean;
}

export interface TelemetryData {
  speedKmh: number;
  gear: string;
  rpmRatio: number;
  isOnPlaya: boolean;
  airborne: boolean;
  headingDeg: number;
  surfaceTempC: number;
  activeDirectorShot: string;
  isRecording: boolean;
  recordingSeconds: number;
}

export const DEFAULT_SETTINGS: SimSettings = {
  cameraMode: 'chase',
  timeOfDay: 'golden',
  colorGrade: 'registan',
  carPaint: 'copper',
  lightsOn: true,
  autoDrive: false,
  suspensionStiffness: 1.05,
  suspensionDamping: 1.0,
  rideHeight: 0.0,
  sandSoftness: 0.62,
  enginePower: 1.15,
  fogDensity: 1.0,
  motionBlur: 0.55,
  bloomStrength: 0.65,
  sunShafts: 1.0,
  audioEnabled: false,
};

export interface CarPaintDef {
  id: CarPaintPreset;
  label: string;
  color: string;
  metalness: number;
  roughness: number;
  clearcoat: number;
  accent: string;
}

export const CAR_PAINTS: CarPaintDef[] = [
  {
    id: 'copper',
    label: 'Mirage Copper',
    color: '#c85a27',
    metalness: 0.72,
    roughness: 0.28,
    clearcoat: 1.0,
    accent: '#f5a64b',
  },
  {
    id: 'ivory',
    label: 'Thar Ivory',
    color: '#ddd0ba',
    metalness: 0.18,
    roughness: 0.3,
    clearcoat: 0.95,
    accent: '#d9692b',
  },
  {
    id: 'obsidian',
    label: 'Basalt Black',
    color: '#1e1c1a',
    metalness: 0.68,
    roughness: 0.26,
    clearcoat: 1.0,
    accent: '#f59e0b',
  },
  {
    id: 'saffron',
    label: 'Jaisalmer Gold',
    color: '#d48d28',
    metalness: 0.62,
    roughness: 0.27,
    clearcoat: 1.0,
    accent: '#2a1d14',
  },
  {
    id: 'cobalt',
    label: 'Jodhpur Blue',
    color: '#254f7a',
    metalness: 0.65,
    roughness: 0.28,
    clearcoat: 1.0,
    accent: '#f5a64b',
  },
];

export interface TimePresetDef {
  id: TimeOfDayPreset;
  label: string;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  sunColor: string;
  sunIntensity: number;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  fogColor: string;
  fogDensity: number;
  exposure: number;
  shaftOpacity: number;
  starVisibility: number;
  autoGlowStrength: number;
  surfaceTempC: number;
}

export const TIME_PRESETS: Record<TimeOfDayPreset, TimePresetDef> = {
  afternoon: {
    id: 'afternoon',
    label: 'Afternoon',
    sunElevationDeg: 38,
    sunAzimuthDeg: -115,
    sunColor: '#fff2d6',
    sunIntensity: 3.1,
    skyTop: '#2e67a3',
    skyMid: '#7cb1d9',
    skyHorizon: '#e9d3b0',
    hemiSky: '#a8cbe8',
    hemiGround: '#b58852',
    hemiIntensity: 1.05,
    fogColor: '#e2cba6',
    fogDensity: 0.0022,
    exposure: 0.98,
    shaftOpacity: 0.22,
    starVisibility: 0.0,
    autoGlowStrength: 0.65,
    surfaceTempC: 44,
  },
  golden: {
    id: 'golden',
    label: 'Golden Hour',
    sunElevationDeg: 11.5,
    sunAzimuthDeg: -128,
    sunColor: '#ffb55a',
    sunIntensity: 3.45,
    skyTop: '#2c4678',
    skyMid: '#c47952',
    skyHorizon: '#f8bd6b',
    hemiSky: '#b78fa0',
    hemiGround: '#9b6432',
    hemiIntensity: 0.88,
    fogColor: '#e09d5e',
    fogDensity: 0.0031,
    exposure: 1.08,
    shaftOpacity: 0.58,
    starVisibility: 0.05,
    autoGlowStrength: 1.15,
    surfaceTempC: 36,
  },
  sunset: {
    id: 'sunset',
    label: 'Crimson Dusk',
    sunElevationDeg: 4.5,
    sunAzimuthDeg: -135,
    sunColor: '#ff7034',
    sunIntensity: 2.95,
    skyTop: '#1d2247',
    skyMid: '#8a3a4a',
    skyHorizon: '#f2783d',
    hemiSky: '#7d4d6d',
    hemiGround: '#6b3722',
    hemiIntensity: 0.68,
    fogColor: '#c46642',
    fogDensity: 0.0038,
    exposure: 1.16,
    shaftOpacity: 0.72,
    starVisibility: 0.3,
    autoGlowStrength: 1.55,
    surfaceTempC: 29,
  },
  twilight: {
    id: 'twilight',
    label: 'Blue Hour',
    sunElevationDeg: -4.0,
    sunAzimuthDeg: -142,
    sunColor: '#9fb4e8',
    sunIntensity: 0.65,
    skyTop: '#080e24',
    skyMid: '#182447',
    skyHorizon: '#5f435a',
    hemiSky: '#3b4e7d',
    hemiGround: '#241c1a',
    hemiIntensity: 0.52,
    fogColor: '#2c273b',
    fogDensity: 0.0044,
    exposure: 1.38,
    shaftOpacity: 0.14,
    starVisibility: 1.0,
    autoGlowStrength: 2.15,
    surfaceTempC: 19,
  },
};

export interface InputState {
  forward: number; // 0..1
  backward: number; // 0..1
  left: number; // 0..1
  right: number; // 0..1
  handbrake: boolean;
  boost: boolean;
}
