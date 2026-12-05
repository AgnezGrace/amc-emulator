import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { indexedDB, IDBObjectStore } from 'fake-indexeddb';
import { createDefaultLayout } from './layoutEngine';
import { exportMemory, gameSlot, importMemory, layoutSlot, readCheckpoint, saveCheckpoint } from './memoryStore';
import { memoryFailure, serializeAmcMemoryCard, serializeAmcSave } from './saveSecurity';
import star from '../games/01-star-breaker';
import cat from '../games/02-cat-burglar';
import serpent from '../games/03-serpent-grid';
import chess from '../games/04-chess';
import pulse from '../games/05-pulse-hop';
import twin from '../games/06-twin-paddle';
import jump from '../games/07-super-jump';
import ludo from '../games/08-ludo';
import { Register, acceptsCashierSave } from '../games/09-kasir-ceria/register';

const cashier = { id: 'kasir-ceria', consoleModel: 'cashier-deck' as const, acceptsSave: acceptsCashierSave,
  createEngine: () => new Register() };

const games = [star, cat, serpent, chess, pulse, twin, jump, ludo, cashier];
const legacy = new Map<string, string>();
const slot = gameSlot(pulse);
const layout = createDefaultLayout();
const original = { score: 9, best: 32 };
const card = serializeAmcMemoryCard({ games: { 'pulse-hop': original, 'star-breaker': { wave: 5, score: 313 } },
  layouts: { 'single-button': layout } });
let db: IDBDatabase;

beforeEach(async () => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    indexedDB, localStorage: { getItem: (key: string) => legacy.get(key) ?? null },
  } });
  if (!db) {
    await readCheckpoint(slot);
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('amc-memory'); req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
    });
  }
  legacy.clear();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(['slots', 'damaged'], 'readwrite');
    tx.objectStore('slots').clear();
    tx.objectStore('damaged').clear();
    tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error);
  });
});

async function editStored(key: string, change: (record: { current: { text: string }; previous: { text: string } }) => void) {
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('slots', 'readwrite');
    const store = tx.objectStore('slots');
    const req = store.get(key);
    req.onsuccess = () => { change(req.result); store.put(req.result, key); };
    tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error);
  });
}

test('all installed cartridges round-trip their native serializers; retired Block Stack is portable', async () => {
  const payloads = Object.fromEntries(games.map(g => [g.id, g.createEngine({ playerCount: 1 }).serialize()]));
  payloads['block-stack'] = { score: 10, board: Array.from({ length: 18 }, () => Array(10).fill(0)) };
  const file = serializeAmcMemoryCard({ games: payloads, layouts: {} });
  assert.ok(await importMemory(file, 'all.amc', games, () => assert.fail('fresh slots')));
  assert.deepEqual(JSON.parse(await exportMemory(games)).games, payloads);
});

test('legacy localStorage is retained byte for byte; recovery uses the last verified revision', async () => {
  const bytes = JSON.stringify(original, null, 2);
  legacy.set(slot.key, bytes);
  const old = await readCheckpoint(slot);
  const rev = await saveCheckpoint(slot, { score: 11 }, old.revision);
  assert.notEqual(rev, old.revision);
  await editStored(slot.key, row => { row.current.text = '{"score":900}'; });
  assert.deepEqual(await readCheckpoint(slot), { payload: original, revision: old.revision, recovered: true });
  await saveCheckpoint(slot, { score: 14 }, old.revision);
  assert.equal((await readCheckpoint(slot)).payload?.score, 14);
  assert.equal(legacy.get(slot.key), bytes);
});

test('one invalid cartridge, mismatched V1 model or unknown ID rejects the whole import', async () => {
  legacy.set(slot.key, JSON.stringify(original));
  for (const input of [
    serializeAmcMemoryCard({ games: { 'pulse-hop': { score: 1 }, 'star-breaker': { score: 8, best: 19 } }, layouts: {} }),
    serializeAmcMemoryCard({ games: { 'pulse-hop': { score: 1 }, 'unknown-game': {} }, layouts: {} }),
    serializeAmcSave({ gameId: 'pulse-hop', playerCount: 1, consoleModel: 'classic-dual', layout, payload: original }),
    serializeAmcMemoryCard({ games: { 'kasir-ceria': { version: 99 } }, layouts: {} }),
  ]) {
    await assert.rejects(importMemory(input, 'bad.amc', games, () => assert.fail('validation must precede confirmation')));
    assert.deepEqual((await readCheckpoint(slot)).payload, original);
  }
});

test('a late abort after writes or quota on the second put commits no games or layouts', async t => {
  legacy.set(slot.key, JSON.stringify({ score: 100 }));
  for (const late of [false, true]) {
    let puts = 0;
    const put = IDBObjectStore.prototype.put;
    const fault = t.mock.method(IDBObjectStore.prototype, 'put', function(this: IDBObjectStore, value: unknown, key: IDBValidKey) {
      puts++;
      if (!late && puts === 2) throw new DOMException('Storage full', 'QuotaExceededError');
      const req = put.call(this, value, key);
      if (late && puts === 3) req.addEventListener('success', () => this.transaction.abort());
      return req;
    });
    await assert.rejects(importMemory(card, 'progress.amc', games, () => true), error =>
      memoryFailure(error) === (late ? 'STORAGE_FAILURE' : 'QUOTA_EXCEEDED'));
    fault.mock.restore();
    assert.equal(puts, late ? 3 : 2);
    assert.deepEqual((await readCheckpoint(slot)).payload, { score: 100 });
    assert.equal((await readCheckpoint(gameSlot(star))).payload, undefined);
    assert.equal((await readCheckpoint(layoutSlot('single-button'))).payload, undefined);
  }
  assert.ok(await importMemory(card, 'retry.amc', games, () => true));
  assert.deepEqual((await readCheckpoint(slot)).payload, original);
});

test('cancelling overwrite preserves data, importing merges unrelated slots and identical retries are silent', async () => {
  legacy.set(slot.key, JSON.stringify({ score: 77 }));
  const other = gameSlot(cat);
  await saveCheckpoint(other, { night: 4, score: 500 }, null);
  assert.equal(await importMemory(card, 'restore.amc', games, () => false), false);
  assert.deepEqual((await readCheckpoint(slot)).payload, { score: 77 });
  assert.ok(await importMemory(card, 'restore.amc', games, () => true));
  assert.ok(await importMemory(card, 'retry.amc', games, () => assert.fail('identical data')));
  assert.equal((await readCheckpoint(other)).payload?.night, 4);
});

test('stale concurrent saves cannot overwrite each other or imported progress', async () => {
  const competing = await Promise.allSettled([saveCheckpoint(slot, { score: 1 }, null), saveCheckpoint(slot, { score: 2 }, null)]);
  assert.equal(competing.filter(s => s.status === 'fulfilled').length, 1);
  const stale = await readCheckpoint(slot);
  await importMemory(card, 'restore.amc', games, () => true);
  await assert.rejects(saveCheckpoint(slot, { score: 0 }, stale.revision), { reason: 'SAVE_CONFLICT' });
  assert.deepEqual((await readCheckpoint(slot)).payload, original);
});

test('unreadable local data blocks autosaves and partial exports; explicit import can repair it', async () => {
  legacy.set(slot.key, '{');
  await assert.rejects(readCheckpoint(slot));
  await assert.rejects(exportMemory(games));
  await assert.rejects(saveCheckpoint(slot, { score: 0 }, null));
  assert.equal(await importMemory(card, 'repair.amc', games, () => false), false);
  assert.ok(await importMemory(card, 'repair.amc', games, () => true));
  assert.deepEqual((await readCheckpoint(slot)).payload, original);
  assert.equal(legacy.get(slot.key), '{');
});

test('import rechecks revisions after confirmation and rolls back all conflicting slots', async () => {
  const rev = await saveCheckpoint(slot, { score: 100 }, null);
  let concurrent: Promise<string> | undefined;
  await assert.rejects(importMemory(card, 'changed.amc', games, () => {
    concurrent = saveCheckpoint(slot, { score: 101 }, rev);
    return true;
  }), { reason: 'SAVE_CONFLICT' });
  await concurrent;
  assert.deepEqual((await readCheckpoint(slot)).payload, { score: 101 });
  assert.equal((await readCheckpoint(gameSlot(star))).payload, undefined);
});

test('a stored copy moved to another cartridge fails its slot-bound checksum', async () => {
  const other = gameSlot(twin);
  await saveCheckpoint(slot, { score: 5 }, null);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('slots', 'readwrite');
    const store = tx.objectStore('slots');
    const req = store.get(slot.key);
    req.onsuccess = () => store.put(req.result, other.key);
    tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error);
  });
  await assert.rejects(readCheckpoint(other), { reason: 'CHECKSUM_MISMATCH' });
  await assert.rejects(saveCheckpoint(other, { score: 0 }, null));
});

test('explicit repair retains an unreadable current and backup together', async () => {
  const rev = await saveCheckpoint(slot, { score: 12 }, null);
  await saveCheckpoint(slot, { score: 24 }, rev);
  await editStored(slot.key, row => { row.current.text = 'broken'; row.previous.text = 'also broken'; });
  await assert.rejects(readCheckpoint(slot));
  assert.ok(await importMemory(card, 'repair.amc', games, () => true));
  const damaged = await new Promise<{ current: { text: string }; previous: { text: string } }>((resolve, reject) => {
    const req = db.transaction('damaged').objectStore('damaged').get(slot.key);
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
  assert.equal(damaged.current.text, 'broken');
  assert.equal(damaged.previous.text, 'also broken');
  assert.deepEqual((await readCheckpoint(slot)).payload, original);
});

test('Serpent accepts the original dimensionless save and rejects a grid its engine would reset', async () => {
  const data = { segments: [{ x: 6, y: 4 }, { x: 5, y: 4 }], score: 27 };
  const make = (payload: typeof data & { gridCols?: number }) => serializeAmcMemoryCard({
    games: { 'serpent-grid': payload }, layouts: {},
  });
  assert.ok(await importMemory(make(data), 'old.amc', games, () => true));
  await assert.rejects(importMemory(make({ ...data, gridCols: 7 }), 'bad.amc', games, () => true));
  assert.deepEqual((await readCheckpoint(gameSlot(serpent))).payload, data);
});
