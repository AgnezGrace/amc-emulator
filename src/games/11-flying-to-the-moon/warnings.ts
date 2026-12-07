import { DEG_TO_RAD } from './config';
import type {
  AircraftConfig,
  AircraftState,
  FlightPhase,
  TerrainProfile,
  WarningDefinition,
  WarningId,
  WarningSystemState,
} from './types';

export const WARNING_DEFINITIONS: Readonly<Record<WarningId, WarningDefinition>> = {
  PULL_UP: {
    id: 'PULL_UP',
    text: 'PULL UP! PULL UP!',
    priority: 100,
    repeatInterval: 1.55,
    severity: 'critical',
  },
  STALL: {
    id: 'STALL',
    text: 'STALL! STALL!',
    priority: 90,
    repeatInterval: 1.45,
    severity: 'critical',
  },
  ENGINE_FAILURE: {
    id: 'ENGINE_FAILURE',
    text: 'ENGINE FAILURE!',
    priority: 80,
    repeatInterval: 6.0,
    severity: 'critical',
  },
  TERRAIN: {
    id: 'TERRAIN',
    text: 'TERRAIN! TERRAIN!',
    priority: 75,
    repeatInterval: 2.3,
    severity: 'critical',
  },
  SINK_RATE: {
    id: 'SINK_RATE',
    text: 'SINK RATE!',
    priority: 70,
    repeatInterval: 2.0,
    severity: 'critical',
  },
  TOO_LOW_GEAR: {
    id: 'TOO_LOW_GEAR',
    text: 'TOO LOW, GEAR!',
    priority: 65,
    repeatInterval: 2.5,
    severity: 'critical',
  },
  DONT_SINK: {
    id: 'DONT_SINK',
    text: "DON'T SINK!",
    priority: 60,
    repeatInterval: 2.3,
    severity: 'caution',
  },
  OVERSPEED: {
    id: 'OVERSPEED',
    text: 'OVERSPEED!',
    priority: 55,
    repeatInterval: 1.9,
    severity: 'critical',
  },
  LOW_FUEL: {
    id: 'LOW_FUEL',
    text: 'LOW FUEL!',
    priority: 45,
    repeatInterval: 8.5,
    severity: 'caution',
  },
};

export const WARNING_PRIORITY_ORDER: readonly WarningId[] = (
  Object.keys(WARNING_DEFINITIONS) as WarningId[]
).sort((a, b) => WARNING_DEFINITIONS[b].priority - WARNING_DEFINITIONS[a].priority);

export function createWarningSystemState(): WarningSystemState {
  const active = {} as Record<WarningId, boolean>;
  const cooldowns = {} as Record<WarningId, number>;
  for (const id of WARNING_PRIORITY_ORDER) {
    active[id] = false;
    cooldowns[id] = 0;
  }
  return {
    active,
    cooldowns,
    currentAudioWarning: null,
    currentAudioTimer: 0,
    triggeredCount: 0,
    distinctTriggered: [],
    pendingAudioCue: null,
  };
}

/**
 * Evaluates physically triggered cockpit warnings with hysteresis, priority interruption,
 * repeat intervals, and duplicate prevention.
 */
export function updateWarningSystem(
  state: WarningSystemState,
  ac: AircraftState,
  config: AircraftConfig,
  terrain: TerrainProfile,
  phase: FlightPhase,
  dt: number,
  infiniteFuel: boolean = false
): WarningId | null {
  state.pendingAudioCue = null;

  for (const id of WARNING_PRIORITY_ORDER) {
    if (state.cooldowns[id] > 0) {
      state.cooldowns[id] = Math.max(0, state.cooldowns[id] - dt);
    }
  }
  if (state.currentAudioTimer > 0) {
    state.currentAudioTimer = Math.max(0, state.currentAudioTimer - dt);
    if (state.currentAudioTimer === 0) {
      state.currentAudioWarning = null;
    }
  }

  if (ac.crashed || phase === 'complete') {
    for (const id of WARNING_PRIORITY_ORDER) {
      state.active[id] = false;
    }
    state.currentAudioWarning = null;
    state.currentAudioTimer = 0;
    return null;
  }

  const airborne = !ac.onGround && ac.agl > 4.0;
  const arrivalExists = terrain.hasAssignedArrival !== false;
  const overArrivalRunway =
    arrivalExists && ac.x >= terrain.arrivalStart - 160 && ac.x <= terrain.arrivalEnd + 40;
  const onStabilizedFinalApproach =
    arrivalExists &&
    ac.x >= terrain.arrivalStart - 1250 &&
    ac.x <= terrain.arrivalEnd + 40 &&
    ac.verticalSpeed > -5.5 &&
    ac.airspeed < 78 &&
    ac.forces.timeToTerrainImpact > 4.2;
  const gentleLandingFlare =
    overArrivalRunway && ac.agl < 35 && ac.verticalSpeed > -4.2 && ac.airspeed < 78;

  // 1. PULL UP! (Predicted imminent terrain collision)
  const tti = ac.forces.timeToTerrainImpact;
  if (airborne && !gentleLandingFlare) {
    if (!state.active.PULL_UP) {
      if (tti < 2.5 && ac.verticalSpeed < -2.2) {
        state.active.PULL_UP = true;
      }
    } else if (tti > 3.6 || ac.verticalSpeed > 0.5) {
      state.active.PULL_UP = false;
    }
  } else {
    state.active.PULL_UP = false;
  }

  // 2. STALL! (Aerodynamic critical angle of attack with hysteresis)
  if (airborne && ac.airspeed > 14) {
    if (!state.active.STALL) {
      if (ac.angleOfAttack > config.criticalAoaPos || ac.forces.flowSeparation > 0.52) {
        state.active.STALL = true;
      }
    } else if (
      ac.angleOfAttack < config.criticalAoaPos - 2.5 * DEG_TO_RAD &&
      ac.forces.flowSeparation < 0.30
    ) {
      state.active.STALL = false;
    }
  } else {
    state.active.STALL = false;
  }

  // 3. ENGINE FAILURE! (Engine shut down or failed while airborne or during takeoff roll)
  const engineFailed = !ac.engineRunning && (airborne || phase === 'takeoff');
  state.active.ENGINE_FAILURE = engineFailed;

  // 4. TERRAIN! (Low clearance over non-runway terrain while descending or terrain closing ahead)
  const terrainClosingAhead =
    ac.forces.predictedClearance < Math.min(24, ac.agl - 2.0);
  const inDepartureClimbout = phase === 'climb' && ac.verticalSpeed >= 0.5 && ac.forces.timeToTerrainImpact > 5.0;
  if (
    airborne &&
    !overArrivalRunway &&
    !onStabilizedFinalApproach &&
    phase !== 'takeoff' &&
    phase !== 'ground-prep' &&
    !inDepartureClimbout
  ) {
    if (!state.active.TERRAIN) {
      if (ac.agl < 58 && (ac.verticalSpeed < -1.0 || terrainClosingAhead)) {
        state.active.TERRAIN = true;
      }
    } else if ((ac.agl > 78 || ac.verticalSpeed > 1.8) && !terrainClosingAhead) {
      state.active.TERRAIN = false;
    }
  } else {
    state.active.TERRAIN = false;
  }

  // 5. SINK RATE! (Excessive descent rate relative to altitude AGL)
  if (airborne && ac.agl < 180) {
    const triggerSink = ac.agl < 45 ? -4.8 : -8.5;
    const clearSink = ac.agl < 45 ? -3.1 : -6.2;
    if (!state.active.SINK_RATE) {
      if (ac.verticalSpeed < triggerSink) {
        state.active.SINK_RATE = true;
      }
    } else if (ac.verticalSpeed > clearSink) {
      state.active.SINK_RATE = false;
    }
  } else {
    state.active.SINK_RATE = false;
  }

  // 6. TOO LOW, GEAR! (Triggered when gear is retracted or collapsed while descending low)
  const gearNotReady = ac.landingGearCondition <= 0.15 || ac.gearDeploy < 0.85;
  if (airborne && gearNotReady) {
    if (!state.active.TOO_LOW_GEAR) {
      if (ac.agl < 80 && (ac.verticalSpeed < -1.0 || (overArrivalRunway && ac.agl < 55))) {
        state.active.TOO_LOW_GEAR = true;
      }
    } else if (ac.agl > 100 || (ac.verticalSpeed > 0.8 && !overArrivalRunway)) {
      state.active.TOO_LOW_GEAR = false;
    }
  } else {
    state.active.TOO_LOW_GEAR = false;
  }

  // 7. DON'T SINK! (Altitude loss immediately after takeoff liftoff)
  if (airborne && phase === 'climb' && ac.agl < 95) {
    if (!state.active.DONT_SINK) {
      if (ac.verticalSpeed < -2.2) {
        state.active.DONT_SINK = true;
      }
    } else if (ac.verticalSpeed > -0.5 || ac.agl > 110) {
      state.active.DONT_SINK = false;
    }
  } else {
    state.active.DONT_SINK = false;
  }

  // 8. OVERSPEED! (Airspeed exceeds aircraft Vne or flap extension speed Vfe with hysteresis)
  const vLimit =
    ac.flaps > 0.72
      ? 72
      : ac.flaps > 0.42
        ? 84
        : ac.flaps > 0.14
          ? 96
          : config.vNeverExceed;
  if (!state.active.OVERSPEED) {
    if (ac.airspeed > vLimit) {
      state.active.OVERSPEED = true;
    }
  } else if (ac.airspeed < vLimit - 6.0) {
    state.active.OVERSPEED = false;
  }

  // 9. LOW FUEL! (< 20% usable fuel remaining while fuel > 0; never triggers in Infinity Mode)
  const fuelRatio = ac.initialFuelMass > 0 ? ac.fuelMass / ac.initialFuelMass : 0;
  state.active.LOW_FUEL = !infiniteFuel && ac.fuelMass > 0 && fuelRatio < 0.2;

  // Pick highest-priority active warning
  let topActive: WarningId | null = null;
  for (const id of WARNING_PRIORITY_ORDER) {
    if (state.active[id]) {
      topActive = id;
      break;
    }
  }

  if (!topActive) {
    return null;
  }

  const def = WARNING_DEFINITIONS[topActive];
  const currentDef = state.currentAudioWarning
    ? WARNING_DEFINITIONS[state.currentAudioWarning]
    : null;

  const canInterrupt = !currentDef || def.priority > currentDef.priority;
  const readyToTrigger = state.cooldowns[topActive] <= 0;

  if (canInterrupt && readyToTrigger) {
    state.currentAudioWarning = topActive;
    state.currentAudioTimer = 0.85; // spoken/annunciator cue window
    state.cooldowns[topActive] = def.repeatInterval;
    state.pendingAudioCue = topActive;
    state.triggeredCount += 1;
    if (!state.distinctTriggered.includes(topActive)) {
      state.distinctTriggered.push(topActive);
    }
  }

  return topActive;
}

export function getActiveWarningsSorted(state: WarningSystemState): WarningId[] {
  const result: WarningId[] = [];
  for (const id of WARNING_PRIORITY_ORDER) {
    if (state.active[id]) {
      result.push(id);
    }
  }
  return result;
}
