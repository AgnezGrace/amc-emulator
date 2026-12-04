import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createEmptyButtonRecord, type AmcInputState } from '../../types/amc';
import {
  createStarBreakerState,
  deserializeStarBreaker,
  serializeStarBreaker,
  spawnPowerUp,
  spawnWave,
  stepStarBreaker,
} from './engine';
import { SHEET_HEIGHT, SHEET_WIDTH, SPRITE_ATLAS, type SpriteKey } from './spriteAtlas';

function createInput(): {
  held: ReturnType<typeof createEmptyButtonRecord>;
  justPressed: ReturnType<typeof createEmptyButtonRecord>;
} & AmcInputState {
  return {
    held: createEmptyButtonRecord(),
    justPressed: createEmptyButtonRecord(),
  };
}

describe('Star Breaker sprite atlas and simulation', () => {
  it('defines valid non-empty atlas rects inside sheet boundaries', () => {
    const keys = Object.keys(SPRITE_ATLAS) as SpriteKey[];
    assert.equal(keys.length, 35);
    for (const key of keys) {
      const rect = SPRITE_ATLAS[key];
      assert.ok(rect.w > 0 && rect.h > 0, `${key} has positive size`);
      assert.ok(rect.x >= 0 && rect.y >= 0, `${key} starts inside sheet`);
      assert.ok(rect.x + rect.w <= SHEET_WIDTH, `${key} stays inside sheet width`);
      assert.ok(rect.y + rect.h <= SHEET_HEIGHT, `${key} stays inside sheet height`);
    }
  });

  it('upgrades weapon power, overdrive, shield, and lives via power-up badges', () => {
    const state = createStarBreakerState();
    const input = createInput();

    spawnPowerUp(state, state.px, state.py, 'power');
    stepStarBreaker(state, 0.016, input, () => 0.5);
    assert.equal(state.powerLevel, 2);

    spawnPowerUp(state, state.px, state.py, 'speed');
    stepStarBreaker(state, 0.016, input, () => 0.5);
    assert.ok(state.overdriveTimer > 7);

    spawnPowerUp(state, state.px, state.py, 'shield');
    stepStarBreaker(state, 0.016, input, () => 0.5);
    assert.equal(state.shieldActive, true);

    spawnPowerUp(state, state.px, state.py, 'heal');
    stepStarBreaker(state, 0.016, input, () => 0.5);
    assert.equal(state.lives, 4);
  });

  it('absorbs damage with active energy shield before losing a life', () => {
    const state = createStarBreakerState();
    state.shieldActive = true;
    state.invuln = 0;
    const livesBefore = state.lives;
    const enemyBullet = state.projectiles[0];
    enemyBullet.active = true;
    enemyBullet.friendly = false;
    enemyBullet.x = state.px;
    enemyBullet.y = state.py;
    enemyBullet.vx = 0;
    enemyBullet.vy = 0;
    enemyBullet.radius = 0.025;

    const sounds = stepStarBreaker(state, 0.016, createInput(), () => 0.5);
    assert.equal(sounds.shieldBreak, true);
    assert.equal(state.shieldActive, false);
    assert.equal(state.lives, livesBefore);
  });

  it('fires crescent wave on B and spawns boss on wave 3', () => {
    const state = createStarBreakerState();
    const input = createInput();
    input.justPressed.b = true;
    const sounds = stepStarBreaker(state, 0.016, input, () => 0.5);
    assert.equal(sounds.crescent, true);
    assert.ok(state.projectiles.some((p) => p.active && p.visual === 'vfxCrescent'));

    spawnWave(state, 3, () => 0.5);
    assert.equal(state.boss.active, true);
    assert.ok(state.boss.hp >= 60);
  });

  it('restarts cleanly after game over on any button press', () => {
    const state = createStarBreakerState();
    state.gameOver = true;
    state.gameOverLock = 0;
    state.lives = 0;
    state.score = 1200;

    const input = createInput();
    input.justPressed.a = true;
    stepStarBreaker(state, 0.016, input, () => 0.5);

    assert.equal(state.gameOver, false);
    assert.equal(state.lives, 3);
    assert.equal(state.score, 0);
  });

  it('serializes and deserializes state cleanly', () => {
    const state = createStarBreakerState();
    state.score = 2450;
    state.wave = 4;
    state.lives = 4;
    state.powerLevel = 3;
    state.weaponMode = 1;
    state.shieldActive = true;

    const saved = serializeStarBreaker(state);
    const restored = createStarBreakerState();
    assert.equal(deserializeStarBreaker(restored, saved, () => 0.5), true);
    assert.equal(restored.score, 2450);
    assert.equal(restored.wave, 4);
    assert.equal(restored.powerLevel, 3);
    assert.equal(restored.weaponMode, 1);
    assert.equal(restored.shieldActive, true);
  });
});

describe('Alpha in the regular formation', () => {
  function encounter(column = 0.5) {
    const state = createStarBreakerState();
    state.wave = 4;
    spawnWave(state, state.wave, () => column);
    const alpha = state.enemies.find(enemy => enemy.kind === 'alpha')!;
    return { state, alpha };
  }

  it('replaces one front-row scout from wave four, including on an old wave save', () => {
    const state = createStarBreakerState();
    for (const wave of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      spawnWave(state, wave, () => 0.5);
      const hasAlpha = wave >= 4 && wave % 3 !== 0;
      assert.equal(state.enemies.filter(e => e.kind === 'alpha').length, hasAlpha ? 1 : 0);
      if (hasAlpha) assert.equal(state.enemies.filter(e => e.kind === 'scout').length, 4);
      assert.equal(state.boss.active, wave % 3 === 0);
    }
    assert.ok(deserializeStarBreaker(state, { wave: 4, score: 2700 }));
    assert.equal(state.enemies.filter(e => e.kind === 'alpha').length, 1);
  });

  it('dodges an incoming shot, then takes ordinary damage where it lands', () => {
    const { state, alpha } = encounter();
    const startX = alpha.x;
    const input = createInput();
    Object.assign(state.projectiles[0], {
      active: true, friendly: true, x: startX, y: alpha.y + 0.21, vx: 0, vy: -1,
    });
    for (let frame = 0; frame < 16; frame++) stepStarBreaker(state, 1 / 60, input);
    assert.ok(Math.abs(alpha.x - startX) > 0.14);
    assert.equal(alpha.hp, 2);
    const landingX = alpha.x;
    for (let hit = 0; hit < 2; hit++) {
      Object.assign(state.projectiles[1], {
        active: true, friendly: true, x: landingX, y: alpha.y + 0.025, vx: 0, vy: -1,
      });
      stepStarBreaker(state, 1 / 60, input, () => 0.99);
      assert.equal(alpha.x, landingX);
    }
    assert.ok(!state.enemies.includes(alpha));
    assert.equal(state.score, 150);
  });

  it('ignores harmless shots and dodges inward at either edge', () => {
    for (const direction of [-1, 1]) {
      const { state, alpha } = encounter();
      const input = createInput();
      const shot = state.projectiles[0];
      for (const [friendly, vx, vy] of [[false, 0, -1], [true, 0, 1], [true, 1, -1]] as const) {
        Object.assign(shot, { active: true, friendly, x: alpha.x, y: alpha.y + 0.21, vx, vy });
        const wasX = alpha.x;
        stepStarBreaker(state, 1 / 60, input);
        assert.ok(Math.abs(alpha.x - wasX) < 0.005);
        assert.equal(alpha.dodge?.fromX, alpha.dodge?.toX);
      }
      alpha.x = direction < 0 ? 0.10 : 0.90;
      alpha.vx = direction * 0.12;
      const startX = alpha.x;
      Object.assign(shot, { active: true, friendly: true, x: startX, y: alpha.y + 0.21, vx: 0, vy: -1 });
      for (let frame = 0; frame < 16; frame++) stepStarBreaker(state, 1 / 60, input);
      assert.ok((startX - alpha.x) * direction > 0.14);
      assert.ok(alpha.x >= 0.09 && alpha.x <= 0.91);
    }
  });
});
