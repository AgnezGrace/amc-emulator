import { computeLocalFallbackMove, type BotTier } from './chessLogic';

self.onmessage = ({ data }: MessageEvent<{ fen: string; tier: BotTier }>) => {
  self.postMessage(computeLocalFallbackMove(data.fen, data.tier));
};
