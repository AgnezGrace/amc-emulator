import {
  GRAVITY,
  clamp,
  normalizeAngle,
} from './config';
import {
  computeAirDensity,
  sampleTerrain,
  sampleTerrainHeight,
  sampleWind,
} from './atmosphere';
import type {
  AircraftConfig,
  AircraftState,
  ContactPointRuntime,
  FlightControlInputs,
  PhysicsStepEvents,
  TerrainProfile,
} from './types';

export type AerodynamicCoefficients = {
  cl: number;
  cd: number;
  flowSeparation: number;
  stalled: boolean;
};

/**
 * Continuous aerodynamic lift and drag coefficient curves across [-pi, pi].
 * Models:
 * - Zero-lift angle of attack (alpha_0)
 * - Linear attached-flow lift slope before critical AoA
 * - Smooth progressive flow separation & peak Cl_max
 * - Post-stall lift degradation & separated pressure drag
 * - Negative AoA & negative stall behavior
 * - Ground effect induced-drag reduction and lift boost near surface
 */
export function computeAeroCoefficients(
  aoa: number,
  config: AircraftConfig,
  agl: number,
  gearCondition: number,
  structuralIntegrity: number,
  flaps: number = 0,
  gearDeploy: number = 1,
  spoilers: number = 0
): AerodynamicCoefficients {
  const f = clamp(flaps, 0, 1);
  const gDep = clamp(gearDeploy, 0, 1);
  const sp = clamp(spoilers, 0, 1);

  const alpha = normalizeAngle(aoa);
  // Slotted Fowler flaps shift zero-lift camber downward (-5.2 deg at FULL) and lower critical AoA slightly (-1.8 deg)
  const effectiveZeroLift = config.zeroLiftAngle - f * (5.2 * Math.PI / 180);
  const effectiveCritPos = config.criticalAoaPos - f * (1.8 * Math.PI / 180);
  const alphaEff = alpha - effectiveZeroLift;
  const w = Math.max(0.015, config.stallTransitionWidth);

  // Smooth sigmoid separation onset for positive and negative stall
  const posArg = clamp((alpha - effectiveCritPos) / w, -24, 24);
  const negArg = clamp((config.criticalAoaNeg - alpha) / w, -24, 24);
  const sepPos = 1 / (1 + Math.exp(-posArg));
  const sepNeg = 1 / (1 + Math.exp(-negArg));
  const flowSeparation = clamp(sepPos + sepNeg, 0, 1);

  // Ground effect diminishes exponentially with AGL / wingspan
  const groundEffect =
    agl >= 0 && agl < config.wingSpan * 1.2
      ? Math.exp(-agl / (0.35 * config.wingSpan))
      : 0;

  // Attached-flow linear lift + separated-flow flat-plate lift; spoilers dump lift cleanly
  const flapLiftBoost = 1 + 0.12 * f;
  const spoilerLiftMult = 1 - 0.30 * sp;
  const clAttached =
    config.liftSlope * flapLiftBoost * alphaEff * (1 + 0.08 * groundEffect) * spoilerLiftMult;
  const clSeparated = 1.05 * Math.sin(2 * alphaEff) * Math.cos(alphaEff * 0.25) * spoilerLiftMult;

  const cl = (1 - flowSeparation) * clAttached + flowSeparation * clSeparated;

  // Induced drag factor k = 1 / (pi * e * AR)
  const aspectRatio = (config.wingSpan * config.wingSpan) / Math.max(1, config.wingArea);
  const inducedK = 1 / (Math.PI * config.oswaldEfficiency * aspectRatio);
  const cdInduced = inducedK * cl * cl * (1 - 0.35 * groundEffect);

  // Parasitic airframe drag + retractable landing gear drag + flaps + spoilers + structural damage + stall drag
  const gearFactor = (0.35 + 0.65 * clamp(gearCondition, 0, 1)) * gDep;
  const cdGear = config.gearDrag * gearFactor;
  const cdFlaps = 0.014 * f + 0.048 * f * f;
  const cdSpoilers = 0.062 * sp;
  const cdDamage = 0.065 * (1 - clamp(structuralIntegrity, 0, 1));
  const sinA = Math.sin(alphaEff);
  const cdStall = flowSeparation * (0.18 + 1.15 * sinA * sinA);

  const cd =
    config.parasiticDrag + cdGear + cdFlaps + cdSpoilers + cdDamage + cdInduced + cdStall;
  const stalled = alpha > effectiveCritPos || alpha < config.criticalAoaNeg;

  return { cl, cd, flowSeparation, stalled };
}

/**
 * Predicts minimum terrain clearance and estimated time to terrain impact
 * along the current ballistic velocity trajectory (for GPWS PULL UP & debug view).
 */
export function predictTerrainClearance(
  x: number,
  y: number,
  vx: number,
  vy: number,
  terrain: TerrainProfile
): { minClearance: number; timeToImpact: number } {
  let minClearance = Infinity;
  let timeToImpact = Infinity;
  const steps = 16;
  const horizon = 5.0; // seconds lookahead
  const dt = horizon / steps;

  for (let i = 1; i <= steps; i += 1) {
    const t = i * dt;
    const px = x + vx * t;
    const py = y + vy * t;
    const gy = sampleTerrainHeight(terrain, px);
    const clearance = py - gy - 1.8;
    if (clearance < minClearance) {
      minClearance = clearance;
    }
    if (clearance <= 0 && timeToImpact === Infinity) {
      timeToImpact = t;
    }
  }

  return {
    minClearance: Number.isFinite(minClearance) ? minClearance : 0,
    timeToImpact,
  };
}

export function createInitialAircraftState(
  config: AircraftConfig,
  terrain: TerrainProfile,
  passengerCount: number,
  initialFuelMass: number
): AircraftState {
  const startX = terrain.departureStart + 65;
  const groundY = sampleTerrainHeight(terrain, startX);
  const fuel = clamp(initialFuelMass, 0, config.maxFuelMass);
  const payloadMass = Math.max(0, passengerCount) * config.passengerMass;
  const mass = config.emptyMass + payloadMass + fuel;

  // Rest height: gear localY is -2.15m with ~0.16m static strut compression
  const gearYOffset = 2.15 - 0.16;
  const startY = groundY + gearYOffset;

  const contacts: ContactPointRuntime[] = config.contactPoints.map((cp) => ({
    id: cp.id,
    worldX: startX + cp.localX,
    worldY: startY + cp.localY,
    groundY,
    penetration: 0,
    inContact: cp.isGear,
    compression: cp.isGear ? 0.16 : 0,
    normalForce: 0,
    surface: 'departure-runway',
  }));

  return {
    x: startX,
    y: startY,
    vx: 0,
    vy: 0,
    ax: 0,
    ay: 0,
    theta: 0,
    omega: 0,
    angularAccel: 0,

    mass,
    emptyMass: config.emptyMass,
    payloadMass,
    fuelMass: fuel,
    initialFuelMass: fuel,
    throttle: 0,
    rpm: fuel > 0 ? 0.06 : 0,
    engineRunning: fuel > 0,

    elevator: 0,
    pitchTrim: 0,
    flaps: 0,
    flapsTarget: 0,
    gearDeploy: 1,
    gearCommand: true,
    spoilers: 0,
    spoilersTarget: 0,
    reverseThrust: false,
    brakeInput: 0,

    airspeed: 0,
    groundSpeed: 0,
    altitude: startY,
    agl: startY - groundY,
    verticalSpeed: 0,
    angleOfAttack: 0,
    stalled: false,
    loadFactor: 1.0,
    longitudinalG: 0,
    specificForceX: 0,
    specificForceY: GRAVITY,

    structuralIntegrity: 1,
    engineCondition: 1,
    landingGearCondition: 1,
    onGround: true,
    onRunway: true,
    surface: 'departure-runway',
    crashed: false,
    contacts,
    forces: {
      lift: { x: 0, y: 0 },
      drag: { x: 0, y: 0 },
      thrust: { x: 0, y: 0 },
      gravity: { x: 0, y: -mass * GRAVITY },
      ground: { x: 0, y: mass * GRAVITY },
      relativeAir: { x: 0, y: 0 },
      liftCoeff: 0,
      dragCoeff: config.parasiticDrag + config.gearDrag,
      flowSeparation: 0,
      airDensity: computeAirDensity(startY),
      wind: { x: 0, y: 0 },
      predictedClearance: 0,
      timeToTerrainImpact: Infinity,
    },
  };
}

export type PhysicsStepOptions = {
  infiniteFuel?: boolean;
  atmosphereOverride?: {
    wx: number;
    wy: number;
    turbulenceLevel: number;
    airDensityMultiplier: number;
  };
};

/**
 * Advances the 2D aircraft physical simulation by one fixed timestep using
 * semi-implicit (symplectic) Euler integration.
 */
export function stepAircraftPhysics(
  ac: AircraftState,
  config: AircraftConfig,
  terrain: TerrainProfile,
  inputs: FlightControlInputs,
  dt: number,
  simTime: number,
  options?: PhysicsStepOptions
): PhysicsStepEvents {
  const events: PhysicsStepEvents = {
    touchdownImpactSpeed: 0,
    touchdownSurface: null,
    tailStrike: false,
    bellyScrape: false,
    gearFailed: false,
    structuralCreak: 0,
    crashedNow: false,
    engineFailedNow: false,
  };

  if (ac.crashed || dt <= 0 || !Number.isFinite(dt)) {
    return events;
  }

  const wasOnGround = ac.onGround;

  // 1. Update throttle (direct analog lever or incremental fallback), elevator, trim, flaps, gear, spoilers, and brakes
  if (inputs.throttleTarget !== undefined) {
    ac.throttle = clamp(inputs.throttleTarget, 0, 1);
  } else if (inputs.throttleDelta !== 0) {
    const rate = inputs.throttleDelta > 0 ? 0.48 : 0.55;
    ac.throttle = clamp(ac.throttle + inputs.throttleDelta * rate * dt, 0, 1);
  }

  if (inputs.pitchTrim !== undefined) {
    ac.pitchTrim = clamp(inputs.pitchTrim, -1, 1);
  }

  if (inputs.flapsTarget !== undefined) {
    ac.flapsTarget = inputs.flapsTarget;
  }
  const desiredFlaps = ac.flapsTarget / 3;
  const flapRate = 0.32;
  ac.flaps = clamp(
    ac.flaps + clamp(desiredFlaps - ac.flaps, -flapRate * dt, flapRate * dt),
    0,
    1
  );

  // Landing gear hydraulic actuator (weight-on-wheels squat switch blocks retraction on ground)
  if (inputs.gearCommand !== undefined) {
    ac.gearCommand = wasOnGround ? true : inputs.gearCommand;
  }
  const desiredGear = wasOnGround ? 1 : ac.gearCommand ? 1 : 0;
  const gearRate = 0.40;
  ac.gearDeploy = clamp(
    ac.gearDeploy + clamp(desiredGear - ac.gearDeploy, -gearRate * dt, gearRate * dt),
    0,
    1
  );

  // Speedbrakes / Ground Spoilers (0 = RET, 1 = ARM auto-deploy on touchdown, 2 = EXT)
  if (inputs.spoilersTarget !== undefined) {
    ac.spoilersTarget = inputs.spoilersTarget;
  }
  let desiredSpoilers = 0;
  if (ac.spoilersTarget === 2) {
    desiredSpoilers = wasOnGround ? 1.0 : 0.68;
  } else if (ac.spoilersTarget === 1 && wasOnGround && ac.throttle < 0.35 && Math.abs(ac.vx) > 4) {
    desiredSpoilers = 1.0;
  }
  const spoilerRate = desiredSpoilers > ac.spoilers ? 2.4 : 1.6;
  ac.spoilers = clamp(
    ac.spoilers + clamp(desiredSpoilers - ac.spoilers, -spoilerRate * dt, spoilerRate * dt),
    0,
    1
  );

  const targetElevator = clamp(inputs.pitchInput, -1, 1);
  const elevRate = 6.5;
  const elevDiff = targetElevator - ac.elevator;
  ac.elevator = clamp(
    ac.elevator + clamp(elevDiff, -elevRate * dt, elevRate * dt),
    -1,
    1
  );

  const targetBrake =
    inputs.brakeAmount !== undefined ? clamp(inputs.brakeAmount, 0, 1) : inputs.brake ? 1 : 0;
  const brakeRate = targetBrake > ac.brakeInput ? 5.0 : 8.0;
  ac.brakeInput = clamp(
    ac.brakeInput + clamp(targetBrake - ac.brakeInput, -brakeRate * dt, brakeRate * dt),
    0,
    1
  );

  // 2. Engine spool dynamics, fuel consumption, forward & reverse thrust
  const infiniteFuel = Boolean(options?.infiniteFuel);
  const densityMult = options?.atmosphereOverride?.airDensityMultiplier ?? 1.0;
  const airDensity = computeAirDensity(ac.y) * densityMult;
  const canRun = (infiniteFuel || ac.fuelMass > 0) && ac.engineCondition > 0.08;
  if (!canRun && ac.engineRunning) {
    ac.engineRunning = false;
    events.engineFailedNow = true;
  }

  // Reverse thrust only engages on the ground with running engine and throttle at IDLE
  ac.reverseThrust = Boolean(
    inputs.reverseThrust && wasOnGround && canRun && ac.throttle <= 0.06 && ac.vx > 1.0
  );

  if (canRun) {
    ac.engineRunning = true;
    const idleRpm = 0.06;
    const condScale = 0.25 + 0.75 * ac.engineCondition;
    const effectivePowerCmd = ac.reverseThrust ? 0.76 : ac.throttle;
    const targetRpm = idleRpm + (1 - idleRpm) * effectivePowerCmd * condScale;
    const tau = targetRpm >= ac.rpm ? config.spoolUpTime : config.spoolDownTime;
    ac.rpm = clamp(ac.rpm + ((targetRpm - ac.rpm) / Math.max(0.05, tau)) * dt, 0, 1);

    if (infiniteFuel) {
      // Physically stable fuel mass in Infinity Mode (never runs out, no artificial infinite mass reduction)
      ac.fuelMass = ac.initialFuelMass;
    } else {
      // Fuel consumption proportional to power output
      const fuelBurn = config.maxFuelFlow * (0.035 + 0.965 * Math.pow(ac.rpm, 1.2)) * dt;
      ac.fuelMass = Math.max(0, ac.fuelMass - fuelBurn);
      if (ac.fuelMass <= 0 && ac.engineRunning) {
        ac.engineRunning = false;
        ac.reverseThrust = false;
        events.engineFailedNow = true;
      }
    }
  } else {
    // Windmill / spool down to zero when fuel exhausted or engine failed
    ac.reverseThrust = false;
    ac.rpm = Math.max(0, ac.rpm - (ac.rpm / 2.0) * dt);
  }

  ac.mass = Math.max(500, ac.emptyMass + ac.payloadMass + ac.fuelMass);

  // Thrust along aircraft forward axis (reverser redirects ~45% thrust backward for runway deceleration)
  const densityRatio = airDensity / 1.225;
  const rawThrustMag = ac.engineRunning
    ? config.maxThrust * Math.pow(ac.rpm, 1.35) * Math.pow(densityRatio, 0.7) * ac.engineCondition
    : 0;
  const thrustMag = ac.reverseThrust ? -rawThrustMag * 0.45 : rawThrustMag;

  const cosT = Math.cos(ac.theta);
  const sinT = Math.sin(ac.theta);
  const thrustX = thrustMag * cosT;
  const thrustY = thrustMag * sinT;

  // 3. Relative air velocity & Angle of Attack
  const wind = options?.atmosphereOverride ?? sampleWind(terrain, ac.x, ac.y, simTime);
  const vAirX = ac.vx - wind.wx;
  const vAirY = ac.vy - wind.wy;
  const airspeed = Math.hypot(vAirX, vAirY);

  const centerTerrain = sampleTerrain(terrain, ac.x);
  const agl = Math.max(0, ac.y - centerTerrain.height);

  let aoa = 0;
  let flightPathAir = ac.theta;
  if (airspeed > 0.5) {
    flightPathAir = Math.atan2(vAirY, vAirX);
    aoa = normalizeAngle(ac.theta - flightPathAir);
  }

  // 4. Aerodynamic Lift & Drag forces
  const aero = computeAeroCoefficients(
    aoa,
    config,
    agl,
    ac.landingGearCondition,
    ac.structuralIntegrity,
    ac.flaps,
    ac.gearDeploy,
    ac.spoilers
  );

  const dynPressure = 0.5 * airDensity * airspeed * airspeed;
  const liftMag = dynPressure * config.wingArea * aero.cl;
  const dragMag = dynPressure * config.wingArea * aero.cd;

  let liftX = 0;
  let liftY = 0;
  let dragX = 0;
  let dragY = 0;

  if (airspeed > 0.2) {
    const ux = vAirX / airspeed;
    const uy = vAirY / airspeed;
    // Drag opposes relative airflow
    dragX = -dragMag * ux;
    dragY = -dragMag * uy;
    // Lift is perpendicular (+90 deg) to relative airflow
    liftX = -liftMag * uy;
    liftY = liftMag * ux;
  }

  // 5. Gravity (continuous and unconditional)
  const gravX = 0;
  const gravY = -ac.mass * GRAVITY;

  // 6. Aerodynamic Rotational Moments (Control Authority, Stabilizer Trim, Stability, Damping, Stall Buffet)
  const propwashQ = 0.08 * (Math.max(0, thrustMag) / Math.max(1, config.wingArea));
  const qEff = dynPressure + propwashQ;
  const qSc = dynPressure * config.wingArea * config.chordLength;
  const qEffSc = qEff * config.wingArea * config.chordLength;

  // Control effectiveness degrades with stall and structural damage
  const controlAuthority =
    (1 - 0.55 * aero.flowSeparation) * (0.4 + 0.6 * ac.structuralIntegrity);

  const momentCtrl = qEffSc * config.elevatorAuthority * ac.elevator * controlAuthority;

  // Static longitudinal stability + Stabilizer Pitch Trim + realistic mild nose-down flap pitch moment
  const stabilityScale = 1 - 0.35 * aero.flowSeparation;
  const effectiveTrimAoa =
    config.trimAoa + ac.pitchTrim * (6.5 * Math.PI / 180) - ac.flaps * (1.2 * Math.PI / 180);
  const stallNoseDrop =
    aero.flowSeparation > 0.45 && airspeed > 16
      ? -qSc * 0.075 * (aero.flowSeparation - 0.45)
      : 0;
  const momentStab =
    qSc * config.pitchStability * stabilityScale * (aoa - effectiveTrimAoa) + stallNoseDrop;

  // Aerodynamic pitch damping proportional to airflow + tiny baseline mechanical damping
  const pitchRateDimless = (ac.omega * config.chordLength) / (2 * Math.max(airspeed, 14));
  const momentDamp = qSc * config.pitchDamping * pitchRateDimless - 1800 * ac.omega;

  // Continuous harmonic stall buffet torque (deterministic, no teleportation)
  let momentBuffet = 0;
  if (aero.flowSeparation > 0.25 && airspeed > 18) {
    const buffetAmp = (aero.flowSeparation - 0.25) * qSc * 0.065;
    momentBuffet =
      buffetAmp *
      (Math.sin(simTime * 29.0) * 0.6 + Math.sin(simTime * 47.3 + 1.2) * 0.4);
  }

  // 7. Ground Contact & Damage Mechanics (5 body-local contact points)
  let groundFx = 0;
  let groundFy = 0;
  let groundMoment = 0;
  let anyContact = false;
  let gearContact = false;
  let maxPenetrationClamp = 0;
  let maxImpactThisStep = 0;
  let impactSurface: typeof events.touchdownSurface = null;
  const gearIntact = ac.landingGearCondition > 0.15;
  const gearLockedDown = ac.gearDeploy >= 0.72;

  for (let i = 0; i < config.contactPoints.length; i += 1) {
    const spec = config.contactPoints[i];
    const rt = ac.contacts[i];

    // If gear collapsed or retracted, gear contact points no longer support the fuselage
    const activePoint = !spec.isGear || (gearIntact && gearLockedDown);

    const rx = spec.localX * cosT - spec.localY * sinT;
    const ry = spec.localX * sinT + spec.localY * cosT;
    const wx = ac.x + rx;
    const wy = ac.y + ry;
    const sample = sampleTerrain(terrain, wx);

    rt.worldX = wx;
    rt.worldY = wy;
    rt.groundY = sample.height;
    rt.surface = sample.surface;

    const rawPen = sample.height - wy;
    if (!activePoint || rawPen <= 0) {
      rt.penetration = 0;
      rt.compression = 0;
      rt.inContact = false;
      rt.normalForce = 0;
      continue;
    }

    const wasPointInContact = rt.inContact;
    rt.penetration = rawPen;
    rt.compression = Math.min(rawPen, spec.maxCompression);
    rt.inContact = true;
    anyContact = true;
    if (spec.isGear) gearContact = true;

    // Velocity of contact point in world frame
    const vpx = ac.vx - ac.omega * ry;
    const vpy = ac.vy + ac.omega * rx;

    const nx = sample.normalX;
    const ny = sample.normalY;
    // Tangent pointing forward (+x direction along surface)
    const tx = ny;
    const ty = -nx;

    const vNormal = vpx * nx + vpy * ny; // negative = moving into ground
    const vTangent = vpx * tx + vpy * ty;

    // Spring-damper normal force (clamped to non-negative unilateral contact)
    const effectivePen = Math.min(rawPen, spec.maxCompression * 1.6);
    const stiffnessScale = spec.isGear ? 0.55 + 0.45 * ac.landingGearCondition : 1.0;
    let fn = spec.stiffness * stiffnessScale * effectivePen - spec.damping * vNormal;
    if (fn < 0) fn = 0;
    // Cap contact normal force to prevent numerical explosion
    fn = Math.min(fn, ac.mass * GRAVITY * 18);
    rt.normalForce = fn;

    // Track impact velocity on fresh contact
    if (!wasPointInContact && vNormal < -0.6) {
      const impactSpeed = -vNormal;
      if (impactSpeed > maxImpactThisStep) {
        maxImpactThisStep = impactSpeed;
        impactSurface = sample.surface;
      }

      if (spec.id === 'tail' && impactSpeed > 1.0) {
        events.tailStrike = true;
        const dmg = clamp((impactSpeed - 0.8) * 0.045, 0.02, 0.25);
        ac.structuralIntegrity = Math.max(0, ac.structuralIntegrity - dmg);
      } else if (spec.id === 'nose' && impactSpeed > 3.5) {
        // Nose impact into terrain/runway
        const dmg = clamp((impactSpeed - 2.5) * 0.14, 0.12, 1.0);
        ac.structuralIntegrity = Math.max(0, ac.structuralIntegrity - dmg);
        ac.engineCondition = Math.max(0, ac.engineCondition - dmg * 0.9);
      } else if (spec.id === 'belly' && impactSpeed > 1.8) {
        events.bellyScrape = true;
        const dmg = clamp((impactSpeed - 1.5) * 0.075, 0.03, 0.7);
        ac.structuralIntegrity = Math.max(0, ac.structuralIntegrity - dmg);
      } else if (spec.isGear) {
        // Landing gear impact absorption & proportional damage
        const onTerrainPenalty = sample.surface === 'terrain' ? 1.35 : 1.0;
        const effImpact = impactSpeed * onTerrainPenalty;

        if (effImpact > config.hardTouchdownSpeed) {
          const excess = effImpact - config.hardTouchdownSpeed;
          const span = Math.max(1, config.catastrophicImpactSpeed - config.hardTouchdownSpeed);
          const ratio = excess / span;

          const gearDmg = clamp(ratio * 1.15, 0.03, 1.0);
          const structDmg = clamp(ratio * 0.65, 0.02, 0.85);
          ac.landingGearCondition = Math.max(0, ac.landingGearCondition - gearDmg);
          ac.structuralIntegrity = Math.max(0, ac.structuralIntegrity - structDmg);

          if (ac.landingGearCondition <= 0.15 && gearIntact) {
            events.gearFailed = true;
          }
          if (effImpact > config.severeTouchdownSpeed) {
            ac.engineCondition = Math.max(0, ac.engineCondition - ratio * 0.35);
          }
        }
      }
    }

    // Continuous wear when tail/belly drags at speed
    if (!spec.isGear && Math.abs(vTangent) > 4.0) {
      if (spec.id === 'tail') {
        events.tailStrike = true;
        ac.structuralIntegrity = Math.max(0, ac.structuralIntegrity - 0.035 * dt);
      } else if (spec.id === 'belly') {
        events.bellyScrape = true;
        ac.structuralIntegrity = Math.max(0, ac.structuralIntegrity - 0.04 * dt);
      } else if (spec.id === 'nose' && Math.abs(vTangent) > 12.0) {
        ac.structuralIntegrity = Math.max(0, ac.structuralIntegrity - 0.25 * dt);
      }
    }

    // Rough terrain rolling stress on landing gear at high speed
    if (spec.isGear && sample.surface === 'terrain' && Math.abs(vTangent) > 28) {
      const stress = ((Math.abs(vTangent) - 28) / 40) * 0.05 * dt;
      ac.landingGearCondition = Math.max(0, ac.landingGearCondition - stress);
      if (ac.landingGearCondition <= 0.15 && gearIntact) {
        events.gearFailed = true;
      }
    }

    // Tangential friction (rolling resistance + wheel braking, or belly/tail scraping)
    let mu = 0.018; // paved runway rolling resistance
    if (spec.isGear) {
      if (sample.surface === 'terrain') {
        mu = 0.15 + ac.brakeInput * 0.25;
      } else {
        const brakeEff = 0.3 + 0.7 * ac.landingGearCondition;
        mu = 0.018 + ac.brakeInput * 0.38 * brakeEff;
      }
    } else {
      mu = 0.45; // metal-on-ground scraping
    }

    // Smooth Coulomb friction around vTangent = 0 to avoid oscillation at standstill
    const smoothSign = Math.tanh(vTangent / 0.65);
    const ft = -mu * fn * smoothSign;

    const fx = fn * nx + ft * tx;
    const fy = fn * ny + ft * ty;

    groundFx += fx;
    groundFy += fy;
    groundMoment += rx * fy - ry * fx;

    if (rawPen > spec.maxCompression * 1.15) {
      maxPenetrationClamp = Math.max(maxPenetrationClamp, rawPen - spec.maxCompression * 1.15);
    }
  }

  // Record touchdown event when transitioning from airborne to ground
  if (!wasOnGround && anyContact && maxImpactThisStep > 0) {
    events.touchdownImpactSpeed = maxImpactThisStep;
    events.touchdownSurface = impactSurface;
  }

  // Catastrophic impact check
  const totalSpeed = Math.hypot(ac.vx, ac.vy);
  const invertedGroundImpact = anyContact && Math.abs(ac.theta) > Math.PI * 0.48 && totalSpeed > 12;
  const extremeImpact =
    maxImpactThisStep >= config.catastrophicImpactSpeed ||
    (impactSurface === 'terrain' && maxImpactThisStep >= config.catastrophicImpactSpeed * 0.85 && totalSpeed > 32);

  if (extremeImpact || invertedGroundImpact || ac.structuralIntegrity <= 0.01) {
    ac.structuralIntegrity = 0;
    ac.crashed = true;
    ac.engineRunning = false;
    ac.rpm = 0;
    events.crashedNow = true;
  }

  // 8. Total Forces & Accelerations
  const nonGravFx = liftX + dragX + thrustX + groundFx;
  const nonGravFy = liftY + dragY + thrustY + groundFy;

  const totalFx = nonGravFx + gravX;
  const totalFy = nonGravFy + gravY;

  const ax = clamp(totalFx / ac.mass, -120, 120);
  const ay = clamp(totalFy / ac.mass, -120, 120);
  const totalMoment = momentCtrl + momentStab + momentDamp + momentBuffet + groundMoment;
  const angularAccel = clamp(totalMoment / config.momentOfInertia, -22, 22);

  // Specific force (non-gravitational acceleration felt by aircraft & passengers)
  const specFx = clamp(nonGravFx / ac.mass, -140, 140);
  const specFy = clamp(nonGravFy / ac.mass, -140, 140);

  // Body-frame load factors (body up = (-sinT, cosT), body forward = (cosT, sinT))
  const normalG = (specFx * -sinT + specFy * cosT) / GRAVITY;
  const longG = (specFx * cosT + specFy * sinT) / GRAVITY;

  // Over-G structural stress & creaking (only in flight; ground impacts handled above)
  if (!anyContact) {
    if (normalG > config.maxPosLoadFactor) {
      const over = normalG - config.maxPosLoadFactor;
      ac.structuralIntegrity = Math.max(0, ac.structuralIntegrity - over * 0.08 * dt);
      events.structuralCreak = clamp(over / 2.0, 0.2, 1);
    } else if (normalG < config.maxNegLoadFactor) {
      const over = config.maxNegLoadFactor - normalG;
      ac.structuralIntegrity = Math.max(0, ac.structuralIntegrity - over * 0.1 * dt);
      events.structuralCreak = clamp(over / 1.5, 0.2, 1);
    } else if (normalG > 2.3 || normalG < 0.05) {
      events.structuralCreak = clamp((Math.abs(normalG - 1) - 1.2) / 1.8, 0.05, 0.6);
    }

    // Overspeed structural flutter wear
    if (airspeed > config.vNeverExceed + 8) {
      const overV = (airspeed - (config.vNeverExceed + 8)) / 25;
      ac.structuralIntegrity = Math.max(0, ac.structuralIntegrity - overV * 0.035 * dt);
      events.structuralCreak = Math.max(events.structuralCreak, clamp(overV, 0.15, 0.8));
    }

    if (ac.structuralIntegrity <= 0.01 && !ac.crashed) {
      ac.structuralIntegrity = 0;
      ac.crashed = true;
      ac.engineRunning = false;
      ac.rpm = 0;
      events.crashedNow = true;
    }
  }

  // 9. Semi-implicit (Symplectic) Euler Integration
  ac.ax = ax;
  ac.ay = ay;
  ac.angularAccel = angularAccel;

  if (!ac.crashed) {
    ac.vx = clamp(ac.vx + ax * dt, -40, 220);
    ac.vy = clamp(ac.vy + ay * dt, -160, 160);
    ac.x += ac.vx * dt;
    ac.y += ac.vy * dt;

    // Anti-tunneling position projection if deeply penetrated
    if (maxPenetrationClamp > 0) {
      ac.y += maxPenetrationClamp * 0.85;
      if (ac.vy < 0) {
        ac.vy *= 0.2;
      }
    }

    // Prevent drifting backward past runway start barrier
    if (ac.x < terrain.departureStart + 10) {
      ac.x = terrain.departureStart + 10;
      if (ac.vx < 0) ac.vx = 0;
    }

    ac.omega = clamp(ac.omega + angularAccel * dt, -4.2, 4.2);
    ac.theta = normalizeAngle(ac.theta + ac.omega * dt);

    // Clean static settling when virtually stationary on ground with no thrust
    if (
      anyContact &&
      gearContact &&
      thrustMag < 400 &&
      Math.abs(ac.vx) < 0.18 &&
      Math.abs(ac.vy) < 0.25 &&
      ac.brakeInput > 0.2
    ) {
      ac.vx *= Math.max(0, 1 - 12 * dt);
      if (Math.abs(ac.vx) < 0.03) ac.vx = 0;
    }
  } else {
    // Post-crash arrest
    ac.vx *= Math.max(0, 1 - 4 * dt);
    ac.vy = Math.max(0, ac.vy * Math.max(0, 1 - 6 * dt));
    ac.omega *= Math.max(0, 1 - 6 * dt);
  }

  // 10. Update derived state & diagnostics snapshot
  const updatedTerrain = sampleTerrain(terrain, ac.x);
  ac.altitude = ac.y;
  ac.agl = Math.max(0, ac.y - updatedTerrain.height);
  ac.airspeed = airspeed;
  ac.groundSpeed = Math.hypot(ac.vx, ac.vy);
  ac.verticalSpeed = ac.vy;
  ac.angleOfAttack = aoa;
  ac.stalled = !anyContact && aero.stalled && airspeed > 12;
  ac.loadFactor = normalG;
  ac.longitudinalG = longG;
  ac.specificForceX = specFx;
  ac.specificForceY = specFy;
  ac.onGround = anyContact;
  ac.surface = updatedTerrain.surface;
  ac.onRunway =
    anyContact &&
    (updatedTerrain.surface === 'departure-runway' ||
      updatedTerrain.surface === 'arrival-runway');

  const prediction = predictTerrainClearance(ac.x, ac.y, ac.vx, ac.vy, terrain);

  ac.forces.lift.x = liftX;
  ac.forces.lift.y = liftY;
  ac.forces.drag.x = dragX;
  ac.forces.drag.y = dragY;
  ac.forces.thrust.x = thrustX;
  ac.forces.thrust.y = thrustY;
  ac.forces.gravity.x = gravX;
  ac.forces.gravity.y = gravY;
  ac.forces.ground.x = groundFx;
  ac.forces.ground.y = groundFy;
  ac.forces.relativeAir.x = vAirX;
  ac.forces.relativeAir.y = vAirY;
  ac.forces.liftCoeff = aero.cl;
  ac.forces.dragCoeff = aero.cd;
  ac.forces.flowSeparation = aero.flowSeparation;
  ac.forces.airDensity = airDensity;
  ac.forces.wind.x = wind.wx;
  ac.forces.wind.y = wind.wy;
  ac.forces.predictedClearance = prediction.minClearance;
  ac.forces.timeToTerrainImpact = prediction.timeToImpact;

  return events;
}
