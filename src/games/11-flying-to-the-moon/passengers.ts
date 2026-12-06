import { clamp, createSeededRng } from './config';
import type {
  CabinAudioState,
  PassengerCondition,
  PassengerEntity,
  PassengerSummary,
} from './types';

export type PassengerStimulus = {
  normalG: number;          // Body-normal specific force in G (1.0 = calm level/steady)
  longitudinalG: number;    // Longitudinal specific force in G
  jerkGps: number;          // Rate of change of specific force (G/s)
  pitchRate: number;        // |omega| rad/s
  pitchAngle: number;       // |theta| rad
  turbulence: number;       // 0..1 continuous turbulence intensity
  oscillationLevel: number; // 0..1 sustained oscillation measure
  stalled: boolean;
  engineFailed: boolean;
  lowTerrainScare: boolean; // airborne, low & rapid descent
  impactSpeed: number;      // >0 on touchdown or ground impact (m/s)
  tailStrike: boolean;
  crashed: boolean;
};

export function createPassengers(count: number, seed: number): PassengerEntity[] {
  const rng = createSeededRng(seed ^ 0x517cc1b7);
  const passengers: PassengerEntity[] = [];
  const safeCount = Math.max(1, Math.min(24, Math.floor(count)));

  for (let i = 0; i < safeCount; i += 1) {
    const row = Math.floor(i / 2) + 1;
    const col = i % 2 === 0 ? 'A' : 'B';
    passengers.push({
      id: i,
      seat: `${row}${col}`,
      health: 100,
      comfort: 100,
      anxiety: 0,
      nausea: 0,
      motionSensitivity: Number((0.78 + rng() * 0.48).toFixed(3)),
      stressTolerance: Number((0.78 + rng() * 0.48).toFixed(3)),
      recoveryRate: Number((0.78 + rng() * 0.44).toFixed(3)),
      cumulativeDiscomfort: 0,
      peakAnxiety: 0,
      injurySeverity: 0,
      condition: 'calm',
    });
  }

  return passengers;
}

export function createInitialPassengerSummary(passengers: readonly PassengerEntity[]): PassengerSummary {
  return {
    total: passengers.length,
    alive: passengers.length,
    injured: 0,
    severelyInjured: 0,
    deceased: 0,
    averageComfort: 100,
    minComfort: 100,
    averageAnxiety: 0,
    averageNausea: 0,
    terrifiedRatio: 0,
    panicEvents: 0,
    cabinAudioState: 'calm',
    gaspImpulse: 0,
  };
}

function classifyPassengerCondition(p: PassengerEntity): PassengerCondition {
  if (p.health <= 0) return 'deceased';
  if (p.injurySeverity >= 12) return 'injured';
  if (p.anxiety >= 74) return 'terrified';
  if (p.nausea >= 52) return 'nauseous';
  if (p.anxiety >= 38) return 'anxious';
  if (p.comfort < 76 || p.nausea >= 24 || p.anxiety >= 18) return 'uncomfortable';
  return 'calm';
}

/**
 * Updates all passenger entities at lower frequency (e.g., 10 Hz).
 * Computes discomfort strictly from non-gravitational specific force deviations,
 * jerk, abrupt attitude changes, turbulence, stalls, and physical impacts.
 * Ordinary steady climb/descent (normalG ~= 1.0G) causes zero discomfort.
 */
export function stepPassengers(
  passengers: PassengerEntity[],
  summary: PassengerSummary,
  stimulus: PassengerStimulus,
  dt: number
): void {
  if (dt <= 0 || passengers.length === 0) return;

  // Deviation from comfortable 1.0 G specific force (with realistic gentle deadband)
  const gDev = Math.max(0, Math.abs(stimulus.normalG - 1.0) - 0.16);
  const negG = stimulus.normalG < 0.62 ? (0.62 - stimulus.normalG) : 0;
  const longDev = Math.max(0, Math.abs(stimulus.longitudinalG) - 0.32);
  const jerkExcess = Math.max(0, stimulus.jerkGps - 0.85);
  const pitchRateExcess = Math.max(0, stimulus.pitchRate - 0.34);
  const extremePitch = Math.max(0, stimulus.pitchAngle - 0.36); // > ~20.6 deg
  const turbExcess = Math.max(0, stimulus.turbulence - 0.24);

  const isCalmFlight =
    !stimulus.crashed &&
    !stimulus.stalled &&
    gDev < 0.08 &&
    jerkExcess < 0.25 &&
    pitchRateExcess < 0.05 &&
    extremePitch === 0 &&
    stimulus.impactSpeed < 1.8 &&
    !stimulus.tailStrike &&
    !stimulus.lowTerrainScare;

  // Instantaneous impact severity (hard landings, belly crashes, catastrophic impacts)
  let impactG = 0;
  if (stimulus.crashed) {
    impactG = 22.0;
  } else if (stimulus.impactSpeed > 2.4) {
    impactG = (stimulus.impactSpeed - 2.4) * 1.45;
  } else if (stimulus.tailStrike) {
    impactG = 1.8;
  }

  let gaspImpulse = 0;
  if (jerkExcess > 1.8 || negG > 0.35 || impactG > 1.6) {
    gaspImpulse = clamp(Math.max(jerkExcess * 0.22, negG * 0.9, impactG * 0.22), 0.2, 1.0);
  }

  let alive = 0;
  let injured = 0;
  let severelyInjured = 0;
  let deceased = 0;
  let comfortSum = 0;
  let minComfort = 100;
  let anxietySum = 0;
  let nauseaSum = 0;
  let terrifiedCount = 0;
  const prevTerrifiedRatio = summary.terrifiedRatio;

  for (let i = 0; i < passengers.length; i += 1) {
    const p = passengers[i];
    if (p.health <= 0) {
      deceased += 1;
      comfortSum += 0;
      minComfort = 0;
      p.condition = 'deceased';
      continue;
    }

    // 1. Physical trauma & permanent injuries (never heal during flight)
    if (stimulus.crashed) {
      const fatalRoll = 75 + (1.3 - p.stressTolerance) * 45;
      p.injurySeverity = clamp(p.injurySeverity + fatalRoll, 0, 100);
      p.health = Math.max(0, p.health - fatalRoll * 1.15);
    } else if (impactG > 2.8) {
      const trauma = (impactG - 2.8) * 6.5 * (1.25 - p.stressTolerance * 0.35);
      p.injurySeverity = clamp(p.injurySeverity + trauma, 0, 100);
      p.health = Math.max(0, p.health - trauma * 0.85);
    }

    // Extreme aerodynamic G-loads (> 3.4G or < -1.2G) can injure passengers
    if (stimulus.normalG > 3.4 || stimulus.normalG < -1.2) {
      const overG =
        stimulus.normalG > 3.4
          ? stimulus.normalG - 3.4
          : -1.2 - stimulus.normalG;
      const gTrauma = overG * 10.5 * dt;
      p.injurySeverity = clamp(p.injurySeverity + gTrauma, 0, 100);
      p.health = Math.max(0, p.health - gTrauma * 0.65);
    }

    if (p.health <= 0) {
      p.health = 0;
      p.comfort = 0;
      p.condition = 'deceased';
      deceased += 1;
      minComfort = 0;
      continue;
    }

    // 2. Anxiety accumulation / calm recovery
    const stressInv = 1 / Math.max(0.5, p.stressTolerance);
    let anxietyRate = 0;
    anxietyRate += gDev * 16.0 * stressInv;
    anxietyRate += negG * 42.0 * stressInv;
    anxietyRate += jerkExcess * 9.5 * stressInv;
    anxietyRate += extremePitch * 28.0 * stressInv;
    anxietyRate += turbExcess * 11.0 * stressInv;
    if (stimulus.stalled) anxietyRate += 26.0 * stressInv;
    if (stimulus.engineFailed) anxietyRate += 18.0 * stressInv;
    if (stimulus.lowTerrainScare) anxietyRate += 32.0 * stressInv;

    if (impactG > 0.6) {
      p.anxiety = clamp(p.anxiety + impactG * 9.5 * stressInv, 0, 100);
    }

    if (anxietyRate > 0.05) {
      p.anxiety = clamp(p.anxiety + anxietyRate * dt, 0, 100);
    } else if (isCalmFlight && p.injurySeverity < 30) {
      p.anxiety = Math.max(p.injurySeverity * 0.5, p.anxiety - 5.5 * p.recoveryRate * dt);
    }
    if (p.anxiety > p.peakAnxiety) {
      p.peakAnxiety = p.anxiety;
    }

    // 3. Motion sickness / Nausea (sensitive to vertical G oscillation, negative G, turbulence, pitch)
    const sens = p.motionSensitivity;
    let nauseaRate = 0;
    nauseaRate += negG * 28.0 * sens;
    nauseaRate += gDev * 8.5 * sens;
    nauseaRate += pitchRateExcess * 15.0 * sens;
    nauseaRate += stimulus.oscillationLevel * 22.0 * sens;
    nauseaRate += turbExcess * 10.5 * sens;
    nauseaRate += longDev * 6.0 * sens;

    if (nauseaRate > 0.05) {
      p.nausea = clamp(p.nausea + nauseaRate * dt, 0, 100);
    } else if (isCalmFlight) {
      p.nausea = Math.max(0, p.nausea - 2.8 * p.recoveryRate * dt);
    }

    // 4. Instantaneous comfort & monotonic cumulative discomfort history
    const targetComfort = clamp(
      100 -
        p.anxiety * 0.45 -
        p.nausea * 0.42 -
        p.injurySeverity * 0.95 -
        gDev * 14.0 -
        jerkExcess * 5.0,
      0,
      Math.max(0, 100 - p.injurySeverity * 0.9)
    );

    if (targetComfort < p.comfort) {
      // Discomfort drops quickly during rough events
      p.comfort = Math.max(targetComfort, p.comfort - Math.max(12, (p.comfort - targetComfort) * 3.5) * dt);
    } else if (isCalmFlight) {
      // Gradual partial recovery in calm flight (cannot exceed injury cap)
      p.comfort = Math.min(targetComfort, p.comfort + 4.5 * p.recoveryRate * dt);
    }

    // Cumulative discomfort is strictly monotonic — cannot be erased by waiting!
    const instantDiscomfort = Math.max(0, 100 - p.comfort);
    if (instantDiscomfort > 1.5) {
      p.cumulativeDiscomfort += instantDiscomfort * dt;
    }

    p.condition = classifyPassengerCondition(p);

    alive += 1;
    if (p.injurySeverity >= 12) injured += 1;
    if (p.injurySeverity >= 40) severelyInjured += 1;
    if (p.anxiety >= 74 || p.condition === 'terrified') terrifiedCount += 1;
    comfortSum += p.comfort;
    if (p.comfort < minComfort) minComfort = p.comfort;
    anxietySum += p.anxiety;
    nauseaSum += p.nausea;
  }

  const total = passengers.length;
  const avgComfort = total > 0 ? comfortSum / total : 100;
  const avgAnxiety = alive > 0 ? anxietySum / alive : 0;
  const avgNausea = alive > 0 ? nauseaSum / alive : 0;
  const terrifiedRatio = alive > 0 ? terrifiedCount / alive : 0;

  // Count distinct panic onset events (when >= 30% become terrified)
  if (terrifiedRatio >= 0.3 && prevTerrifiedRatio < 0.3) {
    summary.panicEvents += 1;
  }

  // Aggregate cabin audio state (avoids constant screaming from a single uncomfortable passenger)
  let cabinAudioState: CabinAudioState = 'calm';
  if (stimulus.crashed || alive === 0 || (severelyInjured / Math.max(1, total) > 0.5 && stimulus.impactSpeed > 0)) {
    cabinAudioState = 'silence';
  } else if (terrifiedRatio >= 0.5 || (avgAnxiety >= 78 && terrifiedRatio >= 0.35)) {
    cabinAudioState = 'screaming';
  } else if (terrifiedRatio >= 0.28 || avgAnxiety >= 60) {
    cabinAudioState = 'panic';
  } else if (gaspImpulse >= 0.35) {
    cabinAudioState = 'gasps';
  } else if (avgAnxiety >= 36 || avgNausea >= 42) {
    cabinAudioState = 'nervous';
  } else if (avgAnxiety >= 16 || avgComfort < 82) {
    cabinAudioState = 'murmuring';
  }

  summary.total = total;
  summary.alive = alive;
  summary.injured = injured;
  summary.severelyInjured = severelyInjured;
  summary.deceased = deceased;
  summary.averageComfort = avgComfort;
  summary.minComfort = alive > 0 ? minComfort : 0;
  summary.averageAnxiety = avgAnxiety;
  summary.averageNausea = avgNausea;
  summary.terrifiedRatio = terrifiedRatio;
  summary.cabinAudioState = cabinAudioState;
  summary.gaspImpulse = gaspImpulse;
}
