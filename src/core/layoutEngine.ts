import type {
  ConsoleModelId,
  ControlClusterOffset,
  ControlLayoutConfig,
  EditableClusterKey,
} from '../types/amc';

export const MIN_CONTROL_SCALE = 0.72;
export const MAX_CONTROL_SCALE = 1.42;
export const MAX_CLUSTER_OFFSET = 220;
export const MIN_DECK_HEIGHT_PERCENT = 22;
export const MAX_DECK_HEIGHT_PERCENT = 58;
export const MIN_HUD_HEIGHT_PERCENT = 6;
export const MAX_HUD_HEIGHT_PERCENT = 20;

export type DeckRectBounds = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

const LAYOUT_STORAGE_PREFIX = 'amc:layout:v1:';
const AUTOSAVE_STORAGE_PREFIX = 'amc:autosave:v1:';
const ALL_CLUSTER_KEYS: readonly EditableClusterKey[] = [
  'leftCluster',
  'rightCluster',
  'auxCluster',
  'metaCluster',
];

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

function clampOffset(raw?: Partial<ControlClusterOffset>): ControlClusterOffset {
  return {
    x: Math.round(clampNumber(raw?.x ?? 0, -MAX_CLUSTER_OFFSET, MAX_CLUSTER_OFFSET)),
    y: Math.round(clampNumber(raw?.y ?? 0, -MAX_CLUSTER_OFFSET, MAX_CLUSTER_OFFSET)),
  };
}

export function getDefaultDeckHeightPercent(model: ConsoleModelId): number {
  switch (model) {
    case 'classic-dual':
      return 41;
    case 'classic-slim':
    case 'cashier-deck':
    case 'platformer-deck':
      return 36;
    case 'arcade-rotate':
      return 29;
    default:
      return 32;
  }
}

export function getDefaultHudHeightPercent(model: ConsoleModelId): number {
  if (model === 'classic-dual') {
    return 12.5;
  }
  return 6.5;
}

export function createDefaultLayout(): ControlLayoutConfig {
  return {
    scale: 1,
    mirrored: false,
    leftCluster: { x: 0, y: 0 },
    rightCluster: { x: 0, y: 0 },
    metaCluster: { x: 0, y: 0 },
  };
}

export function getClusterOffset(
  layout: ControlLayoutConfig,
  cluster: EditableClusterKey
): ControlClusterOffset {
  if (cluster === 'auxCluster') {
    return layout.auxCluster ?? { x: 0, y: 0 };
  }
  return layout[cluster];
}

export function getEffectiveClusterScale(
  layout: ControlLayoutConfig,
  cluster: EditableClusterKey
): number {
  const override = layout.clusterScales?.[cluster];
  const raw = typeof override === 'number' ? override : layout.scale;
  return Number(clampNumber(raw, MIN_CONTROL_SCALE, MAX_CONTROL_SCALE).toFixed(2));
}

export function clampLayout(raw?: Partial<ControlLayoutConfig> | null): ControlLayoutConfig {
  if (!raw || typeof raw !== 'object') {
    return createDefaultLayout();
  }
  const scale = Number(
    clampNumber(
      typeof raw.scale === 'number' ? raw.scale : 1,
      MIN_CONTROL_SCALE,
      MAX_CONTROL_SCALE
    ).toFixed(2)
  );
  const next: ControlLayoutConfig = {
    scale,
    mirrored: Boolean(raw.mirrored),
    leftCluster: clampOffset(raw.leftCluster),
    rightCluster: clampOffset(raw.rightCluster),
    metaCluster: clampOffset(raw.metaCluster),
  };

  if (raw.auxCluster && typeof raw.auxCluster === 'object') {
    const aux = clampOffset(raw.auxCluster);
    if (aux.x !== 0 || aux.y !== 0) {
      next.auxCluster = aux;
    }
  }

  if (raw.clusterScales && typeof raw.clusterScales === 'object') {
    const cleanedScales: Partial<Record<EditableClusterKey, number>> = {};
    let hasCustomScale = false;
    for (const key of ALL_CLUSTER_KEYS) {
      const value = raw.clusterScales[key];
      if (typeof value === 'number' && Number.isFinite(value)) {
        cleanedScales[key] = Number(
          clampNumber(value, MIN_CONTROL_SCALE, MAX_CONTROL_SCALE).toFixed(2)
        );
        hasCustomScale = true;
      }
    }
    if (hasCustomScale) {
      next.clusterScales = cleanedScales;
    }
  }

  if (typeof raw.deckHeightPercent === 'number' && Number.isFinite(raw.deckHeightPercent)) {
    next.deckHeightPercent = Number(
      clampNumber(raw.deckHeightPercent, MIN_DECK_HEIGHT_PERCENT, MAX_DECK_HEIGHT_PERCENT).toFixed(1)
    );
  }

  if (typeof raw.hudHeightPercent === 'number' && Number.isFinite(raw.hudHeightPercent)) {
    next.hudHeightPercent = Number(
      clampNumber(raw.hudHeightPercent, MIN_HUD_HEIGHT_PERCENT, MAX_HUD_HEIGHT_PERCENT).toFixed(1)
    );
  }

  return next;
}

export function adjustLayoutScale(
  current: ControlLayoutConfig,
  delta: number
): ControlLayoutConfig {
  const nextScale = Number(
    clampNumber(current.scale + delta, MIN_CONTROL_SCALE, MAX_CONTROL_SCALE).toFixed(2)
  );
  const nextClusterScales: Partial<Record<EditableClusterKey, number>> = {};
  if (current.clusterScales) {
    for (const key of ALL_CLUSTER_KEYS) {
      const existing = current.clusterScales[key];
      if (typeof existing === 'number') {
        nextClusterScales[key] = Number(
          clampNumber(existing + delta, MIN_CONTROL_SCALE, MAX_CONTROL_SCALE).toFixed(2)
        );
      }
    }
  }
  return clampLayout({
    ...current,
    scale: nextScale,
    clusterScales: Object.keys(nextClusterScales).length > 0 ? nextClusterScales : undefined,
  });
}

export function setClusterScale(
  current: ControlLayoutConfig,
  cluster: EditableClusterKey,
  nextScale: number
): ControlLayoutConfig {
  const clamped = Number(clampNumber(nextScale, MIN_CONTROL_SCALE, MAX_CONTROL_SCALE).toFixed(2));
  return clampLayout({
    ...current,
    clusterScales: {
      ...(current.clusterScales ?? {}),
      [cluster]: clamped,
    },
  });
}

export function adjustClusterScale(
  current: ControlLayoutConfig,
  cluster: EditableClusterKey,
  delta: number
): ControlLayoutConfig {
  const base = getEffectiveClusterScale(current, cluster);
  return setClusterScale(current, cluster, base + delta);
}

export function setDeckHeightPercent(
  current: ControlLayoutConfig,
  percent: number
): ControlLayoutConfig {
  return clampLayout({
    ...current,
    deckHeightPercent: percent,
  });
}

export function setHudHeightPercent(
  current: ControlLayoutConfig,
  percent: number
): ControlLayoutConfig {
  return clampLayout({
    ...current,
    hudHeightPercent: percent,
  });
}

export function nudgeClusterOffset(
  current: ControlLayoutConfig,
  cluster: EditableClusterKey,
  dx: number,
  dy: number
): ControlLayoutConfig {
  const prev = getClusterOffset(current, cluster);
  return clampLayout({
    ...current,
    [cluster]: {
      x: prev.x + dx,
      y: prev.y + dy,
    },
  });
}

export function clampClusterDeltaToDeck(
  deck: DeckRectBounds,
  element: DeckRectBounds,
  dx: number,
  dy: number,
  padding = 4
): ControlClusterOffset {
  const minDx = deck.left + padding - element.left;
  const maxDx = deck.right - padding - element.right;
  const minDy = deck.top + padding - element.top;
  const maxDy = deck.bottom - padding - element.bottom;

  const clampedDx = minDx <= maxDx ? clampNumber(dx, minDx, maxDx) : 0;
  const clampedDy = minDy <= maxDy ? clampNumber(dy, minDy, maxDy) : 0;

  return {
    x: Math.round(clampedDx),
    y: Math.round(clampedDy),
  };
}

export function rectsOverlap(a: DeckRectBounds, b: DeckRectBounds, tolerance = 1): boolean {
  const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return overlapX > tolerance && overlapY > tolerance;
}

export function rectExceedsBounds(
  inner: DeckRectBounds,
  container: DeckRectBounds,
  tolerance = 2
): boolean {
  return (
    inner.left < container.left - tolerance ||
    inner.right > container.right + tolerance ||
    inner.top < container.top - tolerance ||
    inner.bottom > container.bottom + tolerance
  );
}

export function detectLayoutCollisions(
  modules: Readonly<Record<string, DeckRectBounds>>,
  obstacles: readonly DeckRectBounds[] = [],
  container?: DeckRectBounds | null
): string[] {
  const colliding = new Set<string>();
  const entries = Object.entries(modules);

  for (let i = 0; i < entries.length; i += 1) {
    const [keyA, rectA] = entries[i];

    if (container && rectExceedsBounds(rectA, container, 2)) {
      colliding.add(keyA);
    }

    for (let o = 0; o < obstacles.length; o += 1) {
      if (rectsOverlap(rectA, obstacles[o], 1)) {
        colliding.add(keyA);
      }
    }

    for (let j = i + 1; j < entries.length; j += 1) {
      const [keyB, rectB] = entries[j];
      if (rectsOverlap(rectA, rectB, 1)) {
        colliding.add(keyA);
        colliding.add(keyB);
      }
    }
  }

  return Array.from(colliding);
}

export function loadSavedLayout(model: ConsoleModelId): ControlLayoutConfig {
  if (typeof window === 'undefined') {
    return createDefaultLayout();
  }
  try {
    const raw = window.localStorage.getItem(`${LAYOUT_STORAGE_PREFIX}${model}`);
    if (!raw) {
      return createDefaultLayout();
    }
    return clampLayout(JSON.parse(raw) as Partial<ControlLayoutConfig>);
  } catch {
    return createDefaultLayout();
  }
}

export function persistLayout(model: ConsoleModelId, layout: ControlLayoutConfig): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(
      `${LAYOUT_STORAGE_PREFIX}${model}`,
      JSON.stringify(clampLayout(layout))
    );
  } catch {
    return;
  }
}

export function loadAutoSave(gameId: string): Record<string, unknown> | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  try {
    const raw = window.localStorage.getItem(`${AUTOSAVE_STORAGE_PREFIX}${gameId}`);
    if (!raw) {
      return undefined;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function persistAutoSave(gameId: string, state: Record<string, unknown>): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(`${AUTOSAVE_STORAGE_PREFIX}${gameId}`, JSON.stringify(state));
  } catch {
    return;
  }
}

export function exportAllLocalMemory(
  gameIds: readonly string[],
  consoleModels: readonly ConsoleModelId[]
): {
  games: Record<string, Record<string, unknown>>;
  layouts: Partial<Record<ConsoleModelId, ControlLayoutConfig>>;
} {
  const games: Record<string, Record<string, unknown>> = {};
  const layouts: Partial<Record<ConsoleModelId, ControlLayoutConfig>> = {};

  if (typeof window === 'undefined') {
    return { games, layouts };
  }

  for (const gameId of gameIds) {
    const saved = loadAutoSave(gameId);
    if (saved) {
      games[gameId] = saved;
    }
  }

  for (const model of consoleModels) {
    try {
      const raw = window.localStorage.getItem(`${LAYOUT_STORAGE_PREFIX}${model}`);
      if (raw) {
        layouts[model] = clampLayout(JSON.parse(raw) as Partial<ControlLayoutConfig>);
      }
    } catch {
      continue;
    }
  }

  return { games, layouts };
}

export function restoreAllLocalMemory(
  games: Record<string, Record<string, unknown>>,
  layouts: Partial<Record<ConsoleModelId, ControlLayoutConfig>>
): void {
  if (typeof window === 'undefined') {
    return;
  }

  for (const [gameId, state] of Object.entries(games)) {
    if (gameId && state && typeof state === 'object' && !Array.isArray(state)) {
      persistAutoSave(gameId, state);
    }
  }

  for (const [modelKey, layout] of Object.entries(layouts)) {
    if (layout) {
      persistLayout(modelKey as ConsoleModelId, clampLayout(layout));
    }
  }
}
