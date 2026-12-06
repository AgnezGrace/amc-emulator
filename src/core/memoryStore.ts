import { ALL_CONSOLE_MODELS, type AmcGameDefinition, type ConsoleModelId, type ControlLayoutConfig } from '../types/amc';
import { acceptsCortexMemory } from './cortex';
import { assertByteLimit, canonicalJson, computeIntegrityChecksum, isGameId, isRecord, MemoryError,
  serializeAmcMemoryCard, validLayout, validateAmcMemoryCard } from './saveSecurity';
import { fields, integer, list } from './saveFields';

type Payload = Record<string, unknown>;
type Cartridge = Pick<AmcGameDefinition, 'id' | 'acceptsSave' | 'consoleModel' | 'legacyConsoleModels'>;
export type Slot = { key: string; accepts: (payload: Payload) => boolean };
type Copy = { text: string; checksum: string };
type Stored = { current: Copy; previous?: Copy };
export type Checkpoint = { payload?: Payload; revision: string | null; recovered: boolean };

const retired: Cartridge = {
  id: 'block-stack', consoleModel: 'arcade-rotate',
  acceptsSave: fields({ board: list(list(integer(0, 7), 10, 10), 18, 18) },
    { score: integer(), highScore: integer(), level: integer(1), lines: integer() }),
};

export function gameSlot(game: Cartridge): Slot {
  if (!isGameId(game.id)) throw new MemoryError('GAME_MISMATCH');
  return { key: 'amc:autosave:v1:' + game.id, accepts: game.acceptsSave };
}

export function layoutSlot(model: ConsoleModelId): Slot {
  if (!ALL_CONSOLE_MODELS.includes(model)) throw new MemoryError('GAME_MISMATCH');
  return { key: 'amc:layout:v1:' + model, accepts: validLayout };
}

export function cortexSlot(profile = 'default'): Slot {
  if (!isGameId(profile)) throw new MemoryError('GAME_MISMATCH');
  return { key: 'amc:cortex:v2:' + profile, accepts: acceptsCortexMemory };
}

function copy(slot: Slot, payload: unknown): Copy {
  const text = canonicalJson(payload);
  if (!isRecord(payload) || !slot.accepts(payload)) throw new MemoryError('MALFORMED_STRUCTURE');
  return { text, checksum: computeIntegrityChecksum(slot.key + '\n' + text) };
}

function decode(slot: Slot, raw: unknown): { payload: Payload; copy: Copy } {
  if (!isRecord(raw) || typeof raw.text !== 'string') throw new MemoryError('MALFORMED_STRUCTURE');
  assertByteLimit(raw.text);
  if (raw.checksum !== computeIntegrityChecksum(slot.key + '\n' + raw.text)) throw new MemoryError('CHECKSUM_MISMATCH');
  let payload: unknown;
  try { payload = JSON.parse(raw.text); } catch { throw new MemoryError('MALFORMED_STRUCTURE'); }
  if (!isRecord(payload) || canonicalJson(payload) !== raw.text || !slot.accepts(payload)) throw new MemoryError('MALFORMED_STRUCTURE');
  return { payload, copy: { text: raw.text, checksum: raw.checksum } };
}

function read(slot: Slot, stored: unknown): { payload?: Payload; copy?: Copy; recovered: boolean } {
  if (stored === undefined) {
    // This is the exact pre-migration key. Never delete it, including on quota errors.
    const text = window.localStorage.getItem(slot.key);
    if (text === null) return { recovered: false };
    assertByteLimit(text);
    let payload: Payload;
    try { payload = JSON.parse(text); } catch { throw new MemoryError('MALFORMED_STRUCTURE'); }
    return { payload, copy: copy(slot, payload), recovered: false };
  }
  if (!isRecord(stored)) throw new MemoryError('MALFORMED_STRUCTURE');
  try { return { ...decode(slot, stored.current), recovered: false }; }
  catch (error) {
    if (!stored.previous || (error instanceof MemoryError && error.reason === 'UNSUPPORTED_VERSION')) throw error;
    return { ...decode(slot, stored.previous), recovered: true };
  }
}

let opening: Promise<IDBDatabase> | undefined;
function database(): Promise<IDBDatabase> {
  if (!opening) {
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      const req = window.indexedDB.open('amc-memory', 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore('slots');
        req.result.createObjectStore('damaged');
      };
      req.onerror = () => reject(req.error);
      let blocked = false;
      req.onblocked = () => { blocked = true; reject(new MemoryError('STORAGE_FAILURE')); };
      req.onsuccess = () => {
        const db = req.result;
        if (blocked) { db.close(); return; }
        db.onversionchange = () => { db.close(); opening = undefined; };
        db.onclose = () => { opening = undefined; };
        resolve(db);
      };
    }).catch(error => { opening = undefined; throw error; });
  }
  return opening;
}

// Read, compare, and write in the same transaction. Successful put requests alone
// do not imply a durable commit: quota and abort errors can arrive afterwards.
async function transaction<T>(slots: Slot[], mode: IDBTransactionMode,
  perform: (values: unknown[], store: IDBObjectStore) => T): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = mode === 'readwrite'
      ? db.transaction(['slots', 'damaged'], mode, { durability: 'strict' })
      : db.transaction('slots', mode);
    const store = tx.objectStore('slots');
    const values: unknown[] = [];
    let remaining = slots.length;
    let result: T;
    let failure: unknown;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(failure ?? tx.error ?? new MemoryError('STORAGE_FAILURE'));
    const finish = () => {
      try { result = perform(values, store); }
      catch (error) { failure = error; tx.abort(); }
    };
    if (remaining === 0) finish();
    slots.forEach((slot, index) => {
      const request = store.get(slot.key);
      request.onsuccess = () => {
        values[index] = request.result;
        if (--remaining === 0) finish();
      };
    });
  });
}

export function readCheckpoint(slot: Slot): Promise<Checkpoint> {
  return transaction([slot], 'readonly', ([raw]) => {
    const state = read(slot, raw);
    return { payload: state.payload, revision: state.copy?.checksum ?? null, recovered: state.recovered };
  });
}

export async function saveCheckpoint(slot: Slot, payload: Payload, expected: string | null): Promise<string> {
  const next = copy(slot, payload);
  return transaction([slot], 'readwrite', ([raw], store) => {
    const old = read(slot, raw);
    if (raw !== undefined && old.copy?.text === next.text && !old.recovered) return next.checksum;
    if ((old.copy?.checksum ?? null) !== expected) throw new MemoryError('SAVE_CONFLICT');
    store.put({ current: next, previous: old.copy ?? next } satisfies Stored, slot.key);
    return next.checksum;
  });
}

export async function exportMemory(games: readonly Cartridge[]): Promise<string> {
  const cartridges = games.some(g => g.id === retired.id) ? games : [...games, retired];
  const slots = [...cartridges.map(gameSlot), ...ALL_CONSOLE_MODELS.map(layoutSlot)];
  return transaction(slots, 'readonly', values => {
    const gamesOut: Record<string, Payload> = {};
    const layouts: Partial<Record<ConsoleModelId, ControlLayoutConfig>> = {};
    slots.forEach((slot, i) => {
      const { payload } = read(slot, values[i]);
      if (!payload) return;
      if (i < cartridges.length) gamesOut[cartridges[i].id] = payload;
      else layouts[ALL_CONSOLE_MODELS[i - cartridges.length]] = payload as ControlLayoutConfig;
    });
    return serializeAmcMemoryCard({ games: gamesOut, layouts });
  });
}

export async function importMemory(text: string, filename: string, games: readonly Cartridge[],
  confirmReplace: () => boolean): Promise<boolean> {
  const parsed = validateAmcMemoryCard(text, filename);
  if (!parsed.ok) throw new MemoryError(parsed.reason);
  const installed = new Map([retired, ...games].map(g => [g.id, g]));
  const slots: Slot[] = [];
  const copies: Copy[] = [];
  function stage(slot: Slot, data: unknown) {
    slots.push(slot);
    copies.push(copy(slot, data));
  }
  for (const [id, data] of Object.entries(parsed.envelope.games)) {
    const game = installed.get(id);
    if (!game) throw new MemoryError('GAME_MISMATCH');
    if (parsed.legacyModel && parsed.legacyModel !== game.consoleModel &&
        !game.legacyConsoleModels?.includes(parsed.legacyModel)) throw new MemoryError('GAME_MISMATCH');
    stage(gameSlot(game), data);
  }
  for (const [model, layout] of Object.entries(parsed.envelope.layouts)) stage(layoutSlot(model as ConsoleModelId), layout);

  function inspect(slot: Slot, raw: unknown) {
    try {
      const old = read(slot, raw);
      return { previous: old.copy, recovered: old.recovered, damaged: false };
    } catch (error) {
      if (!(error instanceof MemoryError || error instanceof SyntaxError)) throw error;
      return { previous: undefined, recovered: false, damaged: true };
    }
  }
  const before = await transaction(slots, 'readonly', values => slots.map((slot, i) => inspect(slot, values[i])));
  const replacing = before.some((old, i) => old.damaged || (old.previous && old.previous.text !== copies[i].text));
  if (replacing && !confirmReplace()) return false;

  return transaction(slots, 'readwrite', (values, store) => {
    for (const [i, slot] of slots.entries()) {
      const old = inspect(slot, values[i]);
      if (old.previous?.checksum !== before[i].previous?.checksum || old.damaged !== before[i].damaged) {
        throw new MemoryError('SAVE_CONFLICT');
      }
      if (values[i] !== undefined && !old.recovered && old.previous?.text === copies[i].text) continue;
      // Explicit repair keeps an unreadable IndexedDB record for recovery.
      // An unreadable localStorage record already remains in its original key.
      if (old.damaged && values[i] !== undefined) store.transaction.objectStore('damaged').put(values[i], slot.key);
      store.put({ current: copies[i], previous: old.previous ?? copies[i] } satisfies Stored, slot.key);
    }
    return true;
  });
}
