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
    <rect x="6" y="6" width="52" height="52" rx="14" fill="#181E2B" />
    <circle cx="32" cy="32" r="20" stroke="#DC223A" strokeWidth="1.3" strokeOpacity="0.58" />
    <ellipse cx="33.2" cy="34.6" rx="5.5" ry="4.8" fill="#05070B" fillOpacity="0.58" />
    {/* 8 supple S-curved slimy tentacles with crimson whip tips */}
    <path d="M30 29 C23 22, 19 20, 13 13" stroke="#0E131B" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M21 20 C17.5 18, 15.5 15.5, 13 13" stroke="#DC223A" strokeWidth="1.7" strokeLinecap="round" />
    <path d="M34 29 C41 22, 45 20, 51 13" stroke="#0E131B" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M43 20 C46.5 18, 48.5 15.5, 51 13" stroke="#DC223A" strokeWidth="1.7" strokeLinecap="round" />

    <path d="M28 31 C19 25, 16 30, 9 26" stroke="#0E131B" strokeWidth="2.9" strokeLinecap="round" />
    <path d="M18 28 C14.5 29, 12 27.5, 9 26" stroke="#DC223A" strokeWidth="1.7" strokeLinecap="round" />
    <path d="M36 31 C45 25, 48 30, 55 26" stroke="#0E131B" strokeWidth="2.9" strokeLinecap="round" />
    <path d="M46 28 C49.5 29, 52 27.5, 55 26" stroke="#DC223A" strokeWidth="1.7" strokeLinecap="round" />

    <path d="M28 34 C19 37, 17 42, 10 43" stroke="#0E131B" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M18 40 C15 41.5, 13 42.5, 10 43" stroke="#DC223A" strokeWidth="1.65" strokeLinecap="round" />
    <path d="M36 34 C45 37, 47 42, 54 43" stroke="#0E131B" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M46 40 C49 41.5, 51 42.5, 54 43" stroke="#DC223A" strokeWidth="1.65" strokeLinecap="round" />

    <path d="M30 35 C24 44, 21 46, 17 53" stroke="#0E131B" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M23 45.5 C20.5 48, 19 50.5, 17 53" stroke="#DC223A" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M34 35 C40 44, 43 46, 47 53" stroke="#0E131B" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M41 45.5 C43.5 48, 45 50.5, 47 53" stroke="#DC223A" strokeWidth="1.6" strokeLinecap="round" />

    {/* Tiny compact wet parasite head with 3-eye cluster */}
    <ellipse cx="32" cy="32" rx="4.9" ry="5.5" fill="#111620" stroke="#CBD5E1" strokeWidth="1.0" strokeOpacity="0.58" />
    <ellipse cx="32" cy="30.2" rx="1.9" ry="1.4" fill="#FF334E" />
    <circle cx="29.4" cy="28.8" r="0.8" fill="#FF334E" />
    <circle cx="34.6" cy="28.8" r="0.8" fill="#FF334E" />
    <path d="M29.4 29.8 C30.4 28.4, 32.0 28.0, 33.4 28.6" stroke="#F8FAFC" strokeWidth="1.1" strokeLinecap="round" strokeOpacity="0.72" />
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
