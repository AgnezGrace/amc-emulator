export type FlightPhase =
  | 'ground-prep'
  | 'takeoff'
  | 'climb'
  | 'en-route'
  | 'approach'
  | 'landing'
  | 'complete';

export type FlightOutcome =
  | 'normal_landing'
  | 'emergency_landing'
  | 'catastrophic_crash';

export type PerformanceGrade = 'S' | 'A' | 'B' | 'C' | 'D' | 'E' | 'F';

export type SurfaceType = 'departure-runway' | 'arrival-runway' | 'terrain';

export type ContactPointId = 'mainGear' | 'noseGear' | 'tail' | 'belly' | 'nose';

export type Vec2 = {
  x: number;
  y: number;
};

export type ContactPointSpec = {
  id: ContactPointId;
  localX: number;
  localY: number;
  isGear: boolean;
  maxCompression: number;
  stiffness: number;
  damping: number;
};

export type ContactPointRuntime = {
  id: ContactPointId;
  worldX: number;
  worldY: number;
  groundY: number;
  penetration: number;
  inContact: boolean;
  compression: number;
  normalForce: number;
  surface: SurfaceType;
};

export type AircraftConfig = {
  name: string;
  emptyMass: number;          // kg
  passengerMass: number;      // kg per passenger
  maxFuelMass: number;        // kg
  wingArea: number;           // m^2
  wingSpan: number;           // m
  chordLength: number;        // m (mean aerodynamic chord)
  momentOfInertia: number;    // kg*m^2 (pitch Iyy)
  maxThrust: number;          // N
  maxFuelFlow: number;        // kg/s at 100% power
  spoolUpTime: number;        // s
  spoolDownTime: number;      // s
  zeroLiftAngle: number;      // rad
  liftSlope: number;          // 1/rad
  criticalAoaPos: number;     // rad
  criticalAoaNeg: number;     // rad
  stallTransitionWidth: number; // rad
  oswaldEfficiency: number;   // dimensionless
  parasiticDrag: number;      // Cd0 airframe
  gearDrag: number;           // Cd0 fixed landing gear
  elevatorAuthority: number;  // Cm_de
  pitchStability: number;     // Cm_alpha (negative = stable)
  pitchDamping: number;       // Cm_q (negative = damped)
  trimAoa: number;            // rad
  vRotate: number;            // m/s reference rotation speed
  vNeverExceed: number;       // m/s Vne overspeed threshold
  maxPosLoadFactor: number;   // G structural limit (+)
  maxNegLoadFactor: number;   // G structural limit (-)
  softTouchdownSpeed: number; // m/s ideal vertical touchdown speed
  hardTouchdownSpeed: number; // m/s damage onset vertical touchdown speed
  severeTouchdownSpeed: number; // m/s severe/gear-failure threshold
  catastrophicImpactSpeed: number; // m/s hull-loss threshold
  contactPoints: readonly ContactPointSpec[];
};

export type AircraftForcesSnapshot = {
  lift: Vec2;
  drag: Vec2;
  thrust: Vec2;
  gravity: Vec2;
  ground: Vec2;
  relativeAir: Vec2;
  liftCoeff: number;
  dragCoeff: number;
  flowSeparation: number;
  airDensity: number;
  wind: Vec2;
  predictedClearance: number;
  timeToTerrainImpact: number;
};

export type AircraftState = {
  // Kinematics (SI: m, m/s, m/s^2, rad, rad/s, rad/s^2)
  x: number;
  y: number;
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  theta: number;
  omega: number;
  angularAccel: number;

  // Mass & Propulsion
  mass: number;
  emptyMass: number;
  payloadMass: number;
  fuelMass: number;
  initialFuelMass: number;
  throttle: number;          // 0..1 commanded
  rpm: number;               // 0..1 actual engine spool
  engineRunning: boolean;

  // Control Surfaces, Trim, High-Lift & Brakes
  elevator: number;          // -1..+1
  pitchTrim: number;         // -1..+1 stabilizer trim (-1 nose down, +1 nose up)
  flaps: number;             // 0..1 actual hydraulic flap extension
  flapsTarget: 0 | 1 | 2 | 3; // 4-position detent (0, 1, 2, FULL)
  gearDeploy: number;        // 0..1 actual landing gear extension (1 = down & locked)
  gearCommand: boolean;      // true = gear DOWN, false = gear UP
  spoilers: number;          // 0..1 actual spoiler/speedbrake deployment
  spoilersTarget: 0 | 1 | 2; // 0 = RET, 1 = ARM (auto-deploy on touchdown), 2 = EXT
  reverseThrust: boolean;    // active thrust reversers on ground
  brakeInput: number;        // 0..1

  // Derived Aerodynamics & Flight State
  airspeed: number;          // m/s relative to air
  groundSpeed: number;       // m/s horizontal/total ground speed
  altitude: number;          // m MSL (y)
  agl: number;               // m above terrain directly below CoM
  verticalSpeed: number;     // m/s (vy)
  angleOfAttack: number;     // rad
  stalled: boolean;
  loadFactor: number;        // G normal to aircraft body (+1 = level 1G)
  longitudinalG: number;     // G along aircraft forward axis
  specificForceX: number;    // m/s^2 world non-gravitational accel X
  specificForceY: number;    // m/s^2 world non-gravitational accel Y

  // Integrity & Ground State
  structuralIntegrity: number; // 0..1
  engineCondition: number;     // 0..1
  landingGearCondition: number; // 0..1
  onGround: boolean;
  onRunway: boolean;
  surface: SurfaceType;
  crashed: boolean;
  contacts: ContactPointRuntime[];
  forces: AircraftForcesSnapshot;
};

export type ScenarioPreset = {
  id: string;
  name: string;
  mode?: 'standard' | 'infinity';
  seed: number;
  routeDistance: number;      // m between departure end and arrival start
  departureRunwayLength: number; // m
  arrivalRunwayLength: number;   // m
  arrivalElevation: number;   // m
  terrainMaxHeight: number;   // m
  passengerCount: number;
  initialFuelMass: number;    // kg
  baseWindX: number;          // m/s (+ tailwind, - headwind)
  baseWindY: number;          // m/s vertical wind bias
  turbulenceIntensity: number; // 0..1
  windShearStrength: number;  // m/s peak shear
};

export type TerrainSample = {
  height: number;
  slope: number; // dy/dx
  normalX: number;
  normalY: number;
  surface: SurfaceType;
};

export type WindSample = {
  wx: number;
  wy: number;
  turbulenceLevel: number; // 0..1 instantaneous turbulence magnitude
};

export type TerrainProfile = {
  seed: number;
  departureStart: number;
  departureEnd: number;
  departureElevation: number;
  arrivalStart: number;
  arrivalEnd: number;
  arrivalElevation: number;
  totalLength: number;
  sampleStep: number;
  heights: Float32Array;
  maxTerrainHeight: number;
  baseWindX: number;
  baseWindY: number;
  turbulenceIntensity: number;
  windShearStrength: number;
  windShearAltitude: number;
  gustPhases: readonly number[];
  /** Optional continuous chunk-backed terrain hooks active in Infinity Mode */
  infinityHeightSampler?: (localX: number) => number;
  infinitySurfaceSampler?: (localX: number) => SurfaceType;
  hasAssignedArrival?: boolean;
};

export type PassengerCondition =
  | 'calm'
  | 'uncomfortable'
  | 'anxious'
  | 'nauseous'
  | 'terrified'
  | 'injured'
  | 'deceased';

export type PassengerEntity = {
  id: number;
  seat: string;
  health: number;               // 0..100
  comfort: number;              // 0..100
  anxiety: number;              // 0..100
  nausea: number;               // 0..100
  motionSensitivity: number;    // 0.75..1.30
  stressTolerance: number;      // 0.75..1.30
  recoveryRate: number;         // 0.75..1.25
  cumulativeDiscomfort: number; // monotonic >= 0
  peakAnxiety: number;          // 0..100 monotonic
  injurySeverity: number;       // 0..100 monotonic (never decreases)
  condition: PassengerCondition;
};

export type CabinAudioState =
  | 'calm'
  | 'murmuring'
  | 'nervous'
  | 'gasps'
  | 'panic'
  | 'screaming'
  | 'silence';

export type PassengerSummary = {
  total: number;
  alive: number;
  injured: number;
  severelyInjured: number;
  deceased: number;
  averageComfort: number;
  minComfort: number;
  averageAnxiety: number;
  averageNausea: number;
  terrifiedRatio: number;
  panicEvents: number;
  cabinAudioState: CabinAudioState;
  gaspImpulse: number; // 0..1 transient spike for audio
};

export type WarningId =
  | 'PULL_UP'
  | 'STALL'
  | 'ENGINE_FAILURE'
  | 'TERRAIN'
  | 'SINK_RATE'
  | 'TOO_LOW_GEAR'
  | 'DONT_SINK'
  | 'OVERSPEED'
  | 'LOW_FUEL';

export type WarningDefinition = {
  id: WarningId;
  text: string;
  priority: number;
  repeatInterval: number; // s
  severity: 'critical' | 'caution';
};

export type WarningSystemState = {
  active: Record<WarningId, boolean>;
  cooldowns: Record<WarningId, number>;
  currentAudioWarning: WarningId | null;
  currentAudioTimer: number;
  triggeredCount: number;
  distinctTriggered: WarningId[];
  pendingAudioCue: WarningId | null;
};

export type AtcMessageId =
  | 'APPROACH_DESCENT'
  | 'CLEARED_TO_LAND'
  | 'RUNWAY_TOUCHDOWN'
  | 'LONG_LANDING'
  | 'GO_AROUND';

export type AtcMessage = {
  id: AtcMessageId;
  station: string;
  frequency: string;
  bannerText: string;
  spokenText: string;
  /**
   * Pre-recorded voice clip ids for this message, in playback order
   * (see atcVoiceClips.ts). Fixed phrases use one whole-phrase clip;
   * slotted templates stitch fragment + word clips. Absent when the
   * message has no spoken audio (or predates the clip system) — the audio
   * system then falls back to speechSynthesis with `spokenText`.
   */
  clipIds?: string[];
  severity: 'info' | 'cleared' | 'advisory';
  duration: number;
};

export type RadioAltimeterCalloutId =
  | '2500'
  | '1000'
  | '500'
  | '400'
  | '300'
  | '200'
  | '100'
  | '50'
  | '40'
  | '30'
  | '20'
  | '10'
  | 'RETARD';

export type ApproachGuidanceState = {
  atcApproachNotified: boolean;
  atcClearedToLand: boolean;
  atcTouchdownNotified: boolean;
  atcOvershootNotified: boolean;
  activeAtcMessage: AtcMessage | null;
  activeAtcTimer: number;
  atcTransmittingTimer: number;
  pendingAtcCue: AtcMessage | null;
  radioAltFeet: number;
  prevRadioAltFeet: number;
  raInitialized: boolean;
  triggeredRaCallouts: Record<RadioAltimeterCalloutId, boolean>;
  raCooldown: number;
  retardCooldown: number;
  activeRaCallout: RadioAltimeterCalloutId | null;
  activeRaTimer: number;
  pendingRaCue: RadioAltimeterCalloutId | null;
  glideslopeDeviationDeg: number;
  glideslopeActive: boolean;
};

export type FlightTelemetry = {
  duration: number;
  airborneDuration: number;
  takeoffCompleted: boolean;
  takeoffRollDuration: number;
  takeoffDistanceUsed: number;
  takeoffRunwayLength: number;
  rotationSpeed: number;
  rotationPitchPeak: number;
  takeoffTailStrikes: number;
  takeoffGroundDamage: number;
  takeoffAccelSmoothnessPenalty: number;
  initialClimbStabilityPenalty: number;
  takeoffDiscomfortIntegral: number;

  // Stability
  stallDuration: number;
  stallEvents: number;
  stallRecoveries: number;
  overspeedDuration: number;
  excessiveOscillationDuration: number;
  abruptControlEvents: number;
  unstableFlightDuration: number;
  dangerousTerrainDuration: number;
  pilotLoadPenaltyIntegral: number;
  environmentalTurbulenceExposure: number;

  // Passenger history (monotonic time-weighted)
  comfortWeightedSum: number;
  comfortWeightTotal: number;
  minComfortWeightedSum: number;
  anxietyExposureIntegral: number;
  nauseaExposureIntegral: number;
  extremeGExposureIntegral: number;
  maxLoadFactor: number;
  minLoadFactor: number;
  panicEvents: number;

  // Aircraft Management
  initialFuelMass: number;
  finalFuelMass: number;
  referenceFuelBurn: number;
  engineOveruseDuration: number;
  envelopeViolationDuration: number;
  engineFailedInFlight: boolean;
  emergencyHandledWell: boolean;

  // Landing
  approachSampleTime: number;
  approachInstabilityIntegral: number;
  touchdownCount: number;
  firstTouchdownVerticalSpeed: number; // m/s (positive magnitude)
  maxTouchdownVerticalSpeed: number;
  touchdownHorizontalSpeed: number;
  touchdownPitch: number;              // rad
  touchdownLoadFactor: number;
  touchdownOnArrivalRunway: boolean;
  bounceCount: number;
  brakingJerkIntegral: number;
  stoppingPositionRatio: number;       // 0..1 within arrival runway, -1 if outside
  touchdownDiscomfortSpike: number;
  landingTailStrikes: number;
  gearCollapsed: boolean;

  // Warnings & Outcome
  criticalWarningCount: number;
  distinctCriticalWarnings: WarningId[];
  failedDuringTakeoff: boolean;
};

export type EvaluationWeights = {
  takeoff: number;
  stability: number;
  comfort: number;
  management: number;
  landing: number;
};

export type CategoryScores = {
  takeoff: number;
  stability: number;
  comfort: number;
  management: number;
  landing: number;
};

export type AchievementId =
  | 'the-gentleman'
  | 'the-feather'
  | 'newtons-disciple'
  | 'against-all-odds'
  | 'never-again'
  | 'the-uninsurable'
  | 'the-loser'
  | 'not-quite-the-moon'
  | 'the-perfectionist';

export type AchievementDef = {
  id: AchievementId;
  title: string;
  description: string;
};

export type AutopilotVerticalMode =
  | 'ALT_HOLD'
  | 'VS'
  | 'FLCH'
  | 'PITCH_HOLD'
  | 'APP'
  | 'AUTOLAND'
  | 'TOGA';

export type AutopilotEligibility = {
  eligible: boolean;
  reason: string | null;
};

export type AutopilotState = {
  engaged: boolean;
  flightDirector: boolean;
  autoThrottle: boolean;
  verticalMode: AutopilotVerticalMode;
  targetAltitudeM: number;       // m MSL (50..1200)
  targetSpeedKt: number;         // knots IAS (85..215)
  targetVsMps: number;           // m/s (-10..+12)
  targetPitchDeg: number;        // degrees (-12..+16)
  glideslopeCaptured: boolean;
  flareActive: boolean;
  rolloutActive: boolean;
  fdPitchRad: number;            // Flight Director commanded pitch attitude
  statusText: string;            // Concise FMA readout (no dots)
  disconnectReason: string | null;
  pendingDisconnectCue: boolean;
  speedIntegral: number;
  pitchIntegral: number;
  lastCommandPitch: number;
  lastCommandThrottle: number;
};

export type MiltronMode =
  | 'OFF'
  | 'TAKEOFF'
  | 'CLIMB'
  | 'CRUISE'
  | 'DESCENT'
  | 'APPROACH'
  | 'FLARE'
  | 'ROLLOUT'
  | 'UPSET_RECOVERY'
  | 'GO_AROUND'
  | 'UNRECOVERABLE';

export type MiltronState = {
  enabled: boolean;
  mode: MiltronMode;
  recoverable: boolean;
  statusLabel: string;
  targetAltM: number;
  targetSpeedMps: number;
  targetPitchRad: number;
  speedIntegral: number;
  pitchIntegral: number;
  trimAccumulator: number;
  lastThrottle: number;
  lastPitch: number;
  lastBrake: number;
  recoveryTimer: number;
  unrecoverableAnnounced: boolean;
};

export type HudNoticeSeverity = 'info' | 'cleared' | 'caution' | 'critical';

export type HudNotice = {
  title: string;
  detail: string;
  severity: HudNoticeSeverity;
  timer: number;
  duration: number;
};

export type InfinityBiome =
  | 'ocean'
  | 'coastline'
  | 'grasslands'
  | 'forest'
  | 'mountains'
  | 'valley'
  | 'snow'
  | 'desert'
  | 'island'
  | 'settlement'
  | 'city'
  | 'airport';

export type InfinityTimePhase =
  | 'dawn'
  | 'sunrise'
  | 'morning'
  | 'midday'
  | 'afternoon'
  | 'golden-hour'
  | 'sunset'
  | 'twilight'
  | 'night';

export type InfinityClockState = {
  dayTimeSec: number;     // 0..1200 (20 real minutes = 24 in-game hours; 50s/hr)
  hourOfDay: number;      // 0..24 continuous
  dayCount: number;       // completed in-game days
  phase: InfinityTimePhase;
  sunElevation: number;   // -1..+1 (sin of solar altitude)
  moonElevation: number;  // -1..+1 (sin of lunar altitude)
  daylight: number;       // 0..1
  twilight: number;       // 0..1
  darkness: number;       // 0..1
};

export type InfinityAirport = {
  id: string;
  code: string;
  name: string;
  worldStartX: number;    // absolute global world coordinate (m)
  worldEndX: number;      // absolute global world coordinate (m)
  elevation: number;      // m MSL
  runwayLength: number;   // m
  biome: InfinityBiome;
  status: 'open' | 'congested' | 'closed';
  closedUntilSimTime: number;
  occupiedByTrafficId: number | null;
};

export type InfinityTerrainChunk = {
  chunkIndex: number;
  worldStartX: number;
  worldEndX: number;
  sampleStep: number;
  heights: Float32Array;
  biomes: InfinityBiome[];
  primaryBiome: InfinityBiome;
  airport: InfinityAirport | null;
};

export type WeatherConditionType =
  | 'clear'
  | 'light-clouds'
  | 'heavy-clouds'
  | 'fog'
  | 'rain'
  | 'snow'
  | 'turbulence'
  | 'headwind'
  | 'tailwind'
  | 'updraft'
  | 'downdraft'
  | 'mountain-wave'
  | 'wind-shear'
  | 'thunderstorm'
  | 'severe-convective';

export type InfinityMountainStyle = 'alpine' | 'volcanic' | 'mesa' | 'highland';

export type WeatherRegion = {
  id: number;
  type: WeatherConditionType;
  worldCenterX: number;   // global world X (m)
  radiusM: number;        // spatial half-width (m)
  baseAltM: number;       // lower altitude bound (m)
  topAltM: number;        // upper altitude bound (m)
  cloudBaseM?: number;    // atmospheric cloud deck bottom (m MSL; precipitation falls below this)
  cloudTopM?: number;     // atmospheric cloud deck top (m MSL; IMC poor visibility inside [cloudBaseM..cloudTopM])
  anvilTopM?: number;     // upper convective storm turbulence cap above cloudTopM (m MSL)
  driftMps: number;       // horizontal movement speed (m/s)
  intensity: number;      // 0..1 peak intensity
  ageSec: number;
  durationSec: number;
  windX: number;          // m/s wind anomaly
  windY: number;          // m/s vertical current anomaly
  turbulence: number;     // 0..1 turbulence energy
  shear: number;          // m/s shear amplitude
  pressureDeltaHpa: number; // -26..+14 hPa
  visibilityM: number;    // 320..20000 m
  precipRate: number;     // 0..1
  cloudCover: number;     // 0..1
};

export type InfinityAtmosphereSample = {
  wx: number;
  wy: number;
  turbulenceLevel: number;        // 0..1
  airDensityMultiplier: number;   // ~0.95..1.04 from pressure/temperature
  pressureHpa: number;            // ~985..1030 hPa
  visibilityM: number;            // m
  inCloudFactor: number;          // 0..1 when aircraft physically flies inside mid-level cloud deck
  precipType: 'none' | 'rain' | 'snow';
  precipIntensity: number;        // 0..1 (physical precipitation at aircraft altitude)
  cloudCover: number;             // 0..1
  stormIntensity: number;         // 0..1
  lightningFlash: number;         // 0..1 decaying visual flash
  dominantCondition: WeatherConditionType;
  biome: InfinityBiome;
};

export type ShootingStar = {
  x: number;       // normalized 0..1 viewport X
  y: number;       // normalized 0..0.55 viewport Y
  vx: number;      // normalized/s
  vy: number;      // normalized/s
  life: number;
  maxLife: number;
};

export type RarePhenomenonKind =
  | 'none'
  | 'aurora'
  | 'moon-halo'
  | 'rainbow'
  | 'sunbeams'
  | 'meteor-shower';

export type RarePhenomenonState = {
  activeKind: RarePhenomenonKind; // At most ONE rare phenomenon active at a time
  activeTimerSec: number;         // Remaining display time for active phenomenon
  cooldownSec: number;            // Calm interval before another rare phenomenon can begin
  auroraIntensity: number;        // 0..1 (deep polar night only)
  auroraHemisphere: 'borealis' | 'australis';
  meteorShowerActive: boolean;
  meteorShowerTimer: number;
  shootingStarCooldown: number;
  shootingStars: ShootingStar[];
  moonHaloIntensity: number;      // 0..1 (deep night + light cirrus)
  rainbowIntensity: number;       // 0..1 (sunlit rain)
  sunbeamsIntensity: number;      // 0..1 (low sun + broken clouds)
  distantLightningFlash: number;  // 0..1
  distantLightningWorldX: number;
  pendingThunderDelaySec: number; // >0 counting down to thunder sound
  pendingThunderIntensity: number;
  thunderTriggerCue: number;      // >0 consumed by audio bridge
};

export type InfinityPlanetProp = {
  planetX: number;                // fixed planetary coordinate in [0, circumferenceM)
  groundY: number;                // exact pre-baked surface elevation at planetX
  kind: 'pine' | 'palm' | 'cactus' | 'building' | 'house' | 'lighthouse';
  width: number;                  // world-normalized base scale
  height: number;                 // world-normalized height scale
  shade: number;                  // 0..1 deterministic variant
};

export type InfinityPlanetCloud = {
  planetX: number;                // fixed initial planetary longitude in [0, circumferenceM)
  altitudeFrac: number;           // 0.14..0.56 vertical sky band
  widthPx: number;
  heightPx: number;
  shapeIdx: number;
  layer: 0 | 1 | 2;               // 0 = high cirrus, 1 = far cumulus, 2 = near cumulus
  minCloudCover: number;          // smooth fade-in threshold (0..0.85)
};

export type InfinityLandmarkKind =
  | 'mount-fuji'
  | 'anak-krakatau'
  | 'matterhorn'
  | 'bromo-tengger'
  | 'kilimanjaro';

export type InfinityPlanetLandmark = {
  kind: InfinityLandmarkKind;
  name: string;
  planetX: number;                // fixed planetary longitude in [0, circumferenceM)
  heightPx: number;               // iconic silhouette height at horizon layer
  widthPx: number;                // iconic silhouette span at horizon layer
};

export type InfinityPlanetMap = {
  circumferenceM: number;         // total closed planetary circumference (180,000m)
  sampleStepM: number;            // exact uniform sampling pitch (20m)
  sampleCount: number;            // circumferenceM / sampleStepM
  heights: Float32Array;          // pre-baked surface elevations — flat green, exactly 0 m everywhere
  biomes: InfinityBiome[];        // pre-baked biomes per sample — grasslands, except airport aprons
  latitudes: Float32Array;        // pre-baked periodic latitude (-1..+1) per sample
  mountainStyles: InfinityMountainStyle[]; // neutral 'highland' for every sample (no mountains)
  ultraFarRidge: Float32Array;    // zero-filled (no distant peaks on the flat planet)
  farRidge: Float32Array;         // zero-filled (no secondary ranges on the flat planet)
  midRidge: Float32Array;         // zero-filled (no foreground foothills on the flat planet)
  airports: InfinityAirport[];    // all fixed planetary airports in [0, circumferenceM)
  props: InfinityPlanetProp[];    // empty on the flat planet — no trees, buildings or lighthouses
  clouds: InfinityPlanetCloud[];  // all fixed planetary cloud banks (monotonic drift, zero pop-in)
  landmarks: InfinityPlanetLandmark[]; // empty on the flat planet — mountain Easter Eggs removed
};

export type TrafficAircraftType =
  | 'aerion-200'
  | 'titan-c7'
  | 'vanta-x9'
  | 'albatross-p4'
  | 'seraph-g6'
  | 'noctis-b2';

export type TrafficAircraft = {
  id: number;
  callsign: string;
  botName?: string;               // Peer AI pilot identity (e.g., ASTRON, VELOX, ORION, SOLARIS)
  liveryPrimary?: string;         // Primary tail/stripe hex color (zero yellow)
  liveryAccent?: string;          // Secondary trim hex color
  formationGroupId?: number | null; // Shared ID when multiple AI bots fly balanced formation/trail
  aircraftType: TrafficAircraftType;
  direction: 1 | -1;              // +1 eastbound (same), -1 westbound (opposing)
  x: number;                      // local physics X (m)
  y: number;                      // altitude MSL (m)
  vx: number;                     // m/s
  vy: number;                     // m/s
  pitch: number;                  // rad
  targetAlt: number;              // m MSL
  targetSpeed: number;            // m/s magnitude
  phase: 'cruise' | 'climb' | 'descent' | 'approach' | 'takeoff' | 'emergency';
  assignedAirportId: string | null;
  isPriorityEmergency: boolean;
  announced: boolean;
};

export type TcasAdvisoryType =
  | 'NONE'
  | 'TRAFFIC'
  | 'CLIMB'
  | 'DESCEND'
  | 'MAINTAIN_VS'
  | 'MONITOR_VS'
  | 'ADJUST_SPEED'
  | 'CLEAR_OF_CONFLICT';

export type TrafficConflict = {
  trafficId: number;
  callsign: string;
  timeToCpa: number;          // s
  minHorizontalM: number;     // projected horizontal miss at CPA (m)
  minVerticalM: number;       // projected vertical miss at CPA (m)
  currentHorizontalM: number; // signed x_traffic - x_player (m)
  currentVerticalM: number;   // signed y_traffic - y_player (m)
  severity: 'TA' | 'RA';
};

export type TrafficAdvisoryState = {
  activeType: TcasAdvisoryType;
  bannerText: string;
  spokenText: string;
  recommendedVsMps: number | null;
  recommendedSpeedDeltaMps: number | null;
  conflict: TrafficConflict | null;
  hadActiveConflict: boolean;
  cooldownTimer: number;
  clearBannerTimer: number;
  pendingAudioPhrase: string | null;
  pendingAudioUrgency: 'ta' | 'ra' | 'clear' | null;
  pendingAtcTrafficCall: { callsign: string; text: string; spoken: string } | null;
};

export type InfinityAtcStatus =
  | 'idle'
  | 'searching'
  | 'vectored'
  | 'approach'
  | 'cleared-to-land'
  | 'go-around';

export type InfinityAtcState = {
  status: InfinityAtcStatus;
  requested: boolean;
  assignedAirport: InfinityAirport | null;
  assignedAltitudeM: number | null;
  assignedSpeedKt: number | null;
  radarContactIssued: boolean;
  approachClearedIssued: boolean;
  continueIssued: boolean;
  landingClearedIssued: boolean;
  trafficSpeedIssued: boolean;
  goAroundCount: number;
  recheckTimer: number;
  statusTag: string;
};

export type InfinitySessionStats = {
  flightDurationSec: number;
  distanceMeters: number;
  encounteredEvents: string[];
  resolvedTrafficConflicts: number;
  airportsPassed: number;
  rarePhenomenaSeen: string[];
  comfortSum: number;
  comfortSamples: number;
  peakAltitudeM: number;
  maxSpeedKt: number;
  passedAirportIds: string[];
};

export type InfinityState = {
  seed: number;
  originOffsetX: number;          // floating-origin offset (m); globalX = originOffsetX + localX
  planet: InfinityPlanetMap;      // pre-baked seamless spherical Earth map
  cloudDriftM: number;            // strictly monotonic integrated cloud wind drift (zero jitter!)
  smoothedCloudCover: number;     // smoothly low-pass filtered cloud cover for fade transitions
  clock: InfinityClockState;
  chunks: Map<number, InfinityTerrainChunk>;
  airports: Map<string, InfinityAirport>;
  weatherRegions: WeatherRegion[];
  atmosphere: InfinityAtmosphereSample;
  phenomena: RarePhenomenonState;
  traffic: TrafficAircraft[];
  tcas: TrafficAdvisoryState;
  atc: InfinityAtcState;
  stats: InfinitySessionStats;
  nextEntityId: number;
  nextWeatherEvalTimer: number;
  nextTrafficSpawnTimer: number;
  nextSystemEventTimer: number;
  lastLightningSimTime: number;
  midAirCollisionTriggered: boolean;
};

export type FlightEvaluationReport = {
  overallRating: number;       // 0..100 (2 decimal places)
  grade: PerformanceGrade;
  outcome: FlightOutcome;
  safetyFailed: boolean;
  miltronAssisted: boolean;
  infinitySandbox?: boolean;
  infinityStats?: InfinitySessionStats;
  categories: CategoryScores;
  passengersAlive: number;
  passengersTotal: number;
  passengersInjured: number;
  passengersDeceased: number;
  aircraftIntegrity: number;   // 0..100%
  remainingFuelPercent: number; // 0..100%
  flightDuration: number;      // s
  stallEvents: number;
  criticalWarnings: number;
  maxLoadFactor: number;
  touchdownVerticalSpeed: number; // m/s
  feedbackComment: string;
  newlyUnlockedAchievements: AchievementId[];
};

export type FlightSaveData = {
  version: 1;
  bestRating: number;          // 0..10000 (basis points for integer save precision)
  flightsCompleted: number;
  successfulLandings: number;
  selectedScenario: number;
  achievements: AchievementId[];
};

export type PhysicsStepEvents = {
  touchdownImpactSpeed: number;
  touchdownSurface: SurfaceType | null;
  tailStrike: boolean;
  bellyScrape: boolean;
  gearFailed: boolean;
  structuralCreak: number; // 0..1
  crashedNow: boolean;
  engineFailedNow: boolean;
};

export type FlightControlInputs = {
  pitchInput: number;            // -1 (nose down) .. +1 (nose up), continuous analog
  throttleDelta: number;         // -1..+1 incremental fallback when throttleTarget is omitted
  brake: boolean;                // wheel brake hold
  throttleTarget?: number;       // 0..1 direct analog thrust lever position
  pitchTrim?: number;            // -1..+1 direct stabilizer trim wheel position
  flapsTarget?: 0 | 1 | 2 | 3;   // 4-position flap lever detent
  gearCommand?: boolean;         // true = DOWN, false = UP
  spoilersTarget?: 0 | 1 | 2;    // 0 = RET, 1 = ARM (auto-deploy on touchdown), 2 = EXT
  reverseThrust?: boolean;       // thrust reverser engaged below IDLE on ground
  brakeAmount?: number;          // 0..1 proportional wheel braking override
};

export type DebugOverrides = {
  emptyMass?: number;
  maxThrust?: number;
  initialFuelMass?: number;
  baseWindX?: number;
  baseWindY?: number;
  turbulenceIntensity?: number;
  liftSlope?: number;
  parasiticDrag?: number;
  disableEngineFailure?: boolean;
  initialDayTimeSec?: number;
};

export type CameraState = {
  x: number;
  y: number;
  zoom: number; // pixels per meter
};

export type FlightWorld = {
  config: AircraftConfig;
  scenarioIndex: number;
  scenario: ScenarioPreset;
  terrain: TerrainProfile;
  aircraft: AircraftState;
  passengers: PassengerEntity[];
  passengerSummary: PassengerSummary;
  warnings: WarningSystemState;
  approach: ApproachGuidanceState;
  autopilot: AutopilotState;
  miltron: MiltronState;
  miltronAssisted: boolean;
  infinity: InfinityState | null;
  hudNotice: HudNotice | null;
  telemetry: FlightTelemetry;
  phase: FlightPhase;
  simTime: number;
  report: FlightEvaluationReport | null;
  reportSettleTimer: number;
  reportPage: 0 | 1;
  camera: CameraState;
  debugEnabled: boolean;
  saveData: FlightSaveData;
  // Internal tracking helpers
  lastNormalG: number;
  lastSpecFx: number;
  lastSpecFy: number;
  lastElevator: number;
  lastOmegaSign: number;
  oscillationTimer: number;
  passengerTickAccum: number;
  stoppedTimer: number;
  wasAirborne: boolean;
  wasStalled: boolean;
  lastAudioImpact: number;
  lastAudioImpactSurface: SurfaceType | null;
  lastAudioCreak: number;
  lastAudioTailStrike: boolean;
};
