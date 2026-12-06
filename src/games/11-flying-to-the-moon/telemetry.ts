import { clamp } from './config';
import { WARNING_DEFINITIONS } from './warnings';
import type {
  AircraftConfig,
  AircraftState,
  FlightPhase,
  FlightTelemetry,
  PassengerSummary,
  PhysicsStepEvents,
  ScenarioPreset,
  TerrainProfile,
  WarningId,
} from './types';

export function createInitialTelemetry(
  scenario: ScenarioPreset,
  config: AircraftConfig,
  terrain: TerrainProfile
): FlightTelemetry {
  // Reference fuel burn for an efficient flight along this route (~80 m/s cruise + takeoff)
  const totalRoute = terrain.arrivalStart - terrain.departureStart;
  const estFlightSec = totalRoute / 74 + 18;
  const referenceFuelBurn = estFlightSec * config.maxFuelFlow * 0.42;

  return {
    duration: 0,
    airborneDuration: 0,
    takeoffCompleted: false,
    takeoffRollDuration: 0,
    takeoffDistanceUsed: 0,
    takeoffRunwayLength: scenario.departureRunwayLength,
    rotationSpeed: 0,
    rotationPitchPeak: 0,
    takeoffTailStrikes: 0,
    takeoffGroundDamage: 0,
    takeoffAccelSmoothnessPenalty: 0,
    initialClimbStabilityPenalty: 0,
    takeoffDiscomfortIntegral: 0,

    stallDuration: 0,
    stallEvents: 0,
    stallRecoveries: 0,
    overspeedDuration: 0,
    excessiveOscillationDuration: 0,
    abruptControlEvents: 0,
    unstableFlightDuration: 0,
    dangerousTerrainDuration: 0,
    pilotLoadPenaltyIntegral: 0,
    environmentalTurbulenceExposure: 0,

    comfortWeightedSum: 0,
    comfortWeightTotal: 0,
    minComfortWeightedSum: 0,
    anxietyExposureIntegral: 0,
    nauseaExposureIntegral: 0,
    extremeGExposureIntegral: 0,
    maxLoadFactor: 1.0,
    minLoadFactor: 1.0,
    panicEvents: 0,

    initialFuelMass: scenario.initialFuelMass,
    finalFuelMass: scenario.initialFuelMass,
    referenceFuelBurn,
    engineOveruseDuration: 0,
    envelopeViolationDuration: 0,
    engineFailedInFlight: false,
    emergencyHandledWell: false,

    approachSampleTime: 0,
    approachInstabilityIntegral: 0,
    touchdownCount: 0,
    firstTouchdownVerticalSpeed: 0,
    maxTouchdownVerticalSpeed: 0,
    touchdownHorizontalSpeed: 0,
    touchdownPitch: 0,
    touchdownLoadFactor: 1.0,
    touchdownOnArrivalRunway: false,
    bounceCount: 0,
    brakingJerkIntegral: 0,
    stoppingPositionRatio: -1,
    touchdownDiscomfortSpike: 0,
    landingTailStrikes: 0,
    gearCollapsed: false,

    criticalWarningCount: 0,
    distinctCriticalWarnings: [],
    failedDuringTakeoff: false,
  };
}

export type TelemetryStepContext = {
  ac: AircraftState;
  config: AircraftConfig;
  terrain: TerrainProfile;
  phase: FlightPhase;
  passengers: PassengerSummary;
  events: PhysicsStepEvents;
  turbulenceLevel: number;
  elevatorDeltaRate: number; // |d(elevator)/dt|
  oscillationActive: boolean;
  warningCue: WarningId | null;
  wasStalled: boolean;
  wasAirborne: boolean;
};

/**
 * Records continuous monotonic flight telemetry.
 * Separates atmospheric turbulence exposure from pilot-induced loads and control mistakes.
 */
export function recordTelemetryStep(
  t: FlightTelemetry,
  ctx: TelemetryStepContext,
  dt: number
): void {
  const { ac, config, terrain, phase, passengers, events } = ctx;

  t.duration += dt;
  t.finalFuelMass = ac.fuelMass;
  t.panicEvents = passengers.panicEvents;

  if (!ac.onGround) {
    t.airborneDuration += dt;
  }

  // Peak load factors
  if (ac.loadFactor > t.maxLoadFactor) t.maxLoadFactor = ac.loadFactor;
  if (ac.loadFactor < t.minLoadFactor) t.minLoadFactor = ac.loadFactor;

  // Time-weighted passenger comfort (cannot be gamed by waiting on runway before takeoff)
  const weight = phase === 'ground-prep' ? 0.05 * dt : dt;
  t.comfortWeightedSum += passengers.averageComfort * weight;
  t.minComfortWeightedSum += passengers.minComfort * weight;
  t.comfortWeightTotal += weight;

  if (passengers.averageAnxiety > 25) {
    t.anxietyExposureIntegral += (passengers.averageAnxiety - 25) * dt;
  }
  if (passengers.averageNausea > 20) {
    t.nauseaExposureIntegral += (passengers.averageNausea - 20) * dt;
  }

  // Extreme G exposure (above comfortable 1.85G or below 0.35G)
  if (!ac.onGround) {
    const posExtreme = Math.max(0, ac.loadFactor - 1.85);
    const negExtreme = Math.max(0, 0.35 - ac.loadFactor);
    if (posExtreme > 0 || negExtreme > 0) {
      t.extremeGExposureIntegral += (posExtreme + negExtreme * 1.4) * dt;
    }
  }

  // Separate environmental turbulence from pilot-induced load
  t.environmentalTurbulenceExposure += ctx.turbulenceLevel * dt;
  const gustAllowance = 0.22 + ctx.turbulenceLevel * 0.45;
  if (!ac.onGround) {
    const pilotGExcess = Math.max(0, Math.abs(ac.loadFactor - 1.0) - gustAllowance);
    if (pilotGExcess > 0) {
      t.pilotLoadPenaltyIntegral += pilotGExcess * dt;
    }
  }

  // Takeoff metrics
  if (phase === 'takeoff') {
    t.takeoffRollDuration += dt;
    if (
      ac.onGround &&
      ac.theta > 0.085 &&
      ac.omega > 0.03 &&
      ac.airspeed > 8 &&
      t.rotationSpeed === 0
    ) {
      t.rotationSpeed = ac.airspeed;
    }
    if (!ac.onGround && t.takeoffDistanceUsed === 0) {
      t.takeoffDistanceUsed = Math.max(0, ac.x - terrain.departureStart);
    }
    if (ac.theta > t.rotationPitchPeak) {
      t.rotationPitchPeak = ac.theta;
    }
    if (events.tailStrike) {
      t.takeoffTailStrikes += 1;
    }
    if (ac.structuralIntegrity < 1) {
      t.takeoffGroundDamage = Math.max(t.takeoffGroundDamage, 1 - ac.structuralIntegrity);
    }
    if (Math.abs(ac.longitudinalG) > 0.65) {
      t.takeoffAccelSmoothnessPenalty += (Math.abs(ac.longitudinalG) - 0.65) * dt;
    }
    if (passengers.averageComfort < 92) {
      t.takeoffDiscomfortIntegral += (92 - passengers.averageComfort) * dt;
    }
  }

  // Detect liftoff completion
  if (!t.takeoffCompleted && !ac.onGround && ac.agl > 10) {
    t.takeoffCompleted = true;
    if (t.takeoffDistanceUsed === 0) {
      t.takeoffDistanceUsed = Math.max(0, ac.x - terrain.departureStart);
    }
    if (t.rotationSpeed === 0) {
      t.rotationSpeed = ac.airspeed;
    }
  }

  // Initial climb stability (first 120m AGL after takeoff)
  if (phase === 'climb' && ac.agl < 120) {
    if (Math.abs(ac.omega) > 0.48 || ac.theta > 0.34 || ac.stalled) {
      t.initialClimbStabilityPenalty += dt * (ac.stalled ? 2.5 : 1.0);
    }
    if (passengers.averageComfort < 92) {
      t.takeoffDiscomfortIntegral += (92 - passengers.averageComfort) * 0.5 * dt;
    }
  }

  // Stall tracking & recovery credit
  if (ac.stalled) {
    t.stallDuration += dt;
    if (!ctx.wasStalled) {
      t.stallEvents += 1;
    }
  } else if (ctx.wasStalled && !ac.onGround && !ac.crashed) {
    t.stallRecoveries += 1;
  }

  // Overspeed & structural envelope tracking
  if (ac.airspeed > config.vNeverExceed) {
    t.overspeedDuration += dt;
    t.envelopeViolationDuration += dt;
  }
  if (!ac.onGround && (ac.loadFactor > config.maxPosLoadFactor || ac.loadFactor < config.maxNegLoadFactor)) {
    t.envelopeViolationDuration += dt;
  }

  // Sustained high-power engine overuse at cruise overspeed or full throttle for too long at high speed
  if (ac.engineRunning && ac.rpm > 0.96 && ac.airspeed > config.vNeverExceed * 0.9) {
    t.engineOveruseDuration += dt;
  }

  if (events.engineFailedNow && !ac.onGround) {
    t.engineFailedInFlight = true;
  }

  // Abrupt control reversals & oscillation
  if (!ac.onGround && ctx.elevatorDeltaRate > 9.5 && Math.abs(ac.omega) > 0.42) {
    t.abruptControlEvents += 1;
  }
  if (!ac.onGround && ctx.oscillationActive) {
    t.excessiveOscillationDuration += dt;
  }
  if (!ac.onGround && (Math.abs(ac.theta) > 0.46 || Math.abs(ac.omega) > 0.85)) {
    t.unstableFlightDuration += dt;
  }

  // Dangerous terrain proximity outside arrival approach
  const overArrivalCorridor = ac.x >= terrain.arrivalStart - 900 && ac.x <= terrain.arrivalEnd + 50;
  if (!ac.onGround && !overArrivalCorridor && phase !== 'takeoff' && phase !== 'climb') {
    if (ac.agl < 32 && ac.forces.predictedClearance < 16) {
      t.dangerousTerrainDuration += dt;
    }
  }

  // Approach stability (within 1000m before arrival threshold)
  if (phase === 'approach' && !ac.onGround) {
    t.approachSampleTime += dt;
    const idealSink = -3.2;
    const sinkErr = Math.max(0, Math.abs(ac.verticalSpeed - idealSink) - 2.6);
    const speedErr = Math.max(0, Math.abs(ac.airspeed - 58) - 16) * 0.08;
    t.approachInstabilityIntegral += (sinkErr * 0.25 + speedErr) * dt;
  }

  // Touchdown & bounce recording
  if (events.touchdownImpactSpeed > 0 && (t.takeoffCompleted || ac.x > terrain.departureEnd)) {
    t.touchdownCount += 1;
    if (t.touchdownCount === 1) {
      t.firstTouchdownVerticalSpeed = events.touchdownImpactSpeed;
      t.touchdownHorizontalSpeed = Math.abs(ac.vx);
      t.touchdownPitch = ac.theta;
      t.touchdownLoadFactor = Math.max(1, ac.loadFactor);
      t.touchdownOnArrivalRunway = events.touchdownSurface === 'arrival-runway';
    } else {
      t.bounceCount += 1;
    }
    if (events.touchdownImpactSpeed > t.maxTouchdownVerticalSpeed) {
      t.maxTouchdownVerticalSpeed = events.touchdownImpactSpeed;
    }
    const spike = Math.max(0, 100 - passengers.averageComfort);
    if (spike > t.touchdownDiscomfortSpike) {
      t.touchdownDiscomfortSpike = spike;
    }
  }

  if (events.tailStrike && (phase === 'approach' || phase === 'landing')) {
    t.landingTailStrikes += 1;
  }
  if (events.gearFailed || ac.landingGearCondition <= 0.15) {
    t.gearCollapsed = true;
  }

  // Braking smoothness on landing rollout
  if (phase === 'landing' && ac.onGround && ac.brakeInput > 0.1) {
    const hardBrake = Math.max(0, Math.abs(ac.longitudinalG) - 0.55);
    t.brakingJerkIntegral += hardBrake * dt;
  }

  // Warning event tally
  if (ctx.warningCue) {
    const def = WARNING_DEFINITIONS[ctx.warningCue];
    if (def.severity === 'critical') {
      t.criticalWarningCount += 1;
      if (!t.distinctCriticalWarnings.includes(ctx.warningCue)) {
        t.distinctCriticalWarnings.push(ctx.warningCue);
      }
    }
  }

  // Track stopping position ratio when on arrival runway
  if (ac.x >= terrain.arrivalStart && ac.x <= terrain.arrivalEnd) {
    t.stoppingPositionRatio = clamp(
      (ac.x - terrain.arrivalStart) / Math.max(1, terrain.arrivalEnd - terrain.arrivalStart),
      0,
      1
    );
  } else if (t.takeoffCompleted) {
    t.stoppingPositionRatio = -1;
  }

  if (events.crashedNow && !t.takeoffCompleted) {
    t.failedDuringTakeoff = true;
  }
}
