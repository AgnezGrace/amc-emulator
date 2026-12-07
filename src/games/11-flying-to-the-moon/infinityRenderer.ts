import { RAD_TO_DEG, clamp } from './config';
import {
  getVisibleInfinityAirports,
  sampleInfinityBiomeLocal,
  sampleInfinityHeightLocal,
} from './infinityWorld';
import type {
  FlightWorld,
  InfinityAirport,
  InfinityBiome,
  InfinityState,
  TrafficAircraft,
} from './types';
import type { ViewportCamera } from './renderer';

const FONT_MONO = '"IBM Plex Mono", ui-monospace, SFMono-Regular, monospace';

type Rgb = readonly [number, number, number];

type SkyKeyframe = {
  hour: number;
  zenith: Rgb;
  mid: Rgb;
  horizon: Rgb;
  cloudTop: Rgb;
  cloudBase: Rgb;
  farHill: Rgb;
  nearHill: Rgb;
};

// Smooth 24-hour atmospheric keyframe table (Dawn, Sunrise, Morning, Midday, Afternoon, Golden Hour, Sunset, Twilight, Deep Night)
const SKY_KEYFRAMES: readonly SkyKeyframe[] = [
  {
    hour: 0,
    zenith: [6, 14, 31],
    mid: [15, 31, 62],
    horizon: [34, 62, 102],
    cloudTop: [204, 224, 248],
    cloudBase: [24, 46, 82],
    farHill: [18, 38, 68],
    nearHill: [10, 24, 42],
  },
  {
    hour: 4.5,
    zenith: [8, 17, 38],
    mid: [20, 38, 74],
    horizon: [46, 70, 114],
    cloudTop: [212, 228, 248],
    cloudBase: [32, 54, 92],
    farHill: [22, 42, 74],
    nearHill: [13, 28, 48],
  },
  {
    hour: 5.3, // Dawn
    zenith: [22, 37, 74],
    mid: [66, 78, 126],
    horizon: [176, 134, 152],
    cloudTop: [246, 214, 218],
    cloudBase: [86, 84, 122],
    farHill: [46, 56, 88],
    nearHill: [28, 38, 62],
  },
  {
    hour: 6.2, // Sunrise
    zenith: [44, 88, 152],
    mid: [118, 156, 206],
    horizon: [244, 178, 146],
    cloudTop: [255, 236, 222],
    cloudBase: [138, 134, 156],
    farHill: [64, 86, 118],
    nearHill: [42, 62, 86],
  },
  {
    hour: 8.2, // Bright Morning
    zenith: [42, 116, 204],
    mid: [104, 174, 235],
    horizon: [198, 232, 250],
    cloudTop: [255, 255, 255],
    cloudBase: [178, 202, 226],
    farHill: [84, 122, 158],
    nearHill: [54, 88, 114],
  },
  {
    hour: 12.5, // Midday
    zenith: [32, 108, 198],
    mid: [86, 164, 232],
    horizon: [190, 228, 248],
    cloudTop: [255, 255, 255],
    cloudBase: [182, 206, 228],
    farHill: [82, 124, 158],
    nearHill: [52, 92, 112],
  },
  {
    hour: 15.8, // Afternoon
    zenith: [38, 106, 190],
    mid: [104, 168, 224],
    horizon: [206, 226, 240],
    cloudTop: [254, 252, 248],
    cloudBase: [172, 194, 214],
    farHill: [78, 114, 146],
    nearHill: [48, 82, 104],
  },
  {
    hour: 17.3, // Golden Hour
    zenith: [46, 88, 158],
    mid: [136, 144, 188],
    horizon: [246, 174, 132],
    cloudTop: [255, 228, 208],
    cloudBase: [132, 116, 142],
    farHill: [64, 76, 108],
    nearHill: [42, 54, 78],
  },
  {
    hour: 18.3, // Sunset
    zenith: [28, 48, 96],
    mid: [104, 86, 134],
    horizon: [232, 126, 112],
    cloudTop: [252, 194, 182],
    cloudBase: [86, 70, 104],
    farHill: [44, 48, 78],
    nearHill: [28, 34, 58],
  },
  {
    hour: 19.3, // Twilight
    zenith: [14, 26, 58],
    mid: [38, 52, 96],
    horizon: [96, 88, 132],
    cloudTop: [198, 208, 232],
    cloudBase: [42, 52, 86],
    farHill: [26, 40, 72],
    nearHill: [16, 28, 52],
  },
  {
    hour: 21.0, // Deep Night
    zenith: [6, 14, 31],
    mid: [15, 31, 62],
    horizon: [34, 62, 102],
    cloudTop: [204, 224, 248],
    cloudBase: [24, 46, 82],
    farHill: [18, 38, 68],
    nearHill: [10, 24, 42],
  },
  {
    hour: 24.0,
    zenith: [6, 14, 31],
    mid: [15, 31, 62],
    horizon: [34, 62, 102],
    cloudTop: [204, 224, 248],
    cloudBase: [24, 46, 82],
    farHill: [18, 38, 68],
    nearHill: [10, 24, 42],
  },
];

const INFINITY_STARS: ReadonlyArray<{ x: number; y: number; r: number; phase: number; cool: number; sparkle: boolean }> =
  Array.from({ length: 64 }, (_, i) => {
    const h1 = Math.sin(i * 127.1 + 311.7) * 43758.5453;
    const h2 = Math.sin(i * 269.5 + 183.3) * 43758.5453;
    const h3 = Math.sin(i * 419.2 + 79.1) * 43758.5453;
    const fx = h1 - Math.floor(h1);
    const fy = h2 - Math.floor(h2);
    const fr = h3 - Math.floor(h3);
    return {
      x: fx,
      y: Math.pow(fy, 1.32) * 0.65,
      r: 0.52 + fr * 0.96,
      phase: (i * 1.37) % (Math.PI * 2),
      cool: i % 3,
      sparkle: i < 5,
    };
  });

const CLOUD_PUFFS: ReadonlyArray<ReadonlyArray<{ dx: number; dy: number; r: number }>> = [
  [
    { dx: -0.52, dy: 0.06, r: 0.22 },
    { dx: -0.28, dy: -0.06, r: 0.30 },
    { dx: 0.02, dy: -0.18, r: 0.36 },
    { dx: 0.30, dy: -0.05, r: 0.28 },
    { dx: 0.54, dy: 0.07, r: 0.20 },
  ],
  [
    { dx: -0.56, dy: 0.08, r: 0.20 },
    { dx: -0.30, dy: -0.12, r: 0.34 },
    { dx: 0.04, dy: -0.08, r: 0.30 },
    { dx: 0.34, dy: -0.02, r: 0.26 },
    { dx: 0.58, dy: 0.09, r: 0.18 },
  ],
  [
    { dx: -0.48, dy: 0.07, r: 0.22 },
    { dx: -0.18, dy: -0.04, r: 0.28 },
    { dx: 0.14, dy: -0.16, r: 0.35 },
    { dx: 0.42, dy: -0.02, r: 0.26 },
    { dx: 0.62, dy: 0.08, r: 0.17 },
  ],
];

function lerpRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clamp(t, 0, 1);
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

function rgbCss(c: Rgb, alpha = 1): string {
  if (alpha >= 0.999) return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

function sampleSkyPalette(hourOfDay: number, stormIntensity: number, cloudCover: number) {
  const h = ((hourOfDay % 24) + 24) % 24;
  let k0 = SKY_KEYFRAMES[0];
  let k1 = SKY_KEYFRAMES[SKY_KEYFRAMES.length - 1];
  for (let i = 0; i < SKY_KEYFRAMES.length - 1; i += 1) {
    if (h >= SKY_KEYFRAMES[i].hour && h <= SKY_KEYFRAMES[i + 1].hour) {
      k0 = SKY_KEYFRAMES[i];
      k1 = SKY_KEYFRAMES[i + 1];
      break;
    }
  }
  const span = Math.max(0.001, k1.hour - k0.hour);
  const t = clamp((h - k0.hour) / span, 0, 1);
  const u = t * t * (3 - 2 * t);

  let zenith = lerpRgb(k0.zenith, k1.zenith, u);
  let mid = lerpRgb(k0.mid, k1.mid, u);
  let horizon = lerpRgb(k0.horizon, k1.horizon, u);
  let cloudTop = lerpRgb(k0.cloudTop, k1.cloudTop, u);
  let cloudBase = lerpRgb(k0.cloudBase, k1.cloudBase, u);
  let farHill = lerpRgb(k0.farHill, k1.farHill, u);
  let nearHill = lerpRgb(k0.nearHill, k1.nearHill, u);

  // Overcast & storm atmospheric attenuation
  const overcast = clamp(cloudCover * 0.45 + stormIntensity * 0.65, 0, 0.85);
  if (overcast > 0.02) {
    const stormSlateTop: Rgb = [32, 44, 62];
    const stormSlateMid: Rgb = [52, 66, 86];
    const stormSlateHor: Rgb = [78, 94, 114];
    zenith = lerpRgb(zenith, stormSlateTop, overcast * 0.72);
    mid = lerpRgb(mid, stormSlateMid, overcast * 0.68);
    horizon = lerpRgb(horizon, stormSlateHor, overcast * 0.58);
    cloudTop = lerpRgb(cloudTop, [120, 136, 158], overcast * 0.72);
    cloudBase = lerpRgb(cloudBase, [30, 40, 56], overcast * 0.8);
    farHill = lerpRgb(farHill, [42, 54, 72], overcast * 0.45);
    nearHill = lerpRgb(nearHill, [26, 36, 52], overcast * 0.4);
  }

  return { zenith, mid, horizon, cloudTop, cloudBase, farHill, nearHill };
}

function worldToScreenX(wx: number, vp: ViewportCamera): number {
  return vp.anchorX + (wx - vp.camX) * vp.zoom;
}

function worldToScreenY(wy: number, vp: ViewportCamera): number {
  return vp.anchorY - (wy - vp.camY) * vp.zoom;
}

function drawTintedCloudBank(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  shapeIdx: number,
  alpha: number,
  topRgb: Rgb,
  baseRgb: Rgb
): void {
  const puffs = CLOUD_PUFFS[shapeIdx % CLOUD_PUFFS.length];
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);

  ctx.beginPath();
  ctx.rect(cx - w * 1.15, cy - h * 2.1, w * 2.3, h * 2.18);
  ctx.clip();

  const grad = ctx.createLinearGradient(cx, cy - h * 1.15, cx, cy + h * 0.16);
  grad.addColorStop(0, rgbCss(topRgb, 0.74));
  grad.addColorStop(0.45, rgbCss(lerpRgb(topRgb, baseRgb, 0.42), 0.56));
  grad.addColorStop(0.82, rgbCss(baseRgb, 0.42));
  grad.addColorStop(1, rgbCss(baseRgb, 0.04));
  ctx.fillStyle = grad;

  ctx.beginPath();
  for (let i = 0; i < puffs.length; i += 1) {
    const p = puffs[i];
    const px = cx + p.dx * w;
    const py = cy + p.dy * h * 1.85;
    const rx = p.r * w * 0.72;
    const ry = p.r * h * 1.65;
    ctx.moveTo(px + rx, py);
    ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
  }
  ctx.fill();

  ctx.restore();
}

function drawAuroraCurtains(
  ctx: CanvasRenderingContext2D,
  simTime: number,
  intensity: number,
  hemisphere: 'borealis' | 'australis',
  width: number,
  height: number
): void {
  if (intensity <= 0.02) return;
  const topY = 44;
  const bandH = Math.min(130, height * 0.42);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  const ribbons = 2;
  for (let r = 0; r < ribbons; r += 1) {
    const step = 12;
    for (let sx = 0; sx <= width; sx += step) {
      const wave =
        Math.sin(sx * 0.015 + simTime * (0.45 + r * 0.18) + r * 2.1) * 18 +
        Math.cos(sx * 0.032 - simTime * 0.28 + r) * 9;
      const baseY = topY + 26 + r * 24 + wave;
      const curtainH = bandH * (0.55 + 0.35 * Math.sin(sx * 0.022 + simTime * 0.7 + r));
      const shimmer = 0.55 + 0.45 * Math.sin(sx * 0.048 - simTime * 1.15 + r * 1.7);
      const alpha = intensity * shimmer * (r === 0 ? 0.24 : 0.16);

      const grad = ctx.createLinearGradient(sx, baseY - 12, sx, baseY + curtainH);
      if (hemisphere === 'borealis') {
        grad.addColorStop(0, `rgba(139, 92, 246, 0)`);
        grad.addColorStop(0.28, `rgba(56, 189, 248, ${(alpha * 0.85).toFixed(3)})`);
        grad.addColorStop(0.65, `rgba(52, 211, 153, ${alpha.toFixed(3)})`);
        grad.addColorStop(1, `rgba(52, 211, 153, 0)`);
      } else {
        grad.addColorStop(0, `rgba(168, 85, 247, 0)`);
        grad.addColorStop(0.32, `rgba(244, 114, 182, ${(alpha * 0.75).toFixed(3)})`);
        grad.addColorStop(0.68, `rgba(45, 212, 191, ${alpha.toFixed(3)})`);
        grad.addColorStop(1, `rgba(45, 212, 191, 0)`);
      }
      ctx.fillStyle = grad;
      ctx.fillRect(sx, baseY - 12, step + 1, curtainH + 12);
    }
  }
  ctx.restore();
}

function drawRainbowArc(
  ctx: CanvasRenderingContext2D,
  intensity: number,
  sunX: number,
  width: number,
  height: number
): void {
  if (intensity <= 0.02) return;
  const cx = clamp(width - sunX, width * 0.18, width * 0.82);
  const cy = height * 0.76;
  const baseR = Math.min(width, height) * 0.48;
  const bands = [
    'rgba(248, 113, 113, 0.26)',
    'rgba(251, 146, 60, 0.24)',
    'rgba(250, 204, 21, 0.20)',
    'rgba(74, 222, 128, 0.22)',
    'rgba(56, 189, 248, 0.24)',
    'rgba(129, 140, 248, 0.22)',
  ];
  ctx.save();
  ctx.globalAlpha = clamp(intensity * 0.82, 0, 0.78);
  ctx.lineWidth = 3.2;
  for (let i = 0; i < bands.length; i += 1) {
    ctx.strokeStyle = bands[i];
    ctx.beginPath();
    ctx.arc(cx, cy, baseR - i * 3.1, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
  }
  ctx.restore();
}

function drawParallaxHorizonRange(
  ctx: CanvasRenderingContext2D,
  globalCamX: number,
  camY: number,
  width: number,
  height: number,
  parallax: number,
  baseFracY: number,
  topColor: string,
  bottomColor: string,
  ridgeHighlight: string,
  amp: number,
  freq: number,
  phase: number,
  alpine: boolean
): void {
  const baseY = height * baseFracY + clamp(camY * parallax * 0.32, -34, 82);
  if (baseY - amp > height) return;
  const step = Math.max(7, width / 50);

  const sampleH = (wx: number): number => {
    if (alpine) {
      const a = Math.abs(Math.sin(wx * freq * 0.85 + phase)) * 0.68;
      const b = Math.abs(Math.cos(wx * freq * 1.9 + phase * 1.4)) * 0.34;
      return (a + b - 0.32) * amp;
    }
    return (
      Math.sin(wx * freq + phase) * 0.56 +
      Math.sin(wx * freq * 2.15 + phase * 1.7) * 0.28
    ) * amp;
  };

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let sx = 0; sx <= width + step; sx += step) {
    const wx = sx + globalCamX * parallax;
    const sy = baseY - Math.max(-amp * 0.32, sampleH(wx));
    ctx.lineTo(sx, sy);
  }
  ctx.lineTo(width, height);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, baseY - amp, 0, Math.min(height, baseY + 56));
  grad.addColorStop(0, topColor);
  grad.addColorStop(1, bottomColor);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  for (let sx = 0; sx <= width + step; sx += step) {
    const wx = sx + globalCamX * parallax;
    const sy = baseY - Math.max(-amp * 0.32, sampleH(wx));
    if (sx === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.strokeStyle = ridgeHighlight;
  ctx.lineWidth = alpine ? 1.05 : 0.8;
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders Infinity Mode's continuous 20-minute day-and-night sky, celestial bodies,
 * contextual rare atmospheric phenomena, time-lit clouds, and distant horizon ranges.
 */
export function drawInfinitySky(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  inf: InfinityState,
  width: number,
  height: number
): void {
  const { clock, atmosphere, phenomena } = inf;
  const globalCamX = inf.originOffsetX + world.camera.x;
  const altRatio = clamp(world.aircraft.altitude / 900, 0, 1);
  const pal = sampleSkyPalette(clock.hourOfDay, atmosphere.stormIntensity, atmosphere.cloudCover);

  // 1. Dynamic Sky Gradient (smoothly shifts across all 9 time phases + altitude deepening)
  const zenithDeep = lerpRgb(pal.zenith, [4, 12, 30], altRatio * 0.32);
  const skyGrad = ctx.createLinearGradient(0, 36, 0, height - 28);
  skyGrad.addColorStop(0, rgbCss(zenithDeep));
  skyGrad.addColorStop(0.45, rgbCss(pal.mid));
  skyGrad.addColorStop(0.84, rgbCss(pal.horizon));
  skyGrad.addColorStop(1, rgbCss(lerpRgb(pal.horizon, pal.farHill, 0.25)));
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. Crisp Starfield (fades with daylight, boosted above cloud cover at high altitude)
  const aboveCloudsBoost = clamp((world.aircraft.altitude - 320) / 360, 0, 0.38);
  const starVis = clamp(
    clock.darkness * (1 - atmosphere.cloudCover * 0.65) +
      clock.darkness * aboveCloudsBoost,
    0,
    1
  );
  if (starVis > 0.03) {
    const skyTop = 42;
    const skySpanY = Math.max(120, height - 80);
    ctx.save();
    for (let i = 0; i < INFINITY_STARS.length; i += 1) {
      const st = INFINITY_STARS[i];
      const sx = (((st.x * width - globalCamX * 0.008) % width) + width) % width;
      const sy = skyTop + st.y * skySpanY;
      const altFade = clamp(1 - st.y * 1.1 + altRatio * 0.28, 0.16, 1);
      const twinkle = 0.54 + 0.46 * Math.sin(world.simTime * (1.2 + (i % 5) * 0.32) + st.phase);
      ctx.globalAlpha = starVis * altFade * twinkle * 0.9;
      ctx.fillStyle = st.cool === 0 ? '#FFFFFF' : st.cool === 1 ? '#DBEAFE' : '#BFDBFE';
      ctx.beginPath();
      ctx.arc(sx, sy, st.r, 0, Math.PI * 2);
      ctx.fill();

      if (st.sparkle && twinkle > 0.72) {
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.5)';
        ctx.lineWidth = 0.65;
        const arm = st.r * 3.0;
        ctx.beginPath();
        ctx.moveTo(sx - arm, sy);
        ctx.lineTo(sx + arm, sy);
        ctx.moveTo(sx, sy - arm);
        ctx.lineTo(sx, sy + arm);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 3. Polar Aurora Borealis / Australis (only in high-latitude darkness)
  if (phenomena.auroraIntensity > 0.02) {
    drawAuroraCurtains(
      ctx,
      world.simTime,
      phenomena.auroraIntensity,
      phenomena.auroraHemisphere,
      width,
      height
    );
  }

  // 4. Shooting Stars & Meteor Shower Trails (clear night / above cloud layer)
  if (phenomena.shootingStars.length > 0 && clock.darkness > 0.3) {
    ctx.save();
    for (let i = 0; i < phenomena.shootingStars.length; i += 1) {
      const s = phenomena.shootingStars[i];
      const lifeFrac = clamp(s.life / Math.max(0.05, s.maxLife), 0, 1);
      const alpha = Math.sin(lifeFrac * Math.PI) * clock.darkness * 0.92;
      const hx = s.x * width;
      const hy = 40 + s.y * (height - 80);
      const tx = hx - s.vx * 0.14 * width;
      const ty = hy - s.vy * 0.14 * (height - 80);
      const trail = ctx.createLinearGradient(hx, hy, tx, ty);
      trail.addColorStop(0, `rgba(255, 255, 255, ${alpha.toFixed(3)})`);
      trail.addColorStop(0.35, `rgba(186, 230, 253, ${(alpha * 0.65).toFixed(3)})`);
      trail.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.strokeStyle = trail;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5. Moving Sun (05:30 to 18:45 arc across sky)
  const sunFrac = clamp((clock.hourOfDay - 5.5) / 13.0, 0, 1);
  const sunX = width * (0.86 - sunFrac * 0.72);
  const horizonBaseY = height * 0.68;
  const sunY = horizonBaseY - clock.sunElevation * (height * 0.49);
  const sunR = clamp(Math.min(width, height) * 0.044, 13, 19);

  if (clock.sunElevation > -0.14) {
    const sunVis = clamp((clock.sunElevation + 0.14) / 0.22, 0, 1) * (1 - atmosphere.stormIntensity * 0.78);
    const lowSun = clamp(1 - Math.max(0, clock.sunElevation) * 2.3, 0, 1);
    const haloCore = lerpRgb([255, 255, 255], [255, 214, 178], lowSun);
    const haloOuter = lerpRgb([186, 230, 253], [248, 152, 118], lowSun);

    ctx.save();
    ctx.globalAlpha = sunVis;
    const sunHalo = ctx.createRadialGradient(sunX, sunY, sunR * 0.6, sunX, sunY, sunR * 6.5);
    sunHalo.addColorStop(0, rgbCss(haloCore, 0.56));
    sunHalo.addColorStop(0.35, rgbCss(haloOuter, 0.24));
    sunHalo.addColorStop(1, rgbCss(haloOuter, 0));
    ctx.fillStyle = sunHalo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 6.5, 0, Math.PI * 2);
    ctx.fill();

    if (clock.sunElevation > -0.04) {
      const disc = ctx.createRadialGradient(sunX, sunY, 1, sunX, sunY, sunR);
      disc.addColorStop(0, '#FFFFFF');
      disc.addColorStop(0.75, rgbCss(lerpRgb([255, 255, 255], [255, 224, 192], lowSun)));
      disc.addColorStop(1, rgbCss(haloOuter, 0.88));
      ctx.fillStyle = disc;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Contextual crepuscular sunlight rays passing through broken clouds
    if (phenomena.sunbeamsIntensity > 0.04) {
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = phenomena.sunbeamsIntensity * sunVis * 0.22;
      for (let b = 0; b < 4; b += 1) {
        const spreadAngle = 0.32 + b * 0.19;
        const rayLen = height * 0.75;
        const rx1 = sunX + Math.cos(spreadAngle) * rayLen * 0.45 - 26;
        const rx2 = sunX + Math.cos(spreadAngle) * rayLen * 0.45 + 26;
        const rayGrad = ctx.createLinearGradient(sunX, sunY, (rx1 + rx2) * 0.5, sunY + rayLen);
        rayGrad.addColorStop(0, rgbCss(haloCore, 0.6));
        rayGrad.addColorStop(1, rgbCss(haloOuter, 0));
        ctx.fillStyle = rayGrad;
        ctx.beginPath();
        ctx.moveTo(sunX, sunY);
        ctx.lineTo(rx1, sunY + rayLen);
        ctx.lineTo(rx2, sunY + rayLen);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 6. Moving Astronomical Moon + Optional 22-Degree Ice-Crystal Moon Halo
  const moonHourOffset = ((clock.hourOfDay - 18.0 + 24) % 24) / 13.0;
  const moonX = width * (0.84 - clamp(moonHourOffset, 0, 1) * 0.68);
  const moonY = horizonBaseY - clock.moonElevation * (height * 0.46);
  const moonR = clamp(Math.min(width, height) * 0.045, 13, 19);

  if (clock.moonElevation > -0.1) {
    const moonAlpha =
      clamp((clock.moonElevation + 0.1) / 0.22, 0, 1) *
      clamp(0.24 + clock.darkness * 0.76, 0.22, 1) *
      (1 - atmosphere.stormIntensity * 0.7);
    ctx.save();
    ctx.globalAlpha = moonAlpha;

    const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.8, moonX, moonY, moonR * 4.8);
    halo.addColorStop(0, 'rgba(224, 242, 254, 0.26)');
    halo.addColorStop(0.42, 'rgba(147, 197, 253, 0.09)');
    halo.addColorStop(1, 'rgba(147, 197, 253, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 4.8, 0, Math.PI * 2);
    ctx.fill();

    // Rare 22° Lunar Halo ice-crystal ring
    if (phenomena.moonHaloIntensity > 0.03) {
      ctx.strokeStyle = `rgba(219, 234, 254, ${(phenomena.moonHaloIntensity * 0.32).toFixed(3)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(moonX, moonY, moonR * 3.35, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(186, 230, 253, ${(phenomena.moonHaloIntensity * 0.16).toFixed(3)})`;
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.arc(moonX, moonY, moonR * 3.38, 0, Math.PI * 2);
      ctx.stroke();
    }

    const moonGrad = ctx.createRadialGradient(
      moonX + moonR * 0.22,
      moonY - moonR * 0.22,
      moonR * 0.1,
      moonX,
      moonY,
      moonR
    );
    moonGrad.addColorStop(0, '#FFFFFF');
    moonGrad.addColorStop(0.62, '#E8F0FA');
    moonGrad.addColorStop(1, '#AEBFD6');
    ctx.fillStyle = moonGrad;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
    ctx.fill();

    // Subtle maria
    ctx.save();
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(100, 122, 152, 0.20)';
    ctx.beginPath();
    ctx.arc(moonX - moonR * 0.26, moonY - moonR * 0.12, moonR * 0.42, 0, Math.PI * 2);
    ctx.arc(moonX + moonR * 0.24, moonY + moonR * 0.20, moonR * 0.30, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  // 7. Distant Storm Lightning Sheet & Horizon Bolt
  const flash = Math.max(atmosphere.lightningFlash, phenomena.distantLightningFlash);
  if (flash > 0.02) {
    ctx.save();
    ctx.fillStyle = `rgba(224, 242, 254, ${(flash * 0.24).toFixed(3)})`;
    ctx.fillRect(0, 38, width, height - 68);
    if (phenomena.distantLightningFlash > 0.28) {
      const boltRel = clamp(
        0.5 + (phenomena.distantLightningWorldX - globalCamX) / 9000,
        0.15,
        0.88
      );
      const bx = width * boltRel;
      ctx.strokeStyle = `rgba(240, 249, 255, ${(phenomena.distantLightningFlash * 0.9).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(bx, 56);
      ctx.lineTo(bx - 8, 92);
      ctx.lineTo(bx + 5, 124);
      ctx.lineTo(bx - 6, 166);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 8. Contextual Rainbow (sunlit rain)
  if (phenomena.rainbowIntensity > 0.02) {
    drawRainbowArc(ctx, phenomena.rainbowIntensity, sunX, width, height);
  }

  // 9. Dynamic Time-Lit Clouds (scales seamlessly from clear cirrus to dense overcast/storms)
  const skyTop = 40;
  const skyH = Math.max(120, height - 72);
  const drift = world.simTime * (2.4 + Math.abs(atmosphere.wx) * 0.32);

  // High cirrus wisps
  ctx.save();
  const cirrusSpan = width + 260;
  for (let i = 0; i < 4; i += 1) {
    const rawX = i * 165 - globalCamX * 0.045 - drift * 0.35;
    const sx = ((rawX % cirrusSpan) + cirrusSpan) % cirrusSpan - 130;
    const sy =
      skyTop +
      28 +
      ((i * 39) % Math.max(36, Math.round(skyH * 0.26))) +
      clamp(world.camera.y * 0.04, -14, 24);
    const len = 84 + (i % 2) * 40;
    const cGrad = ctx.createLinearGradient(sx, sy, sx + len, sy);
    cGrad.addColorStop(0, rgbCss(pal.cloudTop, 0));
    cGrad.addColorStop(0.5, rgbCss(pal.cloudTop, 0.14 + atmosphere.cloudCover * 0.12));
    cGrad.addColorStop(1, rgbCss(pal.cloudTop, 0));
    ctx.fillStyle = cGrad;
    ctx.beginPath();
    ctx.ellipse(sx + len * 0.5, sy, len * 0.5, 2.3 + (i % 2), -0.02, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Mid & lower cumulus banks scaled by cloudCover
  const farCount = Math.round(2 + atmosphere.cloudCover * 5);
  const farSpan = width + 340;
  for (let i = 0; i < farCount; i += 1) {
    const rawX = i * 138 + 34 - globalCamX * 0.12 - drift * 0.7;
    const cx = ((rawX % farSpan) + farSpan) % farSpan - 170;
    const baseY =
      skyTop +
      skyH * (0.28 + (i % 3) * 0.11) +
      clamp(world.camera.y * 0.13, -34, 72);
    if (baseY < skyTop - 24 || baseY > height - 48) continue;
    const w = 78 + (i % 3) * 24 + atmosphere.cloudCover * 22;
    const h = 21 + (i % 2) * 7 + atmosphere.stormIntensity * 8;
    drawTintedCloudBank(
      ctx,
      cx,
      baseY,
      w,
      h,
      i,
      0.42 + atmosphere.cloudCover * 0.52,
      pal.cloudTop,
      pal.cloudBase
    );
  }

  const nearCount = Math.round(1 + atmosphere.cloudCover * 4);
  const nearSpan = width + 400;
  for (let i = 0; i < nearCount; i += 1) {
    const rawX = i * 185 + 95 - globalCamX * 0.24 - drift * 1.15;
    const cx = ((rawX % nearSpan) + nearSpan) % nearSpan - 200;
    const baseY =
      skyTop +
      skyH * (0.46 + (i % 2) * 0.11) +
      clamp(world.camera.y * 0.25, -52, 114);
    if (baseY < skyTop - 28 || baseY > height - 44) continue;
    const w = 104 + (i % 2) * 30 + atmosphere.cloudCover * 26;
    const h = 28 + (i % 2) * 7 + atmosphere.stormIntensity * 9;
    drawTintedCloudBank(
      ctx,
      cx,
      baseY,
      w,
      h,
      i + 1,
      0.34 + atmosphere.cloudCover * 0.56,
      pal.cloudTop,
      pal.cloudBase
    );
  }

  // 10. Distant Biome-Coherent Parallax Landscape
  const isOcean = atmosphere.biome === 'ocean' || atmosphere.biome === 'island';
  const farAmp = atmosphere.biome === 'mountains' || atmosphere.biome === 'snow' ? 76 : isOcean ? 22 : 52;
  drawParallaxHorizonRange(
    ctx,
    globalCamX,
    world.camera.y,
    width,
    height,
    0.08,
    0.70,
    rgbCss(pal.farHill),
    rgbCss(lerpRgb(pal.farHill, pal.horizon, 0.34)),
    rgbCss(pal.cloudTop, 0.24),
    farAmp,
    0.0044,
    1.1,
    !isOcean
  );

  drawParallaxHorizonRange(
    ctx,
    globalCamX,
    world.camera.y,
    width,
    height,
    0.16,
    0.765,
    rgbCss(pal.nearHill),
    rgbCss(lerpRgb(pal.nearHill, pal.farHill, 0.32)),
    rgbCss(pal.cloudTop, 0.14),
    isOcean ? 14 : 34,
    0.0068,
    3.4,
    false
  );

  // Shimmering ocean / distant sea reflection band (sunlit by day, moonlit by night!)
  const seaY = height * 0.805 + clamp(world.camera.y * 0.2, -26, 66);
  if (seaY < height - 26) {
    ctx.save();
    const waterTop = lerpRgb([18, 45, 80], [32, 108, 174], clock.daylight);
    const waterBot = lerpRgb([8, 22, 40], [16, 62, 118], clock.daylight);
    const waterGrad = ctx.createLinearGradient(0, seaY, 0, height - 24);
    waterGrad.addColorStop(0, rgbCss(waterTop));
    waterGrad.addColorStop(1, rgbCss(waterBot));
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, seaY, width, height - seaY);

    const glintX = clock.daylight > 0.35 ? sunX : moonX;
    const glintColor: Rgb = clock.daylight > 0.35 ? [255, 240, 224] : [224, 242, 254];
    for (let r = 0; r < 6; r += 1) {
      const ry = seaY + 2.5 + r * 3.8;
      if (ry > height - 30) break;
      const spread = (1 - r * 0.09) * 34;
      const driftA = Math.sin(world.simTime * 1.7 + r * 1.9) * 4.5;
      ctx.fillStyle = rgbCss(glintColor, 0.28 - r * 0.035);
      ctx.fillRect(glintX - spread * 0.65 + driftA, ry, spread * 1.15, 1.15);
    }
    ctx.restore();
  }
}

function getBiomePalette(biome: InfinityBiome, daylight: number): {
  top: Rgb;
  deep: Rgb;
  rim: Rgb;
} {
  switch (biome) {
    case 'ocean':
      return {
        top: lerpRgb([12, 38, 66], [20, 96, 158], daylight),
        deep: lerpRgb([5, 16, 32], [11, 52, 98], daylight),
        rim: lerpRgb([125, 211, 252], [186, 230, 253], daylight),
      };
    case 'coastline':
    case 'island':
      return {
        top: lerpRgb([30, 44, 52], [148, 134, 108], daylight),
        deep: lerpRgb([12, 22, 30], [72, 68, 56], daylight),
        rim: lerpRgb([148, 197, 232], [218, 206, 178], daylight),
      };
    case 'desert':
      return {
        top: lerpRgb([46, 36, 38], [176, 132, 94], daylight),
        deep: lerpRgb([22, 18, 24], [108, 76, 54], daylight),
        rim: lerpRgb([164, 146, 140], [226, 188, 148], daylight),
      };
    case 'snow':
      return {
        top: lerpRgb([64, 88, 118], [218, 232, 245], daylight),
        deep: lerpRgb([24, 38, 58], [134, 158, 184], daylight),
        rim: lerpRgb([203, 224, 248], [255, 255, 255], daylight),
      };
    case 'mountains':
      return {
        top: lerpRgb([26, 38, 56], [96, 108, 124], daylight),
        deep: lerpRgb([12, 20, 32], [54, 62, 76], daylight),
        rim: lerpRgb([164, 194, 224], [214, 226, 238], daylight),
      };
    case 'city':
    case 'settlement':
      return {
        top: lerpRgb([22, 34, 48], [76, 92, 104], daylight),
        deep: lerpRgb([10, 18, 28], [42, 52, 64], daylight),
        rim: lerpRgb([147, 197, 253], [168, 188, 204], daylight),
      };
    case 'forest':
      return {
        top: lerpRgb([11, 34, 42], [44, 96, 68], daylight),
        deep: lerpRgb([6, 18, 26], [24, 58, 42], daylight),
        rim: lerpRgb([86, 146, 162], [110, 170, 128], daylight),
      };
    case 'valley':
    case 'grasslands':
    case 'airport':
    default:
      return {
        top: lerpRgb([16, 40, 48], [74, 132, 84], daylight),
        deep: lerpRgb([8, 20, 28], [38, 76, 52], daylight),
        rim: lerpRgb([102, 162, 180], [148, 202, 142], daylight),
      };
  }
}

function drawInfinityProps(
  ctx: CanvasRenderingContext2D,
  inf: InfinityState,
  vp: ViewportCamera,
  minLocalX: number,
  maxLocalX: number,
  airports: InfinityAirport[],
  width: number,
  height: number
): void {
  const step = 18;
  const startLocalX = Math.floor(minLocalX / step) * step;
  const scale = clamp(vp.zoom / 2.6, 0.55, 1.2);
  const daylight = inf.clock.daylight;
  const nightLights = clamp(1 - daylight * 1.4, 0, 1);

  const nearAnyAirport = (localX: number): boolean => {
    const gx = inf.originOffsetX + localX;
    for (let i = 0; i < airports.length; i += 1) {
      if (gx >= airports[i].worldStartX - 240 && gx <= airports[i].worldEndX + 60) {
        return true;
      }
    }
    return false;
  };

  ctx.save();
  for (let lx = startLocalX; lx <= maxLocalX + step; lx += step) {
    if (nearAnyAirport(lx)) continue;
    const gx = inf.originOffsetX + lx;
    const biome = sampleInfinityBiomeLocal(inf, lx);
    if (biome === 'ocean' || biome === 'airport') continue;

    const hash = Math.sin(gx * 0.137 + 7.1) * 43758.5453;
    const frac = hash - Math.floor(hash);
    const sx = worldToScreenX(lx + (frac - 0.5) * 6, vp);
    if (sx < -24 || sx > width + 24) continue;
    const gy = sampleInfinityHeightLocal(inf, lx);
    const sy = worldToScreenY(gy, vp);
    if (sy < 34 || sy > height + 26) continue;

    if (biome === 'forest' || (biome === 'valley' && frac > 0.55) || (biome === 'grasslands' && frac > 0.78)) {
      const treeH = (7.5 + frac * 7.5) * scale;
      const treeW = treeH * 0.46;
      const pineA = lerpRgb([10, 36, 43], [34, 88, 56], daylight);
      const pineB = lerpRgb([16, 52, 59], [46, 108, 68], daylight);
      ctx.fillStyle = frac > 0.5 ? rgbCss(pineB) : rgbCss(pineA);
      ctx.beginPath();
      ctx.moveTo(sx, sy - treeH);
      ctx.lineTo(sx - treeW * 0.72, sy - treeH * 0.4);
      ctx.lineTo(sx - treeW * 0.42, sy - treeH * 0.44);
      ctx.lineTo(sx - treeW, sy + 1);
      ctx.lineTo(sx + treeW, sy + 1);
      ctx.lineTo(sx + treeW * 0.42, sy - treeH * 0.44);
      ctx.lineTo(sx + treeW * 0.72, sy - treeH * 0.4);
      ctx.closePath();
      ctx.fill();
    } else if (biome === 'city' && frac > 0.22) {
      const bW = (7 + frac * 8) * scale;
      const bH = (12 + ((frac * 19) % 24)) * scale;
      const body = lerpRgb([24, 38, 60], [108, 126, 148], daylight);
      ctx.fillStyle = rgbCss(body);
      ctx.fillRect(sx - bW * 0.5, sy - bH, bW, bH + 1);
      if (nightLights > 0.15) {
        ctx.fillStyle = `rgba(186, 230, 253, ${(nightLights * 0.65).toFixed(2)})`;
        const rows = Math.min(5, Math.floor(bH / (4.2 * scale)));
        for (let r = 0; r < rows; r += 1) {
          ctx.fillRect(sx - bW * 0.32, sy - bH + 2.5 + r * 3.8 * scale, bW * 0.64, 1.3);
        }
      }
    } else if (biome === 'settlement' && frac > 0.48) {
      const hW = (6.5 + frac * 4) * scale;
      const hH = (5.5 + frac * 3) * scale;
      const wall = lerpRgb([34, 48, 68], [148, 158, 168], daylight);
      ctx.fillStyle = rgbCss(wall);
      ctx.fillRect(sx - hW * 0.5, sy - hH, hW, hH + 1);
      ctx.beginPath();
      ctx.moveTo(sx - hW * 0.65, sy - hH);
      ctx.lineTo(sx, sy - hH - 3.5 * scale);
      ctx.lineTo(sx + hW * 0.65, sy - hH);
      ctx.closePath();
      ctx.fill();
      if (nightLights > 0.15) {
        ctx.fillStyle = `rgba(224, 242, 254, ${(nightLights * 0.78).toFixed(2)})`;
        ctx.fillRect(sx - 1.5, sy - hH * 0.6, 3, 2);
      }
    } else if (biome === 'island' && frac > 0.88) {
      // Coastal lighthouse
      const lh = 16 * scale;
      ctx.fillStyle = daylight > 0.35 ? '#F8FAFC' : '#CBD5E1';
      ctx.fillRect(sx - 2 * scale, sy - lh, 4 * scale, lh);
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(sx, sy - lh, 2.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawInfinityAirport(
  ctx: CanvasRenderingContext2D,
  apt: InfinityAirport,
  world: FlightWorld,
  inf: InfinityState,
  vp: ViewportCamera,
  width: number
): void {
  const startX = apt.worldStartX - inf.originOffsetX;
  const endX = apt.worldEndX - inf.originOffsetX;
  const isAssignedArrival = inf.atc.assignedAirport?.id === apt.id;
  const isClosed = apt.status === 'closed';
  const sx1 = worldToScreenX(startX, vp);
  const sx2 = worldToScreenX(endX, vp);
  if (sx2 < -80 || sx1 > width + 80) return;

  const sy = worldToScreenY(apt.elevation, vp);
  const scale = clamp(vp.zoom / 3.0, 0.56, 1.15);
  const daylight = inf.clock.daylight;

  // 1. Airfield Control Tower
  const towerX = worldToScreenX(startX + Math.min(200, apt.runwayLength * 0.2), vp);
  if (towerX > -40 && towerX < width + 40) {
    const towerH = (isAssignedArrival ? 32 : 24) * scale;
    const cabW = (isAssignedArrival ? 16 : 12) * scale;
    const cabH = 6.5 * scale;
    const transmitting = isAssignedArrival && world.approach.atcTransmittingTimer > 0;
    ctx.save();
    ctx.fillStyle = rgbCss(lerpRgb([30, 45, 69], [148, 163, 184], daylight));
    ctx.beginPath();
    ctx.moveTo(towerX - 5 * scale, sy);
    ctx.lineTo(towerX - 3 * scale, sy - towerH + cabH);
    ctx.lineTo(towerX + 3 * scale, sy - towerH + cabH);
    ctx.lineTo(towerX + 5 * scale, sy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = rgbCss(lerpRgb([43, 63, 94], [100, 116, 139], daylight));
    ctx.fillRect(towerX - cabW * 0.5, sy - towerH, cabW, cabH);
    ctx.fillStyle = '#BAE6FD';
    ctx.fillRect(towerX - cabW * 0.4, sy - towerH + 1.8, cabW * 0.8, Math.max(1.8, cabH * 0.42));

    ctx.fillStyle = isClosed
      ? '#EF4444'
      : transmitting
        ? '#38BDF8'
        : isAssignedArrival
          ? '#10B981'
          : '#EF4444';
    ctx.beginPath();
    ctx.arc(towerX, sy - towerH - 5 * scale, transmitting ? 2.1 : 1.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Approach Lighting System for Assigned Arrival Airport
  if (isAssignedArrival && !isClosed) {
    const seqSlot = Math.floor(world.simTime * 7.5) % 5;
    for (let i = 0; i < 5; i += 1) {
      const lxWorld = startX - (5 - i) * 40;
      const lx = worldToScreenX(lxWorld, vp);
      if (lx < -10 || lx > width + 10) continue;
      const gy = sampleInfinityHeightLocal(inf, lxWorld);
      const lsy = worldToScreenY(gy, vp);
      const isLit = seqSlot === i;
      ctx.fillStyle = isLit ? '#FFFFFF' : '#94A3B8';
      ctx.beginPath();
      ctx.arc(lx, lsy - 4, isLit ? 2.0 : 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 3. Flush Asphalt Runway Deck
  const visX1 = Math.max(-16, sx1);
  const visX2 = Math.min(width + 16, sx2);
  const deckH = clamp(vp.zoom * 2.4, 6.2, 9.5);
  if (visX2 > visX1) {
    const visW = visX2 - visX1;
    ctx.save();
    ctx.fillStyle = rgbCss(lerpRgb([18, 28, 44], [51, 65, 85], daylight));
    ctx.fillRect(visX1, sy, visW, deckH);
    ctx.fillStyle = rgbCss(lerpRgb([71, 85, 105], [148, 163, 184], daylight));
    ctx.fillRect(visX1, sy, visW, 1.3);

    // Centerline dashes
    const dashPitchM = 28;
    const dashLenM = 14;
    const dashMin = Math.max(startX + 24, vp.camX - (vp.anchorX + 40) / vp.zoom);
    const dashMax = Math.min(endX - 24, vp.camX + (width - vp.anchorX + 40) / vp.zoom);
    if (dashMax > dashMin) {
      const firstI = Math.max(0, Math.floor((dashMin - (startX + 24)) / dashPitchM));
      const lastI = Math.ceil((dashMax - (startX + 24)) / dashPitchM);
      ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
      const cy = sy + deckH * 0.46;
      for (let i = firstI; i <= lastI; i += 1) {
        const px1 = Math.max(visX1, worldToScreenX(startX + 24 + i * dashPitchM, vp));
        const px2 = Math.min(visX2, worldToScreenX(Math.min(endX - 24, startX + 24 + i * dashPitchM + dashLenM), vp));
        if (px2 - px1 >= 1.2) ctx.fillRect(px1, cy, px2 - px1, 1.2);
      }
    }

    // Night/twilight edge lights
    if (daylight < 0.72) {
      const pitch = 52;
      const minL = Math.max(startX + 22, vp.camX - (vp.anchorX + 20) / vp.zoom);
      const maxL = Math.min(endX - 22, vp.camX + (width - vp.anchorX + 20) / vp.zoom);
      const f = Math.max(0, Math.floor((minL - (startX + 22)) / pitch));
      const l = Math.ceil((maxL - (startX + 22)) / pitch);
      ctx.fillStyle = isClosed ? '#EF4444' : '#E0F2FE';
      for (let i = f; i <= l; i += 1) {
        const lx = worldToScreenX(startX + 22 + i * pitch, vp);
        if (lx > visX1 + 2 && lx < visX2 - 2) {
          ctx.beginPath();
          ctx.arc(lx, sy - 0.5, 1.15, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Threshold lights
    if (sx1 >= -8 && sx1 <= width + 8) {
      ctx.fillStyle = isClosed ? '#EF4444' : isAssignedArrival ? '#10B981' : '#38BDF8';
      ctx.beginPath();
      ctx.arc(sx1 + 1.5, sy - 0.8, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (sx2 >= -8 && sx2 <= width + 8) {
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(sx2 - 1.5, sy - 0.8, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // PAPI on assigned arrival airport
    if (isAssignedArrival && !isClosed) {
      const papiX = worldToScreenX(startX + 112, vp);
      if (papiX > -24 && papiX < width + 24) {
        const distToAim = startX + 120 - world.aircraft.x;
        const heightAboveAim = Math.max(0, world.aircraft.y - apt.elevation - 2.0);
        const glideAngle = distToAim > 18 ? Math.atan2(heightAboveAim, distToAim) * RAD_TO_DEG : 3.2;
        const bx = papiX - 12;
        const by = sy - 8.5;
        ctx.fillStyle = '#0B1320';
        ctx.fillRect(bx, by, 24, 6);
        const angles = [2.4, 2.9, 3.6, 4.2];
        for (let i = 0; i < 4; i += 1) {
          ctx.fillStyle = glideAngle >= angles[i] ? '#FFFFFF' : '#EF4444';
          ctx.beginPath();
          ctx.arc(bx + 3.8 + i * 5.4, by + 3, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Airport code label cleanly below subgrade
    if (sx1 > -70 && sx1 < width + 20) {
      ctx.fillStyle = isClosed ? '#EF4444' : isAssignedArrival ? '#10B981' : '#94A3B8';
      ctx.font = `700 8px ${FONT_MONO}`;
      ctx.textAlign = 'left';
      const statusTag = isClosed ? ' [CLSD]' : isAssignedArrival ? ' [ARR]' : '';
      ctx.fillText(
        `${apt.code} ${Math.round(apt.runwayLength)}M${statusTag}`,
        Math.max(12, sx1 + 4),
        sy + deckH + 12
      );
    }
    ctx.restore();
  }
}

/**
 * Renders Infinity Mode's continuous biome-colored procedural terrain, ocean water,
 * biome landmarks, and all visible procedural airports.
 */
export function drawInfinityTerrainAndAirports(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  inf: InfinityState,
  vp: ViewportCamera,
  width: number,
  height: number
): void {
  const minWorldX = vp.camX - (vp.anchorX + 60) / vp.zoom;
  const maxWorldX = vp.camX + (width - vp.anchorX + 60) / vp.zoom;
  const stepMeters = clamp(6 / vp.zoom, 2.5, 16);
  const airports = getVisibleInfinityAirports(inf, minWorldX, maxWorldX);

  const sampleXs: number[] = [minWorldX];
  const firstStep = Math.floor(minWorldX / stepMeters) * stepMeters;
  for (let wx = firstStep + stepMeters; wx < maxWorldX; wx += stepMeters) {
    sampleXs.push(wx);
  }
  for (let i = 0; i < airports.length; i += 1) {
    const aStart = airports[i].worldStartX - inf.originOffsetX;
    const aEnd = airports[i].worldEndX - inf.originOffsetX;
    for (const cx of [aStart - 20, aStart, aEnd, aEnd + 20]) {
      if (cx > minWorldX && cx < maxWorldX) sampleXs.push(cx);
    }
  }
  sampleXs.push(maxWorldX);
  sampleXs.sort((a, b) => a - b);

  const daylight = inf.clock.daylight;
  const centerBiome = sampleInfinityBiomeLocal(inf, vp.camX);
  const centerPal = getBiomePalette(centerBiome, daylight);

  // Biome landmarks (trees, city silhouettes, settlements, island lighthouses)
  drawInfinityProps(ctx, inf, vp, minWorldX, maxWorldX, airports, width, height);

  // Continuous landmass fill
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(worldToScreenX(sampleXs[0], vp), height + 4);
  for (let i = 0; i < sampleXs.length; i += 1) {
    const wx = sampleXs[i];
    const wy = sampleInfinityHeightLocal(inf, wx);
    ctx.lineTo(worldToScreenX(wx, vp), worldToScreenY(wy, vp));
  }
  ctx.lineTo(worldToScreenX(sampleXs[sampleXs.length - 1], vp), height + 4);
  ctx.closePath();

  const refY = worldToScreenY(Math.max(10, world.aircraft.y - world.aircraft.agl), vp);
  const earthGrad = ctx.createLinearGradient(0, Math.max(40, refY - 40), 0, height);
  earthGrad.addColorStop(0, rgbCss(centerPal.top));
  earthGrad.addColorStop(1, rgbCss(centerPal.deep));
  ctx.fillStyle = earthGrad;
  ctx.fill();

  // Per-segment biome-colored surface rim contour (ocean shimmer, desert sand, alpine snow, emerald grass)
  ctx.lineWidth = 2.0;
  for (let i = 1; i < sampleXs.length; i += 1) {
    const x0 = sampleXs[i - 1];
    const x1 = sampleXs[i];
    const midX = (x0 + x1) * 0.5;
    const segBiome = sampleInfinityBiomeLocal(inf, midX);
    const segPal = getBiomePalette(segBiome, daylight);
    const sx0 = worldToScreenX(x0, vp);
    const sy0 = worldToScreenY(sampleInfinityHeightLocal(inf, x0), vp);
    const sx1 = worldToScreenX(x1, vp);
    const sy1 = worldToScreenY(sampleInfinityHeightLocal(inf, x1), vp);
    ctx.strokeStyle = rgbCss(segPal.rim, segBiome === 'ocean' ? 0.9 : 0.82);
    ctx.beginPath();
    ctx.moveTo(sx0, sy0);
    ctx.lineTo(sx1, sy1);
    ctx.stroke();
  }
  ctx.restore();

  // Procedural airports (towers, runways, markings, lights, PAPI on assigned arrival)
  for (let i = 0; i < airports.length; i += 1) {
    drawInfinityAirport(ctx, airports[i], world, inf, vp, width);
  }
}

/**
 * Renders autonomous civilian air traffic operating in the Infinity airspace
 * plus clean aviation TCAS conflict indicators when relevant.
 */
export function drawInfinityTraffic(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  inf: InfinityState,
  vp: ViewportCamera,
  width: number,
  height: number
): void {
  const traffic = inf.traffic;
  if (traffic.length === 0) return;

  const conflictId = inf.tcas.conflict?.trafficId ?? null;
  const conflictSeverity = inf.tcas.conflict?.severity ?? null;

  for (let i = 0; i < traffic.length; i += 1) {
    const t: TrafficAircraft = traffic[i];
    const sx = worldToScreenX(t.x, vp);
    const sy = worldToScreenY(t.y, vp);
    if (sx < -40 || sx > width + 40 || sy < 34 || sy > height - 28) continue;

    const sizeMult = t.aircraftType === 'heavy' ? 1.18 : t.aircraftType === 'commuter' ? 0.78 : 0.96;
    const s = Math.max(vp.zoom, 2.25) * sizeMult;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(t.direction, 1);
    ctx.rotate(-t.pitch);

    // Subtle contrail behind traffic
    const trailGrad = ctx.createLinearGradient(-5 * s, 0, -24 * s, 0);
    trailGrad.addColorStop(0, 'rgba(224, 242, 254, 0.34)');
    trailGrad.addColorStop(1, 'rgba(224, 242, 254, 0)');
    ctx.strokeStyle = trailGrad;
    ctx.lineWidth = Math.max(1.2, 0.32 * s);
    ctx.beginPath();
    ctx.moveTo(-4.5 * s, 0.3 * s);
    ctx.lineTo(-24 * s, 0.3 * s);
    ctx.stroke();

    // Swept vertical tailfin (distinct civilian livery colors, zero yellow)
    ctx.fillStyle = t.isPriorityEmergency ? '#DC2626' : t.id % 2 === 0 ? '#0284C7' : '#334155';
    ctx.beginPath();
    ctx.moveTo(-4.2 * s, -0.3 * s);
    ctx.lineTo(-6.8 * s, -3.1 * s);
    ctx.lineTo(-5.3 * s, -3.1 * s);
    ctx.lineTo(-2.8 * s, -0.4 * s);
    ctx.closePath();
    ctx.fill();

    // Fuselage
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    ctx.moveTo(6.2 * s, 0.2 * s);
    ctx.quadraticCurveTo(5.2 * s, -0.85 * s, 3.0 * s, -0.88 * s);
    ctx.lineTo(-4.2 * s, -0.72 * s);
    ctx.lineTo(-6.6 * s, -0.18 * s);
    ctx.lineTo(-6.4 * s, 0.38 * s);
    ctx.lineTo(4.0 * s, 0.82 * s);
    ctx.quadraticCurveTo(5.8 * s, 0.78 * s, 6.2 * s, 0.2 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Wing & turbofan
    ctx.fillStyle = '#94A3B8';
    ctx.beginPath();
    ctx.moveTo(1.8 * s, 0.1 * s);
    ctx.lineTo(-2.1 * s, 0.35 * s);
    ctx.lineTo(-1.9 * s, 0.72 * s);
    ctx.lineTo(2.0 * s, 0.48 * s);
    ctx.closePath();
    ctx.fill();

    // Aviation strobe
    const blink = (world.simTime + t.id * 0.37) % 1.4 < 0.11;
    if (blink) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-6.6 * s, -0.1 * s, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Crisp aviation TCAS diamond & relative altitude delta for nearby or conflicting traffic
    const isConflict = t.id === conflictId;
    const distM = Math.hypot(t.x - world.aircraft.x, t.y - world.aircraft.y);
    if (isConflict || distM < 1800) {
      const relAltM = Math.round(t.y - world.aircraft.y);
      const tagColor = isConflict
        ? conflictSeverity === 'RA'
          ? '#DC2626'
          : '#BE123C'
        : '#38BDF8';
      ctx.save();
      ctx.strokeStyle = tagColor;
      ctx.lineWidth = isConflict ? 1.5 : 1.0;
      const r = isConflict ? 9 : 6.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy - r);
      ctx.lineTo(sx + r, sy);
      ctx.lineTo(sx, sy + r);
      ctx.lineTo(sx - r, sy);
      ctx.closePath();
      ctx.stroke();

      ctx.fillStyle = tagColor;
      ctx.font = `700 7.5px ${FONT_MONO}`;
      ctx.textAlign = 'center';
      ctx.fillText(
        `${t.callsign} ${relAltM >= 0 ? '+' : ''}${relAltM}M`,
        sx,
        sy - r - 4
      );
      ctx.restore();
    }
  }
}

/**
 * Renders foreground atmospheric precipitation (slanted rain / drifting snow)
 * and low-visibility fog haze coupled directly to live Infinity atmosphere data.
 */
export function drawInfinityWeatherOverlay(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  inf: InfinityState,
  width: number,
  height: number
): void {
  const { atmosphere, clock } = inf;

  // 1. Visibility / Fog Atmospheric Veil (preserves readability while reflecting real visibilityM)
  const fogFactor = clamp(1 - (atmosphere.visibilityM - 450) / 5200, 0, 0.56);
  if (fogFactor > 0.03) {
    const fogRgb = lerpRgb([30, 48, 72], [218, 232, 244], clock.daylight);
    ctx.save();
    ctx.fillStyle = rgbCss(fogRgb, fogFactor);
    ctx.fillRect(0, 38, width, height - 68);
    ctx.restore();
  }

  // 2. Precipitation Streaks (Rain / Snow)
  if (atmosphere.precipType !== 'none' && atmosphere.precipIntensity > 0.04) {
    const intensity = clamp(atmosphere.precipIntensity, 0, 1);
    const count = Math.round(18 + intensity * 56);
    const windSlant = clamp(-world.aircraft.vx * 0.25 + atmosphere.wx * 0.8, -28, 12);

    ctx.save();
    if (atmosphere.precipType === 'rain') {
      ctx.strokeStyle = clock.daylight > 0.4 ? 'rgba(224, 242, 254, 0.42)' : 'rgba(186, 230, 253, 0.36)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      for (let i = 0; i < count; i += 1) {
        const seedX =
          (((i * 73.1 + world.simTime * (windSlant * 18 - 110)) % (width + 60)) + (width + 60)) %
            (width + 60) -
          30;
        const seedY =
          (((i * 41.7 + world.simTime * (340 + intensity * 160)) % (height - 68)) + (height - 68)) %
            (height - 68) +
          38;
        const len = 9 + intensity * 10;
        ctx.moveTo(seedX, seedY);
        ctx.lineTo(seedX + windSlant * 0.35, seedY + len);
      }
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
      for (let i = 0; i < count; i += 1) {
        const seedX =
          (((i * 91.3 + world.simTime * (windSlant * 6 - 35) + Math.sin(world.simTime * 2 + i) * 14) %
            (width + 40)) +
            (width + 40)) %
            (width + 40) -
          20;
        const seedY =
          (((i * 53.9 + world.simTime * (42 + intensity * 38)) % (height - 68)) + (height - 68)) %
            (height - 68) +
          38;
        const r = 1.0 + (i % 3) * 0.5;
        ctx.beginPath();
        ctx.arc(seedX, seedY, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
