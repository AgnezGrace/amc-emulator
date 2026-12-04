import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FC,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import {
  ALL_AMC_BUTTONS,
  createEmptyButtonRecord,
  type AmcButtonId,
  type AmcGameDefinition,
  type AmcGameEngine,
  type AmcTouchBridge,
  type ConsoleModelId,
  type ControlLayoutConfig,
  type EditableClusterKey,
} from '../types/amc';
import {
  adjustClusterScale,
  adjustLayoutScale,
  clampClusterDeltaToDeck,
  clampLayout,
  createDefaultLayout,
  detectLayoutCollisions,
  getClusterOffset,
  getDefaultDeckHeightPercent,
  getDefaultHudHeightPercent,
  getEffectiveClusterScale,
  loadAutoSave,
  loadSavedLayout,
  persistAutoSave,
  persistLayout,
  setClusterScale,
  setDeckHeightPercent,
  setHudHeightPercent,
  type DeckRectBounds,
} from '../core/layoutEngine';
import { amcAudio } from '../core/audioSynth';
import { DpadControl } from './controls/DpadControl';
import { HorizontalRockerControl } from './controls/HorizontalRockerControl';
import { SettingsDrawer } from './controls/SettingsDrawer';
import {
  HomeIcon,
  JumpIcon,
  PauseIcon,
  RotateCcwIcon,
  RotateCwIcon,
  SprintFireIcon,
} from './icons/AmcIcons';

type ConsoleHostProps = {
  game: AmcGameDefinition;
  playerCount: number;
  onExitHome: () => void;
};

function mapKeyToButton(key: string, model: ConsoleModelId): AmcButtonId | null {
  switch (key) {
    case 'ArrowUp':
    case 'w':
    case 'W':
      return model === 'platformer-deck' ? 'a' : 'up';
    case 'ArrowDown':
    case 's':
    case 'S':
      return 'down';
    case 'ArrowLeft':
    case 'a':
    case 'A':
      return model === 'dual-button' ? 'leftAction' : 'left';
    case 'ArrowRight':
    case 'd':
    case 'D':
      return model === 'dual-button' ? 'rightAction' : 'right';
    case ' ':
    case 'z':
    case 'Z':
    case 'j':
    case 'J':
      if (model === 'arcade-rotate') return 'rotateCw';
      if (model === 'dpad-action' || model === 'single-button') return 'action';
      if (model === 'dual-button') return 'leftAction';
      return 'a';
    case 'x':
    case 'X':
    case 'k':
    case 'K':
      if (model === 'arcade-rotate') return 'rotateCcw';
      if (model === 'dual-button') return 'rightAction';
      return 'b';
    case 'Enter':
      return model === 'single-button' || model === 'dpad-action' ? 'action' : 'start';
    case 'Shift':
      return 'select';
    default:
      return null;
  }
}

function toRectBounds(rect: DOMRect): DeckRectBounds {
  return {
    left: rect.left,
    right: rect.right,
    top: rect.top,
    bottom: rect.bottom,
  };
}

export const ConsoleHost: FC<ConsoleHostProps> = ({ game, playerCount, onExitHome }) => {
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<AmcGameEngine | null>(null);
  const touchBridgeRef = useRef<AmcTouchBridge | null>(null);
  const initialTouchSavedRef = useRef<Record<string, unknown> | undefined>(undefined);
  const loadedGameIdRef = useRef<string | null>(null);

  if (loadedGameIdRef.current !== game.id) {
    loadedGameIdRef.current = game.id;
    initialTouchSavedRef.current = loadAutoSave(game.id);
  }

  const heldRef = useRef<Record<AmcButtonId, boolean>>(createEmptyButtonRecord());
  const queuedJustPressedRef = useRef<Record<AmcButtonId, boolean>>(createEmptyButtonRecord());

  const shellRef = useRef<HTMLDivElement | null>(null);
  const controlDeckRef = useRef<HTMLDivElement | null>(null);

  const [pressedUi, setPressedUi] = useState<Record<AmcButtonId, boolean>>(
    createEmptyButtonRecord
  );
  const [editMode, setEditMode] = useState(false);
  const [touchSettingsOpen, setTouchSettingsOpen] = useState(false);
  const [savedLayout, setSavedLayout] = useState<ControlLayoutConfig>(() =>
    loadSavedLayout(game.consoleModel)
  );
  const [draftLayout, setDraftLayout] = useState<ControlLayoutConfig>(() =>
    loadSavedLayout(game.consoleModel)
  );
  const [selectedCluster, setSelectedCluster] = useState<EditableClusterKey | null>(null);
  const [collidingClusters, setCollidingClusters] = useState<string[]>([]);

  const [dragCluster, setDragCluster] = useState<{
    key: EditableClusterKey;
    startX: number;
    startY: number;
    baseX: number;
    baseY: number;
    deckBounds: DeckRectBounds | null;
    elementBounds: DeckRectBounds;
  } | null>(null);

  const [resizeCluster, setResizeCluster] = useState<{
    key: EditableClusterKey;
    startX: number;
    startY: number;
    baseScale: number;
    baseSpan: number;
  } | null>(null);

  const [seamDrag, setSeamDrag] = useState<{
    target: 'deck' | 'hud';
    startY: number;
    basePercent: number;
    shellHeight: number;
  } | null>(null);

  const [shellTransition, setShellTransition] = useState<'entering' | 'idle' | 'exiting'>(
    'entering'
  );
  const exitTimerRef = useRef<number | null>(null);
  const activeLayout = editMode ? draftLayout : savedLayout;

  const editModeRef = useRef(editMode);
  editModeRef.current = editMode;
  const shellTransitionRef = useRef(shellTransition);
  shellTransitionRef.current = shellTransition;
  const touchSettingsOpenRef = useRef(touchSettingsOpen);
  touchSettingsOpenRef.current = touchSettingsOpen;
  const savedLayoutRef = useRef(savedLayout);
  savedLayoutRef.current = savedLayout;
  const draftLayoutRef = useRef(draftLayout);
  draftLayoutRef.current = draftLayout;

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      setShellTransition('idle');
      return;
    }
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setShellTransition('idle');
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  const getActiveStateCarrier = useCallback((): AmcTouchBridge | null => {
    if (game.TouchView) {
      return touchBridgeRef.current;
    }
    return engineRef.current;
  }, [game.TouchView]);

  const computeLiveCollisions = useCallback((): string[] => {
    const deckEl = controlDeckRef.current;
    if (!deckEl) {
      return [];
    }
    const deckBounds = toRectBounds(deckEl.getBoundingClientRect());
    const moduleRects: Record<string, DeckRectBounds> = {};
    const clusterNodes = deckEl.querySelectorAll<HTMLElement>('[data-control-cluster]');
    clusterNodes.forEach((node) => {
      const key = node.dataset.controlCluster;
      if (key) {
        moduleRects[key] = toRectBounds(node.getBoundingClientRect());
      }
    });

    const obstacles: DeckRectBounds[] = [];
    const obstacleNodes = deckEl.querySelectorAll<HTMLElement>('[data-fixed-obstacle="true"]');
    obstacleNodes.forEach((node) => {
      obstacles.push(toRectBounds(node.getBoundingClientRect()));
    });

    return detectLayoutCollisions(moduleRects, obstacles, deckBounds);
  }, []);

  const syncCollisionState = useCallback((): string[] => {
    const next = computeLiveCollisions();
    setCollidingClusters((prev) => {
      if (prev.length === next.length && prev.every((item, idx) => item === next[idx])) {
        return prev;
      }
      return next;
    });
    return next;
  }, [computeLiveCollisions]);

  useLayoutEffect(() => {
    if (!editMode) {
      setCollidingClusters((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    syncCollisionState();
    const raf = window.requestAnimationFrame(() => {
      syncCollisionState();
    });
    const settledTimer = window.setTimeout(() => {
      syncCollisionState();
    }, 390);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(settledTimer);
    };
  }, [editMode, draftLayout, syncCollisionState]);

  useEffect(() => {
    if (!editMode) return;
    const onResize = (): void => {
      syncCollisionState();
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
    };
  }, [editMode, syncCollisionState]);

  useEffect(() => {
    const loaded = loadSavedLayout(game.consoleModel);
    setSavedLayout(loaded);
    setDraftLayout(loaded);
    setSelectedCluster(null);
    setCollidingClusters([]);
  }, [game.consoleModel]);

  useEffect(() => {
    if (game.TouchView) {
      engineRef.current = null;
    } else {
      const saved = loadAutoSave(game.id);
      engineRef.current = game.createEngine({ playerCount, savedState: saved });
    }
    heldRef.current = createEmptyButtonRecord();
    queuedJustPressedRef.current = createEmptyButtonRecord();
    setPressedUi(createEmptyButtonRecord());
    setEditMode(false);
    setTouchSettingsOpen(false);
    setSelectedCluster(null);
    setCollidingClusters([]);

    const autoSaveInterval = window.setInterval(() => {
      const carrier = game.TouchView ? touchBridgeRef.current : engineRef.current;
      if (carrier) {
        persistAutoSave(game.id, carrier.serialize());
      }
    }, 3000);

    return () => {
      window.clearInterval(autoSaveInterval);
      const carrier = game.TouchView ? touchBridgeRef.current : engineRef.current;
      if (carrier) {
        persistAutoSave(game.id, carrier.serialize());
      }
      engineRef.current = null;
    };
  }, [game, playerCount]);

  const enterEditMode = useCallback((): void => {
    setDraftLayout(savedLayoutRef.current);
    setSelectedCluster(null);
    setEditMode(true);
  }, []);

  const cancelEditMode = useCallback((): void => {
    setDraftLayout(savedLayoutRef.current);
    setSelectedCluster(null);
    setCollidingClusters([]);
    setEditMode(false);
  }, []);

  const confirmEditMode = useCallback((): void => {
    const liveCollisions = syncCollisionState();
    if (liveCollisions.length > 0) {
      amcAudio.alert();
      return;
    }
    const committed = clampLayout(draftLayoutRef.current);
    setSavedLayout(committed);
    setDraftLayout(committed);
    persistLayout(game.consoleModel, committed);
    setSelectedCluster(null);
    setCollidingClusters([]);
    setEditMode(false);
    amcAudio.select();
  }, [game.consoleModel, syncCollisionState]);

  const setButtonState = useCallback((button: AmcButtonId, isDown: boolean): void => {
    if (editModeRef.current) {
      return;
    }
    const prev = heldRef.current[button];
    heldRef.current[button] = isDown;
    if (isDown && !prev) {
      queuedJustPressedRef.current[button] = true;
      amcAudio.haptic(6);
    }
    setPressedUi((curr) => (curr[button] === isDown ? curr : { ...curr, [button]: isDown }));
  }, []);

  useEffect(() => {
    const clearAllInputs = (): void => {
      heldRef.current = createEmptyButtonRecord();
      setPressedUi(createEmptyButtonRecord());
    };

    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        if (touchSettingsOpenRef.current) {
          setTouchSettingsOpen(false);
          return;
        }
        if (editModeRef.current) {
          cancelEditMode();
          return;
        }
      }
      const mapped = mapKeyToButton(e.key, game.consoleModel);
      if (mapped) {
        e.preventDefault();
        setButtonState(mapped, true);
      }
    };

    const handleKeyUp = (e: KeyboardEvent): void => {
      const mapped = mapKeyToButton(e.key, game.consoleModel);
      if (mapped) {
        e.preventDefault();
        setButtonState(mapped, false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', clearAllInputs);
    document.addEventListener('visibilitychange', clearAllInputs);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', clearAllInputs);
      document.removeEventListener('visibilitychange', clearAllInputs);
    };
  }, [cancelEditMode, game.consoleModel, setButtonState]);

  useEffect(() => {
    if (game.TouchView) {
      return () => {
        delete document.body.dataset.gameState;
      };
    }

    let rafId = 0;
    let lastTime = performance.now();

    const syncCanvasSize = (canvas: HTMLCanvasElement): { w: number; h: number } => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
      return { w: rect.width, h: rect.height };
    };

    const frame = (now: number): void => {
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);

      const engine = engineRef.current;
      if (engine) {
        const justPressedSnapshot = createEmptyButtonRecord();
        for (const btn of ALL_AMC_BUTTONS) {
          if (queuedJustPressedRef.current[btn]) {
            justPressedSnapshot[btn] = true;
            queuedJustPressedRef.current[btn] = false;
          }
        }

        if (!editModeRef.current && shellTransitionRef.current !== 'exiting') {
          engine.update(dt, {
            held: heldRef.current,
            justPressed: justPressedSnapshot,
          });
        }

        const status = engine.getStatus();
        if (document.body.dataset.gameState !== status.state) {
          document.body.dataset.gameState = status.state;
        }

        const mainCanvas = mainCanvasRef.current;
        if (mainCanvas) {
          const { w, h } = syncCanvasSize(mainCanvas);
          const ctx = mainCanvas.getContext('2d');
          if (ctx && w > 0 && h > 0) {
            engine.renderMain(ctx, w, h);
          }
        }

        const hudCanvas = hudCanvasRef.current;
        if (hudCanvas && engine.renderTopHud) {
          const { w, h } = syncCanvasSize(hudCanvas);
          const ctx = hudCanvas.getContext('2d');
          if (ctx && w > 0 && h > 0) {
            engine.renderTopHud(ctx, w, h);
          }
        }
      }

      rafId = window.requestAnimationFrame(frame);
    };

    rafId = window.requestAnimationFrame(frame);
    return () => {
      window.cancelAnimationFrame(rafId);
      delete document.body.dataset.gameState;
    };
  }, [game]);

  const updateDraftLayout = useCallback(
    (updater: (curr: ControlLayoutConfig) => ControlLayoutConfig): void => {
      setDraftLayout((prev) => clampLayout(updater(prev)));
    },
    []
  );

  const handleExit = useCallback((): void => {
    if (shellTransitionRef.current === 'exiting') return;
    amcAudio.click();
    const carrier = getActiveStateCarrier();
    if (carrier) {
      persistAutoSave(game.id, carrier.serialize());
    }
    setEditMode(false);
    setTouchSettingsOpen(false);
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      onExitHome();
      return;
    }
    setShellTransition('exiting');
    exitTimerRef.current = window.setTimeout(() => {
      onExitHome();
    }, 420);
  }, [game.id, getActiveStateCarrier, onExitHome]);

  const handleCanvasPointerDown = (e: PointerEvent<HTMLCanvasElement>): void => {
    const engine = engineRef.current;
    if (!engine || editMode) return;
    e.preventDefault();
    const status = engine.getStatus();
    if (status.state === 'gameover') {
      amcAudio.select();
      engine.reset();
      heldRef.current = createEmptyButtonRecord();
      setPressedUi(createEmptyButtonRecord());
      return;
    }
    if (!engine.onPointerDown) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    engine.onPointerDown(nx, ny);
  };

  const handleCanvasPointerMove = (e: PointerEvent<HTMLCanvasElement>): void => {
    const engine = engineRef.current;
    if (!engine?.onPointerMove || editMode) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    engine.onPointerMove(nx, ny);
  };

  const bindActionControl = (btn: AmcButtonId) => ({
    onContextMenu: (e: MouseEvent<HTMLButtonElement>) => e.preventDefault(),
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (editMode || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        setButtonState(btn, true);
        return;
      }
      setButtonState(btn, true);
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      setButtonState(btn, false);
    },
    onPointerCancel: () => setButtonState(btn, false),
    onLostPointerCapture: () => setButtonState(btn, false),
  });

  const model = game.consoleModel;
  const usesTouchSettingsModal = model === 'touch-direct' && Boolean(game.TouchView);
  const deckHeightPercent = activeLayout.deckHeightPercent ?? getDefaultDeckHeightPercent(model);
  const hudHeightPercent = activeLayout.hudHeightPercent ?? getDefaultHudHeightPercent(model);
  const collidingSet = new Set(collidingClusters);
  const hasCollision = collidingClusters.length > 0;

  const renderSeamHandle = (target: 'deck' | 'hud') => {
    if (!editMode) {
      return null;
    }
    const isDraggingSeam = seamDrag?.target === target;
    return (
      <div
        data-testid={target === 'deck' ? 'deck-resize-handle' : 'hud-resize-handle'}
        role="separator"
        aria-orientation="horizontal"
        aria-label={target === 'deck' ? 'Resize game screen and control deck' : 'Resize top display'}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.preventDefault();
          const shellRect = shellRef.current?.getBoundingClientRect();
          if (!shellRect || shellRect.height <= 0) return;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            return;
          }
          setSeamDrag({
            target,
            startY: e.clientY,
            basePercent: target === 'deck' ? deckHeightPercent : hudHeightPercent,
            shellHeight: shellRect.height,
          });
        }}
        onPointerMove={(e) => {
          if (!seamDrag || seamDrag.target !== target) return;
          e.stopPropagation();
          const dy = e.clientY - seamDrag.startY;
          const deltaPercent = (dy / seamDrag.shellHeight) * 100;
          if (target === 'deck') {
            updateDraftLayout((curr) =>
              setDeckHeightPercent(curr, seamDrag.basePercent - deltaPercent)
            );
          } else {
            updateDraftLayout((curr) =>
              setHudHeightPercent(curr, seamDrag.basePercent + deltaPercent)
            );
          }
        }}
        onPointerUp={() => setSeamDrag(null)}
        onPointerCancel={() => setSeamDrag(null)}
        className="h-3.5 -my-1.5 w-full shrink-0 flex items-center justify-center cursor-ns-resize touch-none select-none z-30 group"
      >
        <span
          className={`h-1.5 rounded-full transition-all pointer-events-none ${
            isDraggingSeam
              ? 'w-16 bg-[#2563EB] shadow-[0_0_0_3px_rgba(37,99,235,0.2)]'
              : 'w-12 bg-[#60A5FA]/80 group-hover:w-14 group-hover:bg-[#2563EB]'
          }`}
        />
      </div>
    );
  };

  const renderEditableCluster = (
    clusterKey: EditableClusterKey,
    children: ReactNode,
    className = ''
  ) => {
    const offset = getClusterOffset(activeLayout, clusterKey);
    const clusterScale = getEffectiveClusterScale(activeLayout, clusterKey);
    const isDragging = dragCluster?.key === clusterKey;
    const isResizing = resizeCluster?.key === clusterKey;
    const isSelected = editMode && selectedCluster === clusterKey;
    const isColliding = editMode && collidingSet.has(clusterKey);

    let editVisualClass = '';
    if (editMode) {
      if (isColliding) {
        editVisualClass =
          'cursor-grab z-30 rounded-2xl outline-2 outline-solid outline-[#E11D48] outline-offset-[3px] bg-[#F43F5E]/[0.16] shadow-[0_0_0_3px_rgba(244,63,94,0.18)]';
      } else if (isDragging || isResizing) {
        editVisualClass =
          'cursor-grabbing z-30 rounded-2xl outline-2 outline-solid outline-[#2563EB] outline-offset-[4px] bg-[#2563EB]/[0.09] shadow-[0_10px_24px_-8px_rgba(37,99,235,0.3)]';
      } else if (isSelected) {
        editVisualClass =
          'cursor-grab z-20 rounded-2xl outline-2 outline-solid outline-[#2563EB] outline-offset-[3px] bg-[#2563EB]/[0.06]';
      } else {
        editVisualClass =
          'cursor-grab z-10 rounded-2xl outline-[1.5px] outline-dashed outline-[#2563EB]/55 outline-offset-[3px] bg-[#2563EB]/[0.03]';
      }
    }

    return (
      <div
        data-control-cluster={clusterKey}
        data-colliding={isColliding ? 'true' : 'false'}
        data-selected={isSelected ? 'true' : 'false'}
        style={{
          transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${clusterScale})`,
        }}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (!editMode) return;
          e.stopPropagation();
          e.preventDefault();
          setSelectedCluster(clusterKey);
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            return;
          }
          const elRect = e.currentTarget.getBoundingClientRect();
          const deckRect = controlDeckRef.current?.getBoundingClientRect() ?? null;
          setDragCluster({
            key: clusterKey,
            startX: e.clientX,
            startY: e.clientY,
            baseX: offset.x,
            baseY: offset.y,
            deckBounds: deckRect ? toRectBounds(deckRect) : null,
            elementBounds: toRectBounds(elRect),
          });
        }}
        onPointerMove={(e) => {
          if (!editMode || !dragCluster || dragCluster.key !== clusterKey) return;
          e.stopPropagation();
          const rawDx = e.clientX - dragCluster.startX;
          const rawDy = e.clientY - dragCluster.startY;
          const delta = dragCluster.deckBounds
            ? clampClusterDeltaToDeck(
                dragCluster.deckBounds,
                dragCluster.elementBounds,
                rawDx,
                rawDy,
                4
              )
            : { x: Math.round(rawDx), y: Math.round(rawDy) };
          updateDraftLayout((curr) => ({
            ...curr,
            [clusterKey]: {
              x: dragCluster.baseX + delta.x,
              y: dragCluster.baseY + delta.y,
            },
          }));
        }}
        onPointerUp={() => setDragCluster(null)}
        onPointerCancel={() => setDragCluster(null)}
        className={`relative select-none touch-none ${
          editMode ? '' : 'transition-transform duration-150'
        } ${editVisualClass} ${className}`}
      >
        {children}

        {editMode && (
          <button
            type="button"
            aria-label={`Resize ${clusterKey}`}
            data-resize-handle={clusterKey}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setSelectedCluster(clusterKey);
              const parentRect = e.currentTarget.parentElement?.getBoundingClientRect();
              const span = parentRect
                ? Math.max(48, Math.hypot(parentRect.width, parentRect.height))
                : 88;
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                return;
              }
              setResizeCluster({
                key: clusterKey,
                startX: e.clientX,
                startY: e.clientY,
                baseScale: clusterScale,
                baseSpan: span,
              });
            }}
            onPointerMove={(e) => {
              if (!resizeCluster || resizeCluster.key !== clusterKey) return;
              e.stopPropagation();
              const dx = e.clientX - resizeCluster.startX;
              const dy = e.clientY - resizeCluster.startY;
              const deltaScale = (dx + dy) / (resizeCluster.baseSpan * 1.15);
              updateDraftLayout((curr) =>
                setClusterScale(curr, clusterKey, resizeCluster.baseScale + deltaScale)
              );
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              setResizeCluster(null);
            }}
            onPointerCancel={(e) => {
              e.stopPropagation();
              setResizeCluster(null);
            }}
            className={`absolute -bottom-2 -right-2 w-5 h-5 rounded-full border-2 border-white shadow-md flex items-center justify-center cursor-nwse-resize touch-none z-40 ${
              isColliding
                ? 'bg-[#E11D48]'
                : isSelected || isResizing
                  ? 'bg-[#2563EB] scale-110'
                  : 'bg-[#60A5FA]'
            }`}
          >
            <span className="w-1.5 h-1.5 rounded-full bg-white pointer-events-none" />
          </button>
        )}
      </div>
    );
  };

  const renderHomeButton = (sizeClass = 'w-10 h-10', fixedObstacle = false) => (
    <button
      type="button"
      aria-label="Home"
      data-fixed-obstacle={fixedObstacle ? 'true' : undefined}
      onContextMenu={(e) => e.preventDefault()}
      onClick={handleExit}
      className={`${sizeClass} amc-keycap amc-key-press rounded-full border border-[#CBD5E1] text-[#334155] hover:text-[#2563EB] hover:border-[#93C5FD] flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer`}
    >
      <HomeIcon className="text-[22px]" />
    </button>
  );

  const renderAbModules = () => (
    <div className="flex items-center gap-2.5 shrink-0 select-none touch-none">
      {renderEditableCluster(
        'auxCluster',
        <button
          type="button"
          aria-label="B"
          {...bindActionControl('b')}
          className={`amc-keycap amc-key-press w-[60px] h-[60px] rounded-full border border-[#CBD5E1] text-[#0F172A] text-[22px] font-semibold flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
            pressedUi.b ? 'amc-key-active bg-[#DBEAFE] text-[#2563EB]' : ''
          }`}
        >
          <span className="pointer-events-none select-none">B</span>
        </button>,
        'mt-9'
      )}
      {renderEditableCluster(
        'rightCluster',
        <button
          type="button"
          aria-label="A"
          {...bindActionControl('a')}
          className={`amc-keycap-accent amc-key-press w-[60px] h-[60px] rounded-full text-white text-[22px] font-semibold flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
            pressedUi.a ? 'amc-key-active' : ''
          }`}
        >
          <span className="pointer-events-none select-none">A</span>
        </button>,
        'mb-9'
      )}
    </div>
  );

  const renderRotateModules = () => (
    <div className="flex items-center gap-2.5 shrink-0 select-none touch-none">
      {renderEditableCluster(
        'auxCluster',
        <button
          type="button"
          aria-label="Rotate counter-clockwise"
          {...bindActionControl('rotateCcw')}
          className={`amc-keycap amc-key-press w-[58px] h-[58px] rounded-full border border-[#CBD5E1] text-[#1E293B] flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
            pressedUi.rotateCcw ? 'amc-key-active bg-[#DBEAFE] text-[#2563EB]' : ''
          }`}
        >
          <RotateCcwIcon className="text-[28px]" />
        </button>,
        'mt-8'
      )}
      {renderEditableCluster(
        'rightCluster',
        <button
          type="button"
          aria-label="Rotate clockwise"
          {...bindActionControl('rotateCw')}
          className={`amc-keycap-accent amc-key-press w-[58px] h-[58px] rounded-full text-white flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
            pressedUi.rotateCw ? 'amc-key-active' : ''
          }`}
        >
          <RotateCwIcon className="text-[28px]" />
        </button>,
        'mb-8'
      )}
    </div>
  );

  const renderSelectPill = () => (
    <button
      type="button"
      aria-label="SELECT"
      {...bindActionControl('select')}
      className="flex flex-col items-center gap-1.5 min-w-[54px] py-1 select-none touch-none focus-visible:outline-2 focus-visible:outline-[#2563EB] amc-key-press"
    >
      <span
        className={`amc-keycap w-12 h-3 rounded-full block border border-[#CBD5E1] transition-colors pointer-events-none ${
          pressedUi.select ? 'bg-[#DBEAFE] border-[#60A5FA]' : ''
        }`}
      />
      <span className="text-[9px] tracking-[0.22em] text-[#475569] font-semibold pointer-events-none select-none">
        SELECT
      </span>
    </button>
  );

  const renderStartPill = () => (
    <button
      type="button"
      aria-label="START"
      {...bindActionControl('start')}
      className="flex flex-col items-center gap-1.5 min-w-[54px] py-1 select-none touch-none focus-visible:outline-2 focus-visible:outline-[#2563EB] amc-key-press"
    >
      <span
        className={`amc-keycap w-12 h-3 rounded-full block border border-[#CBD5E1] transition-colors pointer-events-none ${
          pressedUi.start ? 'bg-[#DBEAFE] border-[#60A5FA]' : ''
        }`}
      />
      <span className="text-[9px] tracking-[0.22em] text-[#475569] font-semibold pointer-events-none select-none">
        START
      </span>
    </button>
  );

  const settingsElement = (
    direction: 'left' | 'up' | 'down',
    surfaceTone: 'dark-deck' | 'light-canvas' = 'dark-deck',
    fixedObstacle = false
  ) => (
    <div data-fixed-obstacle={fixedObstacle ? 'true' : undefined} className="inline-flex items-center">
      <SettingsDrawer
        surfaceTone={surfaceTone}
        editMode={usesTouchSettingsModal ? touchSettingsOpen : editMode}
        confirmMode={!usesTouchSettingsModal}
        hasCollision={hasCollision}
        expandDirection={direction === 'left' ? 'left' : 'right'}
        tools={
          !usesTouchSettingsModal
            ? {
                mirrored: activeLayout.mirrored,
                onToggleMirror: () => {
                  amcAudio.click();
                  updateDraftLayout((curr) => ({ ...curr, mirrored: !curr.mirrored }));
                },
                onScaleDown: () => {
                  amcAudio.click();
                  updateDraftLayout((curr) =>
                    selectedCluster
                      ? adjustClusterScale(curr, selectedCluster, -0.08)
                      : adjustLayoutScale(curr, -0.08)
                  );
                },
                onScaleUp: () => {
                  amcAudio.click();
                  updateDraftLayout((curr) =>
                    selectedCluster
                      ? adjustClusterScale(curr, selectedCluster, 0.08)
                      : adjustLayoutScale(curr, 0.08)
                  );
                },
                onReset: () => {
                  amcAudio.click();
                  setSelectedCluster(null);
                  setDraftLayout(createDefaultLayout());
                },
              }
            : undefined
        }
        onToggleEditMode={() => {
          amcAudio.click();
          if (usesTouchSettingsModal) {
            setTouchSettingsOpen((prev) => !prev);
          } else if (editMode) {
            confirmEditMode();
          } else {
            enterEditMode();
          }
        }}
      />
    </div>
  );

  const deckEditBorderClass = editMode
    ? hasCollision
      ? 'border-[#FDA4AF] shadow-[inset_0_0_0_1px_rgba(225,29,72,0.22)]'
      : 'border-[#93C5FD] shadow-[inset_0_0_0_1px_rgba(37,99,235,0.16)]'
    : 'border-[#CBD5E1]/90';

  const handleDeckBackgroundPointerDown = (): void => {
    if (editMode) {
      setSelectedCluster(null);
    }
  };

  const isCollapsed = shellTransition !== 'idle';
  const isExiting = shellTransition === 'exiting';
  const slotMotionClass = seamDrag ? '' : 'amc-module-slot';

  const renderExitVeil = () => (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 bg-[#F4F7FB] transition-opacity duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
        isExiting ? 'opacity-95 delay-[200ms]' : 'opacity-0'
      }`}
    />
  );

  const renderPortraitShell = () => {
    if (model === 'touch-direct') {
      const TouchComponent = game.TouchView;
      return (
        <div
          ref={shellRef}
          className="amc-ceramic-shell w-full h-full rounded-[29px] border border-[#CBD5E1] relative flex flex-col items-center justify-between py-5 px-4 overflow-hidden"
          data-console-model={model}
          data-orientation="portrait"
          data-shell-transition={shellTransition}
        >
          <div
            className={`${slotMotionClass} shrink-0 overflow-hidden ${
              isCollapsed ? 'h-0 opacity-0' : 'h-12 opacity-100'
            }`}
            aria-hidden="true"
          />
          <div
            className={`absolute top-5 left-1/2 -translate-x-1/2 z-30 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              isCollapsed ? '-translate-y-6 opacity-0 pointer-events-none' : 'translate-y-0 opacity-100'
            }`}
          >
            {settingsElement('down', 'light-canvas', false)}
          </div>

          <div
            className={`amc-module-primary w-full flex-1 min-h-0 flex items-center justify-center relative ${
              isExiting ? 'scale-[1.05]' : isCollapsed ? 'scale-[0.94] opacity-0' : 'scale-100 opacity-100'
            }`}
          >
            {TouchComponent ? (
              <div className="w-full h-full flex items-center justify-center">
                <TouchComponent
                  initialSavedState={initialTouchSavedRef.current}
                  layoutScale={activeLayout.scale}
                  editMode={editMode}
                  settingsOpen={touchSettingsOpen}
                  onCloseSettings={() => setTouchSettingsOpen(false)}
                  bridgeRef={touchBridgeRef}
                />
              </div>
            ) : (
              <div
                style={{
                  transform: `scale(${activeLayout.scale})`,
                }}
                className={`amc-screen-well w-full max-w-[328px] aspect-square rounded-[20px] border-[2.5px] border-[#CBD5E1] bg-white overflow-hidden transition-transform ${
                  editMode ? 'outline-2 outline-dashed outline-[#2563EB]' : ''
                }`}
              >
                <canvas
                  ref={mainCanvasRef}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onContextMenu={(e) => e.preventDefault()}
                  className="w-full h-full block touch-none"
                  data-testid="amc-main-canvas"
                />
              </div>
            )}
            {renderExitVeil()}
          </div>

          <div
            className={`${slotMotionClass} shrink-0 flex items-center justify-center ${
              isCollapsed
                ? 'h-0 overflow-hidden translate-y-4 opacity-0 pointer-events-none'
                : 'h-14 py-1 overflow-visible translate-y-0 opacity-100'
            }`}
          >
            {renderHomeButton('w-11 h-11')}
          </div>
        </div>
      );
    }

    if (model === 'platformer-deck') {
      return (
        <div
          ref={shellRef}
          className={`amc-ceramic-shell amc-module-shell w-full h-full rounded-[29px] border border-[#CBD5E1] p-[7px] flex flex-col overflow-hidden ${
            isCollapsed ? 'gap-0' : 'gap-2'
          }`}
          data-console-model={model}
          data-orientation="portrait"
          data-shell-transition={shellTransition}
        >
          <div
            style={{ height: isCollapsed ? '0%' : `${hudHeightPercent}%` }}
            className={`${slotMotionClass} amc-screen-well rounded-full shrink-0 border-[#CBD5E1] bg-white overflow-hidden ${
              isCollapsed
                ? 'min-h-0 border-0 opacity-0 -translate-y-2 pointer-events-none'
                : 'min-h-[34px] border-[2px] opacity-100 translate-y-0'
            }`}
          >
            <canvas
              ref={hudCanvasRef}
              onContextMenu={(e) => e.preventDefault()}
              className="w-full h-full block touch-none"
              data-testid="amc-hud-canvas"
            />
          </div>

          {renderSeamHandle('hud')}

          <div className="amc-module-primary amc-screen-well flex-1 min-h-[120px] rounded-[22px] border-[2.5px] border-[#CBD5E1] bg-white overflow-hidden relative">
            <canvas
              ref={mainCanvasRef}
              onPointerDown={handleCanvasPointerDown}
              onContextMenu={(e) => e.preventDefault()}
              className="w-full h-full block touch-none"
              data-testid="amc-main-canvas"
            />
            {renderExitVeil()}
          </div>

          {renderSeamHandle('deck')}

          <div
            ref={controlDeckRef}
            data-testid="amc-control-deck"
            onPointerDown={handleDeckBackgroundPointerDown}
            style={{ height: isCollapsed ? '0%' : `${deckHeightPercent}%` }}
            className={`${slotMotionClass} amc-control-deck shrink-0 rounded-[23px] relative flex flex-col justify-between gap-1.5 px-3.5 overflow-hidden ${deckEditBorderClass} ${
              isCollapsed
                ? 'min-h-0 py-0 border-0 opacity-0 translate-y-3 pointer-events-none'
                : 'min-h-[168px] py-2.5 border opacity-100 translate-y-0'
            }`}
          >
            <div className="h-10 shrink-0 flex items-center justify-between z-20">
              <button
                type="button"
                aria-label="Pause"
                data-fixed-obstacle="true"
                {...bindActionControl('start')}
                className={`amc-keycap amc-key-press w-10 h-10 rounded-full border border-[#CBD5E1] flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-[#2563EB] ${
                  pressedUi.start
                    ? 'amc-key-active bg-[#DBEAFE] text-[#2563EB]'
                    : 'text-[#334155] hover:text-[#2563EB]'
                }`}
              >
                <PauseIcon className="text-[22px]" />
              </button>

              {settingsElement('left', 'dark-deck', true)}
            </div>

            <div
              className={`flex-1 min-h-0 flex items-center justify-between px-1 ${
                activeLayout.mirrored ? 'flex-row-reverse' : 'flex-row'
              }`}
            >
              {renderEditableCluster(
                'leftCluster',
                <HorizontalRockerControl
                  width={142}
                  height={62}
                  pressed={pressedUi}
                  onButtonChange={setButtonState}
                  disabled={editMode}
                />
              )}
              <div className="flex items-center gap-2.5 shrink-0 select-none touch-none">
                {renderEditableCluster(
                  'auxCluster',
                  <button
                    type="button"
                    aria-label="Sprint and fire"
                    {...bindActionControl('b')}
                    className={`amc-keycap amc-key-press w-[56px] h-[56px] rounded-full border border-[#CBD5E1] text-[#0F172A] flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                      pressedUi.b ? 'amc-key-active bg-[#DBEAFE] text-[#2563EB]' : ''
                    }`}
                  >
                    <SprintFireIcon className="text-[25px]" />
                  </button>,
                  'mt-8'
                )}
                {renderEditableCluster(
                  'rightCluster',
                  <button
                    type="button"
                    aria-label="Jump"
                    {...bindActionControl('a')}
                    className={`amc-keycap-accent amc-key-press w-[64px] h-[64px] rounded-full text-white flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                      pressedUi.a ? 'amc-key-active' : ''
                    }`}
                  >
                    <JumpIcon className="text-[30px]" />
                  </button>,
                  'mb-8'
                )}
              </div>
            </div>

            {renderEditableCluster(
              'metaCluster',
              <div className="flex items-center justify-center">
                {renderHomeButton('w-10 h-10')}
              </div>,
              'w-fit self-center shrink-0'
            )}
          </div>
        </div>
      );
    }

    if (model === 'classic-dual' || model === 'classic-slim') {
      const topRadiusClass = model === 'classic-slim' ? 'rounded-full' : 'rounded-[22px]';
      return (
        <div
          ref={shellRef}
          className={`amc-ceramic-shell amc-module-shell w-full h-full rounded-[29px] border border-[#CBD5E1] p-[7px] flex flex-col overflow-hidden ${
            isCollapsed ? 'gap-0' : 'gap-2'
          }`}
          data-console-model={model}
          data-orientation="portrait"
          data-shell-transition={shellTransition}
        >
          <div
            style={{ height: isCollapsed ? '0%' : `${hudHeightPercent}%` }}
            className={`${slotMotionClass} amc-screen-well ${topRadiusClass} shrink-0 border-[#CBD5E1] bg-white overflow-hidden ${
              isCollapsed
                ? 'min-h-0 border-0 opacity-0 -translate-y-2 pointer-events-none'
                : 'min-h-[34px] border-[2px] opacity-100 translate-y-0'
            }`}
          >
            <canvas
              ref={hudCanvasRef}
              onContextMenu={(e) => e.preventDefault()}
              className="w-full h-full block touch-none"
              data-testid="amc-hud-canvas"
            />
          </div>

          {renderSeamHandle('hud')}

          <div className="amc-module-primary amc-screen-well flex-1 min-h-[120px] rounded-[22px] border-[2.5px] border-[#CBD5E1] bg-white overflow-hidden relative">
            <canvas
              ref={mainCanvasRef}
              onPointerDown={handleCanvasPointerDown}
              onContextMenu={(e) => e.preventDefault()}
              className="w-full h-full block touch-none"
              data-testid="amc-main-canvas"
            />
            {renderExitVeil()}
          </div>

          {renderSeamHandle('deck')}

          <div
            ref={controlDeckRef}
            data-testid="amc-control-deck"
            onPointerDown={handleDeckBackgroundPointerDown}
            style={{ height: isCollapsed ? '0%' : `${deckHeightPercent}%` }}
            className={`${slotMotionClass} amc-control-deck shrink-0 rounded-[23px] relative flex flex-col justify-between gap-1 px-3.5 overflow-hidden ${deckEditBorderClass} ${
              isCollapsed
                ? 'min-h-0 py-0 border-0 opacity-0 translate-y-3 pointer-events-none'
                : 'min-h-[180px] py-2.5 border opacity-100 translate-y-0'
            }`}
          >
            <div className="h-10 shrink-0 flex items-center justify-end z-20">
              {settingsElement('left', 'dark-deck', true)}
            </div>

            <div
              className={`flex-1 min-h-0 flex items-center justify-between px-1 ${
                activeLayout.mirrored ? 'flex-row-reverse' : 'flex-row'
              }`}
            >
              {renderEditableCluster(
                'leftCluster',
                <DpadControl
                  size={126}
                  pressed={pressedUi}
                  onButtonChange={setButtonState}
                  disabled={editMode}
                />
              )}
              {renderAbModules()}
            </div>

            {renderEditableCluster(
              'metaCluster',
              <div className="flex items-center justify-center gap-6">
                {renderSelectPill()}
                {renderHomeButton('w-10 h-10')}
                {renderStartPill()}
              </div>,
              'w-fit self-center shrink-0'
            )}
          </div>
        </div>
      );
    }

    if (model === 'arcade-rotate') {
      return (
        <div
          ref={shellRef}
          className={`amc-ceramic-shell amc-module-shell w-full h-full rounded-[29px] border border-[#CBD5E1] p-[7px] flex flex-col overflow-hidden ${
            isCollapsed ? 'gap-0' : 'gap-2.5'
          }`}
          data-console-model={model}
          data-orientation="portrait"
          data-shell-transition={shellTransition}
        >
          <div className="amc-control-deck flex-1 min-h-[160px] rounded-[23px] border border-[#CBD5E1]/90 p-[5px] flex flex-col overflow-hidden">
            <div className="amc-module-primary amc-screen-well flex-1 min-h-0 rounded-[19px] border border-[#CBD5E1] bg-white overflow-hidden relative">
              <canvas
                ref={mainCanvasRef}
                onPointerDown={handleCanvasPointerDown}
                onContextMenu={(e) => e.preventDefault()}
                className="w-full h-full block touch-none"
                data-testid="amc-main-canvas"
              />
              {renderExitVeil()}
            </div>
            <div
              className={`${slotMotionClass} shrink-0 px-2 flex items-center justify-end gap-2.5 z-20 overflow-hidden ${
                isCollapsed
                  ? 'h-0 opacity-0 translate-y-2 pointer-events-none'
                  : 'h-[52px] opacity-100 translate-y-0'
              }`}
            >
              {settingsElement('left', 'dark-deck', false)}
              {renderHomeButton('w-10 h-10')}
            </div>
          </div>

          {renderSeamHandle('deck')}

          <div
            ref={controlDeckRef}
            data-testid="amc-control-deck"
            onPointerDown={handleDeckBackgroundPointerDown}
            style={{ height: isCollapsed ? '0%' : `${deckHeightPercent}%` }}
            className={`${slotMotionClass} amc-control-deck shrink-0 rounded-[23px] relative flex items-center justify-between px-4 overflow-hidden ${deckEditBorderClass} ${
              activeLayout.mirrored ? 'flex-row-reverse' : 'flex-row'
            } ${
              isCollapsed
                ? 'min-h-0 border-0 opacity-0 translate-y-3 pointer-events-none'
                : 'min-h-[146px] border opacity-100 translate-y-0'
            }`}
          >
            {renderEditableCluster(
              'leftCluster',
              <DpadControl
                size={126}
                pressed={pressedUi}
                onButtonChange={setButtonState}
                disabled={editMode}
              />
            )}
            {renderRotateModules()}
          </div>
        </div>
      );
    }

    return (
      <div
        ref={shellRef}
        className={`amc-ceramic-shell amc-module-shell w-full h-full rounded-[29px] border border-[#CBD5E1] p-[7px] flex flex-col overflow-hidden ${
          isCollapsed ? 'gap-0' : 'gap-2.5'
        }`}
        data-console-model={model}
        data-orientation="portrait"
        data-shell-transition={shellTransition}
      >
        <div className="amc-module-primary amc-screen-well flex-1 min-h-[140px] rounded-[22px] border-[2.5px] border-[#CBD5E1] bg-white overflow-hidden relative">
          <canvas
            ref={mainCanvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onContextMenu={(e) => e.preventDefault()}
            className="w-full h-full block touch-none"
            data-testid="amc-main-canvas"
          />
          {renderExitVeil()}
        </div>

        {renderSeamHandle('deck')}

        <div
          ref={controlDeckRef}
          data-testid="amc-control-deck"
          onPointerDown={handleDeckBackgroundPointerDown}
          style={{ height: isCollapsed ? '0%' : `${deckHeightPercent}%` }}
          className={`${slotMotionClass} amc-control-deck shrink-0 rounded-[23px] relative flex flex-col justify-between gap-1.5 px-4 overflow-hidden ${deckEditBorderClass} ${
            isCollapsed
              ? 'min-h-0 py-0 border-0 opacity-0 translate-y-3 pointer-events-none'
              : 'min-h-[164px] py-2.5 border opacity-100 translate-y-0'
          }`}
        >
          <div className="flex-1 min-h-0 w-full flex items-center justify-center">
            {model === 'dpad-only' &&
              renderEditableCluster(
                'leftCluster',
                <DpadControl
                  size={134}
                  pressed={pressedUi}
                  onButtonChange={setButtonState}
                  disabled={editMode}
                />
              )}

            {model === 'dpad-action' && (
              <div className="w-full grid grid-cols-[1fr_auto_1fr] items-center">
                <div className="flex items-center justify-start pl-1">
                  {activeLayout.mirrored
                    ? renderEditableCluster(
                        'rightCluster',
                        <button
                          type="button"
                          aria-label={game.actionLabel ?? 'Action'}
                          {...bindActionControl('action')}
                          className={`amc-keycap-accent amc-key-press w-[54px] h-[54px] rounded-full text-white flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                            pressedUi.action ? 'amc-key-active' : ''
                          }`}
                        >
                          {game.actionIcon === 'bolt' ? (
                            <SprintFireIcon className="text-[24px] pointer-events-none select-none" />
                          ) : null}
                        </button>
                      )
                    : null}
                </div>
                <div className="flex items-center justify-center">
                  {renderEditableCluster(
                    'leftCluster',
                    <DpadControl
                      size={124}
                      pressed={pressedUi}
                      onButtonChange={setButtonState}
                      disabled={editMode}
                    />
                  )}
                </div>
                <div className="flex items-center justify-end pr-1">
                  {!activeLayout.mirrored
                    ? renderEditableCluster(
                        'rightCluster',
                        <button
                          type="button"
                          aria-label={game.actionLabel ?? 'Action'}
                          {...bindActionControl('action')}
                          className={`amc-keycap-accent amc-key-press w-[54px] h-[54px] rounded-full text-white flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                            pressedUi.action ? 'amc-key-active' : ''
                          }`}
                        >
                          {game.actionIcon === 'bolt' ? (
                            <SprintFireIcon className="text-[24px] pointer-events-none select-none" />
                          ) : null}
                        </button>
                      )
                    : null}
                </div>
              </div>
            )}

            {model === 'single-button' &&
              renderEditableCluster(
                'rightCluster',
                <button
                  type="button"
                  aria-label="Action"
                  {...bindActionControl('action')}
                  className={`amc-keycap-accent amc-key-press w-[106px] h-[106px] rounded-full flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                    pressedUi.action ? 'amc-key-active' : ''
                  }`}
                >
                  <span className="w-8 h-8 rounded-full border-[3px] border-white/55 pointer-events-none" />
                </button>
              )}

            {model === 'dual-button' && (
              <div
                className={`flex items-center justify-center gap-7 ${
                  activeLayout.mirrored ? 'flex-row-reverse' : 'flex-row'
                }`}
              >
                {renderEditableCluster(
                  'leftCluster',
                  <button
                    type="button"
                    aria-label="Left action"
                    {...bindActionControl('leftAction')}
                    className={`amc-keycap amc-key-press w-[94px] h-[94px] rounded-full border border-[#CBD5E1] text-[#334155] flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                      pressedUi.leftAction ? 'amc-key-active bg-[#DBEAFE] text-[#2563EB]' : ''
                    }`}
                  >
                    <svg viewBox="0 0 24 24" fill="currentColor" className="w-8 h-8 pointer-events-none" aria-hidden="true">
                      <path d="M15.5 5.5 9 12l6.5 6.5-1.5 1.5L6 12l8-8 1.5 1.5Z" />
                    </svg>
                  </button>
                )}
                {renderEditableCluster(
                  'rightCluster',
                  <button
                    type="button"
                    aria-label="Right action"
                    {...bindActionControl('rightAction')}
                    className={`amc-keycap-accent amc-key-press w-[94px] h-[94px] rounded-full text-white flex items-center justify-center select-none touch-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] ${
                      pressedUi.rightAction ? 'amc-key-active' : ''
                    }`}
                  >
                    <svg viewBox="0 0 24 24" fill="currentColor" className="w-8 h-8 pointer-events-none" aria-hidden="true">
                      <path d="M8.5 5.5 15 12l-6.5 6.5L10 20l8-8-8-8-1.5 1.5Z" />
                    </svg>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="h-10 shrink-0 flex items-center justify-between z-20">
            {settingsElement('up', 'dark-deck', true)}
            {renderHomeButton('w-10 h-10', true)}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className="w-full h-full relative select-none"
    >
      {renderPortraitShell()}
    </div>
  );
};
