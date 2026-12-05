import type { AmcGameDefinition } from '../types/amc';

type GameModuleExport = {
  default?: AmcGameDefinition;
};

const discoveredModules = import.meta.glob<GameModuleExport>('./*/index.{ts,tsx}', {
  eager: true,
});

function isValidGameDefinition(candidate: unknown): candidate is AmcGameDefinition {
  if (typeof candidate !== 'object' || candidate === null) {
    return false;
  }
  const item = candidate as Partial<AmcGameDefinition>;
  return (
    typeof item.id === 'string' &&
    item.id.length > 0 &&
    typeof item.title === 'string' &&
    typeof item.consoleModel === 'string' &&
    Array.isArray(item.playerModes) &&
    item.playerModes.length > 0 &&
    typeof item.Icon === 'function' &&
    typeof item.acceptsSave === 'function' &&
    typeof item.createEngine === 'function'
  );
}

export function loadInstalledGames(): AmcGameDefinition[] {
  const games: AmcGameDefinition[] = [];
  for (const mod of Object.values(discoveredModules)) {
    if (isValidGameDefinition(mod.default)) {
      games.push(mod.default);
    }
  }
  return games.sort((a, b) => {
    const orderA = a.order ?? 999;
    const orderB = b.order ?? 999;
    if (orderA !== orderB) {
      return orderA - orderB;
    }
    return a.id.localeCompare(b.id);
  });
}
