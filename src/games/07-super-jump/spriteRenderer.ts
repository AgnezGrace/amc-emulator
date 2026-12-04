import {
  TILE_SIZE,
  TileType,
  type EnemyEntity,
  type HeroEntity,
  type MarioWorldState,
  type PowerUpEntity,
} from './types';

function drawParallaxBackground(
  ctx: CanvasRenderingContext2D,
  world: MarioWorldState,
  viewW: number,
  viewH: number
): void {
  const groundY = 13 * TILE_SIZE;

  if (world.theme === 'overworld') {
    const sky = ctx.createLinearGradient(0, 0, 0, viewH);
    sky.addColorStop(0, '#163A6B');
    sky.addColorStop(0.45, '#3B82F6');
    sky.addColorStop(0.84, '#93C5FD');
    sky.addColorStop(1, '#DBEAFE');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, viewH);

    const sunX = viewW * 0.78;
    const sunY = 34;
    const halo = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 36);
    halo.addColorStop(0, 'rgba(224, 242, 254, 0.85)');
    halo.addColorStop(0.45, 'rgba(147, 197, 253, 0.35)');
    halo.addColorStop(1, 'rgba(147, 197, 253, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 36, 0, Math.PI * 2);
    ctx.fill();

    const cloudSpan = 148;
    const cloudOffset = -(world.cameraX * 0.16) % cloudSpan;
    for (let x = cloudOffset - 60; x < viewW + 100; x += cloudSpan) {
      const idx = Math.abs(Math.floor((x - cloudOffset) / cloudSpan));
      const cy = 24 + (idx % 2) * 20;
      const cw = 36 + (idx % 3) * 10;

      ctx.fillStyle = 'rgba(226, 232, 240, 0.52)';
      ctx.beginPath();
      ctx.roundRect(x - 2, cy + 5, cw + 4, 5, 2.5);
      ctx.fill();

      ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
      ctx.beginPath();
      ctx.roundRect(x, cy + 2, cw, 6, 3);
      ctx.roundRect(x + 7, cy - 3, cw * 0.56, 7, 3.5);
      ctx.fill();
    }

    const spireSpan = 160;
    const spireOffset = -(world.cameraX * 0.24) % spireSpan;
    for (let x = spireOffset - 90; x < viewW + 140; x += spireSpan) {
      const idx = Math.abs(Math.floor((x - spireOffset) / spireSpan));
      const towerH = 56 + (idx % 3) * 16;

      ctx.fillStyle = 'rgba(30, 58, 138, 0.24)';
      ctx.beginPath();
      ctx.moveTo(x, groundY);
      ctx.lineTo(x + 12, groundY - towerH);
      ctx.lineTo(x + 30, groundY - towerH - 8);
      ctx.lineTo(x + 42, groundY - towerH + 4);
      ctx.lineTo(x + 54, groundY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(191, 219, 254, 0.42)';
      ctx.fillRect(x + 22, groundY - towerH + 6, 3, towerH - 18);
      ctx.fillRect(x + 30, groundY - towerH + 12, 2, towerH - 26);

      ctx.fillStyle = 'rgba(56, 189, 248, 0.55)';
      ctx.fillRect(x + 18, groundY - towerH + 2, 12, 2);
    }

    const ridgeSpan = 136;
    const ridgeOffset = -(world.cameraX * 0.44) % ridgeSpan;
    for (let x = ridgeOffset - 60; x < viewW + 90; x += ridgeSpan) {
      const ridgeGrad = ctx.createLinearGradient(0, groundY - 34, 0, groundY);
      ridgeGrad.addColorStop(0, '#0EA5E9');
      ridgeGrad.addColorStop(0.35, '#0D9488');
      ridgeGrad.addColorStop(1, '#0F766E');
      ctx.fillStyle = ridgeGrad;
      ctx.beginPath();
      ctx.moveTo(x - 10, groundY);
      ctx.lineTo(x + 18, groundY - 26);
      ctx.lineTo(x + 56, groundY - 26);
      ctx.lineTo(x + 84, groundY);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(165, 243, 252, 0.35)';
      ctx.fillRect(x + 18, groundY - 26, 38, 2.2);

      ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
      ctx.beginPath();
      ctx.roundRect(x + 24, groundY - 18, 9, 4, 1.5);
      ctx.roundRect(x + 40, groundY - 18, 9, 4, 1.5);
      ctx.fill();
    }
  } else {
    const grad = ctx.createLinearGradient(0, 0, 0, viewH);
    grad.addColorStop(0, '#040914');
    grad.addColorStop(0.55, '#0B1528');
    grad.addColorStop(1, '#13233D');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.lineWidth = 0.8;
    const gridOffset = -(world.cameraX * 0.18) % 24;
    for (let gx = gridOffset; gx < viewW; gx += 24) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, viewH);
      ctx.stroke();
    }
    for (let gy = 24; gy < viewH; gy += 24) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(viewW, gy);
      ctx.stroke();
    }

    const pillarSpan = 96;
    const pillarOffset = -(world.cameraX * 0.32) % pillarSpan;
    for (let x = pillarOffset - 40; x < viewW + 96; x += pillarSpan) {
      const pGrad = ctx.createLinearGradient(x, 0, x + 20, 0);
      pGrad.addColorStop(0, '#0F172A');
      pGrad.addColorStop(0.3, '#1E293B');
      pGrad.addColorStop(0.75, '#334155');
      pGrad.addColorStop(1, '#0F172A');
      ctx.fillStyle = pGrad;
      ctx.fillRect(x, 0, 20, viewH);

      ctx.fillStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.fillRect(x + 9, 0, 2, viewH);

      const beaconX = x + 52;
      const beaconY = 64;
      const pulse = 0.5 + 0.5 * Math.sin(world.elapsed * 5 + x * 0.1);
      const glow = ctx.createRadialGradient(beaconX, beaconY, 1, beaconX, beaconY, 18 + pulse * 4);
      glow.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
      glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(beaconX, beaconY, 22, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#334155';
      ctx.beginPath();
      ctx.roundRect(beaconX - 3, beaconY - 7, 6, 14, 2);
      ctx.fill();

      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.roundRect(beaconX - 1.5, beaconY - 5, 3, 10, 1);
      ctx.fill();

      ctx.fillStyle = '#E0F2FE';
      ctx.fillRect(beaconX - 0.7, beaconY - 3, 1.4, 6);
    }
  }
}

function drawGroundTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  aboveIsGround: boolean,
  cavern: boolean
): void {
  const s = TILE_SIZE + 0.4;
  ctx.fillStyle = cavern ? '#1E293B' : '#334155';
  ctx.fillRect(x, y, s, s);

  ctx.fillStyle = cavern ? '#27364B' : '#475569';
  ctx.beginPath();
  ctx.roundRect(x + 1, y + (aboveIsGround ? 1.2 : 4.5), 14, aboveIsGround ? 6.2 : 3.2, 1.2);
  ctx.roundRect(x + 1, y + 9, 6.2, 5.8, 1.2);
  ctx.roundRect(x + 8.6, y + 9, 6.4, 5.8, 1.2);
  ctx.fill();

  ctx.strokeStyle = cavern ? '#090F1E' : '#1E293B';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(x, y + 8.2);
  ctx.lineTo(x + s, y + 8.2);
  ctx.moveTo(x + 7.9, y + 8.2);
  ctx.lineTo(x + 7.9, y + s);
  ctx.stroke();

  if (!aboveIsGround) {
    ctx.fillStyle = cavern ? '#0284C7' : '#0D9488';
    ctx.fillRect(x, y, s, 4.2);
    ctx.fillStyle = cavern ? '#38BDF8' : '#2DD4BF';
    ctx.fillRect(x, y, s, 1.7);
    ctx.fillStyle = cavern ? '#E0F2FE' : '#CCFBF1';
    ctx.fillRect(x + 2, y + 0.4, 4.5, 0.8);
    ctx.fillRect(x + 10.5, y + 0.4, 3.5, 0.8);
  } else {
    ctx.fillStyle = cavern ? 'rgba(56, 189, 248, 0.2)' : 'rgba(148, 163, 184, 0.25)';
    ctx.fillRect(x + 2.5, y + 2.5, 1.4, 1.4);
    ctx.fillRect(x + 12.2, y + 11.2, 1.4, 1.4);
  }
}

function drawCrateTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  cavern: boolean
): void {
  const s = TILE_SIZE;
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(x, y, s, s, 2);
  ctx.fill();

  const body = cavern ? '#1E3A5F' : '#2563EB';
  const hi = cavern ? '#38BDF8' : '#60A5FA';
  const shade = cavern ? '#0F2544' : '#1D4ED8';

  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(x + 1.1, y + 1.1, s - 2.2, s - 2.2, 1.4);
  ctx.fill();

  ctx.fillStyle = shade;
  ctx.fillRect(x + 2.2, y + 8.5, s - 4.4, 5.2);

  ctx.fillStyle = hi;
  ctx.fillRect(x + 1.6, y + 1.6, s - 3.2, 1.4);
  ctx.fillRect(x + 1.6, y + 1.6, 1.2, s - 3.2);

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 2.5, y + 8);
  ctx.lineTo(x + s - 2.5, y + 8);
  ctx.moveTo(x + 8, y + 2.2);
  ctx.lineTo(x + 8, y + s - 2.2);
  ctx.stroke();

  ctx.fillStyle = '#E0F2FE';
  ctx.fillRect(x + 6.9, y + 6.9, 2.2, 2.2);
}

function drawSupplyNodeTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  elapsed: number,
  isPower: boolean
): void {
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * 6.5);

  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(x, y, TILE_SIZE, TILE_SIZE, 2.6);
  ctx.fill();

  const grad = ctx.createLinearGradient(x, y, x, y + TILE_SIZE);
  grad.addColorStop(0, '#F8FAFC');
  grad.addColorStop(0.52, '#E2E8F0');
  grad.addColorStop(1, '#94A3B8');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(x + 1.1, y + 1.1, TILE_SIZE - 2.2, TILE_SIZE - 2.2, 1.8);
  ctx.fill();

  const accent = isPower
    ? pulse > 0.5
      ? '#0EA5E9'
      : '#38BDF8'
    : pulse > 0.5
      ? '#0284C7'
      : '#2563EB';

  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(x + 3.2, y + 3.2, TILE_SIZE - 6.4, TILE_SIZE - 6.4, 1.4);
  ctx.fill();

  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(x + 8, y + 4.3);
  ctx.lineTo(x + 11.7, y + 8);
  ctx.lineTo(x + 8, y + 11.7);
  ctx.lineTo(x + 4.3, y + 8);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#E0F2FE';
  ctx.beginPath();
  ctx.arc(x + 8, y + 8, 1.35 + pulse * 0.35, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(x + 2, y + 2, 1.2, 1.2);
  ctx.fillRect(x + 12.8, y + 2, 1.2, 1.2);
  ctx.fillRect(x + 2, y + 12.8, 1.2, 1.2);
  ctx.fillRect(x + 12.8, y + 12.8, 1.2, 1.2);
}

function drawUsedBlockTile(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(x, y, TILE_SIZE, TILE_SIZE, 2.2);
  ctx.fill();

  const grad = ctx.createLinearGradient(x, y, x, y + TILE_SIZE);
  grad.addColorStop(0, '#64748B');
  grad.addColorStop(1, '#334155');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(x + 1.2, y + 1.2, TILE_SIZE - 2.4, TILE_SIZE - 2.4, 1.4);
  ctx.fill();

  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 4, y + 4, TILE_SIZE - 8, TILE_SIZE - 8);
}

function drawHardBlockTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  cavern: boolean
): void {
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);

  ctx.fillStyle = cavern ? '#64748B' : '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(x + 1, y + 1);
  ctx.lineTo(x + TILE_SIZE - 1, y + 1);
  ctx.lineTo(x + TILE_SIZE - 3.4, y + 3.4);
  ctx.lineTo(x + 3.4, y + 3.4);
  ctx.lineTo(x + 3.4, y + TILE_SIZE - 3.4);
  ctx.lineTo(x + 1, y + TILE_SIZE - 1);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = cavern ? '#1E293B' : '#475569';
  ctx.beginPath();
  ctx.moveTo(x + TILE_SIZE - 1, y + 1);
  ctx.lineTo(x + TILE_SIZE - 1, y + TILE_SIZE - 1);
  ctx.lineTo(x + 1, y + TILE_SIZE - 1);
  ctx.lineTo(x + 3.4, y + TILE_SIZE - 3.4);
  ctx.lineTo(x + TILE_SIZE - 3.4, y + TILE_SIZE - 3.4);
  ctx.lineTo(x + TILE_SIZE - 3.4, y + 3.4);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = cavern ? '#334155' : '#94A3B8';
  ctx.fillRect(x + 3.4, y + 3.4, TILE_SIZE - 6.8, TILE_SIZE - 6.8);

  ctx.fillStyle = cavern ? '#38BDF8' : '#2563EB';
  ctx.fillRect(x + 6.5, y + 6.5, 3, 3);
}

function drawConduitTile(
  ctx: CanvasRenderingContext2D,
  tile: number,
  x: number,
  y: number,
  cavern: boolean
): void {
  const dark = '#0F172A';
  const base = cavern ? '#334155' : '#64748B';
  const hi = cavern ? '#94A3B8' : '#E2E8F0';
  const midHi = cavern ? '#64748B' : '#CBD5E1';
  const shade = cavern ? '#1E293B' : '#475569';
  const trim = cavern ? '#38BDF8' : '#0EA5E9';

  if (tile === TileType.PipeTopLeft) {
    ctx.fillStyle = base;
    ctx.fillRect(x, y, TILE_SIZE + 0.4, TILE_SIZE);
    ctx.fillStyle = midHi;
    ctx.fillRect(x + 2, y + 1.4, 5.2, TILE_SIZE - 2.8);
    ctx.fillStyle = hi;
    ctx.fillRect(x + 3.2, y + 1.4, 2, TILE_SIZE - 2.8);
    ctx.fillStyle = trim;
    ctx.fillRect(x + 1.2, y + 5.5, TILE_SIZE - 1, 2.4);
    ctx.fillStyle = dark;
    ctx.fillRect(x, y, TILE_SIZE + 0.4, 1.4);
    ctx.fillRect(x, y + TILE_SIZE - 1.4, TILE_SIZE + 0.4, 1.4);
    ctx.fillRect(x, y, 1.4, TILE_SIZE);
  } else if (tile === TileType.PipeTopRight) {
    ctx.fillStyle = base;
    ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);
    ctx.fillStyle = shade;
    ctx.fillRect(x + 8.5, y + 1.4, 6, TILE_SIZE - 2.8);
    ctx.fillStyle = trim;
    ctx.fillRect(x, y + 5.5, TILE_SIZE - 1.4, 2.4);
    ctx.fillStyle = dark;
    ctx.fillRect(x, y, TILE_SIZE, 1.4);
    ctx.fillRect(x, y + TILE_SIZE - 1.4, TILE_SIZE, 1.4);
    ctx.fillRect(x + TILE_SIZE - 1.4, y, 1.4, TILE_SIZE);
  } else if (tile === TileType.PipeBodyLeft) {
    ctx.fillStyle = base;
    ctx.fillRect(x + 1.6, y, TILE_SIZE - 1.2, TILE_SIZE + 0.4);
    ctx.fillStyle = midHi;
    ctx.fillRect(x + 3.4, y, 4.4, TILE_SIZE + 0.4);
    ctx.fillStyle = hi;
    ctx.fillRect(x + 4.4, y, 1.8, TILE_SIZE + 0.4);
    ctx.fillStyle = dark;
    ctx.fillRect(x + 1.6, y, 1.3, TILE_SIZE + 0.4);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.fillRect(x + 2.8, y + 7.5, TILE_SIZE - 2.8, 1.2);
  } else if (tile === TileType.PipeBodyRight) {
    ctx.fillStyle = base;
    ctx.fillRect(x, y, TILE_SIZE - 1.6, TILE_SIZE + 0.4);
    ctx.fillStyle = shade;
    ctx.fillRect(x + 7.5, y, 5.6, TILE_SIZE + 0.4);
    ctx.fillStyle = dark;
    ctx.fillRect(x + TILE_SIZE - 2.9, y, 1.3, TILE_SIZE + 0.4);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    ctx.fillRect(x, y + 7.5, TILE_SIZE - 2.8, 1.2);
  }
}

function drawDataCrystal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radiusY: number,
  spinAngle: number
): void {
  const rx = Math.max(1.8, Math.abs(Math.cos(spinAngle)) * radiusY * 0.72);
  ctx.fillStyle = '#0C4A6E';
  ctx.beginPath();
  ctx.moveTo(cx, cy - radiusY - 0.9);
  ctx.lineTo(cx + rx + 0.9, cy);
  ctx.lineTo(cx, cy + radiusY + 0.9);
  ctx.lineTo(cx - rx - 0.9, cy);
  ctx.closePath();
  ctx.fill();

  const grad = ctx.createLinearGradient(cx - rx, cy - radiusY, cx + rx, cy + radiusY);
  grad.addColorStop(0, '#E0F2FE');
  grad.addColorStop(0.45, '#38BDF8');
  grad.addColorStop(1, '#0284C7');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx, cy - radiusY);
  ctx.lineTo(cx + rx, cy);
  ctx.lineTo(cx, cy + radiusY);
  ctx.lineTo(cx - rx, cy);
  ctx.closePath();
  ctx.fill();

  if (rx > 2.2) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.beginPath();
    ctx.moveTo(cx, cy - radiusY * 0.65);
    ctx.lineTo(cx + rx * 0.42, cy - radiusY * 0.05);
    ctx.lineTo(cx, cy + radiusY * 0.15);
    ctx.lineTo(cx - rx * 0.42, cy - radiusY * 0.05);
    ctx.closePath();
    ctx.fill();
  }
}

function drawTile(
  ctx: CanvasRenderingContext2D,
  tile: number,
  col: number,
  row: number,
  x: number,
  y: number,
  world: MarioWorldState
): void {
  const cavern = world.theme === 'cavern';

  switch (tile) {
    case TileType.Ground: {
      const aboveIsGround = row > 0 && world.tiles[row - 1][col] === TileType.Ground;
      drawGroundTile(ctx, x, y, aboveIsGround, cavern);
      break;
    }
    case TileType.Brick:
      drawCrateTile(ctx, x, y, cavern);
      break;
    case TileType.QuestionCoin:
      drawSupplyNodeTile(ctx, x, y, world.elapsed, false);
      break;
    case TileType.QuestionPower:
      drawSupplyNodeTile(ctx, x, y, world.elapsed, true);
      break;
    case TileType.UsedBlock:
      drawUsedBlockTile(ctx, x, y);
      break;
    case TileType.HardBlock:
      drawHardBlockTile(ctx, x, y, cavern);
      break;
    case TileType.PipeTopLeft:
    case TileType.PipeTopRight:
    case TileType.PipeBodyLeft:
    case TileType.PipeBodyRight:
      drawConduitTile(ctx, tile, x, y, cavern);
      break;
    case TileType.FlagPole: {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(x + 6, y, 4, TILE_SIZE + 0.4);
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(x + 7, y, 2, TILE_SIZE + 0.4);
      ctx.fillStyle = '#38BDF8';
      ctx.fillRect(x + 7.5, y + 6, 1, 4);
      break;
    }
    case TileType.FlagTop: {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(x + 6, y + 8, 4, 8.5);
      ctx.fillStyle = '#CBD5E1';
      ctx.fillRect(x + 7, y + 8, 2, 8.5);
      ctx.fillStyle = '#0C4A6E';
      ctx.beginPath();
      ctx.arc(x + 8, y + 6.5, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(x + 8, y + 6.5, 3.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#E0F2FE';
      ctx.beginPath();
      ctx.arc(x + 6.8, y + 5.2, 1.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case TileType.Coin: {
      const bob = Math.sin(world.elapsed * 4.8 + col * 0.7) * 1.4;
      drawDataCrystal(ctx, x + 8, y + 8 + bob, 5.6, world.elapsed * 4.5 + col * 0.6);
      break;
    }
    default:
      break;
  }
}

function drawAmcCitadel(
  ctx: CanvasRenderingContext2D,
  flagCol: number,
  cavern: boolean,
  elapsed: number
): void {
  const fx = (flagCol + 3) * TILE_SIZE;
  const groundY = 13 * TILE_SIZE;
  const body = cavern ? '#1E293B' : '#E2E8F0';
  const hi = cavern ? '#334155' : '#F8FAFC';
  const dark = '#0F172A';
  const accent = '#2563EB';

  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.roundRect(fx - 1, groundY - 49, 58, 49, [6, 6, 0, 0]);
  ctx.roundRect(fx + 10, groundY - 70, 36, 24, [5, 5, 0, 0]);
  ctx.fill();

  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(fx, groundY - 48, 56, 48, [5, 5, 0, 0]);
  ctx.roundRect(fx + 11, groundY - 69, 34, 22, [4, 4, 0, 0]);
  ctx.fill();

  ctx.fillStyle = hi;
  ctx.fillRect(fx + 2, groundY - 46, 52, 4);
  ctx.fillRect(fx + 13, groundY - 67, 30, 3);

  ctx.fillStyle = accent;
  ctx.fillRect(fx + 2, groundY - 38, 52, 2.5);
  ctx.fillRect(fx + 13, groundY - 58, 30, 2);

  ctx.fillStyle = dark;
  ctx.fillRect(fx + 27, groundY - 82, 2, 13);
  const pulse = 0.5 + 0.5 * Math.sin(elapsed * 6);
  ctx.fillStyle = pulse > 0.5 ? '#38BDF8' : '#0EA5E9';
  ctx.beginPath();
  ctx.arc(fx + 28, groundY - 83, 2.5, 0, Math.PI * 2);
  ctx.fill();

  const bayGrad = ctx.createLinearGradient(fx + 18, groundY - 26, fx + 38, groundY);
  bayGrad.addColorStop(0, '#0EA5E9');
  bayGrad.addColorStop(1, '#1E3A8A');
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.roundRect(fx + 16, groundY - 26, 24, 26, [12, 12, 0, 0]);
  ctx.fill();
  ctx.fillStyle = bayGrad;
  ctx.beginPath();
  ctx.roundRect(fx + 18, groundY - 24, 20, 24, [10, 10, 0, 0]);
  ctx.fill();

  ctx.fillStyle = 'rgba(224, 242, 254, 0.55)';
  ctx.fillRect(fx + 21, groundY - 20, 3, 18);
}

function drawPowerUp(
  ctx: CanvasRenderingContext2D,
  item: PowerUpEntity,
  elapsed: number
): void {
  const cx = item.x + 7;
  const cy = item.y + 7;

  if (item.kind === 'mushroom') {
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.roundRect(cx - 6.6, cy - 6.6, 13.2, 13.2, 3.6);
    ctx.fill();

    const grad = ctx.createLinearGradient(cx - 6, cy - 6, cx + 6, cy + 6);
    grad.addColorStop(0, '#34D399');
    grad.addColorStop(0.55, '#10B981');
    grad.addColorStop(1, '#047857');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(cx - 5.6, cy - 5.6, 11.2, 11.2, 2.8);
    ctx.fill();

    ctx.fillStyle = '#ECFDF5';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 3.6);
    ctx.lineTo(cx + 3.4, cy + 0.6);
    ctx.lineTo(cx + 1.4, cy + 0.6);
    ctx.lineTo(cx + 1.4, cy + 3.4);
    ctx.lineTo(cx - 1.4, cy + 3.4);
    ctx.lineTo(cx - 1.4, cy + 0.6);
    ctx.lineTo(cx - 3.4, cy + 0.6);
    ctx.closePath();
    ctx.fill();
  } else {
    const spin = elapsed * 5;
    const pulse = 0.5 + 0.5 * Math.sin(elapsed * 10);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 6.8, 3.4, spin, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#0C4A6E';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 6.6);
    ctx.lineTo(cx + 5.6, cy);
    ctx.lineTo(cx, cy + 6.6);
    ctx.lineTo(cx - 5.6, cy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = pulse > 0.5 ? '#38BDF8' : '#2563EB';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 5.4);
    ctx.lineTo(cx + 4.4, cy);
    ctx.lineTo(cx, cy + 5.4);
    ctx.lineTo(cx - 4.4, cy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(cx, cy, 1.8, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPatrolDrone(
  ctx: CanvasRenderingContext2D,
  enemy: EnemyEntity,
  cavern: boolean
): void {
  const cx = enemy.x + enemy.w * 0.5;
  const footY = enemy.y + enemy.h;

  const hullDark = '#0F172A';
  const hullMain = cavern ? '#334155' : '#475569';
  const hullHi = cavern ? '#64748B' : '#94A3B8';

  if (!enemy.alive && !enemy.flipped) {
    ctx.fillStyle = hullDark;
    ctx.beginPath();
    ctx.roundRect(cx - 8, footY - 4.8, 16, 4.8, 2);
    ctx.fill();
    ctx.fillStyle = hullMain;
    ctx.beginPath();
    ctx.roundRect(cx - 6.8, footY - 3.8, 13.6, 2.8, 1.4);
    ctx.fill();
    ctx.fillStyle = '#38BDF8';
    ctx.fillRect(cx - 4, footY - 2.9, 8, 1.1);
    return;
  }

  const step = Math.sin(enemy.animTimer * 13);
  const leftY = footY - 1.5 + Math.max(0, step) * -1.4;
  const rightY = footY - 1.5 + Math.max(0, -step) * -1.4;

  ctx.fillStyle = hullDark;
  ctx.beginPath();
  ctx.roundRect(cx - 6.4, leftY - 1.5, 4.8, 3, 1.2);
  ctx.roundRect(cx + 1.6, rightY - 1.5, 4.8, 3, 1.2);
  ctx.fill();

  ctx.fillStyle = hullDark;
  ctx.beginPath();
  ctx.roundRect(cx - 7.4, footY - 14.2, 14.8, 11.4, [6.5, 6.5, 3, 3]);
  ctx.fill();

  const domeGrad = ctx.createLinearGradient(cx, footY - 13.5, cx, footY - 3.5);
  domeGrad.addColorStop(0, hullHi);
  domeGrad.addColorStop(0.55, hullMain);
  domeGrad.addColorStop(1, '#1E293B');
  ctx.fillStyle = domeGrad;
  ctx.beginPath();
  ctx.roundRect(cx - 6.3, footY - 13.2, 12.6, 9.4, [5.5, 5.5, 2.2, 2.2]);
  ctx.fill();

  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(cx - 4.8, footY - 10, 9.6, 3.6, 1.6);
  ctx.fill();

  const scanX = Math.sin(enemy.animTimer * 6) * 1.8;
  ctx.fillStyle = '#F43F5E';
  ctx.beginPath();
  ctx.roundRect(cx - 3.6, footY - 9, 7.2, 1.6, 0.8);
  ctx.fill();
  ctx.fillStyle = '#FFE4E6';
  ctx.beginPath();
  ctx.arc(cx + scanX, footY - 8.2, 1.1, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#0F172A';
  ctx.fillRect(cx - 0.8, footY - 16.2, 1.6, 2.4);
  ctx.fillStyle = '#F43F5E';
  ctx.beginPath();
  ctx.arc(cx, footY - 16.4, 1.3, 0, Math.PI * 2);
  ctx.fill();
}

function drawShieldBot(
  ctx: CanvasRenderingContext2D,
  enemy: EnemyEntity,
  cavern: boolean
): void {
  const cx = enemy.x + enemy.w * 0.5;
  const footY = enemy.y + enemy.h;

  const armorDark = '#0F172A';
  const armorMain = cavern ? '#0284C7' : '#2563EB';
  const armorHi = cavern ? '#7DD3FC' : '#93C5FD';

  if (enemy.shellState !== 'walking') {
    const spinOffset =
      enemy.shellState === 'sliding-shell' ? ((enemy.animTimer * 40) % 10) - 5 : 0;

    ctx.fillStyle = armorDark;
    ctx.beginPath();
    ctx.roundRect(cx - 7.8, footY - 11.2, 15.6, 11.2, [6.5, 6.5, 3, 3]);
    ctx.fill();

    ctx.fillStyle = armorMain;
    ctx.beginPath();
    ctx.roundRect(cx - 6.7, footY - 10.1, 13.4, 8.8, [5.4, 5.4, 2.2, 2.2]);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cx - 6.5, footY - 9.8, 13, 8.2, 4);
    ctx.clip();
    ctx.fillStyle = armorHi;
    ctx.fillRect(cx - 2.2 + spinOffset, footY - 10, 3.2, 8.6);
    ctx.restore();

    ctx.fillStyle = '#E0F2FE';
    ctx.fillRect(cx - 6.6, footY - 3.6, 13.2, 1.8);
    return;
  }

  ctx.save();
  ctx.translate(cx, footY);
  ctx.scale(enemy.facing, 1);

  const stride = Math.sin(enemy.animTimer * 11) * 2.2;

  ctx.fillStyle = armorDark;
  ctx.beginPath();
  ctx.roundRect(-5.2 - stride * 0.5, -3.4, 4.4, 3.4, 1.4);
  ctx.roundRect(0.6 + stride * 0.5, -3.4, 4.4, 3.4, 1.4);
  ctx.fill();

  ctx.fillStyle = armorDark;
  ctx.beginPath();
  ctx.ellipse(-1.4, -9.8, 5.8, 6.4, -0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = armorMain;
  ctx.beginPath();
  ctx.ellipse(-1.4, -9.8, 4.8, 5.4, -0.22, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = armorHi;
  ctx.beginPath();
  ctx.ellipse(-2.5, -11.4, 1.9, 2.5, -0.22, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.roundRect(0.4, -12.6, 4.6, 8.6, 2);
  ctx.fill();

  ctx.fillStyle = armorDark;
  ctx.beginPath();
  ctx.roundRect(-0.2, -19.8, 8.6, 7.2, 3.2);
  ctx.fill();
  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath();
  ctx.roundRect(0.8, -18.8, 6.6, 5.2, 2.4);
  ctx.fill();

  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(3, -17.6, 4.4, 2.6, 1);
  ctx.fill();
  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(4.2, -16.9, 2.6, 1.2);

  ctx.restore();
}

function drawSnapClaw(ctx: CanvasRenderingContext2D, enemy: EnemyEntity): void {
  const clipH = Math.max(0, enemy.baseY - enemy.y);
  if (clipH <= 1) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(enemy.x - 3, enemy.y - 3, enemy.w + 6, clipH + 3);
  ctx.clip();

  const cx = enemy.x + enemy.w * 0.5;
  const topY = enemy.y;
  const chomp = 0.5 + 0.5 * Math.sin(enemy.animTimer * 10);

  ctx.fillStyle = '#1E293B';
  ctx.fillRect(cx - 2.8, topY + 11, 5.6, 14);
  ctx.fillStyle = '#94A3B8';
  ctx.fillRect(cx - 1.5, topY + 11, 3, 14);

  const jawGap = 0.14 + chomp * 0.45;
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.arc(cx, topY + 7.2, 7.2, -Math.PI * 0.5 + jawGap, Math.PI * 1.5 - jawGap);
  ctx.lineTo(cx, topY + 7.2);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#334155';
  ctx.beginPath();
  ctx.arc(cx, topY + 7.2, 6, -Math.PI * 0.5 + jawGap, Math.PI * 1.5 - jawGap);
  ctx.lineTo(cx, topY + 7.2);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#38BDF8';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, topY + 7.2);
  ctx.lineTo(cx - Math.sin(jawGap) * 5.8, topY + 7.2 - Math.cos(jawGap) * 5.8);
  ctx.moveTo(cx, topY + 7.2);
  ctx.lineTo(cx + Math.sin(jawGap) * 5.8, topY + 7.2 - Math.cos(jawGap) * 5.8);
  ctx.stroke();

  ctx.fillStyle = '#F43F5E';
  ctx.beginPath();
  ctx.arc(cx, topY + 7.8, 2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawEnemy(
  ctx: CanvasRenderingContext2D,
  enemy: EnemyEntity,
  cavern: boolean
): void {
  if (enemy.kind === 'piranha') {
    drawSnapClaw(ctx, enemy);
    return;
  }

  ctx.save();
  if (enemy.flipped) {
    const cx = enemy.x + enemy.w * 0.5;
    const cy = enemy.y + enemy.h * 0.5;
    ctx.translate(cx, cy);
    ctx.scale(1, -1);
    ctx.translate(-cx, -cy);
  }

  if (enemy.kind === 'goomba') {
    drawPatrolDrone(ctx, enemy, cavern);
  } else {
    drawShieldBot(ctx, enemy, cavern);
  }
  ctx.restore();
}

function drawAmcRunner(
  ctx: CanvasRenderingContext2D,
  hero: HeroEntity,
  phase: MarioWorldState['phase'],
  elapsed: number
): void {
  const dying = phase === 'dying';
  if (!dying && hero.invulnTimer > 0 && Math.floor(hero.invulnTimer * 18) % 2 === 0) {
    return;
  }

  const big = hero.power !== 'small';
  const plasma = hero.power === 'fire';
  const crouching = hero.crouching && big;
  const throwing = hero.attackAnimTimer > 0;
  const climbing = phase === 'flagpole';

  const outline = '#0F172A';
  const shellMain = plasma ? '#E0F2FE' : '#F8FAFC';
  const shellShade = plasma ? '#BAE6FD' : '#CBD5E1';
  const suitMain = plasma ? '#0284C7' : '#2563EB';
  const suitDark = plasma ? '#075985' : '#1E3A8A';
  const visorGlow = plasma ? '#FDE047' : '#38BDF8';
  const scarfColor = plasma ? '#0EA5E9' : '#38BDF8';

  const footX = hero.x + hero.w * 0.5;
  const footY = hero.y + hero.h;

  const moving = hero.grounded && Math.abs(hero.vx) > 6 && !dying && !climbing;
  const walkSin = moving ? Math.sin(hero.walkCycle * 4.6) : 0;
  const runTilt =
    dying || climbing
      ? 0
      : hero.skidding
        ? -0.18
        : moving
          ? Math.min(0.16, Math.abs(hero.vx) / 980)
          : 0;
  const bodyBob = moving
    ? Math.abs(Math.cos(hero.walkCycle * 4.6)) * 1.1
    : Math.sin(elapsed * 4.2) * 0.3;

  const legH = crouching ? 3.5 : big ? 8 : 4.5;
  const torsoH = crouching ? 6.2 : big ? 10 : 5.8;
  const headR = big ? 4.9 : 4.5;

  ctx.save();
  ctx.translate(footX, footY);
  ctx.scale(hero.facing * hero.scaleX, hero.scaleY);
  ctx.rotate(runTilt);

  const hipY = -legH - bodyBob * 0.5;
  const shoulderY = hipY - torsoH;
  const headY = shoulderY - headR * 0.86;

  const scarfWave = Math.sin(elapsed * 14 + hero.walkCycle * 3) * 1.6;
  const scarfLen = moving ? 7.8 : !hero.grounded ? 6.8 : 4.6;
  ctx.fillStyle = scarfColor;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(-2.4, shoulderY + 0.6);
  ctx.quadraticCurveTo(
    -2.4 - scarfLen * 0.55,
    shoulderY - 0.6 + scarfWave * 0.5,
    -2.4 - scarfLen,
    shoulderY + 1.4 + scarfWave
  );
  ctx.lineTo(-2.4 - scarfLen + 1.2, shoulderY + 3.4 + scarfWave);
  ctx.quadraticCurveTo(-2.4 - scarfLen * 0.45, shoulderY + 2.4, -1.6, shoulderY + 2.6);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  let backLegX = -1.6 - walkSin * 3.4;
  let frontLegX = 1.6 + walkSin * 3.4;
  let backLegLift = Math.max(0, -walkSin) * 1.6;
  let frontLegLift = Math.max(0, walkSin) * 1.6;

  if (!hero.grounded && !dying && !climbing) {
    backLegX = -3.4;
    frontLegX = 3.2;
    backLegLift = 1.6;
    frontLegLift = 3.2;
  } else if (hero.skidding) {
    backLegX = -2.2;
    frontLegX = 3.8;
    backLegLift = 0;
    frontLegLift = 0.6;
  } else if (crouching) {
    backLegX = -2.4;
    frontLegX = 2.6;
    backLegLift = 0;
    frontLegLift = 0;
  }

  ctx.strokeStyle = suitDark;
  ctx.lineWidth = big ? 3.3 : 2.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-1, hipY);
  ctx.lineTo(backLegX, -2.5 - backLegLift);
  ctx.stroke();

  ctx.fillStyle = outline;
  ctx.beginPath();
  ctx.roundRect(backLegX - 2.3, -3.5 - backLegLift, 5.4, 3.6, 1.6);
  ctx.fill();
  ctx.fillStyle = shellShade;
  ctx.beginPath();
  ctx.roundRect(backLegX - 1.5, -2.8 - backLegLift, 3.8, 2.2, 1);
  ctx.fill();

  const jumpingUp = !hero.grounded && hero.vy < 40 && !dying && !climbing;
  if (jumpingUp) {
    ctx.fillStyle = 'rgba(56, 189, 248, 0.8)';
    ctx.beginPath();
    ctx.moveTo(backLegX - 1, -backLegLift);
    ctx.lineTo(backLegX + 1.4, -backLegLift);
    ctx.lineTo(backLegX, 3.2 - backLegLift);
    ctx.closePath();
    ctx.fill();
  }

  let backArmStartX = -2;
  let backArmStartY = shoulderY + 1.5;
  let backArmX = -3.4 + walkSin * 2.6;
  let backArmY = shoulderY + 4.4;
  if (jumpingUp) {
    backArmStartX = 2.2;
    backArmStartY = shoulderY + 1.2;
    backArmX = 5.2;
    backArmY = headY - 2.8;
  } else if (dying) {
    backArmX = -5.4;
    backArmY = shoulderY - 2.4;
  } else if (!hero.grounded && !climbing) {
    backArmX = -4.8;
    backArmY = shoulderY - 0.6;
  }

  ctx.lineCap = 'round';
  ctx.strokeStyle = outline;
  ctx.lineWidth = big ? 4 : 3.2;
  ctx.beginPath();
  ctx.moveTo(backArmStartX, backArmStartY);
  ctx.lineTo(backArmX, backArmY);
  ctx.stroke();
  ctx.strokeStyle = suitDark;
  ctx.lineWidth = big ? 2.4 : 1.9;
  ctx.beginPath();
  ctx.moveTo(backArmStartX, backArmStartY);
  ctx.lineTo(backArmX, backArmY);
  ctx.stroke();

  ctx.fillStyle = outline;
  ctx.beginPath();
  ctx.roundRect(-5.1, shoulderY - 0.6, 10.2, torsoH + 1.8, 3);
  ctx.fill();

  ctx.fillStyle = shellMain;
  ctx.beginPath();
  ctx.roundRect(-4.2, shoulderY + 0.2, 8.4, torsoH + 0.4, 2.4);
  ctx.fill();

  ctx.fillStyle = suitMain;
  ctx.beginPath();
  ctx.roundRect(-4.2, shoulderY + torsoH * 0.42, 8.4, torsoH * 0.62, 2);
  ctx.fill();

  ctx.fillStyle = visorGlow;
  ctx.beginPath();
  ctx.moveTo(0.8, shoulderY + torsoH * 0.22);
  ctx.lineTo(2.4, shoulderY + torsoH * 0.36);
  ctx.lineTo(0.8, shoulderY + torsoH * 0.5);
  ctx.lineTo(-0.8, shoulderY + torsoH * 0.36);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = suitMain;
  ctx.lineWidth = big ? 3.5 : 2.9;
  ctx.beginPath();
  ctx.moveTo(1.2, hipY);
  ctx.lineTo(frontLegX, -2.5 - frontLegLift);
  ctx.stroke();

  ctx.fillStyle = outline;
  ctx.beginPath();
  ctx.roundRect(frontLegX - 2.1, -3.5 - frontLegLift, 5.6, 3.6, 1.6);
  ctx.fill();
  ctx.fillStyle = shellMain;
  ctx.beginPath();
  ctx.roundRect(frontLegX - 1.3, -2.8 - frontLegLift, 4, 2.2, 1);
  ctx.fill();

  ctx.fillStyle = outline;
  ctx.beginPath();
  ctx.roundRect(-headR - 0.9, headY - headR - 0.8, (headR + 0.9) * 2, headR * 2 + 1.2, headR);
  ctx.fill();

  ctx.fillStyle = shellMain;
  ctx.beginPath();
  ctx.roundRect(-headR, headY - headR, headR * 2, headR * 1.9, headR * 0.9);
  ctx.fill();

  ctx.fillStyle = suitMain;
  ctx.beginPath();
  ctx.roundRect(-headR * 0.82, headY - headR - 0.4, headR * 1.5, 2.2, 1.1);
  ctx.fill();

  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(-0.8, headY - 2.6, headR + 1.4, 4.4, 2);
  ctx.fill();

  if (dying) {
    ctx.strokeStyle = '#F43F5E';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(1.2, headY - 1.4);
    ctx.lineTo(3.2, headY + 0.6);
    ctx.moveTo(3.2, headY - 1.4);
    ctx.lineTo(1.2, headY + 0.6);
    ctx.stroke();
  } else {
    const blinking = Math.floor(elapsed * 3) % 15 === 14;
    ctx.fillStyle = visorGlow;
    if (blinking) {
      ctx.fillRect(0.6, headY - 0.5, 3.6, 0.8);
    } else {
      ctx.beginPath();
      ctx.roundRect(0.6, headY - 1.5, 1.4, 2.3, 0.6);
      ctx.roundRect(2.7, headY - 1.5, 1.4, 2.3, 0.6);
      ctx.fill();
    }
  }

  let frontArmStartX = 0.6;
  let frontArmStartY = shoulderY + 1.6;
  let frontArmX = moving ? 3.5 - walkSin * 3.1 : 2.8;
  let frontArmY = moving ? shoulderY + 4.1 - Math.abs(walkSin) * 0.6 : shoulderY + 4.4;

  if (throwing) {
    frontArmX = 7;
    frontArmY = shoulderY + 1.8;
  } else if (climbing) {
    frontArmX = 5.4;
    frontArmY = shoulderY - 1.2;
  } else if (dying) {
    frontArmX = 5.4;
    frontArmY = shoulderY - 2.4;
  } else if (jumpingUp) {
    frontArmStartX = -0.6;
    frontArmX = -4;
    frontArmY = shoulderY + 4.4;
  } else if (!hero.grounded) {
    frontArmX = 5;
    frontArmY = shoulderY + 0.6;
  }

  ctx.lineCap = 'round';
  ctx.strokeStyle = outline;
  ctx.lineWidth = big ? 4 : 3.2;
  ctx.beginPath();
  ctx.moveTo(frontArmStartX, frontArmStartY);
  ctx.lineTo(frontArmX, frontArmY);
  ctx.stroke();
  ctx.strokeStyle = suitMain;
  ctx.lineWidth = big ? 2.4 : 1.9;
  ctx.beginPath();
  ctx.moveTo(frontArmStartX, frontArmStartY);
  ctx.lineTo(frontArmX, frontArmY);
  ctx.stroke();

  ctx.fillStyle = shellMain;
  ctx.strokeStyle = outline;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.arc(frontArmX, frontArmY, 1.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  if (throwing) {
    ctx.fillStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.beginPath();
    ctx.arc(frontArmX + 2.4, frontArmY, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawHudShieldLife(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = '#1E3A8A';
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.62);
  ctx.lineTo(size * 0.56, -size * 0.34);
  ctx.lineTo(size * 0.44, size * 0.25);
  ctx.lineTo(0, size * 0.62);
  ctx.lineTo(-size * 0.44, size * 0.25);
  ctx.lineTo(-size * 0.56, -size * 0.34);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#2563EB';
  ctx.beginPath();
  ctx.moveTo(0, -size * 0.48);
  ctx.lineTo(size * 0.43, -size * 0.24);
  ctx.lineTo(size * 0.33, size * 0.19);
  ctx.lineTo(0, size * 0.47);
  ctx.lineTo(-size * 0.33, size * 0.19);
  ctx.lineTo(-size * 0.43, -size * 0.24);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#BAE6FD';
  ctx.beginPath();
  ctx.arc(0, -size * 0.04, size * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function renderMarioMainCanvas(
  ctx: CanvasRenderingContext2D,
  world: MarioWorldState,
  width: number,
  height: number
): void {
  const cavern = world.theme === 'cavern';
  const worldPixelH = world.rows * TILE_SIZE;
  const scale = height / worldPixelH;
  const viewW = width / scale;

  const targetCam = Math.max(
    0,
    Math.min(world.cols * TILE_SIZE - viewW, world.hero.x - viewW * 0.36)
  );
  if (world.phase === 'playing') {
    world.cameraX += (targetCam - world.cameraX) * 0.16;
  }

  const shakeMag = world.shake * world.shake * 5;
  const shakeX = shakeMag > 0.05 ? (Math.random() - 0.5) * 2 * shakeMag : 0;
  const shakeY = shakeMag > 0.05 ? (Math.random() - 0.5) * 2 * shakeMag : 0;

  ctx.save();
  ctx.scale(scale, scale);

  drawParallaxBackground(ctx, world, viewW, worldPixelH);

  ctx.save();
  ctx.translate(-Math.round(world.cameraX) + shakeX, shakeY);

  drawAmcCitadel(ctx, world.flagCol, cavern, world.elapsed);

  const startCol = Math.max(0, Math.floor(world.cameraX / TILE_SIZE) - 1);
  const endCol = Math.min(world.cols - 1, Math.ceil((world.cameraX + viewW) / TILE_SIZE) + 1);

  for (let r = 0; r < world.rows; r += 1) {
    for (let c = startCol; c <= endCol; c += 1) {
      const tile = world.tiles[r][c];
      if (tile === TileType.Empty) continue;
      let offsetY = 0;
      for (const bt of world.bumpingTiles) {
        if (bt.col === c && bt.row === r) {
          offsetY = bt.offsetY;
          break;
        }
      }
      drawTile(ctx, tile, c, r, c * TILE_SIZE, r * TILE_SIZE + offsetY, world);
    }
  }

  const flagX = world.flagCol * TILE_SIZE + 6;
  ctx.fillStyle = '#2563EB';
  ctx.beginPath();
  ctx.moveTo(flagX, world.flagY);
  ctx.lineTo(flagX - 14, world.flagY + 5);
  ctx.lineTo(flagX, world.flagY + 10);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#E0F2FE';
  ctx.beginPath();
  ctx.moveTo(flagX - 2.5, world.flagY + 3.2);
  ctx.lineTo(flagX - 7.5, world.flagY + 5);
  ctx.lineTo(flagX - 2.5, world.flagY + 6.8);
  ctx.closePath();
  ctx.fill();

  for (const item of world.powerUps) {
    if (item.active) {
      drawPowerUp(ctx, item, world.elapsed);
    }
  }

  for (const enemy of world.enemies) {
    if (enemy.x + enemy.w >= world.cameraX - 24 && enemy.x <= world.cameraX + viewW + 24) {
      drawEnemy(ctx, enemy, cavern);
    }
  }

  drawAmcRunner(ctx, world.hero, world.phase, world.elapsed);

  for (const fb of world.fireballs) {
    if (!fb.active) continue;
    const fx = fb.x + 3;
    const fy = fb.y + 3;
    const orb = ctx.createRadialGradient(fx, fy, 0.5, fx, fy, 4.4);
    orb.addColorStop(0, '#FFFFFF');
    orb.addColorStop(0.42, '#7DD3FC');
    orb.addColorStop(0.78, '#2563EB');
    orb.addColorStop(1, 'rgba(37, 99, 235, 0)');
    ctx.fillStyle = orb;
    ctx.beginPath();
    ctx.arc(fx, fy, 4.4, 0, Math.PI * 2);
    ctx.fill();
  }

  for (const p of world.particles) {
    if (!p.active) continue;
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  ctx.font = '700 7px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const pop of world.popups) {
    if (pop.isCoin) {
      drawDataCrystal(ctx, pop.x, pop.y, 4.4, world.elapsed * 14);
    } else {
      ctx.fillStyle = '#0F172A';
      ctx.fillText(pop.text, pop.x + 0.6, pop.y + 0.6);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillText(pop.text, pop.x, pop.y);
    }
  }

  ctx.restore();
  ctx.restore();

  if (world.phase === 'paused') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.48)';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.roundRect(width / 2 - 12, height / 2 - 16, 8, 32, 3);
    ctx.roundRect(width / 2 + 4, height / 2 - 16, 8, 32, 3);
    ctx.fill();
  }

  if (world.phase === 'gameover') {
    ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 26px "IBM Plex Mono", monospace';
    ctx.fillText(String(world.score).padStart(6, '0'), width / 2, height / 2 - 14);
    ctx.fillStyle = '#2563EB';
    ctx.beginPath();
    ctx.arc(width / 2, height / 2 + 26, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.moveTo(width / 2 - 4, height / 2 + 20);
    ctx.lineTo(width / 2 + 6, height / 2 + 26);
    ctx.lineTo(width / 2 - 4, height / 2 + 32);
    ctx.closePath();
    ctx.fill();
  }
}

export function renderMarioTopHud(
  ctx: CanvasRenderingContext2D,
  world: MarioWorldState,
  width: number,
  height: number
): void {
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  const midY = height / 2;
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 12px "IBM Plex Mono", monospace';
  ctx.textBaseline = 'middle';

  ctx.textAlign = 'left';
  ctx.fillText(String(world.score).padStart(6, '0'), 14, midY);

  const crystalX = width * 0.34;
  drawDataCrystal(ctx, crystalX, midY, 5.4, 0);
  ctx.fillStyle = '#0F172A';
  ctx.fillText(`×${String(world.coins).padStart(2, '0')}`, crystalX + 9, midY);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#2563EB';
  ctx.fillText(world.stageLabel, width * 0.61, midY);

  const lifeX = width * 0.77;
  drawHudShieldLife(ctx, lifeX - 6, midY, 8.8);
  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'left';
  ctx.fillText(`${world.lives}`, lifeX + 4, midY);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#334155';
  ctx.fillText(String(Math.ceil(world.timeLeft)).padStart(3, '0'), width - 14, midY);
}
