import { RAD_TO_DEG, clamp } from './config';
import {
  getVisibleInfinityAirports,
  sampleInfinityBiomeLocal,
  sampleInfinityHeightLocal,
  wrapPlanetX,
  wrappedDeltaX,
} from './infinityWorld';
import type {
  FlightWorld,
  InfinityAirport,
  InfinityBiome,
  InfinityMountainStyle,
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

// Smooth 24-hour atmospheric keyframe table (Dawn -> Sunrise -> Morning -> Midday -> Afternoon -> Golden Hour -> Sunset -> Twilight -> Deep Night)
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

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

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

/**
 * Subtle visual Earth curvature drop in screen pixels for horizon layers (peaks at screen edges,
 * zero at aircraft anchor so runways and landing gear remain 100% mathematically flush!).
 */
function horizonCurvatureDropPx(sx: number, width: number, strengthPx: number): number {
  const norm = (sx - width * 0.5) / Math.max(1, width * 0.5);
  return norm * norm * strengthPx;
}

/**
 * Subtle planetary curvature drop in meters for distant terrain/world coordinates relative to camera X.
 * Zero right under the aircraft (`dx = 0`) so tire contact on runways is exact to the sub-pixel,
 * while distant coastlines and mountain ranges curve gently like flying above a spherical Earth.
 */
function worldCurvatureDropMeters(localX: number, vp: ViewportCamera): number {
  const dx = localX - vp.camX;
  // R_vis = 26,000m -> 0.0m at dx=0, ~0.2m at dx=100m, ~4.8m at dx=500m
  return (dx * dx) / 52000;
}

function worldToScreenX(wx: number, vp: ViewportCamera): number {
  return vp.anchorX + (wx - vp.camX) * vp.zoom;
}

function worldToScreenYCurved(wx: number, wy: number, vp: ViewportCamera): number {
  const curvedY = wy - worldCurvatureDropMeters(wx, vp);
  return vp.anchorY - (curvedY - vp.camY) * vp.zoom;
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

  const overcast = clamp(cloudCover * 0.42 + stormIntensity * 0.65, 0, 0.85);
  if (overcast > 0.02) {
    zenith = lerpRgb(zenith, [32, 44, 62], overcast * 0.72);
    mid = lerpRgb(mid, [52, 66, 86], overcast * 0.68);
    horizon = lerpRgb(horizon, [78, 94, 114], overcast * 0.58);
    cloudTop = lerpRgb(cloudTop, [120, 136, 158], overcast * 0.72);
    cloudBase = lerpRgb(cloudBase, [30, 40, 56], overcast * 0.80);
    farHill = lerpRgb(farHill, [42, 54, 72], overcast * 0.45);
    nearHill = lerpRgb(nearHill, [26, 36, 52], overcast * 0.40);
  }

  return { zenith, mid, horizon, cloudTop, cloudBase, farHill, nearHill };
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
  grad.addColorStop(0, rgbCss(topRgb, 0.72));
  grad.addColorStop(0.45, rgbCss(lerpRgb(topRgb, baseRgb, 0.42), 0.54));
  grad.addColorStop(0.82, rgbCss(baseRgb, 0.40));
  grad.addColorStop(1, rgbCss(baseRgb, 0.03));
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

/**
 * Renders pre-baked planetary cloud catalog with strictly monotonic wind drift (`inf.cloudDriftM`)
 * and smooth per-cloud alpha fading — ZERO left-right jumping and ZERO pop-in/pop-out!
 */
function drawBakedPlanetaryClouds(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  inf: InfinityState,
  width: number,
  height: number,
  cloudTop: Rgb,
  cloudBase: Rgb
): void {
  const skyTop = 40;
  const skyH = Math.max(120, height - 72);
  const planet = inf.planet;
  const globalCamX = inf.originOffsetX + world.camera.x;
  const cover = inf.smoothedCloudCover;
  const stormExtraH = inf.atmosphere.stormIntensity * 7;

  // Smooth unclamped vertical parallax (glides evenly from runway takeoff to cruise altitude)
  const smoothCamY = Math.tanh(world.camera.y / 380);

  for (let i = 0; i < planet.clouds.length; i += 1) {
    const c = planet.clouds[i];
    const coverFade = smoothstep(c.minCloudCover - 0.14, c.minCloudCover + 0.18, cover);
    if (coverFade <= 0.01) continue;

    // Layer parallax speed in px per meter of planetary longitude (strictly fixed per layer)
    const pxPerMeter = c.layer === 0 ? 0.045 : c.layer === 1 ? 0.12 : 0.22;
    const driftFactor = c.layer === 0 ? 0.45 : c.layer === 1 ? 0.80 : 1.15;
    const cloudGlobalX = wrapPlanetX(c.planetX - inf.cloudDriftM * driftFactor, planet.circumferenceM);
    const dxMeters = wrappedDeltaX(wrapPlanetX(globalCamX, planet.circumferenceM), cloudGlobalX, planet.circumferenceM);
    const sx = width * 0.5 + dxMeters * pxPerMeter;

    const margin = c.widthPx * 1.4;
    if (sx < -margin || sx > width + margin) continue;

    const vertScale = c.layer === 0 ? 18 : c.layer === 1 ? 46 : 78;
    const curveDrop = horizonCurvatureDropPx(sx, width, c.layer === 0 ? 6 : c.layer === 1 ? 12 : 16);
    const sy = skyTop + skyH * c.altitudeFrac + smoothCamY * vertScale + curveDrop;
    if (sy < skyTop - 28 || sy > height - 42) continue;

    if (c.layer === 0) {
      ctx.save();
      const cGrad = ctx.createLinearGradient(sx - c.widthPx * 0.5, sy, sx + c.widthPx * 0.5, sy);
      const a = coverFade * (0.14 + cover * 0.12);
      cGrad.addColorStop(0, rgbCss(cloudTop, 0));
      cGrad.addColorStop(0.5, rgbCss(cloudTop, a));
      cGrad.addColorStop(1, rgbCss(cloudTop, 0));
      ctx.fillStyle = cGrad;
      ctx.beginPath();
      ctx.ellipse(sx, sy, c.widthPx * 0.5, c.heightPx, -0.015, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      const layerAlpha = c.layer === 1 ? 0.80 : 0.72;
      drawTintedCloudBank(
        ctx,
        sx,
        sy,
        c.widthPx,
        c.heightPx + stormExtraH,
        c.shapeIdx,
        coverFade * layerAlpha,
        cloudTop,
        cloudBase
      );
    }
  }
}

function getMountainStyleColors(
  style: InfinityMountainStyle,
  daylight: number,
  horizonRgb: Rgb,
  hazeAmt: number
): { body: Rgb; shadow: Rgb; lit: Rgb; snow: Rgb } {
  let body: Rgb;
  let shadow: Rgb;
  let lit: Rgb;
  switch (style) {
    case 'alpine':
      body = lerpRgb([24, 38, 62], [84, 102, 128], daylight);
      shadow = lerpRgb([14, 24, 44], [52, 68, 92], daylight);
      lit = lerpRgb([74, 102, 138], [148, 170, 196], daylight);
      break;
    case 'volcanic':
      body = lerpRgb([20, 26, 44], [64, 72, 90], daylight);
      shadow = lerpRgb([11, 16, 30], [38, 44, 58], daylight);
      lit = lerpRgb([66, 76, 102], [116, 124, 142], daylight);
      break;
    case 'mesa':
      body = lerpRgb([42, 34, 48], [156, 108, 82], daylight);
      shadow = lerpRgb([24, 20, 34], [104, 68, 52], daylight);
      lit = lerpRgb([82, 66, 76], [208, 156, 118], daylight);
      break;
    case 'highland':
    default:
      body = lerpRgb([16, 38, 54], [60, 106, 92], daylight);
      shadow = lerpRgb([10, 24, 38], [38, 74, 66], daylight);
      lit = lerpRgb([44, 78, 98], [104, 152, 130], daylight);
      break;
  }
  const snow = lerpRgb([186, 212, 242], [248, 252, 255], daylight);
  return {
    body: lerpRgb(body, horizonRgb, hazeAmt),
    shadow: lerpRgb(shadow, horizonRgb, hazeAmt * 0.85),
    lit: lerpRgb(lit, horizonRgb, hazeAmt * 0.65),
    snow: lerpRgb(snow, horizonRgb, hazeAmt * 0.45),
  };
}

/**
 * Renders a pre-baked smooth planetary mountain range anchored strictly to planetary sample indices
 * with geological detail per region (alpine snowcaps & faceted rock lighting, volcanic cones & mist,
 * desert mesa horizontal rock strata, highland rolling ridges & valley haze) — ZERO jump or shimmer!
 */
function drawDetailedPlanetaryRidge(
  ctx: CanvasRenderingContext2D,
  inf: InfinityState,
  globalCamX: number,
  camY: number,
  width: number,
  height: number,
  ridgeData: Float32Array,
  pxPerMeter: number,
  baseFracY: number,
  vertScalePx: number,
  curveStrengthPx: number,
  hazeAmt: number,
  horizonRgb: Rgb,
  cloudTopRgb: Rgb,
  lightX: number,
  simTime: number,
  depthLayer: 0 | 1 | 2
): void {
  const planet = inf.planet;
  const smoothCamY = Math.tanh(camY / 420);
  const baseY = height * baseFracY + smoothCamY * vertScalePx;
  if (baseY - 125 > height) return;

  const daylight = inf.clock.daylight;
  const halfSpanM = (width * 0.5 + 54) / pxPerMeter;
  const minGlobalM = globalCamX - halfSpanM;
  const maxGlobalM = globalCamX + halfSpanM;

  // Step in integer multiples of pre-baked sampleStepM (20m) so vertices NEVER shimmer!
  const stepSamples = Math.max(1, Math.round((depthLayer === 0 ? 6 : 7) / (pxPerMeter * planet.sampleStepM)));
  const stepM = stepSamples * planet.sampleStepM;
  const firstIdx = Math.floor(minGlobalM / stepM) * stepSamples;
  const lastIdx = Math.ceil(maxGlobalM / stepM) * stepSamples;

  type RidgePt = {
    sx: number;
    sy: number;
    h: number;
    style: InfinityMountainStyle;
    lat: number;
  };
  const pts: RidgePt[] = [];
  for (let idx = firstIdx; idx <= lastIdx; idx += stepSamples) {
    const worldM = idx * planet.sampleStepM;
    const sx = width * 0.5 + (worldM - globalCamX) * pxPerMeter;
    const wrappedIdx =
      ((idx % planet.sampleCount) + planet.sampleCount) % planet.sampleCount;
    const h = ridgeData[wrappedIdx];
    const sy = baseY - h + horizonCurvatureDropPx(sx, width, curveStrengthPx);
    pts.push({
      sx,
      sy,
      h,
      style: planet.mountainStyles[wrappedIdx],
      lat: planet.latitudes[wrappedIdx],
    });
  }
  if (pts.length < 2) return;

  ctx.save();

  // 1. Main mountain mass polygon with smooth horizontal geological tint gradient
  ctx.beginPath();
  ctx.moveTo(pts[0].sx, height + 4);
  for (let i = 0; i < pts.length; i += 1) {
    ctx.lineTo(pts[i].sx, pts[i].sy);
  }
  ctx.lineTo(pts[pts.length - 1].sx, height + 4);
  ctx.closePath();

  const horizFill = ctx.createLinearGradient(0, 0, width, 0);
  const stops = 6;
  for (let s = 0; s <= stops; s += 1) {
    const frac = s / stops;
    const sampleWorldM = globalCamX + (frac - 0.5) * (width / pxPerMeter);
    const wIdx =
      Math.floor(wrapPlanetX(sampleWorldM, planet.circumferenceM) / planet.sampleStepM) %
      planet.sampleCount;
    const stCol = getMountainStyleColors(planet.mountainStyles[wIdx], daylight, horizonRgb, hazeAmt);
    horizFill.addColorStop(frac, rgbCss(stCol.body));
  }
  ctx.fillStyle = horizFill;
  ctx.fill();

  // Clip all geological detail (facets, snowcaps, canyon strata, valley mist) inside the mountain silhouette
  ctx.save();
  ctx.clip();

  // 2. Peak-anchored diagonal sunlit/moonlit ridge facets, alpine snowcaps, & desert mesa strata
  const snowThreshold = depthLayer === 0 ? 44 : depthLayer === 1 ? 32 : 999;
  const lightFromRight = lightX >= width * 0.5;

  for (let i = 1; i < pts.length - 1; i += 1) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const stCol = getMountainStyleColors(curr.style, daylight, horizonRgb, hazeAmt);

    // True peak detection for diagonal alpine/volcanic ridge facets (zero vertical-strip seams!)
    const isPeak = curr.h >= prev.h && curr.h > next.h;
    if (depthLayer <= 1 && isPeak && curr.h > 24 && (curr.style === 'alpine' || curr.style === 'volcanic')) {
      // Walk left & right along slope to find the natural valley shoulders of this peak
      let lIdx = i - 1;
      while (lIdx > 0 && pts[lIdx - 1].h <= pts[lIdx].h && i - lIdx < 6) lIdx -= 1;
      let rIdx = i + 1;
      while (rIdx < pts.length - 1 && pts[rIdx + 1].h <= pts[rIdx].h && rIdx - i < 6) rIdx += 1;

      const leftShoulder = pts[lIdx];
      const rightShoulder = pts[rIdx];
      const ridgeDropY = Math.min(height + 4, curr.sy + curr.h * 0.92);
      const ridgeMidX = curr.sx + (lightFromRight ? -curr.h * 0.14 : curr.h * 0.14);
      const facetAlpha =
        (curr.style === 'alpine' ? 0.36 : 0.30) * (1 - hazeAmt * 0.45);

      // Left triangular flank (from summit down to left shoulder & central spine)
      ctx.fillStyle = lightFromRight
        ? rgbCss(stCol.shadow, facetAlpha)
        : rgbCss(stCol.lit, facetAlpha);
      ctx.beginPath();
      ctx.moveTo(curr.sx, curr.sy);
      ctx.lineTo(leftShoulder.sx, leftShoulder.sy);
      ctx.lineTo(leftShoulder.sx, ridgeDropY);
      ctx.lineTo(ridgeMidX, ridgeDropY);
      ctx.closePath();
      ctx.fill();

      // Right triangular flank (from summit down to right shoulder & central spine)
      ctx.fillStyle = lightFromRight
        ? rgbCss(stCol.lit, facetAlpha)
        : rgbCss(stCol.shadow, facetAlpha);
      ctx.beginPath();
      ctx.moveTo(curr.sx, curr.sy);
      ctx.lineTo(rightShoulder.sx, rightShoulder.sy);
      ctx.lineTo(rightShoulder.sx, ridgeDropY);
      ctx.lineTo(ridgeMidX, ridgeDropY);
      ctx.closePath();
      ctx.fill();

      // Glacial snowcap clinging naturally to the upper summit ridge
      const hasSnow =
        (curr.style === 'alpine' && curr.h > snowThreshold) ||
        (curr.style === 'volcanic' && curr.h > snowThreshold + 10) ||
        (Math.abs(curr.lat) > 0.58 && curr.h > snowThreshold - 10);

      if (hasSnow) {
        const capFrac = clamp((curr.h - snowThreshold + 16) / Math.max(24, curr.h), 0.20, 0.44);
        const capLx = curr.sx + (leftShoulder.sx - curr.sx) * capFrac;
        const capLy = curr.sy + (leftShoulder.sy - curr.sy) * capFrac;
        const capRx = curr.sx + (rightShoulder.sx - curr.sx) * capFrac;
        const capRy = curr.sy + (rightShoulder.sy - curr.sy) * capFrac;
        const capMidY = Math.max(capLy, capRy) + 3.5;

        // Lit side of snowcap (crisp snow white)
        ctx.fillStyle = rgbCss(stCol.snow, depthLayer === 0 ? 0.72 : 0.84);
        ctx.beginPath();
        ctx.moveTo(curr.sx, curr.sy);
        ctx.lineTo(capLx, capLy);
        ctx.lineTo(curr.sx + (capLx - curr.sx) * 0.35, capMidY - 2);
        ctx.lineTo(curr.sx, capMidY);
        ctx.lineTo(curr.sx + (capRx - curr.sx) * 0.40, capMidY - 2.5);
        ctx.lineTo(capRx, capRy);
        ctx.closePath();
        ctx.fill();

        // Subtle cool shadow on shaded half of snowcap
        ctx.fillStyle = rgbCss(lerpRgb(stCol.snow, stCol.shadow, 0.38), depthLayer === 0 ? 0.42 : 0.52);
        ctx.beginPath();
        ctx.moveTo(curr.sx, curr.sy);
        if (lightFromRight) {
          ctx.lineTo(capLx, capLy);
          ctx.lineTo(curr.sx + (capLx - curr.sx) * 0.35, capMidY - 2);
          ctx.lineTo(curr.sx, capMidY);
        } else {
          ctx.lineTo(capRx, capRy);
          ctx.lineTo(curr.sx + (capRx - curr.sx) * 0.40, capMidY - 2.5);
          ctx.lineTo(curr.sx, capMidY);
        }
        ctx.closePath();
        ctx.fill();
      }
    }

    // Desert Mesa horizontal sedimentary rock strata bands
    if (curr.style === 'mesa' && curr.h > 20 && i % 2 === 0) {
      const bandW = Math.max(8, next.sx - prev.sx + 2);
      ctx.fillStyle = rgbCss(stCol.lit, 0.24 * (1 - hazeAmt * 0.4));
      ctx.fillRect(prev.sx, curr.sy + 5, bandW, 2.2);
      ctx.fillStyle = rgbCss(stCol.shadow, 0.26 * (1 - hazeAmt * 0.4));
      ctx.fillRect(prev.sx, curr.sy + 11, bandW, 2.6);
      if (curr.h > 34) {
        ctx.fillStyle = rgbCss(stCol.lit, 0.18 * (1 - hazeAmt * 0.4));
        ctx.fillRect(prev.sx, curr.sy + 19, bandW, 2.0);
      }
    }
  }

  // 3. Soft valley atmospheric mist rising from the base of the mountain layer
  const mistGrad = ctx.createLinearGradient(0, baseY - 26, 0, Math.min(height, baseY + 34));
  mistGrad.addColorStop(0, rgbCss(horizonRgb, 0));
  mistGrad.addColorStop(0.65, rgbCss(horizonRgb, depthLayer === 0 ? 0.34 : depthLayer === 1 ? 0.24 : 0.14));
  mistGrad.addColorStop(1, rgbCss(horizonRgb, depthLayer === 0 ? 0.46 : 0.22));
  ctx.fillStyle = mistGrad;
  ctx.fillRect(0, baseY - 26, width, Math.max(40, height - baseY + 36));

  ctx.restore(); // end mountain silhouette clip

  // 4. Delicate curved volcanic steam veil (zero hard oval shapes!)
  if (depthLayer === 0) {
    for (let i = 2; i < pts.length - 2; i += 3) {
      const p = pts[i];
      if (p.style === 'volcanic' && p.h > 52 && p.h >= pts[i - 1].h && p.h >= pts[i + 1].h) {
        const drift = Math.sin(simTime * 0.32 + i) * 5;
        const wispGrad = ctx.createLinearGradient(p.sx - 24 + drift, p.sy - 4, p.sx + 28 + drift, p.sy - 10);
        wispGrad.addColorStop(0, rgbCss(cloudTopRgb, 0));
        wispGrad.addColorStop(0.45, rgbCss(cloudTopRgb, 0.16));
        wispGrad.addColorStop(1, rgbCss(cloudTopRgb, 0));
        ctx.strokeStyle = wispGrad;
        ctx.lineWidth = 4.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(p.sx - 20 + drift, p.sy - 2);
        ctx.quadraticCurveTo(p.sx + 2 + drift, p.sy - 9, p.sx + 24 + drift, p.sy - 11);
        ctx.stroke();
      }
    }
  }

  // 5. Crisp atmospheric rim light along ridge crest
  ctx.beginPath();
  ctx.moveTo(pts[0].sx, pts[0].sy);
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i].sx, pts[i].sy);
  }
  ctx.strokeStyle = rgbCss(cloudTopRgb, depthLayer === 0 ? 0.24 : depthLayer === 1 ? 0.16 : 0.11);
  ctx.lineWidth = depthLayer === 0 ? 1.0 : 0.85;
  ctx.stroke();

  ctx.restore();
}

/**
 * Renders 5 pre-baked iconic world mountain Easter Eggs around the 180 km globe
 * (Mount Fuji, Anak Krakatau, Matterhorn, Bromo-Tengger, Kilimanjaro) with
 * authentic 24-hour sun/twilight/moon lighting and architectural/geological detail.
 */
function drawPlanetaryLandmarks(
  ctx: CanvasRenderingContext2D,
  inf: InfinityState,
  globalCamX: number,
  camY: number,
  width: number,
  height: number,
  horizonRgb: Rgb,
  cloudTopRgb: Rgb,
  lightX: number,
  simTime: number
): void {
  const planet = inf.planet;
  if (!planet.landmarks || planet.landmarks.length === 0) return;

  const pxPerMeter = 0.042;
  const smoothCamY = Math.tanh(camY / 420);
  const baseY = height * 0.72 + smoothCamY * 44;
  if (baseY - 160 > height) return;

  const daylight = inf.clock.daylight;
  const twilight = inf.clock.twilight;
  const darkness = inf.clock.darkness;
  const lightFromRight = lightX >= width * 0.5;
  const camWrapped = wrapPlanetX(globalCamX, planet.circumferenceM);

  for (let i = 0; i < planet.landmarks.length; i += 1) {
    const lm = planet.landmarks[i];
    const dxMeters = wrappedDeltaX(camWrapped, lm.planetX, planet.circumferenceM);
    const cx = width * 0.5 + dxMeters * pxPerMeter;
    const halfW = lm.widthPx * 0.5;
    if (cx + halfW + 40 < 0 || cx - halfW - 40 > width) continue;

    const curveDrop = horizonCurvatureDropPx(cx, width, 18);
    const groundY = baseY + curveDrop;
    const H = lm.heightPx;
    const peakY = groundY - H;

    ctx.save();

    if (lm.kind === 'mount-fuji') {
      // 1. MOUNT FUJI (Japan) — iconic catenary silhouette, serrated snow fingers, Aka-Fuji twilight blush, lenticular cap & Chureito Pagoda
      const baseSlopeDay: Rgb = [52, 74, 114];
      const baseSlopeNight: Rgb = [18, 30, 56];
      const akaFuji: Rgb = [176, 94, 104]; // Iconic rose-terracotta sunrise/sunset blush
      let bodyRgb = lerpRgb(baseSlopeNight, baseSlopeDay, daylight);
      if (twilight > 0.15) bodyRgb = lerpRgb(bodyRgb, akaFuji, twilight * 0.48);
      bodyRgb = lerpRgb(bodyRgb, horizonRgb, 0.18);

      const shadowRgb = lerpRgb(bodyRgb, [12, 20, 38], 0.36);
      const litRgb = lerpRgb(bodyRgb, twilight > 0.2 ? [242, 166, 156] : [148, 178, 214], 0.34);
      const snowRgb = lerpRgb(
        lerpRgb([196, 218, 246], [252, 254, 255], daylight),
        [255, 220, 212],
        twilight * 0.42
      );

      // Symmetrical concave catenary cone with flat volcanic crater summit
      const drawFujiPath = () => {
        ctx.beginPath();
        ctx.moveTo(cx - halfW, height + 4);
        ctx.lineTo(cx - halfW, groundY + 6);
        ctx.bezierCurveTo(
          cx - halfW * 0.56,
          groundY - H * 0.14,
          cx - halfW * 0.24,
          peakY + H * 0.38,
          cx - 13,
          peakY + 1
        );
        // Flat iconic crater lip with subtle double rim
        ctx.lineTo(cx - 4, peakY + 2.5);
        ctx.lineTo(cx + 5, peakY + 2.2);
        ctx.lineTo(cx + 13, peakY);
        ctx.bezierCurveTo(
          cx + halfW * 0.24,
          peakY + H * 0.38,
          cx + halfW * 0.56,
          groundY - H * 0.14,
          cx + halfW,
          groundY + 6
        );
        ctx.lineTo(cx + halfW, height + 4);
        ctx.closePath();
      };

      drawFujiPath();
      const bodyGrad = ctx.createLinearGradient(cx, peakY, cx, groundY + 14);
      bodyGrad.addColorStop(0, rgbCss(bodyRgb));
      bodyGrad.addColorStop(0.75, rgbCss(lerpRgb(bodyRgb, horizonRgb, 0.22)));
      bodyGrad.addColorStop(1, rgbCss(horizonRgb, 0.85));
      ctx.fillStyle = bodyGrad;
      ctx.fill();

      // Clip directional ridge light & serrated Fuji snowcap inside the cone
      ctx.save();
      drawFujiPath();
      ctx.clip();

      // Sunlit vs shaded half slope
      ctx.fillStyle = lightFromRight ? rgbCss(shadowRgb, 0.34) : rgbCss(litRgb, 0.28);
      ctx.beginPath();
      ctx.moveTo(cx - 2, peakY);
      ctx.lineTo(cx - halfW, groundY + 6);
      ctx.lineTo(cx - 18, groundY + 6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = lightFromRight ? rgbCss(litRgb, 0.30) : rgbCss(shadowRgb, 0.34);
      ctx.beginPath();
      ctx.moveTo(cx + 2, peakY);
      ctx.lineTo(cx + halfW, groundY + 6);
      ctx.lineTo(cx + 18, groundY + 6);
      ctx.closePath();
      ctx.fill();

      // Iconic jagged Mount Fuji snowcap ("snow fingers" descending down the ravines)
      const snowBaseY = peakY + H * 0.42;
      ctx.fillStyle = rgbCss(snowRgb, 0.94);
      ctx.beginPath();
      ctx.moveTo(cx - 56, snowBaseY + 6);
      ctx.lineTo(cx - 38, snowBaseY - 12);
      ctx.lineTo(cx - 28, snowBaseY + 9);
      ctx.lineTo(cx - 16, snowBaseY - 7);
      ctx.lineTo(cx - 6, snowBaseY + 11);
      ctx.lineTo(cx + 5, snowBaseY - 9);
      ctx.lineTo(cx + 17, snowBaseY + 10);
      ctx.lineTo(cx + 28, snowBaseY - 8);
      ctx.lineTo(cx + 42, snowBaseY + 7);
      ctx.lineTo(cx + 60, snowBaseY - 6);
      ctx.lineTo(cx + 62, peakY - 4);
      ctx.lineTo(cx - 62, peakY - 4);
      ctx.closePath();
      ctx.fill();

      // Soft shadow tint on shaded half of snowcap
      ctx.fillStyle = rgbCss(lerpRgb(snowRgb, shadowRgb, 0.42), 0.34);
      ctx.fillRect(lightFromRight ? cx - 64 : cx, peakY - 4, 64, H * 0.52);

      // Gentle foothills mist
      const mist = ctx.createLinearGradient(0, groundY - 22, 0, groundY + 18);
      mist.addColorStop(0, rgbCss(horizonRgb, 0));
      mist.addColorStop(1, rgbCss(horizonRgb, 0.44));
      ctx.fillStyle = mist;
      ctx.fillRect(cx - halfW, groundY - 22, lm.widthPx, 42);
      ctx.restore();

      // Delicate lenticular cap cloud ("kasagumo") floating gracefully above Fuji's summit
      const drift = Math.sin(simTime * 0.25) * 4;
      const capGrad = ctx.createLinearGradient(cx - 34 + drift, peakY - 8, cx + 34 + drift, peakY - 8);
      capGrad.addColorStop(0, rgbCss(cloudTopRgb, 0));
      capGrad.addColorStop(0.5, rgbCss(cloudTopRgb, 0.34));
      capGrad.addColorStop(1, rgbCss(cloudTopRgb, 0));
      ctx.strokeStyle = capGrad;
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx - 28 + drift, peakY - 6);
      ctx.quadraticCurveTo(cx + drift, peakY - 12, cx + 28 + drift, peakY - 6);
      ctx.stroke();

      // Tiny 5-tier Chureito Pagoda Easter Egg silhouette on the right foreground shoulder
      const px = cx + halfW * 0.56;
      const py = groundY - 12;
      ctx.fillStyle = rgbCss(lerpRgb([18, 24, 42], [68, 42, 54], daylight), 0.85);
      for (let tier = 0; tier < 5; tier += 1) {
        const ty = py - tier * 3.8;
        const tw = 9.5 - tier * 1.1;
        ctx.fillRect(px - tw * 0.38, ty - 2.4, tw * 0.76, 2.5);
        ctx.beginPath();
        ctx.moveTo(px - tw * 0.68, ty - 2.0);
        ctx.lineTo(px, ty - 4.0);
        ctx.lineTo(px + tw * 0.68, ty - 2.0);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillRect(px - 0.5, py - 24.5, 1, 6);
    } else if (lm.kind === 'anak-krakatau') {
      // 2. ANAK KRAKATAU (Sunda Strait, Indonesia) — active dark volcanic cone + ancient Rakata caldera wall + crater magma glow + soft rising volcanic plume
      const basaltBody = lerpRgb(lerpRgb([14, 18, 30], [48, 54, 68], daylight), horizonRgb, 0.16);
      const basaltLit = lerpRgb(basaltBody, [112, 118, 134], 0.35);
      const basaltDark = lerpRgb(basaltBody, [8, 10, 18], 0.45);

      // Ancient jagged Rakata caldera remnant wall rising on the left across the strait
      ctx.fillStyle = rgbCss(lerpRgb(basaltBody, horizonRgb, 0.32));
      ctx.beginPath();
      ctx.moveTo(cx - halfW, groundY + 12);
      ctx.lineTo(cx - halfW * 0.72, groundY - H * 0.46);
      ctx.lineTo(cx - halfW * 0.46, groundY - H * 0.64);
      ctx.lineTo(cx - halfW * 0.36, groundY - H * 0.24);
      ctx.lineTo(cx - halfW * 0.22, groundY + 12);
      ctx.closePath();
      ctx.fill();

      // Main active Anak Krakatau basalt stratocone
      const coneCx = cx + 18;
      const drawCone = () => {
        ctx.beginPath();
        ctx.moveTo(coneCx - 115, height + 4);
        ctx.lineTo(coneCx - 115, groundY + 8);
        ctx.quadraticCurveTo(coneCx - 58, groundY - H * 0.34, coneCx - 14, peakY + 4);
        // Active breached summit caldera rim
        ctx.lineTo(coneCx - 4, peakY + 10);
        ctx.lineTo(coneCx + 6, peakY + 8);
        ctx.lineTo(coneCx + 14, peakY + 2);
        ctx.quadraticCurveTo(coneCx + 62, groundY - H * 0.36, coneCx + 112, groundY + 8);
        ctx.lineTo(coneCx + 112, height + 4);
        ctx.closePath();
      };

      drawCone();
      ctx.fillStyle = rgbCss(basaltBody);
      ctx.fill();

      ctx.save();
      drawCone();
      ctx.clip();

      // Grooved volcanic lava flanks
      ctx.fillStyle = lightFromRight ? rgbCss(basaltLit, 0.34) : rgbCss(basaltDark, 0.40);
      ctx.beginPath();
      ctx.moveTo(coneCx, peakY + 6);
      ctx.lineTo(coneCx + 112, groundY + 8);
      ctx.lineTo(coneCx + 12, groundY + 8);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = lightFromRight ? rgbCss(basaltDark, 0.42) : rgbCss(basaltLit, 0.34);
      ctx.beginPath();
      ctx.moveTo(coneCx, peakY + 6);
      ctx.lineTo(coneCx - 115, groundY + 8);
      ctx.lineTo(coneCx - 12, groundY + 8);
      ctx.closePath();
      ctx.fill();

      // Subtle glowing lava fissure lines near upper rim (most vivid at twilight/night!)
      const magmaVis = clamp(0.28 + darkness * 0.68 + twilight * 0.40, 0.25, 0.96);
      ctx.strokeStyle = `rgba(249, 115, 22, ${(magmaVis * 0.55).toFixed(2)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(coneCx - 2, peakY + 10);
      ctx.lineTo(coneCx - 9, peakY + 26);
      ctx.moveTo(coneCx + 3, peakY + 9);
      ctx.lineTo(coneCx + 11, peakY + 22);
      ctx.stroke();
      ctx.restore();

      // Subtle warm volcanic caldera rim glow illuminating the base of the plume
      const glowPulse = 0.85 + 0.15 * Math.sin(simTime * 2.1);
      const glowVis = clamp(0.22 + darkness * 0.65 + twilight * 0.42, 0.2, 0.92) * glowPulse;
      const craterGlow = ctx.createLinearGradient(coneCx, peakY + 10, coneCx, peakY - 28);
      craterGlow.addColorStop(0, `rgba(239, 68, 68, ${(glowVis * 0.52).toFixed(2)})`);
      craterGlow.addColorStop(0.45, `rgba(249, 115, 22, ${(glowVis * 0.22).toFixed(2)})`);
      craterGlow.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = craterGlow;
      ctx.beginPath();
      ctx.moveTo(coneCx - 12, peakY + 8);
      ctx.lineTo(coneCx - 24, peakY - 26);
      ctx.lineTo(coneCx + 28, peakY - 26);
      ctx.lineTo(coneCx + 12, peakY + 8);
      ctx.closePath();
      ctx.fill();

      // Soft organic rising volcanic steam plume (layered curved strokes, ZERO round ovals!)
      const plumeRgb = lerpRgb([148, 163, 184], [226, 232, 240], daylight);
      for (let s = 0; s < 3; s += 1) {
        const sway = Math.sin(simTime * 0.55 + s * 1.4) * (5 + s * 3);
        const pGrad = ctx.createLinearGradient(coneCx, peakY + 4, coneCx + 42 + sway, peakY - 56 - s * 12);
        pGrad.addColorStop(0, rgbCss(plumeRgb, 0.24 - s * 0.05));
        pGrad.addColorStop(0.55, rgbCss(plumeRgb, 0.14 - s * 0.03));
        pGrad.addColorStop(1, rgbCss(plumeRgb, 0));
        ctx.strokeStyle = pGrad;
        ctx.lineWidth = 8 + s * 4.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(coneCx + (s - 1) * 3, peakY + 5);
        ctx.bezierCurveTo(
          coneCx + 6 + sway * 0.5,
          peakY - 18,
          coneCx + 20 + sway,
          peakY - 36 - s * 6,
          coneCx + 46 + sway * 1.2,
          peakY - 54 - s * 11
        );
        ctx.stroke();
      }
    } else if (lm.kind === 'matterhorn') {
      // 3. MATTERHORN (Swiss Alps) — unmistakable asymmetric hooked granite pyramid, razor Hörnli ridge & glacial flanks
      const rockBody = lerpRgb(lerpRgb([22, 34, 58], [76, 92, 116], daylight), horizonRgb, 0.16);
      const rockLit = lerpRgb(rockBody, [176, 196, 222], 0.42);
      const rockDark = lerpRgb(rockBody, [12, 20, 38], 0.46);
      const snowRgb = lerpRgb([196, 220, 248], [250, 253, 255], daylight);

      const peakX = cx + 10; // Signature slight eastward hook
      const drawHorn = () => {
        ctx.beginPath();
        ctx.moveTo(cx - halfW, height + 4);
        ctx.lineTo(cx - halfW, groundY + 6);
        ctx.lineTo(cx - halfW * 0.62, groundY - H * 0.34);
        ctx.lineTo(cx - 32, peakY + H * 0.42);
        // Steep concave west/north wall sweeping up to the hooked pinnacle
        ctx.quadraticCurveTo(cx - 12, peakY + H * 0.14, peakX, peakY);
        // Steep jagged east face dropping to Hörnli shoulder
        ctx.lineTo(peakX + 16, peakY + H * 0.24);
        ctx.lineTo(peakX + 36, peakY + H * 0.46);
        ctx.lineTo(cx + halfW * 0.72, groundY - H * 0.26);
        ctx.lineTo(cx + halfW, groundY + 6);
        ctx.lineTo(cx + halfW, height + 4);
        ctx.closePath();
      };

      drawHorn();
      ctx.fillStyle = rgbCss(rockBody);
      ctx.fill();

      ctx.save();
      drawHorn();
      ctx.clip();

      // Dramatic Hörnli central ridge spine dividing bright sunlit east face & steep dark north face
      ctx.fillStyle = rgbCss(rockDark, 0.52);
      ctx.beginPath();
      ctx.moveTo(peakX, peakY);
      ctx.lineTo(cx - 12, peakY + H * 0.56);
      ctx.lineTo(cx - 48, groundY + 8);
      ctx.lineTo(cx - halfW, groundY + 8);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = rgbCss(rockLit, 0.44);
      ctx.beginPath();
      ctx.moveTo(peakX, peakY);
      ctx.lineTo(cx - 12, peakY + H * 0.56);
      ctx.lineTo(cx + halfW, groundY + 8);
      ctx.closePath();
      ctx.fill();

      // Crisp snow ribbons clinging to the Hörnli ridge & east ledges + basal glacier
      ctx.fillStyle = rgbCss(snowRgb, 0.88);
      ctx.beginPath();
      ctx.moveTo(peakX, peakY);
      ctx.lineTo(peakX + 11, peakY + H * 0.22);
      ctx.lineTo(peakX + 2, peakY + H * 0.28);
      ctx.lineTo(peakX + 24, peakY + H * 0.48);
      ctx.lineTo(peakX + 10, peakY + H * 0.52);
      ctx.lineTo(cx - 10, peakY + H * 0.54);
      ctx.closePath();
      ctx.fill();

      // Basal alpine glacier apron
      ctx.fillStyle = rgbCss(snowRgb, 0.62);
      ctx.beginPath();
      ctx.moveTo(cx - halfW * 0.8, groundY + 4);
      ctx.lineTo(cx - 32, groundY - H * 0.24);
      ctx.lineTo(cx + 12, groundY - H * 0.16);
      ctx.lineTo(cx + halfW * 0.65, groundY - H * 0.22);
      ctx.lineTo(cx + halfW * 0.9, groundY + 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (lm.kind === 'bromo-tengger') {
      // 4. BROMO - TENGGER - SEMERU (East Java, Indonesia) — distant towering Semeru, fluted Mount Batok cone & smoking Bromo crater!
      const farVolc = lerpRgb(lerpRgb([20, 32, 56], [78, 96, 122], daylight), horizonRgb, 0.34);
      const batokBody = lerpRgb(lerpRgb([22, 34, 46], [84, 96, 86], daylight), horizonRgb, 0.14);
      const batokLit = lerpRgb(batokBody, [152, 168, 146], 0.36);
      const batokDark = lerpRgb(batokBody, [16, 22, 30], 0.44);

      // Towering Mount Semeru silhouette rising serenely behind the caldera
      const semX = cx + 48;
      ctx.fillStyle = rgbCss(farVolc);
      ctx.beginPath();
      ctx.moveTo(semX - 96, groundY + 10);
      ctx.quadraticCurveTo(semX - 42, groundY - H * 0.46, semX - 8, peakY);
      ctx.lineTo(semX + 8, peakY + 2);
      ctx.quadraticCurveTo(semX + 46, groundY - H * 0.44, semX + 104, groundY + 10);
      ctx.closePath();
      ctx.fill();

      // Wide smoking Mount Bromo caldera crater (right-center)
      const bromoX = cx + 18;
      const bromoY = groundY - H * 0.46;
      ctx.fillStyle = rgbCss(lerpRgb(batokBody, [118, 102, 88], 0.35));
      ctx.beginPath();
      ctx.moveTo(bromoX - 72, groundY + 10);
      ctx.lineTo(bromoX - 30, bromoY + 4);
      ctx.lineTo(bromoX - 10, bromoY + 9);
      ctx.lineTo(bromoX + 14, bromoY + 7);
      ctx.lineTo(bromoX + 34, bromoY + 2);
      ctx.lineTo(bromoX + 78, groundY + 10);
      ctx.closePath();
      ctx.fill();

      // Gentle white sulfur steam rising from Bromo crater
      const sway = Math.sin(simTime * 0.45) * 6;
      const bPlume = ctx.createLinearGradient(bromoX, bromoY + 4, bromoX + 26 + sway, bromoY - 38);
      bPlume.addColorStop(0, rgbCss(cloudTopRgb, 0.32));
      bPlume.addColorStop(1, rgbCss(cloudTopRgb, 0));
      ctx.strokeStyle = bPlume;
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(bromoX, bromoY + 6);
      ctx.quadraticCurveTo(bromoX + 10 + sway * 0.6, bromoY - 14, bromoX + 28 + sway, bromoY - 36);
      ctx.stroke();

      // Iconic deeply fluted Mount Batok cone in foreground-left
      const batX = cx - 44;
      const batTopY = groundY - H * 0.64;
      ctx.fillStyle = rgbCss(batokBody);
      ctx.beginPath();
      ctx.moveTo(batX - 74, groundY + 10);
      ctx.quadraticCurveTo(batX - 36, groundY - H * 0.28, batX - 10, batTopY);
      ctx.lineTo(batX + 10, batTopY + 1);
      ctx.quadraticCurveTo(batX + 36, groundY - H * 0.28, batX + 74, groundY + 10);
      ctx.closePath();
      ctx.fill();

      // Characteristic radial fluted ribs of Mount Batok
      ctx.lineWidth = 1.2;
      for (let rib = -3; rib <= 3; rib += 1) {
        ctx.strokeStyle = rib >= 0 ? rgbCss(batokLit, 0.34) : rgbCss(batokDark, 0.38);
        ctx.beginPath();
        ctx.moveTo(batX + rib * 2.2, batTopY + 2);
        ctx.lineTo(batX + rib * 16, groundY + 4);
        ctx.stroke();
      }
    } else if (lm.kind === 'kilimanjaro') {
      // 5. MOUNT KILIMANJARO (Tanzania) — majestic broad volcanic shield rising to Kibo's wide flat glaciated ice-cap & jagged Mawenzi peak
      const shieldBody = lerpRgb(lerpRgb([28, 34, 52], [96, 98, 112], daylight), horizonRgb, 0.20);
      const shieldLit = lerpRgb(shieldBody, [172, 162, 154], 0.36);
      const shieldDark = lerpRgb(shieldBody, [18, 22, 36], 0.42);
      const iceRgb = lerpRgb([198, 222, 248], [250, 253, 255], daylight);

      const kiboX = cx - 18;
      const drawKili = () => {
        ctx.beginPath();
        ctx.moveTo(cx - halfW, height + 4);
        ctx.lineTo(cx - halfW, groundY + 8);
        ctx.quadraticCurveTo(cx - halfW * 0.54, groundY - H * 0.26, kiboX - 32, peakY + 4);
        // Wide flat-topped Kibo summit plateau
        ctx.lineTo(kiboX - 12, peakY);
        ctx.lineTo(kiboX + 22, peakY + 1);
        ctx.lineTo(kiboX + 38, peakY + 6);
        // Saddle dipping down then rising into jagged Mawenzi peak on right shoulder
        ctx.quadraticCurveTo(cx + 42, groundY - H * 0.50, cx + 66, groundY - H * 0.68);
        ctx.lineTo(cx + 76, groundY - H * 0.56);
        ctx.lineTo(cx + 88, groundY - H * 0.62);
        ctx.quadraticCurveTo(cx + halfW * 0.78, groundY - H * 0.24, cx + halfW, groundY + 8);
        ctx.lineTo(cx + halfW, height + 4);
        ctx.closePath();
      };

      drawKili();
      ctx.fillStyle = rgbCss(shieldBody);
      ctx.fill();

      ctx.save();
      drawKili();
      ctx.clip();

      // Sunlit/shaded shield slope contrast
      ctx.fillStyle = lightFromRight ? rgbCss(shieldDark, 0.36) : rgbCss(shieldLit, 0.32);
      ctx.fillRect(cx - halfW, peakY, halfW - 14, H + 20);
      ctx.fillStyle = lightFromRight ? rgbCss(shieldLit, 0.30) : rgbCss(shieldDark, 0.36);
      ctx.fillRect(kiboX + 8, peakY, halfW + 14, H + 20);

      // Iconic wide flat-topped Kibo equatorial summit ice-cap & hanging glaciers
      ctx.fillStyle = rgbCss(iceRgb, 0.92);
      ctx.beginPath();
      ctx.moveTo(kiboX - 46, peakY + 26);
      ctx.lineTo(kiboX - 30, peakY + 15);
      ctx.lineTo(kiboX - 18, peakY + 28);
      ctx.lineTo(kiboX - 2, peakY + 16);
      ctx.lineTo(kiboX + 14, peakY + 29);
      ctx.lineTo(kiboX + 28, peakY + 17);
      ctx.lineTo(kiboX + 46, peakY + 24);
      ctx.lineTo(kiboX + 48, peakY - 6);
      ctx.lineTo(kiboX - 48, peakY - 6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }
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
  const bandH = Math.min(126, height * 0.40);
  ctx.save();
  ctx.globalCompositeOperation = 'screen';

  for (let r = 0; r < 2; r += 1) {
    const step = 12;
    for (let sx = 0; sx <= width; sx += step) {
      const wave =
        Math.sin(sx * 0.015 + simTime * (0.42 + r * 0.16) + r * 2.1) * 16 +
        Math.cos(sx * 0.032 - simTime * 0.26 + r) * 8;
      const baseY = topY + 26 + r * 22 + wave;
      const curtainH = bandH * (0.55 + 0.35 * Math.sin(sx * 0.022 + simTime * 0.65 + r));
      const shimmer = 0.55 + 0.45 * Math.sin(sx * 0.048 - simTime * 1.05 + r * 1.7);
      const alpha = intensity * shimmer * (r === 0 ? 0.22 : 0.14);

      const grad = ctx.createLinearGradient(sx, baseY - 10, sx, baseY + curtainH);
      if (hemisphere === 'borealis') {
        grad.addColorStop(0, 'rgba(139, 92, 246, 0)');
        grad.addColorStop(0.28, `rgba(56, 189, 248, ${(alpha * 0.85).toFixed(3)})`);
        grad.addColorStop(0.65, `rgba(52, 211, 153, ${alpha.toFixed(3)})`);
        grad.addColorStop(1, 'rgba(52, 211, 153, 0)');
      } else {
        grad.addColorStop(0, 'rgba(168, 85, 247, 0)');
        grad.addColorStop(0.32, `rgba(244, 114, 182, ${(alpha * 0.75).toFixed(3)})`);
        grad.addColorStop(0.68, `rgba(45, 212, 191, ${alpha.toFixed(3)})`);
        grad.addColorStop(1, 'rgba(45, 212, 191, 0)');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(sx, baseY - 10, step + 1, curtainH + 10);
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
  ctx.globalAlpha = clamp(intensity * 0.80, 0, 0.76);
  ctx.lineWidth = 3.2;
  for (let i = 0; i < bands.length; i += 1) {
    ctx.strokeStyle = bands[i];
    ctx.beginPath();
    ctx.arc(cx, cy, baseR - i * 3.1, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Renders Infinity Mode's continuous 20-minute day-and-night sky, celestial bodies,
 * exclusive contextual rare phenomenon, pre-baked drifting clouds, and curved Earth horizon ridges.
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
  const pal = sampleSkyPalette(
    clock.hourOfDay,
    atmosphere.stormIntensity,
    inf.smoothedCloudCover
  );

  // 1. Dynamic Sky Gradient
  const zenithDeep = lerpRgb(pal.zenith, [4, 12, 30], altRatio * 0.32);
  const skyGrad = ctx.createLinearGradient(0, 36, 0, height - 28);
  skyGrad.addColorStop(0, rgbCss(zenithDeep));
  skyGrad.addColorStop(0.45, rgbCss(pal.mid));
  skyGrad.addColorStop(0.84, rgbCss(pal.horizon));
  skyGrad.addColorStop(1, rgbCss(lerpRgb(pal.horizon, pal.farHill, 0.25)));
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, width, height);

  // 2. Pinpoint Starfield (strictly fades out smoothly during sunrise/daylight)
  const aboveCloudsBoost = clamp((world.aircraft.altitude - 340) / 360, 0, 0.34);
  const starVis = clamp(
    clock.darkness * (1 - inf.smoothedCloudCover * 0.65) +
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
      const sx = (((st.x * width - globalCamX * 0.005) % width) + width) % width;
      const sy = skyTop + st.y * skySpanY;
      const altFade = clamp(1 - st.y * 1.1 + altRatio * 0.28, 0.16, 1);
      const twinkle = 0.56 + 0.44 * Math.sin(world.simTime * (1.1 + (i % 5) * 0.28) + st.phase);
      ctx.globalAlpha = starVis * altFade * twinkle * 0.88;
      ctx.fillStyle = st.cool === 0 ? '#FFFFFF' : st.cool === 1 ? '#DBEAFE' : '#BFDBFE';
      ctx.beginPath();
      ctx.arc(sx, sy, st.r, 0, Math.PI * 2);
      ctx.fill();

      if (st.sparkle && twinkle > 0.72) {
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.48)';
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

  // 3. Polar Aurora (strictly gated by exclusive director in deep polar night!)
  if (phenomena.auroraIntensity > 0.02 && clock.phase === 'night' && clock.darkness > 0.78) {
    drawAuroraCurtains(
      ctx,
      world.simTime,
      phenomena.auroraIntensity,
      phenomena.auroraHemisphere,
      width,
      height
    );
  }

  // 4. Shooting Stars / Meteor Shower
  if (phenomena.shootingStars.length > 0 && clock.darkness > 0.5) {
    ctx.save();
    for (let i = 0; i < phenomena.shootingStars.length; i += 1) {
      const s = phenomena.shootingStars[i];
      const lifeFrac = clamp(s.life / Math.max(0.05, s.maxLife), 0, 1);
      const alpha = Math.sin(lifeFrac * Math.PI) * clock.darkness * 0.90;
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

  // 5. Moving Sun (realistic 0.53° astronomical angular diameter vs 180 km planetary horizon)
  const sunFrac = clamp((clock.hourOfDay - 5.5) / 13.0, 0, 1);
  const sunX = width * (0.84 - sunFrac * 0.68);
  const horizonBaseY = height * 0.68;
  const sunY = horizonBaseY - clock.sunElevation * (height * 0.49);
  const sunR = clamp(Math.min(width, height) * 0.025, 8.0, 11.2);

  if (clock.sunElevation > -0.14) {
    const sunVis =
      clamp((clock.sunElevation + 0.14) / 0.22, 0, 1) * (1 - atmosphere.stormIntensity * 0.78);
    const lowSun = clamp(1 - Math.max(0, clock.sunElevation) * 2.3, 0, 1);
    const haloCore = lerpRgb([255, 255, 255], [255, 214, 178], lowSun);
    const haloOuter = lerpRgb([186, 230, 253], [248, 152, 118], lowSun);

    ctx.save();
    ctx.globalAlpha = sunVis;
    // Delicate atmospheric Rayleigh scattering glow around compact physical solar disc
    const sunHalo = ctx.createRadialGradient(sunX, sunY, sunR * 0.65, sunX, sunY, sunR * 5.2);
    sunHalo.addColorStop(0, rgbCss(haloCore, 0.46));
    sunHalo.addColorStop(0.32, rgbCss(haloOuter, 0.18));
    sunHalo.addColorStop(1, rgbCss(haloOuter, 0));
    ctx.fillStyle = sunHalo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR * 5.2, 0, Math.PI * 2);
    ctx.fill();

    if (clock.sunElevation > -0.04) {
      const disc = ctx.createRadialGradient(sunX, sunY, 0.5, sunX, sunY, sunR);
      disc.addColorStop(0, '#FFFFFF');
      disc.addColorStop(0.78, rgbCss(lerpRgb([255, 255, 255], [255, 224, 192], lowSun)));
      disc.addColorStop(1, rgbCss(haloOuter, 0.86));
      ctx.fillStyle = disc;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
      ctx.fill();
    }

    // Exclusive crepuscular sunbeams (only when active in phenomenon director!)
    if (phenomena.sunbeamsIntensity > 0.04) {
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = phenomena.sunbeamsIntensity * sunVis * 0.20;
      for (let b = 0; b < 4; b += 1) {
        const spreadAngle = 0.34 + b * 0.18;
        const rayLen = height * 0.72;
        const rx1 = sunX + Math.cos(spreadAngle) * rayLen * 0.44 - 24;
        const rx2 = sunX + Math.cos(spreadAngle) * rayLen * 0.44 + 24;
        const rayGrad = ctx.createLinearGradient(sunX, sunY, (rx1 + rx2) * 0.5, sunY + rayLen);
        rayGrad.addColorStop(0, rgbCss(haloCore, 0.56));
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

  // 6. Moving Astronomical Moon (matched ~0.53° angular size to Sun) + Optional 22-Degree Lunar Halo
  const moonHourOffset = ((clock.hourOfDay - 18.0 + 24) % 24) / 13.0;
  const moonX = width * (0.84 - clamp(moonHourOffset, 0, 1) * 0.68);
  const moonY = horizonBaseY - clock.moonElevation * (height * 0.46);
  const moonR = clamp(Math.min(width, height) * 0.026, 8.5, 11.6);

  if (clock.moonElevation > -0.1) {
    const moonAlpha =
      clamp((clock.moonElevation + 0.1) / 0.22, 0, 1) *
      clamp(0.20 + clock.darkness * 0.80, 0.18, 1) *
      (1 - atmosphere.stormIntensity * 0.7);
    ctx.save();
    ctx.globalAlpha = moonAlpha;

    const halo = ctx.createRadialGradient(moonX, moonY, moonR * 0.8, moonX, moonY, moonR * 4.4);
    halo.addColorStop(0, 'rgba(224, 242, 254, 0.22)');
    halo.addColorStop(0.42, 'rgba(147, 197, 253, 0.07)');
    halo.addColorStop(1, 'rgba(147, 197, 253, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR * 4.4, 0, Math.PI * 2);
    ctx.fill();

    if (phenomena.moonHaloIntensity > 0.03) {
      ctx.strokeStyle = `rgba(219, 234, 254, ${(phenomena.moonHaloIntensity * 0.30).toFixed(3)})`;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(moonX, moonY, moonR * 3.8, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(186, 230, 253, ${(phenomena.moonHaloIntensity * 0.13).toFixed(3)})`;
      ctx.lineWidth = 5.0;
      ctx.beginPath();
      ctx.arc(moonX, moonY, moonR * 3.84, 0, Math.PI * 2);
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

    ctx.save();
    ctx.beginPath();
    ctx.arc(moonX, moonY, moonR, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(100, 122, 152, 0.22)';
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
    ctx.fillStyle = `rgba(224, 242, 254, ${(flash * 0.22).toFixed(3)})`;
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

  // 8. Exclusive Sunlit Rainbow
  if (phenomena.rainbowIntensity > 0.02) {
    drawRainbowArc(ctx, phenomena.rainbowIntensity, sunX, width, height);
  }

  // 9. Pre-Baked Smooth Drifting Planetary Clouds (zero left-right jump, zero pop-in!)
  drawBakedPlanetaryClouds(ctx, world, inf, width, height, pal.cloudTop, pal.cloudBase);

  // 10. 3-Layer Pre-Baked Curved-Earth Detailed Geological Mountain Ranges
  // (Alpine jagged snowcaps, Volcanic stratocones + mist, Desert Mesa strata, Highland rolling hills)
  const dominantLightX = clock.daylight > 0.32 ? sunX : moonX;
  drawDetailedPlanetaryRidge(
    ctx,
    inf,
    globalCamX,
    world.camera.y,
    width,
    height,
    inf.planet.ultraFarRidge,
    0.032,
    0.695,
    38,
    20,
    0.44,
    pal.horizon,
    pal.cloudTop,
    dominantLightX,
    world.simTime,
    0
  );

  // Iconic World Mountain Easter Eggs (Mount Fuji, Anak Krakatau, Matterhorn, Bromo-Tengger, Kilimanjaro)
  drawPlanetaryLandmarks(
    ctx,
    inf,
    globalCamX,
    world.camera.y,
    width,
    height,
    pal.horizon,
    pal.cloudTop,
    dominantLightX,
    world.simTime
  );

  drawDetailedPlanetaryRidge(
    ctx,
    inf,
    globalCamX,
    world.camera.y,
    width,
    height,
    inf.planet.farRidge,
    0.056,
    0.735,
    50,
    17,
    0.26,
    pal.horizon,
    pal.cloudTop,
    dominantLightX,
    world.simTime,
    1
  );

  drawDetailedPlanetaryRidge(
    ctx,
    inf,
    globalCamX,
    world.camera.y,
    width,
    height,
    inf.planet.midRidge,
    0.098,
    0.78,
    62,
    13,
    0.10,
    pal.horizon,
    pal.cloudTop,
    dominantLightX,
    world.simTime,
    2
  );

  // 11. Curved Planetary Ocean Horizon Band reflecting the Sun (day) or Moon (night)
  const smoothCamY = Math.tanh(world.camera.y / 420);
  const seaBaseY = height * 0.815 + smoothCamY * 68;
  if (seaBaseY < height - 24) {
    ctx.save();
    const waterTop = lerpRgb([18, 45, 80], [32, 108, 174], clock.daylight);
    const waterBot = lerpRgb([8, 22, 40], [16, 62, 118], clock.daylight);
    const waterGrad = ctx.createLinearGradient(0, seaBaseY, 0, height - 24);
    waterGrad.addColorStop(0, rgbCss(waterTop));
    waterGrad.addColorStop(1, rgbCss(waterBot));

    // Gently arched planetary ocean rim
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let sx = 0; sx <= width + 16; sx += 16) {
      const sy = seaBaseY + horizonCurvatureDropPx(sx, width, 10);
      ctx.lineTo(sx, sy);
    }
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = waterGrad;
    ctx.fill();

    const glintX = clock.daylight > 0.35 ? sunX : moonX;
    const glintColor: Rgb = clock.daylight > 0.35 ? [255, 240, 224] : [224, 242, 254];
    for (let r = 0; r < 6; r += 1) {
      const ry = seaBaseY + horizonCurvatureDropPx(glintX, width, 10) + 3 + r * 3.8;
      if (ry > height - 30) break;
      const spread = (1 - r * 0.09) * 34;
      const driftA = Math.sin(world.simTime * 1.6 + r * 1.9) * 4.0;
      ctx.fillStyle = rgbCss(glintColor, 0.26 - r * 0.032);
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

/**
 * Binary search helper for sorted pre-baked planetary props.
 */
function lowerBoundProp(props: InfinityState['planet']['props'], targetX: number): number {
  let lo = 0;
  let hi = props.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (props[mid].planetX < targetX) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Renders pre-baked fixed planetary landmarks (trees, city buildings, villages, lighthouses).
 * Because every prop has a permanent `(planetX, groundY)`, ZERO objects ever shift or float!
 */
function drawBakedPlanetaryProps(
  ctx: CanvasRenderingContext2D,
  inf: InfinityState,
  vp: ViewportCamera,
  minLocalX: number,
  maxLocalX: number,
  width: number,
  height: number
): void {
  const planet = inf.planet;
  const props = planet.props;
  if (props.length === 0) return;

  const minGlobal = inf.originOffsetX + minLocalX - 30;
  const maxGlobal = inf.originOffsetX + maxLocalX + 30;
  const scale = clamp(vp.zoom / 2.6, 0.55, 1.2);
  const daylight = inf.clock.daylight;
  const nightLights = clamp(1 - daylight * 1.4, 0, 1);

  const pineA = rgbCss(lerpRgb([10, 36, 43], [34, 88, 56], daylight));
  const pineB = rgbCss(lerpRgb([16, 52, 59], [46, 108, 68], daylight));
  const palmTrunk = rgbCss(lerpRgb([36, 32, 38], [116, 86, 62], daylight));
  const palmFrond = rgbCss(lerpRgb([14, 48, 46], [42, 128, 76], daylight));
  const cactusCol = rgbCss(lerpRgb([18, 46, 40], [56, 118, 68], daylight));
  const cityBody = rgbCss(lerpRgb([24, 38, 60], [108, 126, 148], daylight));
  const houseWall = rgbCss(lerpRgb([34, 48, 68], [148, 158, 168], daylight));

  // Iterate across any planetary lap intersecting [minGlobal, maxGlobal]
  const startOrbit = Math.floor(minGlobal / planet.circumferenceM);
  const endOrbit = Math.floor(maxGlobal / planet.circumferenceM);

  ctx.save();
  for (let orbit = startOrbit; orbit <= endOrbit; orbit += 1) {
    const orbitBase = orbit * planet.circumferenceM;
    const rangeStart = Math.max(0, minGlobal - orbitBase);
    const rangeEnd = Math.min(planet.circumferenceM, maxGlobal - orbitBase);
    if (rangeEnd < rangeStart) continue;

    let idx = lowerBoundProp(props, rangeStart);
    while (idx < props.length && props[idx].planetX <= rangeEnd) {
      const p = props[idx];
      idx += 1;

      const localX = orbitBase + p.planetX - inf.originOffsetX;
      const sx = worldToScreenX(localX, vp);
      if (sx < -28 || sx > width + 28) continue;
      const sy = worldToScreenYCurved(localX, p.groundY, vp);
      if (sy < 34 || sy > height + 32) continue;

      if (p.kind === 'pine') {
        const treeH = p.height * scale;
        const treeW = treeH * p.width;
        ctx.fillStyle = p.shade > 0.5 ? pineB : pineA;
        ctx.beginPath();
        ctx.moveTo(sx, sy - treeH);
        ctx.lineTo(sx - treeW * 0.72, sy - treeH * 0.40);
        ctx.lineTo(sx - treeW * 0.42, sy - treeH * 0.44);
        ctx.lineTo(sx - treeW, sy + 1);
        ctx.lineTo(sx + treeW, sy + 1);
        ctx.lineTo(sx + treeW * 0.42, sy - treeH * 0.44);
        ctx.lineTo(sx + treeW * 0.72, sy - treeH * 0.40);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'palm') {
        const ph = p.height * scale;
        const lean = (p.shade - 0.5) * 3.8 * scale;
        const topX = sx + lean;
        const topY = sy - ph;
        ctx.strokeStyle = palmTrunk;
        ctx.lineWidth = Math.max(1.2, 1.5 * scale);
        ctx.beginPath();
        ctx.moveTo(sx, sy + 1);
        ctx.quadraticCurveTo(sx + lean * 0.35, sy - ph * 0.55, topX, topY);
        ctx.stroke();

        ctx.strokeStyle = palmFrond;
        ctx.lineWidth = Math.max(1.1, 1.3 * scale);
        const fLen = ph * p.width;
        for (let f = -2; f <= 2; f += 1) {
          const ang = -Math.PI * 0.5 + f * 0.52;
          const ex = topX + Math.cos(ang) * fLen * 1.15;
          const ey = topY + Math.sin(ang) * fLen * 0.48 + Math.abs(f) * 1.2 * scale;
          ctx.beginPath();
          ctx.moveTo(topX, topY);
          ctx.quadraticCurveTo((topX + ex) * 0.5, topY - 1.8 * scale, ex, ey);
          ctx.stroke();
        }
      } else if (p.kind === 'cactus') {
        const ch = p.height * scale;
        const cw = Math.max(1.4, 1.9 * scale);
        ctx.strokeStyle = cactusCol;
        ctx.lineWidth = cw;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy + 1);
        ctx.lineTo(sx, sy - ch);
        // Left & right saguaro arms
        const armY = sy - ch * 0.54;
        const armW = ch * p.width;
        ctx.moveTo(sx, armY);
        ctx.lineTo(sx - armW, armY);
        ctx.lineTo(sx - armW, armY - ch * 0.28);
        if (p.shade > 0.35) {
          const armY2 = sy - ch * 0.42;
          ctx.moveTo(sx, armY2);
          ctx.lineTo(sx + armW * 0.9, armY2);
          ctx.lineTo(sx + armW * 0.9, armY2 - ch * 0.32);
        }
        ctx.stroke();
      } else if (p.kind === 'building') {
        const bW = p.width * scale;
        const bH = p.height * scale;
        ctx.fillStyle = cityBody;
        ctx.fillRect(sx - bW * 0.5, sy - bH, bW, bH + 1);
        if (bH > 22 * scale) {
          ctx.strokeStyle = cityBody;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(sx, sy - bH);
          ctx.lineTo(sx, sy - bH - 4.5 * scale);
          ctx.stroke();
        }
        if (nightLights > 0.15) {
          ctx.fillStyle = `rgba(186, 230, 253, ${(nightLights * 0.65).toFixed(2)})`;
          const rows = Math.min(5, Math.floor(bH / (4.2 * scale)));
          for (let r = 0; r < rows; r += 1) {
            ctx.fillRect(sx - bW * 0.32, sy - bH + 2.5 + r * 3.8 * scale, bW * 0.64, 1.3);
          }
        }
      } else if (p.kind === 'house') {
        const hW = p.width * scale;
        const hH = p.height * scale;
        ctx.fillStyle = houseWall;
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
      } else if (p.kind === 'lighthouse') {
        const lh = p.height * scale;
        ctx.fillStyle = daylight > 0.35 ? '#F8FAFC' : '#CBD5E1';
        ctx.fillRect(sx - 2 * scale, sy - lh, 4 * scale, lh);
        ctx.fillStyle = '#38BDF8';
        ctx.beginPath();
        ctx.arc(sx, sy - lh, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/**
 * Renders spatial weather systems directly in WORLD SPACE at their real planetary coordinates
 * (rain/snow precipitation shafts beneath `cloudBaseM`, volumetric cloud decks `[cloudBaseM..cloudTopM]`,
 * towering convective storm anvils up to `anvilTopM`, and ground-hugging fog banks).
 * Pilots visually approach weather ahead, fly physically through it, and watch it recede behind!
 */
function drawSpatialWeatherSystems(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  inf: InfinityState,
  vp: ViewportCamera,
  width: number,
  height: number
): void {
  const regions = inf.weatherRegions;
  if (regions.length === 0) return;

  const daylight = inf.clock.daylight;
  const minWorldX = vp.camX - (vp.anchorX + 120) / vp.zoom;
  const maxWorldX = vp.camX + (width - vp.anchorX + 120) / vp.zoom;

  ctx.save();
  for (let i = 0; i < regions.length; i += 1) {
    const reg = regions[i];
    const centerLocalX = reg.worldCenterX - inf.originOffsetX;
    const leftLocalX = centerLocalX - reg.radiusM;
    const rightLocalX = centerLocalX + reg.radiusM;
    if (rightLocalX < minWorldX || leftLocalX > maxWorldX) continue;

    const lifeNorm = clamp(reg.ageSec / Math.max(1, reg.durationSec), 0, 1);
    const lifeEnv = smoothstep(0, 0.14, lifeNorm) * (1 - smoothstep(0.84, 1, lifeNorm));
    const visAlpha = lifeEnv * reg.intensity;
    if (visAlpha <= 0.03) continue;

    const sxLeft = worldToScreenX(leftLocalX, vp);
    const sxRight = worldToScreenX(rightLocalX, vp);
    const drawLeft = Math.max(-24, sxLeft);
    const drawRight = Math.min(width + 24, sxRight);
    const drawW = drawRight - drawLeft;
    if (drawW <= 4) continue;

    const isStorm = reg.type === 'thunderstorm' || reg.type === 'severe-convective';
    const cloudBaseM = reg.cloudBaseM ?? (reg.type === 'fog' ? 0 : 225);
    const cloudTopM = reg.cloudTopM ?? (reg.type === 'fog' ? 185 : isStorm ? 520 : 460);
    const anvilTopM = reg.anvilTopM ?? reg.topAltM;

    const refLocalX = clamp(vp.camX, leftLocalX, rightLocalX);
    const baseY = worldToScreenYCurved(refLocalX, cloudBaseM, vp);
    const topY = worldToScreenYCurved(refLocalX, cloudTopM, vp);
    const anvilY = worldToScreenYCurved(refLocalX, anvilTopM, vp);
    const groundY = worldToScreenYCurved(
      refLocalX,
      sampleInfinityHeightLocal(inf, refLocalX),
      vp
    );

    // 1. Spatial Rain / Snow Precipitation Curtain falling BELOW cloudBaseM down to terrain!
    if (reg.precipRate > 0.05 && baseY < height - 24 && groundY > 36) {
      const topClip = clamp(baseY, 36, height - 24);
      const botClip = clamp(groundY + 8, topClip + 8, height - 22);
      const isSnow = reg.type === 'snow';
      const shaftRgb: Rgb = isSnow
        ? lerpRgb([186, 212, 238], [238, 246, 255], daylight)
        : isStorm
          ? lerpRgb([42, 62, 88], [96, 118, 144], daylight)
          : lerpRgb([74, 108, 144], [148, 178, 206], daylight);

      const hGrad = ctx.createLinearGradient(sxLeft, 0, sxRight, 0);
      const peakA = clamp(reg.precipRate * visAlpha * (isStorm ? 0.34 : 0.24), 0.04, 0.36);
      hGrad.addColorStop(0, rgbCss(shaftRgb, 0));
      hGrad.addColorStop(0.24, rgbCss(shaftRgb, peakA));
      hGrad.addColorStop(0.76, rgbCss(shaftRgb, peakA));
      hGrad.addColorStop(1, rgbCss(shaftRgb, 0));
      ctx.fillStyle = hGrad;
      ctx.fillRect(drawLeft, topClip, drawW, botClip - topClip);

      // Slanted world-anchored rain/snow streaks strictly inside the spatial precipitation zone
      const slantPx = clamp(reg.windX * 1.4, -22, 16);
      const streakCount = Math.min(34, Math.max(8, Math.round(drawW / 14)));
      ctx.strokeStyle = rgbCss(
        isSnow ? [241, 245, 249] : [203, 226, 248],
        clamp(peakA * 1.15, 0.08, 0.36)
      );
      ctx.lineWidth = isSnow ? 1.3 : 0.9;
      ctx.beginPath();
      for (let k = 0; k < streakCount; k += 1) {
        const frac = (k + 0.5) / streakCount;
        const localPx = drawLeft + frac * drawW;
        const distFromCenter = Math.abs(localPx - (sxLeft + sxRight) * 0.5);
        const edgeFade = 1 - smoothstep((sxRight - sxLeft) * 0.32, (sxRight - sxLeft) * 0.5, distFromCenter);
        if (edgeFade < 0.15) continue;
        const fallSpeed = isSnow ? 46 : 240;
        const spanY = Math.max(24, botClip - topClip);
        const yOff = ((k * 37.3 + world.simTime * fallSpeed) % spanY);
        const sy0 = topClip + yOff;
        const len = isSnow ? 4.5 : 14;
        ctx.moveTo(localPx, sy0);
        ctx.lineTo(localPx + slantPx * 0.32, Math.min(botClip, sy0 + len));
      }
      ctx.stroke();
    }

    // 2. Spatial Mid-Altitude Cloud Deck `[cloudBaseM..cloudTopM]` + Convective Storm Anvil `[cloudTopM..anvilTopM]`
    if ((reg.cloudCover > 0.52 || isStorm) && reg.type !== 'fog') {
      const deckTop = clamp(topY, 36, height - 24);
      const deckBot = clamp(baseY, deckTop + 6, height - 22);
      if (deckBot > 38 && deckTop < height - 26) {
        const deckRgb: Rgb = isStorm
          ? lerpRgb([24, 36, 56], [72, 86, 108], daylight)
          : lerpRgb([48, 68, 96], [198, 214, 232], daylight);
        const deckAlpha = clamp(reg.cloudCover * visAlpha * (isStorm ? 0.38 : 0.24), 0.04, 0.40);
        const deckGrad = ctx.createLinearGradient(sxLeft, 0, sxRight, 0);
        deckGrad.addColorStop(0, rgbCss(deckRgb, 0));
        deckGrad.addColorStop(0.22, rgbCss(deckRgb, deckAlpha));
        deckGrad.addColorStop(0.78, rgbCss(deckRgb, deckAlpha));
        deckGrad.addColorStop(1, rgbCss(deckRgb, 0));
        ctx.fillStyle = deckGrad;
        ctx.fillRect(drawLeft, deckTop, drawW, deckBot - deckTop);
      }

      // Towering convective anvil above cloudTopM (visual cue that high-altitude turbulence exists here!)
      if (isStorm && anvilY < deckTop) {
        const aTop = clamp(anvilY, 36, deckTop);
        const anvilRgb: Rgb = lerpRgb([36, 50, 74], [118, 134, 156], daylight);
        const aGrad = ctx.createLinearGradient(sxLeft, 0, sxRight, 0);
        const aAlpha = clamp(visAlpha * 0.26, 0.04, 0.28);
        aGrad.addColorStop(0, rgbCss(anvilRgb, 0));
        aGrad.addColorStop(0.28, rgbCss(anvilRgb, aAlpha));
        aGrad.addColorStop(0.72, rgbCss(anvilRgb, aAlpha));
        aGrad.addColorStop(1, rgbCss(anvilRgb, 0));
        ctx.fillStyle = aGrad;
        ctx.fillRect(drawLeft, aTop, drawW, deckTop - aTop + 4);

        // Localized internal lightning glow inside the storm cell itself
        if (inf.phenomena.distantLightningFlash > 0.15) {
          const cx = clamp((sxLeft + sxRight) * 0.5, drawLeft, drawRight);
          const cy = (aTop + deckBot) * 0.5;
          const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, Math.max(48, drawW * 0.35));
          glow.addColorStop(
            0,
            `rgba(224, 242, 254, ${(inf.phenomena.distantLightningFlash * 0.38).toFixed(3)})`
          );
          glow.addColorStop(1, 'rgba(224, 242, 254, 0)');
          ctx.fillStyle = glow;
          ctx.fillRect(drawLeft, aTop, drawW, deckBot - aTop);
        }
      }
    }

    // 3. Spatial Surface Fog Bank (hugs the terrain between ground and ~185m)
    if (reg.type === 'fog' && groundY > 36) {
      const fogTop = clamp(topY, 36, height - 24);
      const fogBot = clamp(groundY + 12, fogTop + 10, height - 20);
      const fogRgb = lerpRgb([38, 56, 82], [220, 234, 246], daylight);
      const fGrad = ctx.createLinearGradient(sxLeft, 0, sxRight, 0);
      const fAlpha = clamp(visAlpha * 0.44, 0.06, 0.44);
      fGrad.addColorStop(0, rgbCss(fogRgb, 0));
      fGrad.addColorStop(0.25, rgbCss(fogRgb, fAlpha));
      fGrad.addColorStop(0.75, rgbCss(fogRgb, fAlpha));
      fGrad.addColorStop(1, rgbCss(fogRgb, 0));
      ctx.fillStyle = fGrad;
      ctx.fillRect(drawLeft, fogTop, drawW, fogBot - fogTop);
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

  const scale = clamp(vp.zoom / 3.0, 0.56, 1.15);
  const daylight = inf.clock.daylight;

  // 1. Airfield Control Tower (seated cleanly on curved planetary surface)
  const towerWorldX = startX + Math.min(200, apt.runwayLength * 0.2);
  const towerX = worldToScreenX(towerWorldX, vp);
  if (towerX > -40 && towerX < width + 40) {
    const towerSy = worldToScreenYCurved(towerWorldX, apt.elevation, vp);
    const towerH = (isAssignedArrival ? 32 : 24) * scale;
    const cabW = (isAssignedArrival ? 16 : 12) * scale;
    const cabH = 6.5 * scale;
    const transmitting = isAssignedArrival && world.approach.atcTransmittingTimer > 0;
    ctx.save();
    ctx.fillStyle = rgbCss(lerpRgb([30, 45, 69], [148, 163, 184], daylight));
    ctx.beginPath();
    ctx.moveTo(towerX - 5 * scale, towerSy);
    ctx.lineTo(towerX - 3 * scale, towerSy - towerH + cabH);
    ctx.lineTo(towerX + 3 * scale, towerSy - towerH + cabH);
    ctx.lineTo(towerX + 5 * scale, towerSy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = rgbCss(lerpRgb([43, 63, 94], [100, 116, 139], daylight));
    ctx.fillRect(towerX - cabW * 0.5, towerSy - towerH, cabW, cabH);
    ctx.fillStyle = '#BAE6FD';
    ctx.fillRect(towerX - cabW * 0.4, towerSy - towerH + 1.8, cabW * 0.8, Math.max(1.8, cabH * 0.42));

    ctx.fillStyle = isClosed
      ? '#EF4444'
      : transmitting
        ? '#38BDF8'
        : isAssignedArrival
          ? '#10B981'
          : '#EF4444';
    ctx.beginPath();
    ctx.arc(towerX, towerSy - towerH - 5 * scale, transmitting ? 2.1 : 1.4, 0, Math.PI * 2);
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
      const lsy = worldToScreenYCurved(lxWorld, gy, vp);
      const isLit = seqSlot === i;
      ctx.fillStyle = isLit ? '#FFFFFF' : '#94A3B8';
      ctx.beginPath();
      ctx.arc(lx, lsy - 4, isLit ? 2.0 : 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 3. Curved Flush Asphalt Runway Deck (follows exact planetary surface contour!)
  const visWorldStart = Math.max(startX, vp.camX - (vp.anchorX + 24) / vp.zoom);
  const visWorldEnd = Math.min(endX, vp.camX + (width - vp.anchorX + 24) / vp.zoom);
  const deckH = clamp(vp.zoom * 2.4, 6.2, 9.5);
  if (visWorldEnd > visWorldStart) {
    const rwyStepM = 20;
    const pts: Array<{ sx: number; sy: number }> = [];
    pts.push({ sx: worldToScreenX(visWorldStart, vp), sy: worldToScreenYCurved(visWorldStart, apt.elevation, vp) });
    for (let wx = Math.ceil(visWorldStart / rwyStepM) * rwyStepM; wx < visWorldEnd; wx += rwyStepM) {
      pts.push({ sx: worldToScreenX(wx, vp), sy: worldToScreenYCurved(wx, apt.elevation, vp) });
    }
    pts.push({ sx: worldToScreenX(visWorldEnd, vp), sy: worldToScreenYCurved(visWorldEnd, apt.elevation, vp) });

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].sx, pts[0].sy);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].sx, pts[i].sy);
    for (let i = pts.length - 1; i >= 0; i -= 1) ctx.lineTo(pts[i].sx, pts[i].sy + deckH);
    ctx.closePath();
    ctx.fillStyle = rgbCss(lerpRgb([18, 28, 44], [51, 65, 85], daylight));
    ctx.fill();

    // Crisp top contact edge
    ctx.beginPath();
    ctx.moveTo(pts[0].sx, pts[0].sy);
    for (let i = 1; i < pts.length; i += 1) ctx.lineTo(pts[i].sx, pts[i].sy);
    ctx.strokeStyle = rgbCss(lerpRgb([71, 85, 105], [148, 163, 184], daylight));
    ctx.lineWidth = 1.3;
    ctx.stroke();

    // World-anchored centerline dashes
    const dashPitchM = 28;
    const dashLenM = 14;
    const dashMin = Math.max(startX + 24, visWorldStart);
    const dashMax = Math.min(endX - 24, visWorldEnd);
    if (dashMax > dashMin) {
      const firstI = Math.max(0, Math.floor((dashMin - (startX + 24)) / dashPitchM));
      const lastI = Math.ceil((dashMax - (startX + 24)) / dashPitchM);
      ctx.strokeStyle = 'rgba(241, 245, 249, 0.9)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = firstI; i <= lastI; i += 1) {
        const x1 = startX + 24 + i * dashPitchM;
        const x2 = Math.min(endX - 24, x1 + dashLenM);
        if (x2 <= x1) continue;
        ctx.moveTo(worldToScreenX(x1, vp), worldToScreenYCurved(x1, apt.elevation, vp) + deckH * 0.48);
        ctx.lineTo(worldToScreenX(x2, vp), worldToScreenYCurved(x2, apt.elevation, vp) + deckH * 0.48);
      }
      ctx.stroke();
    }

    // Night/twilight edge lights
    if (daylight < 0.72) {
      const pitch = 52;
      const minL = Math.max(startX + 22, visWorldStart);
      const maxL = Math.min(endX - 22, visWorldEnd);
      const f = Math.max(0, Math.floor((minL - (startX + 22)) / pitch));
      const l = Math.ceil((maxL - (startX + 22)) / pitch);
      ctx.fillStyle = isClosed ? '#EF4444' : '#E0F2FE';
      for (let i = f; i <= l; i += 1) {
        const wx = startX + 22 + i * pitch;
        const lx = worldToScreenX(wx, vp);
        const ly = worldToScreenYCurved(wx, apt.elevation, vp) - 0.5;
        ctx.beginPath();
        ctx.arc(lx, ly, 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Threshold lights
    if (sx1 >= -8 && sx1 <= width + 8) {
      const sy1 = worldToScreenYCurved(startX, apt.elevation, vp);
      ctx.fillStyle = isClosed ? '#EF4444' : isAssignedArrival ? '#10B981' : '#38BDF8';
      ctx.beginPath();
      ctx.arc(sx1 + 1.5, sy1 - 0.8, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }
    if (sx2 >= -8 && sx2 <= width + 8) {
      const sy2 = worldToScreenYCurved(endX, apt.elevation, vp);
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(sx2 - 1.5, sy2 - 0.8, 2.0, 0, Math.PI * 2);
      ctx.fill();
    }

    // PAPI on assigned arrival airport
    if (isAssignedArrival && !isClosed) {
      const papiWorldX = startX + 112;
      const papiX = worldToScreenX(papiWorldX, vp);
      if (papiX > -24 && papiX < width + 24) {
        const papiSy = worldToScreenYCurved(papiWorldX, apt.elevation, vp);
        const distToAim = startX + 120 - world.aircraft.x;
        const heightAboveAim = Math.max(0, world.aircraft.y - apt.elevation - 2.0);
        const glideAngle = distToAim > 18 ? Math.atan2(heightAboveAim, distToAim) * RAD_TO_DEG : 3.2;
        const bx = papiX - 12;
        const by = papiSy - 8.5;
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
      const lblX = Math.max(12, sx1 + 4);
      const lblWorldX = vp.camX + (lblX - vp.anchorX) / vp.zoom;
      const lblSy = worldToScreenYCurved(lblWorldX, apt.elevation, vp);
      ctx.fillStyle = isClosed
        ? '#EF4444'
        : apt.status === 'congested'
          ? '#BE123C'
          : isAssignedArrival
            ? '#10B981'
            : '#94A3B8';
      ctx.font = `700 8px ${FONT_MONO}`;
      ctx.textAlign = 'left';
      const statusTag = isClosed
        ? ' [CLSD]'
        : apt.status === 'congested'
          ? ' [BUSY]'
          : isAssignedArrival
            ? ' [ARR]'
            : '';
      ctx.fillText(`${apt.code} ${Math.round(apt.runwayLength)}M${statusTag}`, lblX, lblSy + deckH + 12);
    }
    ctx.restore();
  }
}

/**
 * Renders Infinity Mode's pre-baked curved planetary terrain, smoothly blended horizontal biome fills,
 * fixed pre-baked props, all visible procedural airports, and spatial world-space weather systems.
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
  const airports = getVisibleInfinityAirports(inf, minWorldX, maxWorldX);

  // Strictly world-locked planetary 20m grid vertices (NEVER depends on vp.zoom -> ZERO terrain wobble!)
  const stepM = inf.planet.sampleStepM;
  const minGlobal = inf.originOffsetX + minWorldX;
  const maxGlobal = inf.originOffsetX + maxWorldX;
  const firstGridGlobal = Math.floor(minGlobal / stepM) * stepM;

  const sampleXs: number[] = [minWorldX];
  for (let gx = firstGridGlobal + stepM; gx < maxGlobal; gx += stepM) {
    sampleXs.push(gx - inf.originOffsetX);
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

  // 1. Pre-baked fixed planetary landmarks (pines, palms, cacti, cities, villages, lighthouses)
  drawBakedPlanetaryProps(ctx, inf, vp, minWorldX, maxWorldX, width, height);

  // 2. Smooth horizontally blended landmass fill across visible biomes (ZERO whole-screen color flash!)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(worldToScreenX(sampleXs[0], vp), height + 6);
  for (let i = 0; i < sampleXs.length; i += 1) {
    const wx = sampleXs[i];
    const wy = sampleInfinityHeightLocal(inf, wx);
    ctx.lineTo(worldToScreenX(wx, vp), worldToScreenYCurved(wx, wy, vp));
  }
  ctx.lineTo(worldToScreenX(sampleXs[sampleXs.length - 1], vp), height + 6);
  ctx.closePath();

  const horizGrad = ctx.createLinearGradient(0, 0, width, 0);
  const stops = 6;
  for (let s = 0; s <= stops; s += 1) {
    const frac = s / stops;
    const localX = vp.camX + (frac * width - vp.anchorX) / vp.zoom;
    const bPal = getBiomePalette(sampleInfinityBiomeLocal(inf, localX), daylight);
    horizGrad.addColorStop(frac, rgbCss(bPal.top));
  }
  ctx.fillStyle = horizGrad;
  ctx.fill();

  // Subtle vertical depth shading clipped to terrain polygon
  ctx.save();
  ctx.clip();
  const refY = worldToScreenYCurved(vp.camX, Math.max(10, world.aircraft.y - world.aircraft.agl), vp);
  const depthGrad = ctx.createLinearGradient(0, Math.max(40, refY - 24), 0, height);
  depthGrad.addColorStop(0, 'rgba(6, 14, 28, 0)');
  depthGrad.addColorStop(1, 'rgba(6, 14, 28, 0.56)');
  ctx.fillStyle = depthGrad;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  // 3. Per-segment biome-colored curved surface rim contour
  ctx.lineWidth = 2.0;
  for (let i = 1; i < sampleXs.length; i += 1) {
    const x0 = sampleXs[i - 1];
    const x1 = sampleXs[i];
    const midX = (x0 + x1) * 0.5;
    const segBiome = sampleInfinityBiomeLocal(inf, midX);
    const segPal = getBiomePalette(segBiome, daylight);
    const sx0 = worldToScreenX(x0, vp);
    const sy0 = worldToScreenYCurved(x0, sampleInfinityHeightLocal(inf, x0), vp);
    const sx1 = worldToScreenX(x1, vp);
    const sy1 = worldToScreenYCurved(x1, sampleInfinityHeightLocal(inf, x1), vp);
    ctx.strokeStyle = rgbCss(segPal.rim, segBiome === 'ocean' ? 0.90 : 0.82);
    ctx.beginPath();
    ctx.moveTo(sx0, sy0);
    ctx.lineTo(sx1, sy1);
    ctx.stroke();
  }
  ctx.restore();

  // 4. Fixed planetary airports
  for (let i = 0; i < airports.length; i += 1) {
    drawInfinityAirport(ctx, airports[i], world, inf, vp, width);
  }

  // 5. Spatial Atmospheric Weather Systems (rain/snow curtains, cloud decks, storm anvils, fog banks)
  drawSpatialWeatherSystems(ctx, world, inf, vp, width, height);
}

/**
 * Renders autonomous air traffic piloted by MILTRON-like peer bots using the 6 custom
 * studio-grade aircraft models (AERION-200, TITAN-C7, VANTA-X9, ALBATROSS-P4, SERAPH-G6, NOCTIS-B2)
 * with player-grade 3D metallic shading, multi-color liveries, and ZERO diamond/cube markers.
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

  for (let i = 0; i < traffic.length; i += 1) {
    const t: TrafficAircraft = traffic[i];
    const sx = worldToScreenX(t.x, vp);
    const sy = worldToScreenYCurved(t.x, t.y, vp);
    if (sx < -68 || sx > width + 68 || sy < 34 || sy > height - 28) continue;

    // Match player-aircraft scale & visual prominence so NPCs never look secondary
    const sizeMult =
      t.aircraftType === 'titan-c7'
        ? 1.18
        : t.aircraftType === 'aerion-200'
          ? 1.04
          : t.aircraftType === 'noctis-b2'
            ? 1.02
            : t.aircraftType === 'vanta-x9'
              ? 0.94
              : t.aircraftType === 'seraph-g6'
                ? 0.92
                : 0.90; // albatross-p4
    const s = Math.max(vp.zoom, 2.7) * sizeMult;

    const primary = t.isPriorityEmergency
      ? '#DC2626'
      : t.liveryPrimary ?? '#2563EB';
    const accent = t.isPriorityEmergency
      ? '#FB7185'
      : t.liveryAccent ?? '#38BDF8';

    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(t.direction, 1);
    ctx.rotate(-t.pitch);

    // 1. Contrails (dual on heavy cargo, crisp single on jets/flying wing)
    if (t.aircraftType === 'titan-c7') {
      const trailGrad = ctx.createLinearGradient(-4 * s, 0, -28 * s, 0);
      trailGrad.addColorStop(0, 'rgba(224, 242, 254, 0.34)');
      trailGrad.addColorStop(1, 'rgba(224, 242, 254, 0)');
      ctx.strokeStyle = trailGrad;
      ctx.lineWidth = Math.max(1.3, 0.32 * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-2.2 * s, 1.05 * s);
      ctx.lineTo(-28 * s, 1.05 * s);
      ctx.moveTo(-3.4 * s, 1.55 * s);
      ctx.lineTo(-24 * s, 1.55 * s);
      ctx.stroke();
    } else if (t.aircraftType !== 'albatross-p4') {
      const trailLen = t.aircraftType === 'vanta-x9' ? 28 : 22;
      const trailY =
        t.aircraftType === 'seraph-g6'
          ? -0.22 * s
          : t.aircraftType === 'vanta-x9' || t.aircraftType === 'noctis-b2'
            ? 0.08 * s
            : 0.95 * s;
      const trailGrad = ctx.createLinearGradient(-4 * s, trailY, -trailLen * s, trailY);
      trailGrad.addColorStop(0, 'rgba(224, 242, 254, 0.32)');
      trailGrad.addColorStop(1, 'rgba(224, 242, 254, 0)');
      ctx.strokeStyle = trailGrad;
      ctx.lineWidth = Math.max(1.15, 0.28 * s);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-4.2 * s, trailY);
      ctx.lineTo(-trailLen * s, trailY);
      ctx.stroke();
    }

    // Shared 3D metallic pearl-white fuselage gradient (same finish as Lunarica L-12!)
    const metalBodyGrad = (topY: number, botY: number) => {
      const g = ctx.createLinearGradient(0, topY, 0, botY);
      g.addColorStop(0, '#FFFFFF');
      g.addColorStop(0.45, '#F1F5F9');
      g.addColorStop(0.82, '#CBD5E1');
      g.addColorStop(1, '#94A3B8');
      return g;
    };

    if (t.aircraftType === 'aerion-200') {
      // === 1. AERION-200 (Commercial Airliner) ===
      // Far wing subtle depth shadow
      ctx.fillStyle = '#64748B';
      ctx.beginPath();
      ctx.moveTo(2.0 * s, -0.1 * s);
      ctx.lineTo(-1.2 * s, -1.05 * s);
      ctx.lineTo(-2.4 * s, -1.05 * s);
      ctx.lineTo(-0.4 * s, -0.1 * s);
      ctx.closePath();
      ctx.fill();

      // Swept vertical tailfin with livery ribbon
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(-5.0 * s, -0.32 * s);
      ctx.lineTo(-7.8 * s, -3.75 * s);
      ctx.lineTo(-6.1 * s, -3.75 * s);
      ctx.quadraticCurveTo(-4.6 * s, -1.8 * s, -3.1 * s, -0.52 * s);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#F8FAFC';
      ctx.beginPath();
      ctx.moveTo(-5.8 * s, -1.2 * s);
      ctx.lineTo(-7.2 * s, -3.2 * s);
      ctx.lineTo(-6.6 * s, -3.2 * s);
      ctx.lineTo(-5.2 * s, -1.2 * s);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(-5.05 * s, -1.2 * s);
      ctx.lineTo(-6.45 * s, -3.2 * s);
      ctx.lineTo(-6.10 * s, -3.2 * s);
      ctx.lineTo(-4.70 * s, -1.2 * s);
      ctx.closePath();
      ctx.fill();

      // Horizontal stabilizer
      ctx.fillStyle = '#CBD5E1';
      ctx.beginPath();
      ctx.moveTo(-5.8 * s, 0.1 * s);
      ctx.lineTo(-8.4 * s, 0.55 * s);
      ctx.lineTo(-7.6 * s, 0.72 * s);
      ctx.lineTo(-5.1 * s, 0.35 * s);
      ctx.closePath();
      ctx.fill();

      // Sculpted metallic fuselage
      ctx.fillStyle = metalBodyGrad(-1.1 * s, 1.05 * s);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.42)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(7.4 * s, 0.25 * s);
      ctx.bezierCurveTo(6.9 * s, -0.58 * s, 5.5 * s, -1.08 * s, 3.6 * s, -1.08 * s);
      ctx.lineTo(-4.6 * s, -0.92 * s);
      ctx.lineTo(-7.9 * s, -0.22 * s);
      ctx.lineTo(-7.6 * s, 0.44 * s);
      ctx.lineTo(-3.4 * s, 0.98 * s);
      ctx.lineTo(4.6 * s, 0.98 * s);
      ctx.bezierCurveTo(6.4 * s, 0.94 * s, 7.3 * s, 0.65 * s, 7.4 * s, 0.25 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Livery cheatline & belly tint
      ctx.fillStyle = primary;
      ctx.fillRect(-5.2 * s, 0.22 * s, 10.6 * s, 0.22 * s);
      ctx.fillStyle = accent;
      ctx.fillRect(-5.0 * s, 0.04 * s, 10.2 * s, 0.14 * s);

      // Cockpit windshield + glass glint
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.moveTo(6.35 * s, -0.22 * s);
      ctx.lineTo(5.25 * s, -0.78 * s);
      ctx.lineTo(4.65 * s, -0.78 * s);
      ctx.lineTo(4.95 * s, -0.24 * s);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.65)';
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.moveTo(5.95 * s, -0.32 * s);
      ctx.lineTo(5.32 * s, -0.66 * s);
      ctx.stroke();

      // 10 crisp commercial cabin windows
      ctx.fillStyle = '#1E293B';
      for (let w = 0; w < 10; w += 1) {
        const wx = (3.7 - w * 0.82) * s;
        ctx.fillRect(wx, -0.52 * s, 0.42 * s, 0.34 * s);
      }

      // Near swept wing + large under-wing metallic turbofan nacelle
      ctx.fillStyle = '#94A3B8';
      ctx.beginPath();
      ctx.moveTo(1.9 * s, 0.15 * s);
      ctx.lineTo(-2.5 * s, 2.05 * s);
      ctx.lineTo(-4.1 * s, 2.05 * s);
      ctx.lineTo(-1.2 * s, 0.48 * s);
      ctx.closePath();
      ctx.fill();

      // High-bypass turbofan nacelle + intake rim
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.roundRect(-0.5 * s, 0.72 * s, 2.6 * s, 0.86 * s, 0.30 * s);
      ctx.fill();
      ctx.fillStyle = primary;
      ctx.fillRect(0.2 * s, 0.76 * s, 1.3 * s, 0.24 * s);
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(1.95 * s, 0.78 * s, 0.26 * s, 0.72 * s);
    } else if (t.aircraftType === 'titan-c7') {
      // === 2. TITAN-C7 (Heavy Cargo Transport — High Wing, T-Tail, Upturned Rear Ramp, Twin Pods) ===
      // Tall T-tail fin with livery stripe
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(-5.0 * s, -0.65 * s);
      ctx.lineTo(-7.3 * s, -4.15 * s);
      ctx.lineTo(-5.3 * s, -4.15 * s);
      ctx.lineTo(-3.2 * s, -0.95 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(-5.7 * s, -1.6 * s);
      ctx.lineTo(-6.9 * s, -3.7 * s);
      ctx.lineTo(-6.2 * s, -3.7 * s);
      ctx.lineTo(-5.0 * s, -1.6 * s);
      ctx.closePath();
      ctx.fill();

      // Swept T-tail horizontal stabilizer perched on top of fin
      ctx.fillStyle = '#E2E8F0';
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.moveTo(-7.9 * s, -4.10 * s);
      ctx.lineTo(-5.0 * s, -4.28 * s);
      ctx.lineTo(-4.1 * s, -3.92 * s);
      ctx.lineTo(-7.2 * s, -3.74 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Muscular widebody cargo fuselage with angled rear cargo ramp bevel
      ctx.fillStyle = metalBodyGrad(-1.6 * s, 1.35 * s);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.48)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.moveTo(7.4 * s, 0.45 * s);
      ctx.quadraticCurveTo(6.9 * s, -0.95 * s, 4.9 * s, -1.52 * s);
      ctx.lineTo(-4.6 * s, -1.42 * s);
      ctx.lineTo(-7.3 * s, -0.58 * s);
      ctx.lineTo(-7.1 * s, 0.12 * s);
      // Iconic upturned rear cargo loading ramp
      ctx.lineTo(-4.2 * s, 1.24 * s);
      ctx.lineTo(5.4 * s, 1.24 * s);
      ctx.quadraticCurveTo(7.0 * s, 1.18 * s, 7.4 * s, 0.45 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Cargo fleet livery stripe & panel seam
      ctx.fillStyle = primary;
      ctx.fillRect(-4.6 * s, 0.36 * s, 10.6 * s, 0.30 * s);
      ctx.fillStyle = accent;
      ctx.fillRect(-4.4 * s, 0.14 * s, 10.2 * s, 0.16 * s);

      // High cockpit windshield + side eyebrow window
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.moveTo(6.55 * s, -0.45 * s);
      ctx.lineTo(5.65 * s, -1.08 * s);
      ctx.lineTo(4.75 * s, -1.08 * s);
      ctx.lineTo(5.05 * s, -0.45 * s);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.55)';
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(6.1 * s, -0.55 * s);
      ctx.lineTo(5.6 * s, -0.96 * s);
      ctx.stroke();

      // High-mounted swept cargo wing sweeping downward
      ctx.fillStyle = '#94A3B8';
      ctx.beginPath();
      ctx.moveTo(1.7 * s, -1.25 * s);
      ctx.lineTo(-3.4 * s, 2.25 * s);
      ctx.lineTo(-5.0 * s, 2.15 * s);
      ctx.lineTo(-1.4 * s, -0.95 * s);
      ctx.closePath();
      ctx.fill();

      // Twin under-wing turbofan engine pods (inboard + outboard)
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.roundRect(-0.8 * s, 0.55 * s, 2.2 * s, 0.80 * s, 0.25 * s);
      ctx.roundRect(-2.8 * s, 1.25 * s, 1.9 * s, 0.68 * s, 0.22 * s);
      ctx.fill();
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(1.22 * s, 0.62 * s, 0.22 * s, 0.66 * s);
      ctx.fillRect(-1.08 * s, 1.31 * s, 0.20 * s, 0.56 * s);
    } else if (t.aircraftType === 'vanta-x9') {
      // === 3. VANTA-X9 (Supersonic Interceptor Jet — Needle Nose, Bubble Canopy, Twin Fins, Delta Wing) ===
      // Rear far vertical canted fin
      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.moveTo(-4.0 * s, -0.35 * s);
      ctx.lineTo(-5.7 * s, -2.55 * s);
      ctx.lineTo(-4.3 * s, -2.55 * s);
      ctx.lineTo(-2.5 * s, -0.35 * s);
      ctx.closePath();
      ctx.fill();

      // Near canted vertical fin with bold livery flash
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(-4.8 * s, -0.30 * s);
      ctx.lineTo(-6.8 * s, -2.75 * s);
      ctx.lineTo(-5.2 * s, -2.75 * s);
      ctx.lineTo(-3.1 * s, -0.35 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.moveTo(-5.4 * s, -0.95 * s);
      ctx.lineTo(-6.4 * s, -2.40 * s);
      ctx.lineTo(-5.8 * s, -2.40 * s);
      ctx.lineTo(-4.8 * s, -0.95 * s);
      ctx.closePath();
      ctx.fill();

      // Afterburner exhaust nozzle + subtle cool-cyan jet core
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(-7.3 * s, -0.45 * s, 1.4 * s, 0.92 * s);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.beginPath();
      ctx.moveTo(-7.3 * s, -0.28 * s);
      ctx.lineTo(-8.8 * s, 0.02 * s);
      ctx.lineTo(-7.3 * s, 0.30 * s);
      ctx.closePath();
      ctx.fill();

      // Tinted blue bubble canopy rising sleekly above forward fuselage
      const canopyGrad = ctx.createLinearGradient(0, -1.65 * s, 0, -0.35 * s);
      canopyGrad.addColorStop(0, '#93C5FD');
      canopyGrad.addColorStop(0.55, '#3B82F6');
      canopyGrad.addColorStop(1, '#1E3A8A');
      ctx.fillStyle = canopyGrad;
      ctx.beginPath();
      ctx.moveTo(4.0 * s, -0.35 * s);
      ctx.quadraticCurveTo(2.4 * s, -1.85 * s, 0.2 * s, -0.58 * s);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.lineWidth = 0.65;
      ctx.beginPath();
      ctx.moveTo(3.1 * s, -0.78 * s);
      ctx.quadraticCurveTo(2.2 * s, -1.32 * s, 1.3 * s, -0.95 * s);
      ctx.stroke();

      // Razor-sharp interceptor fuselage
      ctx.fillStyle = metalBodyGrad(-0.8 * s, 0.75 * s);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.48)';
      ctx.lineWidth = 0.68;
      ctx.beginPath();
      ctx.moveTo(8.3 * s, 0.12 * s); // Needle supersonic radome
      ctx.lineTo(3.8 * s, -0.46 * s);
      ctx.lineTo(-0.4 * s, -0.72 * s);
      ctx.lineTo(-6.2 * s, -0.56 * s);
      ctx.lineTo(-6.4 * s, 0.52 * s);
      ctx.lineTo(3.4 * s, 0.66 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Livery spine & side intake vent
      ctx.fillStyle = primary;
      ctx.fillRect(-5.2 * s, -0.15 * s, 7.6 * s, 0.24 * s);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0.6 * s, 0.08 * s, 1.6 * s, 0.42 * s);

      // Sweeping sharp delta wing
      ctx.fillStyle = '#94A3B8';
      ctx.beginPath();
      ctx.moveTo(2.4 * s, 0.18 * s);
      ctx.lineTo(-4.6 * s, 1.95 * s);
      ctx.lineTo(-6.0 * s, 1.72 * s);
      ctx.lineTo(-3.6 * s, 0.35 * s);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(2.1 * s, 0.22 * s);
      ctx.lineTo(-4.5 * s, 1.88 * s);
      ctx.stroke();
    } else if (t.aircraftType === 'albatross-p4') {
      // === 4. ALBATROSS-P4 (Regional Turboprop — High Wing, T-Tail, Under-Wing Prop Nacelle + Spinning Blades) ===
      // T-tail vertical stabilizer + top horizontal bar
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(-4.4 * s, -0.35 * s);
      ctx.lineTo(-6.6 * s, -3.55 * s);
      ctx.lineTo(-4.9 * s, -3.55 * s);
      ctx.lineTo(-2.9 * s, -0.45 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.fillRect(-7.2 * s, -3.65 * s, 2.7 * s, 0.46 * s);

      // Regional turboprop fuselage
      ctx.fillStyle = metalBodyGrad(-1.05 * s, 0.98 * s);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(6.8 * s, 0.22 * s);
      ctx.quadraticCurveTo(6.1 * s, -0.78 * s, 4.1 * s, -0.98 * s);
      ctx.lineTo(-4.4 * s, -0.88 * s);
      ctx.lineTo(-6.8 * s, -0.25 * s);
      ctx.lineTo(-6.5 * s, 0.35 * s);
      ctx.lineTo(-2.8 * s, 0.92 * s);
      ctx.lineTo(4.6 * s, 0.92 * s);
      ctx.quadraticCurveTo(6.4 * s, 0.86 * s, 6.8 * s, 0.22 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Livery belly stripe
      ctx.fillStyle = primary;
      ctx.fillRect(-4.6 * s, 0.24 * s, 9.6 * s, 0.22 * s);
      ctx.fillStyle = accent;
      ctx.fillRect(-4.4 * s, 0.06 * s, 9.2 * s, 0.14 * s);

      // Angled cockpit glass + 8 square cabin windows
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.moveTo(5.9 * s, -0.20 * s);
      ctx.lineTo(4.85 * s, -0.74 * s);
      ctx.lineTo(4.25 * s, -0.74 * s);
      ctx.lineTo(4.55 * s, -0.22 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#1E293B';
      for (let w = 0; w < 8; w += 1) {
        ctx.fillRect((3.35 - w * 0.86) * s, -0.48 * s, 0.46 * s, 0.36 * s);
      }

      // High-mounted wing + under-wing turboprop nacelle
      ctx.fillStyle = '#94A3B8';
      ctx.beginPath();
      ctx.moveTo(1.4 * s, -0.92 * s);
      ctx.lineTo(-1.4 * s, 1.55 * s);
      ctx.lineTo(-2.9 * s, 1.55 * s);
      ctx.lineTo(-1.0 * s, -0.85 * s);
      ctx.closePath();
      ctx.fill();

      // Turboprop engine housing + spinner cone
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.roundRect(-1.2 * s, 0.28 * s, 2.55 * s, 0.78 * s, 0.22 * s);
      ctx.fill();
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(1.35 * s, 0.34 * s);
      ctx.lineTo(2.0 * s, 0.66 * s);
      ctx.lineTo(1.35 * s, 0.98 * s);
      ctx.closePath();
      ctx.fill();

      // Spinning metallic propeller disc & animated blades
      const spinPhase = Math.sin(world.simTime * 46 + t.id);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.78)';
      ctx.lineWidth = Math.max(1.1, 0.34 * s);
      ctx.beginPath();
      ctx.moveTo(1.62 * s, -0.95 * s);
      ctx.lineTo(1.62 * s, 2.28 * s);
      ctx.stroke();
      ctx.strokeStyle = `rgba(30, 41, 59, ${(0.55 + 0.35 * Math.abs(spinPhase)).toFixed(2)})`;
      ctx.lineWidth = Math.max(0.9, 0.22 * s);
      const bladeSpan = 1.15 + 0.45 * Math.abs(spinPhase);
      ctx.beginPath();
      ctx.moveTo(1.62 * s, (0.66 - bladeSpan) * s);
      ctx.lineTo(1.62 * s, (0.66 + bladeSpan) * s);
      ctx.stroke();
    } else if (t.aircraftType === 'seraph-g6') {
      // === 5. SERAPH-G6 (Executive Business Jet — Slender Fuselage, T-Tail, Rear-Mounted Jet Engines) ===
      // Sleek swept T-tail
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(-4.8 * s, -0.25 * s);
      ctx.lineTo(-7.3 * s, -3.55 * s);
      ctx.lineTo(-5.8 * s, -3.55 * s);
      ctx.lineTo(-3.4 * s, -0.35 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#E2E8F0';
      ctx.beginPath();
      ctx.moveTo(-8.1 * s, -3.50 * s);
      ctx.lineTo(-5.3 * s, -3.66 * s);
      ctx.lineTo(-4.7 * s, -3.32 * s);
      ctx.lineTo(-7.4 * s, -3.18 * s);
      ctx.closePath();
      ctx.fill();

      // Slender aerodynamic private jet fuselage
      ctx.fillStyle = metalBodyGrad(-0.85 * s, 0.78 * s);
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.lineWidth = 0.68;
      ctx.beginPath();
      ctx.moveTo(7.5 * s, 0.16 * s);
      ctx.bezierCurveTo(6.6 * s, -0.52 * s, 5.1 * s, -0.82 * s, 3.2 * s, -0.82 * s);
      ctx.lineTo(-4.9 * s, -0.68 * s);
      ctx.lineTo(-7.2 * s, -0.18 * s);
      ctx.lineTo(-6.9 * s, 0.34 * s);
      ctx.lineTo(4.4 * s, 0.72 * s);
      ctx.bezierCurveTo(6.2 * s, 0.68 * s, 7.2 * s, 0.48 * s, 7.5 * s, 0.16 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Sweeping executive livery ribbon
      ctx.fillStyle = primary;
      ctx.fillRect(-4.8 * s, 0.14 * s, 10.2 * s, 0.18 * s);
      ctx.fillStyle = accent;
      ctx.fillRect(-4.6 * s, 0.0 * s, 9.8 * s, 0.11 * s);

      // Cockpit glass + 7 signature large oval executive cabin windows
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.moveTo(6.5 * s, -0.14 * s);
      ctx.lineTo(5.45 * s, -0.58 * s);
      ctx.lineTo(4.85 * s, -0.58 * s);
      ctx.lineTo(5.15 * s, -0.16 * s);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#1E293B';
      for (let w = 0; w < 7; w += 1) {
        ctx.beginPath();
        ctx.ellipse((3.7 - w * 0.92) * s, -0.34 * s, 0.25 * s, 0.18 * s, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rear fuselage-mounted jet nacelle (signature G6 look!)
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.roundRect(-5.6 * s, -0.64 * s, 2.45 * s, 0.72 * s, 0.28 * s);
      ctx.fill();
      ctx.fillStyle = '#E2E8F0';
      ctx.fillRect(-3.35 * s, -0.58 * s, 0.24 * s, 0.60 * s);
      ctx.fillStyle = accent;
      ctx.fillRect(-4.9 * s, -0.52 * s, 1.2 * s, 0.16 * s);

      // Sleek low swept wing
      ctx.fillStyle = '#94A3B8';
      ctx.beginPath();
      ctx.moveTo(1.6 * s, 0.28 * s);
      ctx.lineTo(-2.2 * s, 1.78 * s);
      ctx.lineTo(-3.5 * s, 1.72 * s);
      ctx.lineTo(-0.8 * s, 0.45 * s);
      ctx.closePath();
      ctx.fill();
    } else {
      // === 6. NOCTIS-B2 (Experimental Stealth Flying Wing — B-2 Inspired Faceted Silhouette & Sawtooth Edge) ===
      // Deep faceted lower stealth wing body
      const wingGrad = ctx.createLinearGradient(-7 * s, -1.4 * s, 7 * s, 2.2 * s);
      wingGrad.addColorStop(0, '#475569');
      wingGrad.addColorStop(0.5, '#64748B');
      wingGrad.addColorStop(1, '#334155');
      ctx.fillStyle = wingGrad;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
      ctx.lineWidth = 0.72;
      ctx.beginPath();
      ctx.moveTo(8.0 * s, 0.08 * s);    // Razor stealth beak
      ctx.lineTo(1.8 * s, -1.18 * s);   // Blending dorsal spine
      ctx.lineTo(-4.8 * s, -0.78 * s);
      ctx.lineTo(-7.6 * s, -0.05 * s);  // Far wingtip
      // Signature sawtooth stealth trailing edge (W-notches!)
      ctx.lineTo(-5.8 * s, 1.65 * s);
      ctx.lineTo(-3.2 * s, 1.25 * s);
      ctx.lineTo(-1.0 * s, 2.15 * s);   // Near swept wingtip
      ctx.lineTo(3.2 * s, 0.95 * s);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Bright metallic/livery upper stealth fuselage deck facet
      ctx.fillStyle = metalBodyGrad(-1.2 * s, 0.35 * s);
      ctx.beginPath();
      ctx.moveTo(8.0 * s, 0.08 * s);
      ctx.lineTo(1.8 * s, -1.18 * s);
      ctx.lineTo(-3.4 * s, -0.72 * s);
      ctx.lineTo(-5.4 * s, 0.05 * s);
      ctx.lineTo(1.8 * s, 0.28 * s);
      ctx.closePath();
      ctx.fill();

      // Colored stealth chine accent stripe
      ctx.strokeStyle = primary;
      ctx.lineWidth = Math.max(1.0, 0.26 * s);
      ctx.beginPath();
      ctx.moveTo(7.4 * s, 0.12 * s);
      ctx.lineTo(1.8 * s, 0.28 * s);
      ctx.lineTo(-5.2 * s, 0.06 * s);
      ctx.stroke();

      // Flush stealth cockpit glass & dorsal intake vent
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.moveTo(3.6 * s, -0.45 * s);
      ctx.lineTo(2.1 * s, -0.96 * s);
      ctx.lineTo(1.1 * s, -0.96 * s);
      ctx.lineTo(1.5 * s, -0.42 * s);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.moveTo(2.8 * s, -0.58 * s);
      ctx.lineTo(2.0 * s, -0.88 * s);
      ctx.stroke();

      // Flush dark dorsal jet intake slot
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.moveTo(-0.4 * s, -0.35 * s);
      ctx.lineTo(-2.4 * s, -0.28 * s);
      ctx.lineTo(-2.1 * s, 0.02 * s);
      ctx.lineTo(-0.2 * s, -0.05 * s);
      ctx.closePath();
      ctx.fill();
    }

    // Crisp aviation anti-collision red beacon & white tail strobe (same realism as player aircraft!)
    const strobeOn = (world.simTime + t.id * 0.37) % 1.45 < 0.10;
    const beaconOn = (world.simTime + t.id * 0.61) % 1.2 < 0.22;
    if (beaconOn && t.aircraftType !== 'noctis-b2') {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.88)';
      ctx.beginPath();
      ctx.arc(0.4 * s, -1.0 * s, 1.35, 0, Math.PI * 2);
      ctx.fill();
    }
    if (strobeOn) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-6.6 * s, -0.1 * s, 1.55, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}

/**
 * Renders foreground stratified atmospheric immersion:
 * - Seamless full-width mid-altitude cloud-stratum mist (`inCloudFactor`, ZERO circular/oval blobs!)
 * - Soft surface fog haze when low in fog
 * - Close-up rain/snow streaks strictly gated by `precipIntensity` (zero above `cloudBaseM`!)
 */
export function drawInfinityWeatherOverlay(
  ctx: CanvasRenderingContext2D,
  world: FlightWorld,
  inf: InfinityState,
  width: number,
  height: number
): void {
  const { atmosphere, clock } = inf;

  // 1. Mid-altitude cloud immersion veil (pure seamless horizontal strata, ZERO round/oval artifacts!)
  if (atmosphere.inCloudFactor > 0.03) {
    const ic = clamp(atmosphere.inCloudFactor, 0, 1);
    const cloudVeilRgb = lerpRgb([34, 52, 78], [234, 242, 250], clock.daylight);
    const skySpan = Math.max(80, height - 68);
    ctx.save();

    // Base uniform soft IMC atmospheric haze
    ctx.fillStyle = rgbCss(cloudVeilRgb, clamp(ic * 0.42, 0, 0.48));
    ctx.fillRect(0, 38, width, skySpan);

    // 3 seamless full-width feathered mist strata drifting gently vertically & breathing in opacity
    for (let b = 0; b < 3; b += 1) {
      const bandCenterY =
        38 +
        skySpan * (0.24 + b * 0.26) +
        Math.sin(world.simTime * (0.45 + b * 0.15) + b * 2.1) * 18;
      const bandHalfH = skySpan * (0.18 + b * 0.04);
      const pulse = 0.72 + 0.28 * Math.sin(world.simTime * (0.85 + b * 0.25) + b * 1.7);
      const bandAlpha = clamp(ic * 0.24 * pulse, 0, 0.26);

      const bandGrad = ctx.createLinearGradient(0, bandCenterY - bandHalfH, 0, bandCenterY + bandHalfH);
      bandGrad.addColorStop(0, rgbCss(cloudVeilRgb, 0));
      bandGrad.addColorStop(0.5, rgbCss(cloudVeilRgb, bandAlpha));
      bandGrad.addColorStop(1, rgbCss(cloudVeilRgb, 0));
      ctx.fillStyle = bandGrad;
      ctx.fillRect(0, Math.max(38, bandCenterY - bandHalfH), width, bandHalfH * 2);
    }
    ctx.restore();
  }

  // 2. General low-visibility fog / mist haze (smooth vertical gradient, zero shapes)
  const fogFactor = clamp(
    1 - (atmosphere.visibilityM - 450) / 5200 - atmosphere.inCloudFactor * 0.65,
    0,
    0.46
  );
  if (fogFactor > 0.03) {
    const fogRgb = lerpRgb([30, 48, 72], [218, 232, 244], clock.daylight);
    ctx.save();
    const fGrad = ctx.createLinearGradient(0, 38, 0, height - 30);
    fGrad.addColorStop(0, rgbCss(fogRgb, fogFactor * 0.55));
    fGrad.addColorStop(0.65, rgbCss(fogRgb, fogFactor * 0.88));
    fGrad.addColorStop(1, rgbCss(fogRgb, fogFactor));
    ctx.fillStyle = fGrad;
    ctx.fillRect(0, 38, width, height - 68);
    ctx.restore();
  }

  // 3. Close-up rain/snow streaks strictly when physically inside precipitation below cloudBaseM
  if (atmosphere.precipType !== 'none' && atmosphere.precipIntensity > 0.04) {
    const intensity = clamp(atmosphere.precipIntensity, 0, 1);
    const count = Math.round(16 + intensity * 48);
    const windSlant = clamp(-world.aircraft.vx * 0.25 + atmosphere.wx * 0.8, -28, 12);

    ctx.save();
    if (atmosphere.precipType === 'rain') {
      ctx.strokeStyle =
        clock.daylight > 0.4 ? 'rgba(224, 242, 254, 0.40)' : 'rgba(186, 230, 253, 0.34)';
      ctx.lineWidth = 1.0;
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
