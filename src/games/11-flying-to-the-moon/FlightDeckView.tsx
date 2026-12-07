import {
  useCallback,
  useEffect,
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
import { createFixedFlightRunner, createFlightWorld } from './engine';
import { renderFlightCanvas } from './renderer';
import {
  createDefaultFlightSave,
  deserializeFlightSave,
  serializeFlightSave,
} from './save';
import type { FlightControlInputs, FlightPhase, FlightWorld } from './types';
import './flightDeck.css';

type PedestalUiState = {
  phase: FlightPhase;
  reportPage: 0 | 1;
  throttle: number;
  reverseThrust: boolean;
  pitchAxis: number; // -1..+1
  pitchDragging: boolean;
  thrustDragging: boolean;
  pitchTrim: number; // -1..+1
  flapsTarget: 0 | 1 | 2 | 3;
  gearCommand: boolean;
  gearDeploy: number;
  onGround: boolean;
  spoilersTarget: 0 | 1 | 2;
  spoilersDeployed: boolean;
  brakeActive: boolean;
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
  // Keyboard smooth overlays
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

/**
 * Nonlinear precision response curve for professional pitch control:
 * gentle micro-control near center (for flare/trimming) + full authority at limits.
 */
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
  renderModules,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<FlightWorld | null>(null);
  const runnerRef = useRef(createFixedFlightRunner());
  const audioRef = useRef<FlightAudioSystem | null>(null);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const inputsRef = useRef<LiveFlightInputs>(createInitialLiveInputs());
  const trimDragRef = useRef<{ pointerId: number; lastY: number; lastTickStep: number; lastTapMs: number }>({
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

  const [ui, setUi] = useState<PedestalUiState>(() => ({
    phase: worldRef.current?.phase ?? 'ground-prep',
    reportPage: worldRef.current?.reportPage ?? 0,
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
  }));

  const syncUiFromWorld = useCallback(() => {
    const w = worldRef.current;
    const inp = inputsRef.current;
    if (!w) return;
    setUi((prev) => {
      const nextThrottle = Math.round(inp.throttleTarget * 100) / 100;
      const nextTrim = Math.round(inp.pitchTrim * 50) / 50;
      const nextGearDeploy = Math.round(w.aircraft.gearDeploy * 20) / 20;
      const nextSpoilersDeployed = w.aircraft.spoilers > 0.2;
      const nextBrake = inp.brake || inp.keyBrake;
      const nextRev = w.aircraft.reverseThrust || inp.reverseThrust || inp.keyReverse;

      if (
        prev.phase === w.phase &&
        prev.reportPage === w.reportPage &&
        prev.throttle === nextThrottle &&
        prev.reverseThrust === nextRev &&
        prev.pitchTrim === nextTrim &&
        prev.flapsTarget === inp.flapsTarget &&
        prev.gearCommand === inp.gearCommand &&
        prev.gearDeploy === nextGearDeploy &&
        prev.onGround === w.aircraft.onGround &&
        prev.spoilersTarget === inp.spoilersTarget &&
        prev.spoilersDeployed === nextSpoilersDeployed &&
        prev.brakeActive === nextBrake
      ) {
        return prev;
      }
      return {
        ...prev,
        phase: w.phase,
        reportPage: w.reportPage,
        throttle: nextThrottle,
        reverseThrust: nextRev,
        pitchTrim: nextTrim,
        flapsTarget: inp.flapsTarget,
        gearCommand: inp.gearCommand,
        gearDeploy: nextGearDeploy,
        onGround: w.aircraft.onGround,
        spoilersTarget: inp.spoilersTarget,
        spoilersDeployed: nextSpoilersDeployed,
        brakeActive: nextBrake,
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
    (scenarioIdx?: number) => {
      const current = worldRef.current;
      if (!current) return;
      const nextIdx =
        scenarioIdx !== undefined
          ? ((scenarioIdx % SCENARIO_PRESETS.length) + SCENARIO_PRESETS.length) %
            SCENARIO_PRESETS.length
          : current.saveData.selectedScenario;
      current.saveData.selectedScenario = nextIdx;
      const preserveDebug = current.debugEnabled;
      worldRef.current = createFlightWorld({
        scenarioIndex: nextIdx,
        savedData: current.saveData,
        debugEnabled: preserveDebug,
      });
      runnerRef.current.resetAccumulator();
      resetInputsToGround();
      setUi((prev) => ({
        ...prev,
        phase: 'ground-prep',
        reportPage: 0,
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
      }));
    },
    [resetInputsToGround]
  );

  // AMC Host Bridge registration (serialize / deserialize / reset / status)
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
          startFreshFlight(parsed.selectedScenario);
        }
        return true;
      },
      reset: () => startFreshFlight(),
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

  // Suspend audio cleanly whenever AMC enters Edit Mode or exits
  useEffect(() => {
    if (paused) {
      runnerRef.current.resetAccumulator();
      audioRef.current?.suspend();
    } else {
      runnerRef.current.resetAccumulator();
      audioRef.current?.syncMasterVolume();
    }
  }, [paused]);

  // Main 120Hz fixed-step simulation + ResizeObserver Canvas 2D render loop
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
      if (pausedRef.current || disposed) return;
      const w = worldRef.current;
      if (!w) return;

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
          if (!e.repeat) {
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
          if (!e.repeat) {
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
          if (!e.repeat) {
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

            // Smooth keyboard pitch ramp so desktop keys feel analog rather than jerky binary
            const keyPitchGoal = (inp.keyPitchUp ? 1 : 0) - (inp.keyPitchDown ? 1 : 0);
            const pitchAlpha = 1 - Math.exp(-(keyPitchGoal !== 0 ? 7.5 : 11.0) * dt);
            inp.keyPitchSmooth += (keyPitchGoal - inp.keyPitchSmooth) * pitchAlpha;
            if (Math.abs(inp.keyPitchSmooth) < 0.005) inp.keyPitchSmooth = 0;

            if (inp.keyThrUp || inp.keyThrDown) {
              const delta = (inp.keyThrUp ? 1 : 0) - (inp.keyThrDown ? 1 : 0);
              inp.throttleTarget = clamp(inp.throttleTarget + delta * 0.55 * dt, 0, 1);
            }
            if (inp.keyTrimUp || inp.keyTrimDown) {
              const tDelta = (inp.keyTrimUp ? 1 : 0) - (inp.keyTrimDown ? 1 : 0);
              inp.pitchTrim = clamp(inp.pitchTrim + tDelta * 0.45 * dt, -1, 1);
            }

            // Keep gear lever locked DOWN while weight-on-wheels squat switch is active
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
            w.lastAudioImpact = 0;
            w.lastAudioImpactSurface = null;
            w.lastAudioCreak = 0;
            w.lastAudioTailStrike = false;
            w.warnings.pendingAudioCue = null;
            w.approach.pendingAtcCue = null;
            w.approach.pendingRaCue = null;

            audio.update(
              {
                aircraft: w.aircraft,
                cabinState: w.passengerSummary.cabinAudioState,
                gaspImpulse: w.passengerSummary.gaspImpulse,
                warningCue,
                atcCue,
                raCue,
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
  }, [startFreshFlight, syncUiFromWorld]);

  // Canvas tap handler (route selector on ground-prep, restart on post-flight report)
  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (paused) return;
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
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (w.phase === 'ground-prep' && ny < 0.36) {
      amcAudio.click();
      startFreshFlight(w.saveData.selectedScenario + 1);
    }
  };

  // --- 1. Thrust Quadrant Pointer Handlers (0..100% + bottom REV pocket) ---
  const updateThrustFromPointer = (clientY: number, rect: DOMRect) => {
    const padTop = 16;
    const revLineY = rect.top + rect.height * 0.82;
    const topY = rect.top + padTop;
    const w = worldRef.current;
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

    // Subtle magnetic detent snaps at CLB (0.78), TOGA (1.0), and IDLE (0.0)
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
    if (paused || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    audioRef.current?.unlock();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors on synthetic events.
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
    // Reverse thrust springs safely back to IDLE gate when released
    if (inputsRef.current.reverseThrust) {
      inputsRef.current.reverseThrust = false;
      thrustDetentRef.current = 'idle';
    }
    setUi((prev) => ({
      ...prev,
      reverseThrust: false,
      thrustDragging: false,
    }));
  };

  // --- 2. Pitch Sidestick Pointer Handlers (spring-centered -1..+1) ---
  const updatePitchFromPointer = (clientY: number, rect: DOMRect) => {
    const pad = 20;
    const halfSpan = Math.max(24, rect.height * 0.5 - pad);
    const centerY = rect.top + rect.height * 0.5;
    // Drag UP = nose-up (+1), drag DOWN = nose-down (-1)
    const raw = clamp((centerY - clientY) / halfSpan, -1, 1);
    inputsRef.current.pitchAxis = raw;
    setUi((prev) => ({ ...prev, pitchAxis: raw, pitchDragging: true }));
  };

  const onPitchDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (paused || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    audioRef.current?.unlock();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors.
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

  // --- 3. Stabilizer Trim Wheel Pointer Handlers (relative drag + double-tap center) ---
  const onTrimDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (paused || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    audioRef.current?.unlock();
    const nowMs = performance.now();
    if (nowMs - trimDragRef.current.lastTapMs < 290) {
      // Double-tap resets stabilizer trim to neutral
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
      // Ignore capture errors.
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
    if (paused || (e.pointerType === 'mouse' && e.button !== 0)) return;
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
    if (paused || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    audioRef.current?.unlock();
    const w = worldRef.current;
    if (w?.aircraft.onGround) {
      amcAudio.haptic(3);
      return; // Weight-on-wheels safety squat switch prevents gear retraction on runway
    }
    const next = !inputsRef.current.gearCommand;
    inputsRef.current.gearCommand = next;
    audioRef.current?.playCockpitSwitch('gear');
    amcAudio.haptic(10);
    setUi((prev) => ({ ...prev, gearCommand: next }));
  };

  const cycleSpoilers = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (paused || (e.pointerType === 'mouse' && e.button !== 0)) return;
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
    if (paused || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();
    audioRef.current?.unlock();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors.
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

  // Visual positions (percentages inside track wells)
  const thrustKnobTopPct = ui.reverseThrust ? 90 : 12 + (1 - ui.throttle) * 68;
  const thrustFillHeightPct = ui.reverseThrust ? 14 : ui.throttle * 82;
  const pitchKnobTopPct = 50 - ui.pitchAxis * 34;
  const trimMarkerTopPct = 50 - ui.pitchTrim * 38;
  const trimRibOffsetPx = ui.pitchTrim * 26;

  const gearInTransit = ui.gearDeploy > 0.06 && ui.gearDeploy < 0.94;
  const gearDownLocked = ui.gearDeploy >= 0.94;

  const controlsNode =
    ui.phase === 'complete' ? (
      <div className="flt-deck flt-report-deck" data-mirrored={mirrored ? 'true' : 'false'}>
        <div className="flt-report-group">
          <button
            type="button"
            className="flt-report-btn"
            aria-label="Toggle report page"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!worldRef.current) return;
              worldRef.current.reportPage = worldRef.current.reportPage === 0 ? 1 : 0;
              amcAudio.click();
              syncUiFromWorld();
            }}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5" aria-hidden="true">
              <path d="M8 7l-4 5 4 5" />
              <path d="M16 7l4 5-4 5" />
            </svg>
          </button>
          {ui.reportPage === 1 && (
            <button
              type="button"
              className="flt-report-btn"
              aria-label="Next route"
              onPointerDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!worldRef.current) return;
                worldRef.current.saveData.selectedScenario =
                  (worldRef.current.saveData.selectedScenario + 1) % SCENARIO_PRESETS.length;
                amcAudio.click();
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5" aria-hidden="true">
                <path d="M12 5v14" />
                <path d="M7 14l5 5 5-5" />
              </svg>
            </button>
          )}
        </div>

        <button
          type="button"
          className="flt-report-primary"
          aria-label="Fly again"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const w = worldRef.current;
            if (!w || w.reportSettleTimer > 0) return;
            amcAudio.select();
            startFreshFlight();
          }}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" className="w-7 h-7" aria-hidden="true">
            <path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.7" />
            <path d="M4 4v4.7h4.7" />
          </svg>
        </button>
      </div>
    ) : (
      <div
        className="flt-deck"
        data-mirrored={mirrored ? 'true' : 'false'}
        data-testid="flight-pedestal-deck"
      >
        {/* 1. Analog Thrust Lever Quadrant (TOGA / CLB / IDLE / REV) */}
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
          <div className="flt-rev-zone" aria-hidden="true" />
          {/* Precision Quadrant Detent Notches: TOGA (12%), CLB (27%), 50% (46%), IDLE (80%) */}
          <span className="flt-tick" data-major="true" style={{ top: '12%' }} />
          <span className="flt-tick" data-accent="true" style={{ top: '27%' }} />
          <span className="flt-tick" style={{ top: '46%' }} />
          <span className="flt-tick" style={{ top: '63%' }} />
          <span className="flt-tick" data-major="true" style={{ top: '80%' }} />
          <span className="flt-tick" data-rev="true" style={{ top: '91%' }} />

          <div className="flt-slot" aria-hidden="true">
            <div
              className="flt-slot-fill"
              data-reverse={ui.reverseThrust ? 'true' : 'false'}
              style={{ height: `${thrustFillHeightPct}%` }}
            />
          </div>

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

        {/* 2. High-Lift & Undercarriage Stack (Flaps 0-3 + Retractable Gear w/ 3-Green LEDs) */}
        <div className="flt-stack">
          <button
            type="button"
            aria-label={`Flaps position ${ui.flapsTarget} of 3`}
            data-testid="flight-flaps-lever"
            data-tone={ui.flapsTarget > 0 ? 'accent' : 'neutral'}
            onPointerDown={cycleFlaps}
            className="flt-tile"
          >
            {/* Iconic Airfoil + Deflecting Trailing Flap SVG */}
            <svg viewBox="0 0 36 22" fill="none" className="w-8 h-5 pointer-events-none" aria-hidden="true">
              <path
                d="M4 11 C10 6, 19 6.5, 24 10.5 L6 12.5 Z"
                fill="currentColor"
                opacity="0.88"
              />
              <g transform={`translate(23 10.5) rotate(${ui.flapsTarget * 15})`}>
                <path
                  d="M0 -0.5 L9.5 1.2 L8.5 3.6 L-0.5 2 Z"
                  fill={ui.flapsTarget > 0 ? '#2563EB' : 'currentColor'}
                />
              </g>
            </svg>
            <div className="flt-pips" aria-hidden="true">
              {[1, 2, 3].map((step) => (
                <span
                  key={step}
                  className="flt-pip"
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
            {/* Iconic Aviation Tire/Wheel Handle SVG */}
            <svg viewBox="0 0 28 24" fill="none" className="w-6 h-5 pointer-events-none" aria-hidden="true">
              <path
                d="M14 2 V7"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                opacity={ui.gearCommand ? 0.9 : 0.35}
              />
              <circle cx="14" cy="14" r="6.8" stroke="currentColor" strokeWidth="2.6" />
              <circle cx="14" cy="14" r="2.2" fill="currentColor" />
            </svg>
            {/* Classic 3-Green / Amber-Transit Undercarriage Indicator Pips */}
            <div className="flt-pips" aria-hidden="true">
              {[0, 1, 2].map((idx) => (
                <span
                  key={idx}
                  className="flt-pip"
                  data-on={gearInTransit ? 'amber' : gearDownLocked ? 'green' : undefined}
                />
              ))}
            </div>
          </button>
        </div>

        {/* 3. Deceleration Stack (Speedbrake/Autospoiler RET-ARM-EXT + Hydraulic Wheel Brake) */}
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
            {/* Iconic Wing + Raised Speedbrake Panel SVG */}
            <svg viewBox="0 0 36 22" fill="none" className="w-8 h-5 pointer-events-none" aria-hidden="true">
              <path
                d="M4 15.5 C12 12, 23 12.5, 32 15.5 L6 17 Z"
                fill="currentColor"
                opacity="0.85"
              />
              <g
                transform={`translate(19 13) rotate(${
                  ui.spoilersTarget === 2 || ui.spoilersDeployed ? -44 : ui.spoilersTarget === 1 ? -14 : 0
                })`}
              >
                <path
                  d="M0 0 L-9.5 -0.8"
                  stroke={
                    ui.spoilersTarget === 2 || ui.spoilersDeployed
                      ? '#D97706'
                      : ui.spoilersTarget === 1
                        ? '#059669'
                        : 'currentColor'
                  }
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              </g>
            </svg>
            <div className="flt-pips" aria-hidden="true">
              <span
                className="flt-pip"
                data-on={ui.spoilersTarget === 1 ? 'green' : undefined}
              />
              <span
                className="flt-pip"
                data-on={ui.spoilersTarget === 2 || ui.spoilersDeployed ? 'amber' : undefined}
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
              className="w-6 h-6 pointer-events-none"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="5" />
              <path d="M4.8 7.5a9 9 0 0 0 0 9" />
              <path d="M19.2 7.5a9 9 0 0 1 0 9" />
            </svg>
          </button>
        </div>

        {/* 4. Knurled Stabilizer Pitch Trim Wheel (drag up/down, double-tap to neutralize) */}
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

        {/* 5. Proportional Pitch Control Column / Sidestick (spring-return center) */}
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
          {/* Minimal pitch horizon scale ticks */}
          <span className="flt-tick" style={{ top: '20%' }} />
          <span className="flt-tick" style={{ top: '35%' }} />
          <span className="flt-tick" data-major="true" style={{ top: '50%' }} />
          <span className="flt-tick" style={{ top: '65%' }} />
          <span className="flt-tick" style={{ top: '80%' }} />

          <svg viewBox="0 0 12 8" className="flt-pitch-chevron w-3 h-2" style={{ top: 6 }} aria-hidden="true">
            <path d="M6 1L11 7H1L6 1Z" fill="currentColor" />
          </svg>
          <svg viewBox="0 0 12 8" className="flt-pitch-chevron w-3 h-2" style={{ bottom: 6 }} aria-hidden="true">
            <path d="M6 7L11 1H1L6 7Z" fill="currentColor" />
          </svg>

          <div className="flt-slot" aria-hidden="true" />

          <div
            className="flt-pitch-knob"
            data-spring={!ui.pitchDragging ? 'true' : 'false'}
            style={{ top: `${pitchKnobTopPct}%` }}
          >
            <span className="flt-pitch-bar" />
            <span className="flt-pitch-bar" style={{ width: '36%', opacity: 0.65 }} />
          </div>
        </div>
      </div>
    );

  return renderModules({
    screen: (
      <canvas
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        onContextMenu={(e) => e.preventDefault()}
        className="w-full h-full block touch-none"
        data-testid="amc-main-canvas"
      />
    ),
    controls: controlsNode,
  });
};

export default FlightDeckView;
