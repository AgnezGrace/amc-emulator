import { fields, integer, finite, list, oneOf } from '../../core/saveFields';
import type { FC } from 'react';
import { amcAudio } from '../../core/audioSynth';
import type { AmcGameDefinition, AmcGameEngine, AmcInputState } from '../../types/amc';
import {
  GRID_COLS, GRID_ROWS,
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
      d="M52 24C44 40 30 46 18 38C15 36 13 33 11 29"
      stroke="currentColor"
      strokeWidth="8.5"
      strokeLinecap="round"
    />
    <path d="M12 22L24 25L20 35L11 31L7 25L12 22Z" fill="currentColor" />
    <circle cx="14.5" cy="25.5" r="1.6" fill="#FFFFFF" />
    <circle cx="13.5" cy="29.5" r="1.6" fill="#FFFFFF" />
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
      amcAudio.playTone(420, 85, 'sawtooth', 0.065, 980);
      amcAudio.playTone(840, 75, 'triangle', 0.045, 1360);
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
  let world: SerpentWorldState = createSerpentWorld(0, (Math.random() * 0x100000000) | 0);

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

const cell = fields({ x: integer(0, GRID_COLS - 1), y: integer(0, GRID_ROWS - 1) });
const direction = fields({ x: integer(-1, 1), y: integer(-1, 1) });
const wildSerpent = fields({
  species: oneOf('ashen', 'amethyst', 'obsidian'), segments: list(cell, GRID_COLS * GRID_ROWS, 3), dir: direction,
  age: finite, lifetime: finite, stepClock: finite, memory: v => v === null || cell(v),
  memoryTicks: integer(0, 7), history: list(cell, 8), mode: oneOf('hunt', 'forage', 'evade', 'leave'),
});
const wildlife = fields({
  version: oneOf(1), rng: integer(-2147483648, 2147483647), spawnIn: finite, active: v => v === null || wildSerpent(v),
});

const serpentGridGame: AmcGameDefinition = {
  id: 'serpent-grid',
  title: 'Serpent Grid',
  order: 3,
  consoleModel: 'dpad-action',
  actionIcon: 'bolt',
  actionLabel: 'Lunge Strike',
  acceptsSave: fields({ segments: list(cell, GRID_COLS * GRID_ROWS, 2) }, {
    gridCols: oneOf(GRID_COLS), gridRows: oneOf(GRID_ROWS), score: integer(), highScore: integer(),
    eatenCount: integer(), elapsedTime: finite, dir: direction,
    rocks: list(fields({ x: integer(0, GRID_COLS - 1), y: integer(0, GRID_ROWS - 1) }, { seed: finite }), 32),
    wildlife,
  }),
  playerModes: [1],
  Icon: SerpentIcon,
  createEngine: ({ savedState }) => createSerpentEngine(savedState),
};

export default serpentGridGame;
