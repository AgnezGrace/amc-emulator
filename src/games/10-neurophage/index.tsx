import type { FC } from 'react';
import { preloadCortexWasm } from '../../core/cortexPlanner';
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
    <rect x="6" y="6" width="52" height="52" rx="14" fill="#F8FAFC" stroke="#CBD5E1" strokeWidth="1.5" />
    {/* Subtle White Labyrinth corridor architecture */}
    <path
      d="M18 8 V20 H10 M46 8 V24 H56 M10 40 H20 V56 M54 44 H42 V56"
      stroke="#CBD5E1"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Soft ground shadow */}
    <path
      d="M25 32 C25 26, 33 25, 39 29 C43 32, 42 40, 35 42 C28 43, 24 38, 25 32 Z"
      fill="#0F172A"
      fillOpacity="0.22"
    />
    {/* 8 asymmetrical thick-rooted tapering tentacles (no glowing tip dots, no radial symmetry) */}
    <path d="M29.5 29 C24 21, 18 22, 11.5 14.5 C16.5 20.5, 22.5 23, 27.5 31 Z" fill="#090B0F" />
    <path d="M34.5 27.5 C40 20, 44 19, 49.5 12.5 C45.5 19.5, 42 23.5, 37.2 29.8 Z" fill="#090B0F" />
    <path d="M26.5 31.5 C18.5 26, 15.5 31.5, 9.5 27 C15 30, 19 29.5, 26.2 34.4 Z" fill="#0A0C10" />
    <path d="M37 31.2 C44.5 25, 48.5 28.5, 54.5 24 C49 29.2, 44.5 29.8, 37.8 34.2 Z" fill="#0A0C10" />
    <path d="M26.8 35 C19.5 37.5, 17 43.5, 11.5 46 C17.5 41.5, 21.5 39, 28.8 37.2 Z" fill="#090B0F" />
    <path d="M37 34.8 C44.5 37, 47.5 41.5, 53 42.5 C46.8 40.2, 42.5 38.2, 35.8 37.4 Z" fill="#0A0C10" />
    <path d="M29.2 37.2 C24.5 44.5, 23 48, 19.5 53.5 C23.8 47.8, 27 44, 32 38.5 Z" fill="#090B0F" />
    <path d="M33.8 37.5 C38.5 44, 42.5 46.2, 45.8 52 C41.5 45.5, 39.2 42, 36.2 36.8 Z" fill="#0A0C10" />

    {/* Subtle internal crimson veins along proximal tentacle muscles */}
    <path d="M29 29.5 C24 23.5, 19.5 21, 14.5 16.8" stroke="#A6182C" strokeWidth="0.9" strokeOpacity="0.65" strokeLinecap="round" />
    <path d="M36 29.2 C41 24.2, 45.5 27, 50.8 25.4" stroke="#A6182C" strokeWidth="0.9" strokeOpacity="0.6" strokeLinecap="round" />
    <path d="M27.8 35.8 C22.8 38.5, 18.8 41.8, 14.5 44.4" stroke="#A6182C" strokeWidth="0.85" strokeOpacity="0.58" strokeLinecap="round" />
    <path d="M34.6 37.2 C38 42.2, 41 45, 43.5 49" stroke="#A6182C" strokeWidth="0.85" strokeOpacity="0.55" strokeLinecap="round" />

    {/* Asymmetrical, folded obsidian central tissue mass (no eyes, no mechanical ring) */}
    <path
      d="M25.2 31.8 C25.0 26.8, 30.8 24.4, 36.2 26.8 C40.4 28.6, 41.2 34.4, 37.8 38.0 C34.4 41.4, 27.6 40.6, 25.6 36.4 C24.8 34.8, 25.3 33.4, 25.2 31.8 Z"
      fill="#0C0E13"
      stroke="#050608"
      strokeWidth="0.9"
    />
    <path
      d="M27.4 30.6 C28.2 27.8, 32.8 26.8, 35.8 29.2 C38.2 31.2, 37.4 35.6, 33.8 36.8 C30.4 37.8, 26.6 34.4, 27.4 30.6 Z"
      fill="#161920"
    />
    {/* Internal visceral crimson nexus & anterior slit cleft */}
    <ellipse cx="31.4" cy="33.4" rx="2.7" ry="2.1" transform="rotate(-18 31.4 33.4)" fill="#A6182C" fillOpacity="0.62" />
    <path d="M29.4 29.2 C31.2 28.4, 33.4 28.6, 35.0 29.8" stroke="#A6182C" strokeWidth="1.05" strokeLinecap="round" strokeOpacity="0.82" />
    <path d="M27.2 31.8 C28.8 30.2, 30.4 29.8, 31.8 30.2" stroke="#C0C8D6" strokeWidth="0.85" strokeLinecap="round" strokeOpacity="0.28" />
  </svg>
);

function createNeurophageEngine(savedState?: Record<string, unknown>): AmcGameEngine {
  void preloadCortexWasm();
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
