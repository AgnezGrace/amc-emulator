import type { FC } from 'react';
import type { AmcGameDefinition, AmcGameEngine, AmcInputState } from '../../types/amc';
import { amcAudio } from '../../core/audioSynth';
import {
  BLOCK_COLS,
  BLOCK_ROWS,
  clearCompletedRows,
  createBlockStackWorld,
  deserializeBlockStackWorld,
  rotateShapeMatrix,
  serializeBlockStackWorld,
  stepBlockStackWorld,
} from './engine';
import { renderBlockStackMainCanvas } from './renderer';
import type { BlockSoundEvent, ShapeMatrix } from './types';

export { BLOCK_COLS, BLOCK_ROWS, clearCompletedRows, rotateShapeMatrix, type ShapeMatrix };

const BlockStackIcon: FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={`pointer-events-none ${className}`} aria-hidden="true">
    <rect x="24" y="10" width="14" height="14" rx="3" fill="#8B5CF6" />
    <rect x="26" y="12" width="6" height="3" rx="1" fill="#DDD6FE" />
    <rect x="10" y="25" width="14" height="14" rx="3" fill="#06B6D4" />
    <rect x="12" y="27" width="6" height="3" rx="1" fill="#A5F3FC" />
    <rect x="25" y="25" width="14" height="14" rx="3" fill="#2563EB" />
    <rect x="27" y="27" width="6" height="3" rx="1" fill="#93C5FD" />
    <rect x="40" y="25" width="14" height="14" rx="3" fill="#0EA5E9" />
    <rect x="42" y="27" width="6" height="3" rx="1" fill="#BAE6FD" />
    <rect x="10" y="40" width="14" height="14" rx="3" fill="#10B981" />
    <rect x="12" y="42" width="6" height="3" rx="1" fill="#A7F3D0" />
    <rect x="25" y="40" width="14" height="14" rx="3" fill="#38BDF8" />
    <rect x="27" y="42" width="6" height="3" rx="1" fill="#E0F2FE" />
    <rect x="40" y="40" width="14" height="14" rx="3" fill="#F43F5E" />
    <rect x="42" y="42" width="6" height="3" rx="1" fill="#FDA4AF" />
  </svg>
);

function playBlockSound(event: BlockSoundEvent): void {
  switch (event) {
    case 'move':
      amcAudio.playTone(340, 22, 'triangle', 0.032, 370);
      break;
    case 'rotate':
      amcAudio.playTone(480, 38, 'triangle', 0.055, 640);
      break;
    case 'softDrop':
      amcAudio.playTone(210, 18, 'sine', 0.025, 190);
      break;
    case 'hardDrop':
      amcAudio.playTone(170, 55, 'triangle', 0.08, 92);
      break;
    case 'lock':
      amcAudio.playTone(240, 32, 'square', 0.035, 180);
      break;
    case 'clear':
      amcAudio.playTone(540, 65, 'triangle', 0.075, 810);
      break;
    case 'quad':
      amcAudio.score();
      amcAudio.playTone(660, 110, 'triangle', 0.085, 1040);
      break;
    case 'levelUp':
      amcAudio.playTone(587, 90, 'triangle', 0.08, 880);
      break;
    case 'gameOver':
      amcAudio.hit();
      break;
    case 'restart':
      amcAudio.select();
      break;
  }
}

function createBlockStackEngine(saved?: Record<string, unknown>): AmcGameEngine {
  const world = createBlockStackWorld(0, Date.now() & 0xfffffff);
  if (saved) {
    deserializeBlockStackWorld(world, saved);
  }

  return {
    update(dt: number, input: AmcInputState) {
      stepBlockStackWorld(world, dt, input, playBlockSound);
    },

    renderMain(ctx: CanvasRenderingContext2D, width: number, height: number) {
      renderBlockStackMainCanvas(ctx, world, width, height);
    },

    serialize() {
      return serializeBlockStackWorld(world);
    },

    deserialize(state: Record<string, unknown>) {
      return deserializeBlockStackWorld(world, state);
    },

    reset() {
      const best = Math.max(world.highScore, world.score);
      const fresh = createBlockStackWorld(best, (world.rngState + 9973) | 0);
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

const blockStackGame: AmcGameDefinition = {
  id: 'block-stack',
  title: 'Block Stack',
  order: 2,
  consoleModel: 'arcade-rotate',
  playerModes: [1],
  Icon: BlockStackIcon,
  createEngine: ({ savedState }) => createBlockStackEngine(savedState),
};

export default blockStackGame;
