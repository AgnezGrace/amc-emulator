import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FC,
  type PointerEvent,
} from 'react';
import { amcAudio } from '../../core/audioSynth';
import { observeCanvas } from '../../core/canvasSurface';
import type { AmcTouchViewProps } from '../../types/amc';
import { screenToArena } from './arena';
import {
  createFixedStepRunner,
  createNeurophageWorld,
  handleArenaTap,
  resetNeurophageDuel,
} from './engine';
import { createRendererCache, renderNeurophageWorld } from './renderer';
import { deserializeNeurophageStats, serializeNeurophageStats } from './save';
import type { NeurophageSoundEvent, NeurophageWorld } from './types';

function playNeurophageSound(evt: NeurophageSoundEvent): void {
  switch (evt) {
    case 'tapMove':
      amcAudio.playTone(230, 32, 'sine', 0.032, 165);
      break;
    case 'tapTarget':
      amcAudio.playTone(340, 44, 'triangle', 0.048, 250);
      amcAudio.haptic(6);
      break;
    case 'anchor':
      amcAudio.playTone(150, 22, 'sine', 0.018, 120);
      break;
    case 'prep':
      amcAudio.playTone(185, 55, 'sine', 0.028, 265);
      break;
    case 'strike':
      amcAudio.playTone(320, 68, 'triangle', 0.055, 130);
      break;
    case 'strikeVenom':
      amcAudio.playTone(410, 88, 'sawtooth', 0.055, 160);
      break;
    case 'hitBody':
      amcAudio.playTone(142, 92, 'sawtooth', 0.075, 58);
      amcAudio.haptic(16);
      break;
    case 'hitLimb':
      amcAudio.playTone(240, 62, 'triangle', 0.06, 118);
      amcAudio.haptic(10);
      break;
    case 'limbSever':
      amcAudio.playTone(280, 95, 'sawtooth', 0.072, 82);
      amcAudio.haptic(22);
      break;
    case 'poisonInject':
      amcAudio.playTone(480, 110, 'sine', 0.045, 290);
      break;
    case 'miss':
      amcAudio.playTone(195, 42, 'sine', 0.025, 128);
      break;
    case 'victory':
      amcAudio.playTone(392, 95, 'triangle', 0.06, 523);
      window.setTimeout(() => {
        amcAudio.playTone(523, 140, 'sine', 0.062, 659);
      }, 90);
      break;
    case 'defeat':
      amcAudio.playTone(240, 120, 'sawtooth', 0.065, 145);
      window.setTimeout(() => {
        amcAudio.playTone(155, 180, 'triangle', 0.06, 95);
      }, 110);
      break;
  }
}

function mapWorldPhaseToAmcState(world: NeurophageWorld): 'playing' | 'paused' | 'gameover' {
  if (world.paused) {
    return 'paused';
  }
  if (world.phase === 'victory' || world.phase === 'defeat') {
    return 'gameover';
  }
  return 'playing';
}

export const NeurophageTouchView: FC<AmcTouchViewProps> = ({
  initialSavedState,
  editMode,
  settingsOpen = false,
  onCloseSettings,
  bridgeRef,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const worldRef = useRef<NeurophageWorld | null>(null);
  const runnerRef = useRef<ReturnType<typeof createFixedStepRunner> | null>(null);
  const cacheRef = useRef(createRendererCache());
  const pausedPropRef = useRef(false);
  const [muted, setMuted] = useState<boolean>(() => amcAudio.isMuted());

  if (!worldRef.current) {
    const restoredStats = initialSavedState
      ? deserializeNeurophageStats(initialSavedState)
      : null;
    worldRef.current = createNeurophageWorld(0x51f29a3b, restoredStats ?? undefined);
    runnerRef.current = createFixedStepRunner(worldRef.current);
  }

  pausedPropRef.current = settingsOpen || editMode;

  useEffect(() => {
    const world = worldRef.current;
    if (!world) {
      return;
    }
    world.paused = settingsOpen || editMode;
    document.body.dataset.gameState = mapWorldPhaseToAmcState(world);
  }, [editMode, settingsOpen]);

  useEffect(() => {
    bridgeRef.current = {
      serialize: () => {
        const w = worldRef.current;
        return w ? serializeNeurophageStats(w.stats) : serializeNeurophageStats({
          wins: 0,
          losses: 0,
          bestStreak: 0,
          currentStreak: 0,
          duelsPlayed: 0,
        });
      },
      deserialize: (state) => {
        const stats = deserializeNeurophageStats(state);
        if (!stats || !worldRef.current) {
          return false;
        }
        worldRef.current.stats = stats;
        return true;
      },
      reset: () => {
        if (!worldRef.current || !runnerRef.current) {
          return;
        }
        resetNeurophageDuel(worldRef.current);
        runnerRef.current.resetAccumulator();
        document.body.dataset.gameState = mapWorldPhaseToAmcState(worldRef.current);
      },
      getStatus: () => {
        const w = worldRef.current;
        if (!w) {
          return { score: 0, state: 'playing' };
        }
        return {
          score: w.stats.wins,
          state: mapWorldPhaseToAmcState(w),
        };
      },
    };

    return () => {
      bridgeRef.current = null;
    };
  }, [bridgeRef]);

  useEffect(() => {
    const surface = observeCanvas(canvasRef.current);
    if (!surface) {
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();

    const frame = (now: number): void => {
      const rawDt = Math.max(0, (now - lastTime) / 1000);
      lastTime = now;

      const world = worldRef.current;
      const runner = runnerRef.current;
      if (world && runner) {
        world.paused = pausedPropRef.current;
        if (!world.paused) {
          runner.step(rawDt);
        }

        if (world.soundQueue.length > 0) {
          for (let i = 0; i < world.soundQueue.length; i += 1) {
            playNeurophageSound(world.soundQueue[i]);
          }
          world.soundQueue.length = 0;
        }

        const nextGameState = mapWorldPhaseToAmcState(world);
        if (document.body.dataset.gameState !== nextGameState) {
          document.body.dataset.gameState = nextGameState;
        }

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        surface.draw(
          (ctx, w, h) => renderNeurophageWorld(ctx, w, h, world, cacheRef.current),
          dpr,
          !world.paused
        );
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      surface.disconnect();
      delete document.body.dataset.gameState;
    };
  }, []);

  const handlePointerDown = useCallback((e: PointerEvent<HTMLCanvasElement>): void => {
    if (pausedPropRef.current) {
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    e.preventDefault();
    const world = worldRef.current;
    if (!world) {
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;
    const arenaPoint = screenToArena(
      localX,
      localY,
      rect.width,
      rect.height,
      world.arenaWidth,
      world.arenaHeight
    );
    handleArenaTap(world, arenaPoint.x, arenaPoint.y);
  }, []);

  const handleRestartFromMenu = useCallback((): void => {
    amcAudio.select();
    if (worldRef.current && runnerRef.current) {
      resetNeurophageDuel(worldRef.current);
      runnerRef.current.resetAccumulator();
    }
    onCloseSettings?.();
  }, [onCloseSettings]);

  const handleToggleMute = useCallback((): void => {
    const next = !muted;
    amcAudio.setMuted(next);
    setMuted(next);
    if (!next) {
      amcAudio.click();
    }
  }, [muted]);

  const handleResume = useCallback((): void => {
    amcAudio.click();
    onCloseSettings?.();
  }, [onCloseSettings]);

  return (
    <div className="w-full h-full relative rounded-[22px] overflow-hidden border-[2.5px] border-[#1E2430] bg-[#0B0E13] shadow-[inset_0_2px_10px_rgba(0,0,0,0.45)]">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onContextMenu={(e) => e.preventDefault()}
        data-testid="amc-main-canvas"
        aria-label="Neurophage tactical arena"
        className="w-full h-full block touch-none cursor-crosshair"
      />

      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Paused"
          className="absolute inset-0 z-30 bg-[#0B0E13]/82 flex items-center justify-center p-6"
        >
          <div className="w-full max-w-[236px] rounded-[20px] border border-[#2B3342] bg-[#141922] p-5 flex flex-col gap-3 shadow-2xl">
            <div className="text-center text-sm font-semibold tracking-[0.14em] text-[#E2E8F0] pb-1">
              PAUSED
            </div>

            <button
              type="button"
              onClick={handleResume}
              className="w-full h-11 rounded-xl bg-[#E2E8F0] text-[#0F172A] text-sm font-semibold tracking-wide transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E2E8F0] cursor-pointer"
            >
              Resume
            </button>

            <button
              type="button"
              onClick={handleRestartFromMenu}
              className="w-full h-11 rounded-xl border border-[#333D4F] bg-[#1C2330] text-[#E2E8F0] text-sm font-medium tracking-wide transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E2E8F0] cursor-pointer"
            >
              Restart Duel
            </button>

            <button
              type="button"
              onClick={handleToggleMute}
              className="w-full h-11 rounded-xl border border-[#333D4F] bg-[#1C2330] text-[#CBD5E1] text-sm font-medium tracking-wide transition-transform active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E2E8F0] cursor-pointer"
            >
              {muted ? 'Sound: Off' : 'Sound: On'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
