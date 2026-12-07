import {
  DEFAULT_AIRCRAFT_CONFIG,
  FIXED_DT,
  GRAVITY,
  MAX_SUBSTEPS,
  PASSENGER_DT,
  SCENARIO_PRESETS,
  buildProceduralScenario,
  clamp,
} from './config';
import { createTerrainProfile, sampleWind } from './atmosphere';
import { evaluateFlightPerformance } from './evaluation';
import {
  createInitialPassengerSummary,
  createPassengers,
  stepPassengers,
} from './passengers';
import { createInitialAircraftState, stepAircraftPhysics } from './physics';
import { createDefaultFlightSave } from './save';
import { createApproachGuidanceState, updateApproachGuidance } from './atc';
import { applyAutopilotToInputs, createInitialAutopilotState } from './autopilot';
import { computeMiltronInputs, createInitialMiltronState } from './miltron';
import { createInitialTelemetry, recordTelemetryStep } from './telemetry';
import {
  createInitialInfinityState,
  sampleInfinityHeightLocal,
  sampleInfinitySurfaceLocal,
  shiftInfinityOriginIfNeeded,
  stepInfinityEnvironment,
} from './infinityWorld';
import { stepInfinityTrafficAndTcas } from './traffic';
import { stepInfinityAtc } from './infinityAtc';
import {
  WARNING_DEFINITIONS,
  createWarningSystemState,
  getActiveWarningsSorted,
  updateWarningSystem,
} from './warnings';
import type {
  AircraftConfig,
  DebugOverrides,
  FlightControlInputs,
  FlightOutcome,
  FlightWorld,
  HudNoticeSeverity,
  PhysicsStepEvents,
  ScenarioPreset,
} from './types';

export type CreateFlightWorldOptions = {
  scenarioIndex?: number;
  seedOverride?: number;
  debugOverrides?: DebugOverrides;
  savedData?: ReturnType<typeof createDefaultFlightSave>;
  debugEnabled?: boolean;
  miltronEnabled?: boolean;
};

export function pushHudNotice(
  world: FlightWorld,
  title: string,
  detail: string,
  severity: HudNoticeSeverity = 'info',
  duration: number = 3.2
): void {
  world.hudNotice = {
    title,
    detail,
    severity,
    timer: duration,
    duration,
  };
}

export function setMiltronEnabled(world: FlightWorld, enabled: boolean): void {
  world.miltron.enabled = enabled;
  if (enabled) {
    world.miltronAssisted = true;
    world.autopilot.engaged = false;
    world.autopilot.autoThrottle = false;
    world.miltron.mode = world.aircraft.onGround ? 'TAKEOFF' : 'CRUISE';
    world.miltron.statusLabel = world.aircraft.onGround ? 'MILTRON | READY' : 'MILTRON | ACTIVE';
    world.miltron.lastThrottle = world.aircraft.throttle;
    world.miltron.lastPitch = world.aircraft.elevator;
    world.miltron.lastBrake = world.aircraft.brakeInput;
    world.miltron.unrecoverableAnnounced = false;
    pushHudNotice(
      world,
      'MILTRON ENGAGED',
      'AI PILOT IN COMMAND | ACHIEVEMENTS DISABLED',
      'cleared',
      3.6
    );
  } else {
    world.miltron.mode = 'OFF';
    world.miltron.statusLabel = 'MILTRON OFF';
    pushHudNotice(world, 'MILTRON DISENGAGED', 'MANUAL FLIGHT CONTROL ACTIVE', 'info', 2.6);
  }
}

export function createFlightWorld(options: CreateFlightWorldOptions = {}): FlightWorld {
  const saveData = options.savedData
    ? { ...options.savedData, achievements: [...options.savedData.achievements] }
    : createDefaultFlightSave();

  const scenarioIndex = clamp(
    Math.floor(options.scenarioIndex ?? saveData.selectedScenario ?? 0),
    0,
    SCENARIO_PRESETS.length - 1
  );

  const selectedPreset = SCENARIO_PRESETS[scenarioIndex];
  let baseScenario: ScenarioPreset;
  if (selectedPreset.id === 'procedural-route') {
    const seed =
      options.seedOverride ??
      (selectedPreset.seed + saveData.flightsCompleted * 7919);
    baseScenario = buildProceduralScenario(seed);
  } else {
    baseScenario = {
      ...selectedPreset,
      ...(options.seedOverride !== undefined ? { seed: options.seedOverride } : {}),
    };
  }

  const ov = options.debugOverrides;
  const config: AircraftConfig = {
    ...DEFAULT_AIRCRAFT_CONFIG,
    ...(ov?.emptyMass !== undefined ? { emptyMass: Math.max(800, ov.emptyMass) } : {}),
    ...(ov?.maxThrust !== undefined ? { maxThrust: Math.max(0, ov.maxThrust) } : {}),
    ...(ov?.liftSlope !== undefined ? { liftSlope: Math.max(0.5, ov.liftSlope) } : {}),
    ...(ov?.parasiticDrag !== undefined ? { parasiticDrag: Math.max(0.005, ov.parasiticDrag) } : {}),
  };

  const scenario: ScenarioPreset = {
    ...baseScenario,
    ...(ov?.initialFuelMass !== undefined
      ? { initialFuelMass: clamp(ov.initialFuelMass, 0, config.maxFuelMass) }
      : {}),
    ...(ov?.baseWindX !== undefined ? { baseWindX: ov.baseWindX } : {}),
    ...(ov?.baseWindY !== undefined ? { baseWindY: ov.baseWindY } : {}),
    ...(ov?.turbulenceIntensity !== undefined
      ? { turbulenceIntensity: clamp(ov.turbulenceIntensity, 0, 1) }
      : {}),
  };

  const isInfinity = scenario.mode === 'infinity';
  const infinity = isInfinity
    ? createInitialInfinityState(scenario.seed, ov?.initialDayTimeSec)
    : null;

  const terrain = createTerrainProfile(scenario);
  if (infinity) {
    terrain.infinityHeightSampler = (localX: number) =>
      sampleInfinityHeightLocal(infinity, localX);
    terrain.infinitySurfaceSampler = (localX: number) =>
      sampleInfinitySurfaceLocal(infinity, localX);
    terrain.hasAssignedArrival = false;
    terrain.arrivalStart = 1_000_000_000;
    terrain.arrivalEnd = 1_000_001_080;
    terrain.arrivalElevation = 0;
  }

  const aircraft = createInitialAircraftState(
    config,
    terrain,
    scenario.passengerCount,
    scenario.initialFuelMass
  );
  const passengers = createPassengers(scenario.passengerCount, scenario.seed);
  const passengerSummary = createInitialPassengerSummary(passengers);
  const warnings = createWarningSystemState();
  const approach = createApproachGuidanceState();
  const autopilot = createInitialAutopilotState(isInfinity ? 260 : terrain.maxTerrainHeight);
  const miltronEnabled = Boolean(options.miltronEnabled);
  const miltron = createInitialMiltronState(miltronEnabled);
  const telemetry = createInitialTelemetry(scenario, config, terrain);

  return {
    config,
    scenarioIndex,
    scenario,
    terrain,
    aircraft,
    passengers,
    passengerSummary,
    warnings,
    approach,
    autopilot,
    miltron,
    miltronAssisted: miltronEnabled,
    infinity,
    hudNotice: null,
    telemetry,
    phase: 'ground-prep',
    simTime: 0,
    report: null,
    reportSettleTimer: 0,
    reportPage: 0,
    camera: {
      x: aircraft.x,
      y: aircraft.y + 4,
      zoom: 3.45,
    },
    debugEnabled: Boolean(options.debugEnabled),
    saveData,
    lastNormalG: 1.0,
    lastSpecFx: 0,
    lastSpecFy: GRAVITY,
    lastElevator: 0,
    lastOmegaSign: 0,
    oscillationTimer: 0,
    passengerTickAccum: 0,
    stoppedTimer: 0,
    wasAirborne: false,
    wasStalled: false,
    lastAudioImpact: 0,
    lastAudioImpactSurface: null,
    lastAudioCreak: 0,
    lastAudioTailStrike: false,
  };
}

function concludeFlight(world: FlightWorld, outcome: FlightOutcome): void {
  if (world.phase === 'complete' && world.report) {
    return;
  }
  world.phase = 'complete';
  world.reportSettleTimer = 0.55;
  world.reportPage = 0;

  // Final passenger pass for crash trauma if crashed
  if (outcome === 'catastrophic_crash') {
    stepPassengers(
      world.passengers,
      world.passengerSummary,
      {
        normalG: 18,
        longitudinalG: 12,
        jerkGps: 40,
        pitchRate: Math.abs(world.aircraft.omega),
        pitchAngle: Math.abs(world.aircraft.theta),
        turbulence: 0,
        oscillationLevel: 0,
        stalled: false,
        engineFailed: true,
        lowTerrainScare: false,
        impactSpeed: world.config.catastrophicImpactSpeed,
        tailStrike: false,
        crashed: true,
      },
      PASSENGER_DT
    );
  }

  const isInfinitySandbox = world.infinity !== null;
  const report = evaluateFlightPerformance(
    world.telemetry,
    world.aircraft,
    world.config,
    world.passengers,
    world.passengerSummary,
    outcome,
    world.scenario.seed,
    world.saveData.achievements,
    undefined,
    world.miltronAssisted || isInfinitySandbox
  );

  if (world.infinity) {
    report.infinitySandbox = true;
    report.newlyUnlockedAchievements = [];
    report.infinityStats = {
      ...world.infinity.stats,
      encounteredEvents: [...world.infinity.stats.encounteredEvents],
      rarePhenomenaSeen: [...world.infinity.stats.rarePhenomenaSeen],
      passedAirportIds: [...world.infinity.stats.passedAirportIds],
    };
  }

  world.report = report;

  // Infinity Mode & Miltron-assisted bot runs strictly never alter player career records or unlock achievements
  if (world.miltronAssisted || isInfinitySandbox) {
    return;
  }

  world.saveData.flightsCompleted += 1;
  if (outcome === 'normal_landing' && !report.safetyFailed) {
    world.saveData.successfulLandings += 1;
  }
  if (!report.safetyFailed) {
    const ratingBps = Math.round(report.overallRating * 100);
    if (ratingBps > world.saveData.bestRating) {
      world.saveData.bestRating = ratingBps;
    }
  }
  for (const ach of report.newlyUnlockedAchievements) {
    if (!world.saveData.achievements.includes(ach)) {
      world.saveData.achievements.push(ach);
    }
  }
}

function updateFlightPhase(world: FlightWorld): void {
  if (world.phase === 'complete') return;

  const ac = world.aircraft;
  const t = world.terrain;
  const tel = world.telemetry;
  const isInfinity = world.infinity !== null;

  if (ac.crashed) {
    concludeFlight(world, 'catastrophic_crash');
    return;
  }

  switch (world.phase) {
    case 'ground-prep':
      if (ac.throttle >= 0.04 || Math.abs(ac.vx) >= 1.5 || !ac.onGround) {
        world.phase = 'takeoff';
      }
      break;
    case 'takeoff':
      if (!ac.onGround && ac.agl > 12) {
        world.phase = 'climb';
      }
      break;
    case 'climb':
      if (ac.agl >= 110 || ac.x >= t.departureEnd + 1350) {
        world.phase = 'en-route';
      } else if (ac.onGround && ac.x > t.departureEnd + 120) {
        world.phase = 'landing';
      }
      break;
    case 'en-route':
      if ((!isInfinity || t.hasAssignedArrival) && ac.x >= t.arrivalStart - 1600) {
        world.phase = 'approach';
      } else if (ac.onGround && tel.takeoffCompleted) {
        world.phase = 'landing';
      }
      break;
    case 'approach':
      if (isInfinity && !t.hasAssignedArrival && !ac.onGround) {
        world.phase = 'en-route';
      } else if (ac.onGround) {
        world.phase = 'landing';
      }
      break;
    case 'landing':
      if (isInfinity && !ac.onGround && ac.agl > 18) {
        world.phase = 'en-route';
      }
      break;
  }

  // Evaluate safe stop completion (landing on arrival runway or emergency landing outside)
  const pastDeparture = tel.takeoffCompleted || ac.x > t.departureEnd + 60 || (world.infinity?.originOffsetX ?? 0) > 0;
  if (pastDeparture) {
    const nearlyStopped =
      ac.onGround &&
      Math.abs(ac.vx) < 0.55 &&
      Math.abs(ac.vy) < 0.55 &&
      ac.throttle < 0.14;

    if (nearlyStopped) {
      world.stoppedTimer += FIXED_DT;
      const onArrival = isInfinity
        ? ac.surface === 'arrival-runway'
        : ac.x >= t.arrivalStart - 6 &&
          ac.x <= t.arrivalEnd + 6 &&
          ac.surface === 'arrival-runway';
      const requiredStopTime = onArrival ? 0.65 : 0.9;
      if (world.stoppedTimer >= requiredStopTime) {
        concludeFlight(world, onArrival ? 'normal_landing' : 'emergency_landing');
      }
    } else {
      world.stoppedTimer = 0;
    }
  }
}

/**
 * Advances the entire flight simulation by exactly one fixed physics step (dt = FIXED_DT).
 * Completely deterministic for identical initial state and control sequence.
 */
export function stepFlightFixed(
  world: FlightWorld,
  inputs: FlightControlInputs,
  dt: number = FIXED_DT
): PhysicsStepEvents {
  if (world.phase === 'complete') {
    world.reportSettleTimer = Math.max(0, world.reportSettleTimer - dt);
    return {
      touchdownImpactSpeed: 0,
      touchdownSurface: null,
      tailStrike: false,
      bellyScrape: false,
      gearFailed: false,
      structuralCreak: 0,
      crashedNow: false,
      engineFailedNow: false,
    };
  }

  const prevStalled = world.aircraft.stalled;
  const prevAirborne = !world.aircraft.onGround;
  const prevElevator = world.aircraft.elevator;

  world.simTime += dt;

  // Tick transient white-card HUD notice
  if (world.hudNotice) {
    world.hudNotice.timer -= dt;
    if (world.hudNotice.timer <= 0) {
      world.hudNotice = null;
    }
  }

  // 0. Infinity Mode living-world simulation (floating origin, 20-min day clock, chunks, weather, traffic/TCAS, ATC)
  if (world.infinity) {
    shiftInfinityOriginIfNeeded(world);
    stepInfinityEnvironment(world, dt);
    stepInfinityTrafficAndTcas(world, dt);
    stepInfinityAtc(world, dt);
  }

  // Resolve control authority: Miltron AI Bot > Commercial Autopilot > Manual Pilot
  let effectiveInputs = inputs;
  if (world.miltron.enabled) {
    world.miltronAssisted = true;
    world.autopilot.engaged = false;
    effectiveInputs = computeMiltronInputs(world, dt);
    if (!world.miltron.recoverable && !world.miltron.unrecoverableAnnounced) {
      world.miltron.unrecoverableAnnounced = true;
      pushHudNotice(
        world,
        'MILTRON LIMIT',
        'IMPACT UNAVOIDABLE | MITIGATING ATTITUDE',
        'critical',
        4.0
      );
    }
  } else if (
    world.autopilot.engaged ||
    world.autopilot.autoThrottle ||
    world.autopilot.flightDirector
  ) {
    effectiveInputs = applyAutopilotToInputs(world, inputs, dt);
  }

  // 1. Physics integration (Infinity uses exact same aerodynamic engine with infinite fuel & live atmosphere)
  const inf = world.infinity;
  const events = stepAircraftPhysics(
    world.aircraft,
    world.config,
    world.terrain,
    effectiveInputs,
    dt,
    world.simTime,
    inf
      ? {
          infiniteFuel: true,
          atmosphereOverride: {
            wx: inf.atmosphere.wx,
            wy: inf.atmosphere.wy,
            turbulenceLevel: inf.atmosphere.turbulenceLevel,
            airDensityMultiplier: inf.atmosphere.airDensityMultiplier,
          },
        }
      : undefined
  );

  // Track discrete audio spikes for the frame renderer/audio bridge
  if (events.touchdownImpactSpeed > world.lastAudioImpact) {
    world.lastAudioImpact = events.touchdownImpactSpeed;
    world.lastAudioImpactSurface = events.touchdownSurface;
  }
  if (events.structuralCreak > world.lastAudioCreak) {
    world.lastAudioCreak = events.structuralCreak;
  }
  if (events.tailStrike) {
    world.lastAudioTailStrike = true;
  }

  // 2. Vestibular-filtered specific force, jerk, and oscillation metrics
  // Human perception integrates acceleration over ~0.18s rather than 120 Hz contact micro-steps.
  const ac = world.aircraft;
  const filterAlpha = 1 - Math.exp(-dt / 0.18);
  const prevSpecFx = world.lastSpecFx;
  const prevSpecFy = world.lastSpecFy;
  const filtSpecFx = prevSpecFx + (ac.specificForceX - prevSpecFx) * filterAlpha;
  const filtSpecFy = prevSpecFy + (ac.specificForceY - prevSpecFy) * filterAlpha;
  const jerkX = (filtSpecFx - prevSpecFx) / Math.max(0.001, dt);
  const jerkY = (filtSpecFy - prevSpecFy) / Math.max(0.001, dt);
  const jerkGps = Math.hypot(jerkX, jerkY) / GRAVITY;
  world.lastSpecFx = filtSpecFx;
  world.lastSpecFy = filtSpecFy;

  const filtNormalG = world.lastNormalG + (ac.loadFactor - world.lastNormalG) * filterAlpha;
  world.lastNormalG = filtNormalG;

  const omegaSign = Math.abs(ac.omega) > 0.28 ? Math.sign(ac.omega) : 0;
  if (omegaSign !== 0 && world.lastOmegaSign !== 0 && omegaSign !== world.lastOmegaSign) {
    world.oscillationTimer = Math.min(2.0, world.oscillationTimer + 0.45);
  } else {
    world.oscillationTimer = Math.max(0, world.oscillationTimer - dt * 0.45);
  }
  if (omegaSign !== 0) {
    world.lastOmegaSign = omegaSign;
  }
  const oscillationLevel = clamp(world.oscillationTimer / 1.5, 0, 1);

  const wind = inf ? inf.atmosphere : sampleWind(world.terrain, ac.x, ac.y, world.simTime);
  const elevatorDeltaRate = Math.abs(ac.elevator - prevElevator) / Math.max(0.001, dt);

  // 3. Cockpit warning system (LOW_FUEL suppressed strictly in Infinity Mode)
  updateWarningSystem(
    world.warnings,
    ac,
    world.config,
    world.terrain,
    world.phase,
    dt,
    inf !== null
  );

  // 4. Passenger simulation (10 Hz update, plus immediate update on impacts/crash)
  world.passengerTickAccum += dt;
  const forcePassengerUpdate =
    events.touchdownImpactSpeed > 0.8 || events.tailStrike || events.crashedNow;

  if (world.passengerTickAccum >= PASSENGER_DT || forcePassengerUpdate) {
    const pDt = Math.max(world.passengerTickAccum, dt);
    world.passengerTickAccum = 0;

    stepPassengers(
      world.passengers,
      world.passengerSummary,
      {
        normalG: filtNormalG,
        longitudinalG: ac.longitudinalG,
        jerkGps: Math.min(jerkGps, 30),
        pitchRate: Math.abs(ac.omega),
        pitchAngle: Math.abs(ac.theta),
        turbulence: wind.turbulenceLevel,
        oscillationLevel,
        stalled: ac.stalled,
        engineFailed: !ac.engineRunning && !ac.onGround,
        lowTerrainScare:
          world.warnings.active.PULL_UP || world.warnings.active.TERRAIN,
        impactSpeed: events.touchdownImpactSpeed,
        tailStrike: events.tailStrike,
        crashed: events.crashedNow,
      },
      pDt
    );
  }

  // 5. Flight telemetry recording
  recordTelemetryStep(
    world.telemetry,
    {
      ac,
      config: world.config,
      terrain: world.terrain,
      phase: world.phase,
      passengers: world.passengerSummary,
      events,
      turbulenceLevel: wind.turbulenceLevel,
      elevatorDeltaRate,
      oscillationActive: oscillationLevel > 0.45,
      warningCue: world.warnings.pendingAudioCue,
      wasStalled: prevStalled,
      wasAirborne: prevAirborne,
    },
    dt
  );

  world.wasStalled = ac.stalled;
  world.wasAirborne = !ac.onGround;

  // 6. Phase & completion transitions
  updateFlightPhase(world);

  // 6b. ATC Tower clearances, glideslope deviation & GPWS Mode 6 Radio Altimeter callouts
  const activeWarnings = getActiveWarningsSorted(world.warnings);
  const hasCriticalWarning =
    activeWarnings.length > 0 && WARNING_DEFINITIONS[activeWarnings[0]].severity === 'critical';
  updateApproachGuidance(
    world.approach,
    ac,
    world.terrain,
    world.phase,
    world.telemetry.takeoffCompleted,
    hasCriticalWarning || world.warnings.pendingAudioCue !== null,
    dt
  );

  // 7. Smooth visual camera tracking (strictly decoupled from physics!)
  updateCamera(world, dt);

  return events;
}

function updateCamera(world: FlightWorld, dt: number): void {
  const ac = world.aircraft;
  const speedNorm = clamp(ac.groundSpeed / 95, 0, 1.15);
  const aglNorm = clamp(ac.agl / 260, 0, 1);

  // Smooth zoom: crisp close view on runway (3.4 px/m), wider horizon at cruise (1.85 px/m)
  const targetZoom = clamp(3.45 - speedNorm * 0.95 - aglNorm * 0.65, 1.85, 3.45);

  // Keep camera centered tightly on the aircraft's reference point;
  // horizontal framing (28% from left edge) is handled in screen space by renderer.ts,
  // so high forward airspeed can NEVER push the aircraft off the left edge!
  const gentleLeadX = clamp(ac.ax * 0.35, -3.5, 4.5);
  const targetX = ac.x + gentleLeadX;

  // Vertical framing: show runway/ground cleanly when low, follow aircraft smoothly aloft
  const groundBias = ac.agl < 30 ? (30 - ac.agl) * 0.14 : 0;
  const targetY = ac.y + groundBias + clamp(ac.vy * 0.14, -4.5, 4.5);

  const posAlpha = 1 - Math.exp(-9.5 * dt);
  const zoomAlpha = 1 - Math.exp(-4.2 * dt);

  world.camera.x += (targetX - world.camera.x) * posAlpha;
  world.camera.y += (targetY - world.camera.y) * posAlpha;
  world.camera.zoom += (targetZoom - world.camera.zoom) * zoomAlpha;

  // Hard safety tether: camera may never lag more than 6m horizontally or 8m vertically behind aircraft
  world.camera.x = clamp(world.camera.x, ac.x - 6, ac.x + 8);
  world.camera.y = clamp(world.camera.y, ac.y - 8, ac.y + 10);
}

/**
 * Frame-rate independent fixed-timestep runner with catch-up cap (no spiral of death).
 */
export function createFixedFlightRunner() {
  let accumulator = 0;

  return {
    step(world: FlightWorld, frameDt: number, inputs: FlightControlInputs): number {
      const clampedDt = clamp(frameDt, 0, 0.05);
      accumulator = Math.min(accumulator + clampedDt, FIXED_DT * MAX_SUBSTEPS);
      let steps = 0;
      while (accumulator + 1e-9 >= FIXED_DT && steps < MAX_SUBSTEPS) {
        stepFlightFixed(world, inputs, FIXED_DT);
        accumulator = Math.max(0, accumulator - FIXED_DT);
        steps += 1;
      }
      return steps;
    },
    resetAccumulator(): void {
      accumulator = 0;
    },
  };
}
