import { validChessSave, createDefaultChessPayload, restoreChessFromPayload } from './chessLogic';
import { ChessTouchView } from './ChessTouchView';
import { ChessCartridgeIcon } from './StauntonPieces';
import type { AmcGameDefinition, AmcGameEngine } from '../../types/amc';

function createChessStubEngine(playerCount: 1 | 2, saved?: Record<string, unknown>): AmcGameEngine {
  let payload = createDefaultChessPayload(playerCount);
  if (saved) {
    const restored = restoreChessFromPayload(saved);
    if (restored && (restored.payload.playerCount ?? 1) === playerCount) {
      payload = restored.payload;
    }
  }

  return {
    update() {},
    renderMain() {},
    serialize() {
      return { ...payload };
    },
    deserialize(state: Record<string, unknown>) {
      const restored = restoreChessFromPayload(state);
      if (!restored) {
        return false;
      }
      payload = restored.payload;
      return true;
    },
    reset() {
      payload = createDefaultChessPayload(playerCount);
    },
    getStatus() {
      return {
        score: 0,
        state: payload.outcome.kind === 'ongoing' ? 'playing' : 'gameover',
      };
    },
  };
}

const chessGame: AmcGameDefinition = {
  id: 'chess',
  title: 'Chess',
  order: 4,
  consoleModel: 'touch-direct',
  savedPlayerCount: payload => payload.playerCount === 2 ? 2 : 1,
  acceptsSave: validChessSave,
  playerModes: [1, 2],
  Icon: ChessCartridgeIcon,
  createEngine: ({ playerCount, savedState }) =>
    createChessStubEngine(playerCount >= 2 ? 2 : 1, savedState),
  TouchView: ChessTouchView,
};

export default chessGame;
