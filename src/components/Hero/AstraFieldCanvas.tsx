import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { motion, useReducedMotion, useSpring, useTransform, type MotionValue } from 'motion/react';
import { useTheme } from '../../context/ThemeContext';

export interface AstraFieldHandle {
  replay: () => void;
  pulseAt: (clientX: number, clientY: number) => void;
  nudgeRotation: (dYaw: number, dPitch: number) => void;
}

interface AstraFieldCanvasProps {
  scrollProgress: MotionValue<number>;
  stageOpacity: MotionValue<number>;
  heroRef: React.RefObject<HTMLElement | null>;
  onFormationStateChange?: (forming: boolean) => void;
}

interface WakeNode {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  strength: number;
}

const PARTICLE_COUNT = 3400;
const WAKE_SLOTS = 10;

const BACKDROP_VERT = /* glsl */ `
  attribute vec2 aPos;
  varying vec2 vUv;
  void main() {
    vUv = aPos * 0.5 + 0.5;
    gl_Position = vec4(aPos, 0.0, 1.0);
  }
`;

const BACKDROP_FRAG = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform vec2 uResolution;
  uniform vec2 uCenter;
  uniform vec2 uPointer;
  uniform float uTime;
  uniform float uFormation;
  uniform float uCoreBurst;
  uniform float uScroll;
  uniform float uThemeLight;
  uniform vec2 uPulsePos;
  uniform float uPulseAge;
  uniform float uPulseAmp;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 p = (vUv * 2.0 - 1.0);
    p.x *= aspect;

    vec2 center = uCenter;
    center.x *= aspect;

    vec2 pointerShift = vec2(uPointer.x * aspect, uPointer.y) * 0.09;
    vec2 d = p - (center + pointerShift * 0.45);
    float dist = length(d);

    // Subtle organic breathing & elliptical nebula aura
    float breathe = 1.0 + sin(uTime * 0.65) * 0.04;
    float coreGlow = exp(-dist * dist * (2.6 / breathe));
    float wideAura = exp(-dist * dist * 0.58);

    // Accretion core flash during formation
    float burst = exp(-dist * dist * 5.2) * uCoreBurst * 0.55;

    // Click pulse subtle ring glow
    float pulseDist = length(p - vec2(uPulsePos.x * aspect, uPulsePos.y));
    float ringR = uPulseAge * 1.35;
    float ringGlow = exp(-pow(abs(pulseDist - ringR) * 5.5, 2.0)) * uPulseAmp * exp(-uPulseAge * 1.9) * 0.25;

    // Dark palette: obsidian + amethyst + cool silver-blue
    vec3 darkCore = mix(vec3(0.79, 0.69, 0.87), vec3(0.95, 0.88, 1.0), 0.35);
    vec3 darkWide = vec3(0.32, 0.23, 0.48);
    vec3 darkColor = darkWide * wideAura * 0.26
      + darkCore * (coreGlow * 0.22 + burst + ringGlow);

    // Light palette: soft translucent lavender mist & warm pearl
    vec3 lightCore = vec3(0.43, 0.28, 0.50);
    vec3 lightWide = vec3(0.62, 0.50, 0.72);
    vec3 lightColor = lightWide * wideAura * 0.14
      + lightCore * (coreGlow * 0.13 + burst * 0.45 + ringGlow * 0.65);

    vec3 col = mix(darkColor, lightColor, uThemeLight);

    // Subtle film grain to keep gradients rich and banding-free
    float grain = (hash12(gl_FragCoord.xy + fract(uTime) * 37.0) - 0.5) * 0.014;
    col = max(col + grain, 0.0);

    float fade = (1.0 - smoothstep(0.45, 1.0, uScroll)) * smoothstep(0.0, 0.25, uFormation + 0.25);
    float alpha = clamp((wideAura * 0.32 + coreGlow * 0.35 + burst + ringGlow) * fade, 0.0, 0.65);

    gl_FragColor = vec4(col, alpha);
  }
`;

const PARTICLE_VERT = /* glsl */ `
  precision highp float;

  attribute vec3 aEqPos;
  attribute vec3 aFarPos;
  attribute vec3 aCondensedPos;
  attribute vec4 aMeta;      // x: size, y: alpha, z: phase, w: angle
  attribute vec3 aColor;
  attribute vec3 aLightColor;

  uniform vec2 uResolution;
  uniform float uDpr;
  uniform vec2 uCenter;
  uniform float uTime;
  uniform float uFormation;
  uniform float uCoreBurst;
  uniform float uScroll;
  uniform vec2 uRotation;    // x: yaw, y: pitch
  uniform float uEject;
  uniform vec2 uPointer;     // normalized [-1, 1]
  uniform float uThemeLight;
  uniform float uScale;

  uniform vec2 uWakePos[${WAKE_SLOTS}];
  uniform vec2 uWakeVel[${WAKE_SLOTS}];
  uniform vec2 uWakeMeta[${WAKE_SLOTS}]; // x: age (0..1), y: strength

  uniform vec2 uPulsePos;
  uniform float uPulseAge;
  uniform float uPulseAmp;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vSoftness;
  varying float vWakeGlow;

  mat2 rot2(float a) {
    float c = cos(a);
    float s = sin(a);
    return mat2(c, -s, s, c);
  }

  float easeOutCubic(float t) {
    float inv = 1.0 - clamp(t, 0.0, 1.0);
    return 1.0 - inv * inv * inv;
  }

  float easeInOutCubic(float t) {
    float x = clamp(t, 0.0, 1.0);
    return x < 0.5 ? 4.0 * x * x * x : 1.0 - pow(-2.0 * x + 2.0, 3.0) / 2.0;
  }

  void main() {
    float pSize = aMeta.x;
    float pAlpha = aMeta.y;
    float phase = aMeta.z;
    float angle = aMeta.w;

    // 1. Accretion -> Core Burst -> Exhale formation sequence
    float accPhase = easeInOutCubic(clamp(uFormation / 0.44, 0.0, 1.0));
    float exhPhase = easeOutCubic(clamp((uFormation - 0.36) / 0.64, 0.0, 1.0));

    vec3 farSwirl = aFarPos;
    farSwirl.xy = rot2((1.0 - accPhase) * 0.85) * farSwirl.xy;

    vec3 condensedSwirl = aCondensedPos;
    condensedSwirl.xy = rot2((1.0 - exhPhase) * 0.45) * condensedSwirl.xy;

    vec3 basePos = mix(farSwirl, condensedSwirl, accPhase);
    basePos = mix(basePos, aEqPos, exhPhase);

    // 2. Subtle continuous orbital drift & harmonic breath
    float driftAngle = uTime * (0.045 + 0.015 * sin(phase));
    vec3 pos = basePos;
    float radialFactor = smoothstep(0.05, 1.2, length(pos.xy));
    pos.xy = rot2(driftAngle * (0.35 + 0.65 * radialFactor)) * pos.xy;
    pos.z += sin(uTime * 0.7 + phase * 6.2831) * 0.035;

    // Each star leaves the compressed core at a different radial speed.
    vec3 dir = normalize(pos + vec3(0.001, 0.002, 0.05));
    pos += dir * uEject * (0.55 + 2.7 * fract(phase * 3.17));

    // 4. True 3D Drag / Hover Rotation (yaw + pitch)
    vec2 totalRot = uRotation + vec2(uPointer.x * 0.13, -uPointer.y * 0.10);
    pos.xz = rot2(totalRot.x) * pos.xz;
    pos.yz = rot2(totalRot.y) * pos.yz;

    // 5. Perspective projection into aspect-corrected world space
    float fov = 3.1;
    float zClamped = clamp(pos.z, -2.2, 2.2);
    float persp = fov / (fov - zClamped * 0.72);

    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 worldCenter = vec2(uCenter.x * aspect, uCenter.y);
    vec2 screenPos = worldCenter + pos.xy * uScale * persp;

    // 6. Fluid Velocity Wake & Curl Displacement from active pointer trail
    float wakeGlow = 0.0;
    vec2 wakeOffset = vec2(0.0);
    for (int i = 0; i < ${WAKE_SLOTS}; i++) {
      float age = uWakeMeta[i].x;
      float strength = uWakeMeta[i].y;
      if (strength > 0.001 && age < 1.0) {
        vec2 wp = vec2(uWakePos[i].x * aspect, uWakePos[i].y);
        vec2 wv = vec2(uWakeVel[i].x * aspect, uWakeVel[i].y);
        vec2 diff = screenPos - wp;
        float d2 = dot(diff, diff);
        float decay = (1.0 - age);
        decay *= decay;
        float inf = exp(-d2 * 13.5) * strength * decay;

        // Advect along cursor velocity + gentle perpendicular curl swirl
        vec2 curl = vec2(-wv.y, wv.x) * 0.38;
        vec2 repulse = normalize(diff + vec2(0.0001)) * 0.045;
        wakeOffset += (wv * 0.24 + curl + repulse) * inf;
        wakeGlow += inf;
      }
    }
    screenPos += wakeOffset;

    // 7. Click / Tap Radial Harmonic Pulse
    vec2 pClick = vec2(uPulsePos.x * aspect, uPulsePos.y);
    vec2 clickDiff = screenPos - pClick;
    float clickDist = length(clickDiff);
    float pulseRadius = uPulseAge * 1.45;
    float pulseRing = exp(-pow(abs(clickDist - pulseRadius) * 6.8, 2.0)) * uPulseAmp * exp(-uPulseAge * 1.75);
    screenPos += normalize(clickDiff + vec2(0.0001)) * pulseRing * 0.095;
    wakeGlow += pulseRing * 1.35;

    // Convert aspect-space back to NDC
    vec2 ndc = vec2(screenPos.x / aspect, screenPos.y);
    gl_Position = vec4(ndc, clamp(-zClamped * 0.15, -0.95, 0.95), 1.0);

    // 8. Orbital light pulse propagation along spiral angle + twinkle
    float orbitalPulse = 0.5 + 0.5 * sin(angle * 2.0 - uTime * 1.45 + phase * 1.8);
    float twinkle = 0.78 + 0.22 * sin(uTime * 1.9 + phase * 18.0);
    float pulseBoost = 1.0 + orbitalPulse * 0.38 + wakeGlow * 0.85 + uCoreBurst * 0.65;

    // Depth-of-field bokeh sizing
    float dof = clamp(abs(zClamped) * 0.35, 0.0, 0.55);
    float themeSizeBoost = mix(1.0, 1.18, uThemeLight);
    float pointPx = pSize * persp * uDpr * themeSizeBoost * (0.94 + 0.38 * wakeGlow + 0.28 * orbitalPulse) * (1.0 + dof * 0.45);
    gl_PointSize = clamp(pointPx, 1.6, 46.0 * uDpr);

    vec3 baseCol = mix(aColor, aLightColor, uThemeLight);
    // Warm luminous shift inside wake or pulse
    vec3 wakeTint = mix(vec3(0.95, 0.89, 1.0), vec3(0.28, 0.16, 0.45), uThemeLight);
    vColor = mix(baseCol, wakeTint, clamp(wakeGlow * 0.55, 0.0, 0.7));

    float scrollFade = 1.0 - smoothstep(0.62, 0.98, uScroll);
    float depthAlpha = smoothstep(-2.1, -0.2, zClamped) * 0.65 + 0.35;
    vAlpha = clamp(pAlpha * twinkle * pulseBoost * scrollFade * depthAlpha * mix(1.05, 1.16, uThemeLight), 0.0, 1.0);
    vSoftness = clamp(0.28 + dof * 0.55, 0.2, 0.95);
    vWakeGlow = clamp(wakeGlow, 0.0, 1.2);
  }
`;

const PARTICLE_FRAG = /* glsl */ `
  precision highp float;

  varying vec3 vColor;
  varying float vAlpha;
  varying float vSoftness;
  varying float vWakeGlow;

  uniform float uThemeLight;

  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(uv, uv);
    if (r2 > 1.0) discard;

    float r = sqrt(r2);

    // Cubic-filtered soft star core + Gaussian optical halo
    float core = 1.0 - smoothstep(0.03, 0.46, r);
    float pinpoint = exp(-r2 * 26.0);
    float halo = exp(-r2 * mix(6.5, 3.8, vSoftness)) * 0.52;

    float darkProfile = pinpoint * 0.85 + core * 0.42 + halo;
    float lightProfile = pinpoint * 0.92 + core * 0.65 + halo * 0.45;
    float intensity = mix(darkProfile, lightProfile, uThemeLight);

    // Boost white-hot core highlight in dark mode, crisp jewel tone in light mode
    vec3 coreHighlight = mix(vec3(1.0, 0.98, 1.0), vColor * 0.72, uThemeLight);
    vec3 finalCol = mix(vColor, coreHighlight, clamp(pinpoint * 0.72 + vWakeGlow * 0.25, 0.0, 0.9));

    float alpha = clamp(intensity * vAlpha * mix(0.88, 0.78, uThemeLight), 0.0, 1.0);
    if (alpha < 0.004) discard;

    gl_FragColor = vec4(finalCol, alpha);
  }
`;

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildParticleBuffers() {
  const rand = seededRandom(20261211);
  const eqPos = new Float32Array(PARTICLE_COUNT * 3);
  const farPos = new Float32Array(PARTICLE_COUNT * 3);
  const condPos = new Float32Array(PARTICLE_COUNT * 3);
  const meta = new Float32Array(PARTICLE_COUNT * 4);
  const darkCol = new Float32Array(PARTICLE_COUNT * 3);
  const lightCol = new Float32Array(PARTICLE_COUNT * 3);

  // Palette tones: Dark mode (cool ice-blue, soft amethyst-pearl, warm champagne-peach)
  const darkPalette = [
    [0.79, 0.69, 0.87], // Amethyst (#c9afde)
    [0.89, 0.83, 0.95], // Pale Lilac (#e4d4ef)
    [0.72, 0.84, 0.99], // Ice Blue (#b8d6fc)
    [0.95, 0.80, 0.69], // Warm Champagne (#f2ccb0)
    [0.98, 0.97, 1.00], // Starlight White
  ];

  // Light mode (deep amethyst, sapphire slate, muted rose-plum, ink indigo)
  const lightPalette = [
    [0.39, 0.22, 0.49], // Deep Amethyst (#63387d)
    [0.24, 0.30, 0.50], // Sapphire Slate (#3d4d80)
    [0.54, 0.29, 0.42], // Warm Rose-Plum (#8a4a6b)
    [0.16, 0.12, 0.22], // Obsidian Plum (#291f38)
    [0.45, 0.34, 0.58], // Soft Royal Lilac
  ];

  const gaussian = () => {
    const u1 = Math.max(1e-6, rand());
    const u2 = rand();
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  };

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const i3 = i * 3;
    const i4 = i * 4;
    const ratio = i / PARTICLE_COUNT;

    let x = 0;
    let y = 0;
    let z = 0;
    let size = 3.0;
    let alpha = 0.7;
    let angle = 0;

    if (ratio < 0.56) {
      // Layer A: Twin 3D Logarithmic Spiral Arms
      const arm = i % 2;
      const t = Math.pow(rand(), 0.82); // denser near core
      const theta = t * Math.PI * 3.1 + arm * Math.PI;
      const radius = 0.08 + Math.pow(t, 1.12) * 1.15;
      const spread = (0.045 + t * 0.14) * 0.75;

      const gx = gaussian() * spread;
      const gy = gaussian() * spread;
      const gz = gaussian() * (0.09 + t * 0.22);

      x = Math.cos(theta) * radius + gx;
      y = Math.sin(theta) * radius * 0.92 + gy;
      z = Math.sin(theta * 1.35 + arm * 1.1) * 0.38 + gz;
      angle = theta;

      const isBokeh = rand() < 0.16;
      size = isBokeh ? 7.5 + rand() * 11.5 : 2.1 + rand() * 4.4;
      alpha = isBokeh ? 0.35 + rand() * 0.42 : 0.48 + rand() * 0.46;
    } else if (ratio < 0.78) {
      // Layer B: Tilted Precision Orbital Filaments
      const ring = i % 2;
      const theta = rand() * Math.PI * 2.0;
      const radius = (ring === 0 ? 0.68 : 0.94) + gaussian() * 0.025;
      const rx = Math.cos(theta) * radius;
      const ry = Math.sin(theta) * radius * 0.62;
      const tilt = ring === 0 ? 0.42 : -0.52;
      x = rx * Math.cos(tilt) - ry * Math.sin(tilt);
      y = rx * Math.sin(tilt) + ry * Math.cos(tilt);
      z = Math.sin(theta + ring * 1.5) * 0.34 + gaussian() * 0.03;
      angle = theta;

      size = rand() < 0.14 ? 6.0 + rand() * 7.0 : 1.8 + rand() * 3.2;
      alpha = 0.32 + rand() * 0.45;
    } else if (ratio < 0.88) {
      // Layer C: Luminous Galactic Core Cluster
      const r = Math.abs(gaussian()) * 0.16;
      const theta = rand() * Math.PI * 2.0;
      const phi = (rand() - 0.5) * Math.PI;
      x = Math.cos(theta) * Math.cos(phi) * r;
      y = Math.sin(theta) * Math.cos(phi) * r;
      z = Math.sin(phi) * r * 0.8;
      angle = theta;

      size = 4.0 + rand() * 13.0;
      alpha = 0.42 + rand() * 0.5;
    } else {
      // Layer D: Deep Ambient Starfield across full hero
      x = (rand() - 0.5) * 4.6;
      y = (rand() - 0.5) * 2.6;
      z = -1.4 + rand() * 2.2;
      angle = Math.atan2(y, x);
      size = rand() < 0.1 ? 4.2 + rand() * 4.5 : 1.5 + rand() * 2.4;
      alpha = 0.18 + rand() * 0.45;
    }

    eqPos[i3] = x;
    eqPos[i3 + 1] = y;
    eqPos[i3 + 2] = z;

    // Far pre-formation scatter
    const farScale = 1.9 + rand() * 1.6;
    const farAngle = angle + (rand() - 0.5) * 1.4;
    farPos[i3] = Math.cos(farAngle) * farScale + (rand() - 0.5) * 0.9;
    farPos[i3 + 1] = Math.sin(farAngle) * farScale * 0.72 + (rand() - 0.5) * 0.7;
    farPos[i3 + 2] = z * 1.4 - 0.4 + (rand() - 0.5) * 0.8;

    // Condensed accretion point near center
    const cRad = 0.04 + rand() * 0.18;
    const cTheta = angle + 1.2;
    condPos[i3] = Math.cos(cTheta) * cRad;
    condPos[i3 + 1] = Math.sin(cTheta) * cRad;
    condPos[i3 + 2] = z * 0.25;

    meta[i4] = size;
    meta[i4 + 1] = alpha;
    meta[i4 + 2] = rand();
    meta[i4 + 3] = angle;

    // Weighted star temperature selection
    const pick = rand();
    const pIdx =
      pick < 0.34 ? 0 :
      pick < 0.58 ? 1 :
      pick < 0.78 ? 2 :
      pick < 0.92 ? 3 : 4;

    const dC = darkPalette[pIdx];
    const lC = lightPalette[pIdx];
    darkCol[i3] = dC[0];
    darkCol[i3 + 1] = dC[1];
    darkCol[i3 + 2] = dC[2];

    lightCol[i3] = lC[0];
    lightCol[i3 + 1] = lC[1];
    lightCol[i3 + 2] = lC[2];
  }

  return { eqPos, farPos, condPos, meta, darkCol, lightCol };
}

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function linkProgram(gl: WebGLRenderingContext, vertSrc: string, fragSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

export const AstraFieldCanvas = forwardRef<AstraFieldHandle, AstraFieldCanvasProps>(
  function AstraFieldCanvas({ scrollProgress, stageOpacity, heroRef, onFormationStateChange }, ref) {
    const { theme } = useTheme();
    const reducedMotion = Boolean(useReducedMotion());
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const ripples = useRef<HTMLDivElement>(null);
    const [contextVersion, setContextVersion] = useState(0);
    // Smooth spring scroll timeline so slow scrolls, fast flicks, and anchor jumps all play the gather -> starburst explosion across Hero -> About.
    const smoothScroll = useSpring(scrollProgress, { stiffness: 90, damping: 20, mass: 0.55 });
    const gather = useTransform(smoothScroll, [0.02, 0.22], [0, 1]);
    const eject = useTransform(smoothScroll, [0.22, 0.34, 0.54, 0.84], [0, 0.52, 0.86, 1]);
    const flash = useTransform(smoothScroll, [0.15, 0.22, 0.30, 0.50], [0, 1, 0.78, 0]);
    const shellOpacity = useTransform(smoothScroll, [0.19, 0.25, 0.38, 0.62], [0, 0.82, 0.42, 0]);
    const onFormationRef = useRef(onFormationStateChange);
    onFormationRef.current = onFormationStateChange;
    const resumeLoopRef = useRef<(() => void) | null>(null);
    const redrawOnceRef = useRef<(() => void) | null>(null);

    // Mutable animation state stored in refs for zero-overhead 60fps loop
    const stateRef = useRef({
      themeTarget: 0,
      themeMix: 0,
      reducedMotion,
      inView: true,
      pointerX: 0,
      pointerY: 0,
      targetPointerX: 0,
      targetPointerY: 0,
      prevPointerX: 0,
      prevPointerY: 0,
      yaw: 0,
      pitch: 0,
      targetYaw: 0,
      targetPitch: 0,
      isDragging: false,
      isReturning: false,
      dragStartX: 0,
      dragStartY: 0,
      dragStartYaw: 0,
      dragStartPitch: 0,
      formation: reducedMotion ? 1 : 0,
      formationDir: 1,
      pulseX: 0.3,
      pulseY: 0.0,
      pulseAge: 9.0,
      pulseAmp: 0.0,
      wakeCursor: 0,
      wakes: Array.from({ length: WAKE_SLOTS }, (): WakeNode => ({
        x: 0, y: 0, vx: 0, vy: 0, life: 1, strength: 0,
      })),
    });

    useEffect(() => {
      stateRef.current.themeTarget = theme === 'dark' ? 0 : 1;
      if (stateRef.current.reducedMotion) {
        redrawOnceRef.current?.();
      }
    }, [theme]);

    useEffect(() => {
      stateRef.current.reducedMotion = reducedMotion;
      if (reducedMotion) {
        stateRef.current.formation = 1;
        stateRef.current.yaw = 0;
        stateRef.current.pitch = 0;
        stateRef.current.targetYaw = 0;
        stateRef.current.targetPitch = 0;
      }
    }, [reducedMotion]);

    const getCenterForWidth = (w: number): [number, number, number] => {
      if (w >= 960) return [0.14, 0.04, 0.76];
      if (w >= 640) return [0.12, 0.02, 0.66];
      return [0.0, -0.26, 0.56];
    };

    function fieldGeometry(width: number) {
      const [x, y, scale] = getCenterForWidth(width);
      const contraction = reducedMotion ? 0 : gather.get();
      const expansion = reducedMotion ? 0 : eject.get();
      return {
        // NDC (0, -0.05) and the CSS starburst at (50%, 52.5%) designate the exact viewport center.
        x: x * (1 - contraction),
        y: y + (-0.05 - y) * contraction,
        scale: scale * (1 - 0.94 * contraction * (1 - expansion)),
        expansion,
      };
    }

    const normalizeClientPoint = (clientX: number, clientY: number) => {
      const w = Math.max(window.innerWidth, 1);
      const h = Math.max(window.innerHeight, 1);
      const nx = (clientX / w) * 2 - 1;
      const ny = -((clientY / h) * 2 - 1);
      return { x: nx, y: ny };
    };

    function ripple(x: number, y: number, diameter: number, duration: number) {
      const layer = ripples.current;
      if (!layer || stateRef.current.reducedMotion) return;
      const ring = document.createElement('i');
      ring.style.left = (x + 1) * 50 + '%';
      ring.style.top = (1 - y) * 50 + '%';
      ring.style.setProperty('--diameter', diameter + 'px');
      ring.style.setProperty('--duration', duration + 'ms');
      if (layer.childElementCount >= 12) layer.firstElementChild?.remove();
      ring.addEventListener('animationend', () => ring.remove(), { once: true });
      layer.appendChild(ring);
    }

    function pulseAt(clientX: number, clientY: number) {
      const s = stateRef.current;
      if (s.reducedMotion) return;
      const { x, y } = normalizeClientPoint(clientX, clientY);
      s.pulseX = x;
      s.pulseY = y;
      s.pulseAge = 0;
      s.pulseAmp = 1;
      ripple(x, y, 168, 820);
    }

    useImperativeHandle(ref, () => ({
      replay: () => {
        const s = stateRef.current;
        if (s.reducedMotion) return;
        s.formation = 0;
        s.targetYaw = 0;
        s.targetPitch = 0;
        s.isReturning = true;
        onFormationRef.current?.(true);
        resumeLoopRef.current?.();
      },
      pulseAt,
      nudgeRotation: (dYaw: number, dPitch: number) => {
        const s = stateRef.current;
        if (s.reducedMotion) return;
        s.targetYaw = Math.max(-2.4, Math.min(2.4, s.targetYaw + dYaw));
        s.targetPitch = Math.max(-1.15, Math.min(1.15, s.targetPitch + dPitch));
        s.isReturning = false;
        window.clearTimeout((nudgeTimerRef as { current: number | undefined }).current);
        (nudgeTimerRef as { current: number | undefined }).current = window.setTimeout(() => {
          stateRef.current.isReturning = true;
        }, 1200);
      },
    }));

    const nudgeTimerRef = useRef<number | undefined>(undefined);

    // Pointer, Drag, Touch & Intersection listeners on the hero section
    useEffect(() => {
      const hero = heroRef.current;
      if (!hero) return;

      const observer = new IntersectionObserver(
        (entries) => {
          const visible = entries[0]?.isIntersecting ?? true;
          stateRef.current.inView = visible;
          if (visible) {
            resumeLoopRef.current?.();
          }
        },
        { threshold: 0.01 }
      );
      observer.observe(hero);
      const unsubScroll = scrollProgress.on('change', () => {
        if (!stateRef.current.reducedMotion && stageOpacity.get() > 0.01) {
          resumeLoopRef.current?.();
        }
      });
      const unsubStage = stageOpacity.on('change', (val) => {
        stateRef.current.inView = val > 0.01;
        if (val > 0.01 && !stateRef.current.reducedMotion) {
          resumeLoopRef.current?.();
        }
      });

      const injectWake = (nx: number, ny: number, vx: number, vy: number) => {
        const s = stateRef.current;
        const speed = Math.hypot(vx, vy);
        if (speed < 0.002) return;
        const slot = s.wakes[s.wakeCursor];
        slot.x = nx;
        slot.y = ny;
        slot.vx = Math.max(-0.22, Math.min(0.22, vx));
        slot.vy = Math.max(-0.22, Math.min(0.22, vy));
        slot.life = 0;
        slot.strength = Math.min(1.15, 0.25 + speed * 8.5);
        s.wakeCursor = (s.wakeCursor + 1) % WAKE_SLOTS;
      };

      const isInteractiveTarget = (target: EventTarget | null) => {
        if (!(target instanceof Element)) return false;
        return Boolean(target.closest('a, button, input, select, textarea, [data-no-orbit]'));
      };

      let lastEcho = -Infinity;
      const onPointerDown = (e: PointerEvent) => {
        if (stateRef.current.reducedMotion) return;
        if (!e.isPrimary || e.button !== 0) return;
        if (isInteractiveTarget(e.target)) return;

        const s = stateRef.current;
        const pt = normalizeClientPoint(e.clientX, e.clientY);
        s.isDragging = true;
        hero.dataset.orbiting = '';
        s.isReturning = false;
        pulseAt(e.clientX, e.clientY);
        s.dragStartX = e.clientX;
        s.dragStartY = e.clientY;
        s.dragStartYaw = s.targetYaw;
        s.dragStartPitch = s.targetPitch;
        s.targetPointerX = pt.x;
        s.targetPointerY = pt.y;
        s.prevPointerX = pt.x;
        s.prevPointerY = pt.y;
      };

      const onPointerMove = (e: PointerEvent) => {
        const s = stateRef.current;
        if (s.reducedMotion || !e.isPrimary) return;
        const pt = normalizeClientPoint(e.clientX, e.clientY);

        const vx = pt.x - s.prevPointerX;
        const vy = pt.y - s.prevPointerY;
        s.prevPointerX = pt.x;
        s.prevPointerY = pt.y;
        s.targetPointerX = pt.x;
        s.targetPointerY = pt.y;

        injectWake(pt.x, pt.y, vx, vy);
        if (e.timeStamp - lastEcho > 105 && Math.hypot(vx, vy) > 0.004) {
          ripple(pt.x, pt.y, 32, 420);
          lastEcho = e.timeStamp;
        }

        if (s.isDragging) {
          const dx = e.clientX - s.dragStartX;
          const dy = e.clientY - s.dragStartY;
          const sensitivity = e.pointerType === 'touch' ? 0.0065 : 0.0052;
          s.targetYaw = Math.max(-2.2, Math.min(2.2, s.dragStartYaw + dx * sensitivity));
          s.targetPitch = Math.max(-1.05, Math.min(1.05, s.dragStartPitch - dy * sensitivity));
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        const s = stateRef.current;
        if (!e.isPrimary || !s.isDragging) return;
        s.isDragging = false;
        delete hero.dataset.orbiting;
        s.isReturning = true;
      };

      const onPointerLeave = () => {
        const s = stateRef.current;
        s.targetPointerX = 0;
        s.targetPointerY = 0;
        if (s.isDragging) {
          s.isDragging = false;
          delete hero.dataset.orbiting;
          s.isReturning = true;
        }
      };

      hero.addEventListener('pointerdown', onPointerDown);
      hero.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('pointerup', onPointerUp, { passive: true });
      window.addEventListener('pointercancel', onPointerUp, { passive: true });
      hero.addEventListener('pointerleave', onPointerLeave, { passive: true });

      return () => {
        observer.disconnect();
        unsubScroll();
        unsubStage();
        delete hero.dataset.orbiting;
        hero.removeEventListener('pointerdown', onPointerDown);
        hero.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        hero.removeEventListener('pointerleave', onPointerLeave);
        window.clearTimeout(nudgeTimerRef.current);
      };
    }, [heroRef, scrollProgress, stageOpacity]);

    // Main WebGL (or 2D Fallback) Render Loop
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      let gl: WebGLRenderingContext | null = null;
      try {
        gl = canvas.getContext('webgl', {
          alpha: true,
          antialias: true,
          powerPreference: 'high-performance',
          premultipliedAlpha: false,
        });
      } catch {
        gl = null;
      }

      const data = buildParticleBuffers();

      // Fallback 2D Canvas renderer if WebGL is unavailable
      if (!gl) {
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        let raf = 0;
        let last = performance.now();
        let elapsed = 0;

        const resize2D = () => {
          const rect = canvas.getBoundingClientRect();
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          canvas.width = Math.max(1, Math.floor(rect.width * dpr));
          canvas.height = Math.max(1, Math.floor(rect.height * dpr));
          schedule();
        };

        const draw2D = (now: number) => {
          raf = 0;
          const dt = Math.min(0.05, (now - last) / 1000);
          last = now;
          const s = stateRef.current;
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          if (!s.reducedMotion) {
            elapsed += dt;
            s.pulseAge += dt;
            const follow = 1 - Math.exp(-9 * dt);
            s.pointerX += (s.targetPointerX - s.pointerX) * follow;
            s.pointerY += (s.targetPointerY - s.pointerY) * follow;
            if (s.formation < 1) s.formation = Math.min(1, s.formation + dt * 0.55);
            if (s.isReturning) {
              const k = 1 - Math.exp(-5.0 * dt);
              s.targetYaw += (0 - s.targetYaw) * k;
              s.targetPitch += (0 - s.targetPitch) * k;
            }
            const rk = 1 - Math.exp(-10 * dt);
            s.yaw += (s.targetYaw - s.yaw) * rk;
            s.pitch += (s.targetPitch - s.pitch) * rk;
          }

          const field = fieldGeometry(canvas.clientWidth);
          const cx = w * (0.5 + field.x * 0.5);
          const cy = h * (0.5 - field.y * 0.5);
          const scroll = s.reducedMotion ? 0 : scrollProgress.get();
          const scalePx = h * 0.5 * field.scale;
          const isLight = s.themeTarget > 0.5;
          const yaw = s.yaw + s.pointerX * .2 + elapsed * .045;
          const pitch = s.pitch - s.pointerY * .14;
          const cyYaw = Math.cos(yaw);
          const syYaw = Math.sin(yaw);
          const cxPitch = Math.cos(pitch);
          const sxPitch = Math.sin(pitch);
          const pulseX = (s.pulseX + 1) * w / 2;
          const pulseY = (1 - s.pulseY) * h / 2;
          ctx.globalAlpha = 1 - scroll;

          for (let i = 0; i < PARTICLE_COUNT; i += 2) {
            const i3 = i * 3;
            const i4 = i * 4;
            const px0 = data.eqPos[i3];
            const py0 = data.eqPos[i3 + 1];
            const pz0 = data.eqPos[i3 + 2];
            const x1 = px0 * cyYaw - pz0 * syYaw;
            const z1 = px0 * syYaw + pz0 * cyYaw;
            const y2 = py0 * cxPitch - z1 * sxPitch;
            const z2 = py0 * sxPitch + z1 * cxPitch;
            const persp = 3.1 / (3.1 - z2 * 0.7);
            let spread = 1;
            if (field.expansion > 0) {
              const radius = Math.max(0.01, Math.hypot(x1, y2, z2));
              const speed = 0.55 + 2.7 * ((data.meta[i4 + 2] * 3.17) % 1);
              spread += field.expansion * speed / radius;
            }
            let sx = cx + x1 * scalePx * persp * spread;
            let sy = cy - y2 * scalePx * persp * spread;
            if (!s.reducedMotion && s.pulseAmp && s.pulseAge < 1.7) {
              const dx = sx - pulseX, dy = sy - pulseY;
              const dist = Math.max(1, Math.hypot(dx, dy));
              const band = dist / h - s.pulseAge * .72;
              const shift = Math.exp(-band * band * 180 - s.pulseAge * 2) * h * .055;
              sx += dx / dist * shift;
              sy += dy / dist * shift;
            }
            const r = Math.max(0.8, data.meta[i4] * 0.45 * persp);
            const col = isLight ? data.lightCol : data.darkCol;
            ctx.fillStyle = `rgba(${Math.round(col[i3] * 255)}, ${Math.round(col[i3 + 1] * 255)}, ${Math.round(col[i3 + 2] * 255)}, ${data.meta[i4 + 1] * 0.7})`;
            ctx.beginPath();
            ctx.arc(sx, sy, r, 0, Math.PI * 2);
            ctx.fill();
          }

          if (!s.reducedMotion) schedule();
        };

        function schedule() {
          if (!raf && stateRef.current.inView && !document.hidden) raf = requestAnimationFrame(draw2D);
        }
        resumeLoopRef.current = schedule;
        redrawOnceRef.current = schedule;
        const ro = new ResizeObserver(resize2D);
        ro.observe(canvas);
        resize2D();
        document.addEventListener('visibilitychange', schedule);
        return () => {
          cancelAnimationFrame(raf);
          resumeLoopRef.current = null;
          redrawOnceRef.current = null;
          ro.disconnect();
          document.removeEventListener('visibilitychange', schedule);
        };
      }

      const backdropProg = linkProgram(gl, BACKDROP_VERT, BACKDROP_FRAG);
      const particleProg = linkProgram(gl, PARTICLE_VERT, PARTICLE_FRAG);
      if (!backdropProg || !particleProg) return;

      // Fullscreen quad VBO
      const quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      // Particle static buffers
      const createBuf = (arr: Float32Array) => {
        const b = gl!.createBuffer();
        gl!.bindBuffer(gl!.ARRAY_BUFFER, b);
        gl!.bufferData(gl!.ARRAY_BUFFER, arr, gl!.STATIC_DRAW);
        return b;
      };
      const eqBuf = createBuf(data.eqPos);
      const farBuf = createBuf(data.farPos);
      const condBuf = createBuf(data.condPos);
      const metaBuf = createBuf(data.meta);
      const darkBuf = createBuf(data.darkCol);
      const lightBuf = createBuf(data.lightCol);

      // Uniform & attribute locations
      const bLoc = {
        aPos: gl.getAttribLocation(backdropProg, 'aPos'),
        uResolution: gl.getUniformLocation(backdropProg, 'uResolution'),
        uCenter: gl.getUniformLocation(backdropProg, 'uCenter'),
        uPointer: gl.getUniformLocation(backdropProg, 'uPointer'),
        uTime: gl.getUniformLocation(backdropProg, 'uTime'),
        uFormation: gl.getUniformLocation(backdropProg, 'uFormation'),
        uCoreBurst: gl.getUniformLocation(backdropProg, 'uCoreBurst'),
        uScroll: gl.getUniformLocation(backdropProg, 'uScroll'),
        uThemeLight: gl.getUniformLocation(backdropProg, 'uThemeLight'),
        uPulsePos: gl.getUniformLocation(backdropProg, 'uPulsePos'),
        uPulseAge: gl.getUniformLocation(backdropProg, 'uPulseAge'),
        uPulseAmp: gl.getUniformLocation(backdropProg, 'uPulseAmp'),
      };

      const pLoc = {
        aEqPos: gl.getAttribLocation(particleProg, 'aEqPos'),
        aFarPos: gl.getAttribLocation(particleProg, 'aFarPos'),
        aCondensedPos: gl.getAttribLocation(particleProg, 'aCondensedPos'),
        aMeta: gl.getAttribLocation(particleProg, 'aMeta'),
        aColor: gl.getAttribLocation(particleProg, 'aColor'),
        aLightColor: gl.getAttribLocation(particleProg, 'aLightColor'),
        uResolution: gl.getUniformLocation(particleProg, 'uResolution'),
        uDpr: gl.getUniformLocation(particleProg, 'uDpr'),
        uCenter: gl.getUniformLocation(particleProg, 'uCenter'),
        uTime: gl.getUniformLocation(particleProg, 'uTime'),
        uFormation: gl.getUniformLocation(particleProg, 'uFormation'),
        uCoreBurst: gl.getUniformLocation(particleProg, 'uCoreBurst'),
        uScroll: gl.getUniformLocation(particleProg, 'uScroll'),
        uRotation: gl.getUniformLocation(particleProg, 'uRotation'),
        uEject: gl.getUniformLocation(particleProg, 'uEject'),
        uPointer: gl.getUniformLocation(particleProg, 'uPointer'),
        uThemeLight: gl.getUniformLocation(particleProg, 'uThemeLight'),
        uScale: gl.getUniformLocation(particleProg, 'uScale'),
        uWakePos: gl.getUniformLocation(particleProg, 'uWakePos[0]'),
        uWakeVel: gl.getUniformLocation(particleProg, 'uWakeVel[0]'),
        uWakeMeta: gl.getUniformLocation(particleProg, 'uWakeMeta[0]'),
        uPulsePos: gl.getUniformLocation(particleProg, 'uPulsePos'),
        uPulseAge: gl.getUniformLocation(particleProg, 'uPulseAge'),
        uPulseAmp: gl.getUniformLocation(particleProg, 'uPulseAmp'),
      };

      const wakePosArr = new Float32Array(WAKE_SLOTS * 2);
      const wakeVelArr = new Float32Array(WAKE_SLOTS * 2);
      const wakeMetaArr = new Float32Array(WAKE_SLOTS * 2);

      let widthCss = 1200;
      let dpr = 1;

      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        widthCss = Math.max(1, rect.width);
        const w = Math.max(1, Math.floor(rect.width * dpr));
        const h = Math.max(1, Math.floor(rect.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        gl!.viewport(0, 0, w, h);
        if (stateRef.current.reducedMotion) redrawOnceRef.current?.();
      };
      resize();
      const ro = new ResizeObserver(resize);
      ro.observe(canvas);

      let raf = 0;
      let lastTime = performance.now();
      let elapsed = 0;
      let wasForming = !stateRef.current.reducedMotion;
      onFormationRef.current?.(wasForming);

      const bindAttr = (buf: WebGLBuffer | null, loc: number, size: number) => {
        if (loc < 0 || !buf) return;
        gl!.bindBuffer(gl!.ARRAY_BUFFER, buf);
        gl!.enableVertexAttribArray(loc);
        gl!.vertexAttribPointer(loc, size, gl!.FLOAT, false, 0, 0);
      };

      const renderFrame = (now: number) => {
        raf = 0;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        const s = stateRef.current;
        const hidden = document.hidden;

        if (!s.reducedMotion && !hidden) {
          elapsed += dt;

          // Theme transition
          s.themeMix += (s.themeTarget - s.themeMix) * (1 - Math.exp(-9.0 * dt));

          // Accretion-exhale intro progression (~2.1s total)
          if (s.formation < 1) {
            s.formation = Math.min(1, s.formation + dt * 0.48);
            if (!wasForming) {
              wasForming = true;
              onFormationRef.current?.(true);
            }
          } else if (wasForming) {
            wasForming = false;
            onFormationRef.current?.(false);
          }

          // Smooth pointer tracking
          const pk = 1 - Math.exp(-8.5 * dt);
          s.pointerX += (s.targetPointerX - s.pointerX) * pk;
          s.pointerY += (s.targetPointerY - s.pointerY) * pk;

          // 3D drag orbit & elastic spring-back recovery
          if (s.isReturning) {
            const retK = 1 - Math.exp(-5.5 * dt);
            s.targetYaw += (0 - s.targetYaw) * retK;
            s.targetPitch += (0 - s.targetPitch) * retK;
            if (Math.abs(s.targetYaw) < 0.001 && Math.abs(s.targetPitch) < 0.001) {
              s.targetYaw = 0;
              s.targetPitch = 0;
              s.isReturning = false;
            }
          }
          const rotK = 1 - Math.exp(-(s.isDragging ? 15.0 : 9.0) * dt);
          s.yaw += (s.targetYaw - s.yaw) * rotK;
          s.pitch += (s.targetPitch - s.pitch) * rotK;

          // Decay wake trail nodes
          for (let i = 0; i < WAKE_SLOTS; i++) {
            const w = s.wakes[i];
            if (w.life < 1) {
              w.life = Math.min(1, w.life + dt * 1.12);
              w.x += w.vx * dt * 2.2;
              w.y += w.vy * dt * 2.2;
              w.vx *= Math.exp(-3.4 * dt);
              w.vy *= Math.exp(-3.4 * dt);
            }
            wakePosArr[i * 2] = w.x;
            wakePosArr[i * 2 + 1] = w.y;
            wakeVelArr[i * 2] = w.vx;
            wakeVelArr[i * 2 + 1] = w.vy;
            wakeMetaArr[i * 2] = w.life;
            wakeMetaArr[i * 2 + 1] = w.strength;
          }

          // Advance click pulse
          if (s.pulseAge < 3.0) {
            s.pulseAge += dt;
          } else {
            s.pulseAmp = 0;
          }
        } else {
          s.themeMix = s.themeTarget;
        }

        const field = fieldGeometry(widthCss);
        const scrollVal = s.reducedMotion ? 0 : smoothScroll.get();
        const burstSettling = !s.reducedMotion && Math.abs(scrollProgress.get() - scrollVal) > 0.003;
        // Core luminosity burst peaks right around accretion handoff (formation ~ 0.42)
        const burstDist = (s.formation - 0.42) / 0.16;
        const coreBurst = Math.exp(-burstDist * burstDist) * (s.formation < 0.99 ? 1.0 : 0.0);

        gl!.clearColor(0, 0, 0, 0);
        gl!.clear(gl!.COLOR_BUFFER_BIT);
        gl!.enable(gl!.BLEND);

        // Pass 1: Soft optical core & grain backdrop
        gl!.blendFunc(gl!.SRC_ALPHA, gl!.ONE_MINUS_SRC_ALPHA);
        gl!.useProgram(backdropProg);
        bindAttr(quadBuf, bLoc.aPos, 2);
        gl!.uniform2f(bLoc.uResolution, canvas.width, canvas.height);
        gl!.uniform2f(bLoc.uCenter, field.x, field.y);
        gl!.uniform2f(bLoc.uPointer, s.pointerX, s.pointerY);
        gl!.uniform1f(bLoc.uTime, elapsed);
        gl!.uniform1f(bLoc.uFormation, s.formation);
        gl!.uniform1f(bLoc.uCoreBurst, coreBurst);
        gl!.uniform1f(bLoc.uScroll, scrollVal);
        gl!.uniform1f(bLoc.uThemeLight, s.themeMix);
        gl!.uniform2f(bLoc.uPulsePos, s.pulseX, s.pulseY);
        gl!.uniform1f(bLoc.uPulseAge, s.pulseAge);
        gl!.uniform1f(bLoc.uPulseAmp, s.pulseAmp);
        gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4);
        if (bLoc.aPos >= 0) gl!.disableVertexAttribArray(bLoc.aPos);

        // Pass 2: Volumetric 3D particles
        if (s.themeMix < 0.5) {
          gl!.blendFunc(gl!.SRC_ALPHA, gl!.ONE); // Additive luminous starlight in dark mode
        } else {
          gl!.blendFunc(gl!.SRC_ALPHA, gl!.ONE_MINUS_SRC_ALPHA); // Crisp ink/prism in light mode
        }

        gl!.useProgram(particleProg);
        bindAttr(eqBuf, pLoc.aEqPos, 3);
        bindAttr(farBuf, pLoc.aFarPos, 3);
        bindAttr(condBuf, pLoc.aCondensedPos, 3);
        bindAttr(metaBuf, pLoc.aMeta, 4);
        bindAttr(darkBuf, pLoc.aColor, 3);
        bindAttr(lightBuf, pLoc.aLightColor, 3);

        gl!.uniform2f(pLoc.uResolution, canvas.width, canvas.height);
        gl!.uniform1f(pLoc.uDpr, dpr);
        gl!.uniform2f(pLoc.uCenter, field.x, field.y);
        gl!.uniform1f(pLoc.uTime, elapsed);
        gl!.uniform1f(pLoc.uFormation, s.formation);
        gl!.uniform1f(pLoc.uCoreBurst, coreBurst);
        gl!.uniform1f(pLoc.uScroll, scrollVal);
        gl!.uniform2f(pLoc.uRotation, s.yaw, s.pitch);
        gl!.uniform2f(pLoc.uPointer, s.pointerX, s.pointerY);
        gl!.uniform1f(pLoc.uThemeLight, s.themeMix);
        gl!.uniform1f(pLoc.uScale, field.scale);
        gl!.uniform1f(pLoc.uEject, field.expansion);
        gl!.uniform2fv(pLoc.uWakePos, wakePosArr);
        gl!.uniform2fv(pLoc.uWakeVel, wakeVelArr);
        gl!.uniform2fv(pLoc.uWakeMeta, wakeMetaArr);
        gl!.uniform2f(pLoc.uPulsePos, s.pulseX, s.pulseY);
        gl!.uniform1f(pLoc.uPulseAge, s.pulseAge);
        gl!.uniform1f(pLoc.uPulseAmp, s.pulseAmp);

        gl!.drawArrays(gl!.POINTS, 0, PARTICLE_COUNT);
        [pLoc.aEqPos, pLoc.aFarPos, pLoc.aCondensedPos, pLoc.aMeta, pLoc.aColor, pLoc.aLightColor].forEach((loc) => {
          if (loc >= 0) gl!.disableVertexAttribArray(loc);
        });

        const stageAlpha = stageOpacity.get();
        const activeOnScreen = stageAlpha > 0.01 || s.inView;
        if (!s.reducedMotion && (activeOnScreen || burstSettling) && !document.hidden) {
          raf = requestAnimationFrame(renderFrame);
        }
      };

      const startLoop = () => {
        if (raf) return;
        lastTime = performance.now();
        raf = requestAnimationFrame(renderFrame);
      };
      resumeLoopRef.current = startLoop;
      redrawOnceRef.current = () => {
        if (!raf) raf = requestAnimationFrame(renderFrame);
      };

      const onVisibility = () => {
        if (!document.hidden && stateRef.current.inView && !stateRef.current.reducedMotion) {
          startLoop();
        }
      };
      document.addEventListener('visibilitychange', onVisibility);

      const onContextLost = (e: Event) => {
        e.preventDefault();
        cancelAnimationFrame(raf);
        raf = 0;
      };
      const onContextRestored = () => {
        setContextVersion(version => version + 1);
      };
      canvas.addEventListener('webglcontextlost', onContextLost);
      canvas.addEventListener('webglcontextrestored', onContextRestored);

      startLoop();

      return () => {
        cancelAnimationFrame(raf);
        raf = 0;
        resumeLoopRef.current = null;
        redrawOnceRef.current = null;
        ro.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
        canvas.removeEventListener('webglcontextlost', onContextLost);
        canvas.removeEventListener('webglcontextrestored', onContextRestored);
        gl!.deleteBuffer(quadBuf);
        gl!.deleteBuffer(eqBuf);
        gl!.deleteBuffer(farBuf);
        gl!.deleteBuffer(condBuf);
        gl!.deleteBuffer(metaBuf);
        gl!.deleteBuffer(darkBuf);
        gl!.deleteBuffer(lightBuf);
        gl!.deleteProgram(backdropProg);
        gl!.deleteProgram(particleProg);
      };
    }, [scrollProgress, smoothScroll, reducedMotion, contextVersion]);

    return (
      <motion.div
        className="astra-fixed-stage"
        aria-hidden="true"
        style={{ opacity: reducedMotion ? 1 : stageOpacity }}
      >
        <canvas ref={canvasRef} className="astra-field-canvas" />
        {!reducedMotion && (
          <div className="starburst">
            <motion.span className="starburst-core" style={{ opacity: flash }} />
            <motion.span className="starburst-shell" style={{ opacity: shellOpacity, scale: eject }} />
          </div>
        )}
        <div ref={ripples} className="field-ripples" />
      </motion.div>
    );
  }
);
