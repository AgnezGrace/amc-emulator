import {
  ALL_CONSOLE_MODELS,
  type AmcMemoryEnvelope,
  type AmcSaveEnvelope,
  type ConsoleModelId,
  type ControlLayoutConfig,
  type MemoryValidationResult,
  type SaveValidationResult,
  type SecurityRejectionReason,
} from '../types/amc';
import { clampLayout } from './layoutEngine';

export const MAX_SAVE_BYTES = 512 * 1024;
const CHECKSUM_PREFIX = 'AMC::MODULAR::INTEGRITY::2026::V1';
const models = new Set<string>(ALL_CONSOLE_MODELS);
const forbiddenKeys = new Set(['__proto__', 'constructor', 'prototype']);
const unsafeText = /<script\b|javascript\s*:|\bon(?:error|load|click|mouseover)\s*=/i;
const encoder = new TextEncoder();

export function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

export function isGameId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(id) && !forbiddenKeys.has(id);
}

export class MemoryError extends Error {
  constructor(readonly reason: SecurityRejectionReason) { super(reason); }
}

export function assertByteLimit(text: string): void {
  if (text.length > MAX_SAVE_BYTES || encoder.encode(text).length > MAX_SAVE_BYTES) {
    throw new MemoryError('PAYLOAD_TOO_LARGE');
  }
}

// The original V1/V2 ordering and checksum are part of the portable format.
// This public checksum detects corruption. Anyone can recompute it.
export function computeIntegrityChecksum(input: string): string {
  const salted = `${CHECKSUM_PREFIX}|${input}|${input.length}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let h3 = 0x9e3779b9;
  let h4 = 0x85ebca6b;

  for (let i = 0; i < salted.length; i += 1) {
    const code = salted.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((code << 5) | (code >>> 3)), 0x85ebca6b) >>> 0;
    h3 = Math.imul((h3 + code + i) ^ (h1 >>> 13), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (h2 >>> 16) ^ code, 0x27d4eb2d) >>> 0;
  }

  h1 = Math.imul(h1 ^ (h3 >>> 16), 0x85ebca6b) >>> 0;
  h2 = Math.imul(h2 ^ (h4 >>> 13), 0xc2b2ae35) >>> 0;
  h3 = Math.imul(h3 ^ (h1 >>> 15), 0x27d4eb2d) >>> 0;
  h4 = Math.imul(h4 ^ (h2 >>> 16), 0x165667b1) >>> 0;

  return [h1, h2, h3, h4].map((part) => part.toString(16).padStart(8, '0')).join('');
}

export type CreateSaveParams = {
  gameId: string;
  consoleModel: ConsoleModelId;
  playerCount: number;
  payload: Record<string, unknown>;
  layout: ControlLayoutConfig;
  timestamp?: number;
};

export type CreateMemoryCardParams = {
  games: Record<string, Record<string, unknown>>;
  layouts: Partial<Record<ConsoleModelId, ControlLayoutConfig>>;
  timestamp?: number;
};

export function canonicalJson(value: unknown): string {
  let nodes = 0;
  let chars = 0;
  function visit(item: unknown, depth: number): unknown {
    if (++nodes > 65536 || depth > 12) throw new MemoryError('PAYLOAD_TOO_LARGE');
    if (typeof item === 'string') {
      chars += item.length;
      if (chars > MAX_SAVE_BYTES) throw new MemoryError('PAYLOAD_TOO_LARGE');
      if (unsafeText.test(item)) throw new MemoryError('UNSAFE_CONTENT');
      return item;
    }
    if (item === null || typeof item === 'boolean') return item;
    if (typeof item === 'number' && Number.isFinite(item) && Math.abs(item) <= Number.MAX_SAFE_INTEGER) return item;
    if (Array.isArray(item)) {
      if (item.length > 65536 - nodes) throw new MemoryError('PAYLOAD_TOO_LARGE');
      return Array.from(item, entry => visit(entry, depth + 1));
    }
    if (!isRecord(item)) throw new MemoryError('MALFORMED_STRUCTURE');
    const result: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(item).sort()) {
      if (forbiddenKeys.has(key) || unsafeText.test(key)) throw new MemoryError('UNSAFE_CONTENT');
      chars += key.length;
      if (chars > MAX_SAVE_BYTES) throw new MemoryError('PAYLOAD_TOO_LARGE');
      result[key] = visit(item[key], depth + 1);
    }
    return result;
  }
  const text = JSON.stringify(visit(value, 0));
  assertByteLimit(text);
  return text;
}

function check(condition: unknown, reason: SecurityRejectionReason = 'MALFORMED_STRUCTURE'): asserts condition {
  if (!condition) throw new MemoryError(reason);
}

export function validLayout(raw: unknown): raw is ControlLayoutConfig {
  // Every shipped writer used clampLayout. Accept its optional fields and reject
  // values which would be discarded, coerced or truncated before checksumming.
  return isRecord(raw) && canonicalJson(raw) === canonicalJson(clampLayout(raw));
}

function validTimestamp(t: unknown): t is number {
  return typeof t === 'number' && Number.isSafeInteger(t) && t >= 0;
}

function validateEntries(games: unknown, layouts: unknown): void {
  check(isRecord(games) && isRecord(layouts));
  for (const [id, payload] of Object.entries(games)) {
    check(isGameId(id) && isRecord(payload));
  }
  for (const [model, layout] of Object.entries(layouts)) check(models.has(model) && validLayout(layout));
}

function checked<T extends object>(fields: T): T & { checksum: string } {
  const checksum = computeIntegrityChecksum(canonicalJson(fields));
  return { ...fields, checksum };
}

export function createAmcSaveEnvelope(params: CreateSaveParams): AmcSaveEnvelope {
  const timestamp = params.timestamp ?? Date.now();
  check(isGameId(params.gameId) && models.has(params.consoleModel) && isRecord(params.payload));
  check(validTimestamp(timestamp) && Number.isInteger(params.playerCount) && params.playerCount >= 1 && params.playerCount <= 4);
  return checked({ magic: 'AMC_SAVE_V1', version: 1, gameId: params.gameId, consoleModel: params.consoleModel,
    playerCount: params.playerCount, timestamp, payload: params.payload, layout: clampLayout(params.layout) } as const);
}

export function createAmcMemoryEnvelope(params: CreateMemoryCardParams): AmcMemoryEnvelope {
  const timestamp = params.timestamp ?? Date.now();
  check(validTimestamp(timestamp));
  validateEntries(params.games, params.layouts);
  return checked({ magic: 'AMC_MEMORY_V2', version: 2, timestamp, games: params.games, layouts: params.layouts } as const);
}

function serialize(envelope: AmcMemoryEnvelope | AmcSaveEnvelope): string {
  const pretty = JSON.stringify(envelope, null, 2);
  if (pretty.length <= MAX_SAVE_BYTES && encoder.encode(pretty).length <= MAX_SAVE_BYTES) return pretty;
  const compact = JSON.stringify(envelope);
  assertByteLimit(compact);
  return compact;
}

export const serializeAmcSave = (params: CreateSaveParams): string => serialize(createAmcSaveEnvelope(params));
export const serializeAmcMemoryCard = (params: CreateMemoryCardParams): string => serialize(createAmcMemoryEnvelope(params));

function parseCard(text: string, fileName: string): Record<string, unknown> {
  check(fileName.toLowerCase().endsWith('.amc'), 'INVALID_EXTENSION');
  assertByteLimit(text);
  const value: unknown = JSON.parse(text);
  check(isRecord(value));
  return value;
}

function verify(card: Record<string, unknown>, keys: string[]): void {
  check(Object.keys(card).length === keys.length + 1 && keys.every(k => Object.hasOwn(card, k)));
  const { checksum, ...fields } = card;
  check(typeof checksum === 'string' && /^[a-f0-9]{32}$/.test(checksum));
  check(computeIntegrityChecksum(canonicalJson(fields)) === checksum, 'CHECKSUM_MISMATCH');
}

function readSingle(card: Record<string, unknown>, expectedGameId: unknown): AmcSaveEnvelope {
  check(card.magic === 'AMC_SAVE_V1');
  check(card.version === 1, 'UNSUPPORTED_VERSION');
  verify(card, ['magic', 'version', 'timestamp', 'gameId', 'consoleModel', 'playerCount', 'payload', 'layout']);
  const { gameId, consoleModel, playerCount, payload, layout, timestamp } = card;
  check(isGameId(gameId) && typeof consoleModel === 'string' && models.has(consoleModel));
  check(gameId === expectedGameId, 'GAME_MISMATCH');
  check(typeof playerCount === 'number' && Number.isInteger(playerCount) && playerCount >= 1 && playerCount <= 4);
  check(isRecord(payload) && validLayout(layout) && validTimestamp(timestamp));
  return { magic: 'AMC_SAVE_V1', version: 1, gameId, consoleModel: consoleModel as ConsoleModelId,
    playerCount, timestamp, payload, layout, checksum: card.checksum as string };
}

export function memoryFailure(error: unknown): SecurityRejectionReason {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return 'QUOTA_EXCEEDED';
  return error instanceof MemoryError ? error.reason : 'STORAGE_FAILURE';
}

export function validateAmcSaveFile(text: string, fileName: string, expectedGameId: string): SaveValidationResult {
  try {
    return { ok: true, envelope: readSingle(parseCard(text, fileName), expectedGameId) };
  } catch (error) {
    return { ok: false, reason: error instanceof MemoryError ? error.reason : 'MALFORMED_STRUCTURE' };
  }
}

export function validateAmcMemoryCard(text: string, fileName: string): MemoryValidationResult {
  try {
    const card = parseCard(text, fileName);
    if (card.magic === 'AMC_SAVE_V1') {
      const s = readSingle(card, card.gameId);
      return { ok: true, legacyModel: s.consoleModel, envelope: createAmcMemoryEnvelope({
        games: { [s.gameId]: s.payload }, layouts: { [s.consoleModel]: s.layout }, timestamp: s.timestamp,
      }) };
    }
    check(card.magic === 'AMC_MEMORY_V2', typeof card.magic === 'string' && /^AMC_(MEMORY|SAVE)_V\d+$/.test(card.magic)
      ? 'UNSUPPORTED_VERSION' : 'MALFORMED_STRUCTURE');
    check(card.version === 2, 'UNSUPPORTED_VERSION');
    verify(card, ['magic', 'version', 'timestamp', 'games', 'layouts']);
    check(validTimestamp(card.timestamp));
    validateEntries(card.games, card.layouts);
    return { ok: true, envelope: { magic: 'AMC_MEMORY_V2', version: 2, timestamp: card.timestamp,
      games: card.games as AmcMemoryEnvelope['games'], layouts: card.layouts as AmcMemoryEnvelope['layouts'],
      checksum: card.checksum as string } };
  } catch (error) {
    return { ok: false, reason: error instanceof MemoryError ? error.reason : 'MALFORMED_STRUCTURE' };
  }
}
