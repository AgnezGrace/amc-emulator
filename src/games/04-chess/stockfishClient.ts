import { Chess } from 'chess.js';
import {
  BOT_TIER_DEPTH,
  computeLocalFallbackMove,
  parseAndValidateUciMove,
  type BotTier,
  type ParsedUciMove,
} from './chessLogic';

export type EngineMoveResult = {
  move: ParsedUciMove;
  evalCp: number | null;
  evalMate: number | null;
  provider: 'stockfish-online' | 'lichess-cloud' | 'local-engine';
};

type StockfishOnlineResponse = {
  success?: boolean;
  evaluation?: number | null;
  mate?: number | null;
  bestmove?: string;
};

type LichessCloudEvalResponse = {
  pvs?: Array<{
    moves?: string;
    cp?: number;
    mate?: number;
  }>;
};

function extractBestmoveToken(raw: string): string | null {
  const parts = raw.trim().split(/\s+/);
  const idx = parts.indexOf('bestmove');
  if (idx >= 0 && parts[idx + 1]) {
    return parts[idx + 1];
  }
  return parts[0] ?? null;
}

async function queryStockfishOnline(
  fen: string,
  depth: number,
  signal: AbortSignal
): Promise<EngineMoveResult | null> {
  const url = `https://stockfish.online/api/s/v2.php?fen=${encodeURIComponent(fen)}&depth=${depth}`;
  const response = await fetch(url, {
    method: 'GET',
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    return null;
  }
  const data = (await response.json()) as StockfishOnlineResponse;
  if (!data.success || typeof data.bestmove !== 'string') {
    return null;
  }
  const token = extractBestmoveToken(data.bestmove);
  if (!token) {
    return null;
  }
  const chess = new Chess(fen);
  const parsed = parseAndValidateUciMove(chess, token);
  if (!parsed) {
    return null;
  }
  const evalCp =
    typeof data.evaluation === 'number' && Number.isFinite(data.evaluation)
      ? Math.round(data.evaluation * 100)
      : null;
  const evalMate =
    typeof data.mate === 'number' && Number.isFinite(data.mate) ? Math.round(data.mate) : null;

  return {
    move: parsed,
    evalCp,
    evalMate,
    provider: 'stockfish-online',
  };
}

async function queryLichessCloudEval(
  fen: string,
  signal: AbortSignal
): Promise<EngineMoveResult | null> {
  const url = `https://lichess.org/api/cloud-eval?fen=${encodeURIComponent(fen)}&multiPv=1`;
  const response = await fetch(url, {
    method: 'GET',
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    return null;
  }
  const data = (await response.json()) as LichessCloudEvalResponse;
  const pv = data.pvs?.[0];
  if (!pv || typeof pv.moves !== 'string') {
    return null;
  }
  const firstMove = pv.moves.trim().split(/\s+/)[0];
  if (!firstMove) {
    return null;
  }
  const chess = new Chess(fen);
  const parsed = parseAndValidateUciMove(chess, firstMove);
  if (!parsed) {
    return null;
  }
  return {
    move: parsed,
    evalCp: typeof pv.cp === 'number' && Number.isFinite(pv.cp) ? Math.round(pv.cp) : null,
    evalMate: typeof pv.mate === 'number' && Number.isFinite(pv.mate) ? Math.round(pv.mate) : null,
    provider: 'lichess-cloud',
  };
}

type LocalResult = ReturnType<typeof computeLocalFallbackMove>;

async function searchLocalMove(fen: string, tier: BotTier, signal?: AbortSignal): Promise<LocalResult> {
  if (signal?.aborted) return null;
  try {
    const worker = new Worker(new URL('./chessSearch.worker.ts', import.meta.url), { type: 'module' });
    const listeners = new AbortController();
    try {
      return await new Promise<LocalResult>((resolve, reject) => {
        signal?.addEventListener('abort', () => resolve(null), { signal: listeners.signal });
        worker.onmessage = (event: MessageEvent<LocalResult>) => resolve(event.data);
        worker.onerror = reject;
        worker.onmessageerror = reject;
        worker.postMessage({ fen, tier });
      });
    } finally {
      listeners.abort();
      worker.terminate();
    }
  } catch {
    // Embedded browsers may disallow workers. Preserve offline play there.
    return signal?.aborted ? null : computeLocalFallbackMove(fen, tier);
  }
}

export async function requestProfessionalBotMove(
  fen: string,
  tier: BotTier,
  externalSignal?: AbortSignal
): Promise<EngineMoveResult | null> {
  const depth = BOT_TIER_DEPTH[tier];
  const controller = new AbortController();

  const onExternalAbort = (): void => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      return null;
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timeoutId = setTimeout(() => controller.abort(), 4500);

  try {
    try {
      const sfResult = await queryStockfishOnline(fen, depth, controller.signal);
      if (sfResult) {
        return sfResult;
      }
    } catch {
      if (externalSignal?.aborted) {
        return null;
      }
    }

    if (externalSignal?.aborted) {
      return null;
    }

    if (tier >= 2) {
      try {
        const lichessController = new AbortController();
        const lichessTimeout = setTimeout(() => lichessController.abort(), 2500);
        const abortLichess = (): void => lichessController.abort();
        externalSignal?.addEventListener('abort', abortLichess, { once: true });
        try {
          const lichessResult = await queryLichessCloudEval(fen, lichessController.signal);
          if (lichessResult) {
            return lichessResult;
          }
        } finally {
          clearTimeout(lichessTimeout);
          externalSignal?.removeEventListener('abort', abortLichess);
        }
      } catch {
        if (externalSignal?.aborted) {
          return null;
        }
      }
    }

    if (externalSignal?.aborted) {
      return null;
    }

    const fallback = await searchLocalMove(fen, tier, externalSignal);
    if (!fallback) {
      return null;
    }
    return {
      move: fallback.move,
      evalCp: fallback.evalCp,
      evalMate: null,
      provider: 'local-engine',
    };
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}
