import type {
  AchievementDef,
  AircraftConfig,
  EvaluationWeights,
  ScenarioPreset,
} from './types';

export const GRAVITY = 9.80665; // m/s^2 standard gravity
export const SEA_LEVEL_DENSITY = 1.225; // kg/m^3 ISA sea-level air density
export const PHYSICS_HZ = 120;
export const FIXED_DT = 1 / PHYSICS_HZ;
export const MAX_SUBSTEPS = 8;
export const PASSENGER_UPDATE_HZ = 10;
export const PASSENGER_DT = 1 / PASSENGER_UPDATE_HZ;

export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;
export const MPS_TO_KNOTS = 1.94384449;

/**
 * Centrally configurable evaluation weights (sum = 1.00).
 */
export const EVALUATION_WEIGHTS: Readonly<EvaluationWeights> = {
  takeoff: 0.15,
  stability: 0.25,
  comfort: 0.30,
  management: 0.10,
  landing: 0.20,
};

/**
 * LUNARICA L-12 Regional Twin Commuter — SI aerodynamic & structural specification.
 */
export const DEFAULT_AIRCRAFT_CONFIG: Readonly<AircraftConfig> = {
  name: 'LUNARICA L-12',
  emptyMass: 4200,
  passengerMass: 80,
  maxFuelMass: 320,
  wingArea: 32.0,
  wingSpan: 18.0,
  chordLength: 1.85,
  momentOfInertia: 28000,
  maxThrust: 21500,
  maxFuelFlow: 2.0,
  spoolUpTime: 1.15,
  spoolDownTime: 0.85,
  zeroLiftAngle: -2.5 * DEG_TO_RAD,
  liftSlope: 5.1,
  criticalAoaPos: 15.5 * DEG_TO_RAD,
  criticalAoaNeg: -13.0 * DEG_TO_RAD,
  stallTransitionWidth: 3.0 * DEG_TO_RAD,
  oswaldEfficiency: 0.80,
  parasiticDrag: 0.036,
  gearDrag: 0.016,
  elevatorAuthority: 0.28,
  pitchStability: -0.58,
  pitchDamping: -15.5,
  trimAoa: 3.1 * DEG_TO_RAD,
  vRotate: 45.0,
  vNeverExceed: 124.0,
  maxPosLoadFactor: 3.8,
  maxNegLoadFactor: -1.5,
  softTouchdownSpeed: 1.35,
  hardTouchdownSpeed: 3.4,
  severeTouchdownSpeed: 6.4,
  catastrophicImpactSpeed: 11.5,
  contactPoints: [
    {
      id: 'mainGear',
      localX: -0.65,
      localY: -2.15,
      isGear: true,
      maxCompression: 0.58,
      stiffness: 175000,
      damping: 32000,
    },
    {
      id: 'noseGear',
      localX: 4.55,
      localY: -2.15,
      isGear: true,
      maxCompression: 0.48,
      stiffness: 135000,
      damping: 26000,
    },
    {
      id: 'tail',
      localX: -7.8,
      localY: -0.65,
      isGear: false,
      maxCompression: 0.25,
      stiffness: 240000,
      damping: 36000,
    },
    {
      id: 'belly',
      localX: 0.2,
      localY: -1.12,
      isGear: false,
      maxCompression: 0.30,
      stiffness: 260000,
      damping: 42000,
    },
    {
      id: 'nose',
      localX: 6.8,
      localY: -0.55,
      isGear: false,
      maxCompression: 0.25,
      stiffness: 280000,
      damping: 44000,
    },
  ],
};

/**
 * Physically feasible scenarios progressing through meaningful physical challenges:
 * runway length, mass, fuel margin, wind, terrain elevation, and turbulence.
 */
export const INFINITY_SCENARIO_ID = 'infinity';
export const INFINITY_DAY_DURATION_SEC = 1200; // 20 real minutes = 24 in-game hours (50s / hour)
export const INFINITY_SECONDS_PER_HOUR = INFINITY_DAY_DURATION_SEC / 24;

export const SCENARIO_PRESETS: readonly ScenarioPreset[] = [
  {
    id: 'clear-skies',
    name: '01 CLEAR SKIES',
    mode: 'standard',
    seed: 104729,
    routeDistance: 5600,
    departureRunwayLength: 1020,
    arrivalRunwayLength: 1060,
    arrivalElevation: 0,
    terrainMaxHeight: 155,
    passengerCount: 12,
    initialFuelMass: 240,
    baseWindX: -2.0, // gentle headwind
    baseWindY: 0,
    turbulenceIntensity: 0.08,
    windShearStrength: 0.5,
  },
  {
    id: 'cross-ridge',
    name: '02 CROSS RIDGE',
    mode: 'standard',
    seed: 224737,
    routeDistance: 6400,
    departureRunwayLength: 940,
    arrivalRunwayLength: 960,
    arrivalElevation: 35,
    terrainMaxHeight: 270,
    passengerCount: 14,
    initialFuelMass: 230,
    baseWindX: -5.5,
    baseWindY: 0.35,
    turbulenceIntensity: 0.28,
    windShearStrength: 3.2,
  },
  {
    id: 'tailwind-valley',
    name: '03 TAILWIND VALLEY',
    mode: 'standard',
    seed: 350377,
    routeDistance: 6200,
    departureRunwayLength: 880,
    arrivalRunwayLength: 880,
    arrivalElevation: 20,
    terrainMaxHeight: 320,
    passengerCount: 14,
    initialFuelMass: 195,
    baseWindX: 5.5, // tailwind lengthens takeoff & landing rollout
    baseWindY: -0.25,
    turbulenceIntensity: 0.38,
    windShearStrength: 4.5,
  },
  {
    id: 'heavy-highland',
    name: '04 HEAVY HIGHLAND',
    mode: 'standard',
    seed: 479909,
    routeDistance: 6800,
    departureRunwayLength: 860,
    arrivalRunwayLength: 860,
    arrivalElevation: 95,
    terrainMaxHeight: 365,
    passengerCount: 18,
    initialFuelMass: 260,
    baseWindX: -7.5,
    baseWindY: 0.4,
    turbulenceIntensity: 0.48,
    windShearStrength: 5.5,
  },
  {
    id: 'procedural-route',
    name: '05 PROCEDURAL',
    mode: 'standard',
    seed: 611953,
    routeDistance: 6000,
    departureRunwayLength: 920,
    arrivalRunwayLength: 940,
    arrivalElevation: 45,
    terrainMaxHeight: 280,
    passengerCount: 14,
    initialFuelMass: 225,
    baseWindX: -3.5,
    baseWindY: 0.15,
    turbulenceIntensity: 0.32,
    windShearStrength: 3.5,
  },
  {
    id: INFINITY_SCENARIO_ID,
    name: '06 INFINITY',
    mode: 'infinity',
    seed: 884213,
    routeDistance: 0,
    departureRunwayLength: 1080,
    arrivalRunwayLength: 1080,
    arrivalElevation: 0,
    terrainMaxHeight: 360,
    passengerCount: 14,
    initialFuelMass: 220, // physically stable mid-range fuel mass (never exhausts in Infinity)
    baseWindX: -2.2,
    baseWindY: 0,
    turbulenceIntensity: 0.12,
    windShearStrength: 1.4,
  },
];

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  {
    id: 'the-gentleman',
    title: 'The Gentleman',
    description: 'Complete a successful flight with 100% passenger comfort.',
  },
  {
    id: 'the-feather',
    title: 'The Feather',
    description: 'Achieve a perfect landing evaluation.',
  },
  {
    id: 'newtons-disciple',
    title: "Newton's Disciple",
    description: 'Complete a flight without stall or envelope violations.',
  },
  {
    id: 'against-all-odds',
    title: 'Against All Odds',
    description: 'Survive an emergency landing after losing engine power.',
  },
  {
    id: 'never-again',
    title: 'Never Again',
    description: 'All passengers survive with extremely low comfort.',
  },
  {
    id: 'the-uninsurable',
    title: 'The Uninsurable',
    description: 'Survive a flight with 3+ distinct critical warnings.',
  },
  {
    id: 'the-loser',
    title: 'The Loser',
    description: 'Fail to complete the initial takeoff.',
  },
  {
    id: 'not-quite-the-moon',
    title: 'Not Quite the Moon',
    description: 'Complete your first successful flight.',
  },
  {
    id: 'the-perfectionist',
    title: 'The Perfectionist',
    description: 'Achieve an overall rating of 100%.',
  },
];

/**
 * Deterministic 32-bit PRNG (Mulberry32).
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a physically feasible procedural scenario from any integer seed.
 */
export function buildProceduralScenario(seed: number): ScenarioPreset {
  const rng = createSeededRng(seed);
  const routeDistance = Math.round(5200 + rng() * 2000);
  const departureRunwayLength = Math.round(860 + rng() * 220);
  const arrivalRunwayLength = Math.round(860 + rng() * 240);
  const arrivalElevation = Math.round(rng() * 90);
  const terrainMaxHeight = Math.round(140 + rng() * 220);
  const passengerCount = 10 + Math.floor(rng() * 8);
  const initialFuelMass = Math.round(205 + rng() * 75);
  const baseWindX = Number(((rng() - 0.55) * 14).toFixed(1));
  const baseWindY = Number(((rng() - 0.5) * 0.7).toFixed(2));
  const turbulenceIntensity = Number((0.12 + rng() * 0.4).toFixed(2));
  const windShearStrength = Number((1.0 + rng() * 4.5).toFixed(1));

  return {
    id: `procedural-${seed >>> 0}`,
    name: `05 PROCEDURAL #${(seed >>> 0) % 1000}`,
    seed: seed >>> 0,
    routeDistance,
    departureRunwayLength,
    arrivalRunwayLength,
    arrivalElevation,
    terrainMaxHeight,
    passengerCount,
    initialFuelMass,
    baseWindX,
    baseWindY,
    turbulenceIntensity,
    windShearStrength,
  };
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return value < min ? min : value > max ? max : value;
}

export function normalizeAngle(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
