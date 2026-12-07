import {
  DEG_TO_RAD,
  MPS_TO_KNOTS,
  RAD_TO_DEG,
  clamp,
} from './config';
import type {
  AutopilotEligibility,
  AutopilotState,
  AutopilotVerticalMode,
  FlightControlInputs,
  FlightWorld,
  HudNoticeSeverity,
} from './types';

export const KNOTS_TO_MPS = 1 / MPS_TO_KNOTS;

const FLAP_VFE_MPS = [124, 92, 74, 62] as const;

export const AP_MIN_ENGAGE_AGL_M = 35; // ~115 ft AGL (Airbus/Boeing minimum AP engagement height)
export const AP_MAX_ENGAGE_PITCH_DEG = 24;
export const AP_DISCONNECT_PITCH_DEG = 28;
export const AP_MANUAL_OVERRIDE_THRESHOLD = 0.20;
export const AP_SERVO_AUTHORITY_LIMIT = 0.68; // Realistic finite servo authority (not immune to strong turbulence)
export const AP_SERVO_MAX_SLEW_PER_SEC = 1.85; // Finite actuator rate limit

export function createInitialAutopilotState(
  terrainMaxHeight: number = 220
): AutopilotState {
  const defaultCruiseAlt = Math.round(clamp(terrainMaxHeight + 130, 180, 900) / 10) * 10;
  return {
    engaged: false,
    flightDirector: true,
    autoThrottle: false,
    verticalMode: 'ALT_HOLD',
    targetAltitudeM: defaultCruiseAlt,
    targetSpeedKt: 150,
    targetVsMps: 0,
    targetPitchDeg: 4,
    glideslopeCaptured: false,
    flareActive: false,
    rolloutActive: false,
    fdPitchRad: 0,
    statusText: 'AP OFF',
    disconnectReason: null,
    pendingDisconnectCue: false,
    speedIntegral: 0,
    pitchIntegral: 0,
    lastCommandPitch: 0,
    lastCommandThrottle: 0,
  };
}

function setNotice(
  world: FlightWorld,
  title: string,
  detail: string,
  severity: HudNoticeSeverity,
  duration: number
): void {
  world.hudNotice = {
    title,
    detail,
    severity,
    timer: duration,
    duration,
  };
}

/**
 * Checks whether current flight conditions meet aviation certification limits
 * to engage Auto Pilot Master.
 */
export function checkAutopilotEngageEligibility(world: FlightWorld): AutopilotEligibility {
  const ac = world.aircraft;
  const cfg = world.config;

  if (ac.crashed || world.phase === 'complete') {
    return { eligible: false, reason: 'FLIGHT NOT ACTIVE' };
  }
  if (!ac.engineRunning) {
    return { eligible: false, reason: 'ENGINE FAILURE' };
  }
  if (ac.structuralIntegrity < 0.25) {
    return { eligible: false, reason: 'SEVERE AIRFRAME DAMAGE' };
  }
  if (ac.onGround) {
    return { eligible: false, reason: 'AIRBORNE > 35M AGL REQUIRED' };
  }
  if (ac.agl < AP_MIN_ENGAGE_AGL_M) {
    return { eligible: false, reason: `MIN ALTITUDE ${AP_MIN_ENGAGE_AGL_M}M AGL` };
  }
  if (ac.stalled || ac.angleOfAttack > cfg.criticalAoaPos - 3.0 * DEG_TO_RAD) {
    return { eligible: false, reason: 'STALL / HIGH AOA' };
  }
  const minEngageAirspeed = 47.0 - ac.flaps * 4.5;
  if (ac.airspeed < minEngageAirspeed) {
    return { eligible: false, reason: 'AIRSPEED TOO LOW' };
  }
  if (Math.abs(ac.theta) > AP_MAX_ENGAGE_PITCH_DEG * DEG_TO_RAD) {
    return { eligible: false, reason: 'EXTREME PITCH ATTITUDE' };
  }
  const flapIdx = clamp(Math.round(ac.flaps * 3), 0, 3);
  const vLimitMps = Math.min(cfg.vNeverExceed, FLAP_VFE_MPS[flapIdx]);
  if (ac.airspeed > vLimitMps + 4) {
    return { eligible: false, reason: 'OVERSPEED ENVELOPE' };
  }
  return { eligible: true, reason: null };
}

/**
 * Checks whether current approach conditions satisfy strict CAT III AUTOLAND criteria.
 */
export function checkAutolandEligibility(world: FlightWorld): AutopilotEligibility {
  const base = checkAutopilotEngageEligibility(world);
  if (!base.eligible) {
    return base;
  }

  const ac = world.aircraft;
  const t = world.terrain;

  if (!world.telemetry.takeoffCompleted) {
    return { eligible: false, reason: 'DEPARTURE NOT COMPLETED' };
  }
  if (ac.landingGearCondition <= 0.5) {
    return { eligible: false, reason: 'LANDING GEAR FAULT' };
  }

  if (t.hasAssignedArrival === false) {
    return { eligible: false, reason: 'REQUEST ATC ARRIVAL FIRST' };
  }

  const distToThreshold = t.arrivalStart - ac.x;
  if (distToThreshold < 180 || distToThreshold > 2600) {
    return { eligible: false, reason: 'OUTSIDE ILS CORRIDOR (< 2.6KM)' };
  }

  const aimElev = t.arrivalElevation + 2.15;
  const heightAboveArrival = ac.y - aimElev;
  if (heightAboveArrival < 18 || heightAboveArrival > 280) {
    return { eligible: false, reason: 'OUTSIDE APPROACH ALTITUDE' };
  }

  const distToAim = Math.max(100, t.arrivalStart + 120 - ac.x);
  const glideAngleDeg = Math.atan2(heightAboveArrival, distToAim) * RAD_TO_DEG;
  if (Math.abs(glideAngleDeg - 3.0) > 7.5) {
    return { eligible: false, reason: 'OUTSIDE GLIDESLOPE BEAM' };
  }

  if (!ac.gearCommand || ac.gearDeploy < 0.85) {
    return { eligible: false, reason: 'SELECT GEAR DOWN FIRST' };
  }
  if (ac.flapsTarget < 2 && ac.flaps < 0.55) {
    return { eligible: false, reason: 'SELECT FLAPS 2 OR FULL' };
  }
  if (ac.airspeed > 78) {
    return { eligible: false, reason: 'REDUCE SPEED < 150 KT' };
  }

  return { eligible: true, reason: null };
}

/**
 * Disconnects Auto Pilot Master, latches the authentic "Autopilot disconnect!" audio alarm,
 * and shows a clean white priority notification card.
 */
export function disconnectAutopilot(
  world: FlightWorld,
  reason: string,
  severity: 'caution' | 'critical' = 'caution',
  alsoDisableAutoThrottle: boolean = false
): boolean {
  const ap = world.autopilot;
  if (!ap.engaged) {
    if (alsoDisableAutoThrottle && ap.autoThrottle) {
      ap.autoThrottle = false;
      ap.statusText = formatAutopilotStatus(ap);
    }
    return false;
  }

  ap.engaged = false;
  if (alsoDisableAutoThrottle) {
    ap.autoThrottle = false;
  }
  ap.glideslopeCaptured = false;
  ap.flareActive = false;
  ap.rolloutActive = false;
  ap.lastCommandPitch = 0;
  ap.disconnectReason = reason;
  ap.pendingDisconnectCue = true;
  ap.statusText = formatAutopilotStatus(ap);

  setNotice(
    world,
    'AUTOPILOT DISCONNECT',
    reason,
    severity,
    severity === 'critical' ? 3.8 : 2.8
  );
  return true;
}

export function syncAutopilotTargetsFromAircraft(world: FlightWorld): void {
  const ap = world.autopilot;
  const ac = world.aircraft;
  const roundedAlt = Math.round(clamp(ac.altitude, 60, 1200) / 10) * 10;
  const roundedSpd = Math.round(clamp(ac.airspeed * MPS_TO_KNOTS, 95, 210) / 5) * 5;
  const roundedVs = Math.round(clamp(ac.verticalSpeed, -8, 10) * 2) / 2;
  const roundedPitch = Math.round(clamp(ac.theta * RAD_TO_DEG, -10, 14));

  ap.targetAltitudeM = roundedAlt;
  ap.targetSpeedKt = roundedSpd;
  ap.targetVsMps = roundedVs;
  ap.targetPitchDeg = roundedPitch;
  ap.speedIntegral = 0;
  ap.pitchIntegral = 0;
}

export function formatAutopilotStatus(ap: AutopilotState): string {
  const modeTag =
    ap.verticalMode === 'ALT_HOLD'
      ? `ALT ${Math.round(ap.targetAltitudeM)}M`
      : ap.verticalMode === 'VS'
        ? `V/S ${ap.targetVsMps >= 0 ? '+' : ''}${ap.targetVsMps.toFixed(1)}`
        : ap.verticalMode === 'FLCH'
          ? `FLCH ${Math.round(ap.targetAltitudeM)}M`
          : ap.verticalMode === 'PITCH_HOLD'
            ? `PIT ${ap.targetPitchDeg >= 0 ? '+' : ''}${Math.round(ap.targetPitchDeg)}°`
            : ap.verticalMode === 'APP'
              ? ap.glideslopeCaptured
                ? 'APP G/S'
                : 'APP ARM'
              : ap.verticalMode === 'AUTOLAND'
                ? ap.rolloutActive
                  ? 'LAND ROLL'
                  : ap.flareActive
                    ? 'LAND FLARE'
                    : ap.glideslopeCaptured
                      ? 'LAND G/S'
                      : 'LAND ARM'
                : 'TO/GA';

  if (ap.engaged) {
    return ap.autoThrottle ? `AP ${modeTag} | A/THR` : `AP ${modeTag}`;
  }
  if (ap.autoThrottle) {
    return `A/THR ${Math.round(ap.targetSpeedKt)}KT`;
  }
  if (ap.flightDirector) {
    return `FD ${modeTag}`;
  }
  return 'AP OFF';
}

export function tryEngageAutopilot(world: FlightWorld): AutopilotEligibility {
  const ap = world.autopilot;
  const check =
    ap.verticalMode === 'AUTOLAND'
      ? checkAutolandEligibility(world)
      : checkAutopilotEngageEligibility(world);

  if (!check.eligible) {
    setNotice(
      world,
      ap.verticalMode === 'AUTOLAND' ? 'AUTOLAND INHIBITED' : 'AP INHIBITED',
      check.reason ?? 'CONDITIONS NOT MET',
      'caution',
      3.0
    );
    return check;
  }

  ap.engaged = true;
  ap.flightDirector = true;
  ap.disconnectReason = null;
  ap.lastCommandPitch = world.aircraft.elevator;
  if (ap.verticalMode === 'ALT_HOLD') {
    syncAutopilotTargetsFromAircraft(world);
  }
  ap.statusText = formatAutopilotStatus(ap);
  setNotice(world, 'AUTO PILOT ENGAGED', ap.statusText, 'info', 2.4);
  return { eligible: true, reason: null };
}

export function setAutopilotVerticalMode(
  world: FlightWorld,
  mode: AutopilotVerticalMode,
  autoEngage: boolean = true
): AutopilotEligibility {
  const ap = world.autopilot;
  const ac = world.aircraft;

  if (mode === 'AUTOLAND') {
    const landCheck = checkAutolandEligibility(world);
    if (!landCheck.eligible) {
      setNotice(
        world,
        'AUTOLAND INHIBITED',
        landCheck.reason ?? 'APPROACH CONDITIONS NOT MET',
        'caution',
        3.2
      );
      return landCheck;
    }
  } else if (autoEngage) {
    const engageCheck = checkAutopilotEngageEligibility(world);
    if (!engageCheck.eligible) {
      // Allow pre-selecting FD mode target on ground, but refuse AP engagement
      ap.verticalMode = mode;
      ap.statusText = formatAutopilotStatus(ap);
      setNotice(
        world,
        'AP INHIBITED',
        engageCheck.reason ?? 'FLIGHT CONDITIONS NOT MET',
        'caution',
        3.0
      );
      return engageCheck;
    }
  }

  ap.verticalMode = mode;
  ap.glideslopeCaptured = false;
  ap.flareActive = false;
  ap.rolloutActive = false;
  ap.pitchIntegral = 0;

  if (mode === 'ALT_HOLD') {
    if (!ac.onGround && ac.altitude >= 40) {
      ap.targetAltitudeM = Math.round(clamp(ac.altitude, 60, 1200) / 10) * 10;
    }
  } else if (mode === 'VS') {
    ap.targetVsMps = Math.round(clamp(ac.verticalSpeed, -8, 10) * 2) / 2;
  } else if (mode === 'PITCH_HOLD') {
    ap.targetPitchDeg = Math.round(clamp(ac.theta * RAD_TO_DEG, -10, 14));
  } else if (mode === 'APP' || mode === 'AUTOLAND') {
    ap.autoThrottle = true;
    ap.targetSpeedKt = clamp(Math.round(ap.targetSpeedKt), 96, 125);
  } else if (mode === 'TOGA') {
    ap.autoThrottle = true;
    ap.targetPitchDeg = 10;
    ap.targetSpeedKt = 135;
  }

  if (autoEngage) {
    ap.engaged = true;
    ap.flightDirector = true;
    ap.disconnectReason = null;
    ap.lastCommandPitch = ac.elevator;
  }
  ap.statusText = formatAutopilotStatus(ap);
  return { eligible: true, reason: null };
}

/**
 * Computes Flight Director guidance and, when AP or A/THR is engaged,
 * returns physically valid cockpit control outputs merged with pilot inputs.
 *
 * Enforces real-world AFCS limitations:
 * - Immediate pilot takeover on stick/trim override
 * - Automatic disconnect on stall, engine failure, severe turbulence upset, or airframe damage
 * - Finite servo authority & slew rate (turbulence & wind shear still perturb aircraft naturally)
 * - Never suppresses GPWS warnings or Radio Altimeter callouts
 */
export function applyAutopilotToInputs(
  world: FlightWorld,
  pilotInputs: FlightControlInputs,
  dt: number
): FlightControlInputs {
  const ap = world.autopilot;
  const ac = world.aircraft;
  const t = world.terrain;
  const cfg = world.config;

  if (ac.crashed || world.phase === 'complete') {
    if (ap.engaged) {
      disconnectAutopilot(world, 'AIRCRAFT IMPACT', 'critical', true);
    } else {
      ap.autoThrottle = false;
      ap.statusText = formatAutopilotStatus(ap);
    }
    return pilotInputs;
  }

  // 1. Immediate Manual Pilot Takeover (pilot can override AP at any moment!)
  if (ap.engaged && Math.abs(pilotInputs.pitchInput) > AP_MANUAL_OVERRIDE_THRESHOLD) {
    disconnectAutopilot(world, 'MANUAL STICK OVERRIDE', 'caution', false);
    return pilotInputs;
  }

  // 2. Non-Immunity Failure & Envelope Disconnects (Engine Failure, Stall, Turbulence Upset, Damage)
  if (!ac.engineRunning) {
    if (ap.engaged) {
      disconnectAutopilot(world, 'ENGINE FAILURE', 'critical', true);
      return pilotInputs;
    }
    if (ap.autoThrottle) {
      ap.autoThrottle = false;
      ap.statusText = formatAutopilotStatus(ap);
      setNotice(world, 'A/THR DISCONNECT', 'ENGINE FAILURE', 'critical', 3.2);
    }
  }

  if (ap.engaged && ac.structuralIntegrity < 0.25) {
    disconnectAutopilot(world, 'AIRFRAME INTEGRITY LOSS', 'critical', true);
    return pilotInputs;
  }

  if (
    ap.engaged &&
    !ac.onGround &&
    (ac.stalled || ac.angleOfAttack > cfg.criticalAoaPos - 1.2 * DEG_TO_RAD)
  ) {
    disconnectAutopilot(world, 'STALL PROTECTION DISCONNECT', 'critical', false);
    return pilotInputs;
  }

  if (
    ap.engaged &&
    !ac.onGround &&
    Math.abs(ac.theta) > AP_DISCONNECT_PITCH_DEG * DEG_TO_RAD
  ) {
    disconnectAutopilot(world, 'TURBULENCE / ATTITUDE LIMIT', 'critical', false);
    return pilotInputs;
  }

  // AUTOLAND disconnects if approach conditions are lost mid-approach
  if (
    ap.engaged &&
    ap.verticalMode === 'AUTOLAND' &&
    !ac.onGround &&
    !ap.flareActive &&
    (!ac.gearCommand || ac.landingGearCondition <= 0.5 || ac.airspeed > 86)
  ) {
    disconnectAutopilot(world, 'AUTOLAND CONDITIONS LOST', 'critical', false);
    return pilotInputs;
  }

  // Ground disconnect guard unless completing CAT III AUTOLAND rollout
  if (ac.onGround && ap.engaged && ap.verticalMode !== 'AUTOLAND') {
    disconnectAutopilot(world, 'GROUND TOUCHDOWN', 'caution', false);
    return pilotInputs;
  }

  const flapIdx = clamp(Math.round(ac.flaps * 3), 0, 3);
  const vLimitMps = Math.min(cfg.vNeverExceed, FLAP_VFE_MPS[flapIdx]) - 5;
  const minSafeAirspeedMps = 48.0 - ac.flaps * 6.0;
  const desiredAirspeedMps = clamp(
    ap.targetSpeedKt * KNOTS_TO_MPS,
    minSafeAirspeedMps,
    vLimitMps
  );

  const groundSpeedSafe = Math.max(25, ac.vx);
  const flightPathAngle = Math.atan2(ac.vy, Math.max(15, ac.vx));

  let targetVs = 0;
  let directPitchTargetRad: number | null = null;
  let desiredThrottle =
    pilotInputs.throttleTarget !== undefined ? pilotInputs.throttleTarget : ac.throttle;
  let commandReverse = Boolean(pilotInputs.reverseThrust);
  let commandBrake = pilotInputs.brake;
  let commandBrakeAmount = pilotInputs.brakeAmount;
  let commandSpoilers = pilotInputs.spoilersTarget;

  const distToAim = t.arrivalStart + 120 - ac.x;
  const aimElev = t.arrivalElevation + 2.15;
  const gsSlopeTan = Math.tan(3.0 * DEG_TO_RAD);
  const gsBeamY = aimElev + Math.max(0, distToAim) * gsSlopeTan;
  const gsErrorM = gsBeamY - ac.y;

  switch (ap.verticalMode) {
    case 'ALT_HOLD': {
      const altErr = ap.targetAltitudeM - ac.altitude;
      targetVs = clamp(altErr * 0.13, -6.0, 6.8);
      break;
    }

    case 'VS': {
      const altErr = ap.targetAltitudeM - ac.altitude;
      const approachingTarget =
        (ap.targetVsMps > 0.2 && altErr > -15 && altErr < 45) ||
        (ap.targetVsMps < -0.2 && altErr < 15 && altErr > -45);
      if (approachingTarget && Math.abs(altErr) < 28) {
        ap.verticalMode = 'ALT_HOLD';
        targetVs = clamp(altErr * 0.13, -6.0, 6.8);
      } else {
        targetVs = clamp(ap.targetVsMps, -10, 12);
      }
      break;
    }

    case 'FLCH': {
      const altErr = ap.targetAltitudeM - ac.altitude;
      if (Math.abs(altErr) < 22) {
        ap.verticalMode = 'ALT_HOLD';
        targetVs = clamp(altErr * 0.13, -6.0, 6.8);
      } else {
        const climbing = altErr > 0;
        const spdErr = ac.airspeed - desiredAirspeedMps;
        const baseVs = climbing ? 5.0 : -4.2;
        targetVs = clamp(baseVs + spdErr * 0.42, climbing ? 0.4 : -7.2, climbing ? 9.0 : -0.4);
      }
      break;
    }

    case 'PITCH_HOLD': {
      directPitchTargetRad = clamp(ap.targetPitchDeg, -12, 16) * DEG_TO_RAD;
      break;
    }

    case 'TOGA': {
      directPitchTargetRad = 9.5 * DEG_TO_RAD;
      if (ac.altitude > ap.targetAltitudeM - 25 && ap.targetAltitudeM > 100) {
        ap.verticalMode = 'ALT_HOLD';
      }
      break;
    }

    case 'APP':
    case 'AUTOLAND': {
      const isAutoland = ap.verticalMode === 'AUTOLAND';
      if (isAutoland && ac.onGround && ac.x >= t.arrivalStart - 40) {
        ap.rolloutActive = true;
        ap.flareActive = false;
        directPitchTargetRad = 0;
        desiredThrottle = 0;
        commandReverse = ac.vx > 16;
        commandSpoilers = 2;
        commandBrake = true;
        commandBrakeAmount = clamp(ac.vx / 48, 0.35, 0.92);
        if (ac.vx < 0.8) {
          disconnectAutopilot(world, 'AUTOLAND COMPLETE', 'caution', true);
          return pilotInputs;
        }
      } else {
        if (distToAim > 0 && distToAim < 2600 && Math.abs(gsErrorM) < 42) {
          ap.glideslopeCaptured = true;
        }

        const heightAboveRunway = Math.max(0, ac.y - aimElev);
        if (
          isAutoland &&
          !ac.onGround &&
          heightAboveRunway < 12.0 &&
          ac.x >= t.arrivalStart - 220
        ) {
          ap.flareActive = true;
          const desiredSink = clamp(-0.78 - heightAboveRunway * 0.14, -2.2, -0.68);
          targetVs = desiredSink;
          directPitchTargetRad = clamp(
            4.5 * DEG_TO_RAD + (desiredSink - ac.vy) * 0.045,
            2.2 * DEG_TO_RAD,
            8.2 * DEG_TO_RAD
          );
          if (heightAboveRunway < 7.0) {
            desiredThrottle = 0;
          }
        } else if (ap.glideslopeCaptured) {
          const nominalGsVs = -groundSpeedSafe * gsSlopeTan;
          targetVs = clamp(nominalGsVs + gsErrorM * 0.15, -6.2, 2.5);
        } else {
          if (distToAim > 0 && distToAim < 3000 && gsErrorM < -20) {
            targetVs = clamp(gsErrorM * 0.09, -5.0, -1.2);
          } else {
            const altErr = ap.targetAltitudeM - ac.altitude;
            targetVs = clamp(altErr * 0.13, -5.0, 5.8);
          }
        }

        if (isAutoland && !ac.onGround && distToAim < 1500) {
          if (commandSpoilers === undefined || commandSpoilers === 0) {
            commandSpoilers = 1; // ARM autospoilers on CAT III final
          }
        }
      }
      break;
    }
  }

  // Convert target V/S into Flight Director target pitch
  let targetPitchRad: number;
  if (directPitchTargetRad !== null) {
    targetPitchRad = directPitchTargetRad;
  } else {
    const desiredFpa = Math.atan2(targetVs, groundSpeedSafe);
    const dynamicPressure = Math.max(
      120,
      0.5 * ac.forces.airDensity * ac.airspeed * ac.airspeed
    );
    const neededCl = clamp(
      (ac.mass * 9.80665) / (dynamicPressure * cfg.wingArea),
      -0.3,
      1.35
    );
    const flapCl0 = ac.flaps * 0.36;
    const eqAoa = clamp(
      (neededCl - flapCl0) / cfg.liftSlope + cfg.zeroLiftAngle,
      -4 * DEG_TO_RAD,
      11.5 * DEG_TO_RAD
    );
    const fpaErr = desiredFpa - flightPathAngle;
    targetPitchRad = clamp(
      desiredFpa + eqAoa + fpaErr * 0.42,
      -12 * DEG_TO_RAD,
      15 * DEG_TO_RAD
    );
  }

  ap.fdPitchRad = targetPitchRad;

  // Autothrottle controller (only active when engine is running!)
  const athrActive =
    ac.engineRunning &&
    (ap.autoThrottle ||
      (ap.engaged && (ap.verticalMode === 'TOGA' || ap.verticalMode === 'AUTOLAND')));

  if (athrActive && !ap.rolloutActive) {
    if (ap.verticalMode === 'TOGA') {
      desiredThrottle = 1.0;
    } else if (ap.verticalMode === 'AUTOLAND' && ap.flareActive) {
      const heightAboveRunway = Math.max(0, ac.y - aimElev);
      desiredThrottle = heightAboveRunway < 7.0 ? 0 : 0.14;
    } else if (ap.engaged && ap.verticalMode === 'FLCH') {
      const climbing = ap.targetAltitudeM > ac.altitude;
      desiredThrottle = climbing ? 0.90 : 0.08;
    } else {
      let spdTargetMps = desiredAirspeedMps;
      if (ap.verticalMode === 'APP' || ap.verticalMode === 'AUTOLAND') {
        const approachSpd = ac.flaps >= 0.85 ? 50.5 : ac.flaps >= 0.5 ? 55.5 : 63.0;
        spdTargetMps = Math.min(desiredAirspeedMps, approachSpd);
      }
      const spdErr = spdTargetMps - ac.airspeed;
      ap.speedIntegral = clamp(ap.speedIntegral + spdErr * dt * 0.016, -0.20, 0.22);
      const pitchFeedforward = clamp(Math.sin(ac.theta) * 0.92, -0.18, 0.32);
      const dragFeedforward = 0.30 + ac.flaps * 0.16 + ac.gearDeploy * 0.09;
      desiredThrottle = clamp(
        dragFeedforward + pitchFeedforward + spdErr * 0.038 + ap.speedIntegral,
        0.02,
        0.96
      );
    }
    ap.lastCommandThrottle = desiredThrottle;
  }

  // Finite-authority, rate-limited elevator servo (turbulence & gusts still perturb airframe!)
  let outPitch = pilotInputs.pitchInput;
  let outTrim = pilotInputs.pitchTrim ?? ac.pitchTrim;

  if (ap.engaged) {
    if (ap.rolloutActive) {
      outPitch = clamp(-ac.theta * 2.2 - ac.omega * 0.8, -0.42, 0.20);
      outTrim = 0;
    } else {
      const pitchErr = targetPitchRad - ac.theta;
      ap.pitchIntegral = clamp(ap.pitchIntegral + pitchErr * dt * 0.28, -0.28, 0.28);

      let desiredCmd = pitchErr * 3.1 + ap.pitchIntegral - ac.omega * 1.35;
      if (!ac.onGround) {
        if (ac.loadFactor > 1.32) {
          desiredCmd -= (ac.loadFactor - 1.32) * 0.8;
        } else if (ac.loadFactor < 0.72) {
          desiredCmd += (0.72 - ac.loadFactor) * 0.8;
        }
      }
      const bounded = clamp(desiredCmd, -AP_SERVO_AUTHORITY_LIMIT, AP_SERVO_AUTHORITY_LIMIT);
      outPitch = clamp(
        ap.lastCommandPitch +
          clamp(
            bounded - ap.lastCommandPitch,
            -AP_SERVO_MAX_SLEW_PER_SEC * dt,
            AP_SERVO_MAX_SLEW_PER_SEC * dt
          ),
        -AP_SERVO_AUTHORITY_LIMIT,
        AP_SERVO_AUTHORITY_LIMIT
      );

      if (!ac.onGround && Math.abs(outPitch) > 0.06) {
        outTrim = clamp(ac.pitchTrim + outPitch * dt * 0.18, -0.82, 0.82);
      }
    }
    ap.lastCommandPitch = outPitch;
  } else {
    ap.lastCommandPitch = 0;
  }

  ap.statusText = formatAutopilotStatus(ap);

  return {
    ...pilotInputs,
    pitchInput: ap.engaged ? outPitch : pilotInputs.pitchInput,
    pitchTrim: ap.engaged ? outTrim : pilotInputs.pitchTrim,
    throttleTarget: athrActive ? desiredThrottle : pilotInputs.throttleTarget,
    throttleDelta: athrActive ? 0 : pilotInputs.throttleDelta,
    reverseThrust: ap.engaged && ap.rolloutActive ? commandReverse : pilotInputs.reverseThrust,
    brake: ap.engaged && ap.rolloutActive ? commandBrake : pilotInputs.brake,
    brakeAmount: ap.engaged && ap.rolloutActive ? commandBrakeAmount : pilotInputs.brakeAmount,
    spoilersTarget:
      ap.engaged && commandSpoilers !== undefined ? commandSpoilers : pilotInputs.spoilersTarget,
  };
}
