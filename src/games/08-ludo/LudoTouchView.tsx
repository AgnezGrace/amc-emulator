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
  getUniqueMoveOptions,
  isActiveSeat,
  isHumanColor,
  PLAYER_ORDER,
  resolveDiceRoll,
  rollFairDie,
  serializeLudoState,
  TOKENS_PER_PLAYER,
  type BoardCoord,
  type LudoBotTier,
  type LudoColorId,
  type LudoGameState,
  type LudoMoveOption,
} from './ludoLogic';
import { LudoBoardBackground } from './LudoBoardBackground';
import { chooseSmartLudoMove } from './ludoAi';
import {
  FactionCrestSvg,
  LUDO_FACTION_THEMES,
  LudoDieFace,
  LudoPawnToken,
} from './LudoAssets';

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

type HopSegmentPlan = {
  from: BoardCoord;
  to: BoardCoord;
  startMs: number;
  durationMs: number;
  arcHeight: number;
  isLongArc: boolean;
};

const EMPTY_ANIMATING_SET: ReadonlySet<string> = new Set();

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function computeHopKinematics(
  u: number,
  arcHeight: number
): {
  liftPx: number;
  scaleX: number;
  scaleY: number;
} {
  const clamped = Math.max(0, Math.min(1, u));
  const arc = Math.sin(clamped * Math.PI);
  const liftPx = arc * arcHeight;
  if (clamped < 0.16) {
    const p = Math.sin((clamped / 0.16) * Math.PI);
    return {
      liftPx,
      scaleX: 1 + p * 0.09,
      scaleY: 1 - p * 0.08,
    };
  }
  if (clamped > 0.84) {
    const p = Math.sin(((clamped - 0.84) / 0.16) * Math.PI);
    return {
      liftPx,
      scaleX: 1 + p * 0.11,
      scaleY: 1 - p * 0.09,
    };
  }
  return {
    liftPx,
    scaleX: 1 - arc * 0.045,
    scaleY: 1 + arc * 0.095,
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

function computeCellPercent(col: number, row: number, dx = 0, dy = 0): { x: number; y: number } {
  return {
    x: ((col + 0.5 + dx) / 0.96) * 100 - 50,
    y: ((row + 0.5 + dy) / 0.96) * 100 - 50,
  };
}

function playLudoSound(
  kind: 'roll' | 'roll-tick' | 'hop' | 'capture' | 'home' | 'win' | 'skip',
  stepIndex = 0
): void {
  switch (kind) {
    case 'roll':
      amcAudio.playTone(300, 34, 'triangle', 0.04, 460);
      break;
    case 'roll-tick':
      amcAudio.playTone(380 + (stepIndex % 3) * 45, 16, 'triangle', 0.022, 320);
      break;
    case 'hop': {
      const pitch = 440 + Math.min(stepIndex, 6) * 30;
      amcAudio.playTone(pitch, 34, 'sine', 0.04, pitch + 80);
      break;
    }
    case 'capture':
      amcAudio.playTone(220, 100, 'sawtooth', 0.058, 115);
      amcAudio.playTone(580, 115, 'triangle', 0.05, 840);
      break;
    case 'home':
      amcAudio.playTone(587, 120, 'triangle', 0.065, 880);
      break;
    case 'win':
      amcAudio.playTone(523, 185, 'triangle', 0.08, 784);
      break;
    case 'skip':
      amcAudio.playTone(240, 80, 'sine', 0.036, 175);
      break;
  }
}

export const LudoTouchView: FC<AmcTouchViewProps> = ({
  playerCount = 1,
  initialSavedState,
  layoutScale,
  editMode,
  settingsOpen = false,
  onCloseSettings,
  bridgeRef,
}) => {
  const requestedPlayers = Math.max(1, Math.min(4, Math.round(playerCount)));
  const [gameState, setGameState] = useState<LudoGameState>(() => {
    if (initialSavedState) {
      const restored = deserializeLudoState(initialSavedState);
      if (restored && restored.humanColors.length === requestedPlayers) {
        return restored;
      }
    }
    return createInitialLudoState('cobalt', 3, false, requestedPlayers);
  });

  const [rollingVisual, setRollingVisual] = useState<number | null>(null);
  const [displayDice, setDisplayDice] = useState<number>(gameState.diceValue ?? 6);
  const [diceLandKey, setDiceLandKey] = useState<number>(0);
  const [statusCue, setStatusCue] = useState<'none' | 'extra' | 'triple-six' | 'no-move' | 'capture'>('none');
  const [animatingKeys, setAnimatingKeys] = useState<ReadonlySet<string>>(EMPTY_ANIMATING_SET);
  const [captureRipple, setCaptureRipple] = useState<CaptureRipple | null>(null);
  const [isBusy, setIsBusy] = useState<boolean>(false);

  const timersRef = useRef<number[]>([]);
  const activeRafRef = useRef<number | null>(null);
  const rippleIdRef = useRef<number>(1);
  const stateRef = useRef<LudoGameState>(gameState);
  stateRef.current = gameState;

  const pawnButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pawnBodyRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const pawnShadowRefs = useRef<Map<string, HTMLSpanElement>>(new Map());
  const animatedDomKeysRef = useRef<string[]>([]);

  const applyPawnDomPose = useCallback(
    (
      key: string,
      col: number,
      row: number,
      liftPx: number,
      scaleX: number,
      scaleY: number
    ): void => {
      const btn = pawnButtonRefs.current.get(key);
      if (btn) {
        const { x, y } = computeCellPercent(col, row);
        btn.style.transform = `translate3d(${x.toFixed(3)}%, ${y.toFixed(3)}%, 0) scale(1)`;
      }
      const body = pawnBodyRefs.current.get(key);
      if (body) {
        body.style.transform =
          liftPx > 0.01 || Math.abs(scaleX - 1) > 0.002 || Math.abs(scaleY - 1) > 0.002
            ? `translate3d(0, ${(-liftPx).toFixed(2)}px, 0) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`
            : '';
      }
      const shadow = pawnShadowRefs.current.get(key);
      if (shadow) {
        const shadowScale = Math.max(0.56, 1 - liftPx * 0.017);
        const shadowOpacity = Math.max(0.28, 1 - liftPx * 0.026);
        shadow.style.transform = `translate3d(-50%, 0, 0) scale(${shadowScale.toFixed(3)})`;
        shadow.style.opacity = shadowOpacity.toFixed(3);
      }
    },
    []
  );

  const resetAnimatedDomPoses = useCallback((): void => {
    for (const key of animatedDomKeysRef.current) {
      const body = pawnBodyRefs.current.get(key);
      if (body) {
        body.style.transform = '';
      }
      const shadow = pawnShadowRefs.current.get(key);
      if (shadow) {
        shadow.style.transform = 'translate3d(-50%, 0, 0) scale(1)';
        shadow.style.opacity = '1';
      }
    }
    animatedDomKeysRef.current = [];
  }, []);

  const clearScheduledTimers = useCallback((): void => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
    if (activeRafRef.current !== null) {
      window.cancelAnimationFrame(activeRafRef.current);
      activeRafRef.current = null;
    }
    resetAnimatedDomPoses();
  }, [resetAnimatedDomPoses]);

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
      nextFastBots: boolean = stateRef.current.fastBots,
      nextPlayerCount: number = stateRef.current.humanColors.length
    ): void => {
      clearScheduledTimers();
      const fresh = createInitialLudoState(
        nextHumanColor,
        nextBotTier,
        nextFastBots,
        nextPlayerCount
      );
      setGameState(fresh);
      setRollingVisual(null);
      setDisplayDice(6);
      setDiceLandKey(0);
      setStatusCue('none');
      setAnimatingKeys(EMPTY_ANIMATING_SET);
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
        setAnimatingKeys(EMPTY_ANIMATING_SET);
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
  const isHumanTurn = isHumanColor(gameState, activeColor) && gameState.phase !== 'finished';
  const isMultiplayer = gameState.humanColors.length > 1;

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
      const isBotTurn = !isHumanColor(baseState, moverColor);
      const isFastBot = baseState.fastBots && isBotTurn;
      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      const seq = getStepProgressSequence(move.fromProgress, move.toProgress);
      const waypoints: BoardCoord[] = [
        getTokenBoardCoords(moverColor, move.tokenId, move.fromProgress),
        ...seq.map((p) => getTokenBoardCoords(moverColor, move.tokenId, p)),
      ];

      setIsBusy(true);
      setStatusCue('none');

      const finalizeTurn = (): void => {
        resetAnimatedDomPoses();
        setAnimatingKeys(EMPTY_ANIMATING_SET);
        const result = applyTokenMove(baseState, move.tokenId);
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
        }, reducedMotion ? 40 : isFastBot ? 75 : 150);
      };

      if (reducedMotion || waypoints.length < 2) {
        if (move.captures.length > 0) {
          playLudoSound('capture');
        } else {
          playLudoSound('hop', 0);
        }
        finalizeTurn();
        return;
      }

      const segments: HopSegmentPlan[] = [];
      let totalHopMs = 0;
      for (let i = 0; i < waypoints.length - 1; i += 1) {
        const isYardLaunch = move.exitsYard && i === 0;
        const isFinishArc = move.finishes && i === waypoints.length - 2;
        const durationMs = isYardLaunch
          ? isFastBot
            ? 145
            : 235
          : isFinishArc
            ? isFastBot
              ? 135
              : 215
            : isFastBot
              ? 82
              : 142;
        const arcHeight = isYardLaunch ? 23 : isFinishArc ? 19 : 11.5;
        segments.push({
          from: waypoints[i],
          to: waypoints[i + 1],
          startMs: totalHopMs,
          durationMs,
          arcHeight,
          isLongArc: isYardLaunch || isFinishArc,
        });
        totalHopMs += durationMs;
      }

      const victimRoutes = move.captures.map((cap) => {
        const victimToken = baseState.tokens[cap.color].find((t) => t.id === cap.tokenId);
        const fromCoord = victimToken
          ? getTokenBoardCoords(cap.color, cap.tokenId, victimToken.progress)
          : waypoints[waypoints.length - 1];
        const toCoord = getTokenBoardCoords(cap.color, cap.tokenId, -1);
        return {
          key: `${cap.color}-${cap.tokenId}`,
          fromCoord,
          toCoord,
        };
      });

      const animSet = new Set<string>([moverKey]);
      for (const route of victimRoutes) {
        animSet.add(route.key);
      }
      animatedDomKeysRef.current = Array.from(animSet);
      setAnimatingKeys(animSet);

      const retreatDurationMs =
        victimRoutes.length > 0 ? (isFastBot ? 185 : 310) : 0;
      const totalDurationMs = totalHopMs + retreatDurationMs;
      const landCoord = waypoints[waypoints.length - 1];

      let soundedSegCount = 0;
      let triggeredCapture = false;

      runRafLoop(
        (elapsed) => {
          if (elapsed < totalHopMs) {
            let segIdx = segments.length - 1;
            for (let i = 0; i < segments.length; i += 1) {
              if (elapsed < segments[i].startMs + segments[i].durationMs) {
                segIdx = i;
                break;
              }
            }

            while (soundedSegCount < segIdx) {
              playLudoSound('hop', soundedSegCount);
              soundedSegCount += 1;
            }

            const seg = segments[segIdx];
            const rawU = Math.min(1, Math.max(0, (elapsed - seg.startMs) / seg.durationMs));
            const posU = seg.isLongArc ? easeInOutCubic(rawU) : easeInOutQuad(rawU);
            const kin = computeHopKinematics(rawU, seg.arcHeight);
            const col = seg.from.col + (seg.to.col - seg.from.col) * posU;
            const row = seg.from.row + (seg.to.row - seg.from.row) * posU;

            applyPawnDomPose(moverKey, col, row, kin.liftPx, kin.scaleX, kin.scaleY);
            return true;
          }

          while (soundedSegCount < segments.length) {
            playLudoSound('hop', soundedSegCount);
            soundedSegCount += 1;
          }

          applyPawnDomPose(moverKey, landCoord.col, landCoord.row, 0, 1, 1);

          if (victimRoutes.length === 0) {
            return false;
          }

          if (!triggeredCapture) {
            triggeredCapture = true;
            playLudoSound('capture');
            amcAudio.haptic(14);
            const rippleId = rippleIdRef.current++;
            setCaptureRipple({
              id: rippleId,
              row: landCoord.row,
              col: landCoord.col,
              color: moverColor,
            });
            schedule(() => {
              setCaptureRipple((prev) => (prev && prev.id === rippleId ? null : prev));
            }, 480);
          }

          const retreatU = Math.min(1, (elapsed - totalHopMs) / retreatDurationMs);
          const eased = easeOutCubic(retreatU);
          const lift = Math.sin(retreatU * Math.PI) * 24;
          const sx = 1 - Math.sin(retreatU * Math.PI) * 0.08;
          const sy = 1 + Math.sin(retreatU * Math.PI) * 0.08;

          for (const route of victimRoutes) {
            const col = route.fromCoord.col + (route.toCoord.col - route.fromCoord.col) * eased;
            const row = route.fromCoord.row + (route.toCoord.row - route.fromCoord.row) * eased;
            applyPawnDomPose(route.key, col, row, lift, sx, sy);
          }

          return elapsed < totalDurationMs;
        },
        () => {
          finalizeTurn();
        }
      );
    },
    [applyPawnDomPose, resetAnimatedDomPoses, runRafLoop, schedule]
  );

  const performDiceRoll = useCallback(
    (forcedByBot: boolean): void => {
      const curr = stateRef.current;
      if (isBusy || editMode || curr.phase !== 'await-roll') return;
      const rollerColor = getActiveColor(curr);
      if (!forcedByBot && !isHumanColor(curr, rollerColor)) return;

      setIsBusy(true);
      setStatusCue('none');
      amcAudio.haptic(8);
      playLudoSound('roll');

      const finalRoll = rollFairDie();
      const fast = forcedByBot && curr.fastBots;
      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const stepDelays = reducedMotion
        ? []
        : fast
          ? [0, 52, 118]
          : [0, 48, 106, 178, 268];
      const settleTime = reducedMotion ? 40 : fast ? 195 : 370;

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
          }, fast ? 240 : 480);
          return;
        }

        if (resolution.noLegalMoves) {
          playLudoSound('skip');
          setStatusCue('no-move');
          schedule(() => {
            setGameState(resolution.nextState);
            setIsBusy(false);
          }, fast ? 210 : 420);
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
          }, fast ? 95 : 210);
          return;
        }

        const uniqueHumanMoves = getUniqueMoveOptions(resolution.legalMoves);
        if (uniqueHumanMoves.length === 1) {
          schedule(() => {
            executeAnimatedMove(resolution.nextState, uniqueHumanMoves[0]);
          }, 185);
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
    if (isHumanColor(gameState, currColor)) {
      return;
    }

    if (gameState.phase === 'await-roll') {
      const delay = gameState.fastBots ? 95 : 220;
      const timer = window.setTimeout(() => {
        performDiceRoll(true);
      }, delay);
      return () => window.clearTimeout(timer);
    }

    if (gameState.phase === 'await-move') {
      const delay = gameState.fastBots ? 95 : 210;
      const timer = window.setTimeout(() => {
        const chosen = chooseSmartLudoMove(gameState, gameState.botTier);
        if (chosen) {
          executeAnimatedMove(gameState, chosen);
        }
      }, delay);
      return () => window.clearTimeout(timer);
    }
  }, [editMode, executeAnimatedMove, gameState, isBusy, performDiceRoll, settingsOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (editMode || settingsOpen || isBusy) return;
      if (e.key === ' ' || e.key === 'Enter') {
        const curr = stateRef.current;
        if (curr.phase === 'await-roll' && isHumanColor(curr, getActiveColor(curr))) {
          e.preventDefault();
          performDiceRoll(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editMode, isBusy, performDiceRoll, settingsOpen]);

  const handleTokenSelect = (color: LudoColorId, tokenId: number): void => {
    if (editMode || isBusy || !isHumanTurn || gameState.phase !== 'await-move') return;
    if (color !== activeColor) return;
    const move = legalMovesByTokenId.get(tokenId);
    if (!move) return;
    amcAudio.haptic(6);
    executeAnimatedMove(gameState, move);
  };

  const handleYardAction = useCallback(
    (yardColor: LudoColorId): void => {
      const curr = stateRef.current;
      if (editMode || isBusy || curr.phase !== 'await-roll') return;
      if (getActiveColor(curr) === yardColor && isHumanColor(curr, yardColor)) {
        performDiceRoll(false);
      }
    },
    [editMode, isBusy, performDiceRoll]
  );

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
    };

    const entries: TokenEntry[] = [];

    for (const color of gameState.activeColors) {
      for (const token of gameState.tokens[color]) {
        const tokenKey = `${color}-${token.id}`;
        const isHopping = animatingKeys.has(tokenKey);
        const coord = getTokenBoardCoords(color, token.id, token.progress);
        const cellKey = isHopping
          ? `anim-${tokenKey}`
          : token.progress < 0
            ? `yard-${color}-${token.id}`
            : token.progress === FINISH_PROGRESS
              ? `finish-${color}`
              : `${coord.row}-${coord.col}`;

        const selectable =
          isHumanTurn &&
          !isBusy &&
          gameState.phase === 'await-move' &&
          color === activeColor &&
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
  }, [activeColor, animatingKeys, gameState, isBusy, isHumanTurn, legalMovesByTokenId]);

  const legalDestinationCoords = useMemo(() => {
    if (!isHumanTurn || gameState.phase !== 'await-move' || isBusy) {
      return [];
    }
    const seen = new Set<string>();
    const coords: { key: string; coord: BoardCoord; move: LudoMoveOption }[] = [];
    for (const move of legalMoves) {
      const coord = getTokenBoardCoords(activeColor, move.tokenId, move.toProgress);
      const key = `${coord.row}-${coord.col}`;
      if (!seen.has(key)) {
        seen.add(key);
        coords.push({ key, coord, move });
      }
    }
    return coords;
  }, [activeColor, gameState.phase, isBusy, isHumanTurn, legalMoves]);

  const renderPlayerPod = (color: LudoColorId, align: 'left' | 'right') => {
    const theme = LUDO_FACTION_THEMES[color];
    const seatActive = isActiveSeat(gameState, color);
    const isActive = seatActive && activeColor === color && gameState.phase !== 'finished';
    const humanIdx = gameState.humanColors.indexOf(color);
    const isHuman = humanIdx !== -1;
    const finishedCount = countFinishedTokens(gameState, color);

    const badgeLabel = !seatActive
      ? '—'
      : isHuman
        ? `P${humanIdx + 1}`
        : gameState.botTier === 1
          ? 'I'
          : gameState.botTier === 2
            ? 'II'
            : 'III';

    return (
      <div
        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-2xl border transition-all duration-200 min-w-0 ${
          align === 'right' ? 'flex-row-reverse' : 'flex-row'
        } ${
          !seatActive
            ? 'bg-[#E8EEF5]/45 border-[#CBD5E1]/60 opacity-45'
            : isActive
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
          style={{ backgroundColor: seatActive ? theme.primary : '#94A3B8' }}
          aria-hidden="true"
        >
          <span className="material-symbols-rounded text-[16px] amc-icon-filled">
            {!seatActive ? 'person_off' : isHuman ? 'person' : 'smart_toy'}
          </span>
        </div>

        <div className={`flex flex-col gap-1 ${align === 'right' ? 'items-end' : 'items-start'}`}>
          <div className="flex items-center gap-1">
            {Array.from({ length: TOKENS_PER_PLAYER }, (_, idx) => (
              <span
                key={idx}
                className="w-2 h-2 rounded-full border transition-colors"
                style={{
                  backgroundColor: seatActive && idx < finishedCount ? theme.primary : '#E2E8F0',
                  borderColor: seatActive && idx < finishedCount ? theme.deep : '#CBD5E1',
                }}
              />
            ))}
          </div>
          <div className="flex items-center gap-1">
            <FactionCrestSvg
              color={color}
              fill={seatActive ? theme.primary : '#94A3B8'}
              className="w-2.5 h-2.5"
            />
            <span className="font-mono text-[9.5px] font-bold tracking-tight text-[#475569] tabular-nums">
              {badgeLabel}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const activeTheme = LUDO_FACTION_THEMES[activeColor];
  const canHumanRoll = isHumanTurn && gameState.phase === 'await-roll' && !isBusy && !editMode;
  const shownDieValue = rollingVisual ?? gameState.diceValue ?? displayDice;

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
        <LudoBoardBackground
          activeYard={gameState.phase === 'finished' ? null : activeColor}
          activeSeats={gameState.activeColors}
          onYardAction={canHumanRoll ? handleYardAction : undefined}
        />

        {legalDestinationCoords.map(({ key, coord, move }) => (
          <button
            key={`dest-${key}`}
            type="button"
            aria-label={`Move token ${move.tokenId + 1}`}
            onClick={() => handleTokenSelect(activeColor, move.tokenId)}
            style={{
              left: `${((coord.col + 0.5) / 15) * 100}%`,
              top: `${((coord.row + 0.5) / 15) * 100}%`,
              width: `${(0.95 / 15) * 100}%`,
              height: `${(0.95 / 15) * 100}%`,
              borderColor: activeTheme.primary,
              backgroundColor: activeTheme.glow,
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
          const { x, y } = computeCellPercent(
            entry.coord.col,
            entry.coord.row,
            entry.offset.dx,
            entry.offset.dy
          );

          return (
            <button
              key={entry.key}
              ref={(el) => {
                if (el) {
                  pawnButtonRefs.current.set(entry.key, el);
                } else {
                  pawnButtonRefs.current.delete(entry.key);
                }
              }}
              type="button"
              disabled={!entry.selectable}
              aria-label={`${entry.color} token ${entry.tokenId + 1}`}
              data-ludo-token={entry.key}
              data-selectable={entry.selectable ? 'true' : 'false'}
              onClick={() => handleTokenSelect(entry.color, entry.tokenId)}
              style={{
                transform: `translate3d(${x.toFixed(3)}%, ${y.toFixed(3)}%, 0) scale(${entry.offset.scale})`,
              }}
              className={`absolute left-0 top-0 w-[6.4%] h-[6.4%] flex items-center justify-center p-0 border-0 bg-transparent will-change-transform ${
                entry.hopping
                  ? 'z-30'
                  : entry.selectable
                    ? 'z-[25] cursor-pointer transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]'
                    : 'z-20 pointer-events-none transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]'
              }`}
            >
              <LudoPawnToken
                color={entry.color}
                selectable={entry.selectable && !entry.hopping}
                compact={entry.groupCount >= 3}
                bodyRef={(el) => {
                  if (el) {
                    pawnBodyRefs.current.set(entry.key, el);
                  } else {
                    pawnBodyRefs.current.delete(entry.key);
                  }
                }}
                shadowRef={(el) => {
                  if (el) {
                    pawnShadowRefs.current.set(entry.key, el);
                  } else {
                    pawnShadowRefs.current.delete(entry.key);
                  }
                }}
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
          className={`w-[54px] h-[54px] rounded-[16px] border-2 bg-white flex items-center justify-center transition-all duration-150 shrink-0 ${
            canHumanRoll
              ? 'cursor-pointer active:translate-y-[2px] hover:scale-[1.04]'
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

            <div className={`grid gap-2 ${isMultiplayer ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {!isMultiplayer && (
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
              )}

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

            {!isMultiplayer && (
              <>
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
                          startFreshMatch(color, gameState.botTier, gameState.fastBots, 1);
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
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
