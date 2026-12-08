import { clamp } from './config';
import { airportWordClip, callsignWordClips, numberWordClips } from './atcVoiceClips';
import {
  ensureInfinityChunks,
  sampleInfinityAtmosphere,
} from './infinityWorld';
import type {
  AtcMessage,
  FlightWorld,
  InfinityAirport,
} from './types';

function pushInfinityAtcRadio(
  world: FlightWorld,
  id: AtcMessage['id'],
  bannerText: string,
  spokenText: string,
  severity: AtcMessage['severity'],
  duration = 5.5,
  clipIds?: string[]
): void {
  const msg: AtcMessage = {
    id,
    station: 'TWR',
    frequency: '118.7',
    bannerText,
    spokenText,
    clipIds,
    severity,
    duration,
  };
  world.approach.activeAtcMessage = msg;
  world.approach.activeAtcTimer = duration;
  world.approach.atcTransmittingTimer = Math.min(duration, Math.max(2.2, spokenText.length * 0.055));
  world.approach.pendingAtcCue = msg;
}

function bindAssignedAirportToTerrain(world: FlightWorld, apt: InfinityAirport | null): void {
  const inf = world.infinity;
  if (!inf) return;
  if (!apt) {
    world.terrain.hasAssignedArrival = false;
    world.terrain.arrivalStart = 1_000_000_000;
    world.terrain.arrivalEnd = 1_000_001_080;
    world.terrain.arrivalElevation = 0;
    return;
  }
  world.terrain.hasAssignedArrival = true;
  world.terrain.arrivalStart = apt.worldStartX - inf.originOffsetX;
  world.terrain.arrivalEnd = apt.worldEndX - inf.originOffsetX;
  world.terrain.arrivalElevation = apt.elevation;
}

/**
 * Evaluates all reachable procedural airports ahead using weather, terrain,
 * runway length, wind direction, traffic occupancy, and aircraft condition.
 */
export function selectSuitableInfinityAirport(
  world: FlightWorld,
  excludeAirportId: string | null = null
): InfinityAirport | null {
  const inf = world.infinity;
  if (!inf) return null;

  const ac = world.aircraft;
  const globalX = inf.originOffsetX + ac.x;

  // Ensure chunks well ahead are generated so ATC can inspect upcoming airports
  ensureInfinityChunks(inf, ac.x + 8000);

  const engineImpaired = !ac.engineRunning || ac.engineCondition < 0.55;
  const minAheadM = engineImpaired ? 1400 : 2100;
  const maxAheadM = engineImpaired ? 9000 : 16500;

  let best: InfinityAirport | null = null;
  let bestScore = -Infinity;

  for (const apt of inf.airports.values()) {
    if (apt.id === 'apt-0' || apt.id === excludeAirportId) continue;
    const dist = apt.worldStartX - globalX;
    if (dist < minAheadM || dist > maxAheadM) continue;
    if (apt.status === 'closed') continue;

    // Check descent feasibility (aircraft shouldn't need an extreme > 9 deg dive to reach runway)
    const heightToLose = ac.y - apt.elevation;
    if (heightToLose > dist * 0.16 && dist < 3200) continue;

    // Evaluate weather at airport
    const aptLocalMid = (apt.worldStartX + apt.worldEndX) * 0.5 - inf.originOffsetX;
    const aptAtm = sampleInfinityAtmosphere(inf, aptLocalMid, apt.elevation + 25, world.simTime);
    if (aptAtm.stormIntensity > 0.65) continue;

    let score = 100;
    // Prefer closer comfortable arrival range (~4.5..8 km for normal, closest for emergency)
    const idealDist = engineImpaired ? 2800 : 5600;
    score -= Math.abs(dist - idealDist) / 260;

    // Runway length bonus (critical when damaged or tailwind)
    score += (apt.runwayLength - 950) * (engineImpaired ? 0.08 : 0.03);

    // Headwind advantage (negative wx = headwind on eastbound RWY 27)
    score += clamp(-aptAtm.wx * 1.4, -14, 14);

    // Visibility & calm weather preference
    score -= aptAtm.stormIntensity * 45;
    score -= aptAtm.turbulenceLevel * 18;
    if (aptAtm.visibilityM < 2500) score -= 14;

    // Traffic congestion / occupancy penalty
    if (apt.status === 'congested') score -= 16;
    if (apt.occupiedByTrafficId !== null) score -= 24;

    if (score > bestScore) {
      bestScore = score;
      best = apt;
    }
  }

  return best;
}

function resetApproachFlagsForNewAssignment(world: FlightWorld): void {
  world.approach.atcApproachNotified = false;
  world.approach.atcClearedToLand = false;
  world.approach.atcOvershootNotified = false;
  world.approach.atcTouchdownNotified = false;
  for (const key of Object.keys(world.approach.triggeredRaCallouts) as Array<
    keyof typeof world.approach.triggeredRaCallouts
  >) {
    world.approach.triggeredRaCallouts[key] = false;
  }
  world.approach.glideslopeActive = false;
}

/**
 * Player interactive ATC Tower button handler (exclusive to Infinity Mode).
 * Toggles landing request ON (search & sequence arrival) or OFF (cancel arrival).
 */
export function toggleInfinityLandingRequest(world: FlightWorld): boolean {
  const inf = world.infinity;
  if (!inf || world.phase === 'complete') return false;

  const atc = inf.atc;

  // Cancel active landing request
  if (atc.requested) {
    atc.requested = false;
    atc.status = 'idle';
    atc.assignedAirport = null;
    atc.assignedAltitudeM = null;
    atc.assignedSpeedKt = null;
    atc.radarContactIssued = false;
    atc.approachClearedIssued = false;
    atc.continueIssued = false;
    atc.landingClearedIssued = false;
    atc.trafficSpeedIssued = false;
    atc.statusTag = 'ATC';
    bindAssignedAirportToTerrain(world, null);
    resetApproachFlagsForNewAssignment(world);
    if (world.phase === 'approach') {
      world.phase = 'en-route';
    }
    pushInfinityAtcRadio(
      world,
      'APPROACH_DESCENT',
      'Landing request cancelled | Own navigation',
      'Lunarica one two, landing request cancelled, resume own navigation.',
      'info',
      4.5,
      ['tower_landing_cancelled']
    );
    return false;
  }

  // Establish ATC communication & search for a suitable airport ahead
  atc.requested = true;
  atc.radarContactIssued = true;
  atc.approachClearedIssued = false;
  atc.continueIssued = false;
  atc.landingClearedIssued = false;
  atc.trafficSpeedIssued = false;
  atc.recheckTimer = 2.0;

  const chosen = selectSuitableInfinityAirport(world);
  if (chosen) {
    assignAirportToAtc(world, chosen, false);
  } else {
    atc.status = 'searching';
    atc.assignedAirport = null;
    atc.assignedAltitudeM = Math.round(clamp(world.aircraft.altitude, 220, 460));
    atc.statusTag = 'HOLD';
    bindAssignedAirportToTerrain(world, null);
    pushInfinityAtcRadio(
      world,
      'APPROACH_DESCENT',
      'Radar contact | Searching suitable field ahead',
      'Lunarica one two, radar contact. Maintain altitude, standby for suitable arrival airport.',
      'info',
      5.5,
      ['tower_searching_field']
    );
  }

  return true;
}

function assignAirportToAtc(
  world: FlightWorld,
  apt: InfinityAirport,
  isDiversion: boolean
): void {
  const inf = world.infinity;
  if (!inf) return;
  const atc = inf.atc;

  atc.assignedAirport = apt;
  atc.status = 'vectored';
  atc.assignedAltitudeM = Math.round(apt.elevation + 165);
  atc.assignedSpeedKt = 130;
  atc.approachClearedIssued = false;
  atc.continueIssued = false;
  atc.landingClearedIssued = false;
  atc.trafficSpeedIssued = false;
  atc.statusTag = apt.code;

  bindAssignedAirportToTerrain(world, apt);
  resetApproachFlagsForNewAssignment(world);

  const distKm = Math.max(0.1, (apt.worldStartX - (inf.originOffsetX + world.aircraft.x)) / 1000);
  const altRounded = Math.round(atc.assignedAltitudeM / 10) * 10;

  if (isDiversion) {
    pushInfinityAtcRadio(
      world,
      'APPROACH_DESCENT',
      `Divert ${apt.code} ${apt.name} | ${distKm.toFixed(1)}KM | ALT ${altRounded}M`,
      `Lunarica one two, diverting to ${apt.name.toLowerCase()}, descend and maintain ${altRounded} meters.`,
      'advisory',
      6.0,
      [
        'frag_divert_prefix',
        airportWordClip(apt.name),
        'frag_descend_maintain',
        ...numberWordClips(altRounded),
        'frag_meters_end',
      ]
    );
  } else {
    pushInfinityAtcRadio(
      world,
      'APPROACH_DESCENT',
      `Radar contact | ${apt.code} ${apt.name} (${distKm.toFixed(1)}KM) | ALT ${altRounded}M`,
      `Lunarica one two, radar contact. Descend and maintain ${altRounded} meters for ${apt.name.toLowerCase()}.`,
      'info',
      6.0,
      [
        'frag_assign_prefix',
        ...numberWordClips(altRounded),
        'frag_meters_for',
        airportWordClip(apt.name),
      ]
    );
  }
}

/**
 * Steps Infinity ATC arrival sequencing, runway occupancy checks, storm diversions, and go-arounds.
 */
export function stepInfinityAtc(world: FlightWorld, dt: number): void {
  const inf = world.infinity;
  if (!inf || world.phase === 'complete') return;

  const atc = inf.atc;
  const ac = world.aircraft;

  // Relay occasional emergency/priority traffic ATC callouts when radio is quiet
  if (
    inf.tcas.pendingAtcTrafficCall &&
    world.approach.activeAtcTimer <= 0.1
  ) {
    const call = inf.tcas.pendingAtcTrafficCall;
    pushInfinityAtcRadio(
      world,
      'APPROACH_DESCENT',
      call.text,
      call.spoken,
      'info',
      4.8,
      [...callsignWordClips(call.callsign), 'frag_priority_suffix']
    );
  }

  if (!atc.requested) {
    bindAssignedAirportToTerrain(world, null);
    atc.status = 'idle';
    atc.statusTag = 'ATC';
    return;
  }

  // Keep terrain arrival coordinates synchronized with floating-origin offset
  if (atc.assignedAirport) {
    bindAssignedAirportToTerrain(world, atc.assignedAirport);
  }

  const globalX = inf.originOffsetX + ac.x;

  // 1. Searching or recovering from Go-Around -> find next suitable airport ahead
  if (atc.status === 'searching' || atc.status === 'go-around') {
    atc.recheckTimer -= dt;
    if (atc.recheckTimer <= 0) {
      atc.recheckTimer = 2.0;
      const excludeId = atc.assignedAirport?.id ?? null;
      const nextApt = selectSuitableInfinityAirport(world, excludeId);
      if (nextApt) {
        assignAirportToAtc(world, nextApt, atc.status === 'go-around');
      }
    }
    return;
  }

  const apt = atc.assignedAirport;
  if (!apt) {
    atc.status = 'searching';
    atc.statusTag = 'HOLD';
    return;
  }

  const distToThresh = apt.worldStartX - globalX;
  const pastRunwayEnd = globalX > apt.worldEndX - 180;

  // 2. Check if assigned airport was closed by severe weather before landing
  if (apt.status === 'closed' && !ac.onGround && distToThresh > 350) {
    const altApt = selectSuitableInfinityAirport(world, apt.id);
    if (altApt) {
      assignAirportToAtc(world, altApt, true);
    } else {
      atc.status = 'searching';
      atc.assignedAirport = null;
      atc.statusTag = 'HOLD';
      bindAssignedAirportToTerrain(world, null);
      pushInfinityAtcRadio(
        world,
        'GO_AROUND',
        `${apt.code} weather closed | Standby alternate`,
        'Lunarica one two, runway closed due to severe weather, maintain altitude for alternate airport.',
        'advisory',
        5.5,
        ['tower_runway_closed_weather']
      );
    }
    return;
  }

  // 3. Missed approach / passed runway while airborne -> automatic Go-Around & re-sequence
  if (!ac.onGround && pastRunwayEnd && ac.y - apt.elevation > 12) {
    atc.status = 'go-around';
    atc.goAroundCount += 1;
    atc.recheckTimer = 2.5;
    atc.statusTag = 'GA';
    bindAssignedAirportToTerrain(world, null);
    if (world.phase === 'approach') {
      world.phase = 'en-route';
    }
    pushInfinityAtcRadio(
      world,
      'GO_AROUND',
      'Missed approach | Go around, re-sequencing',
      'Lunarica one two, runway passed, go around.',
      'advisory',
      5.2,
      ['tower_go_around']
    );
    return;
  }

  // 4. Traffic ahead on approach sequence -> instruct speed adjustment
  if (!atc.trafficSpeedIssued && !ac.onGround && distToThresh > 1600 && distToThresh < 4800) {
    const trafficAheadSameDir = inf.traffic.some(
      (t) =>
        t.direction === 1 &&
        t.x > ac.x + 350 &&
        t.x < ac.x + 2400 &&
        Math.abs(t.y - ac.y) < 95 &&
        t.vx < ac.vx - 5
    );
    if (trafficAheadSameDir) {
      atc.trafficSpeedIssued = true;
      atc.assignedSpeedKt = 115;
      pushInfinityAtcRadio(
        world,
        'APPROACH_DESCENT',
        'Traffic ahead | Reduce speed 115KT',
        'Lunarica one two, traffic ahead, adjust speed.',
        'advisory',
        4.8,
        ['tower_traffic_ahead']
      );
    }
  }

  // 4b. Busy airport landing refusal (rare authentic detail when runway/pattern is saturated by traffic)
  if (
    !ac.onGround &&
    !atc.landingClearedIssued &&
    atc.goAroundCount < 1 &&
    distToThresh > 650 &&
    distToThresh < 3200
  ) {
    const activeFieldTraffic = inf.traffic.filter(
      (t) =>
        t.assignedAirportId === apt.id &&
        (t.phase === 'approach' || t.phase === 'takeoff' || t.phase === 'emergency')
    ).length;
    const airportSaturated =
      apt.status === 'congested' &&
      (activeFieldTraffic >= 2 || (apt.occupiedByTrafficId !== null && distToThresh < 2200));
    if (airportSaturated) {
      const climbAlt = Math.round(clamp(Math.max(ac.altitude + 110, apt.elevation + 240), 260, 520) / 10) * 10;
      atc.status = 'go-around';
      atc.goAroundCount += 1;
      atc.assignedAltitudeM = climbAlt;
      atc.recheckTimer = 2.6;
      atc.statusTag = 'DIV';
      bindAssignedAirportToTerrain(world, null);
      resetApproachFlagsForNewAssignment(world);
      if (world.phase === 'approach') {
        world.phase = 'en-route';
      }
      pushInfinityAtcRadio(
        world,
        'GO_AROUND',
        `${apt.code} busy traffic | Unable landing, climb ${climbAlt}M`,
        `Lunarica one two, ${apt.name.toLowerCase()} saturated with departures and arrivals, unable landing clearance. Climb and maintain ${climbAlt} meters, diverting next open field.`,
        'advisory',
        6.2,
        [
          'frag_tower_prefix',
          airportWordClip(apt.name),
          'frag_saturated',
          ...numberWordClips(climbAlt),
          'frag_meters_diverting',
        ]
      );
      return;
    }
  }

  // 5. Cleared for approach inside 3.2 km
  if (!atc.approachClearedIssued && !ac.onGround && distToThresh <= 3200 && distToThresh > 1350) {
    atc.approachClearedIssued = true;
    atc.status = 'approach';
    atc.statusTag = 'APP';
    world.approach.atcApproachNotified = true;
    pushInfinityAtcRadio(
      world,
      'APPROACH_DESCENT',
      `Cleared for approach | ${apt.code} RWY 27`,
      'Lunarica one two, cleared for approach, runway two seven.',
      'info',
      5.2,
      ['tower_cleared_approach']
    );
  }

  // 6. Final landing clearance vs occupied-runway go-around
  if (!ac.onGround && distToThresh <= 1450 && distToThresh > 60) {
    const occupied = apt.occupiedByTrafficId !== null;
    if (occupied) {
      if (distToThresh <= 880) {
        // Runway still occupied on short final -> mandatory Go-Around!
        atc.status = 'go-around';
        atc.goAroundCount += 1;
        atc.recheckTimer = 2.2;
        atc.statusTag = 'GA';
        bindAssignedAirportToTerrain(world, null);
        if (world.phase === 'approach') {
          world.phase = 'en-route';
        }
        pushInfinityAtcRadio(
          world,
          'GO_AROUND',
          `${apt.code} runway occupied | Go around`,
          'Lunarica one two, runway occupied, go around.',
          'advisory',
          5.5,
          ['tower_runway_occupied']
        );
      } else if (!atc.continueIssued) {
        atc.continueIssued = true;
        atc.statusTag = 'CONT';
        pushInfinityAtcRadio(
          world,
          'APPROACH_DESCENT',
          `${apt.code} traffic on runway | Continue approach`,
          'Lunarica one two, continue approach, traffic vacating runway.',
          'advisory',
          4.8,
          ['tower_continue_approach']
        );
      }
    } else if (!atc.landingClearedIssued) {
      atc.landingClearedIssued = true;
      atc.approachClearedIssued = true;
      atc.status = 'cleared-to-land';
      atc.statusTag = 'CLR';
      world.approach.atcClearedToLand = true;
      pushInfinityAtcRadio(
        world,
        'CLEARED_TO_LAND',
        `Cleared to land | ${apt.code} RWY 27`,
        'Lunarica one two, runway two seven, cleared to land.',
        'cleared',
        6.0,
        ['tower_cleared_land']
      );
    }
  }
}
