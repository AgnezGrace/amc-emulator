import { TileType, type EnemySpawnDef, type LevelBlueprint } from './types';

function createEmptyGrid(rows: number, cols: number): number[][] {
  return Array.from({ length: rows }, () => Array<number>(cols).fill(TileType.Empty));
}

function fillGround(grid: number[][], startCol: number, endCol: number, groundRow: number): void {
  const rows = grid.length;
  for (let c = startCol; c <= endCol && c < grid[0].length; c += 1) {
    for (let r = groundRow; r < rows; r += 1) {
      grid[r][c] = TileType.Ground;
    }
  }
}

function placePipe(grid: number[][], col: number, groundRow: number, height: number): void {
  const topRow = groundRow - height;
  if (topRow < 0 || col + 1 >= grid[0].length) return;
  grid[topRow][col] = TileType.PipeTopLeft;
  grid[topRow][col + 1] = TileType.PipeTopRight;
  for (let r = topRow + 1; r < groundRow; r += 1) {
    grid[r][col] = TileType.PipeBodyLeft;
    grid[r][col + 1] = TileType.PipeBodyRight;
  }
}

function placeStairs(
  grid: number[][],
  startCol: number,
  groundRow: number,
  height: number,
  ascending: boolean
): void {
  for (let step = 0; step < height; step += 1) {
    const col = startCol + step;
    const colHeight = ascending ? step + 1 : height - step;
    for (let h = 1; h <= colHeight; h += 1) {
      const r = groundRow - h;
      if (r >= 0 && col < grid[0].length) {
        grid[r][col] = TileType.HardBlock;
      }
    }
  }
}

function placeFlagpole(grid: number[][], col: number, groundRow: number): void {
  grid[groundRow - 1][col] = TileType.HardBlock;
  for (let r = groundRow - 8; r < groundRow - 1; r += 1) {
    grid[r][col] = TileType.FlagPole;
  }
  grid[groundRow - 9][col] = TileType.FlagTop;
}

function buildOverworldStage(): LevelBlueprint {
  const rows = 15;
  const cols = 132;
  const g = 13;
  const grid = createEmptyGrid(rows, cols);

  fillGround(grid, 0, 44, g);
  fillGround(grid, 47, 74, g);
  fillGround(grid, 77, 131, g);

  grid[9][10] = TileType.QuestionCoin;
  grid[9][14] = TileType.Brick;
  grid[9][15] = TileType.QuestionPower;
  grid[9][16] = TileType.Brick;
  grid[9][17] = TileType.QuestionCoin;
  grid[9][18] = TileType.Brick;
  grid[5][16] = TileType.QuestionCoin;

  placePipe(grid, 23, g, 2);
  placePipe(grid, 31, g, 3);
  placePipe(grid, 39, g, 4);

  grid[8][45] = TileType.Coin;
  grid[7][46] = TileType.Coin;
  grid[8][47] = TileType.Coin;

  grid[9][52] = TileType.Brick;
  grid[9][53] = TileType.QuestionPower;
  grid[9][54] = TileType.Brick;
  grid[5][55] = TileType.Brick;
  grid[5][56] = TileType.Brick;
  grid[5][57] = TileType.Brick;
  grid[5][58] = TileType.Brick;
  grid[5][59] = TileType.QuestionCoin;
  grid[5][60] = TileType.Brick;

  for (let c = 56; c <= 59; c += 1) {
    grid[4][c] = TileType.Coin;
  }

  grid[9][66] = TileType.QuestionCoin;
  grid[9][69] = TileType.QuestionCoin;
  grid[9][72] = TileType.QuestionCoin;
  grid[5][69] = TileType.QuestionPower;

  placePipe(grid, 81, g, 3);

  grid[9][87] = TileType.Brick;
  grid[9][88] = TileType.Brick;
  grid[9][89] = TileType.QuestionCoin;
  grid[9][90] = TileType.Brick;

  placeStairs(grid, 95, g, 4, true);
  placeStairs(grid, 101, g, 4, false);

  grid[8][107] = TileType.Coin;
  grid[8][108] = TileType.Coin;
  grid[8][109] = TileType.Coin;

  placeStairs(grid, 111, g, 6, true);
  for (let h = 1; h <= 6; h += 1) {
    grid[g - h][117] = TileType.HardBlock;
  }

  const flagCol = 123;
  placeFlagpole(grid, flagCol, g);

  const enemies: EnemySpawnDef[] = [
    { kind: 'goomba', col: 17, row: 12 },
    { kind: 'goomba', col: 28, row: 12 },
    { kind: 'goomba', col: 36, row: 12 },
    { kind: 'piranha', col: 39, row: g - 4 },
    { kind: 'koopa', col: 54, row: 12 },
    { kind: 'goomba', col: 58, row: 4 },
    { kind: 'goomba', col: 63, row: 12 },
    { kind: 'goomba', col: 65, row: 12 },
    { kind: 'piranha', col: 81, row: g - 3 },
    { kind: 'koopa', col: 88, row: 12 },
    { kind: 'goomba', col: 91, row: 12 },
    { kind: 'goomba', col: 93, row: 12 },
  ];

  return {
    id: 'stage-1-1',
    label: '1-1',
    theme: 'overworld',
    cols,
    rows,
    spawnCol: 3,
    spawnRow: 12,
    flagCol,
    tiles: grid,
    enemies,
  };
}

function buildCavernStage(): LevelBlueprint {
  const rows = 15;
  const cols = 138;
  const g = 13;
  const grid = createEmptyGrid(rows, cols);

  fillGround(grid, 0, 26, g);
  fillGround(grid, 30, 56, g);
  fillGround(grid, 60, 82, g);
  fillGround(grid, 86, 137, g);

  for (let c = 0; c < cols - 16; c += 1) {
    if (c > 8 && c < 118) {
      grid[1][c] = TileType.Brick;
    }
  }

  grid[9][9] = TileType.QuestionPower;
  grid[9][10] = TileType.QuestionCoin;
  grid[9][11] = TileType.QuestionCoin;
  grid[9][12] = TileType.QuestionCoin;

  placeStairs(grid, 16, g, 3, true);
  grid[8][21] = TileType.Coin;
  grid[8][22] = TileType.Coin;
  placePipe(grid, 23, g, 2);

  grid[9][27] = TileType.HardBlock;
  grid[9][28] = TileType.HardBlock;
  grid[8][27] = TileType.Coin;
  grid[8][28] = TileType.Coin;

  grid[9][34] = TileType.Brick;
  grid[9][35] = TileType.Brick;
  grid[9][36] = TileType.QuestionCoin;
  grid[9][37] = TileType.Brick;
  grid[9][38] = TileType.Brick;
  grid[5][35] = TileType.Brick;
  grid[5][36] = TileType.QuestionPower;
  grid[5][37] = TileType.Brick;

  placePipe(grid, 44, g, 3);
  placePipe(grid, 51, g, 4);

  grid[9][57] = TileType.HardBlock;
  grid[9][58] = TileType.HardBlock;
  grid[8][57] = TileType.Coin;
  grid[8][58] = TileType.Coin;

  for (let c = 63; c <= 70; c += 1) {
    grid[9][c] = c === 66 ? TileType.QuestionPower : TileType.Brick;
    grid[8][c] = TileType.Coin;
  }

  placePipe(grid, 75, g, 3);

  grid[10][83] = TileType.HardBlock;
  grid[10][84] = TileType.HardBlock;
  grid[8][83] = TileType.Coin;
  grid[8][84] = TileType.Coin;

  placePipe(grid, 90, g, 2);
  grid[9][96] = TileType.Brick;
  grid[9][97] = TileType.QuestionCoin;
  grid[9][98] = TileType.Brick;
  placePipe(grid, 102, g, 3);

  placeStairs(grid, 114, g, 6, true);
  for (let h = 1; h <= 6; h += 1) {
    grid[g - h][120] = TileType.HardBlock;
  }

  const flagCol = 128;
  placeFlagpole(grid, flagCol, g);

  const enemies: EnemySpawnDef[] = [
    { kind: 'goomba', col: 13, row: 12 },
    { kind: 'goomba', col: 15, row: 12 },
    { kind: 'koopa', col: 36, row: 12 },
    { kind: 'goomba', col: 41, row: 12 },
    { kind: 'piranha', col: 44, row: g - 3 },
    { kind: 'goomba', col: 49, row: 12 },
    { kind: 'piranha', col: 51, row: g - 4 },
    { kind: 'koopa', col: 66, row: 12 },
    { kind: 'goomba', col: 69, row: 12 },
    { kind: 'goomba', col: 71, row: 12 },
    { kind: 'piranha', col: 75, row: g - 3 },
    { kind: 'koopa', col: 97, row: 12 },
    { kind: 'piranha', col: 102, row: g - 3 },
    { kind: 'goomba', col: 108, row: 12 },
    { kind: 'goomba', col: 110, row: 12 },
  ];

  return {
    id: 'stage-1-2',
    label: '1-2',
    theme: 'cavern',
    cols,
    rows,
    spawnCol: 3,
    spawnRow: 12,
    flagCol,
    tiles: grid,
    enemies,
  };
}

export const MARIO_LEVELS: readonly LevelBlueprint[] = [
  buildOverworldStage(),
  buildCavernStage(),
];

export function cloneBlueprintTiles(tiles: number[][]): number[][] {
  return tiles.map((row) => [...row]);
}
