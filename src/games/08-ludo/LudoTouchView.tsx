import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FC,
} from 'react';
import type { AmcTouchViewProps } from '../../types/amc';
import { amcAudio } from '../../core/audioSynth';
import {
  applyTokenMove,
  countFinishedTokens,
  createInitialLudoState,
  deserializeLudoState,
  FINISH_PROGRESS,
  getActiveColor,
  getLegalTokenMoves,
  getStepProgressSequence,
  getTokenBoardCoords,
  HOME_COLUMN_COORDS,
  MAIN_TRACK_COORDS,
  PLAYER_ORDER,
  resolveDiceRoll,
  rollFairDie,
  serializeLudoState,
  STAR_TRACK_INDICES,
  START_TRACK_INDEX,
  TOKENS_PER_PLAYER,
  YARD_SLOT_COORDS,
  type BoardCoord,
  type LudoBotTier,
  type LudoColorId,
  type LudoGameState,
  type LudoMoveOption,
} from './ludoLogic';
import { chooseSmartLudoMove } from './ludoAi';
import {
  FactionCrestSvg,
  LUDO_FACTION_THEMES,
  LudoDieFace,
  LudoPawnToken,
} from './LudoAssets';

type ActivePawnMotion = {
  col: number;
  row: number;
  liftPx: number;
  scaleX: number;
  scaleY: number;
};

type CaptureRipple = {
  id: number;
  row: number;
  col: number;
  color: LudoColorId;
};

type ClusterSlotOffset = {
  dx: number;
  dy: number;
  scale: number;
};

function easeInOutSine(t: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * t);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function computeHopKinematics(u: number, arcHeight: number): {
  liftPx: number;
  scaleX: number;
  scaleY: number;
} {
  const clamped = Math.max(0, Math.min(1, u));
  const arc = Math.sin(clamped * Math.PI);
  const liftPx = arc * arcHeight;
  if (clamped < 0.14) {
    const p = Math.sin((clamped / 0.14) * Math.PI);
    return {
      liftPx,
      scaleX: 1 + p * 0.11,
      scaleY: 1 - p * 0.09,
    };
  }
  if (clamped > 0.86) {
    const p = Math.sin(((clamped - 0.86) / 0.14) * Math.PI);
    return {
      liftPx,
      scaleX: 1 + p * 0.13,
      scaleY: 1 - p * 0.11,
    };
  }
  return {
    liftPx,
    scaleX: 1 - arc * 0.05,
    scaleY: 1 + arc * 0.11,
  };
}

function getClusterOffset(index: number, count: number): ClusterSlotOffset {
  if (count <= 1) {
    return { dx: 0, dy: 0, scale: 1 };
  }
  if (count === 2) {
    return index === 0
      ? { dx: -0.22, dy: -0.14, scale: 0.76 }
      : { dx: 0.22, dy: 0.14, scale: 0.76 };
  }
  if (count === 3) {
    const slots: readonly [number, number][] = [
      [0, -0.22],
      [-0.22, 0.18],
      [0.22, 0.18],
    ];
    const [dx, dy] = slots[index % 3];
    return { dx, dy, scale: 0.68 };
  }
  const slots: readonly [number, number][] = [
    [-0.22, -0.2],
    [0.22, -0.2],
    [-0.22, 0.2],
    [0.22, 0.2],
  ];
  const [dx, dy] = slots[index % 4];
  return { dx, dy, scale: 0.62 };
}

function playLudoSound(
  kind: 'roll' | 'roll-tick' | 'hop' | 'capture' | 'home' | 'win' | 'skip',
  stepIndex = 0
): void {
  switch (kind) {
    case 'roll':
      amcAudio.playTone(300, 36, 'triangle', 0.04, 460);
      break;
    case 'roll-tick':
      amcAudio.playTone(380 + (stepIndex % 3) * 45, 18, 'triangle', 0.022, 320);
      break;
    case 'hop': {
      const pitch = 430 + Math.min(stepIndex, 6) * 28;
      amcAudio.playTone(pitch, 38, 'sine', 0.042, pitch + 75);
      break;
    }
    case 'capture':
      amcAudio.playTone(220, 105, 'sawtooth', 0.06, 115);
      amcAudio.playTone(580, 120, 'triangle', 0.05, 840);
      break;
    case 'home':
      amcAudio.playTone(587, 125, 'triangle', 0.065, 880);
      break;
    case 'win':
      amcAudio.playTone(523, 190, 'triangle', 0.08, 784);
      break;
    case 'skip':
      amcAudio.playTone(240, 85, 'sine', 0.038, 175);
      break;
  }
}

function getStartArrowDirection(color: LudoColorId): string {
  switch (color) {
    case 'cobalt':
      return 'north';
    case 'crimson':
      return 'east';
    case 'emerald':
      return 'south';
    case 'amber':
      return 'west';
  }
}

export const LudoTouchView: FC<AmcTouchViewProps> = ({
  initialSavedState,
  layoutScale,
  editMode,
  settingsOpen = false,
  onCloseSettings,
  bridgeRef,
}) => {
  const [gameState, setGameState] = useState<LudoGameState>(() => {
    if (initialSavedState) {
      const restored = deserializeLudoState(initialSavedState);
      if (restored) {
        return restored;
      }
    }
    return createInitialLudoState('cobalt', 3, false);
  });

  const [rollingVisual, setRollingVisual] = useState<number | null>(null);
  const [displayDice, setDisplayDice] = useState<number>(gameState.diceValue ?? 6);
  const [diceLandKey, setDiceLandKey] = useState<number>(0);
  const [statusCue, setStatusCue] = useState<'none' | 'extra' | 'triple-six' | 'no-move' | 'capture'>('none');
  const [activeMotions, setActiveMotions] = useState<Record<string, ActivePawnMotion>>({});
  const [captureRipple, setCaptureRipple] = useState<CaptureRipple | null>(null);
  const [isBusy, setIsBusy] = useState<boolean>(false);

  const timersRef = useRef<number[]>([]);
  const activeRafRef = useRef<number | null>(null);
  const rippleIdRef = useRef<number>(1);
  const stateRef = useRef<LudoGameState>(gameState);
  stateRef.current = gameState;

  const clearScheduledTimers = useCallback((): void => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    if (activeRafRef.current !== null) {
      window.cancelAnimationFrame(activeRafRef.current);
      activeRafRef.current = null;
    }
  }, []);

  const schedule = useCallback((fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
  }, []);

  const runRafLoop = useCallback(
    (onFrame: (elapsedMs: number) => boolean, onDone: () => void): void => {
      if (activeRafRef.current !== null) {
        window.cancelAnimationFrame(activeRafRef.current);
        activeRafRef.current = null;
      }
      const start = performance.now();
      const tick = (now: number): void => {
        activeRafRef.current = null;
        const active = onFrame(Math.max(0, now - start));
        if (active) {
          activeRafRef.current = window.requestAnimationFrame(tick);
        } else {
          onDone();
        }
      };
      activeRafRef.current = window.requestAnimationFrame(tick);
    },
    []
  );

  useEffect(() => {
    return () => {
      clearScheduledTimers();
    };
  }, [clearScheduledTimers]);

  const startFreshMatch = useCallback(
    (
      nextHumanColor: LudoColorId = stateRef.current.humanColor,
      nextBotTier: LudoBotTier = stateRef.current.botTier,
      nextFastBots: boolean = stateRef.current.fastBots
    ): void => {
      clearScheduledTimers();
      const fresh = createInitialLudoState(nextHumanColor, nextBotTier, nextFastBots);
      setGameState(fresh);
      setRollingVisual(null);
      setDisplayDice(6);
      setDiceLandKey(0);
      setStatusCue('none');
      setActiveMotions({});
      setCaptureRipple(null);
      setIsBusy(false);
    },
    [clearScheduledTimers]
  );

  useEffect(() => {
    bridgeRef.current = {
      serialize: () => serializeLudoState(stateRef.current),
      deserialize: (payload) => {
        const restored = deserializeLudoState(payload);
        if (!restored) return false;
        clearScheduledTimers();
        setGameState(restored);
        setDisplayDice(restored.diceValue ?? 6);
        setDiceLandKey(0);
        setRollingVisual(null);
        setStatusCue('none');
        setActiveMotions({});
        setCaptureRipple(null);
        setIsBusy(false);
        return true;
      },
      reset: () => startFreshMatch(),
      getStatus: () => ({
        score: countFinishedTokens(stateRef.current, stateRef.current.humanColor),
        state: stateRef.current.phase === 'finished' ? 'gameover' : 'playing',
      }),
    };
    document.body.dataset.gameState = gameState.phase === 'finished' ? 'gameover' : 'playing';
  }, [bridgeRef, clearScheduledTimers, gameState.phase, gameState.turnCount, startFreshMatch]);

  const activeColor = getActiveColor(gameState);
  const isHumanTurn = activeColor === gameState.humanColor && gameState.phase !== 'finished';

  const legalMoves = useMemo<LudoMoveOption[]>(() => {
    if (gameState.phase !== 'await-move' || gameState.diceValue === null || isBusy) {
      return [];
    }
    return getLegalTokenMoves(gameState, activeColor, gameState.diceValue);
  }, [activeColor, gameState, isBusy]);

  const legalMovesByTokenId = useMemo(() => {
    const map = new Map<number, LudoMoveOption>();
    for (const m of legalMoves) {
      map.set(m.tokenId, m);
    }
    return map;
  }, [legalMoves]);

  const executeAnimatedMove = useCallback(
    (baseState: LudoGameState, move: LudoMoveOption): void => {
      const moverColor = getActiveColor(baseState);
      const moverKey = `${moverColor}-${move.tokenId}`;
      const isFastBot = baseState.fastBots && moverColor !== baseState.humanColor;
      const seq = getStepProgressSequence(move.fromProgress, move.toProgress);
      const waypoints: BoardCoord[] = [
        getTokenBoardCoords(moverColor, move.tokenId, move.fromProgress),
        ...seq.map((p) => getTokenBoardCoords(moverColor, move.tokenId, p)),
      ];

      setIsBusy(true);
      setStatusCue('none');

      const finalizeTurn = (): void => {
        const result = applyTokenMove(baseState, move.tokenId);
        setActiveMotions({});
        if (result) {
          if (result.finishedGame) {
            playLudoSound('win');
          } else if (result.move.captures.length > 0) {
            setStatusCue('capture');
          } else if (result.move.finishes) {
            playLudoSound('home');
            setStatusCue('extra');
          } else if (result.grantedExtraTurn) {
            setStatusCue('extra');
          }
          setGameState(result.nextState);
        }
        schedule(() => {
          setIsBusy(false);
        }, isFastBot ? 180 : 380);
      };

      const animateVictimsHome = (attackerLandCoord: BoardCoord): void => {
        if (move.captures.length === 0) {
          finalizeTurn();
          return;
        }

        playLudoSound('capture');
        amcAudio.haptic(14);
        const rippleId = rippleIdRef.current++;
        setCaptureRipple({
          id: rippleId,
          row: attackerLandCoord.row,
          col: attackerLandCoord.col,
          color: moverColor,
        });
        schedule(() => {
          setCaptureRipple((prev) => (prev && prev.id === rippleId ? null : prev));
        }, 560);

        const victimRoutes = move.captures.map((cap) => {
          const victimToken = baseState.tokens[cap.color].find((t) => t.id === cap.tokenId);
          const fromCoord = victimToken
            ? getTokenBoardCoords(cap.color, cap.tokenId, victimToken.progress)
            : attackerLandCoord;
          const toCoord = getTokenBoardCoords(cap.color, cap.tokenId, -1);
          return {
            key: `${cap.color}-${cap.tokenId}`,
            fromCoord,
            toCoord,
          };
        });

        const retreatDuration = isFastBot ? 260 : 440;
        const arcHeight = 26;

        runRafLoop(
          (elapsed) => {
            const rawU = Math.min(1, elapsed / retreatDuration);
            const eased = easeInOutCubic(rawU);
            const lift = Math.sin(rawU * Math.PI) * arcHeight;
            const nextMotions: Record<string, ActivePawnMotion> = {
              [moverKey]: {
                col: attackerLandCoord.col,
                row: attackerLandCoord.row,
                liftPx: 0,
                scaleX: 1,
                scaleY: 1,
              },
            };
            for (const route of victimRoutes) {
              nextMotions[route.key] = {
                col: route.fromCoord.col + (route.toCoord.col - route.fromCoord.col) * eased,
                row: route.fromCoord.row + (route.toCoord.row - route.fromCoord.row) * eased,
                liftPx: lift,
                scaleX: 1 - Math.sin(rawU * Math.PI) * 0.1,
                scaleY: 1 + Math.sin(rawU * Math.PI) * 0.1,
              };
            }
            setActiveMotions(nextMotions);
            return rawU < 1;
          },
          () => {
            finalizeTurn();
          }
        );
      };

      const runHopSegment = (segIndex: number): void => {
        if (segIndex >= waypoints.length - 1) {
          animateVictimsHome(waypoints[waypoints.length - 1]);
          return;
        }

        const fromCoord = waypoints[segIndex];
        const toCoord = waypoints[segIndex + 1];
        const isYardLaunch = move.exitsYard && segIndex === 0;
        const isFinishArc = move.finishes && segIndex === waypoints.length - 2;
        const durationMs = isYardLaunch
          ? isFastBot
            ? 230
            : 370
          : isFinishArc
            ? isFastBot
              ? 195
              : 320
            : isFastBot
              ? 135
              : 230;
        const arcHeight = isYardLaunch ? 25 : isFinishArc ? 21 : 12.5;
        const settlePauseMs = isFastBot ? 18 : 34;

        runRafLoop(
          (elapsed) => {
            const rawU = Math.min(1, elapsed / durationMs);
            const posU = isYardLaunch ? easeInOutCubic(rawU) : easeInOutSine(rawU);
            const kin = computeHopKinematics(rawU, arcHeight);
            setActiveMotions({
              [moverKey]: {
                col: fromCoord.col + (toCoord.col - fromCoord.col) * posU,
                row: fromCoord.row + (toCoord.row - fromCoord.row) * posU,
                liftPx: kin.liftPx,
                scaleX: kin.scaleX,
                scaleY: kin.scaleY,
              },
            });
            return rawU < 1;
          },
          () => {
            playLudoSound('hop', segIndex);
            setActiveMotions({
              [moverKey]: {
                col: toCoord.col,
                row: toCoord.row,
                liftPx: 0,
                scaleX: 1,
                scaleY: 1,
              },
            });
            if (segIndex + 1 < waypoints.length - 1) {
              schedule(() => runHopSegment(segIndex + 1), settlePauseMs);
            } else {
              animateVictimsHome(toCoord);
            }
          }
        );
      };

      runHopSegment(0);
    },
    [runRafLoop, schedule]
  );

  const performDiceRoll = useCallback(
    (forcedByBot: boolean): void => {
      const curr = stateRef.current;
      if (isBusy || editMode || curr.phase !== 'await-roll') return;
      const rollerColor = getActiveColor(curr);
      if (!forcedByBot && rollerColor !== curr.humanColor) return;

      setIsBusy(true);
      setStatusCue('none');
      amcAudio.haptic(8);
      playLudoSound('roll');

      const finalRoll = rollFairDie();
      const fast = forcedByBot && curr.fastBots;
      const stepDelays = fast ? [0, 58, 128, 215] : [0, 58, 126, 212, 320, 452];
      const settleTime = fast ? 295 : 590;

      let prevFace = displayDice;
      stepDelays.forEach((delay, idx) => {
        schedule(() => {
          let nextFace = rollFairDie();
          if (nextFace === prevFace) {
            nextFace = (nextFace % 6) + 1;
          }
          prevFace = nextFace;
          setRollingVisual(nextFace);
          if (idx > 0) {
            playLudoSound('roll-tick', idx);
          }
        }, delay);
      });

      schedule(() => {
        setRollingVisual(null);
        setDisplayDice(finalRoll);
        setDiceLandKey((k) => k + 1);
        const resolution = resolveDiceRoll(curr, finalRoll);

        if (resolution.forfeitedTripleSix) {
          playLudoSound('skip');
          setStatusCue('triple-six');
          schedule(() => {
            setGameState(resolution.nextState);
            setIsBusy(false);
          }, fast ? 360 : 760);
          return;
        }

        if (resolution.noLegalMoves) {
          playLudoSound('skip');
          setStatusCue('no-move');
          schedule(() => {
            setGameState(resolution.nextState);
            setIsBusy(false);
          }, fast ? 340 : 720);
          return;
        }

        setGameState(resolution.nextState);

        if (forcedByBot) {
          schedule(() => {
            const chosen = chooseSmartLudoMove(resolution.nextState, resolution.nextState.botTier);
            if (chosen) {
              executeAnimatedMove(resolution.nextState, chosen);
            } else {
              setIsBusy(false);
            }
          }, fast ? 220 : 480);
          return;
        }

        if (resolution.legalMoves.length === 1) {
          schedule(() => {
            executeAnimatedMove(resolution.nextState, resolution.legalMoves[0]);
          }, 420);
          return;
        }

        setIsBusy(false);
      }, settleTime);
    },
    [displayDice, editMode, executeAnimatedMove, isBusy, schedule]
  );

  useEffect(() => {
    if (editMode || settingsOpen || isBusy || gameState.phase === 'finished') {
      return;
    }
    const currColor = getActiveColor(gameState);
    if (currColor === gameState.humanColor) {
      return;
    }

    if (gameState.phase === 'await-roll') {
      const delay = gameState.fastBots ? 230 : 540;
      const timer = window.setTimeout(() => {
        performDiceRoll(true);
      }, delay);
      return () => window.clearTimeout(timer);
    }

    if (gameState.phase === 'await-move') {
      const delay = gameState.fastBots ? 210 : 460;
      const timer = window.setTimeout(() => {
        const chosen = chooseSmartLudoMove(gameState, gameState.botTier);
        if (chosen) {
          executeAnimatedMove(gameState, chosen);
        }
      }, delay);
      return () => window.clearTimeout(timer);
    }
  }, [editMode, executeAnimatedMove, gameState, isBusy, performDiceRoll, settingsOpen]);

  const handleTokenSelect = (color: LudoColorId, tokenId: number): void => {
    if (editMode || isBusy || !isHumanTurn || gameState.phase !== 'await-move') return;
    if (color !== gameState.humanColor) return;
    const move = legalMovesByTokenId.get(tokenId);
    if (!move) return;
    amcAudio.haptic(6);
    executeAnimatedMove(gameState, move);
  };

  const renderedTokens = useMemo(() => {
    type TokenEntry = {
      key: string;
      color: LudoColorId;
      tokenId: number;
      progress: number;
      coord: BoardCoord;
      cellKey: string;
      selectable: boolean;
      hopping: boolean;
      motion: ActivePawnMotion | null;
    };

    const entries: TokenEntry[] = [];

    for (const color of PLAYER_ORDER) {
      for (const token of gameState.tokens[color]) {
        const tokenKey = `${color}-${token.id}`;
        const motion = activeMotions[tokenKey] ?? null;
        const isHopping = motion !== null;
        const baseCoord = getTokenBoardCoords(color, token.id, token.progress);
        const coord: BoardCoord = motion
          ? { row: motion.row, col: motion.col }
          : baseCoord;
        const cellKey = isHopping
          ? `anim-${tokenKey}`
          : token.progress < 0
            ? `yard-${color}-${token.id}`
            : token.progress === FINISH_PROGRESS
              ? `finish-${color}`
              : `${baseCoord.row}-${baseCoord.col}`;

        const selectable =
          isHumanTurn &&
          !isBusy &&
          gameState.phase === 'await-move' &&
          color === gameState.humanColor &&
          legalMovesByTokenId.has(token.id);

        entries.push({
          key: tokenKey,
          color,
          tokenId: token.id,
          progress: token.progress,
          coord,
          cellKey,
          selectable,
          hopping: isHopping,
          motion,
        });
      }
    }

    const groups = new Map<string, TokenEntry[]>();
    for (const entry of entries) {
      const list = groups.get(entry.cellKey) ?? [];
      list.push(entry);
      groups.set(entry.cellKey, list);
    }

    return entries.map((entry) => {
      const group = groups.get(entry.cellKey) ?? [entry];
      const idx = group.indexOf(entry);
      const offset = entry.hopping ? { dx: 0, dy: 0, scale: 1 } : getClusterOffset(idx, group.length);
      return {
        ...entry,
        offset,
        groupCount: group.length,
      };
    });
  }, [activeMotions, gameState, isBusy, isHumanTurn, legalMovesByTokenId]);

  const legalDestinationCoords = useMemo(() => {
    if (!isHumanTurn || gameState.phase !== 'await-move' || isBusy) {
      return [];
    }
    const seen = new Set<string>();
    const coords: { key: string; coord: BoardCoord; move: LudoMoveOption }[] = [];
    for (const move of legalMoves) {
      const coord = getTokenBoardCoords(gameState.humanColor, move.tokenId, move.toProgress);
      const key = `${coord.row}-${coord.col}`;
      if (!seen.has(key)) {
        seen.add(key);
        coords.push({ key, coord, move });
      }
    }
    return coords;
  }, [gameState.humanColor, gameState.phase, isBusy, isHumanTurn, legalMoves]);

  const renderPlayerPod = (color: LudoColorId, align: 'left' | 'right') => {
    const theme = LUDO_FACTION_THEMES[color];
    const isActive = activeColor === color && gameState.phase !== 'finished';
    const isHuman = color === gameState.humanColor;
    const finishedCount = countFinishedTokens(gameState, color);

    return (
      <div
        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-2xl border transition-all duration-200 min-w-0 ${
          align === 'right' ? 'flex-row-reverse' : 'flex-row'
        } ${
          isActive
            ? 'bg-white shadow-[0_6px_14px_-6px_rgba(15,23,42,0.22)]'
            : 'bg-[#E8EEF5]/85 border-[#CBD5E1]/90 opacity-82'
        }`}
        style={
          isActive
            ? {
                borderColor: theme.primary,
                boxShadow: `0 0 0 2px ${theme.soft}, 0 6px 14px -6px rgba(15,23,42,0.22)`,
              }
            : undefined
        }
        data-player-pod={color}
        data-active-turn={isActive ? 'true' : 'false'}
      >
        <div
          className="w-7 h-7 rounded-xl flex items-center justify-center shrink-0 text-white shadow-sm relative"
          style={{ backgroundColor: theme.primary }}
          aria-hidden="true"
        >
          <span className="material-symbols-rounded text-[16px] amc-icon-filled">
            {isHuman ? 'person' : 'smart_toy'}
          </span>
        </div>

        <div className={`flex flex-col gap-1 ${align === 'right' ? 'items-end' : 'items-start'}`}>
          <div className="flex items-center gap-1">
            {Array.from({ length: TOKENS_PER_PLAYER }, (_, idx) => (
              <span
                key={idx}
                className="w-2 h-2 rounded-full border transition-colors"
                style={{
                  backgroundColor: idx < finishedCount ? theme.primary : '#E2E8F0',
                  borderColor: idx < finishedCount ? theme.deep : '#CBD5E1',
                }}
              />
            ))}
          </div>
          <div className="flex items-center gap-1">
            <FactionCrestSvg color={color} fill={theme.primary} className="w-2.5 h-2.5" />
            <span className="font-mono text-[9.5px] font-bold tracking-tight text-[#475569] tabular-nums">
              {isHuman ? 'P1' : gameState.botTier === 1 ? 'I' : gameState.botTier === 2 ? 'II' : 'III'}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const activeTheme = LUDO_FACTION_THEMES[activeColor];
  const canHumanRoll = isHumanTurn && gameState.phase === 'await-roll' && !isBusy && !editMode;
  const shownDieValue = rollingVisual ?? gameState.diceValue ?? displayDice;

  const trackCellMap = useMemo(() => {
    const map = new Map<string, number>();
    MAIN_TRACK_COORDS.forEach((coord, idx) => {
      map.set(`${coord.row}-${coord.col}`, idx);
    });
    return map;
  }, []);

  const homeColumnMap = useMemo(() => {
    const map = new Map<string, LudoColorId>();
    for (const color of PLAYER_ORDER) {
      HOME_COLUMN_COORDS[color].forEach((coord) => {
        map.set(`${coord.row}-${coord.col}`, color);
      });
    }
    return map;
  }, []);

  const startSquareByTrack = useMemo(() => {
    const map = new Map<number, LudoColorId>();
    for (const color of PLAYER_ORDER) {
      map.set(START_TRACK_INDEX[color], color);
    }
    return map;
  }, []);

  const renderYard = (color: LudoColorId, gridPosClass: string) => {
    const theme = LUDO_FACTION_THEMES[color];
    const isActive = activeColor === color && gameState.phase !== 'finished';

    return (
      <div
        className={`${gridPosClass} relative p-[7%] flex items-center justify-center transition-colors duration-200`}
        style={{
          backgroundColor: theme.surface,
          boxShadow: isActive ? `inset 0 0 0 2.5px ${theme.primary}` : `inset 0 0 0 1px ${theme.border}`,
        }}
      >
        <div
          className="w-full h-full rounded-[12px] bg-white border flex items-center justify-center relative shadow-[inset_0_2px_6px_rgba(15,23,42,0.06)]"
          style={{ borderColor: theme.border }}
        >
          <div className="opacity-[0.12] pointer-events-none">
            <FactionCrestSvg color={color} fill={theme.primary} className="w-8 h-8" />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className="w-full flex flex-col items-center justify-center gap-2.5 select-none touch-none"
      onContextMenu={(e) => e.preventDefault()}
      data-testid="amc-ludo-view"
      data-turn={activeColor}
      data-phase={gameState.phase}
      data-dice={gameState.diceValue ?? ''}
    >
      <div className="w-full max-w-[344px] flex items-center justify-between gap-2 px-0.5 shrink-0">
        {renderPlayerPod('crimson', 'left')}
        <div className="h-5 flex items-center justify-center">
          {statusCue !== 'none' && (
            <span
              className="font-mono text-[10px] font-bold tracking-wider uppercase px-2 py-0.5 rounded-full border transition-all"
              style={{
                backgroundColor: activeTheme.soft,
                color: activeTheme.deep,
                borderColor: activeTheme.border,
              }}
            >
              {statusCue === 'capture'
                ? '×1'
                : statusCue === 'extra'
                  ? '+1'
                  : statusCue === 'triple-six'
                    ? '666'
                    : '—'}
            </span>
          )}
        </div>
        {renderPlayerPod('emerald', 'right')}
      </div>

      <div
        style={{ transform: `scale(${layoutScale})` }}
        className={`w-full max-w-[344px] aspect-square rounded-[14px] border-[3px] border-[#334155] bg-[#CBD5E1] overflow-hidden shadow-[0_10px_24px_-10px_rgba(15,23,42,0.28)] relative transition-transform ${
          editMode ? 'ring-2 ring-dashed ring-[#2563EB]' : ''
        }`}
        data-testid="ludo-board"
      >
        <div className="w-full h-full grid grid-cols-[repeat(15,minmax(0,1fr))] grid-rows-[repeat(15,minmax(0,1fr))] bg-[#CBD5E1] gap-[1px]">
          {renderYard('crimson', 'col-start-1 col-end-7 row-start-1 row-end-7')}
          {renderYard('emerald', 'col-start-10 col-end-[16] row-start-1 row-end-7')}
          {renderYard('cobalt', 'col-start-1 col-end-7 row-start-10 row-end-[16]')}
          {renderYard('amber', 'col-start-10 col-end-[16] row-start-10 row-end-[16]')}

          <div className="col-start-7 col-end-10 row-start-7 row-end-10 relative overflow-hidden bg-white">
            <svg viewBox="0 0 90 90" className="w-full h-full block" aria-hidden="true">
              <polygon points="0,0 45,45 0,90" fill={LUDO_FACTION_THEMES.crimson.primary} />
              <polygon points="0,0 90,0 45,45" fill={LUDO_FACTION_THEMES.emerald.primary} />
              <polygon points="90,0 90,90 45,45" fill={LUDO_FACTION_THEMES.amber.primary} />
              <polygon points="0,90 90,90 45,45" fill={LUDO_FACTION_THEMES.cobalt.primary} />
              <line x1="0" y1="0" x2="90" y2="90" stroke="#FFFFFF" strokeWidth="1.8" />
              <line x1="90" y1="0" x2="0" y2="90" stroke="#FFFFFF" strokeWidth="1.8" />
              <circle cx="45" cy="45" r="15" fill="#F8FAFC" stroke="#334155" strokeWidth="2.2" />
              <path d="M45 36L52 45L45 54L38 45L45 36Z" fill="#334155" />
              <circle cx="45" cy="45" r="2.8" fill="#F8FAFC" />
            </svg>
          </div>

          {Array.from({ length: 15 }, (_, row) =>
            Array.from({ length: 15 }, (_, col) => {
              const inYard = (row < 6 || row > 8) && (col < 6 || col > 8);
              const inCenter = row >= 6 && row <= 8 && col >= 6 && col <= 8;
              if (inYard || inCenter) return null;

              const cellKey = `${row}-${col}`;
              const trackIdx = trackCellMap.get(cellKey);
              const homeColColor = homeColumnMap.get(cellKey);
              const startColor = trackIdx !== undefined ? startSquareByTrack.get(trackIdx) : undefined;
              const isStar = trackIdx !== undefined && STAR_TRACK_INDICES.has(trackIdx);

              let bgStyle = '#F8FAFC';
              if (homeColColor) {
                bgStyle = LUDO_FACTION_THEMES[homeColColor].soft;
              } else if (startColor) {
                bgStyle = LUDO_FACTION_THEMES[startColor].primary;
              } else if (isStar) {
                bgStyle = '#E8EEF5';
              }

              return (
                <div
                  key={cellKey}
                  style={{
                    gridColumnStart: col + 1,
                    gridRowStart: row + 1,
                    backgroundColor: bgStyle,
                  }}
                  className="relative flex items-center justify-center"
                >
                  {startColor && (
                    <span
                      className="material-symbols-rounded text-[11px] text-white/95 pointer-events-none"
                      aria-hidden="true"
                    >
                      {getStartArrowDirection(startColor)}
                    </span>
                  )}
                  {isStar && (
                    <span
                      className="material-symbols-rounded text-[11px] text-[#475569] amc-icon-filled pointer-events-none"
                      aria-hidden="true"
                    >
                      star
                    </span>
                  )}
                  {homeColColor && (
                    <span
                      className="w-1.5 h-1.5 rounded-full opacity-45 pointer-events-none"
                      style={{ backgroundColor: LUDO_FACTION_THEMES[homeColColor].primary }}
                    />
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="absolute inset-0 pointer-events-none">
          {PLAYER_ORDER.map((color) =>
            YARD_SLOT_COORDS[color].map((slot, idx) => (
              <div
                key={`dock-${color}-${idx}`}
                style={{
                  left: `${((slot.col + 0.5) / 15) * 100}%`,
                  top: `${((slot.row + 0.5) / 15) * 100}%`,
                  width: `${(1.12 / 15) * 100}%`,
                  height: `${(1.12 / 15) * 100}%`,
                  borderColor: LUDO_FACTION_THEMES[color].border,
                  backgroundColor: LUDO_FACTION_THEMES[color].surface,
                }}
                className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px]"
              />
            ))
          )}
        </div>

        {legalDestinationCoords.map(({ key, coord, move }) => (
          <button
            key={`dest-${key}`}
            type="button"
            aria-label={`Move token ${move.tokenId + 1}`}
            onClick={() => handleTokenSelect(gameState.humanColor, move.tokenId)}
            style={{
              left: `${((coord.col + 0.5) / 15) * 100}%`,
              top: `${((coord.row + 0.5) / 15) * 100}%`,
              width: `${(0.95 / 15) * 100}%`,
              height: `${(0.95 / 15) * 100}%`,
              borderColor: LUDO_FACTION_THEMES[gameState.humanColor].primary,
              backgroundColor: LUDO_FACTION_THEMES[gameState.humanColor].glow,
            }}
            className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 z-10 cursor-pointer animate-pulse"
          />
        ))}

        {captureRipple && (
          <div
            key={captureRipple.id}
            style={{
              left: `${((captureRipple.col + 0.5) / 15) * 100}%`,
              top: `${((captureRipple.row + 0.5) / 15) * 100}%`,
              width: `${(1.1 / 15) * 100}%`,
              height: `${(1.1 / 15) * 100}%`,
              borderColor: LUDO_FACTION_THEMES[captureRipple.color].primary,
              backgroundColor: LUDO_FACTION_THEMES[captureRipple.color].glow,
            }}
            className="absolute rounded-full border-2 pointer-events-none z-20 amc-ludo-ripple"
          />
        )}

        {renderedTokens.map((entry) => {
          const leftPct = ((entry.coord.col + 0.5 + entry.offset.dx) / 15) * 100;
          const topPct = ((entry.coord.row + 0.5 + entry.offset.dy) / 15) * 100;
          const sizePct = ((0.96 * entry.offset.scale) / 15) * 100;

          return (
            <button
              key={entry.key}
              type="button"
              disabled={!entry.selectable}
              aria-label={`${entry.color} token ${entry.tokenId + 1}`}
              data-ludo-token={entry.key}
              data-selectable={entry.selectable ? 'true' : 'false'}
              onClick={() => handleTokenSelect(entry.color, entry.tokenId)}
              style={{
                left: `${leftPct}%`,
                top: `${topPct}%`,
                width: `${sizePct}%`,
                height: `${sizePct}%`,
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center p-0 border-0 bg-transparent ${
                entry.hopping
                  ? 'z-30'
                  : entry.selectable
                    ? 'z-[25] cursor-pointer transition-[left,top,width,height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
                    : 'z-20 pointer-events-none transition-[left,top,width,height] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
              }`}
            >
              <LudoPawnToken
                color={entry.color}
                selectable={entry.selectable}
                hopping={entry.hopping}
                compact={entry.groupCount >= 3}
                liftPx={entry.motion?.liftPx ?? 0}
                scaleX={entry.motion?.scaleX ?? 1}
                scaleY={entry.motion?.scaleY ?? 1}
              />
            </button>
          );
        })}

        {gameState.phase === 'finished' && gameState.winner && (
          <div
            className="absolute inset-0 z-40 bg-white/90 flex flex-col items-center justify-center gap-3.5 p-5"
            data-testid="ludo-gameover-overlay"
          >
            <div
              className="w-14 h-14 rounded-2xl flex items-center justify-center text-white shadow-lg"
              style={{ backgroundColor: LUDO_FACTION_THEMES[gameState.winner].primary }}
            >
              <span className="material-symbols-rounded text-[32px] amc-icon-filled">
                workspace_premium
              </span>
            </div>

            <div className="flex items-center gap-2">
              {gameState.rankings.map((col, idx) => (
                <div
                  key={col}
                  className="flex items-center gap-1 px-2 py-1 rounded-xl border bg-[#F8FAFC]"
                  style={{ borderColor: LUDO_FACTION_THEMES[col].border }}
                >
                  <span className="font-mono text-[11px] font-bold text-[#475569]">{idx + 1}</span>
                  <span
                    className="w-3.5 h-3.5 rounded-full flex items-center justify-center"
                    style={{ backgroundColor: LUDO_FACTION_THEMES[col].primary }}
                  >
                    <FactionCrestSvg color={col} fill="#FFFFFF" className="w-2 h-2" />
                  </span>
                </div>
              ))}
            </div>

            <button
              type="button"
              aria-label="New Ludo game"
              onClick={() => {
                amcAudio.select();
                startFreshMatch();
              }}
              className="w-12 h-12 rounded-full bg-[#0F172A] text-white flex items-center justify-center shadow-md active:scale-90 transition-transform cursor-pointer"
            >
              <span className="material-symbols-rounded text-[26px] amc-icon-filled">play_arrow</span>
            </button>
          </div>
        )}
      </div>

      <div className="w-full max-w-[344px] flex items-center justify-between gap-2 px-0.5 shrink-0">
        {renderPlayerPod('cobalt', 'left')}

        <button
          type="button"
          aria-label="Roll dice"
          data-testid="ludo-roll-button"
          disabled={!canHumanRoll}
          onClick={() => performDiceRoll(false)}
          style={{
            borderColor: canHumanRoll ? activeTheme.primary : '#CBD5E1',
            boxShadow: canHumanRoll
              ? `0 0 0 3px ${activeTheme.soft}, 0 4px 0 ${activeTheme.deep}`
              : undefined,
          }}
          className={`w-[54px] h-[54px] rounded-[16px] border-2 bg-white flex items-center justify-center transition-all shrink-0 ${
            canHumanRoll
              ? 'cursor-pointer active:translate-y-[2px] hover:scale-[1.03]'
              : 'amc-keycap cursor-default opacity-92'
          }`}
        >
          <LudoDieFace
            value={shownDieValue}
            accentColor={activeTheme.primary}
            rolling={rollingVisual !== null}
            landKey={diceLandKey}
            className="w-10 h-10"
          />
        </button>

        {renderPlayerPod('amber', 'right')}
      </div>

      {settingsOpen && (
        <div
          className="absolute inset-0 z-40 bg-[#0F172A]/28 backdrop-blur-[3px] flex items-center justify-center p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Ludo settings"
          data-testid="ludo-settings-modal"
          onPointerDown={() => {
            amcAudio.click();
            onCloseSettings?.();
          }}
        >
          <div
            className="amc-view-enter w-full max-w-[292px] amc-ceramic-shell border border-[#CBD5E1] rounded-[26px] p-4 shadow-[0_24px_48px_-14px_rgba(15,23,42,0.3)] flex flex-col gap-3.5"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="w-8 h-8 rounded-xl bg-[#E8EEF5] border border-[#CBD5E1] text-[#2563EB] flex items-center justify-center">
                <span className="material-symbols-rounded text-[19px]" aria-hidden="true">
                  tune
                </span>
              </div>
              <button
                type="button"
                aria-label="Close Ludo settings"
                onClick={() => {
                  amcAudio.click();
                  onCloseSettings?.();
                }}
                className="w-8 h-8 rounded-full amc-keycap border border-[#CBD5E1] text-[#334155] hover:text-[#2563EB] flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-rounded text-[19px]" aria-hidden="true">
                  close
                </span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-label="Toggle bot speed"
                aria-pressed={gameState.fastBots}
                onClick={() => {
                  amcAudio.click();
                  setGameState((prev) => ({ ...prev, fastBots: !prev.fastBots }));
                }}
                className={`h-11 rounded-2xl flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  gameState.fastBots
                    ? 'amc-keycap-accent text-white'
                    : 'amc-keycap border border-[#CBD5E1] text-[#1E293B] hover:text-[#2563EB]'
                }`}
              >
                <span className="material-symbols-rounded text-[21px]">fast_forward</span>
              </button>

              <button
                type="button"
                aria-label="Restart Ludo match"
                onClick={() => {
                  amcAudio.select();
                  startFreshMatch();
                  onCloseSettings?.();
                }}
                className="h-11 rounded-2xl amc-keycap border border-[#CBD5E1] text-[#1E293B] hover:text-[#2563EB] flex items-center justify-center cursor-pointer"
              >
                <span className="material-symbols-rounded text-[22px]">restart_alt</span>
              </button>
            </div>

            <div className="bg-[#E8EEF5] border border-[#CBD5E1]/80 p-1 rounded-2xl grid grid-cols-4 gap-1">
              {PLAYER_ORDER.map((color) => {
                const t = LUDO_FACTION_THEMES[color];
                const selected = gameState.humanColor === color;
                return (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Play as ${color}`}
                    aria-pressed={selected}
                    onClick={() => {
                      if (color === gameState.humanColor) return;
                      amcAudio.select();
                      startFreshMatch(color, gameState.botTier, gameState.fastBots);
                    }}
                    className={`h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                      selected
                        ? 'bg-white border border-[#93C5FD] shadow-[0_2px_0_#CBD5E1]'
                        : 'hover:bg-white/60'
                    }`}
                  >
                    <span
                      className="w-6 h-6 rounded-full flex items-center justify-center shadow-sm"
                      style={{ backgroundColor: t.primary }}
                    >
                      <FactionCrestSvg color={color} fill="#FFFFFF" className="w-3 h-3" />
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="bg-[#E8EEF5] border border-[#CBD5E1]/80 p-1 rounded-2xl grid grid-cols-3 gap-1">
              {([1, 2, 3] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  aria-label={`Ludo bot level ${tier}`}
                  aria-pressed={gameState.botTier === tier}
                  onClick={() => {
                    amcAudio.click();
                    setGameState((prev) => ({ ...prev, botTier: tier }));
                  }}
                  className={`h-10 rounded-xl font-mono text-[13px] font-bold tracking-wider flex items-center justify-center gap-1 transition-all cursor-pointer ${
                    gameState.botTier === tier
                      ? 'bg-[#2563EB] text-white shadow-[0_2px_0_#1D4ED8]'
                      : 'text-[#475569] hover:bg-white/60 hover:text-[#0F172A]'
                  }`}
                >
                  <span className="material-symbols-rounded text-[15px] amc-icon-filled">
                    smart_toy
                  </span>
                  <span>{tier === 1 ? 'I' : tier === 2 ? 'II' : 'III'}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
