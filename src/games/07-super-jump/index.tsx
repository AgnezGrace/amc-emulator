import { fields, integer, oneOf } from '../../core/saveFields';
import type { FC } from 'react';
import { amcAudio } from '../../core/audioSynth';
import {
  ALL_AMC_BUTTONS,
  createEmptyButtonRecord,
  type AmcGameDefinition,
  type AmcGameEngine,
  type AmcInputState,
} from '../../types/amc';
import { createMarioWorld, stepMarioWorld, type MarioSoundEvent } from './physics';
import { renderMarioMainCanvas, renderMarioTopHud } from './spriteRenderer';
import type { HeroPowerState, MarioWorldState } from './types';

const SuperJumpIcon: FC<{ className?: string }> = ({ className = 'w-12 h-12' }) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    className={`pointer-events-none ${className}`}
    aria-hidden="true"
  >
    <rect x="14" y="14" width="36" height="28" rx="12" fill="currentColor" />
    <rect x="20" y="21" width="24" height="12" rx="6" fill="#FFFFFF" />
    <rect x="25" y="24" width="4.5" height="6" rx="2" fill="currentColor" />
    <rect x="34.5" y="24" width="4.5" height="6" rx="2" fill="currentColor" />
    <path
      d="M16 47L32 39L48 47L44 52L32 46L20 52L16 47Z"
      fill="currentColor"
      opacity="0.86"
    />
  </svg>
);

function playMarioSound(event: MarioSoundEvent): void {
  switch (event) {
    case 'jump':
      amcAudio.playTone(280, 110, 'square', 0.055, 620);
      break;
    case 'coin':
      amcAudio.playTone(988, 65, 'square', 0.055, 1318);
      break;
    case 'bump':
      amcAudio.playTone(150, 60, 'triangle', 0.065, 90);
      break;
    case 'break':
      amcAudio.playTone(220, 85, 'sawtooth', 0.06, 75);
      break;
    case 'stomp':
      amcAudio.playTone(340, 80, 'square', 0.06, 170);
      break;
    case 'kick':
      amcAudio.playTone(460, 75, 'triangle', 0.06, 210);
      break;
    case 'powerup':
      amcAudio.playTone(440, 170, 'triangle', 0.07, 880);
      break;
    case 'fireball':
      amcAudio.playTone(680, 55, 'sawtooth', 0.045, 290);
      break;
    case 'hurt':
      amcAudio.playTone(320, 140, 'sawtooth', 0.07, 110);
      break;
    case 'die':
      amcAudio.playTone(390, 260, 'square', 0.07, 130);
      break;
    case 'flagpole':
      amcAudio.playTone(523, 240, 'triangle', 0.075, 1046);
      break;
    case '1up':
      amcAudio.playTone(660, 190, 'square', 0.065, 1320);
      break;
  }
}

const FIXED_DT = 1 / 60;

function createSuperJumpEngine(saved?: Record<string, unknown>): AmcGameEngine {
  let world: MarioWorldState = createMarioWorld(0);
  let accumulator = 0;
  let pendingPresses = createEmptyButtonRecord();

  const deserialize = (state: Record<string, unknown>): boolean => {
    if (
      typeof state.score !== 'number' ||
      !Number.isFinite(state.score) ||
      typeof state.stageIndex !== 'number' ||
      !Number.isFinite(state.stageIndex)
    ) {
      return false;
    }
    const power: HeroPowerState =
      state.power === 'big' || state.power === 'fire' ? state.power : 'small';
    const safeScore = Math.max(0, Math.floor(state.score));
    world = createMarioWorld(Math.max(0, Math.floor(state.stageIndex)), {
      score: safeScore,
      highScore:
        typeof state.highScore === 'number' && Number.isFinite(state.highScore)
          ? Math.max(safeScore, Math.floor(state.highScore))
          : safeScore,
      coins:
        typeof state.coins === 'number' && Number.isFinite(state.coins)
          ? Math.max(0, Math.floor(state.coins))
          : 0,
      lives:
        typeof state.lives === 'number' && Number.isFinite(state.lives)
          ? Math.max(1, Math.min(9, Math.floor(state.lives)))
          : 3,
      power,
    });
    accumulator = 0;
    pendingPresses = createEmptyButtonRecord();
    return true;
  };

  const reset = (): void => {
    world = createMarioWorld(0, {
      score: 0,
      highScore: world.highScore,
      coins: 0,
      lives: 3,
      power: 'small',
    });
    accumulator = 0;
    pendingPresses = createEmptyButtonRecord();
  };

  if (saved) {
    deserialize(saved);
  }

  return {
    update(dt: number, input: AmcInputState) {
      accumulator = Math.min(accumulator + dt, FIXED_DT * 4);
      // A display frame can arrive before the next 60 Hz physics step.
      for (const button of ALL_AMC_BUTTONS) {
        pendingPresses[button] ||= input.justPressed[button];
      }
      while (accumulator >= FIXED_DT) {
        stepMarioWorld(world, FIXED_DT, { held: input.held, justPressed: pendingPresses }, playMarioSound);
        for (const button of ALL_AMC_BUTTONS) pendingPresses[button] = false;
        accumulator -= FIXED_DT;
      }
    },

    renderMain(ctx: CanvasRenderingContext2D, width: number, height: number) {
      renderMarioMainCanvas(ctx, world, width, height);
    },

    renderTopHud(ctx: CanvasRenderingContext2D, width: number, height: number) {
      renderMarioTopHud(ctx, world, width, height);
    },

    serialize() {
      return {
        stageIndex: world.stageIndex,
        score: world.score,
        highScore: world.highScore,
        coins: world.coins,
        lives: world.lives,
        power: world.hero.power,
      };
    },

    deserialize,
    reset,

    getStatus() {
      return {
        score: world.score,
        state:
          world.phase === 'gameover'
            ? 'gameover'
            : world.phase === 'paused'
              ? 'paused'
              : 'playing',
      };
    },
  };
}

const superJumpGame: AmcGameDefinition = {
  id: 'super-jump',
  title: 'Aero Dash',
  order: 7,
  consoleModel: 'platformer-deck',
  acceptsSave: fields({ score: integer(), stageIndex: integer() }, {
    highScore: integer(), lives: integer(), coins: integer(), power: oneOf('small', 'big', 'fire'),
  }),
  playerModes: [1],
  Icon: SuperJumpIcon,
  createEngine: ({ savedState }) => createSuperJumpEngine(savedState),
};

export default superJumpGame;
