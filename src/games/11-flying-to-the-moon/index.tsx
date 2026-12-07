import { lazy, Suspense, type FC } from 'react';
import { SCENARIO_PRESETS } from './config';
import { FlightAudioSystem } from './audio';
import { createFixedFlightRunner, createFlightWorld } from './engine';
import { renderFlightCanvas } from './renderer';
import {
  acceptsFlightSave,
  createDefaultFlightSave,
  deserializeFlightSave,
  serializeFlightSave,
} from './save';
import type { AmcGameDefinition, AmcGameEngine, AmcInputState } from '../../types/amc';
import type { FlightControlInputs, FlightWorld } from './types';

const LazyFlightDeckView = lazy(() => import('./FlightDeckView'));

const isDevEnvironment = (): boolean => {
  try {
    return Boolean(
      (import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV
    );
  } catch {
    return false;
  }
};

const FlyingToTheMoonIcon: FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    className={`pointer-events-none ${className}`}
    aria-hidden="true"
  >
    {/* Subtle crescent moon in upper right */}
    <path
      d="M46 11C42.5 11 39.7 13.8 39.7 17.3C39.7 20.8 42.5 23.6 46 23.6C48.1 23.6 50 22.6 51.1 21C49.9 21.4 48.5 21.3 47.2 20.6C44.7 19.2 43.8 16.1 45.2 13.6C45.7 12.6 46.5 11.7 47.4 11.1C46.9 11 46.5 11 46 11Z"
      fill="currentColor"
      opacity="0.45"
    />
    {/* Clean geometric climbing airliner silhouette */}
    <g transform="translate(30 36) rotate(-22)">
      <path
        d="M-20 -1.5 L-17 -10.5 L-12.5 -10.5 L-9.5 -2.2 L12 -2.6 Q20 -2.4 22.5 0.5 Q20 3.2 12 3.2 L-19.5 2.4 Z"
        fill="currentColor"
      />
      <path d="M-3 1.2 L8 1.2 L4 6.5 L-6 5.5 Z" fill="currentColor" opacity="0.65" />
    </g>
    {/* Minimalist runway line */}
    <path
      d="M11 51 H53"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
      opacity="0.72"
    />
    <path
      d="M19 51 H25 M31 51 H37 M43 51 H47"
      stroke="#FFFFFF"
      strokeWidth="1.3"
      strokeLinecap="round"
    />
  </svg>
);

export function createFlyingToTheMoonEngine(
  savedState?: Record<string, unknown>
): AmcGameEngine {
  const initialSave = savedState
    ? (deserializeFlightSave(savedState) ?? createDefaultFlightSave())
    : createDefaultFlightSave();

  let world: FlightWorld = createFlightWorld({
    scenarioIndex: initialSave.selectedScenario,
    savedData: initialSave,
  });

  const runner = createFixedFlightRunner();
  const audio = new FlightAudioSystem();
  let disposed = false;
  let pausedForVisibility = false;

  const handleVisibilityChange = (): void => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      pausedForVisibility = true;
      runner.resetAccumulator();
      audio.suspend();
    } else {
      pausedForVisibility = false;
      runner.resetAccumulator();
      audio.syncMasterVolume();
    }
  };

  const handleDevKeyDown = (e: KeyboardEvent): void => {
    if (!isDevEnvironment()) return;
    if ((e.key === '`' || e.key === 'F3') && !e.repeat) {
      world.debugEnabled = !world.debugEnabled;
    }
  };

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }
  if (
    typeof window !== 'undefined' &&
    typeof window.addEventListener === 'function' &&
    isDevEnvironment()
  ) {
    window.addEventListener('keydown', handleDevKeyDown);
  }

  const startFreshFlight = (scenarioIdx?: number): void => {
    const nextIdx =
      scenarioIdx !== undefined
        ? ((scenarioIdx % SCENARIO_PRESETS.length) + SCENARIO_PRESETS.length) %
          SCENARIO_PRESETS.length
        : world.saveData.selectedScenario;
    world.saveData.selectedScenario = nextIdx;
    const preserveDebug = world.debugEnabled;
    world = createFlightWorld({
      scenarioIndex: nextIdx,
      savedData: world.saveData,
      debugEnabled: preserveDebug,
    });
    runner.resetAccumulator();
  };

  return {
    update(dt: number, input: AmcInputState): void {
      if (disposed || pausedForVisibility) {
        return;
      }

      // Unlock mobile Web Audio on first active button input
      if (
        input.justPressed.up ||
        input.justPressed.down ||
        input.justPressed.left ||
        input.justPressed.right ||
        input.justPressed.action
      ) {
        audio.unlock();
      }

      if (world.phase === 'complete') {
        world.reportSettleTimer = Math.max(0, world.reportSettleTimer - dt);

        if (input.justPressed.left || input.justPressed.right) {
          world.reportPage = world.reportPage === 0 ? 1 : 0;
        }
        if (world.reportPage === 1) {
          if (input.justPressed.up) {
            world.saveData.selectedScenario =
              (world.saveData.selectedScenario + SCENARIO_PRESETS.length - 1) %
              SCENARIO_PRESETS.length;
          } else if (input.justPressed.down) {
            world.saveData.selectedScenario =
              (world.saveData.selectedScenario + 1) % SCENARIO_PRESETS.length;
          }
        }

        if (world.reportSettleTimer <= 0 && input.justPressed.action) {
          startFreshFlight();
        }

        audio.update(
          {
            aircraft: world.aircraft,
            cabinState: 'silence',
            gaspImpulse: 0,
            warningCue: null,
            impactSpeed: 0,
            impactSurface: null,
            tailStrike: false,
            structuralCreak: 0,
            paused: true,
          },
          dt
        );
        return;
      }

      const controlInputs: FlightControlInputs = {
        pitchInput: (input.held.up ? 1 : 0) - (input.held.down ? 1 : 0),
        throttleDelta: (input.held.right ? 1 : 0) - (input.held.left ? 1 : 0),
        brake: input.held.action,
      };

      runner.step(world, dt, controlInputs);

      const impactSpeed = world.lastAudioImpact;
      const impactSurface = world.lastAudioImpactSurface;
      const structuralCreak = world.lastAudioCreak;
      const tailStrike = world.lastAudioTailStrike;
      const warningCue = world.warnings.pendingAudioCue;
      const atcCue = world.approach.pendingAtcCue;
      const raCue = world.approach.pendingRaCue;
      const apDisconnectCue = world.autopilot.pendingDisconnectCue;
      world.lastAudioImpact = 0;
      world.lastAudioImpactSurface = null;
      world.lastAudioCreak = 0;
      world.lastAudioTailStrike = false;
      world.warnings.pendingAudioCue = null;
      world.approach.pendingAtcCue = null;
      world.approach.pendingRaCue = null;
      world.autopilot.pendingDisconnectCue = false;

      audio.update(
        {
          aircraft: world.aircraft,
          cabinState: world.passengerSummary.cabinAudioState,
          gaspImpulse: world.passengerSummary.gaspImpulse,
          warningCue,
          atcCue,
          raCue,
          apDisconnectCue,
          impactSpeed,
          impactSurface,
          tailStrike,
          structuralCreak,
          paused: false,
        },
        dt
      );
      world.passengerSummary.gaspImpulse = 0;
    },

    renderMain(ctx: CanvasRenderingContext2D, width: number, height: number): void {
      renderFlightCanvas(ctx, world, width, height);
    },

    onPointerDown(_nx: number, ny: number): void {
      audio.unlock();
      // While stationary before takeoff, tapping the upper route banner cycles scenario
      if (world.phase === 'ground-prep' && ny < 0.42) {
        startFreshFlight(world.saveData.selectedScenario + 1);
      }
    },

    serialize(): Record<string, unknown> {
      return serializeFlightSave(world.saveData);
    },

    deserialize(state: Record<string, unknown>): boolean {
      const parsed = deserializeFlightSave(state);
      if (!parsed) return false;
      world.saveData = parsed;
      if (world.phase === 'ground-prep') {
        startFreshFlight(parsed.selectedScenario);
      }
      return true;
    },

    reset(): void {
      startFreshFlight();
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      audio.dispose();
      if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('keydown', handleDevKeyDown);
      }
    },

    getStatus() {
      const score = world.report
        ? Math.round(world.report.overallRating)
        : Math.round(world.saveData.bestRating / 100);
      return {
        score,
        state: pausedForVisibility
          ? 'paused'
          : world.phase === 'complete' && world.reportSettleTimer <= 0
            ? 'gameover'
            : 'playing',
      };
    },
  };
}

const flyingToTheMoonGame: AmcGameDefinition = {
  id: 'flying-to-the-moon',
  title: 'Flying to the Moon',
  order: 11,
  consoleModel: 'dpad-action',
  actionIcon: 'brake',
  actionLabel: 'Wheel Brake',
  playerModes: [1],
  Icon: FlyingToTheMoonIcon,
  acceptsSave: acceptsFlightSave,
  createEngine: ({ savedState }) => createFlyingToTheMoonEngine(savedState),
  DeckView: (props) => (
    <Suspense fallback={props.renderModules({ screen: null, controls: null })}>
      <LazyFlightDeckView {...props} />
    </Suspense>
  ),
  customSettingsModal: true,
};

export default flyingToTheMoonGame;
