import { DEG_TO_RAD, clamp, createSeededRng } from './config';
import { sampleInfinityHeightLocal } from './infinityWorld';
import type {
  FlightWorld,
  InfinityAirport,
  TcasAdvisoryType,
  TrafficAircraft,
  TrafficConflict,
} from './types';

const AIRLINE_PREFIXES = ['Skyline', 'Nordic', 'Pacific', 'Aurora', 'Meridian', 'Coastal', 'Horizon'];
const DIGIT_WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];

const MAX_ACTIVE_TRAFFIC = 7;
const TRAFFIC_DESPAWN_BEHIND_M = 6500;
const TRAFFIC_DESPAWN_AHEAD_M = 13500;

function formatIcaoCallsign(airlineIdx: number, d1: number, d2: number): { short: string; spoken: string } {
  const airline = AIRLINE_PREFIXES[airlineIdx % AIRLINE_PREFIXES.length];
  const a = Math.abs(d1) % 10;
  const b = Math.abs(d2) % 10;
  return {
    short: `${airline.toUpperCase().slice(0, 3)}${a}${b}`,
    spoken: `${airline} ${DIGIT_WORDS[a]} ${DIGIT_WORDS[b]}`,
  };
}

/**
 * Predicts 2D Closest Point of Approach (CPA) between player and a traffic aircraft.
 */
export function predictTrafficCpa(
  px: number,
  py: number,
  pvx: number,
  pvy: number,
  t: TrafficAircraft,
  horizonSec = 42
): {
  timeToCpa: number;
  minHorizontalM: number;
  minVerticalM: number;
  closingRateMps: number;
} {
  const rx = t.x - px;
  const ry = t.y - py;
  const rvx = t.vx - pvx;
  const rvy = t.vy - pvy;
  const vSq = rvx * rvx + rvy * rvy;
  const dot = rx * rvx + ry * rvy;
  const dist = Math.hypot(rx, ry);
  const closingRateMps = dist > 0.1 ? -dot / dist : 0;

  let timeToCpa = 0;
  if (vSq > 0.25) {
    timeToCpa = clamp(-dot / vSq, 0, horizonSec);
  }

  const minHorizontalM = Math.abs(rx + rvx * timeToCpa);
  const minVerticalM = Math.abs(ry + rvy * timeToCpa);

  return { timeToCpa, minHorizontalM, minVerticalM, closingRateMps };
}

function findNearbyAirportAhead(world: FlightWorld, minAheadM: number, maxAheadM: number): InfinityAirport | null {
  const inf = world.infinity;
  if (!inf) return null;
  const globalX = inf.originOffsetX + world.aircraft.x;
  let best: InfinityAirport | null = null;
  let bestDist = Infinity;
  for (const apt of inf.airports.values()) {
    if (apt.id === 'apt-0') continue;
    const d = apt.worldStartX - globalX;
    if (d >= minAheadM && d <= maxAheadM && d < bestDist) {
      bestDist = d;
      best = apt;
    }
  }
  return best;
}

function spawnTrafficAircraft(world: FlightWorld): TrafficAircraft | null {
  const inf = world.infinity;
  if (!inf) return null;
  const ac = world.aircraft;
  const rng = createSeededRng(
    (inf.seed ^ Math.floor(world.simTime * 97) ^ (inf.nextEntityId * 2654435761)) >>> 0
  );

  const roll = rng();
  const aircraftType: TrafficAircraft['aircraftType'] =
    roll < 0.34 ? 'commuter' : roll < 0.78 ? 'jetliner' : 'heavy';

  const typeSpeed =
    aircraftType === 'commuter' ? 58 + rng() * 14 : aircraftType === 'jetliner' ? 76 + rng() * 18 : 88 + rng() * 16;

  // Choose realistic operational profile (never spawns directly into unavoidable collision!)
  const profileRoll = rng();
  const nearbyApt = findNearbyAirportAhead(world, 2600, 10500);

  let direction: 1 | -1 = 1;
  let spawnX = ac.x + 5600;
  let spawnY = Math.max(240, ac.y + 80);
  let targetAlt = spawnY;
  let targetSpeed = typeSpeed;
  let phase: TrafficAircraft['phase'] = 'cruise';
  let assignedAirportId: string | null = null;
  let isPriorityEmergency = false;

  if (nearbyApt && profileRoll < 0.24) {
    // Airport approach or departing traffic synced to a procedural airport ahead
    const aptLocalStart = nearbyApt.worldStartX - inf.originOffsetX;
    const isDeparting = rng() < 0.45 && nearbyApt.status !== 'closed';
    assignedAirportId = nearbyApt.id;
    direction = 1;
    if (isDeparting) {
      spawnX = aptLocalStart + 260;
      spawnY = nearbyApt.elevation + 18;
      targetAlt = nearbyApt.elevation + 280 + rng() * 140;
      targetSpeed = 68 + rng() * 16;
      phase = 'takeoff';
    } else {
      spawnX = aptLocalStart - (1800 + rng() * 1400);
      spawnY = nearbyApt.elevation + 125 + rng() * 75;
      targetAlt = nearbyApt.elevation + 3;
      targetSpeed = 58 + rng() * 10;
      phase = 'approach';
    }
  } else if (profileRoll < 0.56) {
    // Opposing traffic approaching from well ahead (minimum >= 4800m horizontal buffer -> >30s TTC!)
    direction = -1;
    spawnX = ac.x + 5400 + rng() * 4800;
    const altOffset = (rng() - 0.5) * 190;
    // Avoid spawning dead-on same altitude when close; keep realistic vertical bands
    const groundAtSpawn = sampleInfinityHeightLocal(inf, spawnX);
    spawnY = clamp(Math.max(groundAtSpawn + 125, ac.y + altOffset), 190, 680);
    targetAlt = spawnY;
    phase = 'cruise';
  } else if (profileRoll < 0.74) {
    // Slower same-direction traffic well ahead
    direction = 1;
    spawnX = ac.x + 2800 + rng() * 3400;
    targetSpeed = clamp(Math.min(typeSpeed, Math.max(52, ac.airspeed - 12 - rng() * 10)), 50, 74);
    const groundAtSpawn = sampleInfinityHeightLocal(inf, spawnX);
    spawnY = clamp(Math.max(groundAtSpawn + 125, ac.y + (rng() - 0.5) * 110), 190, 640);
    targetAlt = spawnY;
    phase = 'cruise';
  } else if (profileRoll < 0.88) {
    // Faster same-direction jet overtaking from behind
    direction = 1;
    spawnX = ac.x - (2600 + rng() * 2400);
    targetSpeed = clamp(Math.max(typeSpeed, ac.airspeed + 14 + rng() * 12), 78, 108);
    const groundAtSpawn = sampleInfinityHeightLocal(inf, spawnX);
    spawnY = clamp(Math.max(groundAtSpawn + 130, ac.y + (rng() < 0.5 ? 65 : -65)), 200, 680);
    targetAlt = spawnY;
    phase = 'cruise';
  } else if (profileRoll < 0.96) {
    // Aircraft climbing or descending through nearby flight levels
    direction = rng() < 0.5 ? 1 : -1;
    spawnX = ac.x + (direction === -1 ? 5800 + rng() * 3200 : 3200 + rng() * 3200);
    const groundAtSpawn = sampleInfinityHeightLocal(inf, spawnX);
    const climbing = rng() < 0.5;
    spawnY = clamp(
      Math.max(groundAtSpawn + 125, climbing ? ac.y - 110 : ac.y + 130),
      195,
      690
    );
    targetAlt = clamp(Math.max(groundAtSpawn + 135, climbing ? spawnY + 180 : spawnY - 160), 195, 700);
    phase = climbing ? 'climb' : 'descent';
  } else {
    // Rare priority handling / emergency diversion aircraft descending toward nearest airport
    direction = 1;
    spawnX = ac.x + 3600 + rng() * 2800;
    const groundAtSpawn = sampleInfinityHeightLocal(inf, spawnX);
    spawnY = clamp(Math.max(groundAtSpawn + 140, ac.y + 80), 220, 620);
    targetAlt = nearbyApt ? nearbyApt.elevation + 8 : Math.max(groundAtSpawn + 110, 200);
    assignedAirportId = nearbyApt?.id ?? null;
    isPriorityEmergency = true;
    phase = 'emergency';
  }

  // Final strict safety guard: never spawn within < 22s CPA or < 2200m of player
  if (Math.abs(spawnX - ac.x) < 2200) return null;
  const cs = formatIcaoCallsign(
    Math.floor(rng() * AIRLINE_PREFIXES.length),
    1 + Math.floor(rng() * 8),
    Math.floor(rng() * 9)
  );

  const candidate: TrafficAircraft = {
    id: inf.nextEntityId++,
    callsign: cs.spoken,
    aircraftType,
    direction,
    x: spawnX,
    y: spawnY,
    vx: direction * targetSpeed,
    vy: 0,
    pitch: 0,
    targetAlt,
    targetSpeed,
    phase,
    assignedAirportId,
    isPriorityEmergency,
    announced: false,
  };

  const cpa = predictTrafficCpa(ac.x, ac.y, ac.vx, ac.vy, candidate, 25);
  if (cpa.timeToCpa > 0 && cpa.timeToCpa < 20 && cpa.minHorizontalM < 320 && cpa.minVerticalM < 55) {
    // Shift initial vertical level safely so spawn is never an instant unavoidable collision
    candidate.y += 95;
    candidate.targetAlt += 95;
  }

  // Avoid spawning on top of another existing traffic aircraft
  for (let i = 0; i < inf.traffic.length; i += 1) {
    const other = inf.traffic[i];
    if (Math.abs(other.x - candidate.x) < 900 && Math.abs(other.y - candidate.y) < 60) {
      return null;
    }
  }

  return candidate;
}

/**
 * Advances autonomous civilian traffic kinematics, airport occupancy, and predictive TCAS advisories.
 */
export function stepInfinityTrafficAndTcas(world: FlightWorld, dt: number): void {
  const inf = world.infinity;
  if (!inf) return;

  const ac = world.aircraft;
  const tcas = inf.tcas;

  tcas.pendingAudioPhrase = null;
  tcas.pendingAudioUrgency = null;
  tcas.pendingAtcTrafficCall = null;
  if (tcas.cooldownTimer > 0) {
    tcas.cooldownTimer = Math.max(0, tcas.cooldownTimer - dt);
  }
  if (tcas.clearBannerTimer > 0) {
    tcas.clearBannerTimer = Math.max(0, tcas.clearBannerTimer - dt);
    if (tcas.clearBannerTimer === 0 && tcas.activeType === 'CLEAR_OF_CONFLICT') {
      tcas.activeType = 'NONE';
      tcas.bannerText = '';
      tcas.spokenText = '';
    }
  }

  // Clear airport occupancy before re-evaluating live traffic positions
  for (const apt of inf.airports.values()) {
    apt.occupiedByTrafficId = null;
    if (apt.status === 'congested') {
      apt.status = 'open';
    }
  }

  // 1. Spawn new autonomous aircraft naturally when airborne (occasional congested bursts near airports)
  inf.nextTrafficSpawnTimer -= dt;
  if (!ac.onGround && inf.nextTrafficSpawnTimer <= 0) {
    const nearApt = findNearbyAirportAhead(world, 1500, 9500);
    const desiredCount = nearApt ? 5 : 3;
    if (inf.traffic.length < Math.min(MAX_ACTIVE_TRAFFIC, desiredCount + 1)) {
      const spawned = spawnTrafficAircraft(world);
      if (spawned) {
        inf.traffic.push(spawned);
        if (spawned.isPriorityEmergency && !spawned.announced) {
          spawned.announced = true;
          tcas.pendingAtcTrafficCall = {
            callsign: spawned.callsign,
            text: `Priority diversion | ${spawned.callsign}`,
            spoken: `${spawned.callsign}, priority handling approved, proceed direct.`,
          };
        }
      }
    }
    const rng = createSeededRng((inf.seed ^ Math.floor(world.simTime * 53)) >>> 0);
    inf.nextTrafficSpawnTimer = nearApt ? 9 + rng() * 10 : 14 + rng() * 16;
  }

  // 2. Step each traffic aircraft with physically coherent speed, climb/descent, and terrain clearance
  let nearbyCount = 0;
  for (let i = inf.traffic.length - 1; i >= 0; i -= 1) {
    const tr = inf.traffic[i];
    const relX = tr.x - ac.x;
    if (relX < -TRAFFIC_DESPAWN_BEHIND_M || relX > TRAFFIC_DESPAWN_AHEAD_M) {
      inf.traffic.splice(i, 1);
      continue;
    }

    if (Math.abs(relX) < 5500) nearbyCount += 1;

    const groundBelow = sampleInfinityHeightLocal(inf, tr.x);
    const groundAhead = sampleInfinityHeightLocal(inf, tr.x + tr.direction * 450);
    const safeFloor = Math.max(groundBelow, groundAhead) + (tr.phase === 'approach' || tr.phase === 'takeoff' ? 12 : 95);

    // Systemic weather reaction: traffic climbs slightly above nearby thunderstorm cores
    let stormBump = 0;
    const trGlobalX = inf.originOffsetX + tr.x;
    for (let w = 0; w < inf.weatherRegions.length; w += 1) {
      const reg = inf.weatherRegions[w];
      if (reg.type !== 'thunderstorm' && reg.type !== 'severe-convective') continue;
      if (Math.abs(trGlobalX - reg.worldCenterX) < reg.radiusM * 0.9) {
        stormBump = Math.max(stormBump, 110);
      }
    }

    // Approach / takeoff guidance toward assigned airport if present
    const assignedApt = tr.assignedAirportId ? inf.airports.get(tr.assignedAirportId) ?? null : null;
    if (assignedApt) {
      const aptLocalStart = assignedApt.worldStartX - inf.originOffsetX;
      const aptLocalEnd = assignedApt.worldEndX - inf.originOffsetX;
      if (tr.phase === 'approach' || tr.phase === 'emergency') {
        const distToThresh = aptLocalStart - tr.x;
        if (distToThresh > -150 && distToThresh < 2800) {
          tr.targetAlt = assignedApt.elevation + Math.max(2, distToThresh * 0.055);
          tr.targetSpeed = clamp(55 + (distToThresh / 2800) * 14, 52, 72);
        }
        if (tr.x >= aptLocalStart - 600 && tr.x <= aptLocalEnd + 100 && tr.y < assignedApt.elevation + 65) {
          assignedApt.occupiedByTrafficId = tr.id;
        }
        // Once landed and slowed on procedural runway, despawn gracefully off the runway
        if (tr.x >= aptLocalStart + 250 && tr.y <= assignedApt.elevation + 4) {
          tr.targetSpeed = 0;
          tr.y = assignedApt.elevation + 2;
          tr.vy = 0;
          if (Math.abs(tr.vx) < 4) {
            inf.traffic.splice(i, 1);
            continue;
          }
        }
      } else if (tr.phase === 'takeoff') {
        if (tr.x >= aptLocalStart - 50 && tr.x <= aptLocalEnd + 500 && tr.y < assignedApt.elevation + 65) {
          assignedApt.occupiedByTrafficId = tr.id;
        }
        if (tr.y > assignedApt.elevation + 140) {
          tr.phase = 'climb';
          tr.assignedAirportId = null;
        }
      }
    }

    const desiredAlt =
      tr.phase === 'approach' || tr.phase === 'emergency'
        ? Math.max(assignedApt ? assignedApt.elevation + 2 : safeFloor, tr.targetAlt)
        : clamp(Math.max(safeFloor, tr.targetAlt + stormBump), 150, 740);

    const altErr = desiredAlt - tr.y;
    const maxClimb = tr.phase === 'takeoff' ? 6.2 : 4.2;
    const maxDescent = tr.phase === 'approach' || tr.phase === 'emergency' ? -4.8 : -3.8;
    const desiredVy = clamp(altErr * 0.14, maxDescent, maxClimb);
    const vyRate = 1.8;
    tr.vy += clamp(desiredVy - tr.vy, -vyRate * dt, vyRate * dt);

    const desiredVx = tr.direction * tr.targetSpeed;
    const vxRate = 2.2;
    tr.vx += clamp(desiredVx - tr.vx, -vxRate * dt, vxRate * dt);

    tr.x += tr.vx * dt;
    tr.y = Math.max(groundBelow + 2, tr.y + tr.vy * dt);
    tr.pitch = clamp(Math.atan2(tr.vy, Math.max(12, Math.abs(tr.vx))), -14 * DEG_TO_RAD, 16 * DEG_TO_RAD);

    // Genuine physical mid-air collision check when player ignores RA
    if (!ac.onGround && !ac.crashed && !inf.midAirCollisionTriggered) {
      const dx = Math.abs(tr.x - ac.x);
      const dy = Math.abs(tr.y - ac.y);
      if (dx < 11.5 && dy < 3.8) {
        inf.midAirCollisionTriggered = true;
        ac.structuralIntegrity = 0;
        ac.engineCondition = 0;
        ac.engineRunning = false;
        ac.crashed = true;
      }
    }
  }

  // Mark nearby airports as congested when airspace has high local traffic density
  if (nearbyCount >= 4) {
    const nearApt = findNearbyAirportAhead(world, 0, 7000);
    if (nearApt && nearApt.status === 'open') {
      nearApt.status = 'congested';
    }
  }

  // 3. Predictive TCAS Conflict Evaluation & Performance-Aware Resolution Advisory
  evaluateTcasAdvisories(world);
}

function wouldManeuverConflictWithOtherTraffic(
  world: FlightWorld,
  excludeId: number,
  testVy: number
): boolean {
  const inf = world.infinity;
  if (!inf) return false;
  const ac = world.aircraft;
  for (let i = 0; i < inf.traffic.length; i += 1) {
    const other = inf.traffic[i];
    if (other.id === excludeId) continue;
    const cpa = predictTrafficCpa(ac.x, ac.y, ac.vx, testVy, other, 26);
    if (cpa.timeToCpa > 0.5 && cpa.minHorizontalM < 240 && cpa.minVerticalM < 38) {
      return true;
    }
  }
  return false;
}

function evaluateTcasAdvisories(world: FlightWorld): void {
  const inf = world.infinity;
  if (!inf) return;
  const ac = world.aircraft;
  const tcas = inf.tcas;

  if (ac.onGround || ac.crashed || world.phase === 'complete') {
    tcas.activeType = 'NONE';
    tcas.conflict = null;
    tcas.hadActiveConflict = false;
    tcas.recommendedVsMps = null;
    tcas.recommendedSpeedDeltaMps = null;
    return;
  }

  // Find most urgent genuine predicted conflict
  let worst: TrafficConflict | null = null;
  let worstScore = Infinity;

  for (let i = 0; i < inf.traffic.length; i += 1) {
    const tr = inf.traffic[i];
    const currDx = tr.x - ac.x;
    const currDy = tr.y - ac.y;
    const cpa = predictTrafficCpa(ac.x, ac.y, ac.vx, ac.vy, tr, 38);

    // Ignore aircraft already diverging behind us unless still dangerously close right now
    const alreadyPassed = cpa.timeToCpa <= 0.1 && (Math.abs(currDx) > 220 || Math.abs(currDy) > 48);
    if (alreadyPassed) continue;

    const isRa =
      cpa.timeToCpa <= 22 &&
      cpa.minHorizontalM < 240 &&
      cpa.minVerticalM < 50 &&
      (cpa.closingRateMps > 2.0 || Math.abs(currDx) < 280);

    const isTa =
      !isRa &&
      cpa.timeToCpa <= 34 &&
      cpa.minHorizontalM < 380 &&
      cpa.minVerticalM < 64 &&
      (cpa.closingRateMps > 1.8 || Math.abs(currDx) < 440);

    if (!isRa && !isTa) continue;

    const score = cpa.timeToCpa + (isRa ? 0 : 25);
    if (score < worstScore) {
      worstScore = score;
      worst = {
        trafficId: tr.id,
        callsign: tr.callsign,
        timeToCpa: cpa.timeToCpa,
        minHorizontalM: cpa.minHorizontalM,
        minVerticalM: cpa.minVerticalM,
        currentHorizontalM: currDx,
        currentVerticalM: currDy,
        severity: isRa ? 'RA' : 'TA',
      };
    }
  }

  tcas.conflict = worst;

  if (!worst) {
    if (tcas.hadActiveConflict) {
      tcas.hadActiveConflict = false;
      tcas.activeType = 'CLEAR_OF_CONFLICT';
      tcas.bannerText = 'CLEAR OF CONFLICT';
      tcas.spokenText = 'Clear of conflict.';
      tcas.recommendedVsMps = null;
      tcas.recommendedSpeedDeltaMps = null;
      tcas.clearBannerTimer = 3.2;
      tcas.pendingAudioPhrase = 'Clear of conflict.';
      tcas.pendingAudioUrgency = 'clear';
      inf.stats.resolvedTrafficConflicts += 1;
    } else if (tcas.activeType !== 'CLEAR_OF_CONFLICT') {
      tcas.activeType = 'NONE';
      tcas.bannerText = '';
      tcas.spokenText = '';
      tcas.recommendedVsMps = null;
      tcas.recommendedSpeedDeltaMps = null;
    }
    return;
  }

  tcas.hadActiveConflict = true;
  const prevType = tcas.activeType;

  // Evaluate safe physical capabilities before recommending any avoidance maneuver
  const groundAhead = Math.max(
    sampleInfinityHeightLocal(inf, ac.x + 250),
    sampleInfinityHeightLocal(inf, ac.x + 650)
  );
  const clearanceAhead = ac.y - groundAhead;
  const canDescendSafely =
    ac.agl > 105 &&
    clearanceAhead > 95 &&
    !world.warnings.active.PULL_UP &&
    !world.warnings.active.TERRAIN &&
    !wouldManeuverConflictWithOtherTraffic(world, worst.trafficId, -4.8);

  const canClimbSafely =
    ac.engineRunning &&
    !ac.stalled &&
    ac.airspeed > 50 &&
    ac.angleOfAttack < world.config.criticalAoaPos - 4.0 * DEG_TO_RAD &&
    ac.altitude < 820 &&
    !wouldManeuverConflictWithOtherTraffic(world, worst.trafficId, 5.2);

  let nextType: TcasAdvisoryType;
  let bannerText: string;
  let spokenText: string;
  let recVs: number | null = null;
  let recSpeedDelta: number | null = null;

  const trafficObj = inf.traffic.find((t) => t.id === worst.trafficId) ?? null;
  const sameDirection = trafficObj ? trafficObj.direction === 1 : false;

  if (worst.severity === 'TA') {
    nextType = 'TRAFFIC';
    bannerText = `TRAFFIC | ${worst.currentVerticalM >= 0 ? '+' : ''}${Math.round(worst.currentVerticalM)}M`;
    spokenText = 'Traffic, traffic.';
  } else {
    // Resolution Advisory (RA): compute exact projected vertical separation at CPA
    // for CLIMB vs DESCEND and strongly penalize crossing through a climbing/descending intruder!
    const tCpa = Math.max(1.5, worst.timeToCpa);
    const trVy = trafficObj ? trafficObj.vy : 0;
    const climbRate = clamp(Math.max(5.2, trVy + 2.4), 5.0, 6.2);
    const descendRate = clamp(Math.min(-4.6, trVy - 2.4), -5.6, -4.4);

    const dyNow = worst.currentVerticalM; // tr.y - ac.y
    const dyClimbCpa = dyNow + (trVy - climbRate) * tCpa;
    const dyDescendCpa = dyNow + (trVy - descendRate) * tCpa;

    // Crossing happens if relative vertical sign flips between now and CPA
    const climbCrosses = dyNow > 4 && dyClimbCpa < 0;
    const descendCrosses = dyNow < -4 && dyDescendCpa > 0;
    const climbScore = Math.abs(dyClimbCpa) - (climbCrosses ? 75 : 0);
    const descendScore = Math.abs(dyDescendCpa) - (descendCrosses ? 75 : 0);
    const preferClimb = climbScore >= descendScore;

    if (preferClimb && canClimbSafely) {
      if (ac.verticalSpeed >= climbRate - 1.2) {
        nextType = 'MAINTAIN_VS';
        bannerText = 'MAINTAIN VERTICAL SPEED';
        spokenText = 'Maintain vertical speed.';
        recVs = Math.max(climbRate, ac.verticalSpeed);
      } else {
        nextType = 'CLIMB';
        bannerText = 'CLIMB, CLIMB';
        spokenText = 'Climb, climb.';
        recVs = climbRate;
      }
    } else if (!preferClimb && canDescendSafely) {
      if (ac.verticalSpeed <= descendRate + 1.2) {
        nextType = 'MAINTAIN_VS';
        bannerText = 'MAINTAIN VERTICAL SPEED';
        spokenText = 'Maintain vertical speed.';
        recVs = Math.min(descendRate, ac.verticalSpeed);
      } else {
        nextType = 'DESCEND';
        bannerText = 'DESCEND, DESCEND';
        spokenText = 'Descend, descend.';
        recVs = descendRate;
      }
    } else if (canClimbSafely) {
      nextType = 'CLIMB';
      bannerText = 'CLIMB, CLIMB';
      spokenText = 'Climb, climb.';
      recVs = climbRate;
    } else if (canDescendSafely) {
      nextType = 'DESCEND';
      bannerText = 'DESCEND, DESCEND';
      spokenText = 'Descend, descend.';
      recVs = descendRate;
    } else if (sameDirection) {
      nextType = 'ADJUST_SPEED';
      bannerText = 'TRAFFIC | ADJUST SPEED';
      spokenText = 'Adjust speed.';
      recSpeedDelta = worst.currentHorizontalM > 0 ? -10 : 10;
    } else {
      nextType = 'MONITOR_VS';
      bannerText = 'MONITOR VERTICAL SPEED';
      spokenText = 'Monitor vertical speed.';
      recVs = 0;
    }

    // Hysteresis: avoid flipping active CLIMB/DESCEND direction unless it would cross or lose safety
    if (prevType === 'CLIMB' && nextType === 'DESCEND' && canClimbSafely && !climbCrosses && tcas.cooldownTimer > 0) {
      nextType = 'CLIMB';
      bannerText = 'CLIMB, CLIMB';
      spokenText = 'Climb, climb.';
      recVs = climbRate;
    } else if (prevType === 'DESCEND' && nextType === 'CLIMB' && canDescendSafely && !descendCrosses && tcas.cooldownTimer > 0) {
      nextType = 'DESCEND';
      bannerText = 'DESCEND, DESCEND';
      spokenText = 'Descend, descend.';
      recVs = descendRate;
    }
  }

  const changed = nextType !== prevType;
  tcas.activeType = nextType;
  tcas.bannerText = bannerText;
  tcas.spokenText = spokenText;
  tcas.recommendedVsMps = recVs;
  tcas.recommendedSpeedDeltaMps = recSpeedDelta;

  if (changed || tcas.cooldownTimer <= 0) {
    tcas.pendingAudioPhrase = spokenText;
    tcas.pendingAudioUrgency = worst.severity === 'RA' ? 'ra' : 'ta';
    tcas.cooldownTimer = worst.severity === 'RA' ? 3.8 : 5.5;
  }
}
