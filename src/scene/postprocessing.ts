import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import type { ColorGradePreset } from './types';

export interface PostProcessingPipeline {
  composer: EffectComposer;
  updateParams: (
    bloomStrength: number,
    motionBlurAmount: number,
    colorGrade: ColorGradePreset,
    elapsed: number,
    sunScreenX: number,
    sunScreenY: number,
    sunVisible: number,
  ) => void;
  setSize: (w: number, h: number) => void;
  dispose: () => void;
}

const CINEMA_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uBlurStrength: { value: 0.008 },
    uGradeMode: { value: 0 }, // 0 registan, 1 portra, 2 tealAmber, 3 mono
    uTime: { value: 0 },
    uSunScreenPos: { value: new THREE.Vector2(0.5, 0.35) },
    uSunVisible: { value: 0.5 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uBlurStrength;
    uniform int uGradeMode;
    uniform float uTime;
    uniform vec2 uSunScreenPos;
    uniform float uSunVisible;
    varying vec2 vUv;

    float grainHash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 center = vec2(0.5, 0.48);
      vec2 dir = vUv - center;
      float radial = length(dir);

      // Speed-reactive radial cinematic motion blur (clean 9-tap gather)
      vec3 col = vec3(0.0);
      if (uBlurStrength > 0.0005 && radial > 0.04) {
        vec2 stepVec = dir * uBlurStrength * smoothstep(0.04, 0.65, radial);
        col += texture2D(tDiffuse, vUv - stepVec * 2.0).rgb * 0.07;
        col += texture2D(tDiffuse, vUv - stepVec * 1.3).rgb * 0.11;
        col += texture2D(tDiffuse, vUv - stepVec * 0.7).rgb * 0.16;
        col += texture2D(tDiffuse, vUv).rgb * 0.32;
        col += texture2D(tDiffuse, vUv + stepVec * 0.7).rgb * 0.16;
        col += texture2D(tDiffuse, vUv + stepVec * 1.3).rgb * 0.11;
        col += texture2D(tDiffuse, vUv + stepVec * 2.0).rgb * 0.07;
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // Subtle warm anamorphic golden lens flare streak when looking toward the low sun
      if (uSunVisible > 0.05) {
        float dy = abs(vUv.y - uSunScreenPos.y);
        float dx = abs(vUv.x - uSunScreenPos.x);
        float streak = exp(-dy * 42.0) * exp(-dx * 3.8) * uSunVisible * 0.14;
        col += vec3(1.0, 0.72, 0.38) * streak;
      }

      // Cinematic color grading in linear space before OutputPass
      if (uGradeMode == 0) {
        // Golden Registan: warm glowing highlights, deep amber-umber shadows
        col = pow(max(col, vec3(0.0)), vec3(0.98, 1.01, 1.05));
        col *= vec3(1.05, 1.0, 0.94);
      } else if (uGradeMode == 1) {
        // Kodak Portra: creamy lifted highlights, soft pastel warmth
        col = col * 0.96 + vec3(0.012, 0.01, 0.008);
        col *= vec3(1.03, 1.01, 0.98);
      } else if (uGradeMode == 2) {
        // Teal & Amber blockbuster cinema LUT
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        vec3 shadowTint = vec3(0.84, 0.96, 1.08);
        vec3 highTint = vec3(1.12, 1.0, 0.86);
        col *= mix(shadowTint, highTint, smoothstep(0.08, 0.58, lum));
      } else if (uGradeMode == 3) {
        // High-contrast monochrome film
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        lum = smoothstep(0.02, 0.96, lum);
        col = vec3(lum * 1.04, lum * 1.01, lum * 0.96);
      }

      // Subtle cinema vignette
      float vig = 1.0 - smoothstep(0.45, 1.08, radial * 1.25);
      col *= mix(0.76, 1.0, vig);

      // Fine organic 35mm film grain
      float grain = (grainHash(vUv * 540.0 + fract(uTime * 17.3)) - 0.5) * 0.018;
      col = max(col + vec3(grain), vec3(0.0));

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export function createPostProcessing(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
): PostProcessingPipeline {
  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(Math.max(1, width / 2), Math.max(1, height / 2)),
    0.58,
    0.48,
    0.88,
  );
  composer.addPass(bloomPass);

  const cinemaPass = new ShaderPass(CINEMA_GRADE_SHADER);
  composer.addPass(cinemaPass);

  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const gradeToInt = (g: ColorGradePreset) => {
    switch (g) {
      case 'registan':
        return 0;
      case 'portra':
        return 1;
      case 'tealAmber':
        return 2;
      case 'mono':
        return 3;
    }
  };

  const updateParams = (
    bloomStrength: number,
    motionBlurAmount: number,
    colorGrade: ColorGradePreset,
    elapsed: number,
    sunScreenX: number,
    sunScreenY: number,
    sunVisible: number,
  ) => {
    bloomPass.strength = bloomStrength;
    cinemaPass.uniforms.uBlurStrength.value = motionBlurAmount;
    cinemaPass.uniforms.uGradeMode.value = gradeToInt(colorGrade);
    cinemaPass.uniforms.uTime.value = elapsed;
    cinemaPass.uniforms.uSunScreenPos.value.set(sunScreenX, sunScreenY);
    cinemaPass.uniforms.uSunVisible.value = sunVisible;
  };

  const setSize = (w: number, h: number) => {
    composer.setSize(w, h);
    bloomPass.resolution.set(Math.max(1, w / 2), Math.max(1, h / 2));
  };

  return {
    composer,
    updateParams,
    setSize,
    dispose: () => {
      composer.dispose();
    },
  };
}
