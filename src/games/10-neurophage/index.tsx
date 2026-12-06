import type { FC } from 'react';
import type { AmcGameDefinition, AmcGameEngine, AmcInputState } from '../../types/amc';
import {
  createFixedStepRunner,
  createNeurophageWorld,
  handleArenaTap,
  resetNeurophageDuel,
} from './engine';
import { NeurophageTouchView } from './NeurophageTouchView';
import { createRendererCache, renderNeurophageWorld } from './renderer';
import {
  acceptsNeurophageSave,
  deserializeNeurophageStats,
  serializeNeurophageStats,
} from './save';

const NeurophageIcon: FC<{ className?: string }> = ({ className = 'w-11 h-11' }) => (
  <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
    <rect x="6" y="6" width="52" height="52" rx="14" fill="#12161E" />
    <circle cx="32" cy="33" r="19" stroke="#DC3844" strokeWidth="1.7" strokeOpacity="0.82" />
    <path
      d="M25 27 C19 22, 14 21, 12 16"
      stroke="#A8B5C7"
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    <path
      d="M39 27 C45 22, 50 22, 53 17"
      stroke="#A8B5C7"
      strokeWidth="3.0"
      strokeLinecap="round"
    />
    <path
      d="M22 34 C16 35, 13 38, 10 37"
      stroke="#96A5BA"
      strokeWidth="2.8"
      strokeLinecap="round"
    />
    <path
      d="M42 35 C48 36, 51 39, 54 37"
      stroke="#96A5BA"
      strokeWidth="2.9"
      strokeLinecap="round"
    />
    <path
      d="M25 40 C21 46, 17 48, 15 52"
      stroke="#A8B5C7"
      strokeWidth="2.7"
      strokeLinecap="round"
    />
    <path
      d="M38 41 C42 46, 46 49, 49 52"
      stroke="#A8B5C7"
      strokeWidth="2.8"
      strokeLinecap="round"
    />
    <path
      d="M32 21 C32 16, 33 13, 35 10"
      stroke="#DCE4F0"
      strokeWidth="2.5"
      strokeLinecap="round"
    />
    <circle cx="12" cy="16" r="1.9" fill="#CBD5E1" />
    <circle cx="53" cy="17" r="1.8" fill="#CBD5E1" />
    <circle cx="10" cy="37" r="1.7" fill="#CBD5E1" />
    <circle cx="54" cy="37" r="1.7" fill="#CBD5E1" />
    <circle cx="15" cy="52" r="1.7" fill="#CBD5E1" />
    <circle cx="49" cy="52" r="1.7" fill="#CBD5E1" />
    <circle cx="35" cy="10" r="2.0" fill="#DC3844" />
    <path
      d="M23 26 C27 20, 38 20, 42 27 C46 33, 43 43, 35 44 C28 45, 21 41, 20 34 C19.5 30.5, 20.5 28, 23 26 Z"
      fill="#D7E0EC"
      stroke="#7D8CA3"
      strokeWidth="1.4"
    />
    <ellipse cx="32.5" cy="31" rx="4.6" ry="3.6" fill="#2A3342" />
    <path
      d="M25.5 28.5 C27.5 25.5, 31.5 24.5, 34.5 25.5"
      stroke="#F8FAFC"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeOpacity="0.7"
    />
  </svg>
);

function createNeurophageEngine(savedState?: Record<string, unknown>): AmcGameEngine {
  const stats = savedState ? deserializeNeurophageStats(savedState) : null;
  const world = createNeurophageWorld(0x51f29a3b, stats ?? undefined);
  const runner = createFixedStepRunner(world);
  const cache = createRendererCache();

  return {
    update(dt: number, _input: AmcInputState): void {
      runner.step(dt);
      world.soundQueue.length = 0;
    },

    renderMain(ctx: CanvasRenderingContext2D, width: number, height: number): void {
      renderNeurophageWorld(ctx, width, height, world, cache);
    },

    onPointerDown(nx: number, ny: number): void {
      handleArenaTap(world, nx * world.arenaWidth, ny * world.arenaHeight);
    },

    serialize(): Record<string, unknown> {
      return serializeNeurophageStats(world.stats);
    },

    deserialize(state: Record<string, unknown>): boolean {
      const parsed = deserializeNeurophageStats(state);
      if (!parsed) {
        return false;
      }
      world.stats = parsed;
      return true;
    },

    reset(): void {
      resetNeurophageDuel(world);
      runner.resetAccumulator();
    },

    getStatus() {
      return {
        score: world.stats.wins,
        state: world.paused
          ? 'paused'
          : world.phase === 'victory' || world.phase === 'defeat'
            ? 'gameover'
            : 'playing',
      };
    },
  };
}

const neurophageGame: AmcGameDefinition = {
  id: 'neurophage',
  title: 'Neurophage',
  order: 10,
  consoleModel: 'touch-direct',
  playerModes: [1],
  Icon: NeurophageIcon,
  acceptsSave: acceptsNeurophageSave,
  createEngine: ({ savedState }) => createNeurophageEngine(savedState),
  TouchView: NeurophageTouchView,
};

export default neurophageGame;
