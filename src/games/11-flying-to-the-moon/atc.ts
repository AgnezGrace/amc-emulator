import { MPS_TO_KNOTS, RAD_TO_DEG, clamp } from './config';
import { numberWordClips, windWordClips } from './atcVoiceClips';
import type {
  AircraftState,
  ApproachGuidanceState,
  AtcMessage,
  FlightPhase,
  RadioAltimeterCalloutId,
  TerrainProfile,
} from './types';

export const METERS_TO_FEET = 3.2808399;
const GEAR_CLEARANCE_METERS = 2.0; // Main gear rests ~2.0m below aircraft CoM
const IDEAL_GLIDESLOPE_DEG = 3.5;

const RA_THRESHOLDS: readonly {
  id: Exclude<RadioAltimeterCalloutId, 'RETARD'>;
  feet: number;
  rearmMarginFeet: number;
  highAltitudeGlobal?: boolean;
}[] = [
  { id: '2500', feet: 2500, rearmMarginFeet: 120, highAltitudeGlobal: true },
  { id: '1000', feet: 1000, rearmMarginFeet: 100, highAltitudeGlobal: true },
  { id: '500', feet: 500, rearmMarginFeet: 45 },
  { id: '400', feet: 400, rearmMarginFeet: 40 },
  { id: '300', feet: 300, rearmMarginFeet: 40 },
  { id: '200', feet: 200, rearmMarginFeet: 35 },
  { id: '100', feet: 100, rearmMarginFeet: 35 },
  { id: '50', feet: 50, rearmMarginFeet: 25 },
  { id: '40', feet: 40, rearmMarginFeet: 25 },
  { id: '30', feet: 30, rearmMarginFeet: 25 },
  { id: '20', feet: 20, rearmMarginFeet: 20 },
  { id: '10', feet: 10, rearmMarginFeet: 15 },
];

export const RA_CALLOUT_LABELS: Readonly<Record<RadioAltimeterCalloutId, string>> = {
  '2500': '2500 FT',
  '1000': '1000 FT',
  '500': '500 FT',
  '400': '400 FT',
  '300': '300 FT',
  '200': 'MINIMUMS',
  '100': '100 FT',
  '50': '50 FT',
  '40': '40 FT',
  '30': '30 FT',
  '20': '20 FT',
  '10': '10 FT',
  RETARD: 'RETARD',
};

function createEmptyRaRecord(): Record<RadioAltimeterCalloutId, boolean> {
  return {
    '2500': false,
    '1000': false,
    '500': false,
    '400': false,
    '300': false,
    '200': false,
    '100': false,
    '50': false,
    '40': false,
    '30': false,
    '20': false,
    '10': false,
    RETARD: false,
  };
}

export function createApproachGuidanceState(): ApproachGuidanceState {
  return {
    atcApproachNotified: false,
    atcClearedToLand: false,
    atcTouchdownNotified: false,
    atcOvershootNotified: false,
    activeAtcMessage: null,
    activeAtcTimer: 0,
    atcTransmittingTimer: 0,
    pendingAtcCue: null,
    radioAltFeet: 0,
    prevRadioAltFeet: 0,
    raInitialized: false,
    triggeredRaCallouts: createEmptyRaRecord(),
    raCooldown: 0,
    retardCooldown: 0,
    activeRaCallout: null,
    activeRaTimer: 0,
    pendingRaCue: null,
    glideslopeDeviationDeg: 0,
    glideslopeActive: false,
  };
}

function formatWindPhrase(baseWindX: number): { banner: string; spoken: string } {
  const windKt = Math.round(Math.abs(baseWindX) * MPS_TO_KNOTS);
  if (windKt < 2) {
    return { banner: 'WIND CALM', spoken: 'wind calm' };
  }
  if (baseWindX < 0) {
    return {
      banner: `WIND ${String(windKt).padStart(2, '0')}KT HD`,
      spoken: `headwind ${windKt} knots`,
    };
  }
  return {
    banner: `WIND ${String(windKt).padStart(2, '0')}KT TL`,
    spoken: `tailwind ${windKt} knots`,
  };
}

function issueAtcMessage(state: ApproachGuidanceState, msg: AtcMessage, emitAudio: boolean): void {
  state.activeAtcMessage = msg;
  state.activeAtcTimer = msg.duration;
  if (emitAudio) {
    state.atcTransmittingTimer = Math.min(3.4, msg.duration * 0.55);
    state.pendingAtcCue = msg;
  }
}

export type ApproachStepCues = {
  atcCue: AtcMessage | null;
  raCue: RadioAltimeterCalloutId | null;
};

/**
 * Deterministic ATC Tower communications, glideslope deviation calculator,
 * and GPWS Mode 6 Radio Altimeter landing callout system.
 */
export function updateApproachGuidance(
  state: ApproachGuidanceState,
  ac: AircraftState,
  terrain: TerrainProfile,
  phase: FlightPhase,
  takeoffCompleted: boolean,
  hasActiveCriticalWarning: boolean,
  dt: number
): ApproachStepCues {
  const prevLatchedAtc = state.pendingAtcCue;
  const prevLatchedRa = state.pendingRaCue;
  state.pendingAtcCue = null;
  state.pendingRaCue = null;

  if (state.activeAtcTimer > 0) {
    state.activeAtcTimer = Math.max(0, state.activeAtcTimer - dt);
    if (state.activeAtcTimer === 0) {
      state.activeAtcMessage = null;
    }
  }
  if (state.atcTransmittingTimer > 0) {
    state.atcTransmittingTimer = Math.max(0, state.atcTransmittingTimer - dt);
  }
  if (state.activeRaTimer > 0) {
    state.activeRaTimer = Math.max(0, state.activeRaTimer - dt);
    if (state.activeRaTimer === 0) {
      state.activeRaCallout = null;
    }
  }
  if (state.raCooldown > 0) {
    state.raCooldown = Math.max(0, state.raCooldown - dt);
  }
  if (state.retardCooldown > 0) {
    state.retardCooldown = Math.max(0, state.retardCooldown - dt);
  }

  if (ac.crashed || phase === 'complete') {
    state.glideslopeActive = false;
    state.atcTransmittingTimer = 0;
    state.pendingAtcCue = prevLatchedAtc;
    state.pendingRaCue = prevLatchedRa;
    return { atcCue: null, raCue: null };
  }

  const distToThreshold = terrain.arrivalStart - ac.x;
  const distToAimPoint = terrain.arrivalStart + 120 - ac.x;
  const heightAboveRunwayM = ac.y - terrain.arrivalElevation;

  // Radio altimeter measures wheel clearance above runway/terrain in feet
  const inArrivalZone = ac.x >= terrain.arrivalStart - 1600 && ac.x <= terrain.arrivalEnd + 160;
  const refHeightM = inArrivalZone ? Math.min(ac.agl, Math.max(0, heightAboveRunwayM)) : ac.agl;
  const currentRaFeet = Math.max(0, (refHeightM - GEAR_CLEARANCE_METERS) * METERS_TO_FEET);

  if (!state.raInitialized) {
    state.prevRadioAltFeet = currentRaFeet;
    state.radioAltFeet = currentRaFeet;
    state.raInitialized = true;
  } else {
    state.prevRadioAltFeet = state.radioAltFeet;
    state.radioAltFeet = currentRaFeet;
  }

  // Glideslope deviation relative to textbook 3.5-deg approach to aiming point (+120m past threshold)
  const hasArrival = terrain.hasAssignedArrival !== false;
  const glideslopeArmed =
    hasArrival &&
    takeoffCompleted &&
    !ac.onGround &&
    distToAimPoint > 25 &&
    distToThreshold <= 2600;
  state.glideslopeActive = glideslopeArmed;
  if (glideslopeArmed) {
    const actualAngleDeg = Math.atan2(Math.max(0, heightAboveRunwayM - GEAR_CLEARANCE_METERS), distToAimPoint) * RAD_TO_DEG;
    state.glideslopeDeviationDeg = clamp(actualAngleDeg - IDEAL_GLIDESLOPE_DEG, -3.5, 3.5);
  } else {
    state.glideslopeDeviationDeg = 0;
  }

  const finish = (): ApproachStepCues => {
    const emittedAtc = state.pendingAtcCue;
    const emittedRa = state.pendingRaCue;
    if (!state.pendingAtcCue && prevLatchedAtc) {
      state.pendingAtcCue = prevLatchedAtc;
    }
    if (!state.pendingRaCue && prevLatchedRa) {
      state.pendingRaCue = prevLatchedRa;
    }
    return { atcCue: emittedAtc, raCue: emittedRa };
  };

  if (!takeoffCompleted) {
    return finish();
  }

  // 1. Standard Scenario ATC Tower Notifications (in Infinity Mode, infinityAtc.ts owns VHF clearances)
  const standardAtcEnabled = !terrain.infinityHeightSampler;
  if (
    standardAtcEnabled &&
    !ac.onGround &&
    !state.atcApproachNotified &&
    distToThreshold <= 2400 &&
    distToThreshold > 1420
  ) {
    state.atcApproachNotified = true;
    const elevNote =
      terrain.arrivalElevation >= 15
        ? ` | ELEV ${Math.round(terrain.arrivalElevation)}M`
        : '';
    const spokenElev =
      terrain.arrivalElevation >= 15
        ? ` Field elevation ${Math.round(terrain.arrivalElevation)} meters.`
        : '';
    const elevRounded = Math.round(terrain.arrivalElevation);
    issueAtcMessage(
      state,
      {
        id: 'APPROACH_DESCENT',
        station: 'TWR',
        frequency: '118.7',
        bannerText: `Approach RWY 27 | Begin descent${elevNote}`,
        spokenText: `Lunarica one two, approach runway two seven, begin descent.${spokenElev}`,
        clipIds:
          terrain.arrivalElevation >= 15
            ? [
                'tower_approach_descent',
                'frag_field_elevation',
                ...numberWordClips(elevRounded),
                'word_meters',
              ]
            : ['tower_approach_descent'],
        severity: 'info',
        duration: 5.5,
      },
      !hasActiveCriticalWarning
    );
  }

  if (
    standardAtcEnabled &&
    !ac.onGround &&
    !state.atcClearedToLand &&
    distToThreshold <= 1380 &&
    distToThreshold > 40
  ) {
    state.atcClearedToLand = true;
    state.atcApproachNotified = true; // Skip earlier descent call if already inside final
    const wind = formatWindPhrase(terrain.baseWindX);
    issueAtcMessage(
      state,
      {
        id: 'CLEARED_TO_LAND',
        station: 'TWR',
        frequency: '118.7',
        bannerText: `Cleared to land RWY 27 | ${wind.banner}`,
        spokenText: `Lunarica one two, runway two seven, cleared to land, ${wind.spoken}.`,
        clipIds: ['frag_cleared_land_prefix', ...windWordClips(terrain.baseWindX)],
        severity: 'cleared',
        duration: 6.5,
      },
      !hasActiveCriticalWarning
    );
  }

  // Long landing / missed approach advisory if still airborne past 70% of arrival runway
  const arrivalLen = Math.max(1, terrain.arrivalEnd - terrain.arrivalStart);
  const pastSafeTouchdownZone = ac.x > terrain.arrivalStart + arrivalLen * 0.7;
  if (
    standardAtcEnabled &&
    !ac.onGround &&
    !state.atcOvershootNotified &&
    pastSafeTouchdownZone &&
    currentRaFeet > 25
  ) {
    state.atcOvershootNotified = true;
    const passedEnd = ac.x > terrain.arrivalEnd;
    issueAtcMessage(
      state,
      {
        id: passedEnd ? 'GO_AROUND' : 'LONG_LANDING',
        station: 'TWR',
        frequency: '118.7',
        bannerText: passedEnd
          ? 'Missed approach | Runway 27 passed'
          : 'Long landing | Runway end approaching',
        spokenText: passedEnd
          ? 'Lunarica one two, runway passed, go around.'
          : 'Lunarica one two, caution, runway end ahead.',
        clipIds: passedEnd ? ['tower_go_around'] : ['tower_long_landing'],
        severity: 'advisory',
        duration: 5.0,
      },
      !hasActiveCriticalWarning
    );
  }

  // Safe arrival runway touchdown rollout notification (visual guidance to brake cleanly)
  if (
    ac.onGround &&
    ac.surface === 'arrival-runway' &&
    !state.atcTouchdownNotified &&
    Math.abs(ac.vx) > 5.0
  ) {
    state.atcTouchdownNotified = true;
    issueAtcMessage(
      state,
      {
        id: 'RUNWAY_TOUCHDOWN',
        station: 'TWR',
        frequency: '118.7',
        bannerText: 'Touchdown RWY 27 | Hold brake to stop',
        spokenText: '',
        severity: 'cleared',
        duration: 4.5,
      },
      false
    );
  }

  // 2. GPWS Mode 6 Radio Altimeter Callouts (2500..10 ft + RETARD)
  const pastDeparture = !ac.onGround && ac.x > terrain.departureEnd + 300;
  const inApproachRaCorridor =
    !ac.onGround &&
    ((ac.x >= terrain.arrivalStart - 3400 && ac.x <= terrain.arrivalEnd + 120) ||
      (!ac.engineRunning && pastDeparture));

  if (!pastDeparture && !inApproachRaCorridor) {
    return finish();
  }

  // Re-arm thresholds if pilot executes a climb/go-around past the hysteresis margin
  for (const t of RA_THRESHOLDS) {
    if (state.triggeredRaCallouts[t.id] && currentRaFeet > t.feet + t.rearmMarginFeet) {
      state.triggeredRaCallouts[t.id] = false;
    }
  }

  if (ac.verticalSpeed >= -0.2) {
    return finish();
  }

  // Pick the lowest newly crossed eligible threshold this step (prevents stale higher numbers in rapid descent)
  if (state.raCooldown <= 0) {
    let crossed: Exclude<RadioAltimeterCalloutId, 'RETARD'> | null = null;
    for (let i = RA_THRESHOLDS.length - 1; i >= 0; i -= 1) {
      const t = RA_THRESHOLDS[i];
      const eligible = t.highAltitudeGlobal ? pastDeparture : inApproachRaCorridor;
      if (
        eligible &&
        !state.triggeredRaCallouts[t.id] &&
        state.prevRadioAltFeet > t.feet &&
        currentRaFeet <= t.feet
      ) {
        crossed = t.id;
        // Mark this and any skipped higher eligible thresholds triggered so they don't fire late
        for (let j = 0; j <= i; j += 1) {
          const tj = RA_THRESHOLDS[j];
          const jEligible = tj.highAltitudeGlobal ? pastDeparture : inApproachRaCorridor;
          if (jEligible && state.prevRadioAltFeet > tj.feet) {
            state.triggeredRaCallouts[tj.id] = true;
          }
        }
        break;
      }
    }

    if (crossed) {
      state.activeRaCallout = crossed;
      state.activeRaTimer = 1.25;
      state.raCooldown =
        crossed === '50' ||
        crossed === '40' ||
        crossed === '30' ||
        crossed === '20' ||
        crossed === '10'
          ? 0.34
          : 0.55;
      if (!hasActiveCriticalWarning) {
        state.pendingRaCue = crossed;
      }
      return finish();
    }
  }

  // Authentic Airbus-style "RETARD" reminder after "Twenty" (between 18..13ft or below 8ft) if thrust still above idle
  const overThresholdForFlare = ac.x >= terrain.arrivalStart - 160 && ac.x <= terrain.arrivalEnd;
  const inRetardWindow =
    (currentRaFeet <= 18 && currentRaFeet >= 13.0) ||
    (currentRaFeet <= 8.0 && currentRaFeet >= 2.5);
  if (
    overThresholdForFlare &&
    inRetardWindow &&
    ac.throttle > 0.16 &&
    state.retardCooldown <= 0 &&
    state.raCooldown <= 0
  ) {
    state.triggeredRaCallouts.RETARD = true;
    state.activeRaCallout = 'RETARD';
    state.activeRaTimer = 1.1;
    state.retardCooldown = 1.45;
    state.raCooldown = 0.32;
    if (!hasActiveCriticalWarning) {
      state.pendingRaCue = 'RETARD';
    }
  }

  return finish();
}
