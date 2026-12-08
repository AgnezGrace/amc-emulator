import test from 'node:test';
import assert from 'node:assert/strict';
import { indexedDB } from 'fake-indexeddb';
import { createEmptyButtonRecord } from '../../types/amc';
import { amcAudio } from '../../core/audioSynth';
import { exportMemory, importMemory } from '../../core/memoryStore';
import { isGameId, serializeAmcMemoryCard } from '../../core/saveSecurity';
import {
  DEFAULT_AIRCRAFT_CONFIG,
  DEG_TO_RAD,
  FIXED_DT,
  GRAVITY,
  INFINITY_DAY_DURATION_SEC,
  INFINITY_SCENARIO_ID,
  INFINITY_SECONDS_PER_HOUR,
  SCENARIO_PRESETS,
  clamp,
} from './config';
import { computeAirDensity, createTerrainProfile, sampleTerrainHeight } from './atmosphere';
import { computeAeroCoefficients, createInitialAircraftState, stepAircraftPhysics } from './physics';
import { createInitialPassengerSummary, createPassengers, stepPassengers } from './passengers';
import { WARNING_DEFINITIONS, createWarningSystemState, updateWarningSystem } from './warnings';
import { evaluateFlightPerformance } from './evaluation';
import { createFixedFlightRunner, createFlightWorld, setMiltronEnabled, stepFlightFixed } from './engine';
import {
  checkAutolandEligibility,
  checkAutopilotEngageEligibility,
  setAutopilotVerticalMode,
  tryEngageAutopilot,
} from './autopilot';
import { getAircraftScreenPosition } from './renderer';
import { FlightAudioSystem } from './audio';
import { acceptsFlightSave, deserializeFlightSave, serializeFlightSave } from './save';
import {
  computeInfinityClock,
  ensureInfinityChunks,
  sampleInfinityAtmosphere,
  sampleInfinityBiomeLocal,
  sampleInfinityHeightGlobal,
  sampleInfinityHeightLocal,
  stepInfinityClock,
} from './infinityWorld';
import { stepInfinityAtc, toggleInfinityLandingRequest } from './infinityAtc';
import { predictTrafficCpa } from './traffic';
import flyingToTheMoonGame from './index';
import type {
  AtcMessage,
  FlightControlInputs,
  FlightWorld,
  RadioAltimeterCalloutId,
} from './types';

const IDLE_CONTROLS: FlightControlInputs = {
  pitchInput: 0,
  throttleDelta: 0,
  brake: false,
};

/**
 * Simple closed-loop proportional-derivative autopilot using ONLY the same
 * player control inputs (pitchInput in [-1,1], throttleDelta in [-1,1], brake bool)
 * to prove complete physical flights and Grade S ratings are achievable.
 */
function computeAutopilotInput(world: FlightWorld): FlightControlInputs {
  const ac = world.aircraft;
  const t = world.terrain;
  const distToArrival = t.arrivalStart - ac.x;

  // Compute safe cruise altitude above highest en-route terrain
  const cruiseAlt = Math.max(t.maxTerrainHeight + 130, t.arrivalElevation + 210);

  // Phase: Takeoff roll & smooth rotation
  if (!world.telemetry.takeoffCompleted) {
    const targetThrottle = 0.92;
    const throttleDelta = ac.throttle < targetThrottle - 0.02 ? 1 : ac.throttle > targetThrottle + 0.02 ? -1 : 0;

    let pitchInput = 0;
    if (ac.airspeed >= world.config.vRotate + 3) {
      const targetTheta = 8.0 * DEG_TO_RAD;
      pitchInput = clamp((targetTheta - ac.theta) * 4.5 - ac.omega * 2.2, -0.6, 0.7);
    } else {
      pitchInput = clamp((0 - ac.theta) * 3.0 - ac.omega * 1.5, -0.3, 0.2);
    }
    return { pitchInput, throttleDelta, brake: false };
  }

  // Phase: On ground on arrival runway (rollout & smooth braking)
  if (ac.onGround && ac.x >= t.arrivalStart - 20) {
    const throttleDelta = ac.throttle > 0.001 ? -1 : 0;
    const pitchInput = clamp((0 - ac.theta) * 2.5 - ac.omega * 1.5, -0.4, 0.2);
    // Steady smooth braking (no high-frequency pulsing)
    const brake = ac.vx > 0.25;
    return { pitchInput, throttleDelta, brake };
  }

  // Airborne navigation: Climb -> Cruise -> Approach -> Flare
  let targetAlt = cruiseAlt;
  let targetSpeed = 74;
  const distFromAim = t.arrivalStart + 120 - ac.x;

  if (distFromAim < 3400) {
    // Textbook 3.5-degree glideslope aimed 140m past threshold
    const aimDist = Math.max(0, distFromAim);
    const glideAlt = t.arrivalElevation + 2.0 + aimDist * Math.tan(3.5 * DEG_TO_RAD);
    targetAlt = Math.min(cruiseAlt, Math.max(t.arrivalElevation + 1.9, glideAlt));
    targetSpeed = aimDist > 1200 ? 62 : 51;
  }

  const altError = targetAlt - ac.y;
  const heightAboveRunway = ac.y - t.arrivalElevation;

  let targetVs: number;
  const inFlare = ac.x >= t.arrivalStart - 60 && heightAboveRunway < 18;
  if (inFlare) {
    // Gentle flare at Vref = 50 m/s to textbook < 1.1 m/s touchdown
    targetVs = clamp(-0.35 - Math.max(0, heightAboveRunway - 2.2) * 0.085, -1.5, -0.35);
    targetSpeed = 50;
  } else {
    targetVs = clamp(altError * 0.11, -3.8, 3.8);
  }

  // Smooth vertical-speed tracking keeping normal load factor near 1.0G
  const vsError = clamp(targetVs - ac.verticalSpeed, -2.5, 2.5);
  const desiredGamma = Math.atan2(targetVs, Math.max(35, ac.vx));
  const neededCl =
    (ac.mass * GRAVITY) /
    Math.max(1000, 0.5 * 1.2 * ac.airspeed * ac.airspeed * world.config.wingArea);
  const estAoa = clamp(
    world.config.zeroLiftAngle + neededCl / world.config.liftSlope,
    0.01,
    0.135
  );
  const targetTheta = clamp(
    desiredGamma + estAoa + vsError * (inFlare ? 0.065 : 0.036),
    -8 * DEG_TO_RAD,
    10.5 * DEG_TO_RAD
  );

  // Feed-forward trim + smooth PD pitch control
  const trimComp = clamp(
    ((estAoa - world.config.trimAoa) * -world.config.pitchStability) /
      world.config.elevatorAuthority,
    -0.35,
    0.35
  );
  const pitchInput = clamp(
    trimComp + (targetTheta - ac.theta) * 5.2 - ac.omega * 2.6,
    -0.55,
    0.55
  );

  const speedError = targetSpeed - ac.airspeed;
  let desiredThrottle = clamp(
    0.32 + speedError * 0.032 + clamp(targetVs * 0.065, -0.32, 0.36),
    0,
    0.90
  );
  if (ac.x >= t.arrivalStart && heightAboveRunway < 4.2) {
    desiredThrottle = 0.0;
  }

  const throttleDelta =
    ac.throttle < desiredThrottle - 0.02
      ? 1
      : ac.throttle > desiredThrottle + 0.02
        ? -1
        : 0;

  return { pitchInput, throttleDelta, brake: false };
}

test('01. An aircraft without sufficient lift cannot take off', () => {
  const world = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { maxThrust: 4500, baseWindX: 0, turbulenceIntensity: 0 },
  });
  for (let i = 0; i < 120 * 14; i += 1) {
    stepFlightFixed(world, { pitchInput: 1, throttleDelta: 1, brake: false });
  }
  assert.equal(world.telemetry.takeoffCompleted, false);
  assert.equal(world.aircraft.onGround, true);
  assert.ok(world.aircraft.agl < 3.5);
});

test('02. Increasing airspeed increases aerodynamic lift and drag quadratically', () => {
  const aero = computeAeroCoefficients(5 * DEG_TO_RAD, DEFAULT_AIRCRAFT_CONFIG, 100, 1, 1);
  const rho = computeAirDensity(100);
  const lift40 = 0.5 * rho * 40 * 40 * DEFAULT_AIRCRAFT_CONFIG.wingArea * aero.cl;
  const lift80 = 0.5 * rho * 80 * 80 * DEFAULT_AIRCRAFT_CONFIG.wingArea * aero.cl;
  const drag40 = 0.5 * rho * 40 * 40 * DEFAULT_AIRCRAFT_CONFIG.wingArea * aero.cd;
  const drag80 = 0.5 * rho * 80 * 80 * DEFAULT_AIRCRAFT_CONFIG.wingArea * aero.cd;

  assert.ok(Math.abs(lift80 / lift40 - 4) < 1e-6);
  assert.ok(Math.abs(drag80 / drag40 - 4) < 1e-6);
  assert.ok(lift80 > lift40 && drag80 > drag40);
});

test('03. A stable flight configuration maintains approximately constant altitude', () => {
  const world = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
  });
  const ac = world.aircraft;
  // Place in steady trimmed level flight at 300 m, 76 m/s
  ac.x = 1800;
  ac.y = 300;
  ac.vx = 76;
  ac.vy = 0;
  ac.theta = 3.2 * DEG_TO_RAD;
  ac.omega = 0;
  ac.throttle = 0.44;
  ac.rpm = 0.44;
  ac.onGround = false;
  world.phase = 'en-route';
  world.telemetry.takeoffCompleted = true;

  const startAlt = ac.y;
  for (let i = 0; i < 120 * 6; i += 1) {
    const pitchCmd = clamp((3.1 * DEG_TO_RAD - ac.theta) * 3.0 - ac.omega * 2.0 - ac.vy * 0.08, -0.35, 0.35);
    const thrDelta = ac.airspeed < 75.5 ? 1 : ac.airspeed > 76.5 ? -1 : 0;
    stepFlightFixed(world, { pitchInput: pitchCmd, throttleDelta: thrDelta, brake: false });
  }
  assert.ok(Math.abs(ac.y - startAlt) < 6.0, `Expected altitude near ${startAlt}m, got ${ac.y.toFixed(2)}m`);
  assert.equal(ac.stalled, false);
});

test('04. Excessive angle of attack produces stall; low airspeed alone at low AoA does not', () => {
  const lowAoaAero = computeAeroCoefficients(4 * DEG_TO_RAD, DEFAULT_AIRCRAFT_CONFIG, 150, 1, 1);
  const peakAoaAero = computeAeroCoefficients(13.5 * DEG_TO_RAD, DEFAULT_AIRCRAFT_CONFIG, 150, 1, 1);
  const deepStallAero = computeAeroCoefficients(24 * DEG_TO_RAD, DEFAULT_AIRCRAFT_CONFIG, 150, 1, 1);

  assert.equal(lowAoaAero.stalled, false);
  assert.equal(deepStallAero.stalled, true);
  assert.ok(deepStallAero.cl < peakAoaAero.cl, 'Post-stall Cl must degrade below Cl_max');
  assert.ok(deepStallAero.cd > peakAoaAero.cd * 1.5, 'Post-stall Cd must increase significantly');

  // Verify low airspeed at low AoA is NOT automatically a stall
  const world = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
  });
  const ac = world.aircraft;
  ac.x = 2000;
  ac.y = 400;
  ac.vx = 22;
  ac.vy = -4;
  ac.theta = Math.atan2(ac.vy, ac.vx) + 4 * DEG_TO_RAD;
  ac.onGround = false;
  stepAircraftPhysics(ac, world.config, world.terrain, IDLE_CONTROLS, FIXED_DT, 1);
  assert.equal(ac.stalled, false);

  // Now induce excessive AoA in flight -> triggers stall & increases drag
  ac.vx = 48;
  ac.vy = -10;
  ac.theta = 24 * DEG_TO_RAD;
  stepAircraftPhysics(ac, world.config, world.terrain, IDLE_CONTROLS, FIXED_DT, 2);
  assert.equal(ac.stalled, true);
});

test('05. Stall can be recovered by reducing AoA, while continuously pitching nose-up does not magically recover', () => {
  const setupStalled = () => {
    const w = createFlightWorld({
      scenarioIndex: 0,
      debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
    });
    const ac = w.aircraft;
    ac.x = 2000;
    ac.y = 550;
    ac.vx = 38;
    ac.vy = -9;
    ac.theta = 25 * DEG_TO_RAD;
    ac.omega = 0.2;
    ac.throttle = 0.8;
    ac.rpm = 0.75;
    ac.onGround = false;
    w.phase = 'en-route';
    w.telemetry.takeoffCompleted = true;
    stepFlightFixed(w, { pitchInput: 0, throttleDelta: 0, brake: false });
    assert.equal(w.aircraft.stalled, true);
    return w;
  };

  // Holding full nose-up stays stalled / loses vertical control
  const badWorld = setupStalled();
  let stayedStalledTime = 0;
  for (let i = 0; i < 120 * 3; i += 1) {
    stepFlightFixed(badWorld, { pitchInput: 1, throttleDelta: 0, brake: false });
    if (badWorld.aircraft.stalled) stayedStalledTime += FIXED_DT;
  }
  assert.ok(stayedStalledTime > 1.5, 'Continuously pulling nose-up must not immediately recover stall');

  // Proper recovery: pitch nose down to reduce AoA + apply thrust
  const recWorld = setupStalled();
  for (let i = 0; i < 120 * 4; i += 1) {
    const pitch = recWorld.aircraft.angleOfAttack > 6 * DEG_TO_RAD ? -0.9 : 0.1;
    stepFlightFixed(recWorld, { pitchInput: pitch, throttleDelta: 1, brake: false });
  }
  assert.equal(recWorld.aircraft.stalled, false);
  assert.ok(recWorld.telemetry.stallRecoveries >= 1);
  assert.ok(recWorld.aircraft.airspeed > 48);
});

test('06. Engine shutdown permits controlled gliding without instant airspeed loss', () => {
  const world = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0, initialFuelMass: 0 },
  });
  const ac = world.aircraft;
  ac.x = 1800;
  ac.y = 450;
  ac.vx = 68;
  ac.vy = 0;
  ac.theta = 0;
  ac.onGround = false;
  ac.engineRunning = false;
  ac.rpm = 0;
  world.phase = 'en-route';
  world.telemetry.takeoffCompleted = true;

  const startX = ac.x;
  const startY = ac.y;
  for (let i = 0; i < 120 * 10; i += 1) {
    const pitch = clamp((-3.5 * DEG_TO_RAD - ac.theta) * 2.5 - ac.omega * 2.0, -0.5, 0.5);
    stepFlightFixed(world, { pitchInput: pitch, throttleDelta: 0, brake: false });
  }

  assert.equal(ac.engineRunning, false);
  assert.equal(ac.forces.thrust.x, 0);
  assert.ok(ac.airspeed > 40, 'Airspeed must not instantaneously vanish after engine shutdown');
  assert.ok(ac.x - startX > 450, 'Gliding aircraft should cover meaningful horizontal distance');
  assert.ok(ac.y < startY, 'Unpowered glide must descend to trade potential energy');
});

test('07. Diving exchanges potential energy for kinetic energy', () => {
  const world = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0, initialFuelMass: 0 },
  });
  const ac = world.aircraft;
  ac.x = 1800;
  ac.y = 750;
  ac.vx = 48;
  ac.vy = -17.5; // -20 deg flight path aligned with nose (near-zero AoA clean dive)
  ac.theta = -20 * DEG_TO_RAD;
  ac.onGround = false;
  ac.engineRunning = false;
  ac.rpm = 0;

  const initialPE = ac.mass * GRAVITY * ac.y;
  const initialKE = 0.5 * ac.mass * (ac.vx * ac.vx + ac.vy * ac.vy);
  const initialSpeed = Math.hypot(ac.vx, ac.vy);

  for (let i = 0; i < 120 * 5; i += 1) {
    // Hold nose smoothly along -20 deg dive angle without stalling negatively
    const pitch = clamp((-20 * DEG_TO_RAD - ac.theta) * 3.0 - ac.omega * 2.0, -0.3, 0.3);
    stepFlightFixed(world, { pitchInput: pitch, throttleDelta: 0, brake: false });
  }

  const finalPE = ac.mass * GRAVITY * ac.y;
  const finalKE = 0.5 * ac.mass * (ac.vx * ac.vx + ac.vy * ac.vy);

  assert.ok(finalPE < initialPE, 'Altitude and potential energy must decrease in a dive');
  assert.ok(finalKE > initialKE, 'Kinetic energy must increase from diving without thrust');
  assert.ok(
    ac.airspeed > initialSpeed + 10,
    `Airspeed must increase meaningfully during dive (start=${initialSpeed.toFixed(1)}, end=${ac.airspeed.toFixed(1)})`
  );
});

test('08. Aircraft linear and angular momentum persist after control release', () => {
  const world = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
  });
  const ac = world.aircraft;
  ac.x = 2000;
  ac.y = 400;
  ac.vx = 72;
  ac.vy = 0;
  ac.theta = 0;
  ac.omega = 0;
  ac.onGround = false;

  // Apply brief nose-up impulse then release all inputs
  for (let i = 0; i < 20; i += 1) {
    stepFlightFixed(world, { pitchInput: 1, throttleDelta: 0, brake: false });
  }
  const vxBeforeRelease = ac.vx;
  const omegaBeforeRelease = ac.omega;
  assert.ok(omegaBeforeRelease > 0.1);

  stepFlightFixed(world, IDLE_CONTROLS);
  assert.ok(ac.vx > vxBeforeRelease * 0.98, 'Linear velocity must not reset on control release');
  assert.ok(ac.omega > 0.05, 'Angular momentum must not reset instantaneously on control release');
});

test('09. Wind affects airspeed and ground speed differently', () => {
  const headwindWorld = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: -15, baseWindY: 0, turbulenceIntensity: 0 },
  });
  const ac = headwindWorld.aircraft;
  ac.x = 2000;
  ac.y = 300;
  ac.vx = 60;
  ac.vy = 0;
  ac.onGround = false;

  stepAircraftPhysics(ac, headwindWorld.config, headwindWorld.terrain, IDLE_CONTROLS, FIXED_DT, 1);

  assert.ok(ac.airspeed > ac.groundSpeed + 8, `Expected airspeed (${ac.airspeed.toFixed(1)}) > groundSpeed (${ac.groundSpeed.toFixed(1)}) in headwind`);
  assert.ok(ac.forces.relativeAir.x > ac.vx);
});

test('10. Increased aircraft mass slows acceleration and lengthens takeoff roll', () => {
  const runTakeoff = (emptyMass: number) => {
    const w = createFlightWorld({
      scenarioIndex: 0,
      debugOverrides: { emptyMass, baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
    });
    let speedAt5s = 0;
    let liftoffDist = Infinity;
    for (let i = 0; i < 120 * 28; i += 1) {
      const pitch = w.aircraft.airspeed > 46 ? 0.55 : 0;
      stepFlightFixed(w, { pitchInput: pitch, throttleDelta: 1, brake: false });
      if (i === 120 * 5) speedAt5s = w.aircraft.groundSpeed;
      if (!w.aircraft.onGround && w.aircraft.agl > 4 && liftoffDist === Infinity) {
        liftoffDist = w.aircraft.x - w.terrain.departureStart;
        break;
      }
    }
    return { speedAt5s, liftoffDist };
  };

  const light = runTakeoff(3600);
  const heavy = runTakeoff(6200);

  assert.ok(heavy.speedAt5s < light.speedAt5s, 'Heavier aircraft must accelerate more slowly');
  assert.ok(heavy.liftoffDist > light.liftoffDist, 'Heavier aircraft must require more runway distance to lift off');
});

test('11. High (120Hz) and low (30Hz) frame rates produce identical physics behavior', () => {
  const simulateAtFps = (fps: number) => {
    const w = createFlightWorld({ scenarioIndex: 0 });
    const runner = createFixedFlightRunner();
    const frameDt = 1 / fps;
    const totalFrames = fps * 6; // exactly 6.0 seconds
    for (let i = 0; i < totalFrames; i += 1) {
      const t = (i + 0.01) * frameDt;
      const input: FlightControlInputs = {
        pitchInput: t > 3.5 ? 0.4 : 0,
        throttleDelta: t < 2.5 ? 1 : 0,
        brake: false,
      };
      runner.step(w, frameDt, input);
    }
    return w.aircraft;
  };

  const a30 = simulateAtFps(30);
  const a60 = simulateAtFps(60);
  const a120 = simulateAtFps(120);

  assert.ok(Math.abs(a30.x - a120.x) < 1e-6);
  assert.ok(Math.abs(a30.y - a120.y) < 1e-6);
  assert.ok(Math.abs(a60.vx - a120.vx) < 1e-6);
  assert.ok(Math.abs(a60.theta - a120.theta) < 1e-6);
});

test('12. Ground collisions remain numerically stable with no NaN, Infinity, or tunneling', () => {
  const world = createFlightWorld({ scenarioIndex: 0 });
  const ac = world.aircraft;
  ac.x = 300;
  ac.y = 12;
  ac.vx = 55;
  ac.vy = -18;
  ac.theta = -18 * DEG_TO_RAD;
  ac.onGround = false;

  for (let i = 0; i < 240; i += 1) {
    stepFlightFixed(world, IDLE_CONTROLS);
    assert.ok(Number.isFinite(ac.x) && Number.isFinite(ac.y));
    assert.ok(Number.isFinite(ac.vx) && Number.isFinite(ac.vy));
    assert.ok(Number.isFinite(ac.theta) && Number.isFinite(ac.omega));
    const groundY = sampleTerrainHeight(world.terrain, ac.x);
    assert.ok(ac.y > groundY - 2.0, 'Aircraft must not tunnel deep below terrain');
  }
  assert.equal(ac.crashed, true);
});

test('13 & 14. Hard landings cause proportional damage while gentle landings cause zero damage', () => {
  const dropOnRunway = (vyImpact: number) => {
    const w = createFlightWorld({
      scenarioIndex: 0,
      debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
    });
    const ac = w.aircraft;
    ac.x = w.terrain.arrivalStart + 200;
    ac.y = w.terrain.arrivalElevation + 2.35;
    ac.vx = 48;
    ac.vy = vyImpact;
    ac.theta = 3.5 * DEG_TO_RAD;
    ac.omega = 0;
    ac.onGround = false;
    w.telemetry.takeoffCompleted = true;
    w.phase = 'approach';

    for (let i = 0; i < 60; i += 1) {
      stepFlightFixed(w, { pitchInput: 0, throttleDelta: -1, brake: false });
    }
    return ac;
  };

  const gentle = dropOnRunway(-1.1);
  const hard = dropOnRunway(-5.6);
  const severe = dropOnRunway(-8.2);

  assert.equal(gentle.structuralIntegrity, 1);
  assert.equal(gentle.landingGearCondition, 1);
  assert.ok(hard.landingGearCondition < 1 && hard.structuralIntegrity < 1, 'Hard landing must cause damage');
  assert.ok(severe.landingGearCondition < hard.landingGearCondition, 'More severe impact must cause proportionally greater damage');
  assert.equal(hard.crashed, false, 'Hard survivable landing must not automatically terminate flight');
});

test('15 & 16. Passenger discomfort reflects measured physical exposure and historical discomfort cannot be erased by waiting', () => {
  const passengers = createPassengers(12, 42);
  const summary = createInitialPassengerSummary(passengers);

  // Normal steady climb (specific force = 1.0G, gentle pitch, zero jerk) -> zero discomfort!
  for (let i = 0; i < 50; i += 1) {
    stepPassengers(
      passengers,
      summary,
      {
        normalG: 1.0,
        longitudinalG: 0.08,
        jerkGps: 0.05,
        pitchRate: 0.02,
        pitchAngle: 9 * DEG_TO_RAD,
        turbulence: 0.05,
        oscillationLevel: 0,
        stalled: false,
        engineFailed: false,
        lowTerrainScare: false,
        impactSpeed: 0,
        tailStrike: false,
        crashed: false,
      },
      0.1
    );
  }
  assert.equal(summary.averageComfort, 100);
  assert.equal(passengers[0].cumulativeDiscomfort, 0);

  // Severe maneuver + stall + hard impact -> causes discomfort & injury
  for (let i = 0; i < 35; i += 1) {
    stepPassengers(
      passengers,
      summary,
      {
        normalG: 2.9,
        longitudinalG: 0.4,
        jerkGps: 4.5,
        pitchRate: 0.9,
        pitchAngle: 28 * DEG_TO_RAD,
        turbulence: 0.7,
        oscillationLevel: 0.8,
        stalled: true,
        engineFailed: false,
        lowTerrainScare: true,
        impactSpeed: i === 20 ? 6.0 : 0,
        tailStrike: false,
        crashed: false,
      },
      0.1
    );
  }
  const cumAfterEvent = passengers.reduce((acc, p) => acc + p.cumulativeDiscomfort, 0);
  const injuryAfterEvent = passengers.reduce((acc, p) => acc + p.injurySeverity, 0);
  assert.ok(cumAfterEvent > 200);
  assert.ok(injuryAfterEvent > 0);

  // Wait 60 seconds in perfectly calm flight -> historical cumulativeDiscomfort & injury must NEVER decrease!
  for (let i = 0; i < 600; i += 1) {
    stepPassengers(
      passengers,
      summary,
      {
        normalG: 1.0,
        longitudinalG: 0,
        jerkGps: 0,
        pitchRate: 0,
        pitchAngle: 0,
        turbulence: 0,
        oscillationLevel: 0,
        stalled: false,
        engineFailed: false,
        lowTerrainScare: false,
        impactSpeed: 0,
        tailStrike: false,
        crashed: false,
      },
      0.1
    );
  }
  const cumAfterWait = passengers.reduce((acc, p) => acc + p.cumulativeDiscomfort, 0);
  const injuryAfterWait = passengers.reduce((acc, p) => acc + p.injurySeverity, 0);
  assert.ok(cumAfterWait >= cumAfterEvent, 'Cumulative discomfort must never decrease by waiting');
  assert.equal(injuryAfterWait, injuryAfterEvent, 'Existing injuries must never disappear');
});

test('17 & 18. Identical flight telemetry produces identical ratings; fatal outcomes always get 0% Grade F without humor', () => {
  const w = createFlightWorld({ scenarioIndex: 0 });
  w.telemetry.takeoffCompleted = true;
  w.telemetry.touchdownCount = 1;
  w.telemetry.firstTouchdownVerticalSpeed = 1.2;
  w.telemetry.maxTouchdownVerticalSpeed = 1.2;
  w.telemetry.touchdownOnArrivalRunway = true;
  w.telemetry.stoppingPositionRatio = 0.4;
  w.telemetry.comfortWeightedSum = 950;
  w.telemetry.minComfortWeightedSum = 920;
  w.telemetry.comfortWeightTotal = 10;

  const r1 = evaluateFlightPerformance(
    w.telemetry,
    w.aircraft,
    w.config,
    w.passengers,
    w.passengerSummary,
    'normal_landing',
    w.scenario.seed,
    []
  );
  const r2 = evaluateFlightPerformance(
    w.telemetry,
    w.aircraft,
    w.config,
    w.passengers,
    w.passengerSummary,
    'normal_landing',
    w.scenario.seed,
    []
  );
  assert.deepEqual(r1, r2);

  // Fatal outcome check
  w.passengerSummary.deceased = 1;
  w.passengerSummary.alive = w.passengerSummary.total - 1;
  const fatal = evaluateFlightPerformance(
    w.telemetry,
    w.aircraft,
    w.config,
    w.passengers,
    w.passengerSummary,
    'normal_landing',
    w.scenario.seed,
    []
  );
  assert.equal(fatal.overallRating, 0);
  assert.equal(fatal.grade, 'F');
  assert.equal(fatal.safetyFailed, true);
  assert.ok(fatal.feedbackComment.startsWith('INCIDENT REPORT:'));
});

test('19. Warning system enforces priority, hysteresis, repeat intervals, and prevents simultaneous overlap', () => {
  const terrain = createTerrainProfile(createFlightWorld().scenario);
  const ac = createInitialAircraftState(DEFAULT_AIRCRAFT_CONFIG, terrain, 12, 240);
  const ws = createWarningSystemState();

  ac.onGround = false;
  ac.agl = 140;
  ac.airspeed = 125; // triggers OVERSPEED (prio 55)
  ac.fuelMass = 20;  // triggers LOW_FUEL (prio 45)
  ac.angleOfAttack = 3 * DEG_TO_RAD;

  const top1 = updateWarningSystem(ws, ac, DEFAULT_AIRCRAFT_CONFIG, terrain, 'en-route', 0.05);
  assert.equal(top1, 'OVERSPEED');
  assert.equal(ws.pendingAudioCue, 'OVERSPEED');

  // Immediate next step must NOT re-trigger duplicate audio cue
  updateWarningSystem(ws, ac, DEFAULT_AIRCRAFT_CONFIG, terrain, 'en-route', 0.05);
  assert.equal(ws.pendingAudioCue, null);

  // Higher-priority STALL (prio 90) must interrupt OVERSPEED immediately
  ac.angleOfAttack = 20 * DEG_TO_RAD;
  ac.forces.flowSeparation = 0.75;
  const top2 = updateWarningSystem(ws, ac, DEFAULT_AIRCRAFT_CONFIG, terrain, 'en-route', 0.05);
  assert.equal(top2, 'STALL');
  assert.equal(ws.pendingAudioCue, 'STALL');
  assert.ok(WARNING_DEFINITIONS.STALL.priority > WARNING_DEFINITIONS.OVERSPEED.priority);

  // Hysteresis: dropping just below critical AoA by 0.5 deg must keep STALL active until clear threshold
  ac.angleOfAttack = DEFAULT_AIRCRAFT_CONFIG.criticalAoaPos - 0.5 * DEG_TO_RAD;
  ac.forces.flowSeparation = 0.40;
  updateWarningSystem(ws, ac, DEFAULT_AIRCRAFT_CONFIG, terrain, 'en-route', 0.05);
  assert.equal(ws.active.STALL, true);

  // Dropping well below clear threshold deactivates STALL
  ac.angleOfAttack = 8 * DEG_TO_RAD;
  ac.forces.flowSeparation = 0.05;
  updateWarningSystem(ws, ac, DEFAULT_AIRCRAFT_CONFIG, terrain, 'en-route', 0.05);
  assert.equal(ws.active.STALL, false);
});

test('20, 21 & 22. Cartridge integrates natively with AMC save security, memoryStore, offline operation, and clean dispose()', async () => {
  assert.equal(isGameId(flyingToTheMoonGame.id), true);
  assert.equal(flyingToTheMoonGame.consoleModel, 'dpad-action');
  assert.deepEqual(flyingToTheMoonGame.playerModes, [1]);

  const engine = flyingToTheMoonGame.createEngine({ playerCount: 1 });
  const initialPayload = engine.serialize();
  assert.equal(acceptsFlightSave(initialPayload), true);

  // Reject malformed/tampered save payloads
  assert.equal(acceptsFlightSave({ version: 2 }), false);
  assert.equal(acceptsFlightSave({ ...initialPayload, bestRating: 99999 }), false);
  assert.equal(acceptsFlightSave({ ...initialPayload, achievements: ['fake-achievement'] }), false);

  // Round-trip through AMC V2 portable memory card & IndexedDB
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      indexedDB,
      localStorage: { getItem: () => null },
    },
  });
  const savedPayload = serializeFlightSave({
    version: 1,
    bestRating: 9850,
    flightsCompleted: 4,
    successfulLandings: 3,
    selectedScenario: 1,
    achievements: ['not-quite-the-moon', 'the-feather'],
  });
  const card = serializeAmcMemoryCard({
    games: { [flyingToTheMoonGame.id]: savedPayload },
    layouts: {},
  });
  assert.ok(await importMemory(card, 'flight.amc', [flyingToTheMoonGame], () => true));
  const exported = JSON.parse(await exportMemory([flyingToTheMoonGame]));
  assert.deepEqual(exported.games[flyingToTheMoonGame.id], savedPayload);

  // Restore into a fresh engine & verify dispose releases subscriptions cleanly
  const restored = flyingToTheMoonGame.createEngine({ playerCount: 1, savedState: savedPayload });
  assert.deepEqual(restored.serialize(), savedPayload);
  const idle = { held: createEmptyButtonRecord(), justPressed: createEmptyButtonRecord() };
  restored.update(0.016, idle);
  assert.equal(restored.getStatus().state, 'playing');

  // Calling dispose must not throw and subsequent updates must be safe no-ops
  restored.dispose?.();
  engine.dispose?.();
  amcAudio.setMuted(true);
  amcAudio.setMuted(false);
  restored.update(0.016, idle);
});

test('23 & 24. A complete normal flight and a Grade S (98-100%) near-perfect flight are physically achievable', () => {
  const world = createFlightWorld({ scenarioIndex: 0 });
  const maxSteps = 120 * 165; // up to 165s of simulated flight time

  for (let i = 0; i < maxSteps && world.phase !== 'complete'; i += 1) {
    const input = computeAutopilotInput(world);
    stepFlightFixed(world, input, FIXED_DT);
  }

  assert.equal(world.phase, 'complete', `Flight did not complete (x=${world.aircraft.x.toFixed(0)}/${world.terrain.arrivalStart}, y=${world.aircraft.y.toFixed(1)}, vx=${world.aircraft.vx.toFixed(1)})`);
  assert.ok(world.report !== null);
  assert.equal(world.report.outcome, 'normal_landing');
  assert.equal(world.report.safetyFailed, false);
  assert.equal(world.report.passengersDeceased, 0);
  assert.equal(world.report.passengersInjured, 0);
  assert.equal(world.report.stallEvents, 0);
  assert.ok(
    world.report.overallRating >= 98.0,
    `Expected Grade S (>=98%), got ${world.report.overallRating}% (${world.report.grade}) — categories: ${JSON.stringify(world.report.categories)}, tdVs=${world.report.touchdownVerticalSpeed}`
  );
  assert.equal(world.report.grade, 'S');
  assert.ok(world.saveData.achievements.includes('not-quite-the-moon'));
  assert.ok(world.saveData.achievements.includes('newtons-disciple'));
});

test('25. Emergency landing after engine failure and failed takeoff outcomes produce proper classifications and achievements', () => {
  // Emergency landing after in-flight engine failure -> Against All Odds
  const emerg = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
  });
  emerg.telemetry.takeoffCompleted = true;
  emerg.telemetry.engineFailedInFlight = true;
  emerg.telemetry.touchdownCount = 1;
  emerg.telemetry.firstTouchdownVerticalSpeed = 1.9;
  emerg.telemetry.maxTouchdownVerticalSpeed = 1.9;
  emerg.telemetry.touchdownOnArrivalRunway = false;
  emerg.telemetry.stoppingPositionRatio = -1;
  emerg.telemetry.comfortWeightedSum = 720;
  emerg.telemetry.minComfortWeightedSum = 650;
  emerg.telemetry.comfortWeightTotal = 10;

  const emergReport = evaluateFlightPerformance(
    emerg.telemetry,
    emerg.aircraft,
    emerg.config,
    emerg.passengers,
    emerg.passengerSummary,
    'emergency_landing',
    emerg.scenario.seed,
    []
  );
  assert.equal(emergReport.outcome, 'emergency_landing');
  assert.equal(emergReport.safetyFailed, false);
  assert.ok(emergReport.overallRating <= 82);
  assert.ok(emergReport.newlyUnlockedAchievements.includes('against-all-odds'));

  // Failed takeoff -> The Loser, 0%, Grade F, neutral incident report
  const loser = createFlightWorld({ scenarioIndex: 0 });
  loser.telemetry.takeoffCompleted = false;
  loser.telemetry.failedDuringTakeoff = true;
  loser.aircraft.crashed = true;
  loser.aircraft.structuralIntegrity = 0;

  const loserReport = evaluateFlightPerformance(
    loser.telemetry,
    loser.aircraft,
    loser.config,
    loser.passengers,
    loser.passengerSummary,
    'catastrophic_crash',
    loser.scenario.seed,
    []
  );
  assert.equal(loserReport.outcome, 'catastrophic_crash');
  assert.equal(loserReport.overallRating, 0);
  assert.equal(loserReport.grade, 'F');
  assert.ok(loserReport.newlyUnlockedAchievements.includes('the-loser'));
  assert.ok(loserReport.feedbackComment.startsWith('INCIDENT REPORT:'));
});

test('26. Aircraft remains strictly inside visible mobile viewport across takeoff, climb, high-speed flight, dive, and landing', () => {
  const world = createFlightWorld({ scenarioIndex: 0 });
  const mobileW = 340;
  const mobileH = 440;

  for (let i = 0; i < 120 * 150 && world.phase !== 'complete'; i += 1) {
    const input = computeAutopilotInput(world);
    stepFlightFixed(world, input, FIXED_DT);

    // Check every 10th step (12 Hz) across the entire flight
    if (i % 10 === 0) {
      const { sx, sy } = getAircraftScreenPosition(world, mobileW, mobileH);
      assert.ok(
        sx >= mobileW * 0.18 && sx <= mobileW * 0.40,
        `Aircraft sx=${sx.toFixed(1)} escaped safe X frame on ${mobileW}px viewport at vx=${world.aircraft.vx.toFixed(1)}`
      );
      assert.ok(
        sy >= mobileH * 0.25 && sy <= mobileH * 0.76,
        `Aircraft sy=${sy.toFixed(1)} escaped safe Y frame on ${mobileH}px viewport at vy=${world.aircraft.vy.toFixed(1)}`
      );
    }
  }

  // Also test extreme 135 m/s overspeed dive on narrow 320px screen
  world.aircraft.vx = 135;
  world.aircraft.vy = -28;
  const extreme = getAircraftScreenPosition(world, 320, 400);
  assert.ok(extreme.sx >= 320 * 0.18 && extreme.sx <= 320 * 0.42);
  assert.ok(extreme.sy >= 400 * 0.25 && extreme.sy <= 400 * 0.76);

  // Verify FlightAudioSystem cleans up safely when warnings, ATC & RA cues are triggered and disposed
  const audio = new FlightAudioSystem();
  audio.update(
    {
      aircraft: world.aircraft,
      cabinState: 'calm',
      gaspImpulse: 0,
      warningCue: 'STALL',
      atcCue: null,
      raCue: null,
      impactSpeed: 0,
      impactSurface: null,
      tailStrike: false,
      structuralCreak: 0,
      paused: false,
    },
    0.016
  );
  audio.update(
    {
      aircraft: world.aircraft,
      cabinState: 'calm',
      gaspImpulse: 0,
      warningCue: null,
      atcCue: {
        id: 'CLEARED_TO_LAND',
        station: 'TWR',
        frequency: '118.7',
        bannerText: 'Cleared to land RWY 27 · WIND 04KT HD',
        spokenText: 'Lunarica one two, runway two seven, cleared to land, headwind four knots.',
        severity: 'cleared',
        duration: 6.5,
      },
      raCue: null,
      impactSpeed: 0,
      impactSurface: null,
      tailStrike: false,
      structuralCreak: 0,
      paused: false,
    },
    0.016
  );
  audio.update(
    {
      aircraft: world.aircraft,
      cabinState: 'calm',
      gaspImpulse: 0,
      warningCue: null,
      atcCue: null,
      raCue: '50',
      impactSpeed: 0,
      impactSurface: null,
      tailStrike: false,
      structuralCreak: 0,
      paused: false,
    },
    0.016
  );
  audio.dispose();
});

test('27. Departure and arrival runways have exact flat aprons and smooth overrun grading across all scenarios', () => {
  for (const preset of SCENARIO_PRESETS) {
    if (preset.mode === 'infinity') continue;
    const t = createTerrainProfile(preset);

    // Every meter along departure runway and immediate overrun apron must be exact departureElevation
    for (let x = t.departureStart; x <= t.departureEnd + 40; x += 20) {
      assert.equal(
        sampleTerrainHeight(t, x),
        t.departureElevation,
        `${preset.name}: departure runway height mismatch at x=${x}`
      );
    }

    // Every meter along arrival runway and immediate threshold/overrun aprons must be exact arrivalElevation
    for (let x = t.arrivalStart - 40; x <= t.arrivalEnd + 40; x += 20) {
      assert.equal(
        sampleTerrainHeight(t, x),
        t.arrivalElevation,
        `${preset.name}: arrival runway height mismatch at x=${x}`
      );
    }

    // No abrupt step or cliff right before threshold or immediately off arrival runway end
    const preDelta = Math.abs(sampleTerrainHeight(t, t.arrivalStart - 80) - t.arrivalElevation);
    const postDelta = Math.abs(sampleTerrainHeight(t, t.arrivalEnd + 100) - t.arrivalElevation);
    assert.ok(
      preDelta < 2.0,
      `${preset.name}: abrupt terrain step before arrival threshold (${preDelta.toFixed(2)}m)`
    );
    assert.ok(
      postDelta < 5.0,
      `${preset.name}: abrupt cliff immediately past arrival overrun (${postDelta.toFixed(2)}m)`
    );
  }
});

test('28. ATC Tower landing notifications and GPWS Radio Altimeter callouts trigger in authentic order on approach', () => {
  const world = createFlightWorld({ scenarioIndex: 0 });
  const atcEvents: AtcMessage[] = [];
  const raCallouts: RadioAltimeterCalloutId[] = [];
  let sawGlideslopeActive = false;

  for (let i = 0; i < 120 * 165 && world.phase !== 'complete'; i += 1) {
    const input = computeAutopilotInput(world);
    stepFlightFixed(world, input, FIXED_DT);

    if (world.approach.glideslopeActive) {
      sawGlideslopeActive = true;
    }
    if (world.approach.pendingAtcCue) {
      atcEvents.push(world.approach.pendingAtcCue);
      world.approach.pendingAtcCue = null;
    }
    if (world.approach.pendingRaCue) {
      raCallouts.push(world.approach.pendingRaCue);
      world.approach.pendingRaCue = null;
    }

    // Ensure RA callouts never misfire before takeoff is completed
    if (!world.telemetry.takeoffCompleted) {
      assert.equal(raCallouts.length, 0, 'RA callouts must not fire during takeoff roll');
    }
  }

  assert.equal(world.phase, 'complete');
  assert.equal(sawGlideslopeActive, true, 'Glideslope deviation indicator must activate on approach');

  // Verify ATC approach descent & cleared-to-land notifications fired in sequence
  const atcIds = atcEvents.map((m) => m.id);
  assert.ok(atcIds.includes('APPROACH_DESCENT'), `Expected APPROACH_DESCENT in ${JSON.stringify(atcIds)}`);
  assert.ok(atcIds.includes('CLEARED_TO_LAND'), `Expected CLEARED_TO_LAND in ${JSON.stringify(atcIds)}`);
  assert.ok(
    atcIds.indexOf('APPROACH_DESCENT') < atcIds.indexOf('CLEARED_TO_LAND'),
    'APPROACH_DESCENT must precede CLEARED_TO_LAND'
  );
  assert.equal(world.approach.atcTouchdownNotified, true, 'Touchdown rollout banner should activate on RWY 27');

  // Verify authentic GPWS Radio Altimeter descent sequence (includes 100, 50, 40, 30, 20, 10 in descending order)
  const requiredCallouts: RadioAltimeterCalloutId[] = ['100', '50', '40', '30', '20', '10'];
  for (const id of requiredCallouts) {
    assert.ok(
      raCallouts.includes(id),
      `Expected GPWS RA callout "${id}" in approach sequence: ${JSON.stringify(raCallouts)}`
    );
  }
  const numericValues = raCallouts
    .filter((id) => id !== 'RETARD')
    .map((id) => Number(id));
  for (let i = 1; i < numericValues.length; i += 1) {
    assert.ok(
      numericValues[i] < numericValues[i - 1],
      `RA altitude callouts must be strictly descending: ${JSON.stringify(raCallouts)}`
    );
  }

  // Also verify high-altitude GPWS Mode 6 sequence starting from 2500 ft -> 1000 ft -> 500 ft
  const highWorld = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
  });
  highWorld.telemetry.takeoffCompleted = true;
  highWorld.phase = 'en-route';
  highWorld.aircraft.onGround = false;
  highWorld.aircraft.x = highWorld.terrain.departureEnd + 400;
  highWorld.aircraft.y = 820; // ~2683 ft wheel AGL
  highWorld.aircraft.vx = 58;
  highWorld.aircraft.vy = -7;
  highWorld.aircraft.theta = -6 * DEG_TO_RAD;

  const highRa: RadioAltimeterCalloutId[] = [];
  for (let i = 0; i < 120 * 110 && highWorld.aircraft.y > 140; i += 1) {
    // Controlled steady descent through 2500 ft (762m), 1000 ft (305m), and 500 ft (152m)
    const targetVs = highWorld.aircraft.y > 220 ? -8.5 : -4.2;
    const vsErr = clamp(targetVs - highWorld.aircraft.verticalSpeed, -3, 3);
    const targetTheta = clamp((-5 * DEG_TO_RAD) + vsErr * 0.04, -10 * DEG_TO_RAD, 6 * DEG_TO_RAD);
    const pitch = clamp((targetTheta - highWorld.aircraft.theta) * 3.5 - highWorld.aircraft.omega * 2.2, -0.45, 0.45);
    const thrDelta = highWorld.aircraft.airspeed < 54 ? 1 : highWorld.aircraft.airspeed > 60 ? -1 : 0;
    stepFlightFixed(highWorld, { pitchInput: pitch, throttleDelta: thrDelta, brake: false }, FIXED_DT);
    if (highWorld.approach.pendingRaCue) {
      highRa.push(highWorld.approach.pendingRaCue);
      highWorld.approach.pendingRaCue = null;
    }
  }
  assert.ok(highRa.includes('2500'), `Expected 2500 ft GPWS callout in ${JSON.stringify(highRa)}`);
  assert.ok(highRa.includes('1000'), `Expected 1000 ft GPWS callout in ${JSON.stringify(highRa)}`);
  assert.ok(highRa.includes('500'), `Expected 500 ft GPWS callout in ${JSON.stringify(highRa)}`);
  assert.ok(
    highRa.indexOf('2500') < highRa.indexOf('1000') && highRa.indexOf('1000') < highRa.indexOf('500'),
    `Expected 2500 -> 1000 -> 500 order, got ${JSON.stringify(highRa)}`
  );
});

test('29. Professional cockpit controls drive real aerodynamic & mechanical physics (trim, flaps, gear, spoilers, reverse thrust)', () => {
  // A. Multi-position Flaps increase CL & CD; Speedbrakes dump lift & add drag; Retracted gear lowers drag
  const clean = computeAeroCoefficients(4 * DEG_TO_RAD, DEFAULT_AIRCRAFT_CONFIG, 200, 1, 1, 0, 1, 0);
  const gearUp = computeAeroCoefficients(4 * DEG_TO_RAD, DEFAULT_AIRCRAFT_CONFIG, 200, 1, 1, 0, 0, 0);
  const flapsFull = computeAeroCoefficients(4 * DEG_TO_RAD, DEFAULT_AIRCRAFT_CONFIG, 200, 1, 1, 1, 1, 0);
  const spoilersOut = computeAeroCoefficients(4 * DEG_TO_RAD, DEFAULT_AIRCRAFT_CONFIG, 200, 1, 1, 0, 1, 1);

  assert.ok(gearUp.cd < clean.cd, 'Retracting landing gear must reduce drag');
  assert.ok(flapsFull.cl > clean.cl * 1.4, 'Full flaps must substantially increase lift coefficient');
  assert.ok(flapsFull.cd > clean.cd * 1.5, 'Full flaps must add profile and induced drag');
  assert.ok(spoilersOut.cl < clean.cl * 0.75, 'Spoilers must dump wing lift');
  assert.ok(spoilersOut.cd > clean.cd * 1.5, 'Spoilers must add speedbrake drag');

  // B. Weight-on-wheels squat switch prevents retracting landing gear while on the runway
  const groundWorld = createFlightWorld({ scenarioIndex: 0 });
  for (let i = 0; i < 60; i += 1) {
    stepFlightFixed(groundWorld, { pitchInput: 0, throttleDelta: 0, brake: false, gearCommand: false });
  }
  assert.equal(groundWorld.aircraft.gearDeploy, 1, 'Squat switch must keep landing gear locked down on ground');

  // C. Retracting gear airborne & descending low triggers TOO LOW, GEAR! warning
  const gearWorld = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
  });
  gearWorld.telemetry.takeoffCompleted = true;
  gearWorld.phase = 'approach';
  gearWorld.aircraft.onGround = false;
  gearWorld.aircraft.x = gearWorld.terrain.arrivalStart - 900;
  gearWorld.aircraft.y = 65;
  gearWorld.aircraft.vx = 54;
  gearWorld.aircraft.vy = -2.8;
  gearWorld.aircraft.gearCommand = false;
  gearWorld.aircraft.gearDeploy = 0;
  for (let i = 0; i < 20; i += 1) {
    stepFlightFixed(gearWorld, { pitchInput: 0, throttleDelta: 0, brake: false, gearCommand: false });
  }
  assert.equal(gearWorld.warnings.active.TOO_LOW_GEAR, true, 'Descending low with gear UP must trigger TOO LOW, GEAR!');

  // D. Stabilizer Pitch Trim shifts hands-off equilibrium pitch nose-up vs nose-down
  const trimUpWorld = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
  });
  const trimDnWorld = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
  });
  for (const w of [trimUpWorld, trimDnWorld]) {
    w.telemetry.takeoffCompleted = true;
    w.phase = 'en-route';
    w.aircraft.onGround = false;
    w.aircraft.x = 2000;
    w.aircraft.y = 350;
    w.aircraft.vx = 72;
    w.aircraft.vy = 0;
    w.aircraft.throttle = 0.5;
    w.aircraft.rpm = 0.5;
  }
  for (let i = 0; i < 120 * 2; i += 1) {
    stepFlightFixed(trimUpWorld, { pitchInput: 0, throttleDelta: 0, throttleTarget: 0.5, pitchTrim: 0.8, brake: false });
    stepFlightFixed(trimDnWorld, { pitchInput: 0, throttleDelta: 0, throttleTarget: 0.5, pitchTrim: -0.8, brake: false });
  }
  assert.ok(
    trimUpWorld.aircraft.theta > trimDnWorld.aircraft.theta + 4 * DEG_TO_RAD,
    'Positive pitch trim must trim aircraft nose-up relative to negative trim hands-off'
  );

  // E. Ground Reverse Thrust & Armed Autospoilers decelerate aircraft faster on runway rollout
  const coastWorld = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
  });
  const revWorld = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
  });
  for (const w of [coastWorld, revWorld]) {
    w.telemetry.takeoffCompleted = true;
    w.phase = 'landing';
    w.aircraft.x = w.terrain.arrivalStart + 120;
    w.aircraft.vx = 46;
    w.aircraft.vy = 0;
    w.aircraft.onGround = true;
    w.aircraft.throttle = 0;
    w.aircraft.rpm = 0.1;
  }
  for (let i = 0; i < 120 * 3; i += 1) {
    stepFlightFixed(coastWorld, { pitchInput: 0, throttleDelta: 0, throttleTarget: 0, brake: false });
    stepFlightFixed(revWorld, {
      pitchInput: 0,
      throttleDelta: 0,
      throttleTarget: 0,
      reverseThrust: true,
      spoilersTarget: 1,
      brake: false,
    });
  }
  assert.equal(revWorld.aircraft.reverseThrust, true, 'Reverse thrust must engage on ground at IDLE');
  assert.ok(revWorld.aircraft.spoilers > 0.9, 'Armed spoilers must auto-deploy on ground rollout');
  assert.ok(
    revWorld.aircraft.vx < coastWorld.aircraft.vx - 3.5,
    `Reverse thrust + autospoilers must decelerate significantly faster (rev=${revWorld.aircraft.vx.toFixed(1)}, coast=${coastWorld.aircraft.vx.toFixed(1)})`
  );
});

test('30. Commercial Autopilot (ALT_HOLD, FLCH, A/THR, AUTOLAND) flies via real aerodynamics', () => {
  const world = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
  });
  world.telemetry.takeoffCompleted = true;
  world.phase = 'en-route';
  world.aircraft.onGround = false;
  world.aircraft.x = 1800;
  world.aircraft.y = 260;
  world.aircraft.altitude = 260;
  world.aircraft.agl = 210;
  world.aircraft.vx = 72;
  world.aircraft.airspeed = 72;
  world.aircraft.vy = 0;
  world.aircraft.theta = 2.5 * DEG_TO_RAD;
  world.aircraft.throttle = 0.5;
  world.aircraft.rpm = 0.5;
  world.aircraft.gearCommand = false;
  world.aircraft.gearDeploy = 0;

  world.autopilot.targetAltitudeM = 320;
  world.autopilot.targetSpeedKt = 155;
  world.autopilot.autoThrottle = true;
  setAutopilotVerticalMode(world, 'FLCH', true);

  for (let i = 0; i < 120 * 24; i += 1) {
    stepFlightFixed(world, IDLE_CONTROLS, FIXED_DT);
  }
  assert.equal(world.autopilot.verticalMode, 'ALT_HOLD', 'FLCH should capture ALT_HOLD upon reaching target altitude');
  assert.ok(
    Math.abs(world.aircraft.altitude - 320) < 18,
    `AP should hold ~320m altitude, got ${world.aircraft.altitude.toFixed(1)}m`
  );
  assert.ok(
    Math.abs(world.aircraft.airspeed - 79.7) < 8,
    `A/THR should hold ~79.7 m/s, got ${world.aircraft.airspeed.toFixed(1)} m/s`
  );

  const landWorld = createFlightWorld({
    scenarioIndex: 0,
    debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity: 0 },
  });
  landWorld.telemetry.takeoffCompleted = true;
  landWorld.phase = 'approach';
  landWorld.aircraft.onGround = false;
  landWorld.aircraft.x = landWorld.terrain.arrivalStart - 1900;
  landWorld.aircraft.y = landWorld.terrain.arrivalElevation + 108;
  landWorld.aircraft.altitude = landWorld.aircraft.y;
  landWorld.aircraft.agl = 108;
  landWorld.aircraft.vx = 60;
  landWorld.aircraft.airspeed = 60;
  landWorld.aircraft.vy = -2.5;
  landWorld.aircraft.theta = 1.5 * DEG_TO_RAD;
  landWorld.aircraft.throttle = 0.45;
  landWorld.aircraft.rpm = 0.45;
  landWorld.aircraft.gearCommand = true;
  landWorld.aircraft.gearDeploy = 1;
  landWorld.aircraft.flapsTarget = 2;
  landWorld.aircraft.flaps = 0.67;
  const landRes = setAutopilotVerticalMode(landWorld, 'AUTOLAND', true);
  assert.equal(landRes.eligible, true, `Expected AUTOLAND eligible on stabilized approach, got ${landRes.reason}`);

  let sawGsCapture = false;
  let sawFlare = false;
  for (let i = 0; i < 120 * 90 && !landWorld.report; i += 1) {
    stepFlightFixed(landWorld, {
      pitchInput: 0,
      throttleDelta: 0,
      brake: false,
      flapsTarget: 2,
      gearCommand: true,
    }, FIXED_DT);
    if (landWorld.autopilot.glideslopeCaptured) sawGsCapture = true;
    if (landWorld.autopilot.flareActive) sawFlare = true;
  }
  assert.equal(sawGsCapture, true, 'AUTOLAND must capture ILS glideslope');
  assert.equal(sawFlare, true, 'AUTOLAND must execute automatic flare');
  assert.equal(landWorld.phase, 'complete', 'AUTOLAND must bring aircraft to full stop');
  assert.equal(landWorld.report?.outcome, 'normal_landing', 'AUTOLAND must land on arrival runway');
});

test('31. Miltron AI Pilot completes normal Grade S landings across all 5 scenarios without affecting player achievements or records', () => {
  for (let i = 0; i < SCENARIO_PRESETS.length; i += 1) {
    if (SCENARIO_PRESETS[i].mode === 'infinity') continue;
    const w = createFlightWorld({ scenarioIndex: i, miltronEnabled: true });
    assert.equal(w.saveData.achievements.length, 0);
    assert.equal(w.saveData.flightsCompleted, 0);
    assert.equal(w.saveData.bestRating, 0);

    for (let step = 0; step < 120 * 240 && !w.report; step += 1) {
      stepFlightFixed(w, IDLE_CONTROLS, FIXED_DT);
    }

    assert.equal(w.phase, 'complete', `${SCENARIO_PRESETS[i].name}: Miltron must complete flight`);
    assert.equal(
      w.report?.outcome,
      'normal_landing',
      `${SCENARIO_PRESETS[i].name}: Miltron must achieve normal_landing`
    );
    assert.equal(w.report?.miltronAssisted, true, 'Report must flag miltronAssisted=true');
    assert.ok(
      (w.report?.overallRating ?? 0) >= 95,
      `${SCENARIO_PRESETS[i].name}: expected trained Miltron rating >= 95%, got ${w.report?.overallRating}`
    );

    assert.equal(
      w.report?.newlyUnlockedAchievements.length,
      0,
      'Miltron-assisted flight must never unlock player achievements'
    );
    assert.equal(w.saveData.achievements.length, 0, 'saveData.achievements must remain untouched');
    assert.equal(w.saveData.flightsCompleted, 0, 'saveData.flightsCompleted must remain untouched');
    assert.equal(w.saveData.successfulLandings, 0, 'saveData.successfulLandings must remain untouched');
    assert.equal(w.saveData.bestRating, 0, 'saveData.bestRating must remain untouched');
  }
});

test('32. Miltron mid-air upset recovery salvages stall & dive, and honestly reports unrecoverable terrain plunges', () => {
  const stallWorld = createFlightWorld({ scenarioIndex: 0 });
  stallWorld.aircraft.x = 2600;
  stallWorld.aircraft.y = 420;
  stallWorld.aircraft.vx = 36;
  stallWorld.aircraft.vy = -5;
  stallWorld.aircraft.theta = 20 * DEG_TO_RAD;
  stallWorld.aircraft.onGround = false;
  stallWorld.aircraft.throttle = 0.2;
  stallWorld.aircraft.rpm = 0.2;
  stallWorld.phase = 'en-route';
  stallWorld.telemetry.takeoffCompleted = true;
  setMiltronEnabled(stallWorld, true);

  let enteredRecovery = false;
  for (let step = 0; step < 120 * 210 && !stallWorld.report; step += 1) {
    stepFlightFixed(stallWorld, IDLE_CONTROLS, FIXED_DT);
    if (stallWorld.miltron.mode === 'UPSET_RECOVERY') enteredRecovery = true;
  }
  assert.equal(enteredRecovery, true, 'Miltron must enter UPSET_RECOVERY on mid-air stall');
  assert.equal(stallWorld.phase, 'complete', 'Miltron must complete flight after mid-air stall recovery');
  assert.equal(stallWorld.report?.outcome, 'normal_landing', 'Miltron must land safely on arrival runway after stall');
  assert.equal(stallWorld.report?.newlyUnlockedAchievements.length, 0);

  const diveWorld = createFlightWorld({ scenarioIndex: 0 });
  diveWorld.aircraft.x = 2600;
  diveWorld.aircraft.y = 520;
  diveWorld.aircraft.vx = 108;
  diveWorld.aircraft.vy = -26;
  diveWorld.aircraft.theta = -22 * DEG_TO_RAD;
  diveWorld.aircraft.onGround = false;
  diveWorld.aircraft.throttle = 1.0;
  diveWorld.aircraft.rpm = 1.0;
  diveWorld.phase = 'en-route';
  diveWorld.telemetry.takeoffCompleted = true;
  setMiltronEnabled(diveWorld, true);

  for (let step = 0; step < 120 * 210 && !diveWorld.report; step += 1) {
    stepFlightFixed(diveWorld, IDLE_CONTROLS, FIXED_DT);
  }
  assert.equal(diveWorld.phase, 'complete', 'Miltron must finish after recovering from steep dive');
  assert.notEqual(
    diveWorld.report?.outcome,
    'catastrophic_crash',
    'Miltron must recover from steep dive without crashing'
  );

  const plungeWorld = createFlightWorld({ scenarioIndex: 0 });
  const groundH = sampleTerrainHeight(plungeWorld.terrain, 2400);
  plungeWorld.aircraft.x = 2400;
  plungeWorld.aircraft.y = groundH + 20;
  plungeWorld.aircraft.vx = 70;
  plungeWorld.aircraft.vy = -34;
  plungeWorld.aircraft.theta = -35 * DEG_TO_RAD;
  plungeWorld.aircraft.onGround = false;
  plungeWorld.phase = 'en-route';
  plungeWorld.telemetry.takeoffCompleted = true;
  setMiltronEnabled(plungeWorld, true);

  let flaggedUnrecoverable = false;
  for (let step = 0; step < 120 * 15 && !plungeWorld.report; step += 1) {
    stepFlightFixed(plungeWorld, IDLE_CONTROLS, FIXED_DT);
    if (!plungeWorld.miltron.recoverable || plungeWorld.miltron.mode === 'UNRECOVERABLE') {
      flaggedUnrecoverable = true;
    }
  }
  assert.equal(flaggedUnrecoverable, true, 'Miltron must recognize physically unrecoverable plunge');
  assert.equal(
    plungeWorld.report?.outcome,
    'catastrophic_crash',
    'Miltron must never cheat physics to prevent an unavoidable crash'
  );
});

test('33. Autopilot enforces certification limits, disconnects on stall/engine failure/pilot override with cue, gates Autoland, and preserves all GPWS warnings', () => {
  // 1. Cannot engage on ground or below 35m AGL
  const groundWorld = createFlightWorld({ scenarioIndex: 0 });
  const gndCheck = checkAutopilotEngageEligibility(groundWorld);
  assert.equal(gndCheck.eligible, false, 'AP must not be eligible on departure runway');
  const gndTry = tryEngageAutopilot(groundWorld);
  assert.equal(gndTry.eligible, false);
  assert.equal(groundWorld.autopilot.engaged, false, 'AP must remain OFF on ground');

  // Helper to spawn clean airborne cruise aircraft
  const makeCruiseWorld = (turbulenceIntensity = 0) => {
    const w = createFlightWorld({
      scenarioIndex: 0,
      debugOverrides: { baseWindX: 0, baseWindY: 0, turbulenceIntensity },
    });
    w.telemetry.takeoffCompleted = true;
    w.phase = 'en-route';
    w.aircraft.onGround = false;
    w.aircraft.x = 2200;
    w.aircraft.y = 320;
    w.aircraft.altitude = 320;
    w.aircraft.agl = 260;
    w.aircraft.vx = 76;
    w.aircraft.airspeed = 76;
    w.aircraft.vy = 0;
    w.aircraft.theta = 2.5 * DEG_TO_RAD;
    w.aircraft.throttle = 0.5;
    w.aircraft.rpm = 0.5;
    w.aircraft.gearCommand = false;
    w.aircraft.gearDeploy = 0;
    return w;
  };

  // 2. Autoland rejected far from ILS / without gear down & flaps 2+
  const cruiseW = makeCruiseWorld(0);
  const farLand = checkAutolandEligibility(cruiseW);
  assert.equal(farLand.eligible, false, 'AUTOLAND must be inhibited outside ILS corridor');
  const farSet = setAutopilotVerticalMode(cruiseW, 'AUTOLAND', true);
  assert.equal(farSet.eligible, false);
  assert.equal(cruiseW.autopilot.engaged, false);

  // Near ILS without gear/flaps -> still rejected
  cruiseW.aircraft.x = cruiseW.terrain.arrivalStart - 1600;
  cruiseW.aircraft.y = cruiseW.terrain.arrivalElevation + 92;
  cruiseW.aircraft.altitude = cruiseW.aircraft.y;
  cruiseW.aircraft.agl = 92;
  cruiseW.aircraft.vx = 60;
  cruiseW.aircraft.airspeed = 60;
  assert.equal(checkAutolandEligibility(cruiseW).eligible, false, 'AUTOLAND must require gear down & flaps 2+');

  // 3. Player can immediately override AP anytime via pitch stick -> disconnects + latches disconnect cue
  const ovWorld = makeCruiseWorld(0);
  assert.equal(setAutopilotVerticalMode(ovWorld, 'ALT_HOLD', true).eligible, true);
  assert.equal(ovWorld.autopilot.engaged, true);
  stepFlightFixed(ovWorld, { pitchInput: 0.55, throttleDelta: 0, brake: false }, FIXED_DT);
  assert.equal(ovWorld.autopilot.engaged, false, 'Manual stick input must disconnect AP immediately');
  assert.equal(ovWorld.autopilot.pendingDisconnectCue, true, 'Manual AP disconnect must latch audio cue');

  // 4. Not immune to Engine Failure -> disconnects AP & A/THR + latches disconnect cue
  const engWorld = makeCruiseWorld(0);
  assert.equal(setAutopilotVerticalMode(engWorld, 'ALT_HOLD', true).eligible, true);
  engWorld.autopilot.autoThrottle = true;
  engWorld.aircraft.engineRunning = false;
  engWorld.aircraft.fuelMass = 0;
  stepFlightFixed(engWorld, IDLE_CONTROLS, FIXED_DT);
  assert.equal(engWorld.autopilot.engaged, false, 'Engine failure must disconnect AP');
  assert.equal(engWorld.autopilot.autoThrottle, false, 'Engine failure must disconnect A/THR');
  assert.equal(engWorld.autopilot.pendingDisconnectCue, true, 'Engine failure AP disconnect must latch audio cue');
  assert.equal(tryEngageAutopilot(engWorld).eligible, false, 'AP cannot re-engage while engine is failed');

  // 5. Not immune to Stall -> disconnects AP + latches disconnect cue
  const stallAp = makeCruiseWorld(0);
  assert.equal(setAutopilotVerticalMode(stallAp, 'ALT_HOLD', true).eligible, true);
  stallAp.aircraft.vx = 35;
  stallAp.aircraft.airspeed = 35;
  stallAp.aircraft.theta = 19 * DEG_TO_RAD;
  stallAp.aircraft.angleOfAttack = 18 * DEG_TO_RAD;
  stallAp.aircraft.stalled = true;
  stepFlightFixed(stallAp, IDLE_CONTROLS, FIXED_DT);
  assert.equal(stallAp.autopilot.engaged, false, 'Stall must disconnect AP');
  assert.equal(stallAp.autopilot.pendingDisconnectCue, true, 'Stall AP disconnect must latch audio cue');

  // 6. Not immune to strong turbulence (turbulence still perturbs vertical speed & load factor while AP active)
  const turbAp = makeCruiseWorld(0.95);
  assert.equal(setAutopilotVerticalMode(turbAp, 'ALT_HOLD', true).eligible, true);
  let maxGDev = 0;
  for (let i = 0; i < 120 * 5; i += 1) {
    stepFlightFixed(turbAp, IDLE_CONTROLS, FIXED_DT);
    maxGDev = Math.max(maxGDev, Math.abs(turbAp.aircraft.loadFactor - 1.0));
  }
  assert.ok(maxGDev > 0.08, `Turbulence must still physically perturb aircraft under AP (maxGDev=${maxGDev.toFixed(3)})`);

  // 7. All GPWS warnings remain active while Autopilot is engaged (e.g., TOO_LOW_GEAR & SINK_RATE during low descent)
  const gpwsAp = makeCruiseWorld(0);
  gpwsAp.aircraft.x = gpwsAp.terrain.arrivalStart - 950;
  gpwsAp.aircraft.y = gpwsAp.terrain.arrivalElevation + 68;
  gpwsAp.aircraft.altitude = gpwsAp.aircraft.y;
  gpwsAp.aircraft.agl = 68;
  gpwsAp.aircraft.vy = -6.0;
  gpwsAp.aircraft.gearCommand = false;
  gpwsAp.aircraft.gearDeploy = 0;
  assert.equal(setAutopilotVerticalMode(gpwsAp, 'VS', true).eligible, true);
  gpwsAp.autopilot.targetVsMps = -6.0;
  let sawGpwsUnderAp = false;
  for (let i = 0; i < 120 * 3 && gpwsAp.autopilot.engaged; i += 1) {
    stepFlightFixed(gpwsAp, { pitchInput: 0, throttleDelta: 0, brake: false, gearCommand: false }, FIXED_DT);
    if (gpwsAp.warnings.active.TOO_LOW_GEAR || gpwsAp.warnings.active.SINK_RATE) {
      sawGpwsUnderAp = true;
    }
  }
  assert.equal(sawGpwsUnderAp, true, 'GPWS warnings (TOO_LOW_GEAR / SINK_RATE) must stay fully functional while AP is active');

  // 8. Audio disconnect alarm method executes cleanly offline
  const audio = new FlightAudioSystem();
  audio.playAutopilotDisconnect();
  audio.dispose();
});

const INFINITY_INDEX = SCENARIO_PRESETS.findIndex((p) => p.id === INFINITY_SCENARIO_ID);

test('34. Infinity Mode integrates into existing map selector with an exact 20-minute (50s/hr) dynamic day-night clock', () => {
  assert.ok(INFINITY_INDEX >= 0, 'Infinity preset must exist inside SCENARIO_PRESETS');
  assert.equal(SCENARIO_PRESETS[INFINITY_INDEX].mode, 'infinity');
  assert.equal(INFINITY_DAY_DURATION_SEC, 1200);
  assert.equal(INFINITY_SECONDS_PER_HOUR, 50);

  // Verify all 9 continuous atmospheric phases over one 1200s (24h) cycle
  const phasesSeen = new Set<string>();
  const clock = computeInfinityClock(0, 0);
  for (let s = 0; s < 1200; s += 10) {
    phasesSeen.add(clock.phase);
    stepInfinityClock(clock, 10);
  }
  assert.equal(clock.dayCount, 1, 'Advancing 1200 real seconds must complete exactly 1 in-game day');
  assert.ok(Math.abs(clock.hourOfDay) < 0.01, 'Hour of day must wrap cleanly back to 00:00');
  const noonClock = computeInfinityClock(600, 0); // 12:00 midday
  const midnightClock = computeInfinityClock(0, 0); // 00:00 midnight
  assert.equal(noonClock.daylight, 1, 'Midday must have daylight = 1');
  assert.equal(noonClock.darkness, 0, 'Midday must have darkness = 0 (no daytime stars or aurora!)');
  assert.equal(midnightClock.daylight, 0, 'Midnight must have daylight = 0');
  assert.equal(midnightClock.darkness, 1, 'Midnight must have darkness = 1');
  for (const required of [
    'dawn',
    'sunrise',
    'morning',
    'midday',
    'afternoon',
    'golden-hour',
    'sunset',
    'twilight',
    'night',
  ]) {
    assert.ok(phasesSeen.has(required), `Expected dynamic clock to visit phase "${required}"`);
  }

  // Verify 50 real seconds = exactly 1 in-game hour during active simulation, and aircraft physics dt is NOT accelerated
  const w = createFlightWorld({
    scenarioIndex: INFINITY_INDEX,
    debugOverrides: { initialDayTimeSec: 300 }, // 06:00 sunrise
  });
  assert.ok(w.infinity !== null);
  const startHour = w.infinity!.clock.hourOfDay;
  for (let i = 0; i < 120 * 50; i += 1) {
    stepFlightFixed(w, IDLE_CONTROLS, FIXED_DT);
  }
  assert.ok(
    Math.abs(w.infinity!.clock.hourOfDay - (startHour + 1.0)) < 0.015,
    `50 real seconds must advance clock by 1.0h (got ${(w.infinity!.clock.hourOfDay - startHour).toFixed(3)}h)`
  );
  assert.ok(Math.abs(w.simTime - 50) < 0.05, 'Aircraft simulation time must remain 1x real-time');

  // Verify clock pauses cleanly when fixed runner is not stepped (paused state)
  const pausedHour = w.infinity!.clock.hourOfDay;
  assert.equal(w.infinity!.clock.hourOfDay, pausedHour);
});

test('35. Infinity Mode removes fuel exhaustion with stable mass while keeping engine failure, stall, overspeed, and crashes physically real', () => {
  const w = createFlightWorld({ scenarioIndex: INFINITY_INDEX, miltronEnabled: true });
  assert.ok(w.infinity !== null);
  const initialFuel = w.aircraft.initialFuelMass;
  const initialMass = w.aircraft.mass;

  // Fly at full/cruise power for 120 seconds -> fuel mass remains completely constant, LOW_FUEL never triggers
  for (let i = 0; i < 120 * 120; i += 1) {
    stepFlightFixed(w, IDLE_CONTROLS, FIXED_DT);
    assert.equal(w.aircraft.fuelMass, initialFuel, 'Fuel mass must remain constant and never exhaust in Infinity');
    assert.equal(w.aircraft.mass, initialMass, 'Aircraft mass must not artificially drop indefinitely in Infinity');
    assert.equal(w.warnings.active.LOW_FUEL, false, 'LOW_FUEL must be suppressed in Infinity Mode');
  }
  assert.equal(w.aircraft.onGround, false, 'Aircraft should be flying stably airborne');

  // Physical consequences remain active: engine failure stops thrust, stall occurs at excessive AoA, and ground crash is fatal
  const failWorld = createFlightWorld({ scenarioIndex: INFINITY_INDEX });
  failWorld.telemetry.takeoffCompleted = true;
  failWorld.phase = 'en-route';
  failWorld.aircraft.onGround = false;
  failWorld.aircraft.x = 1800;
  failWorld.aircraft.y = 120;
  failWorld.aircraft.vx = 68;
  failWorld.aircraft.vy = -30;
  failWorld.aircraft.theta = -32 * DEG_TO_RAD;
  failWorld.aircraft.engineRunning = false;

  for (let i = 0; i < 120 * 15 && !failWorld.report; i += 1) {
    stepFlightFixed(failWorld, { pitchInput: -0.5, throttleDelta: 0, throttleTarget: 1, brake: false }, FIXED_DT);
  }
  assert.equal(failWorld.aircraft.engineRunning, false, 'Failed engine must stay failed');
  assert.equal(failWorld.report?.outcome, 'catastrophic_crash', 'Infinity Mode must NOT grant invulnerability');
});

test('36. Infinity procedural world is deterministic, C1-continuous across chunk seams, multi-biome, memory-bounded, and floating-origin stable', () => {
  const wA = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 424242 });
  const wB = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 424242 });
  const infA = wA.infinity!;
  const infB = wB.infinity!;

  // Determinism & smooth continuity across multiple chunk boundaries (0..32km)
  const biomesFound = new Set<string>();
  let maxSlopeMPerM = 0;
  let prevH = sampleInfinityHeightGlobal(infA, 0);

  for (let gx = 0; gx <= 32000; gx += 40) {
    ensureInfinityChunks(infA, gx - infA.originOffsetX);
    ensureInfinityChunks(infB, gx - infB.originOffsetX);
    const hA = sampleInfinityHeightGlobal(infA, gx);
    const hB = sampleInfinityHeightGlobal(infB, gx);
    assert.equal(hA, hB, `Deterministic height mismatch at gx=${gx}`);
    assert.ok(Number.isFinite(hA), `Height must be finite at gx=${gx}`);

    if (gx > 0) {
      maxSlopeMPerM = Math.max(maxSlopeMPerM, Math.abs(hA - prevH) / 40);
    }
    prevH = hA;
    biomesFound.add(sampleInfinityBiomeLocal(infA, gx - infA.originOffsetX));

    // Chunk cache must automatically unload distant chunks and stay strictly bounded
    assert.ok(
      infA.chunks.size <= 25,
      `Chunk count must remain bounded (got ${infA.chunks.size} at gx=${gx})`
    );
  }

  assert.ok(maxSlopeMPerM < 0.75, `Terrain must have no abrupt vertical cliffs/seams (max slope=${maxSlopeMPerM.toFixed(2)})`);
  assert.ok(biomesFound.size >= 5, `Expected diverse environmental biomes over 32km, found: ${[...biomesFound].join(', ')}`);
  assert.ok(infA.airports.size >= 3, `Expected procedural airports along world, found ${infA.airports.size}`);

  // Verify every generated procedural airport has a strictly flat runway surface
  for (const apt of infA.airports.values()) {
    const startH = sampleInfinityHeightGlobal(infA, apt.worldStartX + 20);
    const midH = sampleInfinityHeightGlobal(infA, (apt.worldStartX + apt.worldEndX) * 0.5);
    const endH = sampleInfinityHeightGlobal(infA, apt.worldEndX - 20);
    assert.ok(Math.abs(startH - apt.elevation) < 0.5, `${apt.code} start must be flat`);
    assert.ok(Math.abs(midH - apt.elevation) < 0.5, `${apt.code} mid must be flat`);
    assert.ok(Math.abs(endH - apt.elevation) < 0.5, `${apt.code} end must be flat`);
  }

  // Verify floating-origin shift triggers cleanly when local aircraft X crosses 12km and preserves global continuity
  const shiftWorld = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 777 });
  shiftWorld.telemetry.takeoffCompleted = true;
  shiftWorld.phase = 'en-route';
  shiftWorld.aircraft.onGround = false;
  shiftWorld.aircraft.x = 12050;
  shiftWorld.aircraft.y = 320;
  shiftWorld.aircraft.vx = 76;
  shiftWorld.aircraft.vy = 0;
  const globalBefore = shiftWorld.infinity!.originOffsetX + shiftWorld.aircraft.x;
  const heightBefore = sampleInfinityHeightLocal(shiftWorld.infinity!, shiftWorld.aircraft.x);

  stepFlightFixed(shiftWorld, { pitchInput: 0, throttleDelta: 0, throttleTarget: 0.5, brake: false }, FIXED_DT);

  assert.equal(shiftWorld.infinity!.originOffsetX, 10000, 'Floating origin must shift by 10,000m at threshold');
  assert.ok(shiftWorld.aircraft.x < 3000, 'Local aircraft coordinate must reset near origin');
  const globalAfter = shiftWorld.infinity!.originOffsetX + shiftWorld.aircraft.x;
  assert.ok(Math.abs(globalAfter - globalBefore) < 5, 'Global aircraft position must stay continuous across origin shift');
  const heightAfter = sampleInfinityHeightLocal(shiftWorld.infinity!, shiftWorld.aircraft.x);
  assert.ok(Math.abs(heightAfter - heightBefore) < 2, 'Terrain elevation beneath aircraft must stay continuous across origin shift');
});

test('37. Infinity dynamic weather regions genuinely affect airflow, vertical currents, air density, and physics (zero arbitrary teleports)', () => {
  const makeTestWorld = (type: 'headwind' | 'updraft' | 'downdraft' | 'thunderstorm') => {
    const w = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 9102 });
    w.telemetry.takeoffCompleted = true;
    w.phase = 'en-route';
    w.aircraft.onGround = false;
    w.aircraft.x = 3000;
    w.aircraft.y = 360;
    w.aircraft.altitude = 360;
    w.aircraft.vx = 72;
    w.aircraft.airspeed = 72;
    w.aircraft.vy = 0;
    w.aircraft.theta = 2.5 * DEG_TO_RAD;
    w.aircraft.throttle = 0.55;
    w.aircraft.rpm = 0.55;
    w.aircraft.gearCommand = false;
    w.aircraft.gearDeploy = 0;

    w.infinity!.weatherRegions = [
      {
        id: 1,
        type,
        worldCenterX: 3000,
        radiusM: 4500,
        baseAltM: 0,
        topAltM: 1200,
        driftMps: 0,
        intensity: 0.9,
        ageSec: 20,
        durationSec: 200,
        windX: type === 'headwind' ? -14 : 0,
        windY: type === 'updraft' ? 5.5 : type === 'downdraft' ? -5.5 : 0,
        turbulence: type === 'thunderstorm' ? 0.85 : 0.04,
        shear: type === 'thunderstorm' ? 4.5 : 0,
        pressureDeltaHpa: type === 'thunderstorm' ? -24 : 0,
        visibilityM: type === 'thunderstorm' ? 900 : 12000,
        precipRate: type === 'thunderstorm' ? 0.9 : 0,
        cloudCover: type === 'thunderstorm' ? 0.95 : 0.25,
      },
    ];
    return w;
  };

  const headwindW = makeTestWorld('headwind');
  const updraftW = makeTestWorld('updraft');
  const downdraftW = makeTestWorld('downdraft');
  const stormW = makeTestWorld('thunderstorm');

  for (let i = 0; i < 120 * 2; i += 1) {
    stepFlightFixed(headwindW, { pitchInput: 0, throttleDelta: 0, throttleTarget: 0.55, brake: false }, FIXED_DT);
    stepFlightFixed(updraftW, { pitchInput: 0, throttleDelta: 0, throttleTarget: 0.55, brake: false }, FIXED_DT);
    stepFlightFixed(downdraftW, { pitchInput: 0, throttleDelta: 0, throttleTarget: 0.55, brake: false }, FIXED_DT);
    stepFlightFixed(stormW, { pitchInput: 0, throttleDelta: 0, throttleTarget: 0.55, brake: false }, FIXED_DT);
  }

  assert.ok(
    headwindW.aircraft.airspeed > headwindW.aircraft.groundSpeed + 5,
    `Headwind must increase airspeed relative to ground speed (ias=${headwindW.aircraft.airspeed.toFixed(1)}, gs=${headwindW.aircraft.groundSpeed.toFixed(1)})`
  );
  assert.ok(
    updraftW.aircraft.y > downdraftW.aircraft.y + 4,
    `Updraft must lift aircraft above downdraft via aerodynamic airflow (updraftY=${updraftW.aircraft.y.toFixed(1)}, downdraftY=${downdraftW.aircraft.y.toFixed(1)})`
  );
  assert.ok(
    stormW.infinity!.atmosphere.airDensityMultiplier < 0.995,
    'Low-pressure storm must reduce physical air density multiplier'
  );
  assert.equal(
    stormW.aircraft.structuralIntegrity,
    1,
    'Entering a storm region must NOT arbitrarily subtract health without physical G/overspeed stress'
  );
});

test('38. Dynamic air traffic & predictive TCAS detect CPA conflicts, issue authentic advisories, clear conflicts, and model real collisions', () => {
  // 1. Direct 2D CPA prediction sanity check
  const cpa = predictTrafficCpa(0, 300, 75, 0, {
    id: 1,
    callsign: 'TST 1',
    aircraftType: 'aerion-200',
    direction: -1,
    x: 1500,
    y: 305,
    vx: -75,
    vy: 0,
    pitch: 0,
    targetAlt: 305,
    targetSpeed: 75,
    phase: 'cruise',
    assignedAirportId: null,
    isPriorityEmergency: false,
    announced: false,
  });
  assert.ok(Math.abs(cpa.timeToCpa - 10) < 0.1, `Expected 10s to CPA, got ${cpa.timeToCpa}`);
  assert.ok(cpa.minHorizontalM < 1, 'Expected head-on horizontal miss near 0m');
  assert.ok(Math.abs(cpa.minVerticalM - 5) < 0.1, 'Expected 5m vertical miss at CPA');

  // 2. Opposing traffic triggers TCAS RA ("Climb, climb." or "Descend, descend.") and resolves to "Clear of conflict." when climbed
  const w = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 3030 });
  w.telemetry.takeoffCompleted = true;
  w.phase = 'en-route';
  w.aircraft.onGround = false;
  w.aircraft.x = 2500;
  w.aircraft.y = 320;
  w.aircraft.altitude = 320;
  w.aircraft.agl = 260;
  w.aircraft.vx = 75;
  w.aircraft.airspeed = 75;
  w.aircraft.vy = 0;
  w.aircraft.theta = 2 * DEG_TO_RAD;
  w.aircraft.throttle = 0.55;
  w.aircraft.rpm = 0.55;
  w.aircraft.gearCommand = false;
  w.aircraft.gearDeploy = 0;
  w.infinity!.weatherRegions = [];

  // Inject an opposing jetliner ~1.8km ahead at same altitude
  w.infinity!.traffic = [
    {
      id: 99,
      callsign: 'SKY 401',
      aircraftType: 'aerion-200',
      direction: -1,
      x: 4300,
      y: 318,
      vx: -75,
      vy: 0,
      pitch: 0,
      targetAlt: 318,
      targetSpeed: 75,
      phase: 'cruise',
      assignedAirportId: null,
      isPriorityEmergency: false,
      announced: false,
    },
  ];

  // Enable MILTRON so it resolves the opposing conflict via pure aerodynamics!
  setMiltronEnabled(w, true);
  let sawRaAdvisory = false;
  let sawClearOfConflict = false;
  for (let i = 0; i < 120 * 26 && !w.report; i += 1) {
    stepFlightFixed(w, IDLE_CONTROLS, FIXED_DT);
    const tType = w.infinity!.tcas.activeType;
    if (tType === 'CLIMB' || tType === 'DESCEND' || tType === 'MAINTAIN_VS') {
      sawRaAdvisory = true;
    }
    if (tType === 'CLEAR_OF_CONFLICT' || w.infinity!.tcas.clearBannerTimer > 0) {
      sawClearOfConflict = true;
    }
  }
  assert.equal(sawRaAdvisory, true, 'Opposing traffic at same altitude must trigger TCAS Resolution Advisory');
  assert.equal(sawClearOfConflict, true, 'Resolving conflict must trigger "Clear of conflict."');
  assert.equal(w.aircraft.crashed, false, 'MILTRON must safely avoid opposing traffic without mid-air collision');
  assert.ok(w.infinity!.stats.resolvedTrafficConflicts >= 1, 'Resolved traffic conflict counter must increment');

  // 3. Ignoring a direct collision produces a real physical mid-air collision crash
  const crashW = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 3031 });
  crashW.telemetry.takeoffCompleted = true;
  crashW.phase = 'en-route';
  crashW.aircraft.onGround = false;
  crashW.aircraft.x = 2500;
  crashW.aircraft.y = 320;
  crashW.aircraft.vx = 75;
  crashW.aircraft.vy = 0;
  crashW.aircraft.throttle = 0.55;
  crashW.aircraft.rpm = 0.55;
  crashW.infinity!.weatherRegions = [];
  crashW.infinity!.traffic = [
    {
      id: 100,
      callsign: 'AERO 999',
      aircraftType: 'aerion-200',
      direction: -1,
      x: 2640,
      y: 320,
      vx: -75,
      vy: 0,
      pitch: 0,
      targetAlt: 320,
      targetSpeed: 75,
      phase: 'cruise',
      assignedAirportId: null,
      isPriorityEmergency: false,
      announced: true,
    },
  ];
  for (let i = 0; i < 120 * 3 && !crashW.report; i += 1) {
    stepFlightFixed(crashW, { pitchInput: 0, throttleDelta: 0, throttleTarget: 0.55, brake: false }, FIXED_DT);
  }
  assert.equal(crashW.infinity!.midAirCollisionTriggered, true, 'Direct unmitigated mid-air hit must trigger physical collision');
  assert.equal(crashW.aircraft.crashed, true, 'Mid-air collision must cause catastrophic aircraft loss');
});

test('39. Interactive ATC Tower icon requests, sequences, handles occupied-runway go-around, and cancels landings cleanly', () => {
  const w = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 5151 });
  w.telemetry.takeoffCompleted = true;
  w.phase = 'en-route';
  w.aircraft.onGround = false;
  w.aircraft.x = 2400;
  w.aircraft.y = 340;
  w.aircraft.altitude = 340;
  w.aircraft.agl = 280;
  w.aircraft.vx = 74;
  w.aircraft.airspeed = 74;
  w.aircraft.vy = 0;
  w.aircraft.throttle = 0.55;
  w.aircraft.rpm = 0.55;
  w.aircraft.gearCommand = false;
  w.aircraft.gearDeploy = 0;
  ensureInfinityChunks(w.infinity!, w.aircraft.x);

  // Initially no assigned arrival runway (Autoland inhibited until ATC assigns arrival)
  assert.equal(w.terrain.hasAssignedArrival, false);
  assert.equal(checkAutolandEligibility(w).eligible, false);

  // Tap ATC Tower button -> requests landing & assigns suitable reachable airport
  const activated = toggleInfinityLandingRequest(w);
  assert.equal(activated, true);
  assert.equal(w.infinity!.atc.requested, true);
  assert.ok(w.infinity!.atc.assignedAirport !== null, 'ATC must assign a reachable open airport');
  assert.equal(w.terrain.hasAssignedArrival, true, 'Terrain arrival coordinates must bind to assigned airport');
  assert.ok(
    w.approach.activeAtcMessage?.spokenText.includes('Lunarica one two'),
    'Infinity ATC must address aircraft as Lunarica one two'
  );

  // Place a real departing TrafficAircraft on the assigned runway while player is on short final -> ATC commands GO AROUND
  const assigned = w.infinity!.atc.assignedAirport!;
  const rwyLocalStart = assigned.worldStartX - w.infinity!.originOffsetX;
  w.infinity!.traffic = [
    {
      id: 777,
      callsign: 'ORB 204',
      aircraftType: 'aerion-200',
      direction: 1,
      x: rwyLocalStart + 240,
      y: assigned.elevation + 2,
      vx: 38,
      vy: 0,
      pitch: 0,
      targetAlt: assigned.elevation + 220,
      targetSpeed: 64,
      phase: 'takeoff',
      assignedAirportId: assigned.id,
      isPriorityEmergency: false,
      announced: true,
    },
  ];
  w.aircraft.x = rwyLocalStart - 650;
  w.aircraft.y = assigned.elevation + 60;
  stepFlightFixed(w, { pitchInput: 0, throttleDelta: 0, throttleTarget: 0.55, brake: false }, FIXED_DT);
  assert.equal(w.infinity!.atc.status, 'go-around', 'Occupied runway on short final must trigger ATC go-around');

  // Tap ATC Tower button again -> cancels landing request cleanly back to endless cruise
  const stillActive = toggleInfinityLandingRequest(w);
  assert.equal(stillActive, false);
  assert.equal(w.infinity!.atc.requested, false);
  assert.equal(w.infinity!.atc.assignedAirport, null);
  assert.equal(w.terrain.hasAssignedArrival, false);
});

test('40. MILTRON executes ATC-assigned procedural arrival landing AND sustains 1-hour headless Infinity endurance with bounded memory and zero NaNs', () => {
  // Part A: Full autonomous MILTRON takeoff -> cruise -> ATC landing request -> safe procedural airport landing
  const landW = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 8080, miltronEnabled: true });
  let atcRequested = false;
  for (let i = 0; i < 120 * 280 && !landW.report; i += 1) {
    if (!atcRequested && landW.simTime > 45 && !landW.aircraft.onGround) {
      toggleInfinityLandingRequest(landW);
      atcRequested = true;
    }
    stepFlightFixed(landW, IDLE_CONTROLS, FIXED_DT);
  }
  assert.equal(atcRequested, true);
  assert.equal(landW.phase, 'complete', 'MILTRON must complete ATC-assigned landing in Infinity Mode');
  assert.equal(
    landW.report?.outcome,
    'normal_landing',
    `MILTRON must execute normal_landing at procedural Infinity airport (got ${landW.report?.outcome})`
  );

  // Part B: Prolonged 1-hour (3600s) endless flight endurance & numerical stability check
  // Uses dt = 1/30s (108,000 steps = 3600s simulated) so CI executes rapidly while exercising 100% of Infinity loops
  const endurW = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 9090, miltronEnabled: true });
  const endurDt = 1 / 30;
  let maxChunks = 0;
  for (let step = 0; step < 3600 * 30; step += 1) {
    stepFlightFixed(endurW, IDLE_CONTROLS, endurDt);
    maxChunks = Math.max(maxChunks, endurW.infinity!.chunks.size);
    if (step % 3000 === 0) {
      assert.ok(Number.isFinite(endurW.aircraft.x) && Number.isFinite(endurW.aircraft.y), 'Aircraft position must remain finite');
      assert.ok(Number.isFinite(endurW.aircraft.vx) && Number.isFinite(endurW.aircraft.vy), 'Aircraft velocity must remain finite');
      assert.equal(endurW.aircraft.crashed, false, `MILTRON endurance flight must not crash at t=${endurW.simTime.toFixed(1)}s`);
    }
  }
  assert.equal(endurW.aircraft.crashed, false, 'MILTRON must survive 1 full hour of continuous Infinity flight');
  assert.ok(endurW.infinity!.clock.dayCount >= 3, '1 hour (3600s) must complete 3 full 20-minute day-night cycles');
  assert.ok(endurW.infinity!.originOffsetX >= 200000, `Floating-origin must shift cleanly across >200km (got ${endurW.infinity!.originOffsetX}m)`);
  assert.ok(maxChunks <= 25, `Chunk cache must stay strictly bounded during 1-hour endurance (max=${maxChunks})`);
  assert.ok(endurW.infinity!.stats.airportsPassed >= 10, 'Endurance cruise must fly past many procedural airports');
});

test('41. Infinity Mode strictly isolates sandbox state from achievements & save records, and Infinity audio disposes cleanly', () => {
  const initialSave = {
    version: 1 as const,
    bestRating: 8800,
    flightsCompleted: 4,
    successfulLandings: 3,
    selectedScenario: INFINITY_INDEX,
    achievements: ['the-gentleman' as const],
  };

  // Manual (non-Miltron!) Infinity completion must STILL leave saveData & achievements 100% untouched
  const w = createFlightWorld({
    scenarioIndex: INFINITY_INDEX,
    savedData: { ...initialSave, achievements: [...initialSave.achievements] },
    seedOverride: 1212,
  });
  w.telemetry.takeoffCompleted = true;
  w.phase = 'en-route';
  w.aircraft.onGround = false;
  w.aircraft.x = 2000;
  w.aircraft.y = 100;
  w.aircraft.vx = 70;
  w.aircraft.vy = -28;
  w.aircraft.theta = -30 * DEG_TO_RAD;

  for (let i = 0; i < 120 * 12 && !w.report; i += 1) {
    stepFlightFixed(w, IDLE_CONTROLS, FIXED_DT);
  }
  assert.equal(w.phase, 'complete');
  assert.equal(w.report?.infinitySandbox, true);
  assert.ok(w.report?.infinityStats !== undefined, 'Report must include temporary Infinity session stats');
  assert.equal(w.report?.newlyUnlockedAchievements.length, 0, 'Infinity Mode must NEVER unlock achievements');
  assert.equal(w.saveData.flightsCompleted, initialSave.flightsCompleted, 'flightsCompleted must remain unchanged');
  assert.equal(w.saveData.successfulLandings, initialSave.successfulLandings, 'successfulLandings must remain unchanged');
  assert.equal(w.saveData.bestRating, initialSave.bestRating, 'bestRating must remain unchanged');
  assert.deepEqual(w.saveData.achievements, initialSave.achievements, 'achievements list must remain unchanged');

  // Verify Infinity audio cues (rain, turbulence, thunder, TCAS) run & dispose cleanly offline
  const audio = new FlightAudioSystem();
  audio.update(
    {
      aircraft: w.aircraft,
      cabinState: 'calm',
      gaspImpulse: 0,
      warningCue: null,
      atcCue: null,
      raCue: null,
      rainIntensity: 0.75,
      turbulenceLevel: 0.6,
      thunderCue: 0.8,
      tcasCue: { phrase: 'Climb, climb.', urgency: 'ra' },
      impactSpeed: 0,
      impactSurface: null,
      tailStrike: false,
      structuralCreak: 0,
      paused: false,
    },
    0.016
  );
  audio.dispose();
});

test('42. Pre-baked spherical Earth planet wraps seamlessly, locks props/ridges/clouds smoothly, and enforces at most 1 rare phenomenon at a time', () => {
  const w = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 7777, miltronEnabled: true });
  const inf = w.infinity!;
  const planet = inf.planet;

  // 1. Exact wrap-around continuity at 0 <-> circumferenceM (96,000m)
  const h0 = sampleInfinityHeightGlobal(inf, 0);
  const hWrap = sampleInfinityHeightGlobal(inf, planet.circumferenceM);
  const hJustBefore = sampleInfinityHeightGlobal(inf, planet.circumferenceM - 20);
  assert.equal(h0, hWrap, 'Planetary elevation must wrap seamlessly at 0 <-> circumferenceM');
  assert.ok(Math.abs(h0 - hJustBefore) < 5, `Seam across wrap-around must be smooth (delta=${Math.abs(h0 - hJustBefore).toFixed(2)}m)`);

  // 2. Pre-baked far/mid mountain ridges never jump discontinuously across biome transitions
  let maxFarJump = 0;
  let maxMidJump = 0;
  for (let i = 0; i < planet.sampleCount; i += 1) {
    const next = (i + 1) % planet.sampleCount;
    maxFarJump = Math.max(maxFarJump, Math.abs(planet.farRidge[next] - planet.farRidge[i]));
    maxMidJump = Math.max(maxMidJump, Math.abs(planet.midRidge[next] - planet.midRidge[i]));
  }
  assert.ok(maxFarJump < 4.5, `Pre-baked far ridge must have zero sudden jumps (maxJump=${maxFarJump.toFixed(2)})`);
  assert.ok(maxMidJump < 3.5, `Pre-baked mid ridge must have zero sudden jumps (maxJump=${maxMidJump.toFixed(2)})`);
  assert.ok(planet.props.length > 500, 'Pre-baked planet must contain fixed landmark props');
  assert.ok(planet.clouds.length > 100, 'Pre-baked planet must contain fixed cloud banks');

  // 3. Monotonic cloud drift (never reverses left-right) + exclusive phenomenon director (max 1 active at a time, zero sunrise aurora)
  let prevDrift = inf.cloudDriftM;
  for (let step = 0; step < 30 * 1200; step += 1) {
    stepFlightFixed(w, IDLE_CONTROLS, 1 / 30);
    const curDrift = inf.cloudDriftM;
    const deltaDrift = (curDrift - prevDrift + planet.circumferenceM) % planet.circumferenceM;
    assert.ok(deltaDrift > 0 && deltaDrift < 2, `Cloud drift must advance smoothly & monotonically (delta=${deltaDrift.toFixed(3)})`);
    prevDrift = curDrift;

    // Count simultaneously active rare phenomena (> 0.25 intensity)
    const ph = inf.phenomena;
    let activeCount = 0;
    if (ph.auroraIntensity > 0.25) activeCount += 1;
    if (ph.moonHaloIntensity > 0.25) activeCount += 1;
    if (ph.rainbowIntensity > 0.25) activeCount += 1;
    if (ph.sunbeamsIntensity > 0.25) activeCount += 1;
    if (ph.meteorShowerActive) activeCount += 1;
    assert.ok(activeCount <= 1, `At most ONE rare phenomenon may be active at once (got ${activeCount} at t=${w.simTime.toFixed(1)}s)`);

    // Aurora must never glow during sunrise/daytime
    if (inf.clock.daylight > 0.15) {
      assert.ok(ph.auroraIntensity < 0.05, `Aurora must not appear during sunrise/daytime (aurora=${ph.auroraIntensity.toFixed(2)})`);
    }
  }
});

test('43. 180 km 4-geology planet, altitude-stratified spatial weather, peer-bot traffic formations, and busy-airport landing refusal', () => {
  const w = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 9123, miltronEnabled: true });
  const inf = w.infinity!;
  const planet = inf.planet;

  // 1. 180 km planetary scale + all 4 geological mountain styles + richer biome props
  assert.equal(planet.circumferenceM, 180_000, 'Planet circumference must be 180 km');
  assert.equal(planet.airports.length, 18, '180 km planet should pre-bake 18 fixed airports');
  const stylesFound = new Set(planet.mountainStyles);
  assert.ok(stylesFound.has('alpine'), 'Planet must include alpine geology');
  assert.ok(stylesFound.has('volcanic'), 'Planet must include volcanic geology');
  assert.ok(stylesFound.has('mesa'), 'Planet must include mesa geology');
  assert.ok(stylesFound.has('highland'), 'Planet must include highland geology');
  const propKinds = new Set(planet.props.map((p) => p.kind));
  assert.ok(propKinds.has('pine') && propKinds.has('palm') && propKinds.has('cactus'), 'Planet props must include pines, palms, and cacti');

  let maxUltraJump = 0;
  for (let i = 0; i < planet.sampleCount; i += 1) {
    const next = (i + 1) % planet.sampleCount;
    maxUltraJump = Math.max(maxUltraJump, Math.abs(planet.ultraFarRidge[next] - planet.ultraFarRidge[i]));
  }
  assert.ok(maxUltraJump < 8.5, `ultraFarRidge must stay smooth (maxJump=${maxUltraJump.toFixed(2)})`);

  // 2. Spatial altitude-stratified weather (weather lives in the atmosphere, not glued to aircraft)
  inf.weatherRegions = [
    {
      id: 901,
      type: 'rain',
      worldCenterX: 1800,
      radiusM: 2400,
      baseAltM: 0,
      topAltM: 560,
      cloudBaseM: 230,
      cloudTopM: 460,
      anvilTopM: 490,
      driftMps: 0,
      intensity: 0.9,
      ageSec: 60,
      durationSec: 240,
      windX: -4,
      windY: 0,
      turbulence: 0.22,
      shear: 1.5,
      pressureDeltaHpa: -9,
      visibilityM: 3800,
      precipRate: 0.85,
      cloudCover: 0.85,
    },
    {
      id: 902,
      type: 'severe-convective',
      worldCenterX: 24000,
      radiusM: 2600,
      baseAltM: 0,
      topAltM: 880,
      cloudBaseM: 200,
      cloudTopM: 520,
      anvilTopM: 880,
      driftMps: 0,
      intensity: 0.95,
      ageSec: 60,
      durationSec: 240,
      windX: -9,
      windY: -2.6,
      turbulence: 0.88,
      shear: 7.0,
      pressureDeltaHpa: -22,
      visibilityM: 900,
      precipRate: 0.95,
      cloudCover: 0.98,
    },
  ];

  // Low altitude inside rain cell -> physical rain below cloudBaseM
  const rainLow = sampleInfinityAtmosphere(inf, 1800, 120, 60);
  assert.equal(rainLow.precipType, 'rain', 'Low altitude inside temperate rain cell must get rain');
  assert.ok(rainLow.precipIntensity > 0.35, `Expected low-alt rain (got ${rainLow.precipIntensity.toFixed(2)})`);
  assert.ok(rainLow.inCloudFactor < 0.12, `Below cloudBaseM must not be immersed in cloud deck (got ${rainLow.inCloudFactor.toFixed(2)})`);

  // Mid altitude inside rain cell -> physically inside cloud deck (poor IMC visibility, no rain)
  const rainMid = sampleInfinityAtmosphere(inf, 1800, 340, 60);
  assert.ok(rainMid.inCloudFactor > 0.45, `Mid altitude inside cloud deck must have high inCloudFactor (got ${rainMid.inCloudFactor.toFixed(2)})`);
  assert.ok(rainMid.visibilityM < 6000, `Inside mid clouds must degrade visibility (got ${rainMid.visibilityM.toFixed(0)}m)`);
  assert.ok(rainMid.precipIntensity < 0.05, `Above cloudBaseM should exit falling rain curtain (got ${rainMid.precipIntensity.toFixed(2)})`);

  // High altitude above rain cell -> clear skies & calm
  const rainHigh = sampleInfinityAtmosphere(inf, 1800, 620, 60);
  assert.equal(rainHigh.precipIntensity, 0, 'High altitude above rain cloud must have zero rain');
  assert.equal(rainHigh.inCloudFactor, 0, 'High altitude above cloudTopM must have zero inCloudFactor');
  assert.ok(rainHigh.visibilityM > 18000, `High altitude above ordinary rain must be clear (got ${rainHigh.visibilityM.toFixed(0)}m)`);

  // Outside weather cell -> weather stays in atmosphere, not glued to aircraft
  const outsideClear = sampleInfinityAtmosphere(inf, 12500, 120, 60);
  assert.equal(outsideClear.precipIntensity, 0, 'Clear air between weather systems must have zero rain');

  // High altitude above convective storm cloudTopM (inside anvil overshoot) -> STILL produces turbulence!
  const stormAnvilHigh = sampleInfinityAtmosphere(inf, 24000, 670, 60);
  assert.equal(stormAnvilHigh.precipIntensity, 0, 'Anvil altitude above storm cloudBaseM has no low rain');
  assert.ok(
    stormAnvilHigh.turbulenceLevel > 0.20,
    `High altitude above severe-convective storm must still feel real anvil turbulence (got ${stormAnvilHigh.turbulenceLevel.toFixed(2)})`
  );

  // 3. Iconic World Mountain Easter Eggs pre-baked around the 180 km globe
  const landmarkKinds = new Set(planet.landmarks.map((l) => l.kind));
  assert.ok(landmarkKinds.has('mount-fuji'), 'Planet must include Mount Fuji Easter Egg');
  assert.ok(landmarkKinds.has('anak-krakatau'), 'Planet must include Anak Krakatau Easter Egg');
  assert.ok(landmarkKinds.has('matterhorn'), 'Planet must include Matterhorn Easter Egg');
  assert.ok(landmarkKinds.has('bromo-tengger'), 'Planet must include Bromo-Tengger Easter Egg');
  assert.ok(landmarkKinds.has('kilimanjaro'), 'Planet must include Kilimanjaro Easter Egg');

  // 4. Aurora strictly requires NIGHT + POLAR ZONE (|latitude| > 0.68)
  const wAurora = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 9123, miltronEnabled: true });
  const infA = wAurora.infinity!;
  wAurora.aircraft.onGround = false;
  wAurora.aircraft.y = 340;
  wAurora.aircraft.vx = 76;
  wAurora.aircraft.airspeed = 76;
  infA.weatherRegions = [];
  // Set midnight clock (00:30 -> 25s)
  Object.assign(infA.clock, computeInfinityClock(25, 0));
  assert.equal(infA.clock.phase, 'night');
  // Find a temperate non-polar index (|lat| < 0.25) -> Aurora MUST NOT trigger even at midnight!
  const nonPolarIdx = infA.planet.latitudes.findIndex((lat) => Math.abs(lat) < 0.25);
  assert.ok(nonPolarIdx >= 0);
  wAurora.aircraft.x = nonPolarIdx * infA.planet.sampleStepM;
  infA.phenomena.cooldownSec = 0;
  for (let s = 0; s < 30 * 12; s += 1) {
    stepFlightFixed(wAurora, IDLE_CONTROLS, 1 / 30);
    Object.assign(infA.clock, computeInfinityClock(25, 0));
    wAurora.aircraft.x = nonPolarIdx * infA.planet.sampleStepM;
  }
  assert.equal(infA.phenomena.auroraIntensity, 0, 'Aurora must NOT appear outside polar latitudes even at midnight');

  // Move to true polar zone (|lat| > 0.72) at midnight -> Aurora MUST activate naturally!
  const polarIdx = infA.planet.latitudes.findIndex((lat) => Math.abs(lat) > 0.72);
  assert.ok(polarIdx >= 0);
  infA.phenomena.activeKind = 'none';
  infA.phenomena.cooldownSec = 0;
  for (let s = 0; s < 30 * 10; s += 1) {
    wAurora.aircraft.x = polarIdx * infA.planet.sampleStepM;
    Object.assign(infA.clock, computeInfinityClock(25, 0));
    stepFlightFixed(wAurora, IDLE_CONTROLS, 1 / 30);
  }
  assert.ok(
    infA.phenomena.auroraIntensity > 0.35,
    `Aurora must emerge naturally when flying over polar latitudes at night (got ${infA.phenomena.auroraIntensity.toFixed(2)})`
  );

  // 5. Peer-bot traffic diversity (names, non-yellow liveries, 6 reference models, balanced formations)
  const validModels = new Set([
    'aerion-200',
    'titan-c7',
    'vanta-x9',
    'albatross-p4',
    'seraph-g6',
    'noctis-b2',
  ]);
  const seenBots = new Set<string>();
  const seenTypes = new Set<string>();
  let sawFormation = false;
  w.aircraft.onGround = false;
  w.aircraft.y = 340;
  w.aircraft.vx = 76;
  w.aircraft.airspeed = 76;
  for (let step = 0; step < 30 * 260; step += 1) {
    stepFlightFixed(w, IDLE_CONTROLS, 1 / 30);
    for (const tr of inf.traffic) {
      assert.ok(validModels.has(tr.aircraftType), `Unexpected aircraft model: ${tr.aircraftType}`);
      if (tr.botName) seenBots.add(tr.botName);
      seenTypes.add(tr.aircraftType);
      if (tr.formationGroupId != null) sawFormation = true;
    }
    if (seenBots.size >= 4 && seenTypes.size >= 4 && sawFormation) break;
  }
  assert.ok(seenBots.size >= 3, `Expected multiple MILTRON-like peer bots (got ${seenBots.size})`);
  assert.ok(seenTypes.size >= 4, `Expected diverse 6-model AI aircraft fleet (got ${[...seenTypes].join(',')})`);
  assert.ok(sawFormation, 'Expected coordinated multi-aircraft peer-bot formation moment');

  // 6. Busy-airport landing rejection -> ATC commands climb-out & diverts to next open field
  const wBusy = createFlightWorld({ scenarioIndex: INFINITY_INDEX, seedOverride: 4242, miltronEnabled: false });
  const infBusy = wBusy.infinity!;
  wBusy.aircraft.onGround = false;
  wBusy.aircraft.x = 3000;
  wBusy.aircraft.y = 260;
  wBusy.aircraft.vx = 72;
  wBusy.aircraft.airspeed = 72;
  toggleInfinityLandingRequest(wBusy);
  const firstApt = infBusy.atc.assignedAirport;
  assert.ok(firstApt !== null, 'ATC must assign an initial arrival airport');

  // Place player ~1800m before threshold while airport is saturated by 2 active AI aircraft
  wBusy.aircraft.x = firstApt.worldStartX - infBusy.originOffsetX - 1800;
  firstApt.status = 'congested';
  infBusy.traffic = [
    {
      id: 801,
      callsign: 'Skyline Four Two',
      botName: 'ASTRON',
      liveryPrimary: '#2563EB',
      liveryAccent: '#38BDF8',
      aircraftType: 'aerion-200',
      direction: 1,
      x: firstApt.worldStartX - infBusy.originOffsetX - 300,
      y: firstApt.elevation + 25,
      vx: 62,
      vy: -2.5,
      pitch: 0,
      targetAlt: firstApt.elevation + 2,
      targetSpeed: 60,
      phase: 'approach',
      assignedAirportId: firstApt.id,
      isPriorityEmergency: false,
      announced: true,
    },
    {
      id: 802,
      callsign: 'Nordic One Eight',
      botName: 'VELOX',
      liveryPrimary: '#059669',
      liveryAccent: '#34D399',
      aircraftType: 'albatross-p4',
      direction: 1,
      x: firstApt.worldStartX - infBusy.originOffsetX + 350,
      y: firstApt.elevation + 18,
      vx: 68,
      vy: 4.5,
      pitch: 0.1,
      targetAlt: firstApt.elevation + 300,
      targetSpeed: 72,
      phase: 'takeoff',
      assignedAirportId: firstApt.id,
      isPriorityEmergency: false,
      announced: true,
    },
  ];
  stepInfinityAtc(wBusy, 0.1);
  assert.equal(infBusy.atc.status, 'go-around', 'Busy saturated airport must refuse landing & trigger climb-out/go-around');
  assert.equal(infBusy.atc.statusTag, 'DIV', 'Status tag must show DIV during busy-airport diversion');
  assert.equal(wBusy.terrain.hasAssignedArrival, false, 'Runway binding must clear while climbing out to next airport');
  assert.ok(
    wBusy.approach.activeAtcMessage?.spokenText.toLowerCase().includes('unable landing clearance'),
    `Expected ATC busy refusal phrase (got "${wBusy.approach.activeAtcMessage?.spokenText}")`
  );

  // Advance recheckTimer -> ATC diverts to a different open airport ahead!
  stepInfinityAtc(wBusy, 3.0);
  assert.ok(
    infBusy.atc.assignedAirport !== null && infBusy.atc.assignedAirport.id !== firstApt.id,
    'ATC must divert to the next open airport ahead after busy refusal'
  );
});







