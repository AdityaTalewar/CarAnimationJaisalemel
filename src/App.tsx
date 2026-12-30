import { useCallback, useEffect, useRef, useState } from 'react';
import { ControlDock } from './components/ControlDock';
import {
  createDesertEngine,
  type DesertEngineAPI,
} from './scene/DesertEngine';
import {
  DEFAULT_SETTINGS,
  type SimSettings,
  type TelemetryData,
} from './scene/types';

const INITIAL_TELEMETRY: TelemetryData = {
  speedKmh: 0,
  gear: '1',
  rpmRatio: 0.16,
  isOnPlaya: false,
  airborne: false,
  headingDeg: 339,
  surfaceTempC: 36,
  activeDirectorShot: '',
  isRecording: false,
  recordingSeconds: 0,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DesertEngineAPI | null>(null);

  const [settings, setSettings] = useState<SimSettings>(DEFAULT_SETTINGS);
  const [telemetry, setTelemetry] = useState<TelemetryData>(INITIAL_TELEMETRY);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  // Mount isolated WebGL renderer once
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = createDesertEngine(
      el,
      DEFAULT_SETTINGS,
      (data) => setTelemetry(data),
      (lost) => setContextLost(lost),
      (recording, seconds) =>
        setTelemetry((prev) => ({
          ...prev,
          isRecording: recording,
          recordingSeconds: seconds,
        })),
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Push live React setting updates to engine without tearing down canvas
  useEffect(() => {
    engineRef.current?.updateSettings(settings);
  }, [settings]);

  // Global H hotkey to toggle clean Zen/Cinema mode
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyH') {
        setDockCollapsed((c) => !c);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleChange = useCallback((patch: Partial<SimSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleResetCar = useCallback(() => {
    engineRef.current?.resetCar();
  }, []);

  const handleSmoothDunes = useCallback(() => {
    engineRef.current?.smoothDunes();
  }, []);

  const handleCaptureSnapshot = useCallback(() => {
    engineRef.current?.captureSnapshot();
  }, []);

  const handleToggleRecording = useCallback(() => {
    engineRef.current?.toggleRecording();
  }, []);

  const setTouch = (
    key: 'forward' | 'backward' | 'left' | 'right' | 'handbrake',
    active: boolean,
  ) => {
    if (key === 'handbrake') {
      engineRef.current?.setTouchInput({ handbrake: active });
    } else {
      engineRef.current?.setTouchInput({ [key]: active ? 1 : 0 });
    }
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0e0a07]">
      {/* Isolated Full-Viewport WebGL Mount */}
      <div
        ref={mountRef}
        className="absolute inset-0 h-full w-full"
        aria-label="Interactive 3D Jaisalmer Registan desert off-road simulation"
      />

      {/* Soft Top Gradient Scrim for Crisp Typography Contrast */}
      <div className="pointer-events-none fixed inset-x-0 top-0 z-10 h-24 bg-gradient-to-b from-black/50 to-transparent" />

      {/* Minimal Top-Left Brand Header (Zero Pill, Unobstructed Viewport) */}
      <header className="pointer-events-none fixed left-6 top-5 z-20 flex flex-col">
        <h1 className="font-[var(--font-display)] text-2xl font-semibold tracking-tight text-[#fff8ef] drop-shadow-[0_2px_8px_rgba(0,0,0,0.5)]">
          Jaisalmer Registan
        </h1>
        <div className="mt-0.5 flex items-center gap-2 text-xs text-[#f5ede2]/75">
          <span>Sam Sand Dunes</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{telemetry.surfaceTempC}°C</span>
          {telemetry.activeDirectorShot && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#f5a64b]">{telemetry.activeDirectorShot}</span>
            </>
          )}
        </div>
      </header>

      {/* Minimal Top-Right Speedometer & Drive Hint (Zero Cards/Borders) */}
      <div className="pointer-events-none fixed right-6 top-5 z-20 flex flex-col items-end">
        <div className="flex items-baseline gap-2.5 drop-shadow-[0_2px_8px_rgba(0,0,0,0.5)]">
          <span className="font-[var(--font-display)] text-4xl font-semibold leading-none tabular-nums text-[#fff8ef]">
            {telemetry.speedKmh}
          </span>
          <span className="text-xs font-medium tracking-wide text-[#f5ede2]/70">
            km/h
          </span>
          <span className="ml-1 font-mono text-sm font-medium text-[#f5a64b]">
            G{telemetry.gear}
          </span>
        </div>
        <div className="mt-1 flex items-center gap-2 text-[11px] text-[#f5ede2]/65">
          <span>
            {telemetry.airborne
              ? 'Airborne'
              : telemetry.isOnPlaya
                ? 'Playa mudflat'
                : 'Soft dune sand'}
          </span>
          <span aria-hidden="true">·</span>
          <span>WASD drive · Space drift · R reset</span>
        </div>
      </div>

      {/* Touch Controls (shown only on coarse-pointer mobile/tablet devices) */}
      <div className="pointer-events-none fixed inset-x-5 bottom-24 z-20 hidden justify-between [@media(pointer:coarse)]:flex">
        <div className="pointer-events-auto flex gap-2">
          <button
            type="button"
            onPointerDown={() => setTouch('left', true)}
            onPointerUp={() => setTouch('left', false)}
            onPointerLeave={() => setTouch('left', false)}
            className="flex h-12 w-12 items-center justify-center rounded-lg border border-[#f5ede2]/20 bg-[#120d09]/80 text-sm font-semibold text-[#f5ede2]"
          >
            L
          </button>
          <button
            type="button"
            onPointerDown={() => setTouch('right', true)}
            onPointerUp={() => setTouch('right', false)}
            onPointerLeave={() => setTouch('right', false)}
            className="flex h-12 w-12 items-center justify-center rounded-lg border border-[#f5ede2]/20 bg-[#120d09]/80 text-sm font-semibold text-[#f5ede2]"
          >
            R
          </button>
        </div>
        <div className="pointer-events-auto flex gap-2">
          <button
            type="button"
            onPointerDown={() => setTouch('backward', true)}
            onPointerUp={() => setTouch('backward', false)}
            onPointerLeave={() => setTouch('backward', false)}
            className="flex h-12 px-4 items-center justify-center rounded-lg border border-[#f5ede2]/20 bg-[#120d09]/80 text-xs font-medium text-[#f5ede2]"
          >
            Brake
          </button>
          <button
            type="button"
            onPointerDown={() => setTouch('forward', true)}
            onPointerUp={() => setTouch('forward', false)}
            onPointerLeave={() => setTouch('forward', false)}
            className="flex h-12 px-5 items-center justify-center rounded-lg bg-[#f5a64b] text-xs font-semibold text-[#140e09]"
          >
            Gas
          </button>
        </div>
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <ControlDock
        settings={settings}
        telemetry={telemetry}
        onChange={handleChange}
        onResetCar={handleResetCar}
        onSmoothDunes={handleSmoothDunes}
        onCaptureSnapshot={handleCaptureSnapshot}
        onToggleRecording={handleToggleRecording}
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((c) => !c)}
      />

      {/* Graceful WebGL Context Loss Fallback */}
      {contextLost && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#120d09] px-6 text-center">
          <p className="text-lg font-medium text-[#fff8ef]">
            Graphics context paused
          </p>
          <p className="mt-2 max-w-sm text-sm text-[#f5ede2]/70">
            WebGL was interrupted by your browser. Reload or wait a moment for the desert scene to restore automatically.
          </p>
        </div>
      )}
    </div>
  );
}
