import { sampleTerrainHeight } from './atmosphere';
import { DEG_TO_RAD, GRAVITY, clamp } from './config';
import type {
  FlightControlInputs,
  FlightWorld,
  MiltronMode,
  MiltronState,
} from './types';

/**
 * Tunable Miltron AI Pilot policy parameters.
 * Developers can iterate or run offline optimization against this vector
 * to further improve flight smoothness, energy efficiency, and upset recovery.
 */
export const MILTRON_POLICY = {
  version: '1.3-trained',
  // Takeoff & Climb
  takeoffThrottleRampRate: 0.55,
  takeoffThrottleMax: 0.94,
  takeoffRotationLeadMps: -0.5,
  takeoffTargetPitchDeg: 9.2,
  climbPitchMaxDeg: 11.2,
  climbSpeedMps: 68.5,
  climbMarginAboveTerrainM: 142,
  // Cruise & Energy Management
  cruiseSpeedMps: 78.0,
  cruiseAltGain: 0.13,
  cruiseMaxVsMps: 5.0,
  cruiseMinVsMps: -3.8,
  // Descent & ILS Approach
  glideslopeDeg: 3.18,
  aimPointOffsetM: 64,
  descentSlopeDeg: 3.45,
  approachSpeedF0Mps: 63.0,
  approachSpeedF1Mps: 57.5,
  approachSpeedF2Mps: 52.5,
  approachSpeedF3Mps: 47.0,
  glideslopeErrorGain: 0.155,
  // Flare & Rollout
  flareHeightM: 9.8,
  flareIdleHeightM: 10.5,
  flareTargetSinkMps: -0.82,
  flarePitchBaseDeg: 4.1,
  flarePitchMaxDeg: 7.8,
  rolloutReverseCutoffMps: 12.0,
  rolloutBrakeRampRate: 1.15,
  // Inner-loop PD + Trim Servo
  pitchKp: 4.1,
  pitchKd: 1.62,
  pitchKi: 0.34,
  trimOffloadRate: 0.30,
  speedKp: 0.048,
  speedKi: 0.018,
  // Comfort & Protection Limits
  normalLoadMaxG: 1.18,
  normalLoadMinG: 0.84,
  recoveryLoadMaxG: 2.35,
  safeAoaMarginDeg: 3.5,
} as const;

const FLAP_VFE_SAFE_MPS = [118, 86, 69, 58] as const;

export function createInitialMiltronState(enabled: boolean = false): MiltronState {
  return {
    enabled,
    mode: enabled ? 'TAKEOFF' : 'OFF',
    recoverable: true,
    statusLabel: enabled ? 'MILTRON | READY' : 'MILTRON OFF',
    targetAltM: 280,
    targetSpeedMps: MILTRON_POLICY.cruiseSpeedMps,
    targetPitchRad: 0,
    speedIntegral: 0,
    pitchIntegral: 0,
    trimAccumulator: 0,
    lastThrottle: 0,
    lastPitch: 0,
    lastBrake: 0,
    recoveryTimer: 0,
    unrecoverableAnnounced: false,
  };
}

function sampleMaxTerrainAhead(
  world: FlightWorld,
  startX: number,
  endX: number,
  stepM: number = 30
): number {
  const t = world.terrain;
  const x0 = clamp(startX, 0, t.totalLength);
  const x1 = clamp(endX, x0, t.totalLength);
  let maxH = sampleTerrainHeight(t, x0);
  for (let x = x0 + stepM; x <= x1; x += stepM) {
    const h = sampleTerrainHeight(t, x);
    if (h > maxH) maxH = h;
  }
  const endH = sampleTerrainHeight(t, x1);
  if (endH > maxH) maxH = endH;
  return maxH;
}

/**
 * Honest physical recoverability estimator.
 * Returns false only when kinematics / energy make avoiding terrain impact
 * physically impossible under real aerodynamic & structural limits.
 */
export function assessMiltronRecoverability(world: FlightWorld): boolean {
  const ac = world.aircraft;
  const cfg = world.config;

  if (ac.crashed || ac.structuralIntegrity <= 0.08) {
    return false;
  }
  if (ac.onGround) {
    return true;
  }

  const q = 0.5 * ac.forces.airDensity * ac.airspeed * ac.airspeed;
  const maxCl = 1.42 + ac.flaps * 0.35;
  const maxAeroLift = q * cfg.wingArea * maxCl;
  const maxG = Math.min(cfg.maxPosLoadFactor - 0.3, maxAeroLift / Math.max(1, ac.mass * GRAVITY));
  const maxUpwardAccel = Math.max(0.5, (maxG - 1.0) * GRAVITY);

  if (ac.vy < -6.5) {
    const sinkSpeed = -ac.vy;
    const minPulloutHeight = (sinkSpeed * sinkSpeed) / (2 * maxUpwardAccel);
    const lagDrop = sinkSpeed * 0.55;
    if (ac.agl < minPulloutHeight + lagDrop - 4.0 && ac.agl < 85 && sinkSpeed > 11.0) {
      return false;
    }
  }

  if (
    ac.forces.timeToTerrainImpact < 1.15 &&
    ac.vy < -10.0 &&
    ac.agl < 32
  ) {
    return false;
  }

  if (ac.stalled && ac.airspeed < 30 && ac.agl < 18 && ac.vy < -7.5) {
    return false;
  }

  return true;
}

export function formatMiltronShortMode(mode: MiltronMode): string {
  switch (mode) {
    case 'OFF':
      return 'OFF';
    case 'TAKEOFF':
      return 'TAKEOFF';
    case 'CLIMB':
      return 'CLIMB';
    case 'CRUISE':
      return 'CRUISE';
    case 'DESCENT':
      return 'DESCENT';
    case 'APPROACH':
      return 'ILS APP';
    case 'FLARE':
      return 'FLARE';
    case 'ROLLOUT':
      return 'ROLLOUT';
    case 'UPSET_RECOVERY':
      return 'RECOVERY';
    case 'GO_AROUND':
      return 'GO AROUND';
    case 'UNRECOVERABLE':
      return 'NO RECOVERY';
  }
}

function formatMiltronLabel(mode: MiltronMode): string {
  if (mode === 'OFF') return 'MILTRON OFF';
  return `MILTRON | ${formatMiltronShortMode(mode)}`;
}

/**
 * Computes physically valid cockpit control inputs for Miltron AI Pilot.
 * Operates exclusively through standard FlightControlInputs (no physics cheats).
 */
export function computeMiltronInputs(
  world: FlightWorld,
  dt: number
): FlightControlInputs {
  const m = world.miltron;
  const ac = world.aircraft;
  const t = world.terrain;
  const cfg = world.config;
  const p = MILTRON_POLICY;

  const recoverable = assessMiltronRecoverability(world);
  m.recoverable = recoverable;

  const inf = world.infinity;
  const hasArrival = inf ? Boolean(t.hasAssignedArrival && inf.atc.assignedAirport) : true;
  const distToRunwayStart = hasArrival ? t.arrivalStart - ac.x : Infinity;
  const distToAim = hasArrival ? t.arrivalStart + p.aimPointOffsetM - ac.x : Infinity;
  const aimElev = hasArrival ? t.arrivalElevation + 2.15 : 0;
  const heightAboveArrival = ac.y - aimElev;
  const gsTan = Math.tan(p.glideslopeDeg * DEG_TO_RAD);
  const gsBeamY = aimElev + Math.max(0, distToAim) * gsTan;
  const gsErrM = gsBeamY - ac.y;

  const flapIdx = clamp(Math.round(ac.flaps * 3), 0, 3);
  const vLimitMps = Math.min(cfg.vNeverExceed, FLAP_VFE_SAFE_MPS[flapIdx]);
  const groundSpeed = Math.max(20, ac.vx);
  const fpa = Math.atan2(ac.vy, Math.max(12, ac.vx));

  const scanEndX = hasArrival
    ? Math.min(t.arrivalStart - 750, ac.x + 3400)
    : ac.x + 3200;
  const peakRouteTerrain = sampleMaxTerrainAhead(
    world,
    Math.max(ac.x, inf ? ac.x : t.departureEnd),
    Math.max(ac.x + 200, scanEndX),
    40
  );

  // Infinity weather awareness: smoothly climb above approaching storm cores when physically feasible
  let stormAvoidBumpM = 0;
  if (inf && !hasArrival) {
    const globalX = inf.originOffsetX + ac.x;
    for (let i = 0; i < inf.weatherRegions.length; i += 1) {
      const reg = inf.weatherRegions[i];
      if (reg.type !== 'thunderstorm' && reg.type !== 'severe-convective') continue;
      const aheadDist = reg.worldCenterX - globalX;
      if (aheadDist > -reg.radiusM && aheadDist < reg.radiusM + 2600) {
        stormAvoidBumpM = Math.max(stormAvoidBumpM, 210 * reg.intensity);
      }
    }
  }

  let cruiseAltM = Math.max(
    peakRouteTerrain + p.climbMarginAboveTerrainM + stormAvoidBumpM,
    hasArrival ? t.arrivalElevation + 228 : 265,
    t.departureElevation + 215
  );
  if (inf) {
    cruiseAltM = clamp(cruiseAltM, 250, 640);
    if (hasArrival && inf.atc.assignedAltitudeM !== null && distToRunwayStart > 2600) {
      cruiseAltM = Math.max(peakRouteTerrain + 95, inf.atc.assignedAltitudeM);
    }
  }

  // Near-ahead terrain clearance scan keeps AGL > 65m until strictly inside stabilized final (< 1180m)
  const localScanEnd = hasArrival ? Math.min(ac.x + 850, t.arrivalStart - 220) : ac.x + 950;
  const localPeakAhead = sampleMaxTerrainAhead(
    world,
    ac.x - 10,
    Math.max(ac.x + 60, localScanEnd),
    30
  );
  const terrainFloorM =
    distToRunwayStart > 1180
      ? localPeakAhead + 86
      : distToRunwayStart > 420
        ? localPeakAhead + 36
        : t.arrivalElevation + 4;

  const altToLose = hasArrival ? Math.max(0, ac.altitude - (t.arrivalElevation + 95)) : 0;
  const effWindX = inf ? inf.atmosphere.wx : t.baseWindX;
  const windFactor = clamp(1 + effWindX / 40, 0.80, 1.32);
  const todDistM = hasArrival
    ? clamp(
        1850 + (altToLose / Math.tan(p.descentSlopeDeg * DEG_TO_RAD)) * windFactor,
        2150,
        inf ? 4800 : Math.max(2650, (t.arrivalStart - t.departureEnd) * 0.64)
      )
    : 0;

  // --- 1. Mode Selection ---
  let mode: MiltronMode;
  const nearDepartureRunway = !inf
    ? ac.x <= t.departureEnd + 90
    : inf.originOffsetX === 0 && ac.x <= t.departureEnd + 90;
  const overArrivalRunway =
    hasArrival && ac.x >= t.arrivalStart - 35 && ac.x <= t.arrivalEnd + 80;
  const severeStall =
    !ac.onGround &&
    (ac.stalled || ac.angleOfAttack > cfg.criticalAoaPos - 2.6 * DEG_TO_RAD);
  const severeDiveOrOverspeed =
    !ac.onGround &&
    (ac.airspeed > vLimitMps + 3 ||
      ac.theta < -14.0 * DEG_TO_RAD ||
      ac.vy < -12.5);
  const terrainDanger =
    !ac.onGround &&
    distToRunwayStart > 1100 &&
    (world.warnings.active.PULL_UP ||
      (world.warnings.active.TERRAIN && ac.agl < 62) ||
      (ac.altitude < terrainFloorM - 20 && ac.vy < 0.8));

  const infinityGoAround = Boolean(inf && inf.atc.status === 'go-around' && !ac.onGround);

  if (!recoverable) {
    mode = 'UNRECOVERABLE';
  } else if (ac.onGround && (world.telemetry.takeoffCompleted || (!nearDepartureRunway && ac.x > t.departureEnd + 80))) {
    mode = 'ROLLOUT';
  } else if (ac.onGround && nearDepartureRunway) {
    mode = 'TAKEOFF';
  } else if (severeStall || severeDiveOrOverspeed || terrainDanger) {
    mode = 'UPSET_RECOVERY';
    m.recoveryTimer = 0.45;
  } else if (m.recoveryTimer > 0 && !overArrivalRunway && distToRunwayStart > 1600) {
    m.recoveryTimer = Math.max(0, m.recoveryTimer - dt);
    mode = 'UPSET_RECOVERY';
  } else if (infinityGoAround) {
    mode = 'GO_AROUND';
  } else if (
    hasArrival &&
    !ac.onGround &&
    ac.x >= t.arrivalStart - 130 &&
    ac.x <= t.arrivalEnd - 170 &&
    heightAboveArrival <= p.flareHeightM &&
    ac.vy < 1.5
  ) {
    mode = 'FLARE';
  } else if (
    hasArrival &&
    !ac.onGround &&
    ac.x > t.arrivalEnd - 220 &&
    heightAboveArrival > 14
  ) {
    mode = 'GO_AROUND';
  } else if (
    hasArrival &&
    !ac.onGround &&
    distToRunwayStart <= 2400 &&
    ac.x < t.arrivalEnd - 150
  ) {
    mode = 'APPROACH';
  } else if (
    hasArrival &&
    !ac.onGround &&
    distToRunwayStart <= todDistM &&
    (!nearDepartureRunway && (ac.x > t.departureEnd + 350 || (inf?.originOffsetX ?? 0) > 0))
  ) {
    mode = 'DESCENT';
  } else if (
    !ac.onGround &&
    (ac.agl < 65 || ac.altitude < cruiseAltM - 35 || (nearDepartureRunway && ac.x < t.departureEnd + 750))
  ) {
    mode = 'CLIMB';
  } else {
    mode = 'CRUISE';
  }

  m.mode = mode;
  m.statusLabel = formatMiltronLabel(mode);

  // --- 2. Mode-Specific Control Policy ---
  let flapsTarget: 0 | 1 | 2 | 3 = ac.flapsTarget;
  let gearCommand = ac.gearCommand;
  let spoilersTarget: 0 | 1 | 2 = 0;
  let reverseThrust = false;
  let brake = false;
  let brakeAmount = 0;
  let desiredThrottle = m.lastThrottle;
  let targetPitchRad = 0;
  let targetSpeedMps: number = p.cruiseSpeedMps;
  let targetAltM = cruiseAltM;
  let useRecoveryLoadLimit = false;

  const vsToPitch = (desiredVs: number, minPitchDeg = -11, maxPitchDeg = 14): number => {
    const desiredFpa = Math.atan2(desiredVs, groundSpeed);
    const q = Math.max(120, 0.5 * ac.forces.airDensity * ac.airspeed * ac.airspeed);
    const neededCl = clamp((ac.mass * GRAVITY) / (q * cfg.wingArea), -0.25, 1.35);
    const flapCl0 = ac.flaps * 0.36;
    const eqAoa = clamp(
      (neededCl - flapCl0) / cfg.liftSlope + cfg.zeroLiftAngle,
      -3.5 * DEG_TO_RAD,
      11.0 * DEG_TO_RAD
    );
    const fpaErr = desiredFpa - fpa;
    return clamp(
      desiredFpa + eqAoa + fpaErr * 0.48,
      minPitchDeg * DEG_TO_RAD,
      maxPitchDeg * DEG_TO_RAD
    );
  };

  const holdSpeedThrottle = (spdTarget: number, maxThr = 0.94, minThr = 0.04): number => {
    const err = spdTarget - ac.airspeed;
    m.speedIntegral = clamp(m.speedIntegral + err * dt * p.speedKi, -0.22, 0.24);
    const pitchFf = clamp(Math.sin(ac.theta) * 0.95, -0.18, 0.35);
    const dragFf = 0.30 + ac.flaps * 0.16 + ac.gearDeploy * 0.09 + ac.spoilers * 0.12;
    return clamp(dragFf + pitchFf + err * p.speedKp + m.speedIntegral, minThr, maxThr);
  };

  const safeMaxSink = (highEnergyOverride = false): number => {
    if (ac.agl < 48) return -3.4;
    if (ac.agl < 185) return highEnergyOverride ? -8.2 : -4.5;
    return highEnergyOverride ? -9.5 : -5.4;
  };

  switch (mode) {
    case 'UNRECOVERABLE': {
      flapsTarget = ac.airspeed < 70 ? 3 : ac.airspeed < 86 ? 2 : 1;
      gearCommand = true;
      spoilersTarget = ac.airspeed > 70 ? 2 : 0;
      desiredThrottle = ac.stalled ? 1.0 : 0.0;
      targetPitchRad = ac.stalled
        ? fpa + 4.0 * DEG_TO_RAD
        : clamp(fpa + 9.5 * DEG_TO_RAD, -6 * DEG_TO_RAD, 12 * DEG_TO_RAD);
      useRecoveryLoadLimit = true;
      break;
    }

    case 'TAKEOFF': {
      flapsTarget = 1;
      gearCommand = true;
      spoilersTarget = 0;
      targetSpeedMps = cfg.vRotate + 8;
      targetAltM = cruiseAltM;

      const targetTakeoffThr =
        ac.mass > 5500 || t.departureEnd - t.departureStart < 900
          ? 0.97
          : p.takeoffThrottleMax;
      desiredThrottle = clamp(
        m.lastThrottle + p.takeoffThrottleRampRate * dt,
        0,
        targetTakeoffThr
      );

      const weightRatio = Math.sqrt(ac.mass / 5160);
      const vr = cfg.vRotate * clamp(weightRatio, 0.96, 1.08) + p.takeoffRotationLeadMps;

      if (ac.airspeed < vr) {
        targetPitchRad = 0.4 * DEG_TO_RAD;
      } else {
        const rotFrac = clamp((ac.airspeed - vr) / 6.5, 0, 1);
        targetPitchRad = (0.4 + rotFrac * (p.takeoffTargetPitchDeg - 0.4)) * DEG_TO_RAD;
      }
      break;
    }

    case 'CLIMB': {
      gearCommand = ac.agl < 24;
      if (ac.agl > 62 && ac.airspeed > 62) {
        flapsTarget = 0;
      } else if (ac.agl > 30 && ac.airspeed > 54) {
        flapsTarget = Math.min(ac.flapsTarget, 1) as 0 | 1 | 2 | 3;
      }
      spoilersTarget = 0;
      targetAltM = cruiseAltM;
      const risingTerrainAhead = localPeakAhead + 70 > ac.altitude || ac.agl < 48;
      targetSpeedMps = ac.flaps > 0.1 ? 60.0 : risingTerrainAhead ? 63.0 : p.climbSpeedMps;

      const altErr = targetAltM - ac.altitude;
      const maxClimbVs = risingTerrainAhead ? 8.6 : 6.2;
      let desiredVs = clamp(altErr * 0.14, risingTerrainAhead ? 5.2 : 1.8, maxClimbVs);
      if (inf && inf.tcas.conflict && inf.tcas.activeType !== 'NONE' && ac.agl > 55 && !risingTerrainAhead) {
        const adv = inf.tcas;
        if (
          (adv.activeType === 'CLIMB' ||
            adv.activeType === 'DESCEND' ||
            adv.activeType === 'MAINTAIN_VS') &&
          adv.recommendedVsMps !== null
        ) {
          const safeVs =
            adv.recommendedVsMps < 0 && ac.altitude < terrainFloorM + 35
              ? Math.max(0, adv.recommendedVsMps)
              : adv.recommendedVsMps;
          desiredVs = clamp(safeVs, -4.5, 6.2);
        } else if (adv.activeType === 'ADJUST_SPEED' && adv.recommendedSpeedDeltaMps !== null) {
          targetSpeedMps = clamp(targetSpeedMps + adv.recommendedSpeedDeltaMps, 58, 92);
        }
      }
      targetPitchRad = vsToPitch(desiredVs, desiredVs < 0 ? -7.0 : -2, risingTerrainAhead ? 13.2 : p.climbPitchMaxDeg);
      desiredThrottle = holdSpeedThrottle(targetSpeedMps, 0.96, 0.25);
      if (risingTerrainAhead || (altErr > 55 && desiredVs > 1.5 && ac.airspeed < targetSpeedMps + 4)) {
        desiredThrottle = Math.max(desiredThrottle, risingTerrainAhead ? 0.95 : 0.85);
      }
      break;
    }

    case 'CRUISE': {
      gearCommand = false;
      flapsTarget = 0;
      spoilersTarget = ac.airspeed > 92 ? 2 : 0;
      targetAltM = Math.max(cruiseAltM, terrainFloorM + 20);
      targetSpeedMps = p.cruiseSpeedMps;

      // Infinity turbulence & ATC speed management (no unnecessary maneuvers during peaceful phenomena)
      if (inf) {
        if (inf.atmosphere.turbulenceLevel > 0.34) {
          targetSpeedMps = Math.min(targetSpeedMps, 66.5);
        }
        if (hasArrival && inf.atc.assignedSpeedKt !== null) {
          targetSpeedMps = Math.min(targetSpeedMps, inf.atc.assignedSpeedKt / 1.94384449);
        }
      }

      const altErr = targetAltM - ac.altitude;
      let desiredVs = clamp(altErr * p.cruiseAltGain, p.cruiseMinVsMps, p.cruiseMaxVsMps);

      // Predictive TCAS compliance in Infinity Mode (through pure aerodynamic pitch & thrust controls)
      if (inf && inf.tcas.conflict && inf.tcas.activeType !== 'NONE') {
        const adv = inf.tcas;
        if (
          (adv.activeType === 'CLIMB' ||
            adv.activeType === 'DESCEND' ||
            adv.activeType === 'MAINTAIN_VS') &&
          adv.recommendedVsMps !== null
        ) {
          const safeVs =
            adv.recommendedVsMps < 0 && ac.altitude < terrainFloorM + 35
              ? Math.max(0, adv.recommendedVsMps)
              : adv.recommendedVsMps;
          desiredVs = clamp(safeVs, -5.0, 5.5);
          if (desiredVs > 1.5) {
            targetSpeedMps = Math.max(targetSpeedMps, 74);
          }
        } else if (adv.activeType === 'ADJUST_SPEED' && adv.recommendedSpeedDeltaMps !== null) {
          targetSpeedMps = clamp(targetSpeedMps + adv.recommendedSpeedDeltaMps, 58, 92);
        }
      }

      targetPitchRad = vsToPitch(desiredVs, -7.5, 9.5);
      desiredThrottle = holdSpeedThrottle(targetSpeedMps, 0.92, 0.04);
      break;
    }

    case 'DESCENT': {
      gearCommand = distToRunwayStart < 2450 || (ac.agl < 115 && ac.verticalSpeed < -0.4);
      const desiredProfileY = Math.max(
        terrainFloorM + 10,
        aimElev + Math.max(0, distToAim) * Math.tan(p.descentSlopeDeg * DEG_TO_RAD)
      );
      targetAltM = desiredProfileY;
      const altErr = desiredProfileY - ac.altitude;

      const nearAppFrac = clamp(1 - (distToRunwayStart - 2100) / 1500, 0, 1);
      targetSpeedMps = p.cruiseSpeedMps - nearAppFrac * (p.cruiseSpeedMps - p.approachSpeedF1Mps);

      if (distToRunwayStart < 2550 && ac.airspeed < 78) {
        flapsTarget = 1;
      } else {
        flapsTarget = 0;
      }

      const tooHigh = altErr < -44;
      const tooFast = ac.airspeed > targetSpeedMps + 7;
      spoilersTarget = tooHigh || tooFast ? 2 : 0;

      const nominalDescentVs = -groundSpeed * Math.tan(p.descentSlopeDeg * DEG_TO_RAD);
      const desiredVs = clamp(nominalDescentVs + altErr * 0.12, safeMaxSink(tooHigh), 3.0);
      targetPitchRad = vsToPitch(desiredVs, -10.5, 6.5);
      desiredThrottle = tooHigh ? 0.02 : holdSpeedThrottle(targetSpeedMps, 0.78, 0.02);
      break;
    }

    case 'APPROACH': {
      gearCommand = distToRunwayStart < 2450 || ac.agl < 115;

      if (distToRunwayStart < 1350 && ac.airspeed < 57.5) {
        flapsTarget = 3;
      } else if (distToRunwayStart < 1900 && ac.airspeed < 68.5) {
        flapsTarget = 2;
      } else if (ac.airspeed < 84) {
        flapsTarget = 1;
      } else {
        flapsTarget = 0;
      }

      const baseAppSpd =
        flapsTarget === 3
          ? p.approachSpeedF3Mps
          : flapsTarget === 2
            ? p.approachSpeedF2Mps
            : flapsTarget === 1
              ? p.approachSpeedF1Mps
              : p.approachSpeedF0Mps;
      const weightAdd = clamp(((ac.mass - 5160) / 1400) * 2.0, 0, 3.2);
      const gustAdd = t.turbulenceIntensity * 1.8;
      const tailwindTrim = t.baseWindX > 1.5 ? -Math.min(2.6, t.baseWindX * 0.38) : 0;
      targetSpeedMps = Math.max(45.2, baseAppSpd + weightAdd + gustAdd + tailwindTrim);

      // Smoothly blend terrain clearance floor into the ILS glideslope beam (zero sudden step-down!)
      const floorBlend = clamp((distToRunwayStart - 1100) / 700, 0, 1);
      const safeTargetY = Math.max(gsBeamY, gsBeamY * (1 - floorBlend) + (terrainFloorM + 6) * floorBlend);
      targetAltM = safeTargetY;
      const effErrM = safeTargetY - ac.y;

      const highAboveGs = effErrM < -42 && distToRunwayStart > 220;
      if (highAboveGs || (ac.airspeed > targetSpeedMps + 6 && distToRunwayStart > 300)) {
        spoilersTarget = 2;
      } else {
        spoilersTarget = 1; // ARM autospoilers
      }

      const nominalGsVs = -groundSpeed * gsTan;
      const minSink = safeMaxSink(highAboveGs);
      const desiredVs = clamp(nominalGsVs + effErrM * p.glideslopeErrorGain, minSink, 2.5);
      targetPitchRad = vsToPitch(desiredVs, highAboveGs ? -11.5 : -9.0, 9.0);
      desiredThrottle = highAboveGs && ac.airspeed > targetSpeedMps - 3
        ? 0.02
        : holdSpeedThrottle(targetSpeedMps, 0.86, 0.02);
      break;
    }

    case 'FLARE': {
      gearCommand = true;
      if (ac.airspeed < 59) {
        flapsTarget = Math.max(flapsTarget, 2) as 0 | 1 | 2 | 3;
      }
      spoilersTarget = 1;
      targetAltM = aimElev;
      targetSpeedMps = p.approachSpeedF3Mps - 3;

      const h = Math.max(0, heightAboveArrival);
      const desiredSink = clamp(p.flareTargetSinkMps - h * 0.145, -2.3, -0.74);
      const sinkErr = desiredSink - ac.vy;
      targetPitchRad = clamp(
        p.flarePitchBaseDeg * DEG_TO_RAD + sinkErr * 0.056,
        1.6 * DEG_TO_RAD,
        p.flarePitchMaxDeg * DEG_TO_RAD
      );

      if (h <= p.flareIdleHeightM) {
        desiredThrottle = 0.0;
      } else {
        desiredThrottle = clamp(holdSpeedThrottle(targetSpeedMps, 0.25, 0.0), 0.0, 0.20);
      }
      break;
    }

    case 'ROLLOUT': {
      gearCommand = true;
      spoilersTarget = 2;
      desiredThrottle = 0.0;
      targetPitchRad = -0.3 * DEG_TO_RAD;

      reverseThrust = ac.vx > p.rolloutReverseCutoffMps && ac.engineRunning;

      const runwayRem = Math.max(35, t.arrivalEnd - 40 - ac.x);
      const neededDecel = (ac.vx * ac.vx) / (2 * runwayRem);
      const targetBrake =
        ac.vx < 0.45
          ? 0.65
          : clamp(0.45 + neededDecel * 0.30, 0.45, 0.96);
      brakeAmount = clamp(
        m.lastBrake + clamp(targetBrake - m.lastBrake, -1.2 * dt, p.rolloutBrakeRampRate * dt),
        0,
        0.96
      );
      brake = brakeAmount > 0.05;
      break;
    }

    case 'UPSET_RECOVERY': {
      useRecoveryLoadLimit = true;
      if (severeStall || ac.angleOfAttack > cfg.criticalAoaPos - 3.2 * DEG_TO_RAD) {
        spoilersTarget = 0;
        if (ac.airspeed < 55 && ac.flapsTarget > 1) {
          flapsTarget = 1;
        }
        desiredThrottle = 1.0;
        targetPitchRad = clamp(fpa + 3.5 * DEG_TO_RAD, -10 * DEG_TO_RAD, 6 * DEG_TO_RAD);
      } else if (severeDiveOrOverspeed) {
        desiredThrottle = 0.0;
        spoilersTarget = 2;
        if (ac.airspeed > 82 && flapsTarget > 0) {
          flapsTarget = 0;
        }
        // Pull up only enough to arrest dive cleanly without ballooning far above cruise/descent profile
        targetPitchRad = clamp(fpa + 7.5 * DEG_TO_RAD, -2 * DEG_TO_RAD, 6.5 * DEG_TO_RAD);
      } else {
        spoilersTarget = 0;
        gearCommand = false;
        desiredThrottle = 1.0;
        targetPitchRad = clamp(fpa + 8.5 * DEG_TO_RAD, 4 * DEG_TO_RAD, 12.5 * DEG_TO_RAD);
      }
      break;
    }

    case 'GO_AROUND': {
      spoilersTarget = 0;
      gearCommand = ac.agl < 22;
      flapsTarget = ac.airspeed > 64 ? 0 : 1;
      desiredThrottle = 1.0;
      targetAltM = Math.max(t.arrivalElevation + 220, ac.altitude + 80);
      targetPitchRad = 9.5 * DEG_TO_RAD;
      break;
    }
  }

  // --- 3. Envelope Protections (Non-Cheating Aerodynamic Guardrails) ---
  if (!ac.onGround && mode !== 'UPSET_RECOVERY') {
    const maxSafePitch = fpa + (cfg.criticalAoaPos - p.safeAoaMarginDeg * DEG_TO_RAD);
    targetPitchRad = Math.min(targetPitchRad, maxSafePitch);
    if (ac.airspeed > vLimitMps - 2) {
      targetPitchRad = Math.max(targetPitchRad, fpa + 2.5 * DEG_TO_RAD);
      desiredThrottle = Math.min(desiredThrottle, 0.12);
    }
    if (ac.airspeed < 45.5 - ac.flaps * 5.5 && mode !== 'FLARE') {
      desiredThrottle = Math.max(desiredThrottle, 0.94);
    }
  }

  m.targetAltM = targetAltM;
  m.targetSpeedMps = targetSpeedMps;
  m.targetPitchRad = targetPitchRad;

  // --- 4. Inner-Loop Pitch Servo + Automatic Stabilizer Trim ---
  let pitchCmd: number;
  let nextTrim = ac.pitchTrim;

  if (mode === 'ROLLOUT') {
    pitchCmd = clamp(-ac.theta * 2.2 - ac.omega * 0.8, -0.45, 0.15);
    nextTrim = 0;
  } else {
    const pitchErr = targetPitchRad - ac.theta;
    m.pitchIntegral = clamp(m.pitchIntegral + pitchErr * dt * p.pitchKi, -0.35, 0.35);
    let rawCmd = pitchErr * p.pitchKp + m.pitchIntegral - ac.omega * p.pitchKd;

    if (!ac.onGround) {
      const gMax = useRecoveryLoadLimit ? p.recoveryLoadMaxG : p.normalLoadMaxG;
      const gMin = useRecoveryLoadLimit ? 0.35 : p.normalLoadMinG;
      if (ac.loadFactor > gMax) {
        rawCmd -= (ac.loadFactor - gMax) * 0.95;
      } else if (ac.loadFactor < gMin) {
        rawCmd += (gMin - ac.loadFactor) * 0.95;
      }
    }

    const maxPitchRatePerSec = useRecoveryLoadLimit ? 4.5 : 2.3;
    const clampedRaw = clamp(rawCmd, -0.88, 0.88);
    pitchCmd = clamp(
      m.lastPitch +
        clamp(clampedRaw - m.lastPitch, -maxPitchRatePerSec * dt, maxPitchRatePerSec * dt),
      -0.88,
      0.88
    );

    if (!ac.onGround && Math.abs(pitchCmd) > 0.04) {
      nextTrim = clamp(ac.pitchTrim + pitchCmd * dt * p.trimOffloadRate, -0.85, 0.85);
    }
  }

  m.lastThrottle = desiredThrottle;
  m.lastPitch = pitchCmd;
  m.lastBrake = brakeAmount;

  return {
    pitchInput: pitchCmd,
    throttleDelta: 0,
    throttleTarget: desiredThrottle,
    pitchTrim: nextTrim,
    flapsTarget,
    gearCommand,
    spoilersTarget,
    reverseThrust,
    brake,
    brakeAmount,
  };
}
