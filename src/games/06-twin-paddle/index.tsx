import { fields, integer } from '../../core/saveFields';
import type { FC } from 'react';
import type { AmcGameDefinition, AmcGameEngine, AmcInputState } from '../../types/amc';
import { amcAudio } from '../../core/audioSynth';
import {
  createTwinPaddleWorld,
  deserializeTwinPaddleWorld,
  releaseStuckBalls,
  serializeTwinPaddleWorld,
  setTwinPaddlePointerTarget,
  stepTwinPaddleWorld,
} from './engine';
import { renderTwinPaddleMainCanvas } from './renderer';
import type { PaddleSoundEvent } from './types';

const TwinPaddleIcon: FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
    <rect x="8" y="12" width="14" height="8" rx="2.5" fill="#06B6D4" />
    <rect x="25" y="12" width="14" height="8" rx="2.5" fill="#8B5CF6" />
    <rect x="42" y="12" width="14" height="8" rx="2.5" fill="#38BDF8" />
    <rect x="16" y="23" width="14" height="8" rx="2.5" fill="#2563EB" />
    <rect x="34" y="23" width="14" height="8" rx="2.5" fill="#10B981" />
    <circle cx="38" cy="38" r="5" fill="#38BDF8" />
    <circle cx="36.5" cy="36.5" r="1.8" fill="#F8FAFC" />
    <rect x="15" y="48" width="34" height="7.5" rx="3.75" fill="#CBD5E1" />
    <rect x="15" y="48" width="8" height="7.5" rx="3.5" fill="#2563EB" />
    <rect x="41" y="48" width="8" height="7.5" rx="3.5" fill="#2563EB" />
  </svg>
);

function playPaddleSound(event: PaddleSoundEvent): void {
  switch (event) {
    case 'wall':
      amcAudio.playTone(300, 24, 'triangle', 0.032, 260);
      break;
    case 'paddle':
      amcAudio.playTone(410, 42, 'triangle', 0.055, 560);
      break;
    case 'brick':
      amcAudio.playTone(580, 52, 'triangle', 0.06, 820);
      break;
    case 'armor':
      amcAudio.playTone(260, 45, 'square', 0.045, 340);
      break;
    case 'powerup':
      amcAudio.playTone(520, 75, 'sine', 0.07, 940);
      break;
    case 'waveClear':
      amcAudio.score();
      amcAudio.playTone(680, 110, 'triangle', 0.08, 1020);
      break;
    case 'lifeLost':
      amcAudio.playTone(230, 110, 'sawtooth', 0.065, 110);
      break;
    case 'gameOver':
      amcAudio.hit();
      break;
    case 'restart':
      amcAudio.select();
      break;
  }
}

function createTwinPaddleEngine(saved?: Record<string, unknown>): AmcGameEngine {
  const world = createTwinPaddleWorld(0, Date.now() & 0xfffffff);
  if (saved) {
    deserializeTwinPaddleWorld(world, saved);
  }

  return {
    update(dt: number, input: AmcInputState) {
      stepTwinPaddleWorld(world, dt, input, playPaddleSound);
    },

    renderMain(ctx: CanvasRenderingContext2D, width: number, height: number) {
      renderTwinPaddleMainCanvas(ctx, world, width, height);
    },

    onPointerDown(nx: number) {
      setTwinPaddlePointerTarget(world, nx);
      releaseStuckBalls(world);
    },

    onPointerMove(nx: number) {
      setTwinPaddlePointerTarget(world, nx);
    },

    serialize() {
      return serializeTwinPaddleWorld(world);
    },

    deserialize(state: Record<string, unknown>) {
      return deserializeTwinPaddleWorld(world, state);
    },

    reset() {
      const best = Math.max(world.highScore, world.score);
      const fresh = createTwinPaddleWorld(best, (world.rngState + 6151) | 0);
      Object.assign(world, fresh);
    },

    getStatus() {
      return {
        score: world.score,
        state: world.gameOver ? 'gameover' : 'playing',
      };
    },
  };
}

const twinPaddleGame: AmcGameDefinition = {
  id: 'twin-paddle',
  title: 'Twin Paddle',
  order: 6,
  consoleModel: 'dual-button',
  acceptsSave: fields({ score: integer() }, { level: integer(1), highScore: integer(), lives: integer() }),
  playerModes: [1],
  Icon: TwinPaddleIcon,
  createEngine: ({ savedState }) => createTwinPaddleEngine(savedState),
};

export default twinPaddleGame;
