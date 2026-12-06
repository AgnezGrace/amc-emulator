import { fields, integer, oneOf } from '../../core/saveFields';
import type { NeurophageSavePayload, NeurophageStats } from './types';

export const acceptsNeurophageSave = fields({
  version: oneOf(1),
  wins: integer(0, 1_000_000),
  losses: integer(0, 1_000_000),
  bestStreak: integer(0, 1_000_000),
  currentStreak: integer(0, 1_000_000),
  duelsPlayed: integer(0, 1_000_000),
});

export function createDefaultStats(): NeurophageStats {
  return {
    wins: 0,
    losses: 0,
    bestStreak: 0,
    currentStreak: 0,
    duelsPlayed: 0,
  };
}

export function serializeNeurophageStats(stats: NeurophageStats): NeurophageSavePayload {
  return {
    version: 1,
    wins: Math.max(0, Math.floor(stats.wins)),
    losses: Math.max(0, Math.floor(stats.losses)),
    bestStreak: Math.max(0, Math.floor(stats.bestStreak)),
    currentStreak: Math.max(0, Math.floor(stats.currentStreak)),
    duelsPlayed: Math.max(0, Math.floor(stats.duelsPlayed)),
  };
}

export function deserializeNeurophageStats(raw: Record<string, unknown>): NeurophageStats | null {
  if (!acceptsNeurophageSave(raw)) {
    return null;
  }
  const payload = raw as NeurophageSavePayload;
  return {
    wins: payload.wins,
    losses: payload.losses,
    bestStreak: payload.bestStreak,
    currentStreak: payload.currentStreak,
    duelsPlayed: payload.duelsPlayed,
  };
}
