import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIntegritySignature,
  serializeAmcMemoryCard,
  serializeAmcSave,
  validateAmcMemoryCard,
  validateAmcSaveFile,
} from './saveSecurity';
import { createDefaultLayout } from './layoutEngine';

test('valid .amc save round-trips and passes integrity verification', () => {
  const raw = serializeAmcSave({
    gameId: 'star-breaker',
    consoleModel: 'classic-dual',
    playerCount: 2,
    payload: { score: 1450, wave: 4, lives: 3 },
    layout: createDefaultLayout(),
    timestamp: 1764738000000,
  });

  const result = validateAmcSaveFile(raw, 'SAVE.amc', 'star-breaker');
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.envelope.gameId, 'star-breaker');
    assert.equal(result.envelope.playerCount, 2);
    assert.equal(result.envelope.payload.score, 1450);
  }
});

test('tampered score fails checksum verification', () => {
  const raw = serializeAmcSave({
    gameId: 'star-breaker',
    consoleModel: 'classic-dual',
    playerCount: 1,
    payload: { score: 200 },
    layout: createDefaultLayout(),
    timestamp: 1764738000000,
  });

  const tampered = raw.replace('"score": 200', '"score": 99999');
  const result = validateAmcSaveFile(tampered, 'SAVE.amc', 'star-breaker');
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'CHECKSUM_MISMATCH');
  }
});

test('wrong extension is rejected immediately', () => {
  const raw = serializeAmcSave({
    gameId: 'block-stack',
    consoleModel: 'arcade-rotate',
    playerCount: 1,
    payload: { score: 10 },
    layout: createDefaultLayout(),
  });
  const result = validateAmcSaveFile(raw, 'SAVE.json', 'block-stack');
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'INVALID_EXTENSION');
  }
});

test('prototype pollution and script payloads trigger UNSAFE_CONTENT', () => {
  const malicious = JSON.stringify({
    magic: 'AMC_SAVE_V1',
    version: 1,
    gameId: 'serpent-grid',
    consoleModel: 'dpad-only',
    playerCount: 1,
    timestamp: 1764738000000,
    payload: { note: '<script>alert(1)</script>' },
    layout: createDefaultLayout(),
    checksum: computeIntegritySignature('x'),
  });
  const result = validateAmcSaveFile(malicious, 'bad.amc', 'serpent-grid');
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'UNSAFE_CONTENT');
  }
});

test('save file from another game triggers GAME_MISMATCH', () => {
  const raw = serializeAmcSave({
    gameId: 'block-stack',
    consoleModel: 'arcade-rotate',
    playerCount: 1,
    payload: { score: 300 },
    layout: createDefaultLayout(),
  });
  const result = validateAmcSaveFile(raw, 'SAVE.amc', 'star-breaker');
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.reason, 'GAME_MISMATCH');
  }
});

test('global AMC memory card v2 round-trips all game saves and console layouts', () => {
  const raw = serializeAmcMemoryCard({
    games: {
      'pulse-hop': { score: 14, best: 28 },
      'super-jump': { stageIndex: 1, score: 4200 },
    },
    layouts: {
      'platformer-deck': {
        ...createDefaultLayout(),
        scale: 1.08,
        mirrored: true,
      },
    },
    timestamp: 1764739000000,
  });

  const result = validateAmcMemoryCard(raw, 'AMC_SAVE.amc');
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.envelope.magic, 'AMC_MEMORY_V2');
    assert.equal(result.envelope.games['pulse-hop']?.best, 28);
    assert.equal(result.envelope.games['super-jump']?.stageIndex, 1);
    assert.equal(result.envelope.layouts['platformer-deck']?.mirrored, true);
  }
});

test('tampered global memory card fails checksum and legacy v1 migrates cleanly', () => {
  const rawV2 = serializeAmcMemoryCard({
    games: { 'pulse-hop': { score: 5, best: 10 } },
    layouts: {},
    timestamp: 1764739000000,
  });
  const tamperedV2 = rawV2.replace('"best": 10', '"best": 999');
  const badRes = validateAmcMemoryCard(tamperedV2, 'AMC_SAVE.amc');
  assert.equal(badRes.ok, false);
  if (!badRes.ok) {
    assert.equal(badRes.reason, 'CHECKSUM_MISMATCH');
  }

  const rawV1 = serializeAmcSave({
    gameId: 'pulse-hop',
    consoleModel: 'single-button',
    playerCount: 1,
    payload: { score: 7, best: 19 },
    layout: createDefaultLayout(),
    timestamp: 1764738000000,
  });
  const migrated = validateAmcMemoryCard(rawV1, 'LEGACY_SAVE.amc');
  assert.equal(migrated.ok, true);
  if (migrated.ok) {
    assert.equal(migrated.envelope.games['pulse-hop']?.best, 19);
    assert.ok(migrated.envelope.layouts['single-button']);
  }
});
