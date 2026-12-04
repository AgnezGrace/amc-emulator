import type { AmcGameDefinition, AmcGameEngine } from '../../types/amc';
import {
  countFinishedTokens,
  createInitialLudoState,
  deserializeLudoState,
  serializeLudoState,
} from './ludoLogic';
import { LudoCartridgeIcon } from './LudoAssets';
import { LudoTouchView } from './LudoTouchView';

function createLudoStubEngine(saved?: Record<string, unknown>): AmcGameEngine {
  let state = saved ? deserializeLudoState(saved) ?? createInitialLudoState() : createInitialLudoState();

  return {
    update() {},
    renderMain() {},
    serialize() {
      return serializeLudoState(state);
    },
    deserialize(payload: Record<string, unknown>) {
      const restored = deserializeLudoState(payload);
      if (!restored) return false;
      state = restored;
      return true;
    },
    reset() {
      state = createInitialLudoState(state.humanColor, state.botTier, state.fastBots);
    },
    getStatus() {
      return {
        score: countFinishedTokens(state, state.humanColor),
        state: state.phase === 'finished' ? 'gameover' : 'playing',
      };
    },
  };
}

const ludoGame: AmcGameDefinition = {
  id: 'ludo',
  title: 'Ludo',
  order: 8,
  consoleModel: 'touch-direct',
  playerModes: [1],
  Icon: LudoCartridgeIcon,
  createEngine: ({ savedState }) => createLudoStubEngine(savedState),
  TouchView: LudoTouchView,
};

export default ludoGame;
