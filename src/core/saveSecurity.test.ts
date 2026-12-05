import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeIntegrityChecksum,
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
    checksum: computeIntegrityChecksum('x'),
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

test('opens V1 and V2 fixtures written before the storage migration', () => {
  const payload = { best: 19, score: 7 };
  const layout = createDefaultLayout();
  const single = { magic: 'AMC_SAVE_V1', version: 1, gameId: 'pulse-hop', consoleModel: 'single-button',
    playerCount: 1, timestamp: 17, payload, layout, checksum: 'c9d2c970de7855d01d5b2f2193844cd5' };
  const multi = { magic: 'AMC_MEMORY_V2', version: 2, timestamp: 17, games: { 'pulse-hop': payload },
    layouts: {}, checksum: 'e9e8fa17cbf54666637d9ed69e126ebe' };
  for (const card of [single, multi]) {
    const parsed = validateAmcMemoryCard(JSON.stringify(card), 'old.AMC');
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.envelope.games['pulse-hop'], payload);
  }
});

test('checks UTF-8 bytes, nesting, node count and finite numbers before processing a card', () => {
  const raw = serializeAmcMemoryCard({ games: { example: { note: 'sample' } }, layouts: {} });
  for (const [field, reason] of [
    ['"' + '界'.repeat(180000) + '"', 'PAYLOAD_TOO_LARGE'],
    ['['.repeat(50) + '0' + ']'.repeat(50), 'PAYLOAD_TOO_LARGE'],
    [JSON.stringify(Array(66000).fill(0)), 'PAYLOAD_TOO_LARGE'],
    ['1e400', 'MALFORMED_STRUCTURE'], ['9007199254740992', 'MALFORMED_STRUCTURE'],
    ['{"\\u005f_proto__":0}', 'UNSAFE_CONTENT'],
  ]) {
    assert.deepEqual(validateAmcMemoryCard(raw.replace('"sample"', field), 'bad.amc'), { ok: false, reason });
  }
  assert.throws(() => serializeAmcMemoryCard({ games: { example: { value: NaN } }, layouts: {} }));
});

test('rejects unsupported versions, extra envelope fields and modified layout before clamping', () => {
  const raw = serializeAmcMemoryCard({ games: {}, layouts: { 'single-button': createDefaultLayout() } });
  const card = JSON.parse(raw);
  for (const changed of [{ ...card, version: 3 }, { ...card, magic: 'AMC_MEMORY_V3' }]) {
    assert.deepEqual(validateAmcMemoryCard(JSON.stringify(changed), 'bad.amc'), { ok: false, reason: 'UNSUPPORTED_VERSION' });
  }
  assert.equal(validateAmcMemoryCard(JSON.stringify({ ...card, spare: 3 }), 'bad.amc').ok, false);
  card.layouts['single-button'].mirrored = 0;
  assert.equal(validateAmcMemoryCard(JSON.stringify(card), 'bad.amc').ok, false);
});
