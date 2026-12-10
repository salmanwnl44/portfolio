/**
 * Blood-spark click effect: a canvas particle burst plus a short WebAudio
 * blip on every primary pointer-down.
 *
 * Site-wide in v1, so it stays site-wide here. Physics, colours, counts,
 * lifetimes and the audio envelope are v1's values unchanged.
 *
 * Changed from v1: the device-pixel-ratio transform. v1 called
 * `ctx.scale(dpr, dpr)` inside its resize handler, and `scale` multiplies the
 * existing transform rather than replacing it -- so after N resizes the canvas
 * was scaled by dpr^N and the effect drifted off-cursor. `setTransform`
 * replaces it, which is what was intended.
 *
 * Not changed from v1: this effect ignores `prefers-reduced-motion`. v1 gated
 * the marquee, pulse and reveal animations on it but deliberately left the
 * click effect running, and that behaviour is preserved rather than silently
 * altered.
 */

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  isFlameCore: false;
  life: number;
  maxLife: number;
}

interface FlameCore {
  x: number;
  y: number;
  radius: number;
  isFlameCore: true;
  life: number;
  maxLife: number;
}

type Particle = Spark | FlameCore;

let audioCtx: AudioContext | null = null;
let sparkCanvas: HTMLCanvasElement | null = null;
let sparkCtx: CanvasRenderingContext2D | null = null;
const activeSparks: Particle[] = [];
let animFrameId: number | null = null;

function ensureSparkCanvas(): HTMLCanvasElement {
  if (sparkCanvas && sparkCanvas.isConnected) return sparkCanvas;

  sparkCanvas = document.createElement('canvas');
  sparkCanvas.className = 'blood-sparks-canvas';
  document.body.appendChild(sparkCanvas);
  sparkCtx = sparkCanvas.getContext('2d');

  const resize = (): void => {
    if (!sparkCanvas) return;
    const dpr = window.devicePixelRatio || 1;
    sparkCanvas.width = window.innerWidth * dpr;
    sparkCanvas.height = window.innerHeight * dpr;
    // setTransform, not scale: scale compounds on every resize.
    if (sparkCtx) sparkCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  window.addEventListener('resize', resize);
  resize();
  return sparkCanvas;
}

function playSparkCrackleSound(): void {
  try {
    if (!audioCtx) {
      const AudioContextClass =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioContextClass) audioCtx = new AudioContextClass();
    }
    if (!audioCtx) return;
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    const now = audioCtx.currentTime;

    // Digital UI click / tech blip: triangle wave with a precise 2-step pulse.
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1760, now); // A6
    osc.frequency.setValueAtTime(2637, now + 0.015); // E7 chime step

    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.04);
  } catch {
    /* Audio context blocked or unsupported. */
  }
}

function updateSparks(): void {
  if (!sparkCtx) return;
  sparkCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);

  for (let i = activeSparks.length - 1; i >= 0; i--) {
    const s = activeSparks[i];
    s.life++;

    const progress = s.life / s.maxLife;
    if (progress >= 1) {
      activeSparks.splice(i, 1);
      continue;
    }

    if (s.isFlameCore) {
      // Central flame puff: stays centred, gently expands and dissolves.
      const flameScale = 1 + progress * 0.25;
      const alpha = 1 - progress;

      sparkCtx.save();
      sparkCtx.translate(s.x, s.y);
      sparkCtx.shadowColor = '#e11d48';
      sparkCtx.shadowBlur = 10;

      const coreGrad = sparkCtx.createRadialGradient(0, 0, 0, 0, 0, s.radius * flameScale);
      coreGrad.addColorStop(0, 'rgba(255, 230, 230, ' + alpha * 0.95 + ')');
      coreGrad.addColorStop(0.35, 'rgba(255, 30, 68, ' + alpha * 0.85 + ')');
      coreGrad.addColorStop(0.7, 'rgba(185, 28, 28, ' + alpha * 0.6 + ')');
      coreGrad.addColorStop(1, 'rgba(74, 0, 11, 0)');

      sparkCtx.fillStyle = coreGrad;
      sparkCtx.beginPath();
      sparkCtx.arc(0, 0, s.radius * flameScale, 0, Math.PI * 2);
      sparkCtx.fill();
      sparkCtx.restore();
    } else {
      // Radial spark streak: shoots outward uniformly in all 360 directions.
      s.x += s.vx;
      s.y += s.vy;
      s.vx *= 0.91;
      s.vy *= 0.91; // pure deceleration, zero gravity

      const len = Math.max(3.5, Math.sqrt(s.vx * s.vx + s.vy * s.vy) * 2.5);

      sparkCtx.save();
      sparkCtx.translate(s.x, s.y);
      sparkCtx.rotate(Math.atan2(s.vy, s.vx));

      sparkCtx.shadowColor = '#ff1744';
      sparkCtx.shadowBlur = 10;

      const grad = sparkCtx.createLinearGradient(-len, 0, 0, 0);
      grad.addColorStop(0, 'transparent');
      grad.addColorStop(0.4, s.color);
      grad.addColorStop(0.85, '#ff2a4b');
      grad.addColorStop(1, '#ffe4e6');

      sparkCtx.strokeStyle = grad;
      sparkCtx.lineWidth = s.size * (1 - progress * 0.5);
      sparkCtx.lineCap = 'round';

      sparkCtx.beginPath();
      sparkCtx.moveTo(-len, 0);
      sparkCtx.lineTo(0, 0);
      sparkCtx.stroke();
      sparkCtx.restore();
    }
  }

  if (activeSparks.length > 0) {
    animFrameId = requestAnimationFrame(updateSparks);
  } else {
    animFrameId = null;
    sparkCtx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }
}

const SPARK_COLORS = ['#dc2626', '#b91c1c', '#e11d48', '#ff1744', '#991b1b'] as const;

function spawnSparksBurst(x: number, y: number): void {
  ensureSparkCanvas();

  // 1. Central miniature blood-flame core puff.
  activeSparks.push({ x, y, radius: 8, isFlameCore: true, life: 0, maxLife: 14 });

  // 2. Sparks exploding evenly through 360 degrees.
  const count = 10;
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() * 0.25 - 0.12);
    const speed = 1.4 + Math.random() * 1.5;
    activeSparks.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 2.6 + Math.random() * 1.2,
      color: SPARK_COLORS[Math.floor(Math.random() * SPARK_COLORS.length)],
      isFlameCore: false,
      life: 0,
      maxLife: 18 + Math.floor(Math.random() * 8),
    });
  }

  if (animFrameId === null) {
    animFrameId = requestAnimationFrame(updateSparks);
  }
}

// Registered once per document, not per navigation.
window.addEventListener(
  'pointerdown',
  (e: PointerEvent) => {
    if (e.button !== 0) return; // primary click only
    spawnSparksBurst(e.clientX, e.clientY);
    playSparkCrackleSound();
  },
  { passive: true },
);
