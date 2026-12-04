import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FC,
  type PointerEvent,
} from 'react';
import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { AmcTouchViewProps } from '../../types/amc';
import { amcAudio } from '../../core/audioSynth';
import {
  computeCapturedMaterial,
  computeEvalBarWhitePercent,
  createDefaultChessPayload,
  evaluateGameOutcome,
  findCheckedKingSquare,
  formatChessClock,
  getLegalTargetsForSquare,
  getOutcomeResultScore,
  requiresPromotionChoice,
  restoreChessFromPayload,
  TIME_CONTROL_MS,
  type BotTier,
  type ChessOutcome,
  type LegalTargetInfo,
  type PersistedChessPayload,
  type TimeControlId,
} from './chessLogic';
import { requestProfessionalBotMove } from './stockfishClient';
import { StauntonPiece } from './StauntonPieces';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'] as const;
const PROMO_PIECES: readonly ('q' | 'r' | 'b' | 'n')[] = ['q', 'r', 'b', 'n'];

type PendingPromotion = {
  from: Square;
  to: Square;
  color: Color;
  fileIndex: number;
};

type DragState = {
  square: Square;
  piece: { type: PieceSymbol; color: Color };
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  active: boolean;
  wasAlreadySelected: boolean;
};

function getSquareFromCoords(
  clientX: number,
  clientY: number,
  rect: DOMRect,
  flipped: boolean
): Square | null {
  const rx = (clientX - rect.left) / Math.max(1, rect.width);
  const ry = (clientY - rect.top) / Math.max(1, rect.height);
  if (rx < 0 || rx >= 1 || ry < 0 || ry >= 1) {
    return null;
  }
  const col = Math.floor(rx * 8);
  const row = Math.floor(ry * 8);
  const fileIdx = flipped ? 7 - col : col;
  const rankIdx = flipped ? 7 - row : row;
  return `${FILES[fileIdx]}${RANKS[rankIdx]}` as Square;
}

function playChessMoveSound(san: string, isCapture: boolean, isCheckmate: boolean, isDraw: boolean): void {
  if (isCheckmate) {
    amcAudio.playTone(523, 120, 'triangle', 0.08, 659);
    return;
  }
  if (isDraw) {
    amcAudio.playTone(360, 140, 'sine', 0.06, 320);
    return;
  }
  if (san.includes('+')) {
    amcAudio.playTone(620, 85, 'triangle', 0.075, 480);
    return;
  }
  if (isCapture) {
    amcAudio.playTone(190, 65, 'triangle', 0.08, 95);
    return;
  }
  amcAudio.playTone(320, 42, 'sine', 0.055, 220);
}

export const ChessTouchView: FC<AmcTouchViewProps> = ({
  initialSavedState,
  layoutScale,
  editMode,
  settingsOpen = false,
  onCloseSettings,
  bridgeRef,
}) => {
  const chessRef = useRef<Chess>(new Chess());
  const boardRef = useRef<HTMLDivElement | null>(null);
  const botAbortRef = useRef<AbortController | null>(null);
  const requestEpochRef = useRef<number>(0);

  const [revision, setRevision] = useState(0);
  const [playerColor, setPlayerColor] = useState<Color>('w');
  const [botTier, setBotTier] = useState<BotTier>(2);
  const [timeControl, setTimeControl] = useState<TimeControlId>('rapid');
  const [whiteMs, setWhiteMs] = useState<number>(TIME_CONTROL_MS.rapid);
  const [blackMs, setBlackMs] = useState<number>(TIME_CONTROL_MS.rapid);
  const [flipped, setFlipped] = useState<boolean>(false);
  const [evalCp, setEvalCp] = useState<number | null>(20);
  const [evalMate, setEvalMate] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<ChessOutcome>({ kind: 'ongoing' });
  const [selectedSquare, setSelectedSquare] = useState<Square | null>(null);
  const [pendingPromo, setPendingPromo] = useState<PendingPromotion | null>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [botThinking, setBotThinking] = useState<boolean>(false);
  const [confirmResign, setConfirmResign] = useState<boolean>(false);

  const stateSnapshotRef = useRef<PersistedChessPayload>(createDefaultChessPayload());
  stateSnapshotRef.current = {
    pgn: chessRef.current.pgn(),
    fen: chessRef.current.fen(),
    playerColor,
    botTier,
    timeControl,
    whiteMs,
    blackMs,
    flipped,
    evalCp,
    evalMate,
    outcome,
  };

  const abortBotRequest = useCallback((): void => {
    requestEpochRef.current += 1;
    if (botAbortRef.current) {
      botAbortRef.current.abort();
      botAbortRef.current = null;
    }
    setBotThinking(false);
  }, []);

  const applyPayloadState = useCallback(
    (raw: Record<string, unknown>): boolean => {
      const restored = restoreChessFromPayload(raw);
      if (!restored) {
        return false;
      }
      abortBotRequest();
      chessRef.current = restored.chess;
      setPlayerColor(restored.payload.playerColor);
      setBotTier(restored.payload.botTier);
      setTimeControl(restored.payload.timeControl);
      setWhiteMs(restored.payload.whiteMs);
      setBlackMs(restored.payload.blackMs);
      setFlipped(restored.payload.flipped);
      setEvalCp(restored.payload.evalCp);
      setEvalMate(restored.payload.evalMate);
      setOutcome(restored.payload.outcome);
      setSelectedSquare(null);
      setPendingPromo(null);
      setDragState(null);
      setConfirmResign(false);
      setRevision((r) => r + 1);
      return true;
    },
    [abortBotRequest]
  );

  const startFreshGame = useCallback(
    (
      nextColor: Color = playerColor,
      nextTier: BotTier = botTier,
      nextTimeControl: TimeControlId = timeControl
    ): void => {
      abortBotRequest();
      chessRef.current = new Chess();
      const baseMs = TIME_CONTROL_MS[nextTimeControl];
      setPlayerColor(nextColor);
      setBotTier(nextTier);
      setTimeControl(nextTimeControl);
      setWhiteMs(baseMs);
      setBlackMs(baseMs);
      setFlipped(nextColor === 'b');
      setEvalCp(20);
      setEvalMate(null);
      setOutcome({ kind: 'ongoing' });
      setSelectedSquare(null);
      setPendingPromo(null);
      setDragState(null);
      setConfirmResign(false);
      setRevision((r) => r + 1);
    },
    [abortBotRequest, botTier, playerColor, timeControl]
  );

  useEffect(() => {
    if (initialSavedState) {
      applyPayloadState(initialSavedState);
    }
  }, [applyPayloadState, initialSavedState]);

  useEffect(() => {
    bridgeRef.current = {
      serialize: () => ({ ...stateSnapshotRef.current }),
      deserialize: (payload) => applyPayloadState(payload),
      reset: () => startFreshGame(playerColor, botTier, timeControl),
      getStatus: () => ({
        score: chessRef.current.history().length,
        state: outcome.kind === 'ongoing' ? 'playing' : 'gameover',
      }),
    };
    document.body.dataset.gameState = outcome.kind === 'ongoing' ? 'playing' : 'gameover';
  }, [applyPayloadState, botTier, bridgeRef, outcome.kind, playerColor, revision, startFreshGame, timeControl]);

  useEffect(() => {
    return () => {
      abortBotRequest();
    };
  }, [abortBotRequest]);

  const chess = chessRef.current;
  const turn = chess.turn();
  const moveHistory = chess.history({ verbose: true });
  const moveCount = moveHistory.length;
  const lastMove = moveCount > 0 ? moveHistory[moveCount - 1] : null;
  const isOngoing = outcome.kind === 'ongoing';
  const isPlayerTurn = isOngoing && turn === playerColor;

  useEffect(() => {
    if (!isOngoing || timeControl === 'unlimited' || moveCount === 0 || editMode) {
      return;
    }
    let lastTick = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const delta = Math.max(0, now - lastTick);
      lastTick = now;
      if (turn === 'w') {
        setWhiteMs((prev) => {
          const next = Math.max(0, prev - delta);
          if (next === 0) {
            abortBotRequest();
            amcAudio.hit();
            setOutcome({ kind: 'timeout', winner: 'b' });
          }
          return next;
        });
      } else {
        setBlackMs((prev) => {
          const next = Math.max(0, prev - delta);
          if (next === 0) {
            abortBotRequest();
            amcAudio.hit();
            setOutcome({ kind: 'timeout', winner: 'w' });
          }
          return next;
        });
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [abortBotRequest, editMode, isOngoing, moveCount, timeControl, turn]);

  useEffect(() => {
    if (!isOngoing || turn === playerColor || editMode) {
      return;
    }

    const epoch = requestEpochRef.current + 1;
    requestEpochRef.current = epoch;
    const controller = new AbortController();
    botAbortRef.current = controller;
    setBotThinking(true);
    setConfirmResign(false);

    const currentFen = chessRef.current.fen();

    void (async () => {
      const minDelay = new Promise<void>((resolve) => {
        window.setTimeout(resolve, 180);
      });
      const [result] = await Promise.all([
        requestProfessionalBotMove(currentFen, botTier, controller.signal),
        minDelay,
      ]);

      if (controller.signal.aborted || requestEpochRef.current !== epoch) {
        return;
      }

      setBotThinking(false);
      botAbortRef.current = null;

      if (!result || chessRef.current.fen() !== currentFen) {
        return;
      }

      try {
        const applied = chessRef.current.move({
          from: result.move.from,
          to: result.move.to,
          promotion: result.move.promotion,
        });
        if (!applied) {
          return;
        }
        const nextOutcome = evaluateGameOutcome(chessRef.current);
        setOutcome(nextOutcome);
        if (result.evalCp !== null || result.evalMate !== null) {
          setEvalCp(result.evalCp);
          setEvalMate(result.evalMate);
        }
        playChessMoveSound(
          applied.san,
          applied.isCapture() || applied.isEnPassant(),
          nextOutcome.kind === 'checkmate',
          nextOutcome.kind === 'stalemate' ||
            nextOutcome.kind === 'draw' ||
            nextOutcome.kind === 'threefold' ||
            nextOutcome.kind === 'fifty-move' ||
            nextOutcome.kind === 'insufficient'
        );
        setSelectedSquare(null);
        setPendingPromo(null);
        setRevision((r) => r + 1);
      } catch {
        setRevision((r) => r + 1);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [botTier, editMode, isOngoing, playerColor, revision, turn]);

  const legalTargets = useMemo<Map<Square, LegalTargetInfo>>(() => {
    const map = new Map<Square, LegalTargetInfo>();
    if (!selectedSquare || !isPlayerTurn || botThinking) {
      return map;
    }
    const targets = getLegalTargetsForSquare(chessRef.current, selectedSquare);
    for (const target of targets) {
      map.set(target.to, target);
    }
    return map;
  }, [botThinking, isPlayerTurn, revision, selectedSquare]);

  const checkedKingSquare = useMemo(() => findCheckedKingSquare(chessRef.current), [revision]);
  const captured = useMemo(() => computeCapturedMaterial(chessRef.current), [revision]);
  const evalWhitePct = useMemo(
    () => computeEvalBarWhitePercent(evalCp, evalMate),
    [evalCp, evalMate]
  );

  const commitPlayerMove = useCallback(
    (from: Square, to: Square, promotion?: 'q' | 'r' | 'b' | 'n'): boolean => {
      if (!isPlayerTurn || botThinking) {
        return false;
      }
      if (!promotion && requiresPromotionChoice(chessRef.current, from, to)) {
        const fileIdx = FILES.indexOf(to[0] as (typeof FILES)[number]);
        setPendingPromo({ from, to, color: playerColor, fileIndex: fileIdx });
        setSelectedSquare(null);
        return true;
      }
      try {
        const applied = chessRef.current.move({ from, to, promotion });
        if (!applied) {
          return false;
        }
        const nextOutcome = evaluateGameOutcome(chessRef.current);
        setOutcome(nextOutcome);
        setSelectedSquare(null);
        setPendingPromo(null);
        setConfirmResign(false);
        playChessMoveSound(
          applied.san,
          applied.isCapture() || applied.isEnPassant(),
          nextOutcome.kind === 'checkmate',
          nextOutcome.kind === 'stalemate' ||
            nextOutcome.kind === 'draw' ||
            nextOutcome.kind === 'threefold' ||
            nextOutcome.kind === 'fifty-move' ||
            nextOutcome.kind === 'insufficient'
        );
        setRevision((r) => r + 1);
        return true;
      } catch {
        return false;
      }
    },
    [botThinking, isPlayerTurn, playerColor]
  );

  const handleBoardPointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (editMode || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    if (!isOngoing) {
      amcAudio.select();
      startFreshGame(playerColor, botTier, timeControl);
      return;
    }
    if (pendingPromo) {
      setPendingPromo(null);
      return;
    }
    if (!isPlayerTurn || botThinking) return;
    const boardEl = boardRef.current;
    if (!boardEl) return;

    const sq = getSquareFromCoords(e.clientX, e.clientY, boardEl.getBoundingClientRect(), flipped);
    if (!sq) return;

    if (selectedSquare && legalTargets.has(sq)) {
      commitPlayerMove(selectedSquare, sq);
      return;
    }

    const piece = chessRef.current.get(sq);
    if (piece && piece.color === playerColor) {
      const wasAlreadySelected = selectedSquare === sq;
      setSelectedSquare(sq);
      setConfirmResign(false);
      amcAudio.haptic(4);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        return;
      }
      setDragState({
        square: sq,
        piece: { type: piece.type, color: piece.color },
        startX: e.clientX,
        startY: e.clientY,
        currentX: e.clientX,
        currentY: e.clientY,
        active: false,
        wasAlreadySelected,
      });
    } else {
      setSelectedSquare(null);
    }
  };

  const handleBoardPointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    if (!dragState) return;
    e.preventDefault();
    const movedDist = Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY);
    setDragState((prev) =>
      prev
        ? {
            ...prev,
            currentX: e.clientX,
            currentY: e.clientY,
            active: prev.active || movedDist > 6,
          }
        : null
    );
  };

  const handleBoardPointerUp = (e: PointerEvent<HTMLDivElement>): void => {
    if (!dragState) return;
    e.preventDefault();
    const boardEl = boardRef.current;
    const currentDrag = dragState;
    setDragState(null);

    if (!boardEl) return;
    const dropSquare = getSquareFromCoords(
      e.clientX,
      e.clientY,
      boardEl.getBoundingClientRect(),
      flipped
    );

    if (currentDrag.active) {
      if (dropSquare && dropSquare !== currentDrag.square) {
        const moved = commitPlayerMove(currentDrag.square, dropSquare);
        if (!moved) {
          setSelectedSquare(null);
        }
      }
    } else if (currentDrag.wasAlreadySelected && dropSquare === currentDrag.square) {
      setSelectedSquare(null);
    }
  };

  const handleUndo = (): void => {
    if (editMode) return;
    const historyLen = chessRef.current.history().length;
    if (historyLen === 0) return;
    if (playerColor === 'b' && historyLen <= 1) return;

    abortBotRequest();
    setConfirmResign(false);
    setPendingPromo(null);
    setSelectedSquare(null);

    if (outcome.kind !== 'ongoing') {
      if (chessRef.current.turn() === playerColor && historyLen >= 2) {
        chessRef.current.undo();
        chessRef.current.undo();
      } else {
        chessRef.current.undo();
      }
    } else if (chessRef.current.turn() === playerColor) {
      chessRef.current.undo();
      if (chessRef.current.turn() !== playerColor && chessRef.current.history().length > 0) {
        chessRef.current.undo();
      }
    } else {
      chessRef.current.undo();
    }

    setOutcome(evaluateGameOutcome(chessRef.current));
    amcAudio.click();
    setRevision((r) => r + 1);
  };

  const handleFlip = (): void => {
    if (editMode) return;
    amcAudio.click();
    setFlipped((f) => !f);
  };

  useEffect(() => {
    if (!settingsOpen) {
      setConfirmResign(false);
    }
  }, [settingsOpen]);

  const handleSelectSide = (nextColor: Color): void => {
    if (nextColor === playerColor) return;
    amcAudio.select();
    startFreshGame(nextColor, botTier, timeControl);
  };

  const handleSelectBotTier = (nextTier: BotTier): void => {
    if (nextTier === botTier) return;
    amcAudio.click();
    setBotTier(nextTier);
  };

  const handleSelectTimeControl = (nextTc: TimeControlId): void => {
    if (nextTc === timeControl) return;
    amcAudio.click();
    if (moveCount === 0) {
      setTimeControl(nextTc);
      setWhiteMs(TIME_CONTROL_MS[nextTc]);
      setBlackMs(TIME_CONTROL_MS[nextTc]);
    } else {
      startFreshGame(playerColor, botTier, nextTc);
    }
  };

  const handleResignOrRestart = (): void => {
    if (editMode) return;
    if (!isOngoing || moveCount === 0) {
      amcAudio.select();
      startFreshGame(playerColor, botTier, timeControl);
      onCloseSettings?.();
      return;
    }
    if (!confirmResign) {
      amcAudio.click();
      setConfirmResign(true);
      return;
    }
    abortBotRequest();
    amcAudio.hit();
    setConfirmResign(false);
    setOutcome({ kind: 'resign', winner: playerColor === 'w' ? 'b' : 'w' });
    onCloseSettings?.();
  };

  const topColor: Color = flipped ? 'w' : 'b';
  const bottomColor: Color = flipped ? 'b' : 'w';
  const topCaptured = topColor === 'w' ? captured.capturedByWhite : captured.capturedByBlack;
  const bottomCaptured = bottomColor === 'w' ? captured.capturedByWhite : captured.capturedByBlack;
  const topAdv = topColor === 'w' ? captured.whiteAdvantage : captured.blackAdvantage;
  const bottomAdv = bottomColor === 'w' ? captured.whiteAdvantage : captured.blackAdvantage;
  const topClockMs = topColor === 'w' ? whiteMs : blackMs;
  const bottomClockMs = bottomColor === 'w' ? whiteMs : blackMs;
  const topActive = isOngoing && turn === topColor && moveCount > 0;
  const bottomActive = isOngoing && turn === bottomColor && moveCount > 0;
  const topIsBot = topColor !== playerColor;
  const bottomIsBot = bottomColor !== playerColor;

  const canUndo =
    moveCount > 0 && !(playerColor === 'b' && moveCount === 1) && !editMode;

  const boardMatrix = chess.board();
  const displayRows = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const displayCols = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  const evalBottomFillPct = flipped ? 100 - evalWhitePct : evalWhitePct;
  const evalTopIsWhite = flipped;

  const renderStrip = (
    sideColor: Color,
    isBotSide: boolean,
    pieces: PieceSymbol[],
    advantage: number,
    clockMs: number,
    isClockActive: boolean
  ) => (
    <div className="w-full max-w-[344px] flex items-center justify-between gap-2 px-0.5 h-8 shrink-0">
      <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
        <div
          className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${
            sideColor === 'w'
              ? 'bg-white border-[#CBD5E1] text-[#0F172A]'
              : 'bg-[#0F172A] border-[#0F172A] text-white'
          }`}
          aria-hidden="true"
        >
          <span className="material-symbols-rounded text-[15px] amc-icon-filled">
            {isBotSide ? 'smart_toy' : 'person'}
          </span>
        </div>

        {isBotSide && (
          <div className="flex items-center gap-1 shrink-0">
            <span className="font-mono text-[10px] font-semibold tracking-tight text-[#475569] bg-[#E8EEF5] px-1.5 py-0.5 rounded">
              {botTier === 1 ? 'I' : botTier === 2 ? 'II' : 'III'}
            </span>
            {botThinking && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-[#2563EB] animate-pulse"
                aria-label="Engine thinking"
              />
            )}
          </div>
        )}

        <div className="flex items-center -space-x-1.5 min-w-0 overflow-hidden">
          {pieces.slice(0, 12).map((p, idx) => (
            <div key={`${p}-${idx}`} className="w-4 h-4 shrink-0">
              <StauntonPiece type={p} color={sideColor === 'w' ? 'b' : 'w'} />
            </div>
          ))}
        </div>

        {advantage > 0 && (
          <span className="font-mono text-[11px] font-semibold text-[#475569] shrink-0">
            +{advantage}
          </span>
        )}
      </div>

      <div
        className={`font-mono text-[12px] font-semibold tabular-nums px-2 py-0.5 rounded-md border shrink-0 transition-colors ${
          isClockActive
            ? 'bg-[#0F172A] text-white border-[#0F172A]'
            : 'bg-[#E8EEF5] text-[#475569] border-[#CBD5E1]'
        } ${timeControl !== 'unlimited' && clockMs < 20_000 && isClockActive ? 'ring-1 ring-[#DC2626]' : ''}`}
      >
        {timeControl === 'unlimited' ? '∞' : formatChessClock(clockMs)}
      </div>
    </div>
  );

  const promoVisualCol = pendingPromo
    ? flipped
      ? 7 - pendingPromo.fileIndex
      : pendingPromo.fileIndex
    : 0;
  const promoFromTop = pendingPromo
    ? (pendingPromo.color === 'w' && !flipped) || (pendingPromo.color === 'b' && flipped)
    : true;

  return (
    <div
      className="w-full flex flex-col items-center justify-center gap-2.5 select-none touch-none"
      onContextMenu={(e) => e.preventDefault()}
      data-testid="amc-chess-view"
      data-turn={turn}
      data-moves={moveCount}
      data-outcome={outcome.kind}
    >
      {renderStrip(topColor, topIsBot, topCaptured, topAdv, topClockMs, topActive)}

      <div
        style={{
          transform: `scale(${layoutScale})`,
        }}
        className={`w-full max-w-[344px] flex items-stretch rounded-[12px] border-[3px] border-[#334155] bg-[#334155] overflow-hidden shadow-[0_8px_20px_-8px_rgba(15,23,42,0.22)] transition-transform ${
          editMode ? 'ring-2 ring-dashed ring-[#2563EB]' : ''
        }`}
      >
        <div
          className={`w-[5px] shrink-0 flex flex-col overflow-hidden border-r border-[#334155] ${
            evalTopIsWhite ? 'bg-white' : 'bg-[#0F172A]'
          }`}
          aria-hidden="true"
        >
          <div
            className="w-full transition-[height] duration-300 ease-out"
            style={{
              height: `${100 - evalBottomFillPct}%`,
            }}
          />
          <div
            className={`w-full flex-1 ${evalTopIsWhite ? 'bg-[#0F172A]' : 'bg-white'}`}
          />
        </div>

        <div
          ref={boardRef}
          onPointerDown={handleBoardPointerDown}
          onPointerMove={handleBoardPointerMove}
          onPointerUp={handleBoardPointerUp}
          onPointerCancel={() => setDragState(null)}
          onLostPointerCapture={() => setDragState(null)}
          onContextMenu={(e) => e.preventDefault()}
          className="relative flex-1 aspect-square grid grid-cols-8 grid-rows-8 touch-none select-none cursor-pointer"
          data-testid="chess-board"
        >
          {displayRows.map((boardRow, visualRow) =>
            displayCols.map((boardCol, visualCol) => {
              const sq = `${FILES[boardCol]}${RANKS[boardRow]}` as Square;
              const isLight = (boardRow + boardCol) % 2 === 0;
              const piece = boardMatrix[boardRow][boardCol];
              const isSelected = selectedSquare === sq;
              const isLastFrom = lastMove?.from === sq;
              const isLastTo = lastMove?.to === sq;
              const targetInfo = legalTargets.get(sq);
              const isCheckedKing = checkedKingSquare === sq;
              const isBeingDragged = dragState?.active && dragState.square === sq;

              const baseBg = isLight ? 'bg-[#F1F5F9]' : 'bg-[#94A3B8]';
              const coordColor = isLight ? 'text-[#64748B]' : 'text-[#F8FAFC]';

              return (
                <div
                  key={sq}
                  data-square={sq}
                  aria-label={`Square ${sq}${piece ? ` ${piece.color === 'w' ? 'White' : 'Black'} ${piece.type}` : ''}`}
                  className={`relative w-full h-full flex items-center justify-center ${baseBg}`}
                >
                  {(isLastFrom || isLastTo) && (
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{ backgroundColor: 'rgba(59, 130, 246, 0.28)' }}
                    />
                  )}

                  {isSelected && (
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{ backgroundColor: 'rgba(37, 99, 235, 0.32)' }}
                    />
                  )}

                  {isCheckedKing && (
                    <div
                      className="absolute inset-0 pointer-events-none"
                      style={{
                        background:
                          'radial-gradient(circle, rgba(220, 38, 38, 0.85) 0%, rgba(220, 38, 38, 0.35) 58%, transparent 76%)',
                      }}
                    />
                  )}

                  {visualCol === 0 && (
                    <span
                      className={`absolute top-[1.5px] left-[2.5px] font-mono text-[8.5px] leading-none font-bold pointer-events-none ${coordColor}`}
                    >
                      {RANKS[boardRow]}
                    </span>
                  )}

                  {visualRow === 7 && (
                    <span
                      className={`absolute bottom-[1.5px] right-[2.5px] font-mono text-[8.5px] leading-none font-bold pointer-events-none ${coordColor}`}
                    >
                      {FILES[boardCol]}
                    </span>
                  )}

                  {piece && !isBeingDragged && (
                    <div className="relative z-10 w-[86%] h-[86%] pointer-events-none">
                      <StauntonPiece type={piece.type} color={piece.color} />
                    </div>
                  )}

                  {targetInfo && !targetInfo.isCapture && (
                    <div
                      className="absolute z-20 w-[28%] h-[28%] rounded-full pointer-events-none"
                      style={{ backgroundColor: 'rgba(24, 24, 27, 0.28)' }}
                      data-legal-target={sq}
                    />
                  )}

                  {targetInfo && targetInfo.isCapture && (
                    <div
                      className="absolute z-20 inset-[4%] rounded-full border-[3.5px] pointer-events-none"
                      style={{ borderColor: 'rgba(24, 24, 27, 0.32)' }}
                      data-legal-target={sq}
                    />
                  )}
                </div>
              );
            })
          )}

          {pendingPromo && (
            <div
              className="absolute inset-0 z-30 bg-black/35"
              onPointerDown={(e) => {
                e.stopPropagation();
                setPendingPromo(null);
              }}
              data-testid="chess-promotion-picker"
            >
              <div
                style={{
                  left: `${promoVisualCol * 12.5}%`,
                  top: promoFromTop ? '0%' : '50%',
                  width: '12.5%',
                  height: '50%',
                }}
                className="absolute flex flex-col bg-white border-2 border-[#18181B] shadow-xl overflow-hidden"
                onPointerDown={(e) => e.stopPropagation()}
              >
                {(promoFromTop ? PROMO_PIECES : [...PROMO_PIECES].reverse()).map((promoType) => (
                  <button
                    key={promoType}
                    type="button"
                    aria-label={`Promote to ${promoType}`}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={() => {
                      commitPlayerMove(pendingPromo.from, pendingPromo.to, promoType);
                    }}
                    className="flex-1 w-full flex items-center justify-center hover:bg-[#E4E4E7] active:bg-[#D4D4D8] cursor-pointer p-0.5"
                  >
                    <StauntonPiece type={promoType} color={pendingPromo.color} />
                  </button>
                ))}
              </div>
            </div>
          )}

          {!isOngoing && (
            <div
              className="absolute inset-0 z-30 bg-white/88 flex flex-col items-center justify-center gap-3"
              data-testid="chess-gameover-overlay"
            >
              <div className="font-mono text-[32px] font-bold tracking-tight text-[#18181B] leading-none">
                {getOutcomeResultScore(outcome)}
              </div>
              <span
                className="material-symbols-rounded text-[22px] text-[#52525B]"
                aria-hidden="true"
              >
                {outcome.kind === 'checkmate'
                  ? 'workspace_premium'
                  : outcome.kind === 'timeout'
                    ? 'timer_off'
                    : outcome.kind === 'resign'
                      ? 'flag'
                      : 'handshake'}
              </span>
              <button
                type="button"
                aria-label="New game"
                onContextMenu={(e) => e.preventDefault()}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => {
                  amcAudio.select();
                  startFreshGame(playerColor, botTier, timeControl);
                }}
                className="w-12 h-12 rounded-full bg-[#18181B] text-white flex items-center justify-center shadow-md active:scale-90 transition-transform cursor-pointer"
              >
                <span className="material-symbols-rounded text-[26px] amc-icon-filled">
                  play_arrow
                </span>
              </button>
            </div>
          )}
        </div>
      </div>

      {dragState?.active && (
        <div
          className="fixed z-50 pointer-events-none"
          style={{
            left: dragState.currentX - 28,
            top: dragState.currentY - 52,
            width: 56,
            height: 56,
            filter: 'drop-shadow(0 6px 8px rgba(0,0,0,0.28))',
          }}
        >
          <StauntonPiece type={dragState.piece.type} color={dragState.piece.color} />
        </div>
      )}

      {renderStrip(bottomColor, bottomIsBot, bottomCaptured, bottomAdv, bottomClockMs, bottomActive)}

      {settingsOpen && (
        <div
          className="absolute inset-0 z-40 bg-[#0F172A]/28 backdrop-blur-[3px] flex items-center justify-center p-5"
          role="dialog"
          aria-modal="true"
          aria-label="Chess settings"
          data-testid="chess-settings-modal"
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
                aria-label="Close chess settings"
                onContextMenu={(e) => e.preventDefault()}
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

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                aria-label="Undo move"
                disabled={!canUndo}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => {
                  handleUndo();
                  onCloseSettings?.();
                }}
                className="h-11 rounded-2xl amc-keycap border border-[#CBD5E1] text-[#1E293B] hover:text-[#2563EB] flex items-center justify-center disabled:opacity-35 cursor-pointer disabled:cursor-default"
              >
                <span className="material-symbols-rounded text-[22px]">undo</span>
              </button>

              <button
                type="button"
                aria-label="Flip board"
                aria-pressed={flipped}
                onContextMenu={(e) => e.preventDefault()}
                onClick={handleFlip}
                className={`h-11 rounded-2xl flex items-center justify-center cursor-pointer transition-all ${
                  flipped
                    ? 'amc-keycap-accent text-white'
                    : 'amc-keycap border border-[#CBD5E1] text-[#1E293B] hover:text-[#2563EB]'
                }`}
              >
                <span className="material-symbols-rounded text-[22px]">swap_vert</span>
              </button>

              <button
                type="button"
                aria-label={
                  !isOngoing || moveCount === 0
                    ? 'New game'
                    : confirmResign
                      ? 'Confirm resign'
                      : 'Resign'
                }
                onContextMenu={(e) => e.preventDefault()}
                onClick={handleResignOrRestart}
                className={`h-11 rounded-2xl flex items-center justify-center transition-all cursor-pointer ${
                  confirmResign
                    ? 'bg-[#DC2626] border border-[#B91C1C] text-white shadow-[0_3px_0_#991B1B]'
                    : 'amc-keycap border border-[#CBD5E1] text-[#1E293B] hover:text-[#2563EB]'
                }`}
              >
                <span className="material-symbols-rounded text-[22px]">
                  {!isOngoing || moveCount === 0 ? 'restart_alt' : confirmResign ? 'check' : 'flag'}
                </span>
              </button>
            </div>

            <div className="bg-[#E8EEF5] border border-[#CBD5E1]/80 p-1 rounded-2xl grid grid-cols-2 gap-1">
              <button
                type="button"
                aria-label="Play as White"
                aria-pressed={playerColor === 'w'}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => handleSelectSide('w')}
                className={`h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                  playerColor === 'w'
                    ? 'bg-white border border-[#93C5FD] shadow-[0_2px_0_#CBD5E1] ring-1 ring-[#2563EB]/30'
                    : 'hover:bg-white/60'
                }`}
              >
                <div className="w-6 h-6 pointer-events-none">
                  <StauntonPiece type="k" color="w" />
                </div>
              </button>

              <button
                type="button"
                aria-label="Play as Black"
                aria-pressed={playerColor === 'b'}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => handleSelectSide('b')}
                className={`h-10 rounded-xl flex items-center justify-center transition-all cursor-pointer ${
                  playerColor === 'b'
                    ? 'bg-white border border-[#93C5FD] shadow-[0_2px_0_#CBD5E1] ring-1 ring-[#2563EB]/30'
                    : 'hover:bg-white/60'
                }`}
              >
                <div className="w-6 h-6 pointer-events-none">
                  <StauntonPiece type="k" color="b" />
                </div>
              </button>
            </div>

            <div className="bg-[#E8EEF5] border border-[#CBD5E1]/80 p-1 rounded-2xl grid grid-cols-3 gap-1">
              {([1, 2, 3] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  aria-label={`Bot strength level ${tier}`}
                  aria-pressed={botTier === tier}
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={() => handleSelectBotTier(tier)}
                  className={`h-10 rounded-xl font-mono text-[13px] font-bold tracking-wider flex items-center justify-center gap-1 transition-all cursor-pointer ${
                    botTier === tier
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

            <div className="bg-[#E8EEF5] border border-[#CBD5E1]/80 p-1 rounded-2xl grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'unlimited', icon: 'all_inclusive', text: '' },
                  { id: 'blitz', icon: 'bolt', text: '5m' },
                  { id: 'rapid', icon: 'timer', text: '10m' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-label={`Time control ${opt.id}`}
                  aria-pressed={timeControl === opt.id}
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={() => handleSelectTimeControl(opt.id)}
                  className={`h-10 rounded-xl font-mono text-[12px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer ${
                    timeControl === opt.id
                      ? 'bg-[#2563EB] text-white shadow-[0_2px_0_#1D4ED8]'
                      : 'text-[#475569] hover:bg-white/60 hover:text-[#0F172A]'
                  }`}
                >
                  <span className="material-symbols-rounded text-[17px]">{opt.icon}</span>
                  {opt.text && <span>{opt.text}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
