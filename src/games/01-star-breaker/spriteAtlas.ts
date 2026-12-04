export const STAR_BREAKER_SHEET_URL =
  '/assets/aistudio/file_000000008618820790b9a9546a70ae72_818c44b8.png';

export const SHEET_WIDTH = 1536;
export const SHEET_HEIGHT = 1024;

export interface SpriteRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export type SpriteKey =
  | 'player0'
  | 'player1'
  | 'player2'
  | 'player3'
  | 'badgeSpeed'
  | 'badgePower'
  | 'badgeShield'
  | 'badgeHeal'
  | 'enemyScout0'
  | 'enemyScout1'
  | 'enemyScout2'
  | 'enemyDrone0'
  | 'enemyDrone1'
  | 'enemyDrone2'
  | 'enemyHeavy0'
  | 'enemyHeavy1'
  | 'enemyHeavy2'
  | 'shot1'
  | 'shot2'
  | 'shot3'
  | 'shot5'
  | 'shotOrb'
  | 'shotLaser'
  | 'shotMissile'
  | 'exp0'
  | 'exp1'
  | 'exp2'
  | 'exp3'
  | 'exp4'
  | 'exp5'
  | 'boss'
  | 'vfxCrescent'
  | 'vfxShield'
  | 'vfxFlare'
  | 'vfxBeam';

export const SPRITE_ATLAS: Record<SpriteKey, SpriteRect> = {
  player0: { x: 48, y: 34, w: 202, h: 250 },
  player1: { x: 264, y: 34, w: 202, h: 250 },
  player2: { x: 472, y: 34, w: 202, h: 250 },
  player3: { x: 690, y: 34, w: 203, h: 250 },

  badgeSpeed: { x: 990, y: 60, w: 98, h: 95 },
  badgePower: { x: 1118, y: 60, w: 100, h: 95 },
  badgeShield: { x: 1248, y: 60, w: 100, h: 94 },
  badgeHeal: { x: 1377, y: 60, w: 101, h: 95 },

  enemyScout0: { x: 946, y: 194, w: 157, h: 107 },
  enemyScout1: { x: 1127, y: 192, w: 157, h: 109 },
  enemyScout2: { x: 1309, y: 194, w: 177, h: 107 },

  enemyDrone0: { x: 935, y: 332, w: 130, h: 88 },
  enemyDrone1: { x: 1078, y: 331, w: 184, h: 90 },
  enemyDrone2: { x: 1296, y: 323, w: 200, h: 93 },

  enemyHeavy0: { x: 899, y: 465, w: 180, h: 140 },
  enemyHeavy1: { x: 1101, y: 466, w: 177, h: 139 },
  enemyHeavy2: { x: 1298, y: 465, w: 211, h: 150 },

  shot1: { x: 82, y: 339, w: 31, h: 94 },
  shot2: { x: 175, y: 342, w: 67, h: 95 },
  shot3: { x: 276, y: 336, w: 91, h: 102 },
  shot5: { x: 412, y: 325, w: 148, h: 110 },
  shotOrb: { x: 593, y: 337, w: 81, h: 77 },
  shotLaser: { x: 694, y: 297, w: 61, h: 162 },
  shotMissile: { x: 802, y: 314, w: 60, h: 142 },

  exp0: { x: 72, y: 529, w: 63, h: 62 },
  exp1: { x: 158, y: 513, w: 96, h: 81 },
  exp2: { x: 267, y: 488, w: 133, h: 121 },
  exp3: { x: 408, y: 460, w: 187, h: 164 },
  exp4: { x: 613, y: 485, w: 124, h: 117 },
  exp5: { x: 759, y: 520, w: 96, h: 68 },

  boss: { x: 14, y: 638, w: 594, h: 351 },

  vfxCrescent: { x: 674, y: 818, w: 150, h: 162 },
  vfxShield: { x: 879, y: 818, w: 166, h: 161 },
  vfxFlare: { x: 1073, y: 812, w: 166, h: 157 },
  vfxBeam: { x: 1273, y: 799, w: 152, h: 176 },
};

export const PLAYER_FRAMES: readonly SpriteKey[] = [
  'player0',
  'player1',
  'player2',
  'player3',
];

export const SCOUT_FRAMES: readonly SpriteKey[] = [
  'enemyScout0',
  'enemyScout1',
  'enemyScout2',
];

export const DRONE_FRAMES: readonly SpriteKey[] = [
  'enemyDrone0',
  'enemyDrone1',
  'enemyDrone2',
];

export const HEAVY_FRAMES: readonly SpriteKey[] = [
  'enemyHeavy0',
  'enemyHeavy1',
  'enemyHeavy2',
];

export const EXPLOSION_FRAMES: readonly SpriteKey[] = [
  'exp0',
  'exp1',
  'exp2',
  'exp3',
  'exp4',
  'exp5',
];

let cachedImage: HTMLImageElement | null = null;
let imageReady = false;

export function getStarBreakerSheet(): HTMLImageElement | null {
  if (typeof Image === 'undefined') {
    return null;
  }
  if (!cachedImage) {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      imageReady = img.naturalWidth > 0 && img.naturalHeight > 0;
    };
    img.onerror = () => {
      imageReady = false;
    };
    img.src = STAR_BREAKER_SHEET_URL;
    cachedImage = img;
    if (img.complete && img.naturalWidth > 0) {
      imageReady = true;
    }
  }
  return imageReady ? cachedImage : null;
}

export interface DrawSpriteOptions {
  rotation?: number;
  alpha?: number;
  flipX?: boolean;
  flipY?: boolean;
}

export function drawSprite(
  ctx: CanvasRenderingContext2D,
  sheet: HTMLImageElement,
  key: SpriteKey,
  cx: number,
  cy: number,
  targetW: number,
  targetH?: number,
  opts?: DrawSpriteOptions
): void {
  const rect = SPRITE_ATLAS[key];
  const drawW = targetW;
  const drawH = targetH ?? targetW * (rect.h / rect.w);
  const rotation = opts?.rotation ?? 0;
  const alpha = opts?.alpha ?? 1;
  const flipX = opts?.flipX ?? false;
  const flipY = opts?.flipY ?? false;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (alpha < 1) {
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  }
  ctx.translate(cx, cy);
  if (rotation !== 0) {
    ctx.rotate(rotation);
  }
  if (flipX || flipY) {
    ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  }
  ctx.drawImage(
    sheet,
    rect.x,
    rect.y,
    rect.w,
    rect.h,
    -drawW / 2,
    -drawH / 2,
    drawW,
    drawH
  );
  ctx.restore();
}
