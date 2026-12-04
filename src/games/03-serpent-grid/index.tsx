import type { FC } from 'react';
import { amcAudio } from '../../core/audioSynth';
import type { AmcGameDefinition, AmcGameEngine, AmcInputState } from '../../types/amc';
import {
  createSerpentWorld,
  deserializeSerpentWorld,
  serializeSerpentWorld,
  stepSerpent,
  stepSerpentWorld,
} from './engine';
import { renderSerpentMainCanvas } from './renderer';
import type { GridPoint, SerpentSoundEvent, SerpentWorldState } from './types';

export { stepSerpent, type GridPoint };

const SerpentIcon: FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
    <path
      d="M16 46H42C46.4 46 50 42.4 50 38C50 33.6 46.4 30 42 30H24C19.6 30 16 26.4 16 22C16 17.6 19.6 14 24 14H40"
      stroke="currentColor"
      strokeWidth="8"
      strokeLinecap="round"
    />
    <circle cx="49" cy="14" r="4.5" fill="currentColor" />
  </svg>
);

function playSerpentSound(event: SerpentSoundEvent, streak: number): void {
  switch (event) {
    case 'turn':
      amcAudio.playTone(250, 26, 'sine', 0.025, 290);
      break;
    case 'eat': {
      const base = 440 + Math.min(streak, 4) * 55;
      amcAudio.playTone(base, 95, 'triangle', 0.065, base * 1.45);
      break;
    }
    case 'eatRare': {
      const base = 580 + Math.min(streak, 4) * 65;
      amcAudio.playTone(base, 140, 'triangle', 0.075, base * 1.65);
      break;
    }
    case 'flee':
      amcAudio.playTone(680, 42, 'sine', 0.028, 860);
      break;
    case 'rock':
      amcAudio.playTone(135, 70, 'triangle', 0.04, 95);
      break;
    case 'boost':
      amcAudio.playTone(360, 120, 'sawtooth', 0.055, 880);
      amcAudio.playTone(720, 90, 'sine', 0.04, 1240);
      break;
    case 'boostDenied':
      amcAudio.playTone(170, 75, 'triangle', 0.04, 120);
      break;
    case 'hit':
      amcAudio.hit();
      break;
    case 'restart':
      amcAudio.select();
      break;
  }
}

function createSerpentEngine(saved?: Record<string, unknown>): AmcGameEngine {
  let world: SerpentWorldState = createSerpentWorld();

  if (saved) {
    deserializeSerpentWorld(world, saved);
  }

  return {
    update(dt: number, input: AmcInputState) {
      stepSerpentWorld(world, dt, input, (event) => playSerpentSound(event, world.streak));
    },

    renderMain(ctx: CanvasRenderingContext2D, width: number, height: number) {
      renderSerpentMainCanvas(ctx, world, width, height);
    },

    serialize() {
      return serializeSerpentWorld(world);
    },

    deserialize(state: Record<string, unknown>) {
      return deserializeSerpentWorld(world, state);
    },

    reset() {
      const preservedBest = Math.max(world.highScore, world.score);
      world = createSerpentWorld(preservedBest, (world.rngState + 7919) | 0);
    },

    getStatus() {
      return {
        score: world.score,
        state: world.gameOver ? 'gameover' : 'playing',
      };
    },
  };
}

const serpentGridGame: AmcGameDefinition = {
  id: 'serpent-grid',
  title: 'Serpent Grid',
  order: 3,
  consoleModel: 'dpad-action',
  actionIcon: 'bolt',
  actionLabel: 'Speed Boost',
  playerModes: [1],
  Icon: SerpentIcon,
  createEngine: ({ savedState }) => createSerpentEngine(savedState),
};

export default serpentGridGame;
