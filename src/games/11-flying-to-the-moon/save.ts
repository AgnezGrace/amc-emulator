import { fields, integer, list, oneOf } from '../../core/saveFields';
import { ACHIEVEMENTS, SCENARIO_PRESETS } from './config';
import type { AchievementId, FlightSaveData } from './types';

const VALID_ACHIEVEMENT_IDS = ACHIEVEMENTS.map((a) => a.id);

export const acceptsFlightSave = fields({
  version: oneOf(1),
  bestRating: integer(0, 10000),
  flightsCompleted: integer(0, 1_000_000),
  successfulLandings: integer(0, 1_000_000),
  selectedScenario: integer(0, SCENARIO_PRESETS.length - 1),
  achievements: list(oneOf(...VALID_ACHIEVEMENT_IDS), VALID_ACHIEVEMENT_IDS.length),
});

export function createDefaultFlightSave(): FlightSaveData {
  return {
    version: 1,
    bestRating: 0,
    flightsCompleted: 0,
    successfulLandings: 0,
    selectedScenario: 0,
    achievements: [],
  };
}

export function serializeFlightSave(data: FlightSaveData): FlightSaveData {
  const uniqueAch: AchievementId[] = [];
  for (const id of data.achievements) {
    if (VALID_ACHIEVEMENT_IDS.includes(id) && !uniqueAch.includes(id)) {
      uniqueAch.push(id);
    }
  }
  return {
    version: 1,
    bestRating: Math.max(0, Math.min(10000, Math.round(data.bestRating))),
    flightsCompleted: Math.max(0, Math.min(1_000_000, Math.floor(data.flightsCompleted))),
    successfulLandings: Math.max(0, Math.min(1_000_000, Math.floor(data.successfulLandings))),
    selectedScenario: Math.max(
      0,
      Math.min(SCENARIO_PRESETS.length - 1, Math.floor(data.selectedScenario))
    ),
    achievements: uniqueAch,
  };
}

export function deserializeFlightSave(raw: Record<string, unknown>): FlightSaveData | null {
  if (!acceptsFlightSave(raw)) {
    return null;
  }
  const payload = raw as FlightSaveData;
  return serializeFlightSave(payload);
}
