import { bool, fields, finite, integer, oneOf } from '../../core/saveFields';
import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js';

export type BotTier = 1 | 2 | 3;

export type TimeControlId = 'rapid' | 'blitz' | 'unlimited';

export type ChessOutcome =
  | { kind: 'ongoing' }
  | { kind: 'checkmate'; winner: Color }
  | { kind: 'stalemate' }
  | { kind: 'threefold' }
  | { kind: 'fifty-move' }
  | { kind: 'insufficient' }
  | { kind: 'draw' }
  | { kind: 'timeout'; winner: Color }
  | { kind: 'resign'; winner: Color };

export type LegalTargetInfo = {
  to: Square;
  isCapture: boolean;
  isPromotion: boolean;
};

export type CapturedMaterialSummary = {
  capturedByWhite: PieceSymbol[];
  capturedByBlack: PieceSymbol[];
  whiteAdvantage: number;
  blackAdvantage: number;
};

export type ParsedUciMove = {
  from: Square;
  to: Square;
  promotion?: 'q' | 'r' | 'b' | 'n';
};

export type PersistedChessPayload = {
  pgn: string;
  fen: string;
  playerCount?: 1 | 2;
  playerColor: Color;
  botTier: BotTier;
  timeControl: TimeControlId;
  whiteMs: number;
  blackMs: number;
  flipped: boolean;
  evalCp: number | null;
  evalMate: number | null;
  outcome: ChessOutcome;
};

export const BOT_TIER_DEPTH: Readonly<Record<BotTier, number>> = {
  1: 5,
  2: 10,
  3: 14,
};

export const TIME_CONTROL_MS: Readonly<Record<TimeControlId, number>> = {
  rapid: 600_000,
  blitz: 300_000,
  unlimited: 0,
};

const PIECE_VALUES: Readonly<Record<PieceSymbol, number>> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

const MATERIAL_POINTS: Readonly<Record<PieceSymbol, number>> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const STARTING_COUNTS: Readonly<Record<Exclude<PieceSymbol, 'k'>, number>> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const CAPTURE_ORDER: readonly Exclude<PieceSymbol, 'k'>[] = ['q', 'r', 'b', 'n', 'p'];

const PAWN_PST: readonly number[] = [
  0, 0, 0, 0, 0, 0, 0, 0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
  5, 5, 10, 27, 27, 10, 5, 5,
  0, 0, 0, 24, 24, 0, 0, 0,
  5, -5, -10, 0, 0, -10, -5, 5,
  5, 10, 10, -20, -20, 10, 10, 5,
  0, 0, 0, 0, 0, 0, 0, 0,
];

const KNIGHT_PST: readonly number[] = [
  -50, -40, -30, -30, -30, -30, -40, -50,
  -40, -20, 0, 0, 0, 0, -20, -40,
  -30, 0, 12, 16, 16, 12, 0, -30,
  -30, 5, 16, 22, 22, 16, 5, -30,
  -30, 0, 16, 22, 22, 16, 0, -30,
  -30, 5, 12, 16, 16, 12, 5, -30,
  -40, -20, 0, 5, 5, 0, -20, -40,
  -50, -40, -30, -30, -30, -30, -40, -50,
];

const BISHOP_PST: readonly number[] = [
  -20, -10, -10, -10, -10, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 8, 12, 12, 8, 0, -10,
  -10, 5, 8, 12, 12, 8, 5, -10,
  -10, 0, 12, 12, 12, 12, 0, -10,
  -10, 10, 10, 10, 10, 10, 10, -10,
  -10, 6, 0, 0, 0, 0, 6, -10,
  -20, -10, -10, -10, -10, -10, -10, -20,
];

const ROOK_PST: readonly number[] = [
  0, 0, 0, 0, 0, 0, 0, 0,
  6, 12, 12, 12, 12, 12, 12, 6,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  0, 0, 4, 8, 8, 4, 0, 0,
];

const QUEEN_PST: readonly number[] = [
  -20, -10, -10, -5, -5, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 5, 5, 5, 0, -10,
  -5, 0, 5, 5, 5, 5, 0, -5,
  0, 0, 5, 5, 5, 5, 0, -5,
  -10, 5, 5, 5, 5, 5, 0, -10,
  -10, 0, 5, 0, 0, 0, 0, -10,
  -20, -10, -10, -5, -5, -10, -10, -20,
];

const KING_MID_PST: readonly number[] = [
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -20, -30, -30, -40, -40, -30, -30, -20,
  -10, -20, -20, -20, -20, -20, -20, -10,
  20, 20, 0, 0, 0, 0, 20, 20,
  20, 32, 10, 0, 0, 10, 32, 20,
];

const PST_MAP: Readonly<Record<PieceSymbol, readonly number[]>> = {
  p: PAWN_PST,
  n: KNIGHT_PST,
  b: BISHOP_PST,
  r: ROOK_PST,
  q: QUEEN_PST,
  k: KING_MID_PST,
};

export function evaluateGameOutcome(chess: Chess): ChessOutcome {
  if (chess.isCheckmate()) {
    const winner: Color = chess.turn() === 'w' ? 'b' : 'w';
    return { kind: 'checkmate', winner };
  }
  if (chess.isStalemate()) {
    return { kind: 'stalemate' };
  }
  if (chess.isThreefoldRepetition()) {
    return { kind: 'threefold' };
  }
  if (chess.isInsufficientMaterial()) {
    return { kind: 'insufficient' };
  }
  if (chess.isDrawByFiftyMoves()) {
    return { kind: 'fifty-move' };
  }
  if (chess.isDraw()) {
    return { kind: 'draw' };
  }
  return { kind: 'ongoing' };
}

export function getOutcomeResultScore(outcome: ChessOutcome): string {
  if (outcome.kind === 'ongoing') return '';
  if (outcome.kind === 'checkmate' || outcome.kind === 'timeout' || outcome.kind === 'resign') {
    return outcome.winner === 'w' ? '1–0' : '0–1';
  }
  return '½–½';
}

export function getLegalTargetsForSquare(chess: Chess, square: Square): LegalTargetInfo[] {
  const verboseMoves = chess.moves({ square, verbose: true });
  const byDest = new Map<Square, LegalTargetInfo>();
  for (const mv of verboseMoves) {
    const existing = byDest.get(mv.to);
    const isCapture = mv.isCapture() || mv.isEnPassant();
    const isPromotion = mv.isPromotion();
    if (!existing) {
      byDest.set(mv.to, { to: mv.to, isCapture, isPromotion });
    } else {
      byDest.set(mv.to, {
        to: mv.to,
        isCapture: existing.isCapture || isCapture,
        isPromotion: existing.isPromotion || isPromotion,
      });
    }
  }
  return Array.from(byDest.values());
}

export function requiresPromotionChoice(chess: Chess, from: Square, to: Square): boolean {
  const verboseMoves = chess.moves({ square: from, verbose: true });
  return verboseMoves.some((mv) => mv.to === to && mv.isPromotion());
}

export function findCheckedKingSquare(chess: Chess): Square | null {
  if (!chess.inCheck()) {
    return null;
  }
  const turn = chess.turn();
  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const sq = board[r][c];
      if (sq && sq.type === 'k' && sq.color === turn) {
        return sq.square;
      }
    }
  }
  return null;
}

export function computeCapturedMaterial(chess: Chess): CapturedMaterialSummary {
  const counts: Record<Color, Record<Exclude<PieceSymbol, 'k'>, number>> = {
    w: { q: 0, r: 0, b: 0, n: 0, p: 0 },
    b: { q: 0, r: 0, b: 0, n: 0, p: 0 },
  };
  let whiteMaterial = 0;
  let blackMaterial = 0;

  const board = chess.board();
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = board[r][c];
      if (!piece || piece.type === 'k') continue;
      counts[piece.color][piece.type] += 1;
      if (piece.color === 'w') {
        whiteMaterial += MATERIAL_POINTS[piece.type];
      } else {
        blackMaterial += MATERIAL_POINTS[piece.type];
      }
    }
  }

  const capturedByWhite: PieceSymbol[] = [];
  const capturedByBlack: PieceSymbol[] = [];

  for (const p of CAPTURE_ORDER) {
    const missingBlack = Math.max(0, STARTING_COUNTS[p] - counts.b[p]);
    for (let i = 0; i < missingBlack; i += 1) {
      capturedByWhite.push(p);
    }
    const missingWhite = Math.max(0, STARTING_COUNTS[p] - counts.w[p]);
    for (let i = 0; i < missingWhite; i += 1) {
      capturedByBlack.push(p);
    }
  }

  const diff = whiteMaterial - blackMaterial;
  return {
    capturedByWhite,
    capturedByBlack,
    whiteAdvantage: diff > 0 ? diff : 0,
    blackAdvantage: diff < 0 ? -diff : 0,
  };
}

function normalizeCastlingUci(chess: Chess, from: string, to: string): string {
  const piece = chess.get(from as Square);
  if (piece?.type !== 'k') {
    return to;
  }
  if (from === 'e1' && to === 'h1') return 'g1';
  if (from === 'e1' && to === 'a1') return 'c1';
  if (from === 'e8' && to === 'h8') return 'g8';
  if (from === 'e8' && to === 'a8') return 'c8';
  return to;
}

export function parseAndValidateUciMove(chess: Chess, rawUci: string): ParsedUciMove | null {
  const cleaned = rawUci.trim().toLowerCase();
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(cleaned)) {
    return null;
  }
  const from = cleaned.slice(0, 2) as Square;
  const rawTo = cleaned.slice(2, 4);
  const to = normalizeCastlingUci(chess, from, rawTo) as Square;
  const promoRaw = cleaned.length === 5 ? (cleaned[4] as 'q' | 'r' | 'b' | 'n') : undefined;

  const legalMoves = chess.moves({ square: from, verbose: true });
  const match = legalMoves.find(
    (mv) =>
      mv.to === to &&
      (mv.isPromotion() ? mv.promotion === (promoRaw ?? 'q') : promoRaw === undefined)
  );
  if (!match) {
    return null;
  }
  return {
    from: match.from,
    to: match.to,
    promotion: match.isPromotion() ? (match.promotion as 'q' | 'r' | 'b' | 'n') : undefined,
  };
}

function evaluateBoardStatic(chess: Chess): number {
  const board = chess.board();
  let score = 0;
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const piece = board[r][c];
      if (!piece) continue;
      const base = PIECE_VALUES[piece.type];
      const table = PST_MAP[piece.type];
      const idx = piece.color === 'w' ? r * 8 + c : (7 - r) * 8 + c;
      const val = base + table[idx];
      score += piece.color === 'w' ? val : -val;
    }
  }
  return chess.turn() === 'w' ? score : -score;
}

function scoreMoveOrdering(mv: Move): number {
  let score = 0;
  if (mv.captured) {
    score += 10 * PIECE_VALUES[mv.captured] - PIECE_VALUES[mv.piece];
  }
  if (mv.promotion) {
    score += PIECE_VALUES[mv.promotion];
  }
  if (mv.san.includes('+')) {
    score += 50;
  }
  return score;
}

function quiescence(chess: Chess, alpha: number, beta: number, qDepth: number): number {
  const standPat = evaluateBoardStatic(chess);
  if (standPat >= beta) return beta;
  let bestAlpha = alpha;
  if (standPat > bestAlpha) bestAlpha = standPat;
  if (qDepth <= 0) return bestAlpha;

  const captures = chess
    .moves({ verbose: true })
    .filter((mv) => mv.isCapture() || mv.isPromotion())
    .sort((a, b) => scoreMoveOrdering(b) - scoreMoveOrdering(a));

  for (const mv of captures) {
    chess.move(mv);
    const score = -quiescence(chess, -beta, -bestAlpha, qDepth - 1);
    chess.undo();
    if (score >= beta) return beta;
    if (score > bestAlpha) bestAlpha = score;
  }
  return bestAlpha;
}

function negamax(chess: Chess, depth: number, alpha: number, beta: number): number {
  if (chess.isCheckmate()) {
    return -100000 - depth * 10;
  }
  if (chess.isDraw()) {
    return 0;
  }
  if (depth <= 0) {
    return quiescence(chess, alpha, beta, 3);
  }

  const moves = chess
    .moves({ verbose: true })
    .sort((a, b) => scoreMoveOrdering(b) - scoreMoveOrdering(a));

  let bestAlpha = alpha;
  for (const mv of moves) {
    chess.move(mv);
    const score = -negamax(chess, depth - 1, -beta, -bestAlpha);
    chess.undo();
    if (score >= beta) return beta;
    if (score > bestAlpha) bestAlpha = score;
  }
  return bestAlpha;
}

export function computeLocalFallbackMove(
  fen: string,
  tier: BotTier
): { move: ParsedUciMove; evalCp: number } | null {
  const chess = new Chess(fen);
  const moves = chess
    .moves({ verbose: true })
    .sort((a, b) => scoreMoveOrdering(b) - scoreMoveOrdering(a));
  if (moves.length === 0) {
    return null;
  }

  const searchDepth = tier === 1 ? 2 : 3;
  let bestMove = moves[0];
  let bestScore = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  for (const mv of moves) {
    chess.move(mv);
    const score = -negamax(chess, searchDepth - 1, -beta, -alpha);
    chess.undo();
    if (score > bestScore) {
      bestScore = score;
      bestMove = mv;
    }
    if (score > alpha) {
      alpha = score;
    }
  }

  const whitePerspectiveCp = chess.turn() === 'w' ? bestScore : -bestScore;
  return {
    move: {
      from: bestMove.from,
      to: bestMove.to,
      promotion: bestMove.isPromotion()
        ? (bestMove.promotion as 'q' | 'r' | 'b' | 'n')
        : undefined,
    },
    evalCp: Math.max(-2000, Math.min(2000, Math.round(whitePerspectiveCp))),
  };
}

export function computeEvalBarWhitePercent(evalCp: number | null, evalMate: number | null): number {
  if (evalMate !== null) {
    if (evalMate > 0) return 96;
    if (evalMate < 0) return 4;
    return 50;
  }
  if (evalCp === null) {
    return 50;
  }
  const pawns = evalCp / 100;
  const sigmoid = 50 + 46 * (2 / (1 + Math.exp(-0.42 * pawns)) - 1);
  return Math.max(4, Math.min(96, Math.round(sigmoid)));
}

export function formatChessClock(ms: number): string {
  const clamped = Math.max(0, ms);
  const totalSec = Math.floor(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  if (clamped < 10_000 && clamped > 0) {
    const tenths = Math.floor((clamped % 1000) / 100);
    return `0:${String(secs).padStart(2, '0')}.${tenths}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function createDefaultChessPayload(playerCount: 1 | 2 = 1): PersistedChessPayload {
  const chess = new Chess();
  return {
    pgn: '',
    fen: chess.fen(),
    playerCount,
    playerColor: 'w',
    botTier: 2,
    timeControl: 'rapid',
    whiteMs: TIME_CONTROL_MS.rapid,
    blackMs: TIME_CONTROL_MS.rapid,
    flipped: false,
    evalCp: 20,
    evalMate: null,
    outcome: { kind: 'ongoing' },
  };
}

function isValidOutcome(raw: unknown): raw is ChessOutcome {
  if (typeof raw !== 'object' || raw === null) return false;
  const obj = raw as Record<string, unknown>;
  switch (obj.kind) {
    case 'ongoing':
    case 'stalemate':
    case 'threefold':
    case 'fifty-move':
    case 'insufficient':
    case 'draw':
      return true;
    case 'checkmate':
    case 'timeout':
    case 'resign':
      return obj.winner === 'w' || obj.winner === 'b';
    default:
      return false;
  }
}

export function restoreChessFromPayload(
  raw: Record<string, unknown>
): { chess: Chess; payload: PersistedChessPayload } | null {
  const chess = new Chess();
  const pgn = typeof raw.pgn === 'string' ? raw.pgn : '';
  const fen = typeof raw.fen === 'string' ? raw.fen : '';

  let loaded = false;
  if (pgn.trim().length > 0) {
    try {
      chess.loadPgn(pgn);
      loaded = true;
    } catch {
      loaded = false;
    }
  }
  if (!loaded && fen.trim().length > 0) {
    try {
      chess.load(fen);
      loaded = true;
    } catch {
      return null;
    }
  }
  if (!loaded) {
    return null;
  }

  const playerCount: 1 | 2 = raw.playerCount === 2 ? 2 : 1;
  const playerColor: Color = raw.playerColor === 'b' ? 'b' : 'w';
  const botTier: BotTier = raw.botTier === 1 || raw.botTier === 2 || raw.botTier === 3 ? raw.botTier : 2;
  const timeControl: TimeControlId =
    raw.timeControl === 'blitz' || raw.timeControl === 'unlimited' || raw.timeControl === 'rapid'
      ? raw.timeControl
      : 'rapid';
  const defaultMs = TIME_CONTROL_MS[timeControl];
  const whiteMs =
    typeof raw.whiteMs === 'number' && Number.isFinite(raw.whiteMs)
      ? Math.max(0, Math.round(raw.whiteMs))
      : defaultMs;
  const blackMs =
    typeof raw.blackMs === 'number' && Number.isFinite(raw.blackMs)
      ? Math.max(0, Math.round(raw.blackMs))
      : defaultMs;
  const flipped = typeof raw.flipped === 'boolean' ? raw.flipped : playerColor === 'b';
  const evalCp =
    typeof raw.evalCp === 'number' && Number.isFinite(raw.evalCp) ? Math.round(raw.evalCp) : null;
  const evalMate =
    typeof raw.evalMate === 'number' && Number.isFinite(raw.evalMate)
      ? Math.round(raw.evalMate)
      : null;

  const boardOutcome = evaluateGameOutcome(chess);
  const outcome: ChessOutcome =
    boardOutcome.kind !== 'ongoing'
      ? boardOutcome
      : isValidOutcome(raw.outcome)
        ? raw.outcome
        : { kind: 'ongoing' };

  return {
    chess,
    payload: {
      pgn: chess.pgn(),
      fen: chess.fen(),
      playerCount,
      playerColor,
      botTier,
      timeControl,
      whiteMs,
      blackMs,
      flipped,
      evalCp,
      evalMate,
      outcome,
    },
  };
}


const chessFields = fields({}, {
  pgn: v => typeof v === 'string', fen: v => typeof v === 'string',
  playerCount: integer(1, 2), playerColor: oneOf('w', 'b'), botTier: integer(1, 3),
  timeControl: oneOf('blitz', 'rapid', 'unlimited'), flipped: bool, outcome: isValidOutcome,
  whiteMs: v => finite(v) && Number(v) >= 0, blackMs: v => finite(v) && Number(v) >= 0,
  evalCp: v => v === null || finite(v), evalMate: v => v === null || finite(v),
});

// Clock-only autosaves are frequent. Replay a position only when the notation changes.
let lastPosition: { pgn: string; fen: string; valid: boolean } | undefined;
export function validChessSave(raw: Record<string, unknown>): boolean {
  if (!chessFields(raw)) return false;
  const { pgn = '', fen = '' } = raw;
  if (typeof pgn !== 'string' || typeof fen !== 'string' || pgn.length > 65536 || fen.length > 128) return false;
  if (lastPosition?.pgn === pgn && lastPosition.fen === fen) return lastPosition.valid;
  const restored = restoreChessFromPayload(pgn.trim() ? { pgn } : { fen });
  const valid = !!restored && (!fen || !pgn.trim() || restored.chess.fen() === fen);
  lastPosition = { pgn, fen, valid };
  return valid;
}
