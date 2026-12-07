import {
  DEG_TO_RAD,
  EVALUATION_WEIGHTS,
  clamp,
} from './config';
import type {
  AchievementId,
  AircraftConfig,
  AircraftState,
  CategoryScores,
  EvaluationWeights,
  FlightEvaluationReport,
  FlightOutcome,
  FlightTelemetry,
  PassengerEntity,
  PassengerSummary,
  PerformanceGrade,
} from './types';

const FEEDBACK_EXCEPTIONAL = [
  'Wait. Was that the landing?',
  'For once, gravity behaved itself.',
  'I would trust this pilot again.',
] as const;

const FEEDBACK_ACCEPTABLE = [
  'Not elegant, but geographically successful.',
  'I have experienced worse.',
  'Arrival confirmed. Coffee slightly relocated.',
] as const;

const FEEDBACK_POOR = [
  "We arrived alive. That's all I can say.",
  'I believe the pilot misunderstood the concept of air travel.',
  "Next time, I'll take the bus.",
  'The pilot appears to have a personal disagreement with gravity.',
] as const;

const FEEDBACK_SEVERE_DISCOMFORT = [
  'I paid for transportation, not an existential experience.',
  'My luggage enjoyed this flight more than I did.',
  'Was the aircraft designed to do that?',
] as const;

const FEEDBACK_EMERGENCY_SURVIVAL = [
  'I no longer fear death. I fear this airline.',
  'Against all mathematical expectations, we survived.',
] as const;

export function assignPerformanceGrade(rating: number, safetyFailed: boolean): PerformanceGrade {
  if (safetyFailed) return 'F';
  if (rating >= 98) return 'S';
  if (rating >= 90) return 'A';
  if (rating >= 80) return 'B';
  if (rating >= 70) return 'C';
  if (rating >= 60) return 'D';
  if (rating >= 50) return 'E';
  return 'F';
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function evaluateTakeoff(t: FlightTelemetry, config: AircraftConfig): number {
  if (!t.takeoffCompleted) {
    return 0;
  }
  let score = 100;

  // Rotation timing vs aircraft V_rotate (ideal window [V_r - 5, V_r + 14])
  if (t.rotationSpeed > 0) {
    if (t.rotationSpeed < config.vRotate - 5) {
      score -= clamp((config.vRotate - 5 - t.rotationSpeed) * 2.2, 0, 26);
    } else if (t.rotationSpeed > config.vRotate + 18) {
      score -= clamp((t.rotationSpeed - (config.vRotate + 18)) * 1.1, 0, 14);
    }
  }

  // Runway utilization (overrunning departure runway is heavily penalized)
  const utilization = t.takeoffDistanceUsed / Math.max(1, t.takeoffRunwayLength);
  if (utilization > 1.0) {
    score -= clamp((utilization - 1.0) * 90 + 18, 18, 50);
  } else if (utilization > 0.92) {
    score -= (utilization - 0.92) * 80;
  }

  // Over-rotation pitch peak & tail strikes
  if (t.rotationPitchPeak > 19 * DEG_TO_RAD) {
    score -= clamp(((t.rotationPitchPeak - 19 * DEG_TO_RAD) / DEG_TO_RAD) * 1.8, 0, 20);
  }
  score -= Math.min(35, t.takeoffTailStrikes * 18);
  score -= Math.min(35, t.takeoffGroundDamage * 80);

  // Smoothness, initial climb stability & passenger comfort during takeoff
  score -= Math.min(14, t.takeoffAccelSmoothnessPenalty * 10);
  score -= Math.min(24, t.initialClimbStabilityPenalty * 8);
  score -= Math.min(18, t.takeoffDiscomfortIntegral * 0.25);

  return clamp(round2(score), 0, 100);
}

function evaluateStability(t: FlightTelemetry): number {
  if (!t.takeoffCompleted && t.airborneDuration < 1) {
    return 0;
  }
  let score = 100;

  // Stall duration & recurrence (partial credit for clean recovery, never negates stall penalty)
  if (t.stallEvents > 0) {
    const recoveryRelief = Math.min(t.stallRecoveries, t.stallEvents) * 2.5;
    const stallPenalty = t.stallEvents * 9.5 + t.stallDuration * 6.5 - recoveryRelief;
    score -= clamp(stallPenalty, 4, 58);
  }

  // Overspeed & unstable flight
  score -= Math.min(32, t.overspeedDuration * 7.5);
  score -= Math.min(20, t.excessiveOscillationDuration * 5.0);
  score -= Math.min(18, t.abruptControlEvents * 3.5);
  score -= Math.min(24, t.unstableFlightDuration * 5.5);
  score -= Math.min(26, t.dangerousTerrainDuration * 9.0);

  // Pilot-induced excess load factor (turbulence allowance already removed in telemetry)
  score -= Math.min(24, t.pilotLoadPenaltyIntegral * 4.2);

  return clamp(round2(score), 0, 100);
}

function evaluateComfort(
  t: FlightTelemetry,
  passengers: readonly PassengerEntity[],
  summary: PassengerSummary
): number {
  if (summary.deceased > 0) {
    return 0;
  }

  const avgWeightedComfort =
    t.comfortWeightTotal > 0 ? t.comfortWeightedSum / t.comfortWeightTotal : 100;
  const minWeightedComfort =
    t.comfortWeightTotal > 0 ? t.minComfortWeightedSum / t.comfortWeightTotal : 100;

  // Combine average experience AND worst-affected passenger so minority harm is never hidden
  let score = avgWeightedComfort * 0.65 + minWeightedComfort * 0.35;

  // Monotonic cumulative discomfort across all passengers (cannot be erased by waiting!)
  let avgCumDiscomfort = 0;
  let worstCumDiscomfort = 0;
  let maxInjury = 0;
  for (let i = 0; i < passengers.length; i += 1) {
    const p = passengers[i];
    avgCumDiscomfort += p.cumulativeDiscomfort;
    if (p.cumulativeDiscomfort > worstCumDiscomfort) worstCumDiscomfort = p.cumulativeDiscomfort;
    if (p.injurySeverity > maxInjury) maxInjury = p.injurySeverity;
  }
  avgCumDiscomfort /= Math.max(1, passengers.length);

  // Small deadband so textbook calm flight stays 100%
  const cumExcess = Math.max(0, avgCumDiscomfort * 0.65 + worstCumDiscomfort * 0.35 - 12);
  score -= Math.min(40, cumExcess * 0.045);

  score -= Math.min(18, t.anxietyExposureIntegral * 0.06);
  score -= Math.min(18, t.nauseaExposureIntegral * 0.07);
  score -= Math.min(22, t.extremeGExposureIntegral * 8.0);
  score -= Math.min(20, t.panicEvents * 9.0);

  // Injuries impose direct penalties and strict caps
  if (summary.injured > 0) {
    score -= summary.injured * 12 + maxInjury * 0.35;
    score = Math.min(score, summary.severelyInjured > 0 ? 35 : 62);
  }

  // Clean threshold snap to 100 if essentially untouched
  if (
    summary.injured === 0 &&
    t.panicEvents === 0 &&
    t.extremeGExposureIntegral < 0.02 &&
    avgCumDiscomfort < 10 &&
    avgWeightedComfort >= 99.6
  ) {
    score = 100;
  }

  return clamp(round2(score), 0, 100);
}

function evaluateManagement(
  t: FlightTelemetry,
  ac: AircraftState,
  outcome: FlightOutcome
): number {
  let score = 100;

  // Structural & engine integrity
  score -= (1 - clamp(ac.structuralIntegrity, 0, 1)) * 55;
  score -= (1 - clamp(ac.engineCondition, 0, 1)) * 28;
  score -= (1 - clamp(ac.landingGearCondition, 0, 1)) * 20;

  // Fuel efficiency & safe reserves (do not reward unsafe fuel exhaustion!)
  const fuelBurned = Math.max(0, t.initialFuelMass - t.finalFuelMass);
  const reserveRatio = t.initialFuelMass > 0 ? t.finalFuelMass / t.initialFuelMass : 0;

  if (reserveRatio < 0.12) {
    // Dangerous fuel margin penalty
    score -= clamp((0.12 - reserveRatio) * 260, 0, 32);
  }
  if (t.referenceFuelBurn > 1 && fuelBurned > t.referenceFuelBurn * 1.45) {
    const excessRatio = (fuelBurned - t.referenceFuelBurn * 1.45) / t.referenceFuelBurn;
    score -= clamp(excessRatio * 24, 0, 22);
  }

  // Engine overuse & envelope violations
  score -= Math.min(18, t.engineOveruseDuration * 3.5);
  score -= Math.min(26, t.envelopeViolationDuration * 7.0);

  // Emergency response credit (if engine failed in flight and pilot survived cleanly)
  if (t.engineFailedInFlight && outcome !== 'catastrophic_crash') {
    score = Math.min(100, score + 12);
  }

  return clamp(round2(score), 0, 100);
}

function evaluateLanding(
  t: FlightTelemetry,
  ac: AircraftState,
  config: AircraftConfig,
  outcome: FlightOutcome
): number {
  if (outcome === 'catastrophic_crash' || t.touchdownCount === 0) {
    return 0;
  }

  let score = 100;

  // Vertical touchdown velocity evaluated against aircraft-specific specs
  const tdV = t.maxTouchdownVerticalSpeed;
  if (tdV > config.softTouchdownSpeed) {
    const excess = tdV - config.softTouchdownSpeed;
    const hardSpan = Math.max(0.5, config.severeTouchdownSpeed - config.softTouchdownSpeed);
    score -= clamp((excess / hardSpan) * 52, 0, 62);
  }

  // Touchdown orientation (ideal nose slightly up: +1 deg to +10 deg)
  const pitchDeg = t.touchdownPitch / DEG_TO_RAD;
  if (pitchDeg < 0) {
    // Nose-wheel first landing
    score -= clamp(-pitchDeg * 4.5, 0, 26);
  } else if (pitchDeg > 10.5) {
    score -= clamp((pitchDeg - 10.5) * 3.2, 0, 22);
  }

  // Approach stability
  if (t.approachSampleTime > 1) {
    const avgInstab = t.approachInstabilityIntegral / t.approachSampleTime;
    score -= clamp(avgInstab * 14, 0, 18);
  }

  // Bounces, tail strikes, gear integrity, braking smoothness
  score -= Math.min(24, t.bounceCount * 9);
  score -= Math.min(25, t.landingTailStrikes * 15);
  score -= (1 - clamp(ac.landingGearCondition, 0, 1)) * 35;
  score -= Math.min(12, t.brakingJerkIntegral * 6.5);
  score -= Math.min(18, Math.max(0, t.touchdownDiscomfortSpike - 12) * 0.35);

  // Runway location & stopping zone
  if (outcome === 'emergency_landing' || !t.touchdownOnArrivalRunway || t.stoppingPositionRatio < 0) {
    score = Math.min(score, 62);
  } else if (t.stoppingPositionRatio > 0.94) {
    score -= (t.stoppingPositionRatio - 0.94) * 140;
  }

  return clamp(round2(score), 0, 100);
}

/**
 * Deterministic event-driven passenger feedback.
 * NEVER uses humor when fatalities occur — outputs a solemn incident report instead.
 */
export function selectFeedbackComment(
  outcome: FlightOutcome,
  overallRating: number,
  summary: PassengerSummary,
  t: FlightTelemetry,
  seed: number
): string {
  if (summary.deceased > 0 || outcome === 'catastrophic_crash') {
    if (t.failedDuringTakeoff) {
      return 'INCIDENT REPORT: Hull loss occurred during departure phase. Flight safety evaluation failed.';
    }
    if (summary.deceased > 0) {
      return `INCIDENT REPORT: ${summary.deceased} passenger fatality recorded. Flight safety evaluation failed.`;
    }
    return 'INCIDENT REPORT: Catastrophic structural failure terminated the flight. Safety evaluation failed.';
  }

  const pick = (pool: readonly string[], salt: number): string => {
    const idx = Math.abs((seed ^ salt) | 0) % pool.length;
    return pool[idx];
  };

  const salt =
    Math.round(overallRating * 13) +
    t.stallEvents * 31 +
    t.touchdownCount * 17 +
    summary.panicEvents * 43;

  if (outcome === 'emergency_landing' || t.engineFailedInFlight) {
    return pick(FEEDBACK_EMERGENCY_SURVIVAL, salt);
  }

  if (
    summary.injured > 0 ||
    summary.panicEvents > 0 ||
    t.maxLoadFactor > 2.6 ||
    summary.averageNausea > 35 ||
    summary.averageComfort < 52
  ) {
    return pick(FEEDBACK_SEVERE_DISCOMFORT, salt);
  }

  if (overallRating >= 94) {
    return pick(FEEDBACK_EXCEPTIONAL, salt);
  }

  if (overallRating >= 75) {
    return pick(FEEDBACK_ACCEPTABLE, salt);
  }

  return pick(FEEDBACK_POOR, salt);
}

export function evaluateAchievements(
  outcome: FlightOutcome,
  overallRating: number,
  categories: CategoryScores,
  t: FlightTelemetry,
  summary: PassengerSummary,
  alreadyUnlocked: readonly AchievementId[]
): AchievementId[] {
  const unlockedSet = new Set<AchievementId>(alreadyUnlocked);
  const newlyUnlocked: AchievementId[] = [];

  const award = (id: AchievementId): void => {
    if (!unlockedSet.has(id)) {
      unlockedSet.add(id);
      newlyUnlocked.push(id);
    }
  };

  const survivedAll = outcome !== 'catastrophic_crash' && summary.deceased === 0;
  const normalSuccess = outcome === 'normal_landing' && summary.deceased === 0;

  if (t.failedDuringTakeoff && outcome === 'catastrophic_crash') {
    award('the-loser');
  }

  if (normalSuccess) {
    award('not-quite-the-moon');

    if (categories.comfort >= 99.99) {
      award('the-gentleman');
    }
    if (categories.landing >= 99.99) {
      award('the-feather');
    }
    if (t.stallEvents === 0 && t.envelopeViolationDuration <= 0.01 && t.overspeedDuration <= 0.01) {
      award('newtons-disciple');
    }
    if (overallRating >= 99.99) {
      award('the-perfectionist');
    }
  }

  if (survivedAll) {
    if (t.engineFailedInFlight && (outcome === 'emergency_landing' || outcome === 'normal_landing')) {
      award('against-all-odds');
    }
    if (categories.comfort < 35) {
      award('never-again');
    }
    if (t.distinctCriticalWarnings.length >= 3) {
      award('the-uninsurable');
    }
  }

  return newlyUnlocked;
}

/**
 * Deterministic performance evaluation engine.
 * Identical flight telemetry + aircraft/passenger terminal states always yield identical output.
 */
export function evaluateFlightPerformance(
  t: FlightTelemetry,
  ac: AircraftState,
  config: AircraftConfig,
  passengers: readonly PassengerEntity[],
  summary: PassengerSummary,
  outcome: FlightOutcome,
  seed: number,
  existingAchievements: readonly AchievementId[],
  weights: EvaluationWeights = EVALUATION_WEIGHTS,
  miltronAssisted: boolean = false
): FlightEvaluationReport {
  const safetyFailed = outcome === 'catastrophic_crash' || summary.deceased > 0;

  const categories: CategoryScores = {
    takeoff: evaluateTakeoff(t, config),
    stability: evaluateStability(t),
    comfort: evaluateComfort(t, passengers, summary),
    management: evaluateManagement(t, ac, outcome),
    landing: evaluateLanding(t, ac, config, outcome),
  };

  let overallRating = 0;

  if (!safetyFailed) {
    overallRating =
      categories.takeoff * weights.takeoff +
      categories.stability * weights.stability +
      categories.comfort * weights.comfort +
      categories.management * weights.management +
      categories.landing * weights.landing;

    // Outcome and damage / injury rating caps (Section 16)
    if (outcome === 'emergency_landing') {
      overallRating = Math.min(overallRating, 82);
    }
    if (summary.severelyInjured > 0) {
      overallRating = Math.min(overallRating, 45);
    } else if (summary.injured > 0) {
      overallRating = Math.min(overallRating, 68);
    }
    if (ac.structuralIntegrity < 0.5 || t.gearCollapsed) {
      overallRating = Math.min(overallRating, 55);
    } else if (ac.structuralIntegrity < 0.8) {
      overallRating = Math.min(overallRating, 78);
    }

    overallRating = clamp(round2(overallRating), 0, 100);
  }

  const grade = assignPerformanceGrade(overallRating, safetyFailed);
  const feedbackComment = selectFeedbackComment(outcome, overallRating, summary, t, seed);
  const newlyUnlockedAchievements = miltronAssisted
    ? []
    : evaluateAchievements(
        outcome,
        overallRating,
        categories,
        t,
        summary,
        existingAchievements
      );

  const remainingFuelPercent =
    t.initialFuelMass > 0 ? clamp(round2((ac.fuelMass / t.initialFuelMass) * 100), 0, 100) : 0;

  return {
    overallRating,
    grade,
    outcome,
    safetyFailed,
    miltronAssisted,
    categories,
    passengersAlive: summary.alive,
    passengersTotal: summary.total,
    passengersInjured: summary.injured,
    passengersDeceased: summary.deceased,
    aircraftIntegrity: clamp(round2(ac.structuralIntegrity * 100), 0, 100),
    remainingFuelPercent,
    flightDuration: round2(t.duration),
    stallEvents: t.stallEvents,
    criticalWarnings: t.criticalWarningCount,
    maxLoadFactor: round2(t.maxLoadFactor),
    touchdownVerticalSpeed: round2(t.firstTouchdownVerticalSpeed || t.maxTouchdownVerticalSpeed),
    feedbackComment,
    newlyUnlockedAchievements,
  };
}
