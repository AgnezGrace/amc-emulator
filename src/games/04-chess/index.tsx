import { createDefaultChessPayload, restoreChessFromPayload } from './chessLogic';
import { ChessTouchView } from './ChessTouchView';
import { ChessCartridgeIcon } from './StauntonPieces';
import type { AmcGameDefinition, AmcGameEngine } from '../../types/amc';

function createChessStubEngine(saved?: Record<string, unknown>): AmcGameEngine {
  let payload = createDefaultChessPayload();
  if (saved) {
    const restored = restoreChessFromPayload(saved);
    if (restored) {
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
      payload = createDefaultChessPayload();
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
  playerModes: [1],
  Icon: ChessCartridgeIcon,
  createEngine: ({ savedState }) => createChessStubEngine(savedState),
  TouchView: ChessTouchView,
};

export default chessGame;
