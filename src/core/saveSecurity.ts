import {
  ALL_CONSOLE_MODELS,
  type AmcMemoryEnvelope,
  type AmcSaveEnvelope,
  type ConsoleModelId,
  type ControlLayoutConfig,
  type MemoryValidationResult,
  type SaveValidationResult,
} from '../types/amc';
import { clampLayout } from './layoutEngine';

const MAX_SAVE_BYTES = 524288;
const INTEGRITY_SALT = 'AMC::MODULAR::INTEGRITY::2026::V1';

const VALID_CONSOLE_MODELS: ReadonlySet<string> = new Set<ConsoleModelId>(ALL_CONSOLE_MODELS);

const FORBIDDEN_PATTERNS: readonly RegExp[] = [
  /"__proto__"\s*:/i,
  /"constructor"\s*:/i,
  /"prototype"\s*:/i,
  /<script\b/i,
  /javascript\s*:/i,
  /\bon(?:error|load|click|mouseover)\s*=/i,
];

function canonicalizeValue(value: unknown, depth = 0): unknown {
  if (depth > 12) {
    throw new Error('DEPTH_LIMIT');
  }
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return 0;
    }
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    const keys = Object.keys(record).sort();
    for (const key of keys) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        throw new Error('UNSAFE_KEY');
      }
      sorted[key] = canonicalizeValue(record[key], depth + 1);
    }
    return sorted;
  }
  return null;
}

export function computeIntegritySignature(input: string): string {
  const salted = `${INTEGRITY_SALT}|${input}|${input.length}`;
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

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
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

export function createAmcSaveEnvelope(params: CreateSaveParams): AmcSaveEnvelope {
  const safeLayout = clampLayout(params.layout);
  const safePayload = canonicalizeValue(params.payload) as Record<string, unknown>;
  const unsigned = {
    magic: 'AMC_SAVE_V1' as const,
    version: 1 as const,
    gameId: params.gameId,
    consoleModel: params.consoleModel,
    playerCount: Math.max(1, Math.min(4, Math.round(params.playerCount))),
    timestamp: params.timestamp ?? Date.now(),
    payload: safePayload,
    layout: safeLayout,
  };
  const canonicalUnsigned = JSON.stringify(canonicalizeValue(unsigned));
  const checksum = computeIntegritySignature(canonicalUnsigned);
  return {
    ...unsigned,
    checksum,
  };
}

export function serializeAmcSave(params: CreateSaveParams): string {
  const envelope = createAmcSaveEnvelope(params);
  return JSON.stringify(envelope, null, 2);
}

export function createAmcMemoryEnvelope(params: CreateMemoryCardParams): AmcMemoryEnvelope {
  const safeGames: Record<string, Record<string, unknown>> = {};
  for (const [gameId, payload] of Object.entries(params.games)) {
    if (gameId && isPlainRecord(payload)) {
      safeGames[gameId] = canonicalizeValue(payload) as Record<string, unknown>;
    }
  }

  const safeLayouts: Partial<Record<ConsoleModelId, ControlLayoutConfig>> = {};
  for (const [modelKey, layout] of Object.entries(params.layouts)) {
    if (VALID_CONSOLE_MODELS.has(modelKey) && layout) {
      safeLayouts[modelKey as ConsoleModelId] = clampLayout(layout);
    }
  }

  const unsigned = {
    magic: 'AMC_MEMORY_V2' as const,
    version: 2 as const,
    timestamp: params.timestamp ?? Date.now(),
    games: safeGames,
    layouts: safeLayouts,
  };
  const canonicalUnsigned = JSON.stringify(canonicalizeValue(unsigned));
  const checksum = computeIntegritySignature(canonicalUnsigned);
  return {
    ...unsigned,
    checksum,
  };
}

export function serializeAmcMemoryCard(params: CreateMemoryCardParams): string {
  const envelope = createAmcMemoryEnvelope(params);
  return JSON.stringify(envelope, null, 2);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function containsUnsafeValues(value: unknown, depth = 0): boolean {
  if (depth > 12) {
    return true;
  }
  if (typeof value === 'string') {
    for (const pattern of FORBIDDEN_PATTERNS) {
      if (pattern.test(value)) {
        return true;
      }
    }
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => containsUnsafeValues(item, depth + 1));
  }
  if (isPlainRecord(value)) {
    for (const key of Object.keys(value)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
        return true;
      }
      if (containsUnsafeValues(value[key], depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

export function validateAmcSaveFile(
  rawText: string,
  fileName: string,
  expectedGameId: string
): SaveValidationResult {
  if (!fileName.toLowerCase().endsWith('.amc')) {
    return { ok: false, reason: 'INVALID_EXTENSION' };
  }

  if (rawText.length === 0 || rawText.length > MAX_SAVE_BYTES) {
    return { ok: false, reason: 'PAYLOAD_TOO_LARGE' };
  }

  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(rawText)) {
      return { ok: false, reason: 'UNSAFE_CONTENT' };
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, reason: 'MALFORMED_STRUCTURE' };
  }

  if (!isPlainRecord(parsed)) {
    return { ok: false, reason: 'MALFORMED_STRUCTURE' };
  }

  if (containsUnsafeValues(parsed)) {
    return { ok: false, reason: 'UNSAFE_CONTENT' };
  }

  const magic = parsed.magic;
  const version = parsed.version;
  const gameId = parsed.gameId;
  const consoleModel = parsed.consoleModel;
  const playerCount = parsed.playerCount;
  const timestamp = parsed.timestamp;
  const payload = parsed.payload;
  const layout = parsed.layout;
  const checksum = parsed.checksum;

  if (
    magic !== 'AMC_SAVE_V1' ||
    version !== 1 ||
    typeof gameId !== 'string' ||
    typeof consoleModel !== 'string' ||
    !VALID_CONSOLE_MODELS.has(consoleModel) ||
    typeof playerCount !== 'number' ||
    !Number.isInteger(playerCount) ||
    playerCount < 1 ||
    playerCount > 4 ||
    typeof timestamp !== 'number' ||
    !Number.isFinite(timestamp) ||
    !isPlainRecord(payload) ||
    !isPlainRecord(layout) ||
    typeof checksum !== 'string' ||
    !/^[a-f0-9]{32}$/.test(checksum)
  ) {
    return { ok: false, reason: 'MALFORMED_STRUCTURE' };
  }

  if (gameId !== expectedGameId) {
    return { ok: false, reason: 'GAME_MISMATCH' };
  }

  let normalizedLayout: ControlLayoutConfig;
  let canonicalUnsigned: string;
  try {
    normalizedLayout = clampLayout(layout as Partial<ControlLayoutConfig>);
    const unsigned = {
      magic,
      version,
      gameId,
      consoleModel: consoleModel as ConsoleModelId,
      playerCount,
      timestamp,
      payload,
      layout: normalizedLayout,
    };
    canonicalUnsigned = JSON.stringify(canonicalizeValue(unsigned));
  } catch {
    return { ok: false, reason: 'MALFORMED_STRUCTURE' };
  }

  const expectedChecksum = computeIntegritySignature(canonicalUnsigned);
  if (!constantTimeEquals(checksum, expectedChecksum)) {
    return { ok: false, reason: 'CHECKSUM_MISMATCH' };
  }

  return {
    ok: true,
    envelope: {
      magic: 'AMC_SAVE_V1',
      version: 1,
      gameId,
      consoleModel: consoleModel as ConsoleModelId,
      playerCount,
      timestamp,
      payload,
      layout: normalizedLayout,
      checksum,
    },
  };
}

export function validateAmcMemoryCard(
  rawText: string,
  fileName: string
): MemoryValidationResult {
  if (!fileName.toLowerCase().endsWith('.amc')) {
    return { ok: false, reason: 'INVALID_EXTENSION' };
  }

  if (rawText.length === 0 || rawText.length > MAX_SAVE_BYTES) {
    return { ok: false, reason: 'PAYLOAD_TOO_LARGE' };
  }

  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(rawText)) {
      return { ok: false, reason: 'UNSAFE_CONTENT' };
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, reason: 'MALFORMED_STRUCTURE' };
  }

  if (!isPlainRecord(parsed)) {
    return { ok: false, reason: 'MALFORMED_STRUCTURE' };
  }

  if (containsUnsafeValues(parsed)) {
    return { ok: false, reason: 'UNSAFE_CONTENT' };
  }

  if (parsed.magic === 'AMC_SAVE_V1' && typeof parsed.gameId === 'string') {
    const legacy = validateAmcSaveFile(rawText, fileName, parsed.gameId);
    if (!legacy.ok) {
      return legacy;
    }
    const migrated = createAmcMemoryEnvelope({
      games: { [legacy.envelope.gameId]: legacy.envelope.payload },
      layouts: { [legacy.envelope.consoleModel]: legacy.envelope.layout },
      timestamp: legacy.envelope.timestamp,
    });
    return { ok: true, envelope: migrated };
  }

  const magic = parsed.magic;
  const version = parsed.version;
  const timestamp = parsed.timestamp;
  const games = parsed.games;
  const layouts = parsed.layouts;
  const checksum = parsed.checksum;

  if (
    magic !== 'AMC_MEMORY_V2' ||
    version !== 2 ||
    typeof timestamp !== 'number' ||
    !Number.isFinite(timestamp) ||
    !isPlainRecord(games) ||
    !isPlainRecord(layouts) ||
    typeof checksum !== 'string' ||
    !/^[a-f0-9]{32}$/.test(checksum)
  ) {
    return { ok: false, reason: 'MALFORMED_STRUCTURE' };
  }

  const normalizedGames: Record<string, Record<string, unknown>> = {};
  for (const [gameId, entry] of Object.entries(games)) {
    if (!gameId || !isPlainRecord(entry)) {
      return { ok: false, reason: 'MALFORMED_STRUCTURE' };
    }
    normalizedGames[gameId] = entry;
  }

  const normalizedLayouts: Partial<Record<ConsoleModelId, ControlLayoutConfig>> = {};
  for (const [modelKey, layoutEntry] of Object.entries(layouts)) {
    if (!VALID_CONSOLE_MODELS.has(modelKey) || !isPlainRecord(layoutEntry)) {
      return { ok: false, reason: 'MALFORMED_STRUCTURE' };
    }
    normalizedLayouts[modelKey as ConsoleModelId] = clampLayout(
      layoutEntry as Partial<ControlLayoutConfig>
    );
  }

  let canonicalUnsigned: string;
  try {
    const unsigned = {
      magic: 'AMC_MEMORY_V2' as const,
      version: 2 as const,
      timestamp,
      games: normalizedGames,
      layouts: normalizedLayouts,
    };
    canonicalUnsigned = JSON.stringify(canonicalizeValue(unsigned));
  } catch {
    return { ok: false, reason: 'MALFORMED_STRUCTURE' };
  }

  const expectedChecksum = computeIntegritySignature(canonicalUnsigned);
  if (!constantTimeEquals(checksum, expectedChecksum)) {
    return { ok: false, reason: 'CHECKSUM_MISMATCH' };
  }

  return {
    ok: true,
    envelope: {
      magic: 'AMC_MEMORY_V2',
      version: 2,
      timestamp,
      games: normalizedGames,
      layouts: normalizedLayouts,
      checksum,
    },
  };
}
