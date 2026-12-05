import { fields, integer } from '../../core/saveFields';
import type { FC } from 'react';
import {
  hasAnyJustPressed,
  type AmcGameDefinition,
  type AmcGameEngine,
  type AmcInputState,
} from '../../types/amc';
import { amcAudio } from '../../core/audioSynth';
import {
  createInitialState,
  deserializePulseState,
  serializePulseState,
  stepPulseHop,
} from './engine';
import { renderPulseHopCanvas } from './renderer';

const PulseHopIcon: FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
    <path
      d="M28 19V13H35"
      stroke="currentColor"
      strokeWidth="3.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <ellipse cx="34" cy="32" rx="18" ry="11" fill="currentColor" />
    <circle cx="40" cy="31" r="4.5" fill="#FFFFFF" />
    <path
      d="M11 26L17 32L11 38"
      stroke="currentColor"
      strokeWidth="3.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M14 48C20 44 26 52 32 48C38 44 44 52 50 48"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      opacity="0.45"
    />
  </svg>
);

function createPulseHopEngine(saved?: Record<string, unknown>): AmcGameEngine {
  const state = createInitialState(0);

  if (saved) {
    deserializePulseState(state, saved);
  }

  const reset = (): void => {
    const preservedBest = state.best;
    Object.assign(state, createInitialState(preservedBest));
  };

  return {
    update(dt: number, input: AmcInputState) {
      const clampedDt = Math.min(0.05, Math.max(0, dt));
      const events = stepPulseHop(
        state,
        clampedDt,
        input.justPressed.action,
        hasAnyJustPressed(input)
      );

      if (events.restarted) {
        amcAudio.select();
      } else if (events.pulsed) {
        amcAudio.playTone(340, 65, 'sine', 0.055, 560);
      }
      if (events.scored) {
        amcAudio.score();
      }
      if (events.crashed) {
        amcAudio.hit();
      }
    },

    renderMain(ctx: CanvasRenderingContext2D, width: number, height: number) {
      renderPulseHopCanvas(ctx, state, width, height);
    },

    serialize() {
      return serializePulseState(state);
    },

    deserialize(savedData: Record<string, unknown>) {
      return deserializePulseState(state, savedData);
    },

    reset,

    getStatus() {
      return {
        score: state.score,
        state: state.gameOver ? 'gameover' : 'playing',
      };
    },
  };
}

const pulseHopGame: AmcGameDefinition = {
  id: 'pulse-hop',
  title: 'Pulse Hop',
  order: 5,
  consoleModel: 'single-button',
  acceptsSave: fields({ score: integer() }, { best: integer() }),
  playerModes: [1],
  Icon: PulseHopIcon,
  createEngine: ({ savedState }) => createPulseHopEngine(savedState),
};

export default pulseHopGame;
