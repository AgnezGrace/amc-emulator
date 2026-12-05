import type { NightDefinition } from './types';

export const WORLD_HEIGHT = 360;
export const FLOOR_Y = 316;
export const CAT_WIDTH = 28;
export const CAT_HEIGHT = 22;

const NIGHT_ROOMS: readonly NightDefinition[] = [
  {
    theme: 'parlor',
    worldWidth: 680,
    quota: 4,
    door: { x: 88, y: 152, w: 66, h: 164 },
    hideout: { x: 586, y: FLOOR_Y, w: 74, h: 24 },
    spawnX: 556,
    windows: [
      { x: 214, y: 54, w: 112, h: 174, hasTreeBranch: true },
      { x: 564, y: 66, w: 94, h: 162, hasTreeBranch: false },
    ],
    curtains: [
      { x: 200, w: 38 },
      { x: 300, w: 38 },
      { x: 552, w: 34 },
    ],
    platforms: [
      { id: 'p1-lbook', x: 8, y: 190, w: 62, h: 10, style: 'bookshelf', bodyHeight: 126 },
      { id: 'p1-lstool', x: 22, y: 256, w: 54, h: 9, style: 'stool', bodyHeight: 60 },
      { id: 'p1-doorshelf', x: 80, y: 136, w: 84, h: 9, style: 'shelf' },
      { id: 'p1-teatable', x: 224, y: 268, w: 92, h: 9, style: 'table', bodyHeight: 48 },
      { id: 'p1-sill1', x: 202, y: 226, w: 136, h: 9, style: 'sill' },
      { id: 'p1-step', x: 342, y: 264, w: 52, h: 9, style: 'stool', bodyHeight: 52 },
      { id: 'p1-cabinet', x: 400, y: 192, w: 112, h: 10, style: 'cabinet', bodyHeight: 124 },
      { id: 'p1-cab-side', x: 506, y: 252, w: 52, h: 9, style: 'table', bodyHeight: 64 },
      { id: 'p1-boxes', x: 406, y: 158, w: 96, h: 9, style: 'box', bodyHeight: 34 },
      { id: 'p1-chand', x: 422, y: 106, w: 68, h: 9, style: 'chandelier' },
      { id: 'p1-sill2', x: 554, y: 228, w: 112, h: 9, style: 'sill' },
    ],
    foods: [
      { id: 'f1-1', kind: 'sardine', x: 270, y: 268, points: 100, weight: 1.0 },
      { id: 'f1-2', kind: 'sushi', x: 454, y: 158, points: 150, weight: 1.0 },
      { id: 'f1-3', kind: 'salmon', x: 112, y: 136, points: 190, weight: 1.3 },
      { id: 'f1-4', kind: 'koi', x: 456, y: 106, points: 340, weight: 1.5 },
      { id: 'f1-5', kind: 'drumstick', x: 38, y: 190, points: 220, weight: 1.4 },
    ],
    breakables: [
      { id: 'b1-1', kind: 'teacup', x: 244, y: 268, w: 16, h: 16, shelfMinX: 224, shelfMaxX: 316, noiseImpact: 42, tint: '#E2E8F0' },
      { id: 'b1-2', kind: 'vase', x: 302, y: 226, w: 16, h: 24, shelfMinX: 202, shelfMaxX: 338, noiseImpact: 48, tint: '#93C5FD' },
      { id: 'b1-3', kind: 'clock', x: 146, y: 136, w: 18, h: 22, shelfMinX: 80, shelfMaxX: 164, noiseImpact: 52, tint: '#D97706' },
      { id: 'b1-4', kind: 'bottle', x: 532, y: 252, w: 14, h: 24, shelfMinX: 506, shelfMaxX: 558, noiseImpact: 46, tint: '#34D399' },
    ],
  },
  {
    theme: 'pantry',
    worldWidth: 720,
    quota: 5,
    door: { x: 604, y: 152, w: 66, h: 164 },
    hideout: { x: 24, y: FLOOR_Y, w: 74, h: 24 },
    spawnX: 112,
    windows: [
      { x: 142, y: 58, w: 104, h: 168, hasTreeBranch: false },
      { x: 428, y: 54, w: 108, h: 174, hasTreeBranch: true },
    ],
    curtains: [
      { x: 128, w: 36 },
      { x: 416, w: 38 },
      { x: 512, w: 36 },
    ],
    platforms: [
      { id: 'p2-stool1', x: 126, y: 264, w: 56, h: 9, style: 'stool', bodyHeight: 52 },
      { id: 'p2-sill1', x: 132, y: 226, w: 124, h: 9, style: 'sill' },
      { id: 'p2-shelf-l', x: 144, y: 172, w: 94, h: 9, style: 'shelf' },
      { id: 'p2-counter', x: 266, y: 236, w: 142, h: 10, style: 'counter', bodyHeight: 80 },
      { id: 'p2-midstep', x: 220, y: 274, w: 54, h: 9, style: 'stool', bodyHeight: 42 },
      { id: 'p2-upcab', x: 280, y: 180, w: 116, h: 9, style: 'shelf' },
      { id: 'p2-chand', x: 306, y: 124, w: 66, h: 9, style: 'chandelier' },
      { id: 'p2-sill2', x: 418, y: 228, w: 128, h: 9, style: 'sill' },
      { id: 'p2-table-r', x: 440, y: 272, w: 82, h: 9, style: 'table', bodyHeight: 44 },
      { id: 'p2-doorshelf', x: 594, y: 136, w: 86, h: 9, style: 'shelf' },
      { id: 'p2-rcab', x: 546, y: 192, w: 54, h: 9, style: 'cabinet', bodyHeight: 124 },
    ],
    foods: [
      { id: 'f2-1', kind: 'sardine', x: 312, y: 236, points: 100, weight: 1.0 },
      { id: 'f2-2', kind: 'drumstick', x: 368, y: 236, points: 220, weight: 1.4 },
      { id: 'f2-3', kind: 'sushi', x: 188, y: 172, points: 150, weight: 1.0 },
      { id: 'f2-4', kind: 'salmon', x: 482, y: 228, points: 190, weight: 1.3 },
      { id: 'f2-5', kind: 'koi', x: 338, y: 124, points: 360, weight: 1.6 },
      { id: 'f2-6', kind: 'salmon', x: 644, y: 136, points: 210, weight: 1.3 },
    ],
    breakables: [
      { id: 'b2-1', kind: 'bottle', x: 286, y: 236, w: 14, h: 24, shelfMinX: 266, shelfMaxX: 408, noiseImpact: 46, tint: '#34D399' },
      { id: 'b2-2', kind: 'teacup', x: 342, y: 236, w: 16, h: 16, shelfMinX: 266, shelfMaxX: 408, noiseImpact: 42, tint: '#FDE68A' },
      { id: 'b2-3', kind: 'vase', x: 316, y: 180, w: 16, h: 24, shelfMinX: 280, shelfMaxX: 396, noiseImpact: 48, tint: '#93C5FD' },
      { id: 'b2-4', kind: 'bottle', x: 446, y: 228, w: 14, h: 24, shelfMinX: 418, shelfMaxX: 546, noiseImpact: 46, tint: '#A78BFA' },
      { id: 'b2-5', kind: 'clock', x: 612, y: 136, w: 18, h: 22, shelfMinX: 594, shelfMaxX: 680, noiseImpact: 52, tint: '#D97706' },
    ],
  },
  {
    theme: 'study',
    worldWidth: 740,
    quota: 5,
    door: { x: 336, y: 152, w: 66, h: 164 },
    hideout: { x: 636, y: FLOOR_Y, w: 74, h: 24 },
    spawnX: 604,
    windows: [
      { x: 126, y: 56, w: 108, h: 170, hasTreeBranch: true },
      { x: 486, y: 56, w: 108, h: 170, hasTreeBranch: false },
    ],
    curtains: [
      { x: 114, w: 38 },
      { x: 210, w: 36 },
      { x: 474, w: 38 },
      { x: 570, w: 36 },
    ],
    platforms: [
      { id: 'p3-lbook', x: 16, y: 192, w: 86, h: 10, style: 'bookshelf', bodyHeight: 124 },
      { id: 'p3-lstool', x: 36, y: 262, w: 56, h: 9, style: 'stool', bodyHeight: 54 },
      { id: 'p3-lbox', x: 24, y: 156, w: 70, h: 9, style: 'box', bodyHeight: 36 },
      { id: 'p3-sill1', x: 116, y: 226, w: 128, h: 9, style: 'sill' },
      { id: 'p3-desk1', x: 242, y: 264, w: 82, h: 10, style: 'table', bodyHeight: 52 },
      { id: 'p3-mantel', x: 236, y: 182, w: 88, h: 9, style: 'mantel' },
      { id: 'p3-doorshelf', x: 326, y: 136, w: 88, h: 9, style: 'shelf' },
      { id: 'p3-chand', x: 336, y: 88, w: 68, h: 9, style: 'chandelier' },
      { id: 'p3-desk2', x: 416, y: 264, w: 80, h: 10, style: 'table', bodyHeight: 52 },
      { id: 'p3-sill2', x: 476, y: 226, w: 128, h: 9, style: 'sill' },
      { id: 'p3-rcab', x: 422, y: 182, w: 84, h: 9, style: 'shelf' },
      { id: 'p3-rstool', x: 556, y: 266, w: 52, h: 9, style: 'stool', bodyHeight: 50 },
    ],
    foods: [
      { id: 'f3-1', kind: 'sushi', x: 536, y: 226, points: 150, weight: 1.0 },
      { id: 'f3-2', kind: 'sardine', x: 284, y: 264, points: 110, weight: 1.0 },
      { id: 'f3-3', kind: 'drumstick', x: 180, y: 226, points: 230, weight: 1.4 },
      { id: 'f3-4', kind: 'salmon', x: 58, y: 156, points: 210, weight: 1.3 },
      { id: 'f3-5', kind: 'koi', x: 370, y: 88, points: 380, weight: 1.6 },
      { id: 'f3-6', kind: 'sardine', x: 462, y: 182, points: 140, weight: 1.0 },
    ],
    breakables: [
      { id: 'b3-1', kind: 'vase', x: 506, y: 226, w: 16, h: 24, shelfMinX: 476, shelfMaxX: 604, noiseImpact: 48, tint: '#93C5FD' },
      { id: 'b3-2', kind: 'clock', x: 348, y: 136, w: 18, h: 22, shelfMinX: 326, shelfMaxX: 414, noiseImpact: 52, tint: '#D97706' },
      { id: 'b3-3', kind: 'teacup', x: 260, y: 264, w: 16, h: 16, shelfMinX: 242, shelfMaxX: 324, noiseImpact: 42, tint: '#E2E8F0' },
      { id: 'b3-4', kind: 'bottle', x: 146, y: 226, w: 14, h: 24, shelfMinX: 116, shelfMaxX: 244, noiseImpact: 46, tint: '#34D399' },
      { id: 'b3-5', kind: 'vase', x: 82, y: 192, w: 16, h: 24, shelfMinX: 16, shelfMaxX: 102, noiseImpact: 50, tint: '#F472B6' },
    ],
  },
  {
    theme: 'grand',
    worldWidth: 760,
    quota: 6,
    door: { x: 88, y: 152, w: 66, h: 164 },
    hideout: { x: 656, y: FLOOR_Y, w: 74, h: 24 },
    spawnX: 622,
    windows: [
      { x: 204, y: 52, w: 112, h: 174, hasTreeBranch: true },
      { x: 468, y: 52, w: 112, h: 174, hasTreeBranch: true },
    ],
    curtains: [
      { x: 190, w: 38 },
      { x: 292, w: 36 },
      { x: 456, w: 38 },
      { x: 556, w: 36 },
    ],
    platforms: [
      { id: 'p4-lbook', x: 10, y: 190, w: 62, h: 10, style: 'bookshelf', bodyHeight: 126 },
      { id: 'p4-lstool', x: 24, y: 256, w: 54, h: 9, style: 'stool', bodyHeight: 60 },
      { id: 'p4-doorshelf', x: 80, y: 136, w: 86, h: 9, style: 'shelf' },
      { id: 'p4-t1', x: 204, y: 266, w: 86, h: 9, style: 'table', bodyHeight: 50 },
      { id: 'p4-sill1', x: 194, y: 224, w: 132, h: 9, style: 'sill' },
      { id: 'p4-cab', x: 342, y: 188, w: 110, h: 10, style: 'cabinet', bodyHeight: 128 },
      { id: 'p4-cstep', x: 318, y: 260, w: 52, h: 9, style: 'stool', bodyHeight: 56 },
      { id: 'p4-cbox', x: 350, y: 154, w: 94, h: 9, style: 'box', bodyHeight: 34 },
      { id: 'p4-chand', x: 362, y: 104, w: 70, h: 9, style: 'chandelier' },
      { id: 'p4-sill2', x: 458, y: 224, w: 132, h: 9, style: 'sill' },
      { id: 'p4-t2', x: 486, y: 268, w: 88, h: 9, style: 'table', bodyHeight: 48 },
      { id: 'p4-rshelf', x: 596, y: 176, w: 76, h: 9, style: 'shelf' },
    ],
    foods: [
      { id: 'f4-1', kind: 'sardine', x: 530, y: 268, points: 110, weight: 1.0 },
      { id: 'f4-2', kind: 'sushi', x: 634, y: 176, points: 160, weight: 1.0 },
      { id: 'f4-3', kind: 'salmon', x: 396, y: 154, points: 200, weight: 1.3 },
      { id: 'f4-4', kind: 'koi', x: 396, y: 104, points: 400, weight: 1.6 },
      { id: 'f4-5', kind: 'drumstick', x: 256, y: 224, points: 230, weight: 1.4 },
      { id: 'f4-6', kind: 'salmon', x: 112, y: 136, points: 220, weight: 1.3 },
      { id: 'f4-7', kind: 'sushi', x: 40, y: 190, points: 180, weight: 1.1 },
    ],
    breakables: [
      { id: 'b4-1', kind: 'teacup', x: 504, y: 268, w: 16, h: 16, shelfMinX: 486, shelfMaxX: 574, noiseImpact: 42, tint: '#FDE68A' },
      { id: 'b4-2', kind: 'vase', x: 486, y: 224, w: 16, h: 24, shelfMinX: 458, shelfMaxX: 590, noiseImpact: 48, tint: '#93C5FD' },
      { id: 'b4-3', kind: 'bottle', x: 368, y: 188, w: 14, h: 24, shelfMinX: 342, shelfMaxX: 452, noiseImpact: 46, tint: '#34D399' },
      { id: 'b4-4', kind: 'vase', x: 220, y: 224, w: 16, h: 24, shelfMinX: 194, shelfMaxX: 326, noiseImpact: 48, tint: '#F472B6' },
      { id: 'b4-5', kind: 'clock', x: 146, y: 136, w: 18, h: 22, shelfMinX: 80, shelfMaxX: 166, noiseImpact: 52, tint: '#D97706' },
      { id: 'b4-6', kind: 'bottle', x: 608, y: 176, w: 14, h: 24, shelfMinX: 596, shelfMaxX: 672, noiseImpact: 46, tint: '#A78BFA' },
    ],
  },
];

export function getNightDefinition(night: number): NightDefinition {
  const safeNight = Math.max(1, Math.floor(night));
  const idx = (safeNight - 1) % NIGHT_ROOMS.length;
  return NIGHT_ROOMS[idx];
}
