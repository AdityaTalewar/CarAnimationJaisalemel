import {
  Camera,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Lightbulb,
  LightbulbOff,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Video,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { useState } from 'react';
import {
  CAR_PAINTS,
  TIME_PRESETS,
  type CameraMode,
  type ColorGradePreset,
  type SimSettings,
  type TelemetryData,
  type TimeOfDayPreset,
} from '../scene/types';

type DockTab = 'scene' | 'suspension' | 'cinema' | 'capture';

interface ControlDockProps {
  settings: SimSettings;
  telemetry: TelemetryData;
  onChange: (patch: Partial<SimSettings>) => void;
  onResetCar: () => void;
  onSmoothDunes: () => void;
  onCaptureSnapshot: () => void;
  onToggleRecording: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

const CAMERA_MODES: { id: CameraMode; label: string }[] = [
  { id: 'chase', label: 'Chase' },
  { id: 'orbit', label: 'Orbit' },
  { id: 'low', label: 'Low Dune' },
  { id: 'hood', label: 'Hood' },
  { id: 'drone', label: 'Drone' },
  { id: 'director', label: 'Director' },
];

const TIME_MODES: TimeOfDayPreset[] = [
  'afternoon',
  'golden',
  'sunset',
  'twilight',
];

const GRADE_MODES: { id: ColorGradePreset; label: string }[] = [
  { id: 'registan', label: 'Registan' },
  { id: 'portra', label: 'Portra' },
  { id: 'tealAmber', label: 'Teal & Amber' },
  { id: 'mono', label: 'Mono' },
];

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function ControlDock({
  settings,
  telemetry,
  onChange,
  onResetCar,
  onSmoothDunes,
  onCaptureSnapshot,
  onToggleRecording,
  collapsed,
  onToggleCollapse,
}: ControlDockProps) {
  const [activeTab, setActiveTab] = useState<DockTab | null>(null);

  const toggleTab = (tab: DockTab) => {
    setActiveTab((prev) => (prev === tab ? null : tab));
  };

  return (
    <div
      className={`pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center px-4 pb-4 transition-transform duration-300 ease-out ${
        collapsed ? 'translate-y-[calc(100%-44px)]' : 'translate-y-0'
      }`}
    >
      {/* Top Edge Collapse / Expand Toggle */}
      <button
        type="button"
        onClick={onToggleCollapse}
        className="pointer-events-auto mb-1.5 flex items-center gap-1.5 rounded-t-lg border border-b-0 border-[#f5ede2]/15 bg-[#120d09]/92 px-3.5 py-1 text-[11px] font-medium tracking-wide text-[#f5ede2]/80 transition-colors hover:text-[#f5a64b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#f5a64b]"
        title="Toggle controls (H)"
      >
        {collapsed ? (
          <>
            <ChevronUp className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">Show Controls</span>
          </>
        ) : (
          <>
            <ChevronDown className="h-3.5 w-3.5" />
            <span className="whitespace-nowrap">Hide Controls</span>
          </>
        )}
      </button>

      {/* Main Dock Shell — Solid translucent dark desert obsidian (NO backdrop-filter over WebGL) */}
      <div className="pointer-events-auto w-full max-w-[940px] rounded-xl border border-[#f5ede2]/14 bg-[#120d09]/92 shadow-[0_14px_40px_rgba(0,0,0,0.55)]">
        {/* Expandable Sub-Panel Drawer */}
        {activeTab === 'scene' && (
          <div className="grid gap-4 border-b border-[#f5ede2]/10 px-4 py-3.5 md:grid-cols-3">
            {/* Lighting Time Presets */}
            <div>
              <div className="mb-2 text-[11px] font-medium text-[#f5ede2]/55">
                Lighting
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {TIME_MODES.map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onChange({ timeOfDay: id })}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      settings.timeOfDay === id
                        ? 'bg-[#f5a64b] text-[#140e09]'
                        : 'bg-[#f5ede2]/7 text-[#f5ede2]/80 hover:bg-[#f5ede2]/14'
                    }`}
                  >
                    {TIME_PRESETS[id].label}
                  </button>
                ))}
              </div>
            </div>

            {/* Vehicle Paint Swatches */}
            <div>
              <div className="mb-2 text-[11px] font-medium text-[#f5ede2]/55">
                Finish
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {CAR_PAINTS.map((p) => {
                  const active = settings.carPaint === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onChange({ carPaint: p.id })}
                      aria-label={p.label}
                      title={p.label}
                      className={`h-7 w-7 rounded-full border-2 transition-transform hover:scale-110 ${
                        active ? 'border-[#f5a64b] scale-110' : 'border-[#f5ede2]/25'
                      }`}
                      style={{ backgroundColor: p.color }}
                    />
                  );
                })}
              </div>
              <div className="mt-2 text-[11px] text-[#f5ede2]/60">
                {CAR_PAINTS.find((p) => p.id === settings.carPaint)?.label}
              </div>
            </div>

            {/* Quick Scene Actions */}
            <div>
              <div className="mb-2 text-[11px] font-medium text-[#f5ede2]/55">
                Sandbox
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onChange({ lightsOn: !settings.lightsOn })}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    settings.lightsOn
                      ? 'bg-[#f5a64b]/20 text-[#f5a64b]'
                      : 'bg-[#f5ede2]/7 text-[#f5ede2]/70 hover:bg-[#f5ede2]/14'
                  }`}
                >
                  {settings.lightsOn ? (
                    <Lightbulb className="h-3.5 w-3.5" />
                  ) : (
                    <LightbulbOff className="h-3.5 w-3.5" />
                  )}
                  Lights
                </button>
                <button
                  type="button"
                  onClick={() => onChange({ autoDrive: !settings.autoDrive })}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    settings.autoDrive
                      ? 'bg-[#f5a64b] text-[#140e09]'
                      : 'bg-[#f5ede2]/7 text-[#f5ede2]/80 hover:bg-[#f5ede2]/14'
                  }`}
                >
                  <Play className="h-3.5 w-3.5" />
                  Auto Drive
                </button>
                <button
                  type="button"
                  onClick={onResetCar}
                  className="flex items-center gap-1.5 rounded-md bg-[#f5ede2]/7 px-2.5 py-1.5 text-xs font-medium text-[#f5ede2]/80 whitespace-nowrap hover:bg-[#f5ede2]/14"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Car
                </button>
                <button
                  type="button"
                  onClick={onSmoothDunes}
                  className="flex items-center gap-1.5 rounded-md bg-[#f5ede2]/7 px-2.5 py-1.5 text-xs font-medium text-[#f5ede2]/80 whitespace-nowrap hover:bg-[#f5ede2]/14"
                >
                  <Wind className="h-3.5 w-3.5" />
                  Smooth Dunes
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'suspension' && (
          <div className="grid gap-x-6 gap-y-3 border-b border-[#f5ede2]/10 px-4 py-3.5 sm:grid-cols-2 md:grid-cols-5">
            <SliderField
              label="Stiffness"
              value={settings.suspensionStiffness}
              display={`${settings.suspensionStiffness.toFixed(2)}×`}
              min={0.5}
              max={2.0}
              step={0.05}
              onChange={(v) => onChange({ suspensionStiffness: v })}
            />
            <SliderField
              label="Damping"
              value={settings.suspensionDamping}
              display={`${settings.suspensionDamping.toFixed(2)}×`}
              min={0.5}
              max={2.0}
              step={0.05}
              onChange={(v) => onChange({ suspensionDamping: v })}
            />
            <SliderField
              label="Ride Height"
              value={settings.rideHeight}
              display={`${settings.rideHeight >= 0 ? '+' : ''}${Math.round(settings.rideHeight * 100)} cm`}
              min={-0.2}
              max={0.26}
              step={0.01}
              onChange={(v) => onChange({ rideHeight: v })}
            />
            <SliderField
              label="Sand Softness"
              value={settings.sandSoftness}
              display={`${Math.round(settings.sandSoftness * 100)}%`}
              min={0.0}
              max={1.0}
              step={0.02}
              onChange={(v) => onChange({ sandSoftness: v })}
            />
            <SliderField
              label="Engine Power"
              value={settings.enginePower}
              display={`${settings.enginePower.toFixed(2)}×`}
              min={0.6}
              max={1.8}
              step={0.05}
              onChange={(v) => onChange({ enginePower: v })}
            />
          </div>
        )}

        {activeTab === 'cinema' && (
          <div className="grid gap-4 border-b border-[#f5ede2]/10 px-4 py-3.5 md:grid-cols-5">
            <SliderField
              label="Motion Blur"
              value={settings.motionBlur}
              display={`${Math.round(settings.motionBlur * 100)}%`}
              min={0}
              max={1.5}
              step={0.05}
              onChange={(v) => onChange({ motionBlur: v })}
            />
            <SliderField
              label="Fog & Haze"
              value={settings.fogDensity}
              display={`${settings.fogDensity.toFixed(1)}×`}
              min={0.2}
              max={2.0}
              step={0.1}
              onChange={(v) => onChange({ fogDensity: v })}
            />
            <SliderField
              label="Glow Bloom"
              value={settings.bloomStrength}
              display={`${settings.bloomStrength.toFixed(2)}`}
              min={0}
              max={1.3}
              step={0.05}
              onChange={(v) => onChange({ bloomStrength: v })}
            />
            <SliderField
              label="Sun Shafts"
              value={settings.sunShafts}
              display={`${Math.round(settings.sunShafts * 100)}%`}
              min={0}
              max={1.5}
              step={0.05}
              onChange={(v) => onChange({ sunShafts: v })}
            />
            <div>
              <div className="mb-2 text-[11px] font-medium text-[#f5ede2]/55">
                Color Grade
              </div>
              <div className="grid grid-cols-2 gap-1">
                {GRADE_MODES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => onChange({ colorGrade: g.id })}
                    className={`rounded px-1.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                      settings.colorGrade === g.id
                        ? 'bg-[#f5a64b] text-[#140e09]'
                        : 'bg-[#f5ede2]/7 text-[#f5ede2]/80 hover:bg-[#f5ede2]/14'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'capture' && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f5ede2]/10 px-4 py-3.5">
            <div className="text-xs text-[#f5ede2]/70">
              Record a high-bitrate WebM clip directly from the 3D scene or save a still frame. Pair with Director camera for automatic cinematic cuts.
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onCaptureSnapshot}
                className="flex items-center gap-1.5 rounded-md bg-[#f5ede2]/10 px-3.5 py-2 text-xs font-medium text-[#f5ede2] whitespace-nowrap transition-colors hover:bg-[#f5ede2]/18"
              >
                <Camera className="h-3.5 w-3.5" />
                Save Frame
              </button>
              <button
                type="button"
                onClick={onToggleRecording}
                className={`flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                  telemetry.isRecording
                    ? 'bg-[#d9432b] text-white hover:bg-[#c13520]'
                    : 'bg-[#f5a64b] text-[#140e09] hover:bg-[#ffb661]'
                }`}
              >
                {telemetry.isRecording ? (
                  <>
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Stop · {formatSeconds(telemetry.recordingSeconds)}
                  </>
                ) : (
                  <>
                    <Video className="h-3.5 w-3.5" />
                    Record Video
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Single Compact Primary Dock Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          {/* Left: Camera Angle Selector */}
          <div className="flex items-center gap-1 overflow-x-auto">
            {CAMERA_MODES.map((cam) => (
              <button
                key={cam.id}
                type="button"
                onClick={() => onChange({ cameraMode: cam.id })}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  settings.cameraMode === cam.id
                    ? 'bg-[#f5a64b] text-[#140e09]'
                    : 'text-[#f5ede2]/75 hover:bg-[#f5ede2]/10 hover:text-[#f5ede2]'
                }`}
              >
                {cam.label}
              </button>
            ))}
          </div>

          {/* Right: Drawer Tabs + Audio */}
          <div className="flex items-center gap-1">
            <DockTabButton
              active={activeTab === 'scene'}
              onClick={() => toggleTab('scene')}
              icon={<Sun className="h-3.5 w-3.5" />}
              label="Scene"
            />
            <DockTabButton
              active={activeTab === 'suspension'}
              onClick={() => toggleTab('suspension')}
              icon={<SlidersHorizontal className="h-3.5 w-3.5" />}
              label="Suspension"
            />
            <DockTabButton
              active={activeTab === 'cinema'}
              onClick={() => toggleTab('cinema')}
              icon={<Sparkles className="h-3.5 w-3.5" />}
              label="Cinema"
            />
            <DockTabButton
              active={activeTab === 'capture'}
              onClick={() => toggleTab('capture')}
              icon={<Clapperboard className="h-3.5 w-3.5" />}
              label={
                telemetry.isRecording
                  ? formatSeconds(telemetry.recordingSeconds)
                  : 'Capture'
              }
              highlight={telemetry.isRecording}
            />
            <button
              type="button"
              onClick={() => onChange({ audioEnabled: !settings.audioEnabled })}
              aria-label={settings.audioEnabled ? 'Mute audio' : 'Enable audio'}
              title={settings.audioEnabled ? 'Mute audio' : 'Enable engine & desert audio'}
              className={`ml-0.5 flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                settings.audioEnabled
                  ? 'bg-[#f5a64b]/20 text-[#f5a64b]'
                  : 'text-[#f5ede2]/70 hover:bg-[#f5ede2]/10 hover:text-[#f5ede2]'
              }`}
            >
              {settings.audioEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DockTabButton({
  active,
  highlight,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  highlight?: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
        highlight
          ? 'bg-[#d9432b] text-white'
          : active
            ? 'bg-[#f5ede2]/16 text-[#f5a64b]'
            : 'text-[#f5ede2]/75 hover:bg-[#f5ede2]/10 hover:text-[#f5ede2]'
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

function SliderField({
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-medium text-[#f5ede2]/70">{label}</span>
        <span className="font-mono tabular-nums text-[#f5a64b]">{display}</span>
      </div>
      <input
        type="range"
        className="studio-slider w-full"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </label>
  );
}
