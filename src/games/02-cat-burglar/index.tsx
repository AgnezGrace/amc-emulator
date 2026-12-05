import { fields, integer, finite, list, oneOf } from '../../core/saveFields';
import type { FC } from 'react';
import { amcAudio } from '../../core/audioSynth';
import {
  ALL_AMC_BUTTONS,
  createEmptyButtonRecord,
  type AmcGameDefinition,
  type AmcGameEngine,
  type AmcInputState,
} from '../../types/amc';
import {
  createCatBurglarWorld,
  deserializeCatBurglar,
  getEncumbranceStats,
  getFlashlightCone,
  getHaulMultiplier,
  isPointInFlashlight,
  serializeCatBurglar,
  stepCatBurglar,
} from './engine';
import {
  createAmcFelineEngine,
  createDefaultFelineBodyPlan,
  stepAmcFelineEngine,
} from './amcFelineEngine';
import { pickFelineCoat } from './felineCoats';
import { renderCatMainCanvas, renderCatTopHud } from './renderer';
import type { CatBurglarWorld, CatSoundEvent } from './types';

export {
  createCatBurglarWorld,
  deserializeCatBurglar,
  getEncumbranceStats,
  getFlashlightCone,
  getHaulMultiplier,
  isPointInFlashlight,
  serializeCatBurglar,
  stepCatBurglar,
};

const FIXED_DT = 1 / 60;

function playSoundEvent(evt: CatSoundEvent): void {
  switch (evt) {
    case 'jump':
      amcAudio.playTone(340, 68, 'triangle', 0.055, 560);
      break;
    case 'landSoft':
      amcAudio.playTone(170, 32, 'sine', 0.03, 110);
      break;
    case 'landHeavy':
      amcAudio.playTone(135, 78, 'triangle', 0.07, 68);
      amcAudio.haptic(10);
      break;
    case 'pickup':
      amcAudio.playTone(580, 62, 'sine', 0.06, 860);
      break;
    case 'bank':
      amcAudio.playTone(520, 75, 'triangle', 0.065, 780);
      setTimeout(() => {
        amcAudio.playTone(780, 110, 'sine', 0.065, 1080);
      }, 65);
      break;
    case 'wobble':
      amcAudio.playTone(740, 48, 'sine', 0.045, 520);
      break;
    case 'shatter':
      amcAudio.playTone(980, 55, 'sawtooth', 0.06, 260);
      setTimeout(() => {
        amcAudio.playTone(620, 90, 'square', 0.05, 160);
      }, 35);
      amcAudio.haptic(18);
      break;
    case 'doorCreak':
      amcAudio.playTone(230, 180, 'sawtooth', 0.05, 310);
      break;
    case 'awake':
      amcAudio.alert();
      break;
    case 'evade':
      amcAudio.playTone(460, 85, 'sine', 0.055, 690);
      break;
    case 'caught':
      amcAudio.hit();
      setTimeout(() => {
        amcAudio.playTone(390, 130, 'sawtooth', 0.07, 170);
      }, 60);
      amcAudio.haptic(26);
      break;
    case 'nightClear':
      amcAudio.playTone(523, 85, 'triangle', 0.065, 659);
      setTimeout(() => amcAudio.playTone(659, 95, 'triangle', 0.065, 784), 80);
      setTimeout(() => amcAudio.playTone(784, 150, 'sine', 0.07, 1046), 165);
      break;
    case 'pause':
      amcAudio.click();
      break;
  }
}

const CatBurglarIcon: FC<{ className?: string }> = ({ className = 'w-11 h-11' }) => (
  <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
    <rect x="6" y="6" width="52" height="52" rx="14" fill="#1E2543" />
    <circle cx="46" cy="18" r="6.5" fill="#FDE047" />
    <circle cx="48.8" cy="16.8" r="5.4" fill="#1E2543" />
    <path d="M18 30 L16 17 L26 24 Z" fill="#EA580C" />
    <path d="M44 30 L46 17 L36 24 Z" fill="#EA580C" />
    <path d="M18.6 26 L18 20.5 L23.2 24.4 Z" fill="#FBCFE8" />
    <path d="M43.4 26 L44 20.5 L38.8 24.4 Z" fill="#FBCFE8" />
    <ellipse cx="31" cy="35" rx="15" ry="12.5" fill="#FB923C" />
    <path d="M16.5 32.5 C21 29 41 29 45.5 32.5 C45 37 40.5 39 36 37.5 C33.5 36.7 32 35.5 31 35.5 C30 35.5 28.5 36.7 26 37.5 C21.5 39 17 37 16.5 32.5 Z" fill="#1E1B4B" />
    <ellipse cx="25" cy="33.5" rx="2.6" ry="2.2" fill="#FDE047" />
    <ellipse cx="37" cy="33.5" rx="2.6" ry="2.2" fill="#FDE047" />
    <ellipse cx="25.2" cy="33.5" rx="0.9" ry="1.8" fill="#0F172A" />
    <ellipse cx="37.2" cy="33.5" rx="0.9" ry="1.8" fill="#0F172A" />
    <circle cx="31" cy="39.5" r="2" fill="#F43F5E" />
    <ellipse cx="39" cy="45" rx="7.5" ry="3.4" fill="#93C5FD" />
    <path d="M46 45 L52 41.5 L51 48.5 Z" fill="#60A5FA" />
  </svg>
);

function sampleCatSurfaceY(world: CatBurglarWorld, worldX: number, refY: number): number {
  let bestY = world.floorY;
  let bestDiff = Math.abs(world.floorY - refY);
  for (const plat of world.platforms) {
    if (worldX >= plat.x && worldX <= plat.x + plat.w) {
      const diff = Math.abs(plat.y - refY);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestY = plat.y;
      }
    }
  }
  return bestDiff <= 4.5 ? bestY : refY;
}

function createEngine(savedState?: Record<string, unknown>): AmcGameEngine {
  let world = createCatBurglarWorld(1, 0);
  if (savedState) {
    deserializeCatBurglar(world, savedState);
  }
  const bodyPlan = createDefaultFelineBodyPlan(pickFelineCoat());
  const createLocomotion = () => createAmcFelineEngine(world.cat.x, world.cat.y, world.cat.facing, undefined, bodyPlan);
  let locomotion = createLocomotion();

  let accumulator = 0;
  const pendingPresses = createEmptyButtonRecord();
  const emptyPresses = createEmptyButtonRecord();

  return {
    update(dt: number, input: AmcInputState): void {
      for (const btn of ALL_AMC_BUTTONS) {
        if (input.justPressed[btn]) {
          pendingPresses[btn] = true;
        }
      }

      accumulator = Math.min(accumulator + dt, 0.12);
      let consumed = false;

      while (accumulator >= FIXED_DT) {
        const stepInput: AmcInputState = {
          held: input.held,
          justPressed: consumed ? emptyPresses : pendingPresses,
        };
        const wasGameOver = world.status === 'gameover';
        stepCatBurglar(world, FIXED_DT, stepInput);
        if (wasGameOver && world.status === 'playing') bodyPlan.coat = pickFelineCoat();
        if (world.status === 'playing' && world.hitstopTimer <= 0) {
          stepAmcFelineEngine(locomotion, FIXED_DT, {
            x: world.cat.x,
            y: world.cat.y,
            vx: world.cat.vx,
            vy: world.cat.vy,
            facing: world.cat.facing,
            grounded: world.cat.grounded,
            sneaking: world.cat.sneaking,
            crouching: world.cat.crouching,
            startled: world.cat.startledTimer > 0,
            carriedWeight: world.carriedWeight,
            sampleGroundY: (wx, ry) => sampleCatSurfaceY(world, wx, ry),
          });
        }
        if (!consumed) {
          for (const btn of ALL_AMC_BUTTONS) {
            pendingPresses[btn] = false;
          }
          consumed = true;
        }
        accumulator -= FIXED_DT;
      }

      if (world.soundQueue.length > 0) {
        for (const evt of world.soundQueue) {
          playSoundEvent(evt);
        }
        world.soundQueue.length = 0;
      }
    },

    renderMain(ctx: CanvasRenderingContext2D, width: number, height: number): void {
      renderCatMainCanvas(ctx, width, height, world, locomotion.pose);
    },

    renderTopHud(ctx: CanvasRenderingContext2D, width: number, height: number): void {
      renderCatTopHud(ctx, width, height, world);
    },

    serialize(): Record<string, unknown> {
      return serializeCatBurglar(world);
    },

    deserialize(state: Record<string, unknown>): boolean {
      const ok = deserializeCatBurglar(world, state);
      if (ok) {
        locomotion = createLocomotion();
      }
      return ok;
    },

    reset(): void {
      world = createCatBurglarWorld(1, world.bestScore);
      bodyPlan.coat = pickFelineCoat();
      locomotion = createLocomotion();
      accumulator = 0;
      for (const btn of ALL_AMC_BUTTONS) {
        pendingPresses[btn] = false;
      }
    },

    getStatus() {
      return {
        score: world.score,
        state: world.status,
      };
    },
  };
}

const catBurglarGame: AmcGameDefinition = {
  id: 'cat-burglar',
  title: 'Cat Burglar',
  order: 2,
  consoleModel: 'classic-slim',
  acceptsSave: fields({ night: integer(1), score: integer() }, {
    bestScore: integer(), lives: integer(), bankedCount: integer(), noise: finite, catX: finite, catY: finite,
    foods: list(fields({ id: v => typeof v === 'string', status: oneOf('placed', 'carried', 'banked') }), 256),
    breakables: list(fields({ id: v => typeof v === 'string', state: oneOf('resting', 'wobbling', 'falling', 'shattered') }, { x: finite }), 256),
  }),
  playerModes: [1],
  Icon: CatBurglarIcon,
  createEngine: ({ savedState }) => createEngine(savedState),
};

export default catBurglarGame;
