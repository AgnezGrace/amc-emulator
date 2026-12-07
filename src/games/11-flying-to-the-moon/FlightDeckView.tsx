import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FC,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { observeCanvas } from '../../core/canvasSurface';
import { amcAudio } from '../../core/audioSynth';
import type { AmcDeckViewProps } from '../../types/amc';
import { SCENARIO_PRESETS, clamp } from './config';
import { FlightAudioSystem } from './audio';
import {
  AP_MANUAL_OVERRIDE_THRESHOLD,
  checkAutolandEligibility,
  checkAutopilotEngageEligibility,
  disconnectAutopilot,
  formatAutopilotStatus,
  setAutopilotVerticalMode,
  syncAutopilotTargetsFromAircraft,
  tryEngageAutopilot,
} from './autopilot';
import {
  createFixedFlightRunner,
  createFlightWorld,
  setMiltronEnabled,
} from './engine';
import { formatMiltronShortMode } from './miltron';
import { toggleInfinityLandingRequest } from './infinityAtc';
import { getInfinityAtcSlotRect, renderFlightCanvas } from './renderer';
import {
  createDefaultFlightSave,
  deserializeFlightSave,
  serializeFlightSave,
} from './save';
import type {
  AutopilotVerticalMode,
  FlightControlInputs,
  FlightPhase,
  FlightWorld,
  MiltronMode,
} from './types';
import './flightDeck.css';

type PedestalUiState = {
  phase: FlightPhase;
  reportPage: 0 | 1;
  scenarioIndex: number;
  isInfinity: boolean;
  infinityAtcRequested: boolean;
  infinityAtcTag: string;
  throttle: number;
  reverseThrust: boolean;
  pitchAxis: number;
  pitchDragging: boolean;
  thrustDragging: boolean;
  pitchTrim: number;
  flapsTarget: 0 | 1 | 2 | 3;
  gearCommand: boolean;
  gearDeploy: number;
  onGround: boolean;
  spoilersTarget: 0 | 1 | 2;
  spoilersDeployed: boolean;
  brakeActive: boolean;
  // Autopilot MCP snapshot
  apEngaged: boolean;
  apFd: boolean;
  apAutoThrottle: boolean;
  apMode: AutopilotVerticalMode;
  apTargetAltM: number;
  apTargetSpeedKt: number;
  apTargetVsMps: number;
  apTargetPitchDeg: number;
  apStatusText: string;
  apEligible: boolean;
  apInhibitReason: string | null;
  autolandEligible: boolean;
  autolandReason: string | null;
  // Miltron AI Pilot snapshot
  miltronEnabled: boolean;
  miltronMode: MiltronMode;
  miltronRecoverable: boolean;
  miltronStatusLabel: string;
};

type LiveFlightInputs = {
  pitchAxis: number;
  throttleTarget: number;
  reverseThrust: boolean;
  pitchTrim: number;
  flapsTarget: 0 | 1 | 2 | 3;
  gearCommand: boolean;
  spoilersTarget: 0 | 1 | 2;
  brake: boolean;
  keyPitchUp: boolean;
  keyPitchDown: boolean;
  keyThrUp: boolean;
  keyThrDown: boolean;
  keyTrimUp: boolean;
  keyTrimDown: boolean;
  keyBrake: boolean;
  keyReverse: boolean;
  keyPitchSmooth: number;
};

const AP_MODE_OPTIONS: readonly {
  mode: AutopilotVerticalMode;
  code: string;
  desc: string;
  span?: boolean;
}[] = [
  { mode: 'ALT_HOLD', code: 'ALT HOLD', desc: 'Hold target altitude' },
  { mode: 'VS', code: 'V/S', desc: 'Hold climb or sink rate' },
  { mode: 'FLCH', code: 'FLCH', desc: 'Level change by speed' },
  { mode: 'PITCH_HOLD', code: 'PITCH', desc: 'Hold nose attitude' },
  { mode: 'APP', code: 'APP ILS', desc: 'Capture 3 deg glideslope' },
  { mode: 'TOGA', code: 'TO / GA', desc: 'Full climb or go-around' },
  { mode: 'AUTOLAND', code: 'CAT III AUTOLAND', desc: 'ILS + Auto Flare + Rollout', span: true },
];

const isDevEnvironment = (): boolean => {
  try {
    return Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
  } catch {
    return false;
  }
};

function createInitialLiveInputs(): LiveFlightInputs {
  return {
    pitchAxis: 0,
    throttleTarget: 0,
    reverseThrust: false,
    pitchTrim: 0,
    flapsTarget: 0,
    gearCommand: true,
    spoilersTarget: 0,
    brake: false,
    keyPitchUp: false,
    keyPitchDown: false,
    keyThrUp: false,
    keyThrDown: false,
    keyTrimUp: false,
    keyTrimDown: false,
    keyBrake: false,
    keyReverse: false,
    keyPitchSmooth: 0,
  };
}

function applyPitchCurve(raw: number): number {
  const c = clamp(raw, -1, 1);
  if (Math.abs(c) < 0.04) return 0;
  const norm = (Math.abs(c) - 0.04) / 0.96;
  return Math.sign(c) * (0.42 * norm + 0.58 * norm * norm);
}

const FlightDeckView: FC<AmcDeckViewProps> = ({
  initialSavedState,
  bridgeRef,
  paused,
  mirrored,
  settingsOpen = false,
  onCloseSettings,
  onToggleMirror,
  renderModules,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const apDialogRef = useRef<HTMLDialogElement | null>(null);
  const settingsDialogRef = useRef<HTMLDialogElement | null>(null);
  const apTitleId = useId();
  const settingsTitleId = useId();

  const worldRef = useRef<FlightWorld | null>(null);
  const runnerRef = useRef(createFixedFlightRunner());
  const audioRef = useRef<FlightAudioSystem | null>(null);

  const [apModalOpen, setApModalOpen] = useState(false);
  const [muted, setMuted] = useState(() => amcAudio.isMuted());

  const effectivePaused = paused || apModalOpen || settingsOpen;
  const pausedRef = useRef(effectivePaused);
  pausedRef.current = effectivePaused;

  const inputsRef = useRef<LiveFlightInputs>(createInitialLiveInputs());
  const trimDragRef = useRef<{
    pointerId: number;
    lastY: number;
    lastTickStep: number;
    lastTapMs: number;
  }>({
    pointerId: -1,
    lastY: 0,
    lastTickStep: 0,
    lastTapMs: 0,
  });
  const thrustPointerRef = useRef<number>(-1);
  const thrustDetentRef = useRef<string>('idle');
  const pitchPointerRef = useRef<number>(-1);
  const brakePointerRef = useRef<number>(-1);

  if (!worldRef.current) {
    const parsedSave = initialSavedState
      ? (deserializeFlightSave(initialSavedState) ?? createDefaultFlightSave())
      : createDefaultFlightSave();
    worldRef.current = createFlightWorld({
      scenarioIndex: parsedSave.selectedScenario,
      savedData: parsedSave,
    });
  }

  const [ui, setUi] = useState<PedestalUiState>(() => {
    const w = worldRef.current!;
    const apCheck = checkAutopilotEngageEligibility(w);
    const landCheck = checkAutolandEligibility(w);
    return {
      phase: w.phase,
      reportPage: w.reportPage,
      scenarioIndex: w.scenarioIndex,
      isInfinity: Boolean(w.infinity),
      infinityAtcRequested: Boolean(w.infinity?.atc.requested),
      infinityAtcTag: w.infinity?.atc.statusTag ?? 'ATC',
      throttle: 0,
      reverseThrust: false,
      pitchAxis: 0,
      pitchDragging: false,
      thrustDragging: false,
      pitchTrim: 0,
      flapsTarget: 0,
      gearCommand: true,
      gearDeploy: 1,
      onGround: true,
      spoilersTarget: 0,
      spoilersDeployed: false,
      brakeActive: false,
      apEngaged: w.autopilot.engaged,
      apFd: w.autopilot.flightDirector,
      apAutoThrottle: w.autopilot.autoThrottle,
      apMode: w.autopilot.verticalMode,
      apTargetAltM: w.autopilot.targetAltitudeM,
      apTargetSpeedKt: w.autopilot.targetSpeedKt,
      apTargetVsMps: w.autopilot.targetVsMps,
      apTargetPitchDeg: w.autopilot.targetPitchDeg,
      apStatusText: w.autopilot.statusText,
      apEligible: apCheck.eligible,
      apInhibitReason: apCheck.reason,
      autolandEligible: landCheck.eligible,
      autolandReason: landCheck.reason,
      miltronEnabled: w.miltron.enabled,
      miltronMode: w.miltron.mode,
      miltronRecoverable: w.miltron.recoverable,
      miltronStatusLabel: w.miltron.statusLabel,
    };
  });

  const syncUiFromWorld = useCallback(() => {
    const w = worldRef.current;
    const inp = inputsRef.current;
    if (!w) return;

    const ac = w.aircraft;
    const ap = w.autopilot;
    const ml = w.miltron;
    const apCheck = checkAutopilotEngageEligibility(w);
    const landCheck = checkAutolandEligibility(w);
    const botOrApThrottle = ml.enabled || ap.autoThrottle || (ap.engaged && (ap.verticalMode === 'TOGA' || ap.verticalMode === 'AUTOLAND'));
    const botOrApPitch = ml.enabled || ap.engaged;

    // Mirror Miltron / Autopilot physical commands back into live inputs so handover is seamless
    if (ml.enabled) {
      inp.throttleTarget = ac.throttle;
      inp.pitchTrim = ac.pitchTrim;
      inp.flapsTarget = ac.flapsTarget;
      inp.gearCommand = ac.gearCommand;
      inp.spoilersTarget = ac.spoilersTarget;
    } else if (ap.engaged || ap.autoThrottle) {
      if (botOrApThrottle) inp.throttleTarget = ac.throttle;
      if (ap.engaged) inp.pitchTrim = ac.pitchTrim;
      if (ap.engaged && ap.verticalMode === 'AUTOLAND') {
        inp.flapsTarget = ac.flapsTarget;
        inp.gearCommand = ac.gearCommand;
        inp.spoilersTarget = ac.spoilersTarget;
      }
    }

    setUi((prev) => {
      const nextThrottle = Math.round((botOrApThrottle ? ac.throttle : inp.throttleTarget) * 100) / 100;
      const nextTrim = Math.round((botOrApPitch ? ac.pitchTrim : inp.pitchTrim) * 50) / 50;
      const nextPitchAxis = botOrApPitch
        ? Math.round(clamp(ac.elevator, -1, 1) * 50) / 50
        : prev.pitchDragging
          ? prev.pitchAxis
          : Math.round(inp.keyPitchSmooth * 50) / 50;
      const nextGearDeploy = Math.round(ac.gearDeploy * 20) / 20;
      const nextSpoilersDeployed = ac.spoilers > 0.2;
      const nextBrake = ml.enabled ? ac.brakeInput > 0.08 : inp.brake || inp.keyBrake || (ap.engaged && ap.rolloutActive && ac.brakeInput > 0.08);
      const nextRev = ac.reverseThrust || (!ml.enabled && (inp.reverseThrust || inp.keyReverse));
      const nextIsInfinity = Boolean(w.infinity);
      const nextAtcRequested = Boolean(w.infinity?.atc.requested);
      const nextAtcTag = w.infinity?.atc.statusTag ?? 'ATC';

      if (
        prev.phase === w.phase &&
        prev.reportPage === w.reportPage &&
        prev.scenarioIndex === w.scenarioIndex &&
        prev.isInfinity === nextIsInfinity &&
        prev.infinityAtcRequested === nextAtcRequested &&
        prev.infinityAtcTag === nextAtcTag &&
        prev.throttle === nextThrottle &&
        prev.reverseThrust === nextRev &&
        prev.pitchAxis === nextPitchAxis &&
        prev.pitchTrim === nextTrim &&
        prev.flapsTarget === ac.flapsTarget &&
        prev.gearCommand === ac.gearCommand &&
        prev.gearDeploy === nextGearDeploy &&
        prev.onGround === ac.onGround &&
        prev.spoilersTarget === ac.spoilersTarget &&
        prev.spoilersDeployed === nextSpoilersDeployed &&
        prev.brakeActive === nextBrake &&
        prev.apEngaged === ap.engaged &&
        prev.apFd === ap.flightDirector &&
        prev.apAutoThrottle === ap.autoThrottle &&
        prev.apMode === ap.verticalMode &&
        prev.apTargetAltM === ap.targetAltitudeM &&
        prev.apTargetSpeedKt === ap.targetSpeedKt &&
        prev.apTargetVsMps === ap.targetVsMps &&
        prev.apTargetPitchDeg === ap.targetPitchDeg &&
        prev.apStatusText === ap.statusText &&
        prev.apEligible === apCheck.eligible &&
        prev.apInhibitReason === apCheck.reason &&
        prev.autolandEligible === landCheck.eligible &&
        prev.autolandReason === landCheck.reason &&
        prev.miltronEnabled === ml.enabled &&
        prev.miltronMode === ml.mode &&
        prev.miltronRecoverable === ml.recoverable &&
        prev.miltronStatusLabel === ml.statusLabel
      ) {
        return prev;
      }

      return {
        ...prev,
        phase: w.phase,
        reportPage: w.reportPage,
        scenarioIndex: w.scenarioIndex,
        isInfinity: nextIsInfinity,
        infinityAtcRequested: nextAtcRequested,
        infinityAtcTag: nextAtcTag,
        throttle: nextThrottle,
        reverseThrust: nextRev,
        pitchAxis: nextPitchAxis,
        pitchTrim: nextTrim,
        flapsTarget: ac.flapsTarget,
        gearCommand: ac.gearCommand,
        gearDeploy: nextGearDeploy,
        onGround: ac.onGround,
        spoilersTarget: ac.spoilersTarget,
        spoilersDeployed: nextSpoilersDeployed,
        brakeActive: nextBrake,
        apEngaged: ap.engaged,
        apFd: ap.flightDirector,
        apAutoThrottle: ap.autoThrottle,
        apMode: ap.verticalMode,
        apTargetAltM: ap.targetAltitudeM,
        apTargetSpeedKt: ap.targetSpeedKt,
        apTargetVsMps: ap.targetVsMps,
        apTargetPitchDeg: ap.targetPitchDeg,
        apStatusText: ap.statusText,
        apEligible: apCheck.eligible,
        apInhibitReason: apCheck.reason,
        autolandEligible: landCheck.eligible,
        autolandReason: landCheck.reason,
        miltronEnabled: ml.enabled,
        miltronMode: ml.mode,
        miltronRecoverable: ml.recoverable,
        miltronStatusLabel: ml.statusLabel,
      };
    });
  }, []);

  const resetInputsToGround = useCallback(() => {
    inputsRef.current = createInitialLiveInputs();
    thrustPointerRef.current = -1;
    pitchPointerRef.current = -1;
    brakePointerRef.current = -1;
    trimDragRef.current.pointerId = -1;
    thrustDetentRef.current = 'idle';
  }, []);

  const startFreshFlight = useCallback(
    (scenarioIdx?: number, preserveMiltron?: boolean) => {
      const current = worldRef.current;
      if (!current) return;
      const nextIdx =
        scenarioIdx !== undefined
          ? ((scenarioIdx % SCENARIO_PRESETS.length) + SCENARIO_PRESETS.length) %
            SCENARIO_PRESETS.length
          : current.saveData.selectedScenario;
      current.saveData.selectedScenario = nextIdx;
      const preserveDebug = current.debugEnabled;
      const keepMiltron = preserveMiltron ?? current.miltron.enabled;
      worldRef.current = createFlightWorld({
        scenarioIndex: nextIdx,
        savedData: current.saveData,
        debugEnabled: preserveDebug,
        miltronEnabled: keepMiltron,
      });
      runnerRef.current.resetAccumulator();
      resetInputsToGround();
      setApModalOpen(false);
      syncUiFromWorld();
    },
    [resetInputsToGround, syncUiFromWorld]
  );

  // Sync native <dialog> for Auto Pilot MCP Modal
  useEffect(() => {
    const dialog = apDialogRef.current;
    if (!dialog) return;
    if (apModalOpen) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [apModalOpen]);

  // Sync native <dialog> for Flight Settings (Miltron) Modal
  useEffect(() => {
    const dialog = settingsDialogRef.current;
    if (!dialog) return;
    if (settingsOpen) {
      setMuted(amcAudio.isMuted());
      syncUiFromWorld();
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [settingsOpen, syncUiFromWorld]);

  // AMC Host Bridge registration
  useEffect(() => {
    bridgeRef.current = {
      serialize: () => {
        const w = worldRef.current;
        return serializeFlightSave(w ? w.saveData : createDefaultFlightSave());
      },
      deserialize: (raw) => {
        const parsed = deserializeFlightSave(raw);
        if (!parsed || !worldRef.current) return false;
        worldRef.current.saveData = parsed;
        if (worldRef.current.phase === 'ground-prep') {
          startFreshFlight(parsed.selectedScenario, false);
        }
        return true;
      },
      reset: () => startFreshFlight(undefined, false),
      getStatus: () => {
        const w = worldRef.current;
        if (!w) return { score: 0, state: 'playing' };
        const score = w.report
          ? Math.round(w.report.overallRating)
          : Math.round(w.saveData.bestRating / 100);
        return {
          score,
          state: pausedRef.current
            ? 'paused'
            : w.phase === 'complete' && w.reportSettleTimer <= 0
              ? 'gameover'
              : 'playing',
        };
      },
    };
  }, [bridgeRef, startFreshFlight]);

  // Suspend audio whenever paused or modal open
  useEffect(() => {
    if (effectivePaused) {
      runnerRef.current.resetAccumulator();
      audioRef.current?.suspend();
    } else {
      runnerRef.current.resetAccumulator();
      audioRef.current?.syncMasterVolume();
    }
  }, [effectivePaused]);

  // Main 120Hz simulation + Canvas 2D loop
  useEffect(() => {
    const audio = new FlightAudioSystem();
    audioRef.current = audio;

    let disposed = false;
    let hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    let rafId = 0;
    let lastNow = performance.now();
    let uiSyncAccum = 0;

    const surface = observeCanvas(canvasRef.current);

    const onVisibility = () => {
      hidden = document.visibilityState === 'hidden';
      runnerRef.current.resetAccumulator();
      if (hidden) {
        audio.suspend();
      } else if (!pausedRef.current) {
        audio.syncMasterVolume();
      }
    };

    const clearKeyboard = () => {
      const inp = inputsRef.current;
      inp.keyPitchUp = false;
      inp.keyPitchDown = false;
      inp.keyThrUp = false;
      inp.keyThrDown = false;
      inp.keyTrimUp = false;
      inp.keyTrimDown = false;
      inp.keyBrake = false;
      inp.keyReverse = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (disposed) return;
      const w = worldRef.current;
      if (!w) return;

      if (e.key === 'Escape') {
        if (apModalOpen) {
          e.preventDefault();
          setApModalOpen(false);
          return;
        }
        if (settingsOpen) {
          e.preventDefault();
          onCloseSettings?.();
          return;
        }
      }

      if (pausedRef.current) return;

      if (isDevEnvironment() && (e.key === '`' || e.key === 'F3') && !e.repeat) {
        w.debugEnabled = !w.debugEnabled;
        return;
      }

      audio.unlock();

      if (w.phase === 'complete') {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          w.reportPage = w.reportPage === 0 ? 1 : 0;
          syncUiFromWorld();
        } else if (w.reportPage === 1 && e.key === 'ArrowUp') {
          e.preventDefault();
          w.saveData.selectedScenario =
            (w.saveData.selectedScenario + SCENARIO_PRESETS.length - 1) % SCENARIO_PRESETS.length;
        } else if (w.reportPage === 1 && e.key === 'ArrowDown') {
          e.preventDefault();
          w.saveData.selectedScenario =
            (w.saveData.selectedScenario + 1) % SCENARIO_PRESETS.length;
        } else if (w.reportSettleTimer <= 0 && (e.key === ' ' || e.key === 'Enter')) {
          e.preventDefault();
          startFreshFlight();
        }
        return;
      }

      const inp = inputsRef.current;
      switch (e.key) {
        case 'p':
        case 'P':
          if (!e.repeat) {
            e.preventDefault();
            setApModalOpen((prev) => !prev);
          }
          break;
        case 'm':
        case 'M':
          if (!e.repeat) {
            e.preventDefault();
            setMiltronEnabled(w, !w.miltron.enabled);
            audio.playCockpitSwitch('detent');
            syncUiFromWorld();
          }
          break;
        case 't':
        case 'T':
          if (!e.repeat && w.infinity) {
            e.preventDefault();
            toggleInfinityLandingRequest(w);
            audio.playCockpitSwitch('detent');
            amcAudio.haptic(6);
            syncUiFromWorld();
          }
          break;
        case 'ArrowUp':
        case 'w':
        case 'W':
          e.preventDefault();
          inp.keyPitchUp = true;
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          e.preventDefault();
          inp.keyPitchDown = true;
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          e.preventDefault();
          inp.keyThrUp = true;
          break;
        case 'ArrowLeft':
        case 'a':
        case 'A':
          e.preventDefault();
          inp.keyThrDown = true;
          break;
        case 'e':
        case 'E':
        case ']':
          e.preventDefault();
          inp.keyTrimUp = true;
          break;
        case 'q':
        case 'Q':
        case '[':
          e.preventDefault();
          inp.keyTrimDown = true;
          break;
        case '0':
          if (!e.repeat) {
            inp.pitchTrim = 0;
            audio.playCockpitSwitch('trim');
            syncUiFromWorld();
          }
          break;
        case 'f':
        case 'F':
          if (!e.repeat && !w.miltron.enabled) {
            e.preventDefault();
            const delta = e.shiftKey ? -1 : 1;
            const next = clamp(inp.flapsTarget + delta, 0, 3) as 0 | 1 | 2 | 3;
            if (next !== inp.flapsTarget) {
              inp.flapsTarget = next;
              audio.playCockpitSwitch('detent');
              syncUiFromWorld();
            }
          }
          break;
        case 'g':
        case 'G':
          if (!e.repeat && !w.miltron.enabled) {
            e.preventDefault();
            if (!w.aircraft.onGround) {
              inp.gearCommand = !inp.gearCommand;
              audio.playCockpitSwitch('gear');
              syncUiFromWorld();
            }
          }
          break;
        case 'v':
        case 'V':
        case '/':
          if (!e.repeat && !w.miltron.enabled) {
            e.preventDefault();
            inp.spoilersTarget = ((inp.spoilersTarget + 1) % 3) as 0 | 1 | 2;
            audio.playCockpitSwitch('detent');
            syncUiFromWorld();
          }
          break;
        case 'r':
        case 'R':
          e.preventDefault();
          inp.keyReverse = true;
          break;
        case ' ':
        case 'b':
        case 'B':
          e.preventDefault();
          inp.keyBrake = true;
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const inp = inputsRef.current;
      switch (e.key) {
        case 'ArrowUp':
        case 'w':
        case 'W':
          inp.keyPitchUp = false;
          break;
        case 'ArrowDown':
        case 's':
        case 'S':
          inp.keyPitchDown = false;
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          inp.keyThrUp = false;
          break;
        case 'ArrowLeft':
        case 'a':
        case 'A':
          inp.keyThrDown = false;
          break;
        case 'e':
        case 'E':
        case ']':
          inp.keyTrimUp = false;
          break;
        case 'q':
        case 'Q':
        case '[':
          inp.keyTrimDown = false;
          break;
        case 'r':
        case 'R':
          inp.keyReverse = false;
          break;
        case ' ':
        case 'b':
        case 'B':
          inp.keyBrake = false;
          break;
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearKeyboard);

    const frame = (now: number) => {
      if (disposed) return;
      const dt = Math.min(Math.max((now - lastNow) / 1000, 0), 0.05);
      lastNow = now;

      const w = worldRef.current;
      const running = !pausedRef.current && !hidden;

      if (w) {
        if (running) {
          if (w.phase === 'complete') {
            w.reportSettleTimer = Math.max(0, w.reportSettleTimer - dt);
            audio.update(
              {
                aircraft: w.aircraft,
                cabinState: 'silence',
                gaspImpulse: 0,
                warningCue: null,
                atcCue: null,
                raCue: null,
                impactSpeed: 0,
                impactSurface: null,
                tailStrike: false,
                structuralCreak: 0,
                paused: true,
              },
              dt
            );
          } else {
            const inp = inputsRef.current;

            const keyPitchGoal = (inp.keyPitchUp ? 1 : 0) - (inp.keyPitchDown ? 1 : 0);
            const pitchAlpha = 1 - Math.exp(-(keyPitchGoal !== 0 ? 7.5 : 11.0) * dt);
            inp.keyPitchSmooth += (keyPitchGoal - inp.keyPitchSmooth) * pitchAlpha;
            if (Math.abs(inp.keyPitchSmooth) < 0.005) inp.keyPitchSmooth = 0;

            if (!w.miltron.enabled) {
              if (inp.keyThrUp || inp.keyThrDown) {
                if (w.autopilot.autoThrottle) {
                  w.autopilot.autoThrottle = false;
                  w.autopilot.statusText = formatAutopilotStatus(w.autopilot);
                }
                const delta = (inp.keyThrUp ? 1 : 0) - (inp.keyThrDown ? 1 : 0);
                inp.throttleTarget = clamp(inp.throttleTarget + delta * 0.55 * dt, 0, 1);
              }
              if (inp.keyTrimUp || inp.keyTrimDown) {
                if (w.autopilot.engaged) {
                  disconnectAutopilot(w, 'MANUAL TRIM OVERRIDE', 'caution');
                }
                const tDelta = (inp.keyTrimUp ? 1 : 0) - (inp.keyTrimDown ? 1 : 0);
                inp.pitchTrim = clamp(inp.pitchTrim + tDelta * 0.45 * dt, -1, 1);
              }
              if (
                w.autopilot.engaged &&
                Math.abs(inp.keyPitchSmooth) > AP_MANUAL_OVERRIDE_THRESHOLD
              ) {
                disconnectAutopilot(w, 'MANUAL STICK OVERRIDE', 'caution');
              }
            }

            if (w.aircraft.onGround) {
              inp.gearCommand = true;
            }

            const combinedPitch =
              pitchPointerRef.current !== -1
                ? applyPitchCurve(inp.pitchAxis)
                : applyPitchCurve(inp.keyPitchSmooth);

            const controlInputs: FlightControlInputs = {
              pitchInput: combinedPitch,
              throttleDelta: 0,
              throttleTarget: inp.throttleTarget,
              pitchTrim: inp.pitchTrim,
              flapsTarget: inp.flapsTarget,
              gearCommand: inp.gearCommand,
              spoilersTarget: inp.spoilersTarget,
              reverseThrust: inp.reverseThrust || inp.keyReverse,
              brake: inp.brake || inp.keyBrake,
            };

            runnerRef.current.step(w, dt, controlInputs);

            const impactSpeed = w.lastAudioImpact;
            const impactSurface = w.lastAudioImpactSurface;
            const structuralCreak = w.lastAudioCreak;
            const tailStrike = w.lastAudioTailStrike;
            const warningCue = w.warnings.pendingAudioCue;
            const atcCue = w.approach.pendingAtcCue;
            const raCue = w.approach.pendingRaCue;
            const apDisconnectCue = w.autopilot.pendingDisconnectCue;
            const rainIntensity =
              w.infinity && w.infinity.atmosphere.precipType === 'rain'
                ? w.infinity.atmosphere.precipIntensity
                : 0;
            const turbulenceLevel = w.infinity ? w.infinity.atmosphere.turbulenceLevel : 0;
            const thunderCue = w.infinity ? w.infinity.phenomena.thunderTriggerCue : 0;
            const tcasCue =
              w.infinity && w.infinity.tcas.pendingAudioPhrase && w.infinity.tcas.pendingAudioUrgency
                ? {
                    phrase: w.infinity.tcas.pendingAudioPhrase,
                    urgency: w.infinity.tcas.pendingAudioUrgency,
                  }
                : null;
            w.lastAudioImpact = 0;
            w.lastAudioImpactSurface = null;
            w.lastAudioCreak = 0;
            w.lastAudioTailStrike = false;
            w.warnings.pendingAudioCue = null;
            w.approach.pendingAtcCue = null;
            w.approach.pendingRaCue = null;
            w.autopilot.pendingDisconnectCue = false;
            if (w.infinity) {
              w.infinity.phenomena.thunderTriggerCue = 0;
              w.infinity.tcas.pendingAudioPhrase = null;
              w.infinity.tcas.pendingAudioUrgency = null;
            }

            audio.update(
              {
                aircraft: w.aircraft,
                cabinState: w.passengerSummary.cabinAudioState,
                gaspImpulse: w.passengerSummary.gaspImpulse,
                warningCue,
                atcCue,
                raCue,
                apDisconnectCue,
                rainIntensity,
                turbulenceLevel,
                thunderCue,
                tcasCue,
                impactSpeed,
                impactSurface,
                tailStrike,
                structuralCreak,
                paused: false,
              },
              dt
            );
            w.passengerSummary.gaspImpulse = 0;
          }

          uiSyncAccum += dt;
          if (uiSyncAccum >= 0.065) {
            uiSyncAccum = 0;
            syncUiFromWorld();
          }
        }

        const stateStr = pausedRef.current
          ? 'paused'
          : w.phase === 'complete' && w.reportSettleTimer <= 0
            ? 'gameover'
            : 'playing';
        if (document.body.dataset.gameState !== stateStr) {
          document.body.dataset.gameState = stateStr;
        }

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        surface?.draw((ctx, width, height) => renderFlightCanvas(ctx, w, width, height), dpr, running);
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      surface?.disconnect();
      audio.dispose();
      audioRef.current = null;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeyboard);
      delete document.body.dataset.gameState;
    };
  }, [apModalOpen, onCloseSettings, settingsOpen, startFreshFlight, syncUiFromWorld]);

  const handleToggleInfinityAtc = () => {
    if (effectivePaused) return;
    audioRef.current?.unlock();
    const w = worldRef.current;
    if (!w || !w.infinity || w.phase === 'complete') return;
    toggleInfinityLandingRequest(w);
    audioRef.current?.playCockpitSwitch('detent');
    amcAudio.haptic(6);
    syncUiFromWorld();
  };

  // Canvas tap handler
  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (effectivePaused) return;
    e.preventDefault();
    audioRef.current?.unlock();
    const w = worldRef.current;
    if (!w) return;
    if (w.phase === 'complete' && w.reportSettleTimer <= 0) {
      amcAudio.select();
      startFreshFlight();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;
    if (w.infinity) {
      const slot = getInfinityAtcSlotRect(rect.width, rect.height);
      if (
        localX >= slot.x - 4 &&
        localX <= slot.x + slot.w + 4 &&
        localY >= slot.y - 4 &&
        localY <= slot.y + slot.h + 4
      ) {
        toggleInfinityLandingRequest(w);
        audioRef.current?.playCockpitSwitch('detent');
        amcAudio.haptic(6);
        syncUiFromWorld();
        return;
      }
    }
    const ny = localY / Math.max(1, rect.height);
    if (w.phase === 'ground-prep' && ny < 0.36) {
      amcAudio.click();
      startFreshFlight(w.saveData.selectedScenario + 1);
    }
  };

  // --- Autopilot MCP Modal Handlers ---
  const openApModal = () => {
    if (paused || settingsOpen) return;
    audioRef.current?.unlock();
    amcAudio.click();
    syncUiFromWorld();
    setApModalOpen(true);
  };

  const toggleApMaster = () => {
    const w = worldRef.current;
    if (!w || w.miltron.enabled) return;
    if (w.autopilot.engaged) {
      disconnectAutopilot(w, 'PILOT DISENGAGED', 'caution');
      // Play immediately if simulation is paused inside modal (otherwise audio.update consumes pendingDisconnectCue)
      if (pausedRef.current) {
        w.autopilot.pendingDisconnectCue = false;
        audioRef.current?.playAutopilotDisconnect();
      }
      amcAudio.haptic(8);
    } else {
      const res = tryEngageAutopilot(w);
      if (res.eligible) {
        audioRef.current?.playCockpitSwitch('detent');
        amcAudio.haptic(6);
      } else {
        amcAudio.alert();
        amcAudio.haptic(4);
      }
    }
    syncUiFromWorld();
  };

  const toggleAutoThrottle = () => {
    const w = worldRef.current;
    if (!w || w.miltron.enabled) return;
    if (!w.autopilot.autoThrottle && !w.aircraft.engineRunning) {
      amcAudio.alert();
      syncUiFromWorld();
      return;
    }
    w.autopilot.autoThrottle = !w.autopilot.autoThrottle;
    w.autopilot.statusText = formatAutopilotStatus(w.autopilot);
    audioRef.current?.playCockpitSwitch('detent');
    amcAudio.haptic(5);
    syncUiFromWorld();
  };

  const toggleFlightDirector = () => {
    const w = worldRef.current;
    if (!w) return;
    w.autopilot.flightDirector = !w.autopilot.flightDirector;
    w.autopilot.statusText = formatAutopilotStatus(w.autopilot);
    audioRef.current?.playCockpitSwitch('detent');
    syncUiFromWorld();
  };

  const selectApMode = (mode: AutopilotVerticalMode) => {
    const w = worldRef.current;
    if (!w) return;
    if (w.miltron.enabled) {
      setMiltronEnabled(w, false);
    }
    const res = setAutopilotVerticalMode(w, mode, true);
    if (res.eligible) {
      audioRef.current?.playCockpitSwitch('detent');
      amcAudio.haptic(6);
    } else {
      amcAudio.alert();
      amcAudio.haptic(4);
    }
    syncUiFromWorld();
  };

  const adjustApTarget = (
    field: 'alt' | 'spd' | 'vs' | 'pitch',
    delta: number
  ) => {
    const w = worldRef.current;
    if (!w) return;
    const ap = w.autopilot;
    if (field === 'alt') {
      ap.targetAltitudeM = clamp(Math.round((ap.targetAltitudeM + delta) / 10) * 10, 50, 1200);
    } else if (field === 'spd') {
      ap.targetSpeedKt = clamp(Math.round((ap.targetSpeedKt + delta) / 5) * 5, 85, 215);
    } else if (field === 'vs') {
      ap.targetVsMps = clamp(Math.round((ap.targetVsMps + delta) * 2) / 2, -10, 12);
    } else {
      ap.targetPitchDeg = clamp(Math.round(ap.targetPitchDeg + delta), -12, 16);
    }
    ap.statusText = formatAutopilotStatus(ap);
    audioRef.current?.playCockpitSwitch('trim');
    syncUiFromWorld();
  };

  // --- Settings Modal Handlers (Miltron, Route, Mirror, Sound, Restart) ---
  const handleToggleMiltron = () => {
    const w = worldRef.current;
    if (!w) return;
    setMiltronEnabled(w, !w.miltron.enabled);
    audioRef.current?.playCockpitSwitch('detent');
    amcAudio.haptic(8);
    syncUiFromWorld();
  };

  const handleCycleScenario = () => {
    const w = worldRef.current;
    if (!w) return;
    amcAudio.click();
    startFreshFlight(w.saveData.selectedScenario + 1, w.miltron.enabled);
  };

  const handleToggleMute = () => {
    const nextMuted = !amcAudio.isMuted();
    amcAudio.setMuted(nextMuted);
    setMuted(nextMuted);
    audioRef.current?.syncMasterVolume();
    if (!nextMuted) amcAudio.click();
  };

  const handleRestartFromSettings = () => {
    amcAudio.select();
    startFreshFlight(undefined, worldRef.current?.miltron.enabled);
    onCloseSettings?.();
  };

  // --- 1. Thrust Quadrant Pointer Handlers ---
  const updateThrustFromPointer = (clientY: number, rect: DOMRect) => {
    const w = worldRef.current;
    if (w?.miltron.enabled) return;
    if (w?.autopilot.autoThrottle) {
      w.autopilot.autoThrottle = false;
      w.autopilot.statusText = formatAutopilotStatus(w.autopilot);
    }
    const topY = rect.top + rect.height * 0.20;
    const revLineY = rect.top + rect.height * 0.76;
    const onGround = w?.aircraft.onGround ?? true;

    if (clientY > revLineY + 4 && onGround) {
      inputsRef.current.throttleTarget = 0;
      inputsRef.current.reverseThrust = true;
      if (thrustDetentRef.current !== 'rev') {
        thrustDetentRef.current = 'rev';
        audioRef.current?.playCockpitSwitch('detent');
        amcAudio.haptic(8);
      }
      setUi((prev) => ({ ...prev, throttle: 0, reverseThrust: true, thrustDragging: true }));
      return;
    }

    inputsRef.current.reverseThrust = false;
    let norm = clamp((revLineY - clientY) / Math.max(24, revLineY - topY), 0, 1);

    let detent = 'free';
    if (norm >= 0.965) {
      norm = 1;
      detent = 'toga';
    } else if (Math.abs(norm - 0.78) < 0.032) {
      norm = 0.78;
      detent = 'clb';
    } else if (norm <= 0.035) {
      norm = 0;
      detent = 'idle';
    }

    if (detent !== 'free' && detent !== thrustDetentRef.current) {
      audioRef.current?.playCockpitSwitch('detent');
      amcAudio.haptic(5);
    }
    thrustDetentRef.current = detent;
    inputsRef.current.throttleTarget = norm;
    setUi((prev) => ({ ...prev, throttle: norm, reverseThrust: false, thrustDragging: true }));
  };

  const onThrustDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (effectivePaused || worldRef.current?.miltron.enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    audioRef.current?.unlock();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failure.
    }
    thrustPointerRef.current = e.pointerId;
    updateThrustFromPointer(e.clientY, e.currentTarget.getBoundingClientRect());
  };

  const onThrustMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (thrustPointerRef.current !== e.pointerId) return;
    e.preventDefault();
    updateThrustFromPointer(e.clientY, e.currentTarget.getBoundingClientRect());
  };

  const onThrustUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (thrustPointerRef.current !== e.pointerId) return;
    thrustPointerRef.current = -1;
    if (inputsRef.current.reverseThrust) {
      inputsRef.current.reverseThrust = false;
      thrustDetentRef.current = 'idle';
    }
    setUi((prev) => ({ ...prev, reverseThrust: false, thrustDragging: false }));
  };

  // --- 2. Pitch Sidestick Pointer Handlers ---
  const updatePitchFromPointer = (clientY: number, rect: DOMRect) => {
    const w = worldRef.current;
    if (w?.miltron.enabled) return;
    const pad = 20;
    const halfSpan = Math.max(22, rect.height * 0.5 - pad);
    const centerY = rect.top + rect.height * 0.5;
    const raw = clamp((centerY - clientY) / halfSpan, -1, 1);
    if (w?.autopilot.engaged && Math.abs(raw) > AP_MANUAL_OVERRIDE_THRESHOLD) {
      disconnectAutopilot(w, 'MANUAL STICK OVERRIDE', 'caution');
    }
    inputsRef.current.pitchAxis = raw;
    setUi((prev) => ({ ...prev, pitchAxis: raw, pitchDragging: true }));
  };

  const onPitchDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (effectivePaused || worldRef.current?.miltron.enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    audioRef.current?.unlock();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failure.
    }
    pitchPointerRef.current = e.pointerId;
    updatePitchFromPointer(e.clientY, e.currentTarget.getBoundingClientRect());
  };

  const onPitchMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pitchPointerRef.current !== e.pointerId) return;
    e.preventDefault();
    updatePitchFromPointer(e.clientY, e.currentTarget.getBoundingClientRect());
  };

  const onPitchUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (pitchPointerRef.current !== e.pointerId) return;
    pitchPointerRef.current = -1;
    inputsRef.current.pitchAxis = 0;
    setUi((prev) => ({ ...prev, pitchAxis: 0, pitchDragging: false }));
  };

  // --- 3. Stabilizer Trim Wheel Pointer Handlers ---
  const onTrimDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (effectivePaused || worldRef.current?.miltron.enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    audioRef.current?.unlock();
    if (worldRef.current?.autopilot.engaged) {
      disconnectAutopilot(worldRef.current, 'MANUAL TRIM OVERRIDE', 'caution');
    }
    const nowMs = performance.now();
    if (nowMs - trimDragRef.current.lastTapMs < 290) {
      inputsRef.current.pitchTrim = 0;
      audioRef.current?.playCockpitSwitch('detent');
      amcAudio.haptic(6);
      setUi((prev) => ({ ...prev, pitchTrim: 0 }));
      trimDragRef.current.lastTapMs = 0;
      return;
    }
    trimDragRef.current.lastTapMs = nowMs;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failure.
    }
    trimDragRef.current.pointerId = e.pointerId;
    trimDragRef.current.lastY = e.clientY;
    trimDragRef.current.lastTickStep = Math.round(inputsRef.current.pitchTrim * 10);
  };

  const onTrimMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (trimDragRef.current.pointerId !== e.pointerId) return;
    e.preventDefault();
    const dy = trimDragRef.current.lastY - e.clientY;
    trimDragRef.current.lastY = e.clientY;
    const nextTrim = clamp(inputsRef.current.pitchTrim + dy / 110, -1, 1);
    inputsRef.current.pitchTrim = nextTrim;
    const step = Math.round(nextTrim * 10);
    if (step !== trimDragRef.current.lastTickStep) {
      trimDragRef.current.lastTickStep = step;
      audioRef.current?.playCockpitSwitch('trim');
      amcAudio.haptic(3);
    }
    setUi((prev) => ({ ...prev, pitchTrim: nextTrim }));
  };

  const onTrimUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (trimDragRef.current.pointerId !== e.pointerId) return;
    trimDragRef.current.pointerId = -1;
  };

  // --- 4. Flaps / Gear / Spoilers / Brake Handlers ---
  const cycleFlaps = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (effectivePaused || worldRef.current?.miltron.enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    audioRef.current?.unlock();
    const next = ((inputsRef.current.flapsTarget + 1) % 4) as 0 | 1 | 2 | 3;
    inputsRef.current.flapsTarget = next;
    audioRef.current?.playCockpitSwitch('detent');
    amcAudio.haptic(6);
    setUi((prev) => ({ ...prev, flapsTarget: next }));
  };

  const toggleGear = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (effectivePaused || worldRef.current?.miltron.enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    audioRef.current?.unlock();
    const w = worldRef.current;
    if (w?.aircraft.onGround) {
      amcAudio.haptic(3);
      return;
    }
    const next = !inputsRef.current.gearCommand;
    inputsRef.current.gearCommand = next;
    audioRef.current?.playCockpitSwitch('gear');
    amcAudio.haptic(10);
    setUi((prev) => ({ ...prev, gearCommand: next }));
  };

  const cycleSpoilers = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (effectivePaused || worldRef.current?.miltron.enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    audioRef.current?.unlock();
    const next = ((inputsRef.current.spoilersTarget + 1) % 3) as 0 | 1 | 2;
    inputsRef.current.spoilersTarget = next;
    audioRef.current?.playCockpitSwitch('detent');
    amcAudio.haptic(6);
    setUi((prev) => ({ ...prev, spoilersTarget: next }));
  };

  const onBrakeDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (effectivePaused || worldRef.current?.miltron.enabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    audioRef.current?.unlock();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failure.
    }
    brakePointerRef.current = e.pointerId;
    inputsRef.current.brake = true;
    amcAudio.haptic(6);
    setUi((prev) => ({ ...prev, brakeActive: true }));
  };

  const onBrakeUp = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (brakePointerRef.current !== e.pointerId) return;
    brakePointerRef.current = -1;
    inputsRef.current.brake = false;
    setUi((prev) => ({ ...prev, brakeActive: false }));
  };

  // Visual coordinates (shared exact percentage frame: 20% TOGA, 76% IDLE, 88% REV)
  const THR_TOGA_PCT = 20;
  const THR_IDLE_PCT = 76;
  const THR_REV_PCT = 88;
  const thrustKnobTopPct = ui.reverseThrust
    ? THR_REV_PCT
    : THR_TOGA_PCT + (1 - ui.throttle) * (THR_IDLE_PCT - THR_TOGA_PCT);
  const thrustFillTopPct = ui.reverseThrust ? THR_IDLE_PCT : thrustKnobTopPct;
  const thrustFillHeightPct = ui.reverseThrust
    ? Math.max(0, THR_REV_PCT - THR_IDLE_PCT)
    : Math.max(0, THR_IDLE_PCT - thrustKnobTopPct);
  const pitchKnobTopPct = 52 - ui.pitchAxis * 32;
  const trimMarkerTopPct = 52 - ui.pitchTrim * 35;
  const trimRibOffsetPx = ui.pitchTrim * 24;

  const gearInTransit = ui.gearDeploy > 0.06 && ui.gearDeploy < 0.94;
  const gearDownLocked = ui.gearDeploy >= 0.94;
  const mcpState = ui.miltronEnabled
    ? ui.miltronRecoverable
      ? 'miltron'
      : 'alert'
    : ui.apEngaged || ui.apAutoThrottle
      ? 'engaged'
      : 'idle';

  const currentScenario = SCENARIO_PRESETS[ui.scenarioIndex] ?? SCENARIO_PRESETS[0];

  const controlsNode =
    ui.phase === 'complete' ? (
      <div className="flt-deck-wrap">
        <div className="flt-report-deck" data-mirrored={mirrored ? 'true' : 'false'}>
          <div className="flt-report-group">
            <button
              type="button"
              className="flt-report-btn"
              aria-label="Toggle report page"
              onClick={() => {
                if (!worldRef.current) return;
                worldRef.current.reportPage = worldRef.current.reportPage === 0 ? 1 : 0;
                amcAudio.click();
                syncUiFromWorld();
              }}
            >
              <span>{ui.reportPage === 0 ? 'LOG' : 'RPT'}</span>
            </button>
            {ui.reportPage === 1 && (
              <button
                type="button"
                className="flt-report-btn"
                aria-label="Next route"
                onClick={() => {
                  if (!worldRef.current) return;
                  worldRef.current.saveData.selectedScenario =
                    (worldRef.current.saveData.selectedScenario + 1) % SCENARIO_PRESETS.length;
                  amcAudio.click();
                  syncUiFromWorld();
                }}
              >
                <span>RTE</span>
              </button>
            )}
          </div>

          <button
            type="button"
            className="flt-report-primary"
            aria-label="Fly again"
            onClick={() => {
              const w = worldRef.current;
              if (!w || w.reportSettleTimer > 0) return;
              amcAudio.select();
              startFreshFlight();
            }}
          >
            <span>FLY AGAIN</span>
          </button>
        </div>
      </div>
    ) : (
      <div className="flt-deck-wrap" data-testid="flight-pedestal-deck">
        {/* Glare-Shield MCP Auto Pilot Bar (integrated directly on deck) */}
        <div className="flt-mcp-bar">
          <button
            type="button"
            className="flt-ap-trigger"
            data-state={mcpState}
            data-testid="flight-ap-button"
            aria-label="Open Auto Pilot control modal"
            onClick={openApModal}
          >
            <span className="flt-ap-badge">
              {ui.miltronEnabled ? 'MILTRON' : 'AUTO PILOT'}
            </span>
            <span className="flt-ap-status">
              {ui.miltronEnabled ? formatMiltronShortMode(ui.miltronMode) : ui.apStatusText}
            </span>
          </button>

          <button
            type="button"
            className="flt-ap-quick"
            data-testid="flight-ap-quick-toggle"
            data-active={
              ui.miltronEnabled
                ? 'miltron'
                : ui.apEngaged
                  ? 'true'
                  : 'false'
            }
            aria-label={
              ui.miltronEnabled
                ? 'Disable Miltron AI Pilot'
                : ui.apEngaged
                  ? 'Disengage Auto Pilot'
                  : 'Engage Auto Pilot'
            }
            onClick={() => {
              if (effectivePaused) return;
              audioRef.current?.unlock();
              if (ui.miltronEnabled) {
                handleToggleMiltron();
              } else {
                toggleApMaster();
              }
            }}
          >
            {ui.miltronEnabled ? 'BOT ON' : ui.apEngaged ? 'AP ON' : 'AP OFF'}
          </button>
        </div>

        {/* 5-Column Machined Flight Pedestal */}
        <div
          className="flt-deck"
          data-mirrored={mirrored ? 'true' : 'false'}
          data-bot={ui.miltronEnabled ? 'true' : 'false'}
        >
          {/* 1. Analog Thrust Lever Quadrant */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Thrust lever"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(ui.throttle * 100)}
            data-testid="flight-thrust-lever"
            onPointerDown={onThrustDown}
            onPointerMove={onThrustMove}
            onPointerUp={onThrustUp}
            onPointerCancel={onThrustUp}
            onLostPointerCapture={onThrustUp}
            className="flt-well"
          >
            <span className="flt-legend flt-legend-top" aria-hidden="true">THR</span>
            <div className="flt-rev-zone" aria-hidden="true" />
            <span className="flt-legend flt-legend-rev" aria-hidden="true">REV</span>
            <span className="flt-tick" data-major="true" style={{ top: '20%' }} />
            <span className="flt-tick" data-accent="true" style={{ top: '32.3%' }} />
            <span className="flt-tick" style={{ top: '48%' }} />
            <span className="flt-tick" style={{ top: '62%' }} />
            <span className="flt-tick" data-major="true" style={{ top: '76%' }} />

            <div className="flt-slot" aria-hidden="true" />
            {thrustFillHeightPct > 0.2 && (
              <div
                className="flt-slot-fill"
                data-reverse={ui.reverseThrust ? 'true' : 'false'}
                aria-hidden="true"
                style={{
                  top: `${thrustFillTopPct}%`,
                  height: `${thrustFillHeightPct}%`,
                }}
              />
            )}

            <div
              className="flt-thrust-knob"
              data-active={ui.thrustDragging || ui.throttle > 0.02 ? 'true' : 'false'}
              data-reverse={ui.reverseThrust ? 'true' : 'false'}
              style={{ top: `${thrustKnobTopPct}%` }}
            >
              <span className="flt-grip-line" />
              <span className="flt-grip-line" />
            </div>
          </div>

          {/* 2. Flaps & Landing Gear (Rectangular segment bars — ZERO dots!) */}
          <div className="flt-stack">
            <button
              type="button"
              aria-label={`Flaps position ${ui.flapsTarget} of 3`}
              data-testid="flight-flaps-lever"
              data-tone={ui.flapsTarget > 0 ? 'accent' : 'neutral'}
              onPointerDown={cycleFlaps}
              className="flt-tile"
            >
              <svg viewBox="0 0 36 18" fill="none" className="w-7 h-4 pointer-events-none" aria-hidden="true">
                <path d="M4 9 C10 5, 19 5.5, 24 8.5 L6 10.5 Z" fill="currentColor" opacity="0.88" />
                <g transform={`translate(23 8.5) rotate(${ui.flapsTarget * 15})`}>
                  <path
                    d="M0 -0.5 L9.5 1.2 L8.5 3.6 L-0.5 2 Z"
                    fill={ui.flapsTarget > 0 ? '#2563EB' : 'currentColor'}
                  />
                </g>
              </svg>
              <span className="flt-tile-label" aria-hidden="true">
                {ui.flapsTarget === 0 ? 'FLAP 0' : ui.flapsTarget === 3 ? 'FLAP F' : `FLAP ${ui.flapsTarget}`}
              </span>
              <div className="flt-segs" aria-hidden="true">
                {[1, 2, 3].map((step) => (
                  <span
                    key={step}
                    className="flt-seg"
                    data-on={ui.flapsTarget >= step ? 'accent' : undefined}
                  />
                ))}
              </div>
            </button>

            <button
              type="button"
              aria-label={ui.gearCommand ? 'Landing gear down' : 'Landing gear up'}
              data-testid="flight-gear-lever"
              data-tone={gearInTransit ? 'caution' : gearDownLocked ? 'cleared' : 'neutral'}
              onPointerDown={toggleGear}
              className="flt-tile"
            >
              <svg viewBox="0 0 28 20" fill="none" className="w-5 h-4 pointer-events-none" aria-hidden="true">
                <path
                  d="M14 2 V7"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  opacity={ui.gearCommand ? 0.9 : 0.35}
                />
                <rect x="8" y="8" width="12" height="10" rx="4" stroke="currentColor" strokeWidth="2.2" />
              </svg>
              <span className="flt-tile-label" aria-hidden="true">
                {gearInTransit ? 'GEAR TR' : gearDownLocked ? 'GEAR DN' : 'GEAR UP'}
              </span>
              <div className="flt-segs" aria-hidden="true">
                {[0, 1, 2].map((idx) => (
                  <span
                    key={idx}
                    className="flt-seg"
                    data-on={gearInTransit ? 'cyan' : gearDownLocked ? 'green' : undefined}
                  />
                ))}
              </div>
            </button>
          </div>

          {/* 3. Spoilers & Hydraulic Wheel Brake (Rectangular segment bars, ZERO dots) */}
          <div className="flt-stack">
            <button
              type="button"
              aria-label={
                ui.spoilersTarget === 0
                  ? 'Spoilers retracted'
                  : ui.spoilersTarget === 1
                    ? 'Spoilers armed'
                    : 'Spoilers extended'
              }
              data-testid="flight-spoilers-lever"
              data-tone={
                ui.spoilersTarget === 2 || ui.spoilersDeployed
                  ? 'caution'
                  : ui.spoilersTarget === 1
                    ? 'cleared'
                    : 'neutral'
              }
              onPointerDown={cycleSpoilers}
              className="flt-tile"
            >
              <svg viewBox="0 0 36 18" fill="none" className="w-7 h-4 pointer-events-none" aria-hidden="true">
                <path d="M4 13 C12 9.5, 23 10, 32 13 L6 14.5 Z" fill="currentColor" opacity="0.85" />
                <g
                  transform={`translate(19 10.5) rotate(${
                    ui.spoilersTarget === 2 || ui.spoilersDeployed ? -44 : ui.spoilersTarget === 1 ? -14 : 0
                  })`}
                >
                  <path
                    d="M0 0 L-9.5 -0.8"
                    stroke={
                      ui.spoilersTarget === 2 || ui.spoilersDeployed
                        ? '#0284C7'
                        : ui.spoilersTarget === 1
                          ? '#059669'
                          : 'currentColor'
                    }
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                </g>
              </svg>
              <span className="flt-tile-label" aria-hidden="true">
                {ui.spoilersTarget === 2 || ui.spoilersDeployed
                  ? 'SPLR EXT'
                  : ui.spoilersTarget === 1
                    ? 'SPLR ARM'
                    : 'SPLR RET'}
              </span>
              <div className="flt-segs" aria-hidden="true">
                <span
                  className="flt-seg"
                  data-on={ui.spoilersTarget === 1 ? 'green' : undefined}
                />
                <span
                  className="flt-seg"
                  data-on={ui.spoilersTarget === 2 || ui.spoilersDeployed ? 'cyan' : undefined}
                />
              </div>
            </button>

            <button
              type="button"
              aria-label="Wheel brake"
              data-testid="flight-brake-pedal"
              data-pressed={ui.brakeActive ? 'true' : 'false'}
              data-tone={ui.brakeActive ? 'brake-active' : 'neutral'}
              onPointerDown={onBrakeDown}
              onPointerUp={onBrakeUp}
              onPointerCancel={onBrakeUp}
              onLostPointerCapture={onBrakeUp}
              className="flt-tile"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                className="w-5 h-5 pointer-events-none"
                aria-hidden="true"
              >
                <rect x="8" y="8" width="8" height="8" rx="3" />
                <path d="M4.8 7.5a9 9 0 0 0 0 9" />
                <path d="M19.2 7.5a9 9 0 0 1 0 9" />
              </svg>
              <span className="flt-tile-label" aria-hidden="true">BRK</span>
            </button>
          </div>

          {/* 4. Knurled Stabilizer Pitch Trim Wheel */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Pitch trim wheel"
            aria-valuemin={-100}
            aria-valuemax={100}
            aria-valuenow={Math.round(ui.pitchTrim * 100)}
            data-testid="flight-trim-wheel"
            onPointerDown={onTrimDown}
            onPointerMove={onTrimMove}
            onPointerUp={onTrimUp}
            onPointerCancel={onTrimUp}
            onLostPointerCapture={onTrimUp}
            className="flt-trim-well"
          >
            <span className="flt-legend flt-legend-top" aria-hidden="true">TRIM</span>
            <div
              className="flt-trim-ribs"
              style={{ transform: `translateY(${trimRibOffsetPx}px)` }}
              aria-hidden="true"
            />
            <div className="flt-trim-center" aria-hidden="true" />
            <div
              className="flt-trim-marker"
              style={{ top: `${trimMarkerTopPct}%` }}
              aria-hidden="true"
            />
          </div>

          {/* 5. Proportional Pitch Sidestick */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Pitch control stick"
            aria-valuemin={-100}
            aria-valuemax={100}
            aria-valuenow={Math.round(ui.pitchAxis * 100)}
            data-testid="flight-pitch-stick"
            onPointerDown={onPitchDown}
            onPointerMove={onPitchMove}
            onPointerUp={onPitchUp}
            onPointerCancel={onPitchUp}
            onLostPointerCapture={onPitchUp}
            className="flt-well"
          >
            <span className="flt-legend flt-legend-top" aria-hidden="true">PITCH</span>
            <span className="flt-tick" style={{ top: '24%' }} />
            <span className="flt-tick" style={{ top: '38%' }} />
            <span className="flt-tick" data-major="true" style={{ top: '52%' }} />
            <span className="flt-tick" style={{ top: '66%' }} />
            <span className="flt-tick" style={{ top: '80%' }} />

            <div className="flt-slot" aria-hidden="true" />

            <div
              className="flt-pitch-knob"
              data-spring={!ui.pitchDragging ? 'true' : 'false'}
              data-bot={ui.miltronEnabled ? 'true' : 'false'}
              style={{ top: `${pitchKnobTopPct}%` }}
            >
              <span className="flt-pitch-bar" />
              <span className="flt-pitch-bar" style={{ width: '36%', opacity: 0.65 }} />
            </div>
          </div>
        </div>
      </div>
    );

  return (
    <>
      {renderModules({
        screen: (
          <div className="relative w-full h-full">
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onContextMenu={(e) => e.preventDefault()}
              className="w-full h-full block touch-none"
              data-testid="amc-main-canvas"
            />
            {ui.isInfinity && ui.phase !== 'complete' && (
              <button
                type="button"
                className="flt-infinity-atc-hit"
                data-testid="infinity-atc-button"
                aria-pressed={ui.infinityAtcRequested}
                aria-label={
                  ui.infinityAtcRequested
                    ? `Cancel ATC landing request (${ui.infinityAtcTag})`
                    : 'Request ATC landing clearance'
                }
                onClick={handleToggleInfinityAtc}
              />
            )}
          </div>
        ),
        controls: controlsNode,
      })}

      {/* Clean-White Auto Pilot (MCP / FCU) Modal */}
      <dialog
        ref={apDialogRef}
        aria-labelledby={apTitleId}
        data-testid="flight-autopilot-dialog"
        onCancel={(e) => {
          e.preventDefault();
          setApModalOpen(false);
        }}
        onClick={(e) => {
          if (e.target === apDialogRef.current) {
            setApModalOpen(false);
          }
        }}
        className="flt-dialog"
      >
        <div className="flt-dialog-inner">
          <div className="flt-dialog-header">
            <div>
              <h2 id={apTitleId} className="flt-dialog-title">Auto Pilot (MCP)</h2>
              <div className="flt-dialog-sub">
                {ui.miltronEnabled ? ui.miltronStatusLabel : ui.apStatusText}
              </div>
            </div>
            <button
              type="button"
              aria-label="Close Auto Pilot modal"
              className="flt-dialog-close"
              onClick={() => {
                amcAudio.click();
                setApModalOpen(false);
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" className="w-4 h-4" aria-hidden="true">
                <path d="M6 6l12 12M18 6l-12 12" />
              </svg>
            </button>
          </div>

          <div className="flt-dialog-body">
            {ui.miltronEnabled && (
              <div className="flt-notice-box">
                <span className="flt-notice-text">
                  Miltron AI Pilot is active. Selecting an AP mode will switch to manual Autopilot.
                </span>
              </div>
            )}

            {!ui.miltronEnabled && !ui.apEligible && ui.apInhibitReason && (
              <div className="flt-notice-box" data-tone="caution" data-testid="ap-inhibit-banner">
                <span className="flt-notice-text">
                  AP INHIBITED | {ui.apInhibitReason}
                </span>
              </div>
            )}

            {/* Master Systems: AP MASTER, A/THR, F/D */}
            <div className="flt-section-label">MASTER SYSTEMS</div>
            <div className="flt-master-grid">
              <button
                type="button"
                className="flt-master-btn"
                data-testid="ap-master-toggle"
                data-on={ui.apEngaged ? 'true' : 'false'}
                data-locked={!ui.apEngaged && !ui.apEligible ? 'true' : 'false'}
                onClick={toggleApMaster}
              >
                <span className="flt-master-btn-code">AP</span>
                <span className="flt-master-btn-state">
                  {ui.apEngaged ? 'ENGAGED' : ui.apEligible ? 'READY' : 'INHIBITED'}
                </span>
              </button>
              <button
                type="button"
                className="flt-master-btn"
                data-testid="ap-athr-toggle"
                data-on={ui.apAutoThrottle ? 'true' : 'false'}
                onClick={toggleAutoThrottle}
              >
                <span className="flt-master-btn-code">A/THR</span>
                <span className="flt-master-btn-state">{ui.apAutoThrottle ? 'ACTIVE' : 'OFF'}</span>
              </button>
              <button
                type="button"
                className="flt-master-btn"
                data-testid="ap-fd-toggle"
                data-on={ui.apFd ? 'cleared' : 'false'}
                onClick={toggleFlightDirector}
              >
                <span className="flt-master-btn-code">F/D</span>
                <span className="flt-master-btn-state">{ui.apFd ? 'ON' : 'OFF'}</span>
              </button>
            </div>

            {/* Vertical & Approach Modes */}
            <div className="flt-section-label">FLIGHT MODES</div>
            <div className="flt-mode-grid">
              {AP_MODE_OPTIONS.map((opt) => {
                const isAutoland = opt.mode === 'AUTOLAND';
                const locked = isAutoland ? !ui.autolandEligible : !ui.apEligible && !ui.apEngaged;
                const descText = isAutoland
                  ? ui.autolandEligible
                    ? 'READY | ILS + Auto Flare + Rollout'
                    : `REQ: ${ui.autolandReason ?? 'APPROACH CRITERIA'}`
                  : opt.desc;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    className={`flt-mode-btn ${opt.span ? 'flt-mode-btn-span' : ''}`}
                    data-testid={`ap-mode-${opt.mode.toLowerCase()}`}
                    data-selected={ui.apMode === opt.mode && ui.apEngaged ? 'true' : 'false'}
                    data-locked={locked ? 'true' : 'false'}
                    onClick={() => selectApMode(opt.mode)}
                  >
                    <span className="flt-mode-name">{opt.code}</span>
                    <span className="flt-mode-desc">{descText}</span>
                  </button>
                );
              })}
            </div>

            {/* Target Bugs / Steppers */}
            <div className="flt-section-label">TARGET BUGS</div>
            <div className="flt-group-card">
              <div className="flt-stepper-row">
                <span className="flt-stepper-label">ALT</span>
                <div className="flt-stepper-controls">
                  <button
                    type="button"
                    aria-label="Decrease target altitude"
                    className="flt-step-btn"
                    onClick={() => adjustApTarget('alt', -20)}
                  >
                    -
                  </button>
                  <span className="flt-step-val">{Math.round(ui.apTargetAltM)} M</span>
                  <button
                    type="button"
                    aria-label="Increase target altitude"
                    className="flt-step-btn"
                    onClick={() => adjustApTarget('alt', 20)}
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flt-stepper-row">
                <span className="flt-stepper-label">SPD</span>
                <div className="flt-stepper-controls">
                  <button
                    type="button"
                    aria-label="Decrease target speed"
                    className="flt-step-btn"
                    onClick={() => adjustApTarget('spd', -5)}
                  >
                    -
                  </button>
                  <span className="flt-step-val">{Math.round(ui.apTargetSpeedKt)} KT</span>
                  <button
                    type="button"
                    aria-label="Increase target speed"
                    className="flt-step-btn"
                    onClick={() => adjustApTarget('spd', 5)}
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flt-stepper-row">
                <span className="flt-stepper-label">V/S</span>
                <div className="flt-stepper-controls">
                  <button
                    type="button"
                    aria-label="Decrease target vertical speed"
                    className="flt-step-btn"
                    onClick={() => adjustApTarget('vs', -0.5)}
                  >
                    -
                  </button>
                  <span className="flt-step-val">
                    {ui.apTargetVsMps >= 0 ? '+' : ''}
                    {ui.apTargetVsMps.toFixed(1)}
                  </span>
                  <button
                    type="button"
                    aria-label="Increase target vertical speed"
                    className="flt-step-btn"
                    onClick={() => adjustApTarget('vs', 0.5)}
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="flt-stepper-row">
                <span className="flt-stepper-label">PITCH</span>
                <div className="flt-stepper-controls">
                  <button
                    type="button"
                    aria-label="Decrease target pitch"
                    className="flt-step-btn"
                    onClick={() => adjustApTarget('pitch', -1)}
                  >
                    -
                  </button>
                  <span className="flt-step-val">
                    {ui.apTargetPitchDeg >= 0 ? '+' : ''}
                    {Math.round(ui.apTargetPitchDeg)}°
                  </span>
                  <button
                    type="button"
                    aria-label="Increase target pitch"
                    className="flt-step-btn"
                    onClick={() => adjustApTarget('pitch', 1)}
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            <div className="flt-dialog-actions">
              <button
                type="button"
                className="flt-btn-secondary"
                onClick={() => {
                  const w = worldRef.current;
                  if (!w) return;
                  syncAutopilotTargetsFromAircraft(w);
                  w.autopilot.statusText = formatAutopilotStatus(w.autopilot);
                  audioRef.current?.playCockpitSwitch('detent');
                  syncUiFromWorld();
                }}
              >
                Sync Current
              </button>
              <button
                type="button"
                className="flt-btn-primary"
                onClick={() => {
                  amcAudio.click();
                  setApModalOpen(false);
                }}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      </dialog>

      {/* Clean-White Flight Settings & Miltron AI Pilot Modal */}
      <dialog
        ref={settingsDialogRef}
        aria-labelledby={settingsTitleId}
        data-testid="flight-settings-dialog"
        onCancel={(e) => {
          e.preventDefault();
          onCloseSettings?.();
        }}
        onClick={(e) => {
          if (e.target === settingsDialogRef.current) {
            onCloseSettings?.();
          }
        }}
        className="flt-dialog"
      >
        <div className="flt-dialog-inner">
          <div className="flt-dialog-header">
            <div>
              <h2 id={settingsTitleId} className="flt-dialog-title">Flight Settings</h2>
              <div className="flt-dialog-sub">{currentScenario.name}</div>
            </div>
            <button
              type="button"
              aria-label="Close Flight Settings"
              className="flt-dialog-close"
              onClick={() => {
                amcAudio.click();
                onCloseSettings?.();
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" className="w-4 h-4" aria-hidden="true">
                <path d="M6 6l12 12M18 6l-12 12" />
              </svg>
            </button>
          </div>

          <div className="flt-dialog-body">
            {/* Miltron AI Pilot Section */}
            <div className="flt-section-label">AI CO-PILOT SIMULATION</div>
            <div className="flt-group-card">
              <button
                type="button"
                role="switch"
                aria-checked={ui.miltronEnabled}
                data-testid="flight-miltron-toggle"
                className="flt-setting-row"
                onClick={handleToggleMiltron}
              >
                <div className="flt-setting-meta">
                  <span className="flt-setting-title">Miltron AI Pilot</span>
                  <span className="flt-setting-desc">
                    Trained bot flies takeoff, recovery, and landing. Achievements disabled while assisted.
                  </span>
                  {ui.miltronEnabled && (
                    <span
                      className="flt-setting-pill"
                      data-alert={!ui.miltronRecoverable ? 'true' : 'false'}
                    >
                      {ui.miltronStatusLabel}
                    </span>
                  )}
                </div>
                <span
                  aria-hidden="true"
                  className="flt-switch"
                  data-on={ui.miltronEnabled ? 'miltron' : 'false'}
                >
                  <span className="flt-switch-thumb" />
                </span>
              </button>
            </div>

            {/* Cockpit & Route Preferences */}
            <div className="flt-section-label">FLIGHT & COCKPIT</div>
            <div className="flt-group-card">
              <button
                type="button"
                className="flt-setting-row"
                data-testid="flight-route-cycle"
                onClick={handleCycleScenario}
              >
                <div className="flt-setting-meta">
                  <span className="flt-setting-title">Route Scenario</span>
                  <span className="flt-setting-desc">
                    {currentScenario.mode === 'infinity'
                      ? `${currentScenario.name} | ENDLESS SANDBOX`
                      : `${currentScenario.name} | ${(currentScenario.routeDistance / 1000).toFixed(1)} KM`}
                  </span>
                </div>
                <span className="flt-ap-badge" style={{ color: '#2563EB' }}>NEXT</span>
              </button>

              {onToggleMirror && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={mirrored}
                  className="flt-setting-row"
                  onClick={() => {
                    amcAudio.click();
                    onToggleMirror();
                  }}
                >
                  <div className="flt-setting-meta">
                    <span className="flt-setting-title">Mirror Pedestal</span>
                    <span className="flt-setting-desc">Swap thrust and pitch side</span>
                  </div>
                  <span
                    aria-hidden="true"
                    className="flt-switch"
                    data-on={mirrored ? 'true' : 'false'}
                  >
                    <span className="flt-switch-thumb" />
                  </span>
                </button>
              )}

              <button
                type="button"
                role="switch"
                aria-checked={!muted}
                className="flt-setting-row"
                onClick={handleToggleMute}
              >
                <div className="flt-setting-meta">
                  <span className="flt-setting-title">Cockpit Sound</span>
                  <span className="flt-setting-desc">ATC radio, GPWS, engines</span>
                </div>
                <span
                  aria-hidden="true"
                  className="flt-switch"
                  data-on={!muted ? 'true' : 'false'}
                >
                  <span className="flt-switch-thumb" />
                </span>
              </button>

              <button
                type="button"
                className="flt-setting-row"
                onClick={handleRestartFromSettings}
              >
                <div className="flt-setting-meta">
                  <span className="flt-setting-title">Restart Flight</span>
                  <span className="flt-setting-desc">Reset aircraft on departure runway</span>
                </div>
                <span className="flt-ap-badge" style={{ color: '#475569' }}>RESET</span>
              </button>
            </div>

            <button
              type="button"
              className="flt-btn-primary"
              onClick={() => {
                amcAudio.click();
                onCloseSettings?.();
              }}
            >
              Resume Flight
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
};

export default FlightDeckView;
