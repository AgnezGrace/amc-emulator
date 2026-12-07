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
  clamp,
} from './config';
import { computeAirDensity, createTerrainProfile, sampleTerrainHeight } from './atmosphere';
import { computeAeroCoefficients, createInitialAircraftState, stepAircraftPhysics } from './physics';
import { createInitialPassengerSummary, createPassengers, stepPassengers } from './passengers';
import { WARNING_DEFINITIONS, createWarningSystemState, updateWarningSystem } from './warnings';
import { evaluateFlightPerformance } from './evaluation';
import { createFixedFlightRunner, createFlightWorld, stepFlightFixed } from './engine';
import { getAircraftScreenPosition } from './renderer';
import { FlightAudioSystem } from './audio';
import { acceptsFlightSave, deserializeFlightSave, serializeFlightSave } from './save';
import flyingToTheMoonGame from './index';
import type { FlightControlInputs, FlightWorld } from './types';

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

  // Verify FlightAudioSystem cleans up safely when warnings are triggered and disposed
  const audio = new FlightAudioSystem();
  audio.update(
    {
      aircraft: world.aircraft,
      cabinState: 'calm',
      gaspImpulse: 0,
      warningCue: 'STALL',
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


