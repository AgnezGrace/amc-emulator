import { getFlashlightCone, projectFlashlightRay } from './engine';
import type { FelineSkeletonPose } from './amcFelineEngine';
import {
  drawAmcFeline,
  drawAmcFelineSkeletonDebugHud,
  drawAmcFelineSkeletonDebugWorld,
} from './amcFelineRenderer';
import type {
  BreakableItem,
  CatBurglarWorld,
  FoodItem,
  NightRoomTheme,
  RoomPlatform,
  RoomWindow,
} from './types';

type ThemePalette = {
  wallTop: string;
  wallBottom: string;
  damask: string;
  woodDark: string;
  woodMid: string;
  woodLight: string;
  curtainDark: string;
  curtainMid: string;
  curtainLight: string;
  floorTop: string;
  floorBottom: string;
};

const PALETTES: Record<NightRoomTheme, ThemePalette> = {
  parlor: {
    wallTop: '#242B49',
    wallBottom: '#181E36',
    damask: 'rgba(139, 158, 214, 0.11)',
    woodDark: '#231510',
    woodMid: '#4A2B1D',
    woodLight: '#72442D',
    curtainDark: '#471B30',
    curtainMid: '#762C4A',
    curtainLight: '#9F4568',
    floorTop: '#2A1D18',
    floorBottom: '#17100D',
  },
  pantry: {
    wallTop: '#1E3342',
    wallBottom: '#14232F',
    damask: 'rgba(125, 198, 214, 0.11)',
    woodDark: '#241711',
    woodMid: '#4D3020',
    woodLight: '#764B32',
    curtainDark: '#3A1E3D',
    curtainMid: '#643269',
    curtainLight: '#8B4D91',
    floorTop: '#281F19',
    floorBottom: '#15100D',
  },
  study: {
    wallTop: '#292244',
    wallBottom: '#1A1630',
    damask: 'rgba(167, 139, 250, 0.10)',
    woodDark: '#1F130E',
    woodMid: '#442519',
    woodLight: '#6A3B27',
    curtainDark: '#4C1B26',
    curtainMid: '#7E2B3E',
    curtainLight: '#A84258',
    floorTop: '#271B17',
    floorBottom: '#150E0C',
  },
  grand: {
    wallTop: '#1D294D',
    wallBottom: '#131C38',
    damask: 'rgba(147, 197, 253, 0.11)',
    woodDark: '#20130E',
    woodMid: '#4B2B1C',
    woodLight: '#7A4A2E',
    curtainDark: '#4E1A34',
    curtainMid: '#822B56',
    curtainLight: '#B0467A',
    floorTop: '#2B1E19',
    floorBottom: '#160F0D',
  },
};

const patternCache = new Map<NightRoomTheme, CanvasPattern | null>();

function getWallpaperPattern(
  ctx: CanvasRenderingContext2D,
  theme: NightRoomTheme
): CanvasPattern | null {
  if (patternCache.has(theme)) {
    return patternCache.get(theme) ?? null;
  }
  if (typeof document === 'undefined') {
    return null;
  }
  const tile = document.createElement('canvas');
  tile.width = 36;
  tile.height = 44;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  const pal = PALETTES[theme];
  tctx.strokeStyle = pal.damask;
  tctx.fillStyle = pal.damask;
  tctx.lineWidth = 1;

  tctx.beginPath();
  tctx.moveTo(18, 4);
  tctx.quadraticCurveTo(28, 12, 18, 22);
  tctx.quadraticCurveTo(8, 12, 18, 4);
  tctx.fill();

  tctx.beginPath();
  tctx.moveTo(0, 26);
  tctx.quadraticCurveTo(10, 34, 0, 44);
  tctx.moveTo(36, 26);
  tctx.quadraticCurveTo(26, 34, 36, 44);
  tctx.stroke();

  tctx.beginPath();
  tctx.arc(18, 32, 3, 0, Math.PI * 2);
  tctx.fill();

  const pat = ctx.createPattern(tile, 'repeat');
  patternCache.set(theme, pat);
  return pat;
}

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

function drawRoomBackdrop(
  ctx: CanvasRenderingContext2D,
  world: CatBurglarWorld,
  pal: ThemePalette
): void {
  const wallGrad = ctx.createLinearGradient(0, 0, 0, world.floorY);
  wallGrad.addColorStop(0, pal.wallTop);
  wallGrad.addColorStop(1, pal.wallBottom);
  ctx.fillStyle = wallGrad;
  ctx.fillRect(0, 0, world.worldWidth, world.floorY);

  const pat = getWallpaperPattern(ctx, world.theme);
  if (pat) {
    ctx.fillStyle = pat;
    ctx.fillRect(0, 18, world.worldWidth, world.floorY - 18);
  }

  for (let x = 0; x <= world.worldWidth; x += 170) {
    ctx.fillStyle = pal.woodDark;
    ctx.fillRect(x - 6, 16, 12, world.floorY - 16);
    ctx.fillStyle = pal.woodMid;
    ctx.fillRect(x - 4, 16, 8, world.floorY - 16);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(x - 2, 16, 2, world.floorY - 16);
  }

  ctx.fillStyle = pal.woodDark;
  ctx.fillRect(0, 0, world.worldWidth, 18);
  ctx.fillStyle = pal.woodMid;
  ctx.fillRect(0, 4, world.worldWidth, 10);
  ctx.fillStyle = pal.woodLight;
  ctx.fillRect(0, 13, world.worldWidth, 2);

  ctx.fillStyle = pal.woodDark;
  ctx.fillRect(0, world.floorY - 13, world.worldWidth, 13);
  ctx.fillStyle = pal.woodMid;
  ctx.fillRect(0, world.floorY - 11, world.worldWidth, 8);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, world.floorY - 11, world.worldWidth, 1.5);

  const floorGrad = ctx.createLinearGradient(0, world.floorY, 0, world.worldHeight);
  floorGrad.addColorStop(0, pal.floorTop);
  floorGrad.addColorStop(1, pal.floorBottom);
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, world.floorY, world.worldWidth, world.worldHeight - world.floorY);

  ctx.strokeStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.lineWidth = 1;
  for (let row = 0; row < 4; row += 1) {
    const py = world.floorY + 10 + row * 11;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(world.worldWidth, py);
    ctx.stroke();

    const offset = (row % 2) * 44;
    for (let px = offset; px < world.worldWidth; px += 92) {
      ctx.beginPath();
      ctx.moveTo(px, py - 10);
      ctx.lineTo(px - 6, py);
      ctx.stroke();
    }
  }
}

function drawWindow(
  ctx: CanvasRenderingContext2D,
  win: RoomWindow,
  world: CatBurglarWorld,
  pal: ThemePalette
): void {
  const skyGrad = ctx.createLinearGradient(win.x, win.y, win.x, win.y + win.h);
  skyGrad.addColorStop(0, '#1E3A8A');
  skyGrad.addColorStop(0.55, '#3B82F6');
  skyGrad.addColorStop(1, '#93C5FD');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(win.x + 4, win.y + 4, win.w - 8, win.h - 8);

  ctx.save();
  ctx.beginPath();
  ctx.rect(win.x + 4, win.y + 4, win.w - 8, win.h - 8);
  ctx.clip();

  const parallax = (world.cameraX - win.x) * 0.08;
  const moonX = win.x + win.w * 0.68 + parallax;
  const moonY = win.y + 34;

  const moonGlow = ctx.createRadialGradient(moonX, moonY, 4, moonX, moonY, 42);
  moonGlow.addColorStop(0, 'rgba(224, 242, 254, 0.85)');
  moonGlow.addColorStop(0.45, 'rgba(147, 197, 253, 0.3)');
  moonGlow.addColorStop(1, 'rgba(147, 197, 253, 0)');
  ctx.fillStyle = moonGlow;
  ctx.beginPath();
  ctx.arc(moonX, moonY, 42, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#F0F9FF';
  ctx.beginPath();
  ctx.arc(moonX, moonY, 13, 0, Math.PI * 2);
  ctx.fill();

  for (let s = 0; s < 5; s += 1) {
    const sx = win.x + 16 + ((s * 23) % Math.max(20, win.w - 32));
    const sy = win.y + 14 + ((s * 17) % 44);
    const tw = 0.45 + 0.55 * Math.sin(world.elapsed * 3.2 + s * 1.7);
    ctx.fillStyle = `rgba(240, 249, 255, ${tw})`;
    ctx.beginPath();
    ctx.arc(sx, sy, s % 2 === 0 ? 1.4 : 1.0, 0, Math.PI * 2);
    ctx.fill();
  }

  const cloudShift = (world.elapsed * 4) % (win.w + 80);
  ctx.fillStyle = 'rgba(219, 234, 254, 0.25)';
  ctx.beginPath();
  ctx.ellipse(win.x - 30 + cloudShift, win.y + 72, 34, 9, 0, 0, Math.PI * 2);
  ctx.ellipse(win.x + 20 + cloudShift * 0.6, win.y + 114, 28, 8, 0, 0, Math.PI * 2);
  ctx.fill();

  if (win.hasTreeBranch) {
    ctx.strokeStyle = '#0F172A';
    ctx.lineCap = 'round';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(win.x + 4, win.y + win.h - 14);
    ctx.quadraticCurveTo(win.x + 36, win.y + win.h - 46, win.x + 56, win.y + win.h - 92);
    ctx.stroke();

    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(win.x + 36, win.y + win.h - 52);
    ctx.lineTo(win.x + 68, win.y + win.h - 62);
    ctx.moveTo(win.x + 48, win.y + win.h - 76);
    ctx.lineTo(win.x + 26, win.y + win.h - 96);
    ctx.stroke();
  }

  ctx.restore();

  ctx.strokeStyle = pal.woodDark;
  ctx.lineWidth = 5;
  ctx.strokeRect(win.x + 2, win.y + 2, win.w - 4, win.h - 4);
  ctx.strokeStyle = pal.woodMid;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(win.x + win.w * 0.5, win.y + 4);
  ctx.lineTo(win.x + win.w * 0.5, win.y + win.h - 4);
  ctx.moveTo(win.x + 4, win.y + win.h * 0.48);
  ctx.lineTo(win.x + win.w - 4, win.y + win.h * 0.48);
  ctx.stroke();

  const drawDrape = (side: -1 | 1): void => {
    const startX = side === -1 ? win.x - 10 : win.x + win.w + 10;
    const innerTop = side === -1 ? win.x + win.w * 0.44 : win.x + win.w * 0.56;
    const pinchX = side === -1 ? win.x + 12 : win.x + win.w - 12;
    const bottomInner = side === -1 ? win.x + 26 : win.x + win.w - 26;
    const tieY = win.y + win.h * 0.64;

    const grad = ctx.createLinearGradient(startX, win.y, bottomInner, win.y);
    grad.addColorStop(0, pal.curtainDark);
    grad.addColorStop(0.55, pal.curtainMid);
    grad.addColorStop(1, pal.curtainLight);
    ctx.fillStyle = grad;

    ctx.beginPath();
    ctx.moveTo(startX, win.y - 4);
    ctx.lineTo(innerTop, win.y - 4);
    ctx.quadraticCurveTo(pinchX + side * 8, win.y + win.h * 0.35, pinchX, tieY);
    ctx.quadraticCurveTo(bottomInner, win.y + win.h * 0.85, bottomInner - side * 8, win.y + win.h + 10);
    ctx.lineTo(startX, win.y + win.h + 10);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = 'rgba(20, 6, 14, 0.38)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(startX - side * 8, win.y);
    ctx.quadraticCurveTo(pinchX - side * 4, tieY, startX - side * 12, win.y + win.h + 8);
    ctx.stroke();

    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(startX, tieY - 2);
    ctx.lineTo(pinchX, tieY + 2);
    ctx.stroke();
  };

  drawDrape(-1);
  drawDrape(1);

  ctx.fillStyle = pal.woodDark;
  drawRoundedRect(ctx, win.x - 16, win.y - 9, win.w + 32, 7, 3);
  ctx.fill();
  ctx.fillStyle = '#D97706';
  ctx.beginPath();
  ctx.arc(win.x - 16, win.y - 5.5, 4, 0, Math.PI * 2);
  ctx.arc(win.x + win.w + 16, win.y - 5.5, 4, 0, Math.PI * 2);
  ctx.fill();
}

function drawMoonlightShafts(ctx: CanvasRenderingContext2D, world: CatBurglarWorld): void {
  ctx.save();
  for (const win of world.windows) {
    const shaftGrad = ctx.createLinearGradient(win.x + win.w * 0.5, win.y + 10, win.x - 45, world.floorY + 28);
    shaftGrad.addColorStop(0, 'rgba(186, 230, 253, 0.22)');
    shaftGrad.addColorStop(0.55, 'rgba(147, 197, 253, 0.11)');
    shaftGrad.addColorStop(1, 'rgba(147, 197, 253, 0)');
    ctx.fillStyle = shaftGrad;
    ctx.beginPath();
    ctx.moveTo(win.x + 12, win.y + 12);
    ctx.lineTo(win.x + win.w - 12, win.y + 12);
    ctx.lineTo(win.x + win.w - 58, world.floorY + 24);
    ctx.lineTo(win.x - 74, world.floorY + 24);
    ctx.closePath();
    ctx.fill();

    const bounce = ctx.createRadialGradient(
      win.x + win.w * 0.2,
      world.floorY + 6,
      6,
      win.x + win.w * 0.2,
      world.floorY + 6,
      78
    );
    bounce.addColorStop(0, 'rgba(186, 230, 253, 0.16)');
    bounce.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx.fillStyle = bounce;
    ctx.beginPath();
    ctx.ellipse(win.x + win.w * 0.2, world.floorY + 8, 78, 16, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawBedroomDoor(
  ctx: CanvasRenderingContext2D,
  world: CatBurglarWorld,
  pal: ThemePalette
): void {
  const { door, homeowner } = world;
  const warnAlpha =
    homeowner.phase !== 'sleeping'
      ? 1
      : world.noise > 62
        ? ((world.noise - 62) / 38) * (0.65 + 0.35 * Math.sin(world.elapsed * 12))
        : 0;

  ctx.fillStyle = pal.woodDark;
  ctx.fillRect(door.x - 7, door.y - 7, door.w + 14, door.h + 7);
  ctx.fillStyle = pal.woodMid;
  ctx.fillRect(door.x - 4, door.y - 4, door.w + 8, door.h + 4);

  if (homeowner.doorOpen > 0.01) {
    const hallGrad = ctx.createLinearGradient(door.x, door.y, door.x + door.w, door.y + door.h);
    hallGrad.addColorStop(0, '#FEF08A');
    hallGrad.addColorStop(0.65, '#F59E0B');
    hallGrad.addColorStop(1, '#B45309');
    ctx.fillStyle = hallGrad;
    ctx.fillRect(door.x, door.y, door.w, door.h);
  } else {
    ctx.fillStyle = '#120C0A';
    ctx.fillRect(door.x, door.y, door.w, door.h);
  }

  const cone = getFlashlightCone(world);
  const leafW = door.w * (1 - homeowner.doorOpen * 0.44);
  const leafX = cone.doorOpensLeft ? door.x + (door.w - leafW) : door.x;
  ctx.fillStyle = '#3B2318';
  ctx.fillRect(leafX, door.y, leafW, door.h);

  const panelW = Math.max(8, leafW - 18);
  const topPanelH = Math.round(door.h * 0.34);
  const botPanelY = door.y + 24 + topPanelH;
  const botPanelH = Math.max(24, door.h - topPanelH - 36);
  ctx.strokeStyle = '#24140E';
  ctx.lineWidth = 2;
  ctx.fillStyle = '#4B2E20';
  ctx.fillRect(leafX + 9, door.y + 14, panelW, topPanelH);
  ctx.strokeRect(leafX + 9, door.y + 14, panelW, topPanelH);
  ctx.fillRect(leafX + 9, botPanelY, panelW, botPanelH);
  ctx.strokeRect(leafX + 9, botPanelY, panelW, botPanelH);

  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  const knobX = cone.doorOpensLeft ? leafX + 10 : leafX + leafW - 10;
  ctx.arc(knobX, door.y + door.h * 0.56, 3.6, 0, Math.PI * 2);
  ctx.fill();

  if (homeowner.phase === 'searching') {
    ctx.save();
    ctx.translate(cone.originX, cone.originY);
    ctx.rotate(cone.axisAngle);
    ctx.fillStyle = '#1E293B';
    drawRoundedRect(ctx, -11, -3.5, 11, 7, 2);
    ctx.fill();
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath();
    ctx.arc(1, 0, 3.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (warnAlpha > 0.02) {
    ctx.save();
    const leak = ctx.createLinearGradient(door.x, door.y + door.h, door.x, door.y + door.h + 26);
    leak.addColorStop(0, `rgba(251, 191, 36, ${0.75 * warnAlpha})`);
    leak.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = leak;
    ctx.beginPath();
    ctx.moveTo(door.x - 4, door.y + door.h);
    ctx.lineTo(door.x + door.w + 6, door.y + door.h);
    ctx.lineTo(door.x + door.w + 34, door.y + door.h + 26);
    ctx.lineTo(door.x - 28, door.y + door.h + 26);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  if (homeowner.phase === 'creak' || homeowner.phase === 'searching') {
    const pulse = 0.8 + 0.2 * Math.sin(world.elapsed * 16);
    ctx.save();
    ctx.translate(door.x + door.w * 0.5, door.y - 20);
    ctx.scale(pulse, pulse);
    ctx.fillStyle = homeowner.phase === 'creak' ? '#FBBF24' : '#FB7185';
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#18181B';
    ctx.font = '800 15px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 0, 1);
    ctx.restore();
  }
}

function drawPlatform(
  ctx: CanvasRenderingContext2D,
  plat: RoomPlatform,
  pal: ThemePalette
): void {
  const bodyH = plat.bodyHeight ?? 0;

  if (plat.style === 'cabinet') {
    ctx.fillStyle = pal.woodDark;
    ctx.fillRect(plat.x + 2, plat.y + 4, plat.w - 4, bodyH);
    ctx.fillStyle = pal.woodMid;
    ctx.fillRect(plat.x + 5, plat.y + 8, plat.w - 10, bodyH - 8);

    const glassH = Math.round(bodyH * 0.54);
    const halfW = (plat.w - 22) * 0.5;
    for (let side = 0; side < 2; side += 1) {
      const gx = plat.x + 9 + side * (halfW + 4);
      const gy = plat.y + 12;
      ctx.fillStyle = '#151E30';
      ctx.fillRect(gx, gy, halfW, glassH);

      const bookColors = ['#7F1D1D', '#1E3A5F', '#14532D', '#92400E', '#4C1D95'];
      for (let shelf = 0; shelf < 2; shelf += 1) {
        const sy = gy + 24 + shelf * 28;
        ctx.fillStyle = pal.woodMid;
        ctx.fillRect(gx, sy, halfW, 3);
        for (let b = 0; b < 5; b += 1) {
          const bw = Math.max(4, Math.floor((halfW - 6) / 5));
          const bh = 12 + ((b + shelf * 2) % 3) * 4;
          ctx.fillStyle = bookColors[(b + side * 2 + shelf) % bookColors.length];
          ctx.fillRect(gx + 3 + b * bw, sy - bh, bw - 1.5, bh);
          ctx.fillStyle = 'rgba(255,255,255,0.16)';
          ctx.fillRect(gx + 3 + b * bw, sy - bh, 1.2, bh);
        }
      }

      ctx.fillStyle = 'rgba(186, 230, 253, 0.08)';
      ctx.beginPath();
      ctx.moveTo(gx + 2, gy + 2);
      ctx.lineTo(gx + halfW * 0.65, gy + 2);
      ctx.lineTo(gx + 2, gy + glassH * 0.65);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(186, 230, 253, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(gx, gy, halfW, glassH);

      const dy = gy + glassH + 8;
      const dh = bodyH - glassH - 26;
      ctx.fillStyle = '#3B2116';
      ctx.fillRect(gx, dy, halfW, dh);
      ctx.strokeStyle = pal.woodDark;
      ctx.strokeRect(gx, dy, halfW, dh);
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(side === 0 ? gx + halfW - 5 : gx + 5, dy + 12, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (plat.style === 'bookshelf') {
    ctx.fillStyle = pal.woodDark;
    ctx.fillRect(plat.x + 2, plat.y + 4, plat.w - 4, bodyH);
    ctx.fillStyle = '#1C1311';
    ctx.fillRect(plat.x + 6, plat.y + 8, plat.w - 12, bodyH - 12);

    const colors = ['#7F1D1D', '#1E3A5F', '#14532D', '#92400E', '#4C1D95', '#115E59'];
    const rows = Math.max(2, Math.floor((bodyH - 16) / 28));
    for (let r = 0; r < rows; r += 1) {
      const sy = plat.y + 28 + r * 28;
      ctx.fillStyle = pal.woodMid;
      ctx.fillRect(plat.x + 6, sy, plat.w - 12, 4);
      for (let x = plat.x + 9; x < plat.x + plat.w - 14; x += 8) {
        const idx = Math.abs(Math.floor(x + r * 7)) % colors.length;
        const bh = 14 + (idx % 3) * 4;
        ctx.fillStyle = colors[idx];
        ctx.fillRect(x, sy - bh, 6.5, bh);
      }
    }
  } else if (plat.style === 'box') {
    const mid = plat.x + plat.w * 0.52;
    ctx.fillStyle = '#C29B59';
    ctx.fillRect(plat.x + 2, plat.y + 2, mid - plat.x - 4, bodyH);
    ctx.strokeStyle = '#785A28';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(plat.x + 2, plat.y + 2, mid - plat.x - 4, bodyH);
    ctx.fillStyle = '#E5C687';
    ctx.fillRect(plat.x + (mid - plat.x) * 0.42, plat.y + 2, 7, bodyH);

    ctx.fillStyle = '#94A3B8';
    ctx.fillRect(mid + 2, plat.y + 8, plat.x + plat.w - mid - 4, bodyH - 6);
    ctx.strokeStyle = '#475569';
    ctx.strokeRect(mid + 2, plat.y + 8, plat.x + plat.w - mid - 4, bodyH - 6);
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(mid + 2, plat.y + 18, plat.x + plat.w - mid - 4, 4);
  } else if (plat.style === 'table' || plat.style === 'stool') {
    ctx.fillStyle = pal.woodDark;
    ctx.fillRect(plat.x + 6, plat.y + 7, 5, bodyH - 7);
    ctx.fillRect(plat.x + plat.w - 11, plat.y + 7, 5, bodyH - 7);
    ctx.fillStyle = pal.woodMid;
    ctx.fillRect(plat.x + 7, plat.y + 7, 3, bodyH - 7);
    ctx.fillRect(plat.x + plat.w - 10, plat.y + 7, 3, bodyH - 7);
    ctx.fillStyle = pal.woodDark;
    ctx.fillRect(plat.x + 8, plat.y + 10, plat.w - 16, 6);
  } else if (plat.style === 'counter') {
    ctx.fillStyle = pal.woodDark;
    ctx.fillRect(plat.x + 3, plat.y + 6, plat.w - 6, bodyH - 6);
    ctx.fillStyle = pal.woodMid;
    ctx.fillRect(plat.x + 6, plat.y + 9, plat.w - 12, bodyH - 12);
    const doors = 3;
    const dw = (plat.w - 28) / doors;
    for (let i = 0; i < doors; i += 1) {
      const dx = plat.x + 10 + i * (dw + 4);
      ctx.fillStyle = '#3A2116';
      ctx.fillRect(dx, plat.y + 15, dw, bodyH - 22);
      ctx.strokeStyle = pal.woodDark;
      ctx.strokeRect(dx, plat.y + 15, dw, bodyH - 22);
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(dx + dw * 0.5, plat.y + 23, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (plat.style === 'chandelier') {
    const cx = plat.x + plat.w * 0.5;
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx, 16);
    ctx.lineTo(cx, plat.y);
    ctx.stroke();

    const glow = ctx.createRadialGradient(cx, plat.y + 10, 4, cx, plat.y + 10, 46);
    glow.addColorStop(0, 'rgba(186, 230, 253, 0.35)');
    glow.addColorStop(1, 'rgba(186, 230, 253, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, plat.y + 10, 46, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#64748B';
    ctx.beginPath();
    ctx.ellipse(cx, plat.y + 6, plat.w * 0.46, 12, 0, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = '#BAE6FD';
    ctx.beginPath();
    ctx.ellipse(cx, plat.y + 5, plat.w * 0.38, 8, 0, 0, Math.PI);
    ctx.fill();
  } else if (plat.style === 'shelf' || plat.style === 'mantel') {
    ctx.fillStyle = pal.woodDark;
    ctx.beginPath();
    ctx.moveTo(plat.x + 10, plat.y + 8);
    ctx.lineTo(plat.x + 18, plat.y + 8);
    ctx.lineTo(plat.x + 10, plat.y + 20);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(plat.x + plat.w - 10, plat.y + 8);
    ctx.lineTo(plat.x + plat.w - 18, plat.y + 8);
    ctx.lineTo(plat.x + plat.w - 10, plat.y + 20);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = pal.woodDark;
  drawRoundedRect(ctx, plat.x - 1, plat.y, plat.w + 2, plat.h, 3);
  ctx.fill();
  ctx.fillStyle = plat.style === 'chandelier' ? '#CBD5E1' : pal.woodLight;
  drawRoundedRect(ctx, plat.x, plat.y, plat.w, plat.h - 2, 2.5);
  ctx.fill();
  ctx.fillStyle = 'rgba(224, 242, 254, 0.28)';
  ctx.fillRect(plat.x + 2, plat.y + 0.5, plat.w - 4, 1.8);
}

function drawHideoutBed(ctx: CanvasRenderingContext2D, world: CatBurglarWorld): void {
  const { hideout } = world;
  const cx = hideout.x + hideout.w * 0.5;
  const cy = hideout.y - 10;
  const carrying = world.carriedIds.length > 0;
  const danger = world.homeowner.phase === 'creak' || world.homeowner.phase === 'searching';

  if (carrying || danger) {
    const pulse = 0.55 + 0.45 * Math.sin(world.elapsed * 5.2);
    const aura = ctx.createRadialGradient(cx, cy, 8, cx, cy, 52);
    aura.addColorStop(0, carrying ? `rgba(192, 132, 252, ${0.42 * pulse})` : `rgba(96, 165, 250, ${0.42 * pulse})`);
    aura.addColorStop(1, 'rgba(192, 132, 252, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy, 52, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.ellipse(cx, hideout.y + 1, hideout.w * 0.52, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#15803D';
  drawRoundedRect(ctx, hideout.x + 12, hideout.y - 26, hideout.w - 24, 11, 5);
  ctx.fill();
  ctx.strokeStyle = '#86EFAC';
  ctx.lineWidth = 1.2;
  for (let x = hideout.x + 18; x < hideout.x + hideout.w - 18; x += 7) {
    ctx.beginPath();
    ctx.moveTo(x, hideout.y - 25);
    ctx.lineTo(x + 2, hideout.y - 16);
    ctx.stroke();
  }

  const grad = ctx.createRadialGradient(cx - 8, cy - 6, 4, cx, cy, hideout.w * 0.55);
  grad.addColorStop(0, '#9333EA');
  grad.addColorStop(0.65, '#6B21A8');
  grad.addColorStop(1, '#3B0764');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 2, hideout.w * 0.5, 13, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#C084FC';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1, hideout.w * 0.44, 9.5, 0, Math.PI * 1.05, Math.PI * 1.95);
  ctx.stroke();

  ctx.fillStyle = '#3B0764';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 1, 5, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (carrying) {
    const bob = Math.sin(world.elapsed * 6) * 4;
    ctx.save();
    ctx.translate(cx, hideout.y - 42 + bob);
    ctx.fillStyle = '#E9D5FF';
    ctx.beginPath();
    ctx.moveTo(0, 7);
    ctx.lineTo(-7, -3);
    ctx.lineTo(7, -3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

function drawFoodItem(ctx: CanvasRenderingContext2D, food: FoodItem, elapsed: number): void {
  if (food.status !== 'placed') return;
  const bob = Math.sin(elapsed * 3.8 + food.bobPhase) * 2.8;
  const x = food.x;
  const y = food.y - 10 + bob;

  const halo = ctx.createRadialGradient(x, y, 2, x, y, 20);
  halo.addColorStop(0, food.kind === 'koi' ? 'rgba(253, 224, 71, 0.52)' : 'rgba(254, 240, 138, 0.36)');
  halo.addColorStop(1, 'rgba(254, 240, 138, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, 20, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.ellipse(0, 7 - bob * 0.4, 13, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();

  if (food.kind === 'sardine') {
    ctx.fillStyle = '#93C5FD';
    ctx.beginPath();
    ctx.ellipse(-1, 0, 10, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#E0F2FE';
    ctx.beginPath();
    ctx.ellipse(-2, 1.2, 8, 2, 0, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = '#60A5FA';
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(14, -4.5);
    ctx.lineTo(13, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(-6, -1, 1.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (food.kind === 'salmon') {
    ctx.fillStyle = '#FB7185';
    drawRoundedRect(ctx, -10, -5, 20, 10, 4);
    ctx.fill();
    ctx.strokeStyle = '#FFE4E6';
    ctx.lineWidth = 1.3;
    for (let sx = -6; sx <= 6; sx += 4) {
      ctx.beginPath();
      ctx.moveTo(sx, -4);
      ctx.lineTo(sx - 2, 4);
      ctx.stroke();
    }
    ctx.fillStyle = '#4ADE80';
    ctx.beginPath();
    ctx.ellipse(7, -4, 3.5, 2, -0.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (food.kind === 'drumstick') {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(4, -2, 8, 4);
    ctx.beginPath();
    ctx.arc(12, -2, 2.3, 0, Math.PI * 2);
    ctx.arc(12, 2, 2.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#D97706';
    ctx.beginPath();
    ctx.ellipse(-3, 0, 9.5, 6.2, -0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FCD34D';
    ctx.beginPath();
    ctx.ellipse(-5, -2, 4, 2, -0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (food.kind === 'sushi') {
    ctx.fillStyle = '#F8FAFC';
    drawRoundedRect(ctx, -9, -1, 18, 7, 3);
    ctx.fill();
    ctx.fillStyle = '#F97316';
    drawRoundedRect(ctx, -10, -6, 20, 6.5, 3);
    ctx.fill();
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(-2.5, -6, 5, 12);
  } else {
    ctx.fillStyle = '#FBBF24';
    ctx.beginPath();
    ctx.ellipse(-1, 0, 11.5, 5.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FEF08A';
    ctx.beginPath();
    ctx.ellipse(-2, -1.5, 7, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(16, -6);
    ctx.lineTo(15, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-7, -1, 1.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawBreakable(ctx: CanvasRenderingContext2D, item: BreakableItem): void {
  if (item.state === 'shattered') {
    ctx.save();
    ctx.translate(item.x, item.y - 1);
    ctx.fillStyle = item.tint;
    ctx.beginPath();
    ctx.moveTo(-10, 1);
    ctx.lineTo(-4, -3);
    ctx.lineTo(2, 1);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(4, 1);
    ctx.lineTo(9, -2);
    ctx.lineTo(13, 1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.rotate(item.angle);

  if (item.kind === 'vase') {
    ctx.fillStyle = item.tint;
    ctx.beginPath();
    ctx.ellipse(0, -10, 7.5, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(-4, -23, 8, 7);
    ctx.fillStyle = '#1D4ED8';
    ctx.fillRect(-6.5, -12, 13, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.beginPath();
    ctx.ellipse(-2.5, -11, 1.8, 5, 0.15, 0, Math.PI * 2);
    ctx.fill();
  } else if (item.kind === 'bottle') {
    ctx.fillStyle = item.tint;
    drawRoundedRect(ctx, -5.5, -16, 11, 16, 3);
    ctx.fill();
    ctx.fillRect(-2.5, -24, 5, 9);
    ctx.fillStyle = '#B45309';
    ctx.fillRect(-2.2, -26, 4.4, 3);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillRect(-3.2, -14, 2, 11);
  } else if (item.kind === 'teacup') {
    ctx.fillStyle = '#CBD5E1';
    ctx.beginPath();
    ctx.ellipse(0, -1.5, 9, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = item.tint;
    drawRoundedRect(ctx, -6, -12, 12, 10, 3);
    ctx.fill();
    ctx.strokeStyle = item.tint;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(6.5, -7, 3, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#78350F';
    drawRoundedRect(ctx, -8.5, -20, 17, 20, 6);
    ctx.fill();
    ctx.fillStyle = '#FEF3C7';
    ctx.beginPath();
    ctx.arc(0, -10.5, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -10.5);
    ctx.lineTo(0, -14);
    ctx.moveTo(0, -10.5);
    ctx.lineTo(3, -10);
    ctx.stroke();
  }

  if (item.state === 'wobbling') {
    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, -item.h - 4, 5, Math.PI * 1.15, Math.PI * 1.85);
    ctx.stroke();
  }

  ctx.restore();
}

function findShadowGroundY(world: CatBurglarWorld): number {
  const { cat } = world;
  let shadowY = world.floorY;
  for (const plat of world.platforms) {
    if (cat.x >= plat.x - 4 && cat.x <= plat.x + plat.w + 4 && plat.y >= cat.y - 2) {
      if (plat.y < shadowY) {
        shadowY = plat.y;
      }
    }
  }
  return shadowY;
}

function drawPlayerCat(
  ctx: CanvasRenderingContext2D,
  world: CatBurglarWorld,
  pose: FelineSkeletonPose
): void {
  const { cat } = world;
  drawAmcFeline(ctx, pose, {
    groundY: cat.grounded ? cat.y : findShadowGroundY(world),
    isHidden: cat.isHidden,
    sneaking: cat.sneaking,
    crouching: cat.crouching,
    startled: cat.startledTimer > 0,
    blinking: cat.blinkTimer <= 0,
    invulnFlash: cat.invulnTimer > 0 && Math.floor(cat.invulnTimer * 14) % 2 === 0,
    carriedCount: world.carriedIds.length,
  });
}

function drawFlashlightBeam(ctx: CanvasRenderingContext2D, world: CatBurglarWorld): void {
  const cone = getFlashlightCone(world);
  if (!cone.active) return;

  const drawConeLayer = (halfSpan: number, innerAlpha: number, midAlpha: number): { floorMinX: number; floorMaxX: number; hasFloor: boolean } => {
    const steps = 10;
    const pts: { x: number; y: number; hitFloor: boolean }[] = [];
    let floorMinX = Infinity;
    let floorMaxX = -Infinity;
    let hasFloor = false;

    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const a = cone.axisAngle - halfSpan + t * halfSpan * 2;
      const hit = projectFlashlightRay(
        cone.originX,
        cone.originY,
        a,
        world.floorY + 3,
        world.worldWidth,
        cone.maxRange
      );
      pts.push(hit);
      if (hit.hitFloor) {
        hasFloor = true;
        if (hit.x < floorMinX) floorMinX = hit.x;
        if (hit.x > floorMaxX) floorMaxX = hit.x;
      }
    }

    const grad = ctx.createRadialGradient(
      cone.originX,
      cone.originY,
      4,
      cone.originX,
      cone.originY,
      cone.maxRange * 0.95
    );
    grad.addColorStop(0, `rgba(254, 249, 195, ${innerAlpha})`);
    grad.addColorStop(0.45, `rgba(253, 224, 71, ${midAlpha})`);
    grad.addColorStop(1, 'rgba(251, 191, 36, 0.04)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(cone.originX, cone.originY);
    for (const pt of pts) {
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.closePath();
    ctx.fill();

    return { floorMinX, floorMaxX, hasFloor };
  };

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  drawConeLayer(cone.halfAngle * 1.2, 0.16, 0.08);
  const core = drawConeLayer(cone.halfAngle * 0.92, 0.36, 0.18);

  if (core.hasFloor && core.floorMaxX > core.floorMinX) {
    const cx = (core.floorMinX + core.floorMaxX) * 0.5;
    const rx = Math.max(16, (core.floorMaxX - core.floorMinX) * 0.52);
    const pool = ctx.createRadialGradient(cx, world.floorY + 2, 4, cx, world.floorY + 2, rx);
    pool.addColorStop(0, 'rgba(254, 240, 138, 0.38)');
    pool.addColorStop(0.65, 'rgba(253, 224, 71, 0.16)');
    pool.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.ellipse(cx, world.floorY + 3, rx, 11, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const bulbGlow = ctx.createRadialGradient(
    cone.originX,
    cone.originY,
    1,
    cone.originX,
    cone.originY,
    20
  );
  bulbGlow.addColorStop(0, 'rgba(255, 255, 255, 0.9)');
  bulbGlow.addColorStop(0.4, 'rgba(254, 240, 138, 0.45)');
  bulbGlow.addColorStop(1, 'rgba(254, 240, 138, 0)');
  ctx.fillStyle = bulbGlow;
  ctx.beginPath();
  ctx.arc(cone.originX, cone.originY, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawEffects(ctx: CanvasRenderingContext2D, world: CatBurglarWorld): void {
  for (const wave of world.waves) {
    ctx.strokeStyle = wave.color;
    ctx.globalAlpha = wave.alpha;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(wave.x, wave.y, wave.radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  for (const p of world.particles) {
    ctx.save();
    ctx.globalAlpha = p.alpha;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    if (p.kind === 'shard') {
      ctx.beginPath();
      ctx.moveTo(0, -p.size);
      ctx.lineTo(p.size * 0.8, p.size * 0.7);
      ctx.lineTo(-p.size * 0.9, p.size * 0.4);
      ctx.closePath();
      ctx.fill();
    } else if (p.kind === 'sparkle') {
      ctx.fillRect(-p.size * 0.5, -p.size * 0.5, p.size, p.size);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  for (const pop of world.popups) {
    const alpha = Math.min(1, (pop.life / pop.maxLife) * 1.4);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `800 ${Math.round(13 * pop.scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillText(pop.text, pop.x + 1, pop.y + 1.5);
    ctx.fillStyle = pop.color;
    ctx.fillText(pop.text, pop.x, pop.y);
    ctx.restore();
  }
}

function drawOffscreenHomeBeacon(
  ctx: CanvasRenderingContext2D,
  world: CatBurglarWorld,
  viewW: number,
  width: number,
  height: number
): void {
  if (world.carriedIds.length === 0) return;
  const bedCenter = world.hideout.x + world.hideout.w * 0.5;
  const onLeft = bedCenter < world.cameraX + 10;
  const onRight = bedCenter > world.cameraX + viewW - 10;
  if (!onLeft && !onRight) return;

  const pulse = 0.88 + 0.12 * Math.sin(world.elapsed * 7);
  const bx = onLeft ? 22 : width - 22;
  const by = height * 0.76;

  ctx.save();
  ctx.translate(bx, by);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = 'rgba(88, 28, 135, 0.88)';
  ctx.strokeStyle = '#E9D5FF';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#F3E8FF';
  ctx.beginPath();
  if (onLeft) {
    ctx.moveTo(-6, 0);
    ctx.lineTo(4, -6);
    ctx.lineTo(4, 6);
  } else {
    ctx.moveTo(6, 0);
    ctx.lineTo(-4, -6);
    ctx.lineTo(-4, 6);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawOverlayCard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  world: CatBurglarWorld
): void {
  if (world.nightClearTimer > 0) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
    ctx.fillRect(0, 0, width, height);
    const cw = Math.min(230, width - 32);
    const ch = 84;
    const cx = (width - cw) * 0.5;
    const cy = (height - ch) * 0.5;
    ctx.fillStyle = 'rgba(23, 28, 52, 0.94)';
    ctx.strokeStyle = '#C084FC';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, cx, cy, cw, ch, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FDE047';
    ctx.font = '800 18px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`NIGHT ${world.night} CLEAR`, width * 0.5, cy + 31);
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '600 13px "IBM Plex Mono", monospace';
    ctx.fillText(`★ ${world.score}`, width * 0.5, cy + 56);
    return;
  }

  if (world.status === 'paused') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.fillRect(0, 0, width, height);
    const cw = Math.min(210, width - 40);
    const ch = 76;
    const cx = (width - cw) * 0.5;
    const cy = (height - ch) * 0.5;
    ctx.fillStyle = 'rgba(20, 26, 48, 0.94)';
    ctx.strokeStyle = '#60A5FA';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, cx, cy, cw, ch, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '800 18px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PAUSED', width * 0.5, cy + 30);
    ctx.fillStyle = '#93C5FD';
    ctx.font = '600 11px "IBM Plex Mono", monospace';
    ctx.fillText('START', width * 0.5, cy + 53);
    return;
  }

  if (world.status === 'gameover') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.64)';
    ctx.fillRect(0, 0, width, height);
    const cw = Math.min(232, width - 32);
    const ch = 104;
    const cx = (width - cw) * 0.5;
    const cy = (height - ch) * 0.5;
    ctx.fillStyle = 'rgba(24, 24, 42, 0.96)';
    ctx.strokeStyle = '#FB7185';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, cx, cy, cw, ch, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FDA4AF';
    ctx.font = '800 18px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CAUGHT!', width * 0.5, cy + 28);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 14px "IBM Plex Mono", monospace';
    ctx.fillText(`★ ${world.score}   BEST ${world.bestScore}`, width * 0.5, cy + 56);

    ctx.fillStyle = '#93C5FD';
    ctx.font = '700 11px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('TAP / A TO RETRY', width * 0.5, cy + 82);
  }
}

export function renderCatMainCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  world: CatBurglarWorld,
  pose: FelineSkeletonPose
): void {
  const scale = height / world.worldHeight;
  const viewW = width / scale;
  const maxCam = Math.max(0, world.worldWidth - viewW);
  const desiredCam = Math.max(
    0,
    Math.min(maxCam, world.cat.x + world.cat.facing * 26 - viewW * 0.5)
  );
  world.cameraX += (desiredCam - world.cameraX) * 0.16;
  world.cameraX = Math.max(0, Math.min(maxCam, world.cameraX));

  const shakeX =
    world.shakeTimer > 0 ? Math.sin(world.elapsed * 68) * world.shakeMag * (world.shakeTimer / 0.3) : 0;
  const shakeY =
    world.shakeTimer > 0 ? Math.cos(world.elapsed * 54) * world.shakeMag * 0.6 * (world.shakeTimer / 0.3) : 0;

  const pal = PALETTES[world.theme];

  ctx.save();
  ctx.fillStyle = '#13182B';
  ctx.fillRect(0, 0, width, height);

  ctx.scale(scale, scale);
  ctx.translate(-world.cameraX + shakeX, shakeY);

  drawRoomBackdrop(ctx, world, pal);

  for (const win of world.windows) {
    drawWindow(ctx, win, world, pal);
  }

  drawBedroomDoor(ctx, world, pal);
  drawMoonlightShafts(ctx, world);

  for (const plat of world.platforms) {
    drawPlatform(ctx, plat, pal);
  }

  drawHideoutBed(ctx, world);

  for (const item of world.breakables) {
    drawBreakable(ctx, item);
  }

  for (const food of world.foods) {
    drawFoodItem(ctx, food, world.elapsed);
  }

  drawPlayerCat(ctx, world, pose);
  if (world.skeletonDebug) {
    drawAmcFelineSkeletonDebugWorld(ctx, pose);
  }
  drawFlashlightBeam(ctx, world);
  drawEffects(ctx, world);

  ctx.restore();

  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    Math.min(width, height) * 0.28,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.78
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(1, 'rgba(7, 10, 22, 0.42)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  drawOffscreenHomeBeacon(ctx, world, viewW, width, height);
  if (world.skeletonDebug) {
    drawAmcFelineSkeletonDebugHud(ctx, pose);
  }
  drawOverlayCard(ctx, width, height, world);
}

export function renderCatTopHud(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  world: CatBurglarWorld
): void {
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, '#181F3A');
  grad.addColorStop(1, '#10162B');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const cy = height * 0.5;
  const pad = Math.max(16, Math.round(width * 0.048));
  const compact = width < 330;

  ctx.save();
  ctx.textBaseline = 'middle';

  const carried = world.carriedIds.length;
  const fishX = pad;
  ctx.fillStyle = carried > 0 ? '#FDE047' : '#93C5FD';
  ctx.beginPath();
  ctx.ellipse(fishX + 5.5, cy, 5.5, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(fishX + 10, cy);
  ctx.lineTo(fishX + 14.2, cy - 3.2);
  ctx.lineTo(fishX + 14.2, cy + 3.2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = carried > 0 ? '#FDE047' : '#F8FAFC';
  ctx.font = `700 ${compact ? 11 : 12.5}px "IBM Plex Mono", monospace`;
  ctx.textAlign = 'left';
  ctx.fillText(`${world.bankedCount}/${world.quota}`, fishX + 20, cy + 0.5);

  const barW = Math.max(74, Math.min(132, width * 0.34));
  const barH = 7.5;
  const barX = width * 0.5 - barW * 0.5;
  const barY = cy - barH * 0.5;

  const awake = world.homeowner.phase === 'creak' || world.homeowner.phase === 'searching';
  ctx.fillStyle = awake ? '#FB7185' : world.noise >= 70 ? '#FBBF24' : '#94A3B8';
  ctx.beginPath();
  ctx.arc(barX - 11, cy, 3.6, 0, Math.PI * 2);
  ctx.fill();
  if (awake) {
    ctx.strokeStyle = '#FDA4AF';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(barX - 11, cy, 6.0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
  drawRoundedRect(ctx, barX, barY, barW, barH, 4);
  ctx.fill();

  const ratio = Math.max(0, Math.min(1, world.noise / 100));
  if (ratio > 0.01) {
    ctx.fillStyle = awake || ratio >= 0.85 ? '#FB7185' : ratio >= 0.55 ? '#FBBF24' : '#38BDF8';
    drawRoundedRect(ctx, barX, barY, Math.max(4, barW * ratio), barH, 4);
    ctx.fill();
  }

  const heartsRight = width - pad - 4;
  for (let i = 0; i < world.maxLives; i += 1) {
    const hx = heartsRight - i * 14;
    const hy = cy;
    const alive = i < world.lives;
    ctx.fillStyle = alive ? '#FB7185' : 'rgba(148, 163, 184, 0.25)';
    ctx.beginPath();
    ctx.moveTo(hx, hy + 4.4);
    ctx.bezierCurveTo(hx - 5.6, hy + 0.6, hx - 5.4, hy - 4.4, hx - 2.4, hy - 4.4);
    ctx.bezierCurveTo(hx - 0.8, hy - 4.4, hx, hy - 3.0, hx, hy - 2.1);
    ctx.bezierCurveTo(hx, hy - 3.0, hx + 0.8, hy - 4.4, hx + 2.4, hy - 4.4);
    ctx.bezierCurveTo(hx + 5.4, hy - 4.4, hx + 5.6, hy + 0.6, hx, hy + 4.4);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}
