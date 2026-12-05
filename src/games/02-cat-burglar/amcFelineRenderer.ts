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
  const pawColor = isNear ? coat.cream : coat.farPaw;
  const stripeColor = isNear ? coat.stripe : '#7C2D12';
  const outline = isNear ? 'rgba(41, 21, 12, 0.72)' : 'rgba(24, 12, 8, 0.45)';

  const s = limb.socketWorld;
  const m = limb.midJointWorld;
  const d = limb.distalJointWorld;
  const p = limb.pawWorld;
  const ankle: Vec2 = { x: p.x, y: p.y - 1.0 };

  const chain: Vec2[] = [s, m, d, ankle];
  const radii: number[] =
    limb.kind === 'hind'
      ? [4.6, 2.95, 2.05, 1.55]
      : [3.65, 2.45, 1.85, 1.48];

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
    ctx.beginPath();
    ctx.moveTo(outerOpenStroke[0].x, outerOpenStroke[0].y);
    for (let i = 1; i < outerOpenStroke.length; i += 1) {
      ctx.lineTo(outerOpenStroke[i].x, outerOpenStroke[i].y);
    }
    ctx.stroke();
  } else {
    traceClosedPolygon(ctx, loop);
    ctx.stroke();
  }

  const pawAngle =
    limb.state === 'air'
      ? Math.max(
          -0.5,
          Math.min(0.5, Math.atan2(p.y - d.y, (p.x - d.x) * pose.facing) * 0.4 * pose.facing)
        )
      : 0;
  ctx.fillStyle = pawColor;
  ctx.beginPath();
  ctx.ellipse(p.x + pose.facing * 1.15, p.y - 0.75, 2.85, 1.7, pawAngle, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = outline;
  ctx.lineWidth = 0.75;
  ctx.stroke();

  if (isNear) {
    ctx.strokeStyle = 'rgba(124, 45, 18, 0.42)';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(p.x + pose.facing * 2.15, p.y - 0.25);
    ctx.lineTo(p.x + pose.facing * 2.9, p.y - 0.9);
    ctx.stroke();
  }
}

function drawArticulatedTail(ctx: CanvasRenderingContext2D, pose: FelineSkeletonPose): void {
  const nodes = pose.tail;
  if (nodes.length < 2) return;
  const coat = pose.bodyPlan.coat;
  const baseWidth = pose.bodyPlan.tailThickness;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const traceSmoothTail = (): void => {
    ctx.beginPath();
    ctx.moveTo(nodes[0].x, nodes[0].y);
    for (let i = 1; i < nodes.length - 1; i += 1) {
      const mx = (nodes[i].x + nodes[i + 1].x) * 0.5;
      const my = (nodes[i].y + nodes[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(nodes[i].x, nodes[i].y, mx, my);
    }
    const last = nodes[nodes.length - 1];
    ctx.lineTo(last.x, last.y);
  };

  traceSmoothTail();
  ctx.strokeStyle = coat.ink;
  ctx.lineWidth = baseWidth + 1.5;
  ctx.stroke();

  traceSmoothTail();
  ctx.strokeStyle = coat.dark;
  ctx.lineWidth = baseWidth;
  ctx.stroke();

  traceSmoothTail();
  ctx.strokeStyle = coat.base;
  ctx.lineWidth = baseWidth * 0.62;
  ctx.stroke();

  ctx.fillStyle = coat.stripe;
  for (let i = 1; i < nodes.length - 1; i += 1) {
    const prev = nodes[i - 1];
    const curr = nodes[i];
    const ang = Math.atan2(curr.y - prev.y, curr.x - prev.x) + Math.PI * 0.5;
    ctx.beginPath();
    ctx.ellipse(curr.x, curr.y, 1.55, 0.95, ang, 0, Math.PI * 2);
    ctx.fill();
  }

  const tip = nodes[nodes.length - 1];
  ctx.fillStyle = coat.cream;
  ctx.beginPath();
  ctx.arc(tip.x, tip.y, 1.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawProceduralTorso(ctx: CanvasRenderingContext2D, pose: FelineSkeletonPose): void {
  const coat = pose.bodyPlan.coat;
  const silhouette = pose.bodySilhouette;
  if (silhouette.length < 3) return;

  const torsoGrad = ctx.createLinearGradient(
    pose.midSpine.x,
    pose.midSpine.y - 7.5,
    pose.midSpine.x,
    pose.midSpine.y + 8.5
  );
  torsoGrad.addColorStop(0, coat.base);
  torsoGrad.addColorStop(0.58, coat.mid);
  torsoGrad.addColorStop(1, coat.dark);

  traceClosedPolygon(ctx, silhouette);
  ctx.fillStyle = torsoGrad;
  ctx.fill();

  ctx.save();
  traceClosedPolygon(ctx, silhouette);
  ctx.clip();

  ctx.fillStyle = coat.cream;
  ctx.globalAlpha = 0.88;
  ctx.beginPath();
  ctx.ellipse(
    pose.shoulders.x + pose.facing * 3.8,
    pose.shoulders.y + 2.5,
    4.1,
    3.5,
    pose.facing * 0.18,
    0,
    Math.PI * 2
  );
  ctx.fill();

  const cosP = Math.cos(pose.lungePitch);
  const sinP = Math.sin(pose.lungePitch);
  const dorsalX = -pose.facing * sinP;
  const dorsalY = -cosP;

  ctx.globalAlpha = 0.44;
  ctx.beginPath();
  ctx.ellipse(
    pose.midSpine.x - dorsalX * 5.2,
    pose.midSpine.y - dorsalY * 5.2,
    8.8,
    3.1,
    -pose.facing * pose.lungePitch,
    0,
    Math.PI * 2
  );
  ctx.fill();

  ctx.globalAlpha = 0.72;
  ctx.strokeStyle = coat.stripe;
  ctx.lineCap = 'round';
  const spineTargets = [pose.spineChain[1], pose.spineChain[2], pose.spineChain[3]];
  for (let i = 0; i < spineTargets.length; i += 1) {
    const seg = spineTargets[i];
    if (!seg) continue;
    const nx = -Math.sin(seg.angle);
    const ny = Math.cos(seg.angle);
    const upSign = ny > 0 ? -1 : 1;
    const ux = nx * upSign;
    const uy = ny * upSign;
    const topX = seg.x + ux * (seg.radius + 1.2);
    const topY = seg.y + uy * (seg.radius + 1.2);
    const midX = seg.x - pose.facing * 0.9 + ux * 0.4;
    const midY = seg.y + uy * 0.4;
    const botX = seg.x - pose.facing * 0.2 - ux * 2.1;
    const botY = seg.y - uy * 2.1;

    ctx.lineWidth = i === 1 ? 2.1 : 1.75;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo(midX, midY, botX, botY);
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  ctx.strokeStyle = coat.rimLight;
  ctx.lineWidth = 1.35;
  ctx.beginPath();
  ctx.moveTo(
    pose.pelvis.x - pose.facing * cosP * 2.8 + dorsalX * 4.1,
    pose.pelvis.y + sinP * 2.8 + dorsalY * 4.1
  );
  ctx.quadraticCurveTo(
    pose.midSpine.x + dorsalX * 5.6,
    pose.midSpine.y + dorsalY * 5.6,
    pose.shoulders.x + pose.facing * cosP * 3.4 + dorsalX * 4.2,
    pose.shoulders.y - sinP * 3.4 + dorsalY * 4.2
  );
  ctx.stroke();

  ctx.restore();

  traceClosedPolygon(ctx, silhouette);
  ctx.strokeStyle = 'rgba(41, 21, 12, 0.72)';
  ctx.lineWidth = 1.1;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function drawProceduralHead(
  ctx: CanvasRenderingContext2D,
  pose: FelineSkeletonPose,
  renderCtx: FelineRenderContext
): void {
  const coat = pose.bodyPlan.coat;
  const s = pose.shoulders;

  const nhx = pose.head.x - s.x;
  const nhy = pose.head.y - s.y;
  const nhLen = Math.hypot(nhx, nhy) || 1;
  const nux = nhx / nhLen;
  const nuy = nhy / nhLen;

  drawTaperedSegment(
    ctx,
    s.x + nux * 0.8,
    s.y + nuy * 0.8,
    pose.head.x - nux * 1.1,
    pose.head.y - nuy * 1.1,
    4.4,
    3.7,
    coat.mid
  );

  ctx.save();
  ctx.translate(pose.head.x, pose.head.y);
  ctx.rotate(pose.headPitch);
  ctx.scale(pose.facing, 1);

  const earFlatten = renderCtx.startled ? 1.8 : renderCtx.sneaking ? 1.1 : 0;
  const twitch = pose.earTwitch;

  const drawEarShape = (inner: Vec2, tip: Vec2, outer: Vec2, isFront: boolean): void => {
    const geom = buildFelineEarGeometry(inner, tip, outer, pose.bodyPlan.earRoundness);
    traceClosedPolygon(ctx, geom.boundary);
    ctx.fillStyle = isFront ? coat.mid : coat.dark;
    ctx.fill();
    ctx.strokeStyle = coat.ink;
    ctx.lineWidth = 0.95;
    ctx.lineJoin = 'round';
    ctx.stroke();

    if (isFront) {
      const base = { x: (inner.x + outer.x) * 0.5, y: (inner.y + outer.y) * 0.5 };
      const pinkInner = { x: inner.x * 0.65 + base.x * 0.35, y: inner.y * 0.65 + base.y * 0.35 };
      const pinkOuter = { x: outer.x * 0.65 + base.x * 0.35, y: outer.y * 0.65 + base.y * 0.35 };
      const pinkTip = { x: geom.apex.x * 0.76 + base.x * 0.24, y: geom.apex.y * 0.76 + base.y * 0.24 };
      ctx.fillStyle = coat.innerEar;
      ctx.beginPath();
      ctx.moveTo(pinkInner.x, pinkInner.y);
      ctx.quadraticCurveTo(pinkTip.x, pinkTip.y, pinkOuter.x, pinkOuter.y);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(41, 21, 12, 0.35)';
      ctx.lineWidth = 0.55;
      for (const [a, b] of geom.interiorStrokes) {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  };

  drawEarShape(
    { x: 0.6, y: -4.6 },
    { x: 5.5 - earFlatten * 0.6, y: -12.1 + earFlatten - twitch * 0.3 },
    { x: 6.4, y: -3.6 },
    false
  );
  drawEarShape(
    { x: -5.1, y: -3.5 },
    { x: -6.9 - earFlatten * 0.9 - twitch * 0.5, y: -11.8 + earFlatten + twitch * 0.45 },
    { x: -0.2, y: -5.6 },
    true
  );

  const headGrad = ctx.createRadialGradient(-1.5, -2.2, 1.5, 0.4, 0, 9.2);
  headGrad.addColorStop(0, '#FDBA74');
  headGrad.addColorStop(0.55, coat.base);
  headGrad.addColorStop(1, coat.mid);

  ctx.beginPath();
  ctx.ellipse(0.4, 0, 8.3, 6.8, 0, 0, Math.PI * 2);
  ctx.fillStyle = headGrad;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0.4, 0, 8.3, 6.8, 0, 0, Math.PI * 2);
  ctx.clip();

  ctx.strokeStyle = coat.stripe;
  ctx.globalAlpha = 0.62;
  ctx.lineWidth = 1.25;
  ctx.lineCap = 'round';
  for (let i = -1; i <= 1; i += 1) {
    ctx.beginPath();
    ctx.moveTo(-1.2 + i * 2.0, -6.5);
    ctx.quadraticCurveTo(0.2 + i * 1.3, -4.4, 0.8 + i * 1.1, -3.1);
    ctx.stroke();
  }
  for (let c = 0; c < 2; c += 1) {
    ctx.beginPath();
    ctx.moveTo(-5.8, 0.4 + c * 1.9);
    ctx.quadraticCurveTo(-3.4, 0.9 + c * 1.7, -1.6, 1.2 + c * 1.6);
    ctx.stroke();
  }

  ctx.globalAlpha = 1;
  ctx.fillStyle = coat.cream;
  ctx.beginPath();
  ctx.ellipse(3.7, 2.2, 4.5, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = 'rgba(41, 21, 12, 0.68)';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.ellipse(0.4, 0, 8.3, 6.8, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = coat.nose;
  ctx.beginPath();
  ctx.moveTo(7.4, 0.2);
  ctx.lineTo(8.6, 1.0);
  ctx.lineTo(7.3, 1.9);
  ctx.lineTo(6.3, 1.0);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.62)';
  ctx.lineWidth = 0.85;
  const whiskerSway = pose.breathe * 1.1;
  ctx.beginPath();
  ctx.moveTo(5.6, 1.1);
  ctx.quadraticCurveTo(9.2, 0.4 + whiskerSway * 0.4, 12.8, 0.1 + whiskerSway);
  ctx.moveTo(5.6, 2.2);
  ctx.quadraticCurveTo(9.0, 2.5 + whiskerSway * 0.3, 12.5, 3.1 + whiskerSway * 0.8);
  ctx.stroke();

  if (renderCtx.carriedCount > 0) {
    ctx.fillStyle = '#93C5FD';
    ctx.beginPath();
    ctx.ellipse(10.3, 3.8, 5.6, 2.7, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#60A5FA';
    ctx.beginPath();
    ctx.moveTo(14.9, 4.8);
    ctx.lineTo(18.7, 2.2);
    ctx.lineTo(17.9, 7.2);
    ctx.closePath();
    ctx.fill();
  }

  ctx.globalAlpha = 1;
  if (renderCtx.blinking && !renderCtx.startled) {
    ctx.strokeStyle = coat.ink;
    ctx.lineWidth = 1.45;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(1.5, -1.3);
    ctx.quadraticCurveTo(3.4, -0.7, 5.4, -1.3);
    ctx.stroke();
  } else {
    const rx = 2.35;
    const ry = renderCtx.startled ? 2.85 : 2.15;
    ctx.fillStyle = renderCtx.startled ? coat.eyeAlert : coat.eyeIris;
    ctx.beginPath();
    for (let i = 0; i <= 16; i += 1) {
      const a = (i / 16) * Math.PI * 2;
      const ex = 3.4 + Math.cos(a) * rx;
      const ey = -1.55 + Math.sin(a) * ry * (a < Math.PI ? 0.9 : 1.08);
      if (i === 0) ctx.moveTo(ex, ey);
      else ctx.lineTo(ex, ey);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(41, 21, 12, 0.65)';
    ctx.lineWidth = 0.7;
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.ellipse(3.9, -1.55, renderCtx.startled ? 1.25 : 0.82, ry * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 245, 0.86)';
    ctx.beginPath();
    ctx.arc(3.0, -2.35, 0.65, 0, Math.PI * 2);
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

  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.beginPath();
  ctx.ellipse(
    pose.bodyCenter.x,
    renderCtx.groundY + 1,
    renderCtx.crouching ? 18.5 : 16,
    3.6,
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
