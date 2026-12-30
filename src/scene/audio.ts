export interface DesertAudioSystem {
  setEnabled: (enabled: boolean) => void;
  update: (speedNorm: number, rpmRatio: number, slip: number, airborne: boolean) => void;
  dispose: () => void;
}

export function createDesertAudio(): DesertAudioSystem {
  let ctx: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let engineOsc1: OscillatorNode | null = null;
  let engineOsc2: OscillatorNode | null = null;
  let engineGain: GainNode | null = null;
  let engineFilter: BiquadFilterNode | null = null;
  let sandGain: GainNode | null = null;
  let sandFilter: BiquadFilterNode | null = null;
  let windGain: GainNode | null = null;
  let enabled = false;

  const init = () => {
    if (ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    masterGain = ctx.createGain();
    masterGain.gain.value = 0.0;
    masterGain.connect(ctx.destination);

    // Off-road engine rumble (dual detuned oscillators through lowpass filter)
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 180;
    engineFilter.Q.value = 2.0;

    engineGain = ctx.createGain();
    engineGain.gain.value = 0.16;

    engineOsc1 = ctx.createOscillator();
    engineOsc1.type = 'sawtooth';
    engineOsc1.frequency.value = 44;

    engineOsc2 = ctx.createOscillator();
    engineOsc2.type = 'triangle';
    engineOsc2.frequency.value = 88.5;

    engineOsc1.connect(engineFilter);
    engineOsc2.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(masterGain);
    engineOsc1.start();
    engineOsc2.start();

    // Reusable noise buffer for sand hiss & desert wind
    const bufSize = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    // Tire-on-sand reactive swoosh
    const sandSrc = ctx.createBufferSource();
    sandSrc.buffer = noiseBuf;
    sandSrc.loop = true;
    sandFilter = ctx.createBiquadFilter();
    sandFilter.type = 'bandpass';
    sandFilter.frequency.value = 950;
    sandFilter.Q.value = 0.8;
    sandGain = ctx.createGain();
    sandGain.gain.value = 0.0;
    sandSrc.connect(sandFilter);
    sandFilter.connect(sandGain);
    sandGain.connect(masterGain);
    sandSrc.start();

    // Soft Jaisalmer evening wind
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 290;
    windGain = ctx.createGain();
    windGain.gain.value = 0.09;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(masterGain);
    windSrc.start();
  };

  const setEnabled = (next: boolean) => {
    enabled = next;
    if (next) {
      init();
      if (ctx && ctx.state === 'suspended') {
        void ctx.resume();
      }
    }
    if (ctx && masterGain) {
      masterGain.gain.setTargetAtTime(enabled ? 0.52 : 0.0, ctx.currentTime, 0.08);
    }
  };

  const update = (
    speedNorm: number,
    rpmRatio: number,
    slip: number,
    airborne: boolean,
  ) => {
    if (!ctx || !enabled || !engineOsc1 || !engineOsc2 || !engineFilter || !sandGain || !sandFilter || !windGain) {
      return;
    }
    const now = ctx.currentTime;
    const pitch = 42 + rpmRatio * 96 + (airborne ? 24 : 0);
    engineOsc1.frequency.setTargetAtTime(pitch, now, 0.06);
    engineOsc2.frequency.setTargetAtTime(pitch * 1.99, now, 0.06);
    engineFilter.frequency.setTargetAtTime(160 + rpmRatio * 480, now, 0.06);

    const sandVol = airborne ? 0.0 : Math.min(0.45, speedNorm * 0.22 + slip * 0.28);
    sandGain.gain.setTargetAtTime(sandVol, now, 0.07);
    sandFilter.frequency.setTargetAtTime(620 + speedNorm * 1100 + slip * 600, now, 0.08);

    windGain.gain.setTargetAtTime(0.06 + speedNorm * 0.14, now, 0.15);
  };

  return {
    setEnabled,
    update,
    dispose: () => {
      if (ctx) {
        void ctx.close();
        ctx = null;
      }
    },
  };
}
