import { NEUROPHAGE_CONFIG } from './config';
import { clamp } from './arena';
import type { OrganismState } from './types';

export function consumeVenomOnCommit(org: OrganismState): boolean {
  if (!org.venom.ready) {
    return false;
  }
  org.venom.ready = false;
  org.venom.cooldownRemaining = org.venom.cooldownDuration;
  return true;
}

export function applyVenomInjection(victim: OrganismState): void {
  const v = victim.venom;
  v.poisonActive = true;
  v.poisonRemaining = clamp(
    Math.max(v.poisonRemaining + 1.4, NEUROPHAGE_CONFIG.venomPoisonDuration),
    0,
    NEUROPHAGE_CONFIG.venomMaxPoisonDuration
  );
  v.poisonDuration = NEUROPHAGE_CONFIG.venomMaxPoisonDuration;
  v.poisonIntensity = clamp(
    Math.max(v.poisonIntensity + 0.18, NEUROPHAGE_CONFIG.venomBaseIntensity),
    0,
    NEUROPHAGE_CONFIG.venomMaxIntensity
  );
}

export function getVenomContractionScale(org: OrganismState): number {
  if (!org.venom.poisonActive || org.venom.poisonIntensity <= 0) {
    return 1;
  }
  return clamp(
    1 - (1 - NEUROPHAGE_CONFIG.venomMinContractionScale) * org.venom.poisonIntensity,
    NEUROPHAGE_CONFIG.venomMinContractionScale,
    1
  );
}

export function getVenomTractionScale(org: OrganismState): number {
  if (!org.venom.poisonActive || org.venom.poisonIntensity <= 0) {
    return 1;
  }
  return clamp(
    1 - (1 - NEUROPHAGE_CONFIG.venomMinTractionScale) * org.venom.poisonIntensity,
    NEUROPHAGE_CONFIG.venomMinTractionScale,
    1
  );
}

export function getVenomRecoveryScale(org: OrganismState): number {
  if (!org.venom.poisonActive || org.venom.poisonIntensity <= 0) {
    return 1;
  }
  return clamp(
    1 - (1 - NEUROPHAGE_CONFIG.venomRecoverySlowdown) * org.venom.poisonIntensity,
    NEUROPHAGE_CONFIG.venomRecoverySlowdown,
    1
  );
}

export function stepVenom(org: OrganismState, dt: number): void {
  const v = org.venom;

  if (!v.ready) {
    v.cooldownRemaining = Math.max(0, v.cooldownRemaining - dt);
    if (v.cooldownRemaining <= 0) {
      v.ready = true;
      v.cooldownRemaining = 0;
    }
  }

  if (v.poisonActive) {
    v.poisonRemaining = Math.max(0, v.poisonRemaining - dt);
    if (org.alive) {
      const drain = NEUROPHAGE_CONFIG.venomVitalityDrainPerSec * v.poisonIntensity * dt;
      org.vitality = Math.max(0, org.vitality - drain);
    }
    const fadeWindow = 1.2;
    if (v.poisonRemaining < fadeWindow) {
      v.poisonIntensity = clamp(
        v.poisonIntensity * clamp(v.poisonRemaining / fadeWindow, 0, 1),
        0,
        NEUROPHAGE_CONFIG.venomMaxIntensity
      );
    }
    if (v.poisonRemaining <= 0) {
      v.poisonActive = false;
      v.poisonRemaining = 0;
      v.poisonIntensity = 0;
    }
  }
}
