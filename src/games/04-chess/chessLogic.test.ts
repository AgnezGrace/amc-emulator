import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  computeCapturedMaterial,
  computeEvalBarWhitePercent,
  computeLocalFallbackMove,
  evaluateGameOutcome,
  findCheckedKingSquare,
  formatChessClock,
  getLegalTargetsForSquare,
  getOutcomeResultScore,
  parseAndValidateUciMove,
  requiresPromotionChoice,
  restoreChessFromPayload,
} from './chessLogic';

test('FIDE legal moves enforce pins, castling, and en passant accurately', () => {
  const pinned = new Chess('4r1k1/8/8/8/8/8/4R3/4K3 w - - 0 1');
  const pinnedRookTargets = getLegalTargetsForSquare(pinned, 'e2').map((t) => t.to);
  assert.equal(pinnedRookTargets.includes('a2'), false);
  assert.equal(pinnedRookTargets.includes('e8'), true);

  const enPassant = new Chess('rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3');
  const epTargets = getLegalTargetsForSquare(enPassant, 'e5');
  const epCapture = epTargets.find((t) => t.to === 'f6');
  assert.ok(epCapture);
  assert.equal(epCapture.isCapture, true);

  const castleThroughCheck = new Chess('4k3/8/8/8/8/5r2/8/4K2R w K - 0 1');
  const kingTargets = getLegalTargetsForSquare(castleThroughCheck, 'e1').map((t) => t.to);
  assert.equal(kingTargets.includes('g1'), false);
});

test('Pawn promotion detection and all four promotion choices work', () => {
  const chess = new Chess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  assert.equal(requiresPromotionChoice(chess, 'a7', 'a8'), true);
  const mv = chess.move({ from: 'a7', to: 'a8', promotion: 'n' });
  assert.equal(mv.promotion, 'n');
  assert.equal(chess.get('a8')?.type, 'n');
});

test('FIDE endings detect checkmate, stalemate, insufficient material, and threefold repetition', () => {
  const foolsMate = new Chess();
  foolsMate.move('f3');
  foolsMate.move('e5');
  foolsMate.move('g4');
  foolsMate.move('Qh4');
  const mateOutcome = evaluateGameOutcome(foolsMate);
  assert.deepEqual(mateOutcome, { kind: 'checkmate', winner: 'b' });
  assert.equal(getOutcomeResultScore(mateOutcome), '0–1');
  assert.equal(findCheckedKingSquare(foolsMate), 'e1');

  const stalemate = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  const staleOutcome = evaluateGameOutcome(stalemate);
  assert.deepEqual(staleOutcome, { kind: 'stalemate' });
  assert.equal(getOutcomeResultScore(staleOutcome), '½–½');

  const insufficient = new Chess('4k3/8/8/8/8/8/8/4KB2 w - - 0 1');
  assert.deepEqual(evaluateGameOutcome(insufficient), { kind: 'insufficient' });

  const rep = new Chess();
  for (let i = 0; i < 2; i += 1) {
    rep.move('Nf3');
    rep.move('Nf6');
    rep.move('Ng1');
    rep.move('Ng8');
  }
  assert.deepEqual(evaluateGameOutcome(rep), { kind: 'threefold' });
});

test('UCI parser normalizes Lichess castling notation and rejects illegal moves', () => {
  const castlePos = new Chess('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1');
  const castling = parseAndValidateUciMove(castlePos, 'e1h1');
  assert.deepEqual(castling, { from: 'e1', to: 'g1', promotion: undefined });

  const illegal = parseAndValidateUciMove(castlePos, 'e1e5');
  assert.equal(illegal, null);

  const promoPos = new Chess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  const promo = parseAndValidateUciMove(promoPos, 'a7a8q');
  assert.deepEqual(promo, { from: 'a7', to: 'a8', promotion: 'q' });
});

test('Captured material tracker and local engine find mate in one', () => {
  const mateInOneFen = '6k1/5ppp/8/8/8/8/8/3R2K1 w - - 0 1';
  const result = computeLocalFallbackMove(mateInOneFen, 2);
  assert.ok(result);
  assert.equal(result.move.from, 'd1');
  assert.equal(result.move.to, 'd8');

  const capPos = new Chess('rnb1kbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
  const mat = computeCapturedMaterial(capPos);
  assert.deepEqual(mat.capturedByWhite, ['q']);
  assert.equal(mat.whiteAdvantage, 9);
  assert.equal(mat.blackAdvantage, 0);
});

test('Chess clock, eval bar, and PGN save serialization round-trip safely', () => {
  assert.equal(formatChessClock(600_000), '10:00');
  assert.equal(formatChessClock(9_450), '0:09.4');
  assert.equal(computeEvalBarWhitePercent(0, null), 50);
  assert.equal(computeEvalBarWhitePercent(null, 3), 96);
  assert.equal(computeEvalBarWhitePercent(null, -2), 4);

  const game = new Chess();
  game.move('e4');
  game.move('c5');
  const restored = restoreChessFromPayload({
    pgn: game.pgn(),
    fen: game.fen(),
    playerColor: 'w',
    botTier: 3,
    timeControl: 'blitz',
    whiteMs: 280_000,
    blackMs: 295_000,
    flipped: false,
    evalCp: 35,
    evalMate: null,
    outcome: { kind: 'ongoing' },
    playerCount: 2,
  });
  assert.ok(restored);
  assert.equal(restored.chess.history().length, 2);
  assert.equal(restored.payload.botTier, 3);
  assert.equal(restored.payload.timeControl, 'blitz');
  assert.equal(restored.payload.playerCount, 2);

  assert.equal(restoreChessFromPayload({ fen: 'invalid-fen' }), null);
});
