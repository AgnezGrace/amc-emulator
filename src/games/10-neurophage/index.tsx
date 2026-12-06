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
    <rect x="6" y="6" width="52" height="52" rx="14" fill="#181E2A" />
    <circle cx="32" cy="32" r="20" stroke="#DC2638" strokeWidth="1.4" strokeOpacity="0.62" />
    {/* Soft ground shadow */}
    <ellipse cx="33.5" cy="35" rx="7.5" ry="6.2" fill="#06080D" fillOpacity="0.55" />
    {/* 8 curved spider-symbiote tentacles with crimson tips */}
    <path d="M29 29 Q20 20 14 14" stroke="#0E131B" strokeWidth="3.0" strokeLinecap="round" />
    <path d="M21 21 Q17 17 14 14" stroke="#DC2638" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M35 29 Q44 20 50 14" stroke="#0E131B" strokeWidth="3.0" strokeLinecap="round" />
    <path d="M43 21 Q47 17 50 14" stroke="#DC2638" strokeWidth="1.8" strokeLinecap="round" />

    <path d="M27 31 Q17 26 10 27" stroke="#0E131B" strokeWidth="3.1" strokeLinecap="round" />
    <path d="M18 27 Q13.5 26.5 10 27" stroke="#DC2638" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M37 31 Q47 26 54 27" stroke="#0E131B" strokeWidth="3.1" strokeLinecap="round" />
    <path d="M46 27 Q50.5 26.5 54 27" stroke="#DC2638" strokeWidth="1.8" strokeLinecap="round" />

    <path d="M27 34 Q17 39 11 42" stroke="#0E131B" strokeWidth="3.0" strokeLinecap="round" />
    <path d="M18 38.5 Q14 40.5 11 42" stroke="#DC2638" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M37 34 Q47 39 53 42" stroke="#0E131B" strokeWidth="3.0" strokeLinecap="round" />
    <path d="M46 38.5 Q50 40.5 53 42" stroke="#DC2638" strokeWidth="1.8" strokeLinecap="round" />

    <path d="M29 36 Q22 45 18 52" stroke="#0E131B" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M23.5 44 Q20.5 48.5 18 52" stroke="#DC2638" strokeWidth="1.7" strokeLinecap="round" />
    <path d="M35 36 Q42 45 46 52" stroke="#0E131B" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M40.5 44 Q43.5 48.5 46 52" stroke="#DC2638" strokeWidth="1.7" strokeLinecap="round" />

    {/* Compact glossy obsidian cephalothorax core */}
    <ellipse cx="32" cy="32" rx="6.6" ry="7.4" fill="#131822" stroke="#CBD5E1" strokeWidth="1.1" strokeOpacity="0.65" />
    <ellipse cx="32" cy="30" rx="2.6" ry="2.2" fill="#E6394B" />
    <path d="M28.5 29 C29.5 27.2, 31.5 26.6, 33.5 27.2" stroke="#F8FAFC" strokeWidth="1.3" strokeLinecap="round" strokeOpacity="0.65" />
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
