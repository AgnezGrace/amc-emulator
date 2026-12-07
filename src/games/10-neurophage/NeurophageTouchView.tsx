import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FC,
  type PointerEvent,
} from 'react';
import { amcAudio } from '../../core/audioSynth';
import { observeCanvas } from '../../core/canvasSurface';
import { getCortexPlannerRuntime, preloadCortexWasm } from '../../core/cortexPlanner';
import { cortexSlot, readCheckpoint, saveCheckpoint } from '../../core/memoryStore';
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
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const worldRef = useRef<NeurophageWorld | null>(null);
  const runnerRef = useRef<ReturnType<typeof createFixedStepRunner> | null>(null);
  const cacheRef = useRef(createRendererCache());
  const pausedPropRef = useRef(false);
  const cortexRevisionRef = useRef<string | null>(null);
  const persistQueueRef = useRef<Promise<void>>(Promise.resolve());
  const prevOutcomeRecordedRef = useRef(false);
  const settingsTitleId = useId();
  const [muted, setMuted] = useState<boolean>(() => amcAudio.isMuted());

  if (!worldRef.current) {
    const restoredStats = initialSavedState
      ? deserializeNeurophageStats(initialSavedState)
      : null;
    worldRef.current = createNeurophageWorld(0x51f29a3b, restoredStats ?? undefined);
    runnerRef.current = createFixedStepRunner(worldRef.current);
  }

  const persistCortexMemory = useCallback((): void => {
    const world = worldRef.current;
    if (!world) {
      return;
    }
    const payload = world.cortex.toPayload();
    const slot = cortexSlot();
    persistQueueRef.current = persistQueueRef.current
      .then(async () => {
        try {
          cortexRevisionRef.current = await saveCheckpoint(
            slot,
            payload,
            cortexRevisionRef.current
          );
        } catch {
          const latest = await readCheckpoint(slot);
          cortexRevisionRef.current = latest.revision;
          cortexRevisionRef.current = await saveCheckpoint(
            slot,
            payload,
            cortexRevisionRef.current
          );
        }
      })
      .catch(() => {
        // Ignore IndexedDB quota/availability errors to keep gameplay uninterrupted.
      });
  }, []);

  pausedPropRef.current = settingsOpen || editMode;

  useEffect(() => {
    let cancelled = false;
    void preloadCortexWasm().then(() => {
      if (!cancelled && worldRef.current) {
        worldRef.current.bot.lastPlannerRuntime = getCortexPlannerRuntime(
          worldRef.current.cortex.isEnabled()
        );
      }
    });

    const slot = cortexSlot();
    void readCheckpoint(slot)
      .then((checkpoint) => {
        if (cancelled) {
          return;
        }
        cortexRevisionRef.current = checkpoint.revision;
        const world = worldRef.current;
        if (world && checkpoint.payload && !world.cortex.hasObservations()) {
          if (world.cortex.loadPayload(checkpoint.payload)) {
            world.cortex.setEnabled(true);
            world.bot.lastThreatLevel = world.cortex.getThreatLevel();
            world.bot.lastPlannerRuntime = getCortexPlannerRuntime(true);
          }
        }
      })
      .catch(() => {
        // Ignore offline/private storage failures.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const world = worldRef.current;
    if (!world) {
      return;
    }
    world.paused = settingsOpen || editMode;
    document.body.dataset.gameState = mapWorldPhaseToAmcState(world);
  }, [editMode, settingsOpen]);

  // Synchronize native modal <dialog> with settingsOpen, including Safari light-dismiss fallback.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (settingsOpen) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') {
          dialog.showModal();
        } else {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [settingsOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    const handleClose = (): void => {
      dialog.returnValue = '';
      if (settingsOpen) {
        onCloseSettings?.();
      }
    };

    dialog.addEventListener('close', handleClose);

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const isOutside = (e: globalThis.PointerEvent): boolean => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e: globalThis.PointerEvent): void => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e: globalThis.PointerEvent): void => {
        if (pressedOutside && isOutside(e)) {
          dialog.close();
        }
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      return () => {
        dialog.removeEventListener('close', handleClose);
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, [onCloseSettings, settingsOpen]);

  useEffect(() => {
    bridgeRef.current = {
      serialize: () => {
        const w = worldRef.current;
        return w
          ? serializeNeurophageStats(w.stats)
          : serializeNeurophageStats({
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

        if (world.outcomeRecorded !== prevOutcomeRecordedRef.current) {
          prevOutcomeRecordedRef.current = world.outcomeRecorded;
          if (world.outcomeRecorded) {
            persistCortexMemory();
          }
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
      const world = worldRef.current;
      if (world && world.cortex.hasObservations()) {
        persistCortexMemory();
      }
    };
  }, [persistCortexMemory]);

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
    <div className="w-full h-full relative rounded-[22px] overflow-hidden border-[2.5px] border-[#CBD5E1] bg-[#E6EBF2] shadow-[inset_0_2px_8px_rgba(15,23,42,0.12)]">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onContextMenu={(e) => e.preventDefault()}
        data-testid="amc-main-canvas"
        aria-label="Neurophage tactical arena"
        className="w-full h-full block touch-none cursor-crosshair"
      />

      <dialog
        ref={dialogRef}
        aria-labelledby={settingsTitleId}
        data-testid="neurophage-settings-dialog"
        {...({ closedby: 'any' } as Record<string, string>)}
        className="amc-apple-dialog m-auto w-[min(276px,calc(100%-40px))] p-0 border-0 rounded-[26px] bg-[#FFFFFF] text-[#0F172A] shadow-[0_12px_24px_-8px_rgba(0,0,0,0.14)] overflow-hidden"
      >
        <div className="amc-view-enter px-4 pt-4 pb-4 flex flex-col gap-3.5">
          <div className="flex items-center justify-between px-1">
            <h1
              id={settingsTitleId}
              className="text-[17px] font-semibold tracking-[-0.015em] text-[#0F172A]"
            >
              Settings
            </h1>
            <button
              type="button"
              aria-label="Close settings"
              onClick={handleResume}
              className="w-7 h-7 rounded-full bg-[#F1F5F9] text-[#475569] hover:bg-[#E2E8F0] hover:text-[#0F172A] active:scale-95 transition-colors flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer"
            >
              <span className="material-symbols-rounded text-[17px]" aria-hidden="true">
                close
              </span>
            </button>
          </div>

          <div className="rounded-[18px] bg-[#F5F7FA] divide-y divide-[#E6ECF3] overflow-hidden">
            <button
              type="button"
              role="switch"
              aria-checked={!muted}
              onClick={handleToggleMute}
              className="w-full px-3.5 py-3 flex items-center justify-between text-left hover:bg-[#EEF2F7] active:bg-[#E6ECF3] transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#2563EB] cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-[14px] font-medium text-[#0F172A]">
                <span
                  className="material-symbols-rounded text-[19px] text-[#475569]"
                  aria-hidden="true"
                >
                  {muted ? 'volume_off' : 'volume_up'}
                </span>
                <span>Sound</span>
              </span>
              <span
                aria-hidden="true"
                className={`relative inline-flex h-[24px] w-[42px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-200 ${
                  !muted ? 'bg-[#2563EB]' : 'bg-[#CBD5E1]'
                }`}
              >
                <span
                  className={`inline-block h-[20px] w-[20px] rounded-full bg-white shadow-[0_1px_2px_rgba(15,23,42,0.22)] transition-transform duration-200 ${
                    !muted ? 'translate-x-[18px]' : 'translate-x-0'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              onClick={handleRestartFromMenu}
              className="w-full px-3.5 py-3 flex items-center justify-between text-left hover:bg-[#EEF2F7] active:bg-[#E6ECF3] transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#2563EB] cursor-pointer"
            >
              <span className="flex items-center gap-2.5 text-[14px] font-medium text-[#0F172A]">
                <span
                  className="material-symbols-rounded text-[19px] text-[#475569]"
                  aria-hidden="true"
                >
                  restart_alt
                </span>
                <span>Restart Duel</span>
              </span>
              <span
                className="material-symbols-rounded text-[18px] text-[#94A3B8]"
                aria-hidden="true"
              >
                chevron_right
              </span>
            </button>
          </div>

          <button
            type="button"
            autoFocus
            onClick={handleResume}
            className="w-full h-11 rounded-[15px] bg-[#0F172A] hover:bg-[#1E293B] text-white text-[14px] font-semibold tracking-[-0.005em] active:scale-[0.985] transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer"
          >
            Resume
          </button>
        </div>
      </dialog>
    </div>
  );
};
