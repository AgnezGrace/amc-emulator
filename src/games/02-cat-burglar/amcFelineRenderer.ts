import {
  LIMB_ORDER,
  buildFelineEarGeometry,
  smoothClosedChaikin,
  type FelineSkeletonPose,
  type LimbId,
  type LimbRuntime,
  type Vec2,
} from './amcFelineEngine';

export type FelineRenderContext = {
  groundY: number;
  isHidden: boolean;
  sneaking: boolean;
  crouching: boolean;
  startled: boolean;
  blinking: boolean;
  invulnFlash: boolean;
  carriedCount: number;
};

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function traceClosedPolygon(ctx: CanvasRenderingContext2D, points: readonly Vec2[]): void {
  if (points.length < 3) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i += 1) {
    ctx.lineTo(points[i].x, points[i].y);
  }
  ctx.closePath();
}

function drawTaperedSegment(
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  rStart: number,
  rEnd: number,
  fill: string,
  outline?: string
): void {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return;
  const nx = -dy / len;
  const ny = dx / len;
  const aLeft = Math.atan2(ny, nx);
  const aRight = Math.atan2(-ny, -nx);

  ctx.beginPath();
  ctx.moveTo(ax + nx * rStart, ay + ny * rStart);
  ctx.lineTo(bx + nx * rEnd, by + ny * rEnd);
  ctx.arc(bx, by, rEnd, aLeft, aRight, true);
  ctx.lineTo(ax - nx * rStart, ay - ny * rStart);
  ctx.arc(ax, ay, rStart, aRight, aLeft, true);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = 0.85;
    ctx.stroke();
  }
}

function normalizeVec(x: number, y: number, fallbackX: number, fallbackY: number): Vec2 {
  const len = Math.hypot(x, y);
  if (len < 1e-4) {
    return { x: fallbackX, y: fallbackY };
  }
  return { x: x / len, y: y / len };
}

function buildOrganicLimbSilhouette(
  points: readonly Vec2[],
  radii: readonly number[]
): { loop: Vec2[]; outerOpenStroke: Vec2[] } {
  const count = points.length;
  const tangents: Vec2[] = [];

  for (let i = 0; i < count; i += 1) {
    if (i === 0) {
      tangents.push(
        normalizeVec(points[1].x - points[0].x, points[1].y - points[0].y, 0, 1)
      );
    } else if (i === count - 1) {
      tangents.push(
        normalizeVec(
          points[i].x - points[i - 1].x,
          points[i].y - points[i - 1].y,
          0,
          1
        )
      );
    } else {
      const tIn = normalizeVec(
        points[i].x - points[i - 1].x,
        points[i].y - points[i - 1].y,
        0,
        1
      );
      const tOut = normalizeVec(
        points[i + 1].x - points[i].x,
        points[i + 1].y - points[i].y,
        0,
        1
      );
      tangents.push(normalizeVec(tIn.x + tOut.x, tIn.y + tOut.y, tIn.x, tIn.y));
    }
  }

  const leftSide: Vec2[] = [];
  const rightSide: Vec2[] = [];
  for (let i = 0; i < count; i += 1) {
    const t = tangents[i];
    const nx = -t.y;
    const ny = t.x;
    const r = radii[i];
    leftSide.push({ x: points[i].x + nx * r, y: points[i].y + ny * r });
    rightSide.push({ x: points[i].x - nx * r, y: points[i].y - ny * r });
  }

  const topCap: Vec2 = {
    x: points[0].x - tangents[0].x * (radii[0] * 0.62),
    y: points[0].y - tangents[0].y * (radii[0] * 0.62),
  };
  const botCap: Vec2 = {
    x: points[count - 1].x + tangents[count - 1].x * (radii[count - 1] * 0.38),
    y: points[count - 1].y + tangents[count - 1].y * (radii[count - 1] * 0.38),
  };

  const rawLoop: Vec2[] = [
    topCap,
    ...leftSide,
    botCap,
    ...rightSide.slice().reverse(),
  ];

  const loop = smoothClosedChaikin(rawLoop, 2);

  let openChain: Vec2[] = [...leftSide, botCap, ...rightSide.slice().reverse()];
  for (let iter = 0; iter < 2; iter += 1) {
    const next: Vec2[] = [openChain[0]];
    for (let i = 0; i < openChain.length - 1; i += 1) {
      const a = openChain[i];
      const b = openChain[i + 1];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(openChain[openChain.length - 1]);
    openChain = next;
  }

  return { loop, outerOpenStroke: openChain };
}

function drawArticulatedLimb(
  ctx: CanvasRenderingContext2D,
  limb: LimbRuntime,
  pose: FelineSkeletonPose,
  isNear: boolean
): void {
  const coat = pose.bodyPlan.coat;
  const upperColor = isNear ? coat.mid : coat.farUpper;
  const lowerColor = isNear ? coat.base : coat.farLower;
  const pawColor = isNear ? '#FDBA74' : coat.farPaw;
  const stripeColor = isNear ? coat.stripe : '#7C2D12';
  const outline = isNear ? 'rgba(41, 21, 12, 0.72)' : 'rgba(24, 12, 8, 0.45)';

  const s = limb.socketWorld;
  const m = limb.midJointWorld;
  const d = limb.distalJointWorld;
  const p = limb.pawWorld;
  const ankle: Vec2 = { x: p.x, y: p.y - 1.0 };

  const chain: Vec2[] = [s, m, d, ankle];
  // Hind: heavy haunch tapering to a slim hock. Fore: muscular shoulder/elbow, slender wrist.
  const radii: number[] =
    limb.kind === 'hind'
      ? [5.5, 3.0, 1.75, 1.45]
      : [4.1, 2.55, 1.8, 1.55];

  const { loop, outerOpenStroke } = buildOrganicLimbSilhouette(chain, radii);

  const grad = ctx.createLinearGradient(s.x, s.y, p.x, p.y);
  grad.addColorStop(0, upperColor);
  grad.addColorStop(0.55, lowerColor);
  grad.addColorStop(1, lowerColor);

  traceClosedPolygon(ctx, loop);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.save();
  traceClosedPolygon(ctx, loop);
  ctx.clip();

  ctx.strokeStyle = stripeColor;
  ctx.globalAlpha = isNear ? 0.68 : 0.48;
  ctx.lineCap = 'round';
  if (limb.kind === 'hind') {
    const t1x = (s.x + m.x) * 0.5;
    const t1y = (s.y + m.y) * 0.5;
    const ang1 = Math.atan2(m.y - s.y, m.x - s.x) + Math.PI * 0.5;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(t1x - Math.cos(ang1) * 4.5, t1y - Math.sin(ang1) * 4.5);
    ctx.lineTo(t1x + Math.cos(ang1) * 4.5, t1y + Math.sin(ang1) * 4.5);
    ctx.stroke();

    const t2x = (m.x + d.x) * 0.5;
    const t2y = (m.y + d.y) * 0.5;
    const ang2 = Math.atan2(d.y - m.y, d.x - m.x) + Math.PI * 0.5;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(t2x - Math.cos(ang2) * 3.2, t2y - Math.sin(ang2) * 3.2);
    ctx.lineTo(t2x + Math.cos(ang2) * 3.2, t2y + Math.sin(ang2) * 3.2);
    ctx.stroke();
  } else {
    const f1x = (s.x + m.x) * 0.55;
    const f1y = (s.y + m.y) * 0.55;
    const ang1 = Math.atan2(m.y - s.y, m.x - s.x) + Math.PI * 0.5;
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(f1x - Math.cos(ang1) * 3.5, f1y - Math.sin(ang1) * 3.5);
    ctx.lineTo(f1x + Math.cos(ang1) * 3.5, f1y + Math.sin(ang1) * 3.5);
    ctx.stroke();

    const f2x = (m.x + d.x) * 0.52;
    const f2y = (m.y + d.y) * 0.52;
    const ang2 = Math.atan2(d.y - m.y, d.x - m.x) + Math.PI * 0.5;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(f2x - Math.cos(ang2) * 2.8, f2y - Math.sin(ang2) * 2.8);
    ctx.lineTo(f2x + Math.cos(ang2) * 2.8, f2y + Math.sin(ang2) * 2.8);
    ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = outline;
  ctx.lineWidth = isNear ? 0.95 : 0.8;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (isNear) {
    // Skip the topmost vertices around the hip/shoulder socket so the upper limb
    // blends smoothly into the torso fur instead of drawing a seam across the body.
    const trim = Math.min(4, Math.floor((outerOpenStroke.length - 4) * 0.16));
    const startIdx = trim;
    const endIdx = outerOpenStroke.length - trim;
    if (endIdx > startIdx + 1) {
      ctx.beginPath();
      ctx.moveTo(outerOpenStroke[startIdx].x, outerOpenStroke[startIdx].y);
      for (let i = startIdx + 1; i < endIdx; i += 1) {
        ctx.lineTo(outerOpenStroke[i].x, outerOpenStroke[i].y);
      }
      ctx.stroke();
    }
  } else {
    traceClosedPolygon(ctx, loop);
    ctx.stroke();
  }

  const toeX = p.x - d.x;
  const toeY = p.y - d.y;
  const pawAngle =
    limb.state === 'stance'
      ? 0
      : Math.max(-0.7, Math.min(0.7, Math.atan2(toeY, Math.abs(toeX) + 1e-3) - Math.PI * 0.5)) *
        -pose.facing *
        0.6;
  ctx.fillStyle = pawColor;
  ctx.beginPath();
  ctx.ellipse(p.x + pose.facing * 0.9, p.y - 0.95, 2.35, 1.3, pawAngle, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 0.7;
  ctx.stroke();

  if (isNear) {
    // Toe separations.
    ctx.strokeStyle = 'rgba(124, 45, 18, 0.45)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(p.x + pose.facing * 1.5, p.y - 0.15);
    ctx.lineTo(p.x + pose.facing * 1.6, p.y - 0.95);
    ctx.moveTo(p.x + pose.facing * 2.6, p.y - 0.3);
    ctx.lineTo(p.x + pose.facing * 2.5, p.y - 1.0);
    ctx.stroke();
  }
}

function sampleSmoothTail(nodes: readonly Vec2[], samplesPerSeg: number): Vec2[] {
  // Catmull-Rom through the tail nodes for a supple, continuous curve.
  const pts: Vec2[] = [];
  const n = nodes.length;
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = nodes[Math.max(0, i - 1)];
    const p1 = nodes[i];
    const p2 = nodes[i + 1];
    const p3 = nodes[Math.min(n - 1, i + 2)];
    for (let k = 0; k < samplesPerSeg; k += 1) {
      const t = k / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      pts.push({
        x:
          0.5 *
          (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y:
          0.5 *
          (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
            (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  pts.push({ x: nodes[n - 1].x, y: nodes[n - 1].y });
  return pts;
}

function drawArticulatedTail(ctx: CanvasRenderingContext2D, pose: FelineSkeletonPose): void {
  const nodes = pose.tail;
  if (nodes.length < 2) return;
  const coat = pose.bodyPlan.coat;
  const baseR = pose.bodyPlan.tailThickness * 0.5;
  const tipR = baseR * 0.62;

  const spine = sampleSmoothTail(nodes, 4);
  // Extend past the last node so the tip closes in a soft rounded point.
  {
    const a = spine[spine.length - 2];
    const b = spine[spine.length - 1];
    const t = normalizeVec(b.x - a.x, b.y - a.y, -pose.facing, 0);
    spine.push({ x: b.x + t.x * tipR * 0.6, y: b.y + t.y * tipR * 0.6 });
    spine.push({ x: b.x + t.x * tipR * 1.0, y: b.y + t.y * tipR * 1.0 });
  }
  const count = spine.length;
  const left: Vec2[] = [];
  const right: Vec2[] = [];
  const radii: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const a = spine[Math.max(0, i - 1)];
    const b = spine[Math.min(count - 1, i + 1)];
    const t = normalizeVec(b.x - a.x, b.y - a.y, -pose.facing, 0);
    const u = i / (count - 1);
    // Thick root that blends into the rump, then an even taper to a rounded tip.
    let r = u < 0.12 ? baseR * (1.25 - u * 2.1) : baseR + (tipR - baseR) * ((u - 0.12) / 0.88);
    if (i === count - 2) r = tipR * 0.78;
    if (i === count - 1) r = tipR * 0.25;
    radii.push(r);
    left.push({ x: spine[i].x - t.y * r, y: spine[i].y + t.x * r });
    right.push({ x: spine[i].x + t.y * r, y: spine[i].y - t.x * r });
  }

  const traceTail = (): void => {
    ctx.beginPath();
    ctx.moveTo(left[0].x, left[0].y);
    for (let i = 1; i < count; i += 1) ctx.lineTo(left[i].x, left[i].y);
    for (let i = count - 1; i >= 0; i -= 1) ctx.lineTo(right[i].x, right[i].y);
    ctx.closePath();
  };

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  traceTail();
  ctx.fillStyle = coat.mid;
  ctx.fill();

  ctx.save();
  traceTail();
  ctx.clip();
  // Lighter upper half for volume.
  ctx.strokeStyle = coat.base;
  ctx.lineWidth = baseR * 0.9;
  ctx.beginPath();
  ctx.moveTo(spine[0].x, spine[0].y - baseR * 0.35);
  for (let i = 1; i < count; i += 1) ctx.lineTo(spine[i].x, spine[i].y - radii[i] * 0.35);
  ctx.stroke();

  // Tabby rings, getting closer together towards the tip, and a dark tip.
  ctx.strokeStyle = coat.stripe;
  ctx.globalAlpha = 0.85;
  const ringStops = [0.3, 0.45, 0.58, 0.69, 0.79, 0.88];
  for (const stop of ringStops) {
    const idx = Math.round(stop * (count - 1));
    const a = spine[Math.max(0, idx - 1)];
    const b = spine[Math.min(count - 1, idx + 1)];
    const t = normalizeVec(b.x - a.x, b.y - a.y, -pose.facing, 0);
    const r = radii[idx] + 1;
    ctx.lineWidth = 0.9 + radii[idx] * 0.35;
    ctx.beginPath();
    ctx.moveTo(spine[idx].x - t.y * r, spine[idx].y + t.x * r);
    ctx.lineTo(spine[idx].x + t.y * r, spine[idx].y - t.x * r);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = coat.stripe;
  const tipStart = Math.round(0.9 * (count - 1));
  for (let i = tipStart; i < count; i += 1) {
    ctx.beginPath();
    ctx.arc(spine[i].x, spine[i].y, radii[i] + 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  traceTail();
  ctx.strokeStyle = 'rgba(41, 21, 12, 0.72)';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.restore();
}

function drawProceduralTorso(ctx: CanvasRenderingContext2D, pose: FelineSkeletonPose): void {
  const coat = pose.bodyPlan.coat;
  const silhouette = pose.bodySilhouette;
  if (silhouette.length < 3) return;

  const cosP = Math.cos(pose.lungePitch);
  const sinP = Math.sin(pose.lungePitch);
  const dorsalX = -pose.facing * sinP;
  const dorsalY = -cosP;

  // Light from above: warm back, deeper flank, paler belly.
  const torsoGrad = ctx.createLinearGradient(
    pose.midSpine.x + dorsalX * 6,
    pose.midSpine.y + dorsalY * 6,
    pose.midSpine.x - dorsalX * 7,
    pose.midSpine.y - dorsalY * 7
  );
  torsoGrad.addColorStop(0, coat.mid);
  torsoGrad.addColorStop(0.32, coat.base);
  torsoGrad.addColorStop(0.78, coat.mid);
  torsoGrad.addColorStop(1, '#FDBA74');

  traceClosedPolygon(ctx, silhouette);
  ctx.fillStyle = torsoGrad;
  ctx.fill();

  ctx.save();
  traceClosedPolygon(ctx, silhouette);
  ctx.clip();

  // Pale chest / throat bib.
  ctx.fillStyle = coat.cream;
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  ctx.ellipse(
    pose.shoulders.x + pose.facing * 4.6,
    pose.shoulders.y + 3.4,
    3.0,
    3.6,
    pose.facing * 0.35,
    0,
    Math.PI * 2
  );
  ctx.fill();

  // Darker dorsal line along the spine, as on a real mackerel tabby.
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = coat.stripe;
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  const dorsalPts = pose.spineChain.slice(0, 5).map((seg) => ({
    x: seg.x + dorsalX * (seg.radius + 0.4),
    y: seg.y + dorsalY * (seg.radius + 0.4),
  }));
  ctx.moveTo(dorsalPts[0].x, dorsalPts[0].y);
  for (let i = 1; i < dorsalPts.length - 1; i += 1) {
    const mx = (dorsalPts[i].x + dorsalPts[i + 1].x) * 0.5;
    const my = (dorsalPts[i].y + dorsalPts[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(dorsalPts[i].x, dorsalPts[i].y, mx, my);
  }
  ctx.stroke();

  // Mackerel stripes: thin, slightly curved bands sweeping down and back from the spine.
  ctx.globalAlpha = 0.62;
  const torso = pose.spineChain.slice(0, 5);
  const stripeCount = 7;
  for (let i = 0; i < stripeCount; i += 1) {
    const u = 0.08 + (i / (stripeCount - 1)) * 0.8;
    const fi = u * (torso.length - 1);
    const i0 = Math.floor(fi);
    const i1 = Math.min(torso.length - 1, i0 + 1);
    const f = fi - i0;
    const cx = torso[i0].x + (torso[i1].x - torso[i0].x) * f;
    const cy = torso[i0].y + (torso[i1].y - torso[i0].y) * f;
    const rad = torso[i0].radius + (torso[i1].radius - torso[i0].radius) * f;
    const len = rad * (i < 2 || i > stripeCount - 2 ? 1.25 : 1.55);
    const topX = cx + dorsalX * (rad + 1);
    const topY = cy + dorsalY * (rad + 1);
    const endX = cx - dorsalX * (len - rad * 0.4) - pose.facing * 1.6;
    const endY = cy - dorsalY * (len - rad * 0.4);
    ctx.lineWidth = i % 2 === 0 ? 1.35 : 1.0;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo(cx - pose.facing * 0.2, cy, endX, endY);
    ctx.stroke();
  }

  // Soft rim light along the back.
  ctx.globalAlpha = 1;
  ctx.strokeStyle = coat.rimLight;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(dorsalPts[0].x - dorsalX * 0.9, dorsalPts[0].y - dorsalY * 0.9);
  ctx.quadraticCurveTo(
    dorsalPts[2].x - dorsalX * 0.9,
    dorsalPts[2].y - dorsalY * 0.9,
    dorsalPts[4].x - dorsalX * 0.9,
    dorsalPts[4].y - dorsalY * 0.9
  );
  ctx.stroke();

  ctx.restore();

  traceClosedPolygon(ctx, silhouette);
  ctx.strokeStyle = 'rgba(41, 21, 12, 0.72)';
  ctx.lineWidth = 1.0;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

/**
 * Thick, muscular neck that grows out of the chest and disappears under the
 * back of the skull — no visible seam with the torso.
 */
function drawNeck(ctx: CanvasRenderingContext2D, pose: FelineSkeletonPose): void {
  const coat = pose.bodyPlan.coat;
  const root = pose.spineChain[3] ?? pose.shoulders;
  const s = pose.shoulders;
  const h = pose.head;
  const dir = normalizeVec(h.x - root.x, h.y - root.y, pose.facing, -0.5);
  let nx = -dir.y;
  let ny = dir.x;
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const rootR = pose.bodyPlan.torsoRadii.shoulders * 0.95;
  const headR = pose.bodyPlan.torsoRadii.neck;
  const midX = (s.x + h.x) * 0.5;
  const midY = (s.y + h.y) * 0.5;

  const topA = { x: root.x + nx * rootR * 0.9, y: root.y + ny * rootR * 0.9 };
  const topB = { x: h.x + nx * headR - dir.x * 1.5, y: h.y + ny * headR - dir.y * 1.5 };
  const botA = { x: s.x - nx * rootR * 0.6 + dir.x * 1.5, y: s.y - ny * rootR * 0.6 + dir.y * 1.5 };
  const botB = { x: h.x - nx * headR * 0.9, y: h.y - ny * headR * 0.9 };

  ctx.beginPath();
  ctx.moveTo(topA.x, topA.y);
  ctx.quadraticCurveTo(midX + nx * (headR + 1.2), midY + ny * (headR + 1.2), topB.x, topB.y);
  ctx.lineTo(botB.x, botB.y);
  ctx.quadraticCurveTo(
    midX - nx * (headR + 0.6) + dir.x * 1.2,
    midY - ny * (headR + 0.6) + dir.y * 1.2,
    botA.x,
    botA.y
  );
  ctx.closePath();
  const grad = ctx.createLinearGradient(
    midX + nx * headR,
    midY + ny * headR,
    midX - nx * headR,
    midY - ny * headR
  );
  grad.addColorStop(0, coat.mid);
  grad.addColorStop(0.4, coat.base);
  grad.addColorStop(1, coat.cream);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = 'rgba(41, 21, 12, 0.72)';
  ctx.lineWidth = 1.0;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(topA.x + dir.x * 1.2, topA.y + dir.y * 1.2);
  ctx.quadraticCurveTo(midX + nx * (headR + 1.2), midY + ny * (headR + 1.2), topB.x, topB.y);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(botB.x, botB.y);
  ctx.quadraticCurveTo(
    midX - nx * (headR + 0.6) + dir.x * 1.2,
    midY - ny * (headR + 0.6) + dir.y * 1.2,
    botA.x,
    botA.y
  );
  ctx.stroke();
}

function drawProceduralHead(
  ctx: CanvasRenderingContext2D,
  pose: FelineSkeletonPose,
  renderCtx: FelineRenderContext
): void {
  const coat = pose.bodyPlan.coat;
  const ink = 'rgba(41, 21, 12, 0.78)';

  ctx.save();
  ctx.translate(pose.head.x, pose.head.y);
  ctx.rotate(pose.headPitch * pose.facing);
  ctx.scale(pose.facing, 1);

  // Ears flatten and rotate back when alarmed or stalking.
  const earFlatten = renderCtx.startled ? 2.2 : renderCtx.sneaking ? 1.0 : 0;
  const twitch = pose.earTwitch;
  const earScale = pose.bodyPlan.earSize / 5.2;

  const drawEarShape = (inner: Vec2, tip: Vec2, outer: Vec2, isFront: boolean): void => {
    const geom = buildFelineEarGeometry(inner, tip, outer, pose.bodyPlan.earRoundness);
    traceClosedPolygon(ctx, geom.boundary);
    ctx.fillStyle = isFront ? coat.mid : coat.dark;
    ctx.fill();
    ctx.strokeStyle = coat.ink;
    ctx.lineWidth = 0.8;
    ctx.lineJoin = 'round';
    ctx.stroke();

    if (isFront) {
      const base = { x: (inner.x + outer.x) * 0.5, y: (inner.y + outer.y) * 0.5 };
      const pinkInner = { x: inner.x * 0.55 + base.x * 0.45, y: inner.y * 0.55 + base.y * 0.45 };
      const pinkOuter = { x: outer.x * 0.7 + base.x * 0.3, y: outer.y * 0.7 + base.y * 0.3 };
      const pinkTip = { x: geom.apex.x * 0.72 + base.x * 0.28, y: geom.apex.y * 0.72 + base.y * 0.28 };
      ctx.fillStyle = coat.innerEar;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.moveTo(pinkInner.x, pinkInner.y);
      ctx.quadraticCurveTo(pinkTip.x, pinkTip.y, pinkOuter.x, pinkOuter.y);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.7)';
      ctx.lineWidth = 0.45;
      for (const [a, b] of geom.interiorStrokes) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  };

  // Far ear (partly hidden behind the skull).
  drawEarShape(
    { x: 0.2, y: -3.6 },
    {
      x: 1.6 - earFlatten * 1.1,
      y: -3.6 - 5.2 * earScale + earFlatten * 1.3 - twitch * 0.25,
    },
    { x: 3.4, y: -3.0 },
    false
  );

  // Skull built from overlapping masses (cranium, cheek, muzzle, chin).
  // Stroke them all first, then fill, so only the outer silhouette is outlined.
  const masses: [number, number, number, number, number][] = [
    [0, -0.4, 4.9, 4.3, 0],
    [0.9, 1.2, 4.4, 3.4, 0.1],
    [4.3, 0.9, 2.5, 2.1, 0.05],
    [3.6, 2.6, 1.9, 1.15, 0.15],
  ];
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.8;
  for (const [x, y, rx, ry, rot] of masses) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    ctx.stroke();
  }
  const headGrad = ctx.createRadialGradient(-0.8, -2.4, 0.8, 0.8, 0.4, 6.6);
  headGrad.addColorStop(0, '#FDBA74');
  headGrad.addColorStop(0.5, coat.base);
  headGrad.addColorStop(1, coat.mid);
  ctx.fillStyle = headGrad;
  for (const [x, y, rx, ry, rot] of masses) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.beginPath();
  for (const [x, y, rx, ry, rot] of masses) {
    ctx.moveTo(x + rx, y);
    ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  }
  ctx.clip();

  // Cream muzzle, chin and lower cheek.
  ctx.fillStyle = coat.cream;
  ctx.beginPath();
  ctx.ellipse(4.0, 1.9, 2.6, 1.9, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(1.6, 3.4, 3.4, 1.5, 0.05, 0, Math.PI * 2);
  ctx.fill();

  // Tabby "M" on the forehead and cheek stripes.
  ctx.strokeStyle = coat.stripe;
  ctx.globalAlpha = 0.7;
  ctx.lineWidth = 0.8;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.moveTo(-1.6 + i * 1.3, -4.6);
    ctx.quadraticCurveTo(-0.6 + i * 1.1, -3.2, 0.1 + i * 1.0, -2.4);
    ctx.stroke();
  }
  for (let c = 0; c < 2; c += 1) {
    ctx.beginPath();
    ctx.moveTo(-3.8, 0.2 + c * 1.4);
    ctx.quadraticCurveTo(-2.2, 0.5 + c * 1.3, -0.6, 0.7 + c * 1.2);
    ctx.stroke();
  }
  // Line running back from the outer corner of the eye.
  ctx.beginPath();
  ctx.moveTo(1.2, -0.7);
  ctx.quadraticCurveTo(0.0, -0.4, -1.4, -0.9);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.restore();

  // Near ear, set high and slightly back on the skull, opening forward.
  drawEarShape(
    { x: -3.4, y: -2.6 },
    {
      x: -2.4 - earFlatten * 1.6 - twitch * 0.4,
      y: -2.8 - 5.6 * earScale + earFlatten * 1.6 + twitch * 0.35,
    },
    { x: 0.6, y: -4.1 },
    true
  );

  // Nose leather at the front of the muzzle, plus mouth line.
  ctx.fillStyle = coat.nose;
  ctx.beginPath();
  ctx.moveTo(6.2, -0.1);
  ctx.lineTo(6.9, 0.35);
  ctx.lineTo(6.5, 1.15);
  ctx.lineTo(5.7, 0.55);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 0.55;
  ctx.beginPath();
  ctx.moveTo(6.4, 1.15);
  ctx.lineTo(6.2, 2.0);
  ctx.quadraticCurveTo(5.3, 2.6, 4.4, 2.3);
  ctx.stroke();

  if (renderCtx.carriedCount > 0) {
    ctx.fillStyle = '#93C5FD';
    ctx.beginPath();
    ctx.ellipse(7.6, 2.9, 4.4, 2.0, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#60A5FA';
    ctx.beginPath();
    ctx.moveTo(11.2, 3.9);
    ctx.lineTo(14.1, 1.8);
    ctx.lineTo(13.6, 5.9);
    ctx.closePath();
    ctx.fill();
  }

  // Whiskers fan out from the muzzle pad.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
  ctx.lineWidth = 0.45;
  const whiskerSway = pose.breathe * 0.8;
  ctx.beginPath();
  ctx.moveTo(4.8, 1.3);
  ctx.quadraticCurveTo(7.8, 0.4 + whiskerSway * 0.3, 10.6, 0.0 + whiskerSway);
  ctx.moveTo(4.8, 1.8);
  ctx.quadraticCurveTo(7.9, 1.8 + whiskerSway * 0.3, 10.8, 2.0 + whiskerSway * 0.7);
  ctx.moveTo(4.6, 2.3);
  ctx.quadraticCurveTo(7.4, 3.0 + whiskerSway * 0.3, 10.0, 3.9 + whiskerSway * 0.6);
  ctx.stroke();

  // Almond-shaped eye; pupils are dilated in the dark room and blow wide when startled.
  const eyeX = 2.6;
  const eyeY = -1.0;
  if (renderCtx.blinking && !renderCtx.startled) {
    ctx.strokeStyle = coat.ink;
    ctx.lineWidth = 0.9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(eyeX - 1.5, eyeY + 0.1);
    ctx.quadraticCurveTo(eyeX, eyeY + 0.7, eyeX + 1.5, eyeY - 0.1);
    ctx.stroke();
  } else {
    const rx = 1.55;
    const ry = renderCtx.startled ? 1.45 : 1.15;
    ctx.beginPath();
    ctx.moveTo(eyeX - rx, eyeY + 0.15);
    ctx.quadraticCurveTo(eyeX - 0.2, eyeY - ry * 1.5, eyeX + rx, eyeY - 0.25);
    ctx.quadraticCurveTo(eyeX + 0.1, eyeY + ry * 1.3, eyeX - rx, eyeY + 0.15);
    ctx.closePath();
    ctx.fillStyle = renderCtx.startled ? coat.eyeAlert : coat.eyeIris;
    ctx.fill();
    ctx.strokeStyle = coat.ink;
    ctx.lineWidth = 0.6;
    ctx.stroke();

    ctx.save();
    ctx.clip();
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.ellipse(eyeX + 0.45, eyeY - 0.05, renderCtx.startled ? 0.95 : 0.55, ry * 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = 'rgba(255, 255, 245, 0.9)';
    ctx.beginPath();
    ctx.arc(eyeX + 0.85, eyeY - 0.55, 0.32, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export function drawAmcFeline(
  ctx: CanvasRenderingContext2D,
  pose: FelineSkeletonPose,
  renderCtx: FelineRenderContext
): void {
  if (renderCtx.invulnFlash) return;

  ctx.save();

  const airGap = Math.max(0, renderCtx.groundY - (pose.bodyCenter.y + 16));
  const shadowScale = Math.max(0.42, 1 - airGap * 0.0055);
  const shadowAlpha = Math.max(0.1, 0.36 * shadowScale);

  ctx.fillStyle = `rgba(0, 0, 0, ${shadowAlpha.toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(
    pose.bodyCenter.x,
    renderCtx.groundY + 1,
    (renderCtx.crouching ? 19.5 : 17.5) * shadowScale,
    3.2 * shadowScale,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();

  if (renderCtx.isHidden) {
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(pose.bodyCenter.x, pose.bodyCenter.y + 4, 21.5, 13.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (renderCtx.sneaking) {
    ctx.strokeStyle = 'rgba(147, 197, 253, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.ellipse(pose.bodyCenter.x, renderCtx.groundY, 19.5, 4.6, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (renderCtx.isHidden) {
    ctx.globalAlpha = 0.42;
  }

  drawArticulatedTail(ctx, pose);

  const farLimbs: readonly LimbId[] = pose.facing === 1 ? ['lh', 'lf'] : ['rh', 'rf'];
  const nearLimbs: readonly LimbId[] = pose.facing === 1 ? ['rh', 'rf'] : ['lh', 'lf'];

  for (const id of farLimbs) {
    drawArticulatedLimb(ctx, pose.limbs[id], pose, false);
  }

  drawProceduralTorso(ctx, pose);
  drawNeck(ctx, pose);

  for (const id of nearLimbs) {
    drawArticulatedLimb(ctx, pose.limbs[id], pose, true);
  }

  drawProceduralHead(ctx, pose, renderCtx);

  ctx.restore();
}

export function drawAmcFelineSkeletonDebugWorld(
  ctx: CanvasRenderingContext2D,
  pose: FelineSkeletonPose
): void {
  ctx.save();

  if (pose.bodySilhouette.length >= 3) {
    traceClosedPolygon(ctx, pose.bodySilhouette);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.42)';
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 2]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.strokeStyle = 'rgba(125, 211, 252, 0.28)';
  ctx.lineWidth = 0.85;
  for (let i = 0; i < Math.min(5, pose.spineChain.length); i += 1) {
    const seg = pose.spineChain[i];
    ctx.beginPath();
    ctx.arc(seg.x, seg.y, seg.radius, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i < pose.spineChain.length; i += 1) {
    const seg = pose.spineChain[i];
    if (i === 0) ctx.moveTo(seg.x, seg.y);
    else ctx.lineTo(seg.x, seg.y);
  }
  ctx.stroke();

  if (pose.tail.length > 1) {
    ctx.strokeStyle = '#C084FC';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(pose.tail[0].x, pose.tail[0].y);
    for (let i = 1; i < pose.tail.length; i += 1) {
      ctx.lineTo(pose.tail[i].x, pose.tail[i].y);
    }
    ctx.stroke();
    ctx.fillStyle = '#E9D5FF';
    for (const tn of pose.tail) {
      ctx.beginPath();
      ctx.arc(tn.x, tn.y, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  for (const id of LIMB_ORDER) {
    const limb = pose.limbs[id];
    const isNear =
      (pose.facing === 1 && limb.side === 'right') ||
      (pose.facing === -1 && limb.side === 'left');

    if (limb.state === 'swing') {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([2.5, 2.5]);
      ctx.beginPath();
      ctx.moveTo(limb.swingStart.x, limb.swingStart.y);
      ctx.quadraticCurveTo(
        (limb.swingStart.x + limb.swingTarget.x) * 0.5,
        Math.min(limb.swingStart.y, limb.swingTarget.y) - 10,
        limb.swingTarget.x,
        limb.swingTarget.y
      );
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.strokeStyle = isNear ? '#FDE047' : 'rgba(148, 163, 184, 0.85)';
    ctx.lineWidth = isNear ? 1.75 : 1.2;
    ctx.beginPath();
    ctx.moveTo(limb.socketWorld.x, limb.socketWorld.y);
    ctx.lineTo(limb.midJointWorld.x, limb.midJointWorld.y);
    ctx.lineTo(limb.distalJointWorld.x, limb.distalJointWorld.y);
    ctx.lineTo(limb.pawWorld.x, limb.pawWorld.y);
    ctx.stroke();

    for (const jt of [limb.socketWorld, limb.midJointWorld, limb.distalJointWorld]) {
      ctx.fillStyle = '#0F172A';
      ctx.strokeStyle = isNear ? '#FDE047' : '#CBD5E1';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(jt.x, jt.y, 2.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    const p = limb.pawWorld;
    if (limb.state === 'stance') {
      ctx.fillStyle = '#10B981';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#6EE7B7';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(p.x - 4.5, p.y + 1.4);
      ctx.lineTo(p.x + 4.5, p.y + 1.4);
      ctx.stroke();
    } else if (limb.state === 'swing') {
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.7, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  for (const sp of pose.spineChain) {
    ctx.fillStyle = '#38BDF8';
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(sp.x, sp.y, sp.id === 'head' ? 2.4 : 1.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.restore();
}

export function drawAmcFelineSkeletonDebugHud(
  ctx: CanvasRenderingContext2D,
  pose: FelineSkeletonPose
): void {
  ctx.save();
  const x = 10;
  const y = 10;
  const w = 212;
  const h = 46;

  ctx.fillStyle = 'rgba(15, 23, 42, 0.86)';
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
  ctx.lineWidth = 1.2;
  drawRoundedRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#7DD3FC';
  ctx.font = '700 8.5px "IBM Plex Mono", monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    `AMC FELINE · ${Math.round(pose.stanceRatio * 100)}% STANCE · φ${pose.masterPhase.toFixed(2)}`,
    x + 9,
    y + 13
  );

  const labels: readonly { id: LimbId; tag: string }[] = [
    { id: 'rh', tag: 'RH' },
    { id: 'rf', tag: 'RF' },
    { id: 'lh', tag: 'LH' },
    { id: 'lf', tag: 'LF' },
  ];

  for (let i = 0; i < labels.length; i += 1) {
    const item = labels[i];
    const limb = pose.limbs[item.id];
    const bx = x + 9 + i * 49;
    const by = y + 24;
    const planted = limb.state === 'stance';
    const swing = limb.state === 'swing';

    ctx.fillStyle = planted
      ? 'rgba(16, 185, 129, 0.25)'
      : swing
        ? 'rgba(245, 158, 11, 0.25)'
        : 'rgba(56, 189, 248, 0.22)';
    ctx.strokeStyle = planted ? '#10B981' : swing ? '#F59E0B' : '#38BDF8';
    ctx.lineWidth = 1;
    drawRoundedRect(ctx, bx, by, 44, 14, 5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = planted ? '#6EE7B7' : swing ? '#FDE68A' : '#BAE6FD';
    ctx.font = '700 8.5px "IBM Plex Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${item.tag} ${planted ? '●' : swing ? '○' : '△'}`, bx + 22, by + 7.5);
  }

  ctx.restore();
}
