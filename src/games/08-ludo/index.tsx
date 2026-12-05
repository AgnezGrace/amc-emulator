import type { AmcGameDefinition, AmcGameEngine } from '../../types/amc';
import {
  countFinishedTokens,
  createInitialLudoState,
  deserializeLudoState,
  serializeLudoState,
} from './ludoLogic';
import { LudoCartridgeIcon } from './LudoAssets';
import { LudoTouchView } from './LudoTouchView';

function createLudoStubEngine(playerCount: number, saved?: Record<string, unknown>): AmcGameEngine {
  const restored = saved ? deserializeLudoState(saved) : null;
  let state =
    restored && restored.humanColors.length === playerCount
      ? restored
      : createInitialLudoState('cobalt', 3, false, playerCount);

  return {
    update() {},
    renderMain() {},
    serialize() {
      return serializeLudoState(state);
    },
    deserialize(payload: Record<string, unknown>) {
      const next = deserializeLudoState(payload);
      if (!next) return false;
      state = next;
      return true;
    },
    reset() {
      state = createInitialLudoState(
        state.humanColor,
        state.botTier,
        state.fastBots,
        state.humanColors.length
      );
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
  playerModes: [1, 2, 3, 4],
  Icon: LudoCartridgeIcon,
  createEngine: ({ playerCount, savedState }) => createLudoStubEngine(playerCount, savedState),
  TouchView: LudoTouchView,
};

export default ludoGame;
