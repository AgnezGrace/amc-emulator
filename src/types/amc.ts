import type { FC, MutableRefObject, ReactNode } from 'react';

export type ConsoleModelId =
  | 'classic-dual'
  | 'classic-slim'
  | 'platformer-deck'
  | 'cashier-deck'
  | 'arcade-rotate'
  | 'dpad-only'
  | 'dpad-action'
  | 'single-button'
  | 'dual-button'
  | 'touch-direct';

export type AmcButtonId =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'a'
  | 'b'
  | 'select'
  | 'start'
  | 'rotateCw'
  | 'rotateCcw'
  | 'action'
  | 'leftAction'
  | 'rightAction';

export type AppPhase = 'splash' | 'catalog' | 'player-select' | 'playing' | 'music';

export type AmcInputState = {
  held: Readonly<Record<AmcButtonId, boolean>>;
  justPressed: Readonly<Record<AmcButtonId, boolean>>;
};

export type GameStatusSnapshot = {
  score: number;
  state: 'playing' | 'paused' | 'gameover';
};

export type AmcGameEngine = {
  update: (dt: number, input: AmcInputState) => void;
  renderMain: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  renderTopHud?: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  onPointerDown?: (nx: number, ny: number) => void;
  onPointerMove?: (nx: number, ny: number) => void;
  onPointerUp?: () => void;
  serialize: () => Record<string, unknown>;
  deserialize: (state: Record<string, unknown>) => boolean;
  reset: () => void;
  dispose?: () => void;
  getStatus: () => GameStatusSnapshot;
};

export type AmcTouchBridge = {
  serialize: () => Record<string, unknown>;
  deserialize: (state: Record<string, unknown>) => boolean;
  reset: () => void;
  getStatus: () => GameStatusSnapshot;
};

export type AmcTouchViewProps = {
  playerCount?: number;
  initialSavedState?: Record<string, unknown>;
  layoutScale: number;
  editMode: boolean;
  settingsOpen?: boolean;
  onCloseSettings?: () => void;
  bridgeRef: MutableRefObject<AmcTouchBridge | null>;
};

export type AmcDeckModules = {
  screen: ReactNode;
  controls: ReactNode;
  status?: ReactNode;
  details?: ReactNode;
  compactControls?: boolean;
};

export type AmcDeckViewProps = {
  initialSavedState?: Record<string, unknown>;
  bridgeRef: MutableRefObject<AmcTouchBridge | null>;
  paused: boolean;
  mirrored: boolean;
  settingsOpen?: boolean;
  onCloseSettings?: () => void;
  onToggleMirror?: () => void;
  renderModules: (modules: AmcDeckModules) => ReactNode;
};

export type AmcGameEngineConfig = {
  playerCount: number;
  savedState?: Record<string, unknown>;
};

export type AmcGameDefinition = {
  id: string;
  title: string;
  order?: number;
  consoleModel: ConsoleModelId;
  actionIcon?: 'bolt' | 'brake';
  actionLabel?: string;
  playerModes: readonly number[];
  Icon: FC<{ className?: string }>;
  legacyConsoleModels?: readonly ConsoleModelId[];
  savedPlayerCount?: (payload: Record<string, unknown>) => number;
  acceptsSave: (payload: Record<string, unknown>) => boolean;
  createEngine: (config: AmcGameEngineConfig) => AmcGameEngine;
  TouchView?: FC<AmcTouchViewProps>;
  DeckView?: FC<AmcDeckViewProps>;
  customSettingsModal?: boolean;
};

export type ControlClusterOffset = {
  x: number;
  y: number;
};

export type EditableClusterKey = 'leftCluster' | 'rightCluster' | 'auxCluster' | 'metaCluster';

export type ControlLayoutConfig = {
  scale: number;
  mirrored: boolean;
  leftCluster: ControlClusterOffset;
  rightCluster: ControlClusterOffset;
  metaCluster: ControlClusterOffset;
  auxCluster?: ControlClusterOffset;
  clusterScales?: Partial<Record<EditableClusterKey, number>>;
  deckHeightPercent?: number;
  hudHeightPercent?: number;
};

export type AmcSaveEnvelope = {
  magic: 'AMC_SAVE_V1';
  version: 1;
  gameId: string;
  consoleModel: ConsoleModelId;
  playerCount: number;
  timestamp: number;
  payload: Record<string, unknown>;
  layout: ControlLayoutConfig;
  checksum: string;
};

export type AmcMemoryEnvelope = {
  magic: 'AMC_MEMORY_V2';
  version: 2;
  timestamp: number;
  games: Record<string, Record<string, unknown>>;
  layouts: Partial<Record<ConsoleModelId, ControlLayoutConfig>>;
  checksum: string;
};

export type SecurityRejectionReason =
  | 'INVALID_EXTENSION'
  | 'PAYLOAD_TOO_LARGE'
  | 'MALFORMED_STRUCTURE'
  | 'UNSAFE_CONTENT'
  | 'GAME_MISMATCH'
  | 'CHECKSUM_MISMATCH'
  | 'UNSUPPORTED_VERSION'
  | 'STORAGE_FAILURE'
  | 'QUOTA_EXCEEDED'
  | 'SAVE_CONFLICT'
  | 'RECOVERED';

export type SaveValidationResult =
  | { ok: true; envelope: AmcSaveEnvelope }
  | { ok: false; reason: SecurityRejectionReason };

export type MemoryValidationResult =
  | { ok: true; envelope: AmcMemoryEnvelope; legacyModel?: ConsoleModelId }
  | { ok: false; reason: SecurityRejectionReason };

export const ALL_CONSOLE_MODELS: readonly ConsoleModelId[] = [
  'classic-dual',
  'classic-slim',
  'platformer-deck',
  'cashier-deck',
  'arcade-rotate',
  'dpad-only',
  'dpad-action',
  'single-button',
  'dual-button',
  'touch-direct',
];

export const ALL_AMC_BUTTONS: readonly AmcButtonId[] = [
  'up',
  'down',
  'left',
  'right',
  'a',
  'b',
  'select',
  'start',
  'rotateCw',
  'rotateCcw',
  'action',
  'leftAction',
  'rightAction',
];

export function createEmptyButtonRecord(): Record<AmcButtonId, boolean> {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    a: false,
    b: false,
    select: false,
    start: false,
    rotateCw: false,
    rotateCcw: false,
    action: false,
    leftAction: false,
    rightAction: false,
  };
}

export function hasAnyJustPressed(input: AmcInputState): boolean {
  for (const btn of ALL_AMC_BUTTONS) {
    if (input.justPressed[btn]) {
      return true;
    }
  }
  return false;
}
