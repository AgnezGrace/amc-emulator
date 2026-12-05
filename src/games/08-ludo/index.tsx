import { bool, fields, integer, list, oneOf } from '../../core/saveFields';
import type { AmcGameDefinition, AmcGameEngine } from '../../types/amc';
import {
  PLAYER_ORDER,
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

const color = oneOf(...PLAYER_ORDER);
const colorList = (v: unknown) => list(color, 4, 1)(v) && new Set(v as unknown[]).size === (v as unknown[]).length;
const ludoFields = fields({ tokens: v => !!v && typeof v === 'object' }, {
  phase: oneOf('await-roll', 'await-move', 'finished'), turnIndex: integer(0, 3),
  humanColor: color, humanColors: colorList, activeColors: colorList,
  diceValue: v => v === null || integer(1, 6)(v), winner: v => v === null || color(v),
  consecutiveSixes: integer(0, 3), botTier: integer(1, 3), fastBots: bool, rankings: list(color, 4), turnCount: integer(),
});

const ludoGame: AmcGameDefinition = {
  id: 'ludo',
  title: 'Ludo',
  order: 8,
  consoleModel: 'touch-direct',
  savedPlayerCount: payload => Array.isArray(payload.humanColors) ? payload.humanColors.length : 1,
  acceptsSave: payload => ludoFields(payload) && deserializeLudoState(payload) !== null,
  playerModes: [1, 2, 3, 4],
  Icon: LudoCartridgeIcon,
  createEngine: ({ playerCount, savedState }) => createLudoStubEngine(playerCount, savedState),
  TouchView: LudoTouchView,
};

export default ludoGame;
