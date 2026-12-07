import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadInstalledGames } from './games/registry';
import type { AmcGameDefinition, AppPhase } from './types/amc';
import { SplashView } from './components/SplashView';
import { CatalogView } from './components/CatalogView';
import { MusicView } from './components/MusicView';
import { PlayerSelectView } from './components/PlayerSelectView';
import { ConsoleHost } from './components/ConsoleHost';
import { ErrorBoundary } from './components/ErrorBoundary';

function shouldAutostart(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const params = new URLSearchParams(window.location.search);
  return params.get('autostart') === '1';
}

export default function App() {
  const games = useMemo(() => loadInstalledGames(), []);
  const [phase, setPhase] = useState<AppPhase>(() => (shouldAutostart() ? 'catalog' : 'splash'));
  const [selectedGame, setSelectedGame] = useState<AmcGameDefinition | null>(null);
  const [playerCount, setPlayerCount] = useState<number>(1);

  useEffect(() => {
    document.body.dataset.state = phase;
  }, [phase]);

  useEffect(() => {
    const blockEvent = (e: Event): void => {
      e.preventDefault();
    };
    document.addEventListener('contextmenu', blockEvent);
    document.addEventListener('selectstart', blockEvent);
    document.addEventListener('dragstart', blockEvent);
    return () => {
      document.removeEventListener('contextmenu', blockEvent);
      document.removeEventListener('selectstart', blockEvent);
      document.removeEventListener('dragstart', blockEvent);
    };
  }, []);

  const handleSelectGame = useCallback((game: AmcGameDefinition): void => {
    setSelectedGame(game);
    if (game.playerModes.length <= 1) {
      setPlayerCount(game.playerModes[0] ?? 1);
      setPhase('playing');
    } else {
      setPhase('player-select');
    }
  }, []);

  const handleSelectPlayers = useCallback((count: number): void => {
    setPlayerCount(count);
    setPhase('playing');
  }, []);

  const handleExitHome = useCallback((): void => {
    setPhase('catalog');
    setSelectedGame(null);
  }, []);

  return (
    <ErrorBoundary onReset={handleExitHome}>
      <div
        onContextMenu={(e) => e.preventDefault()}
        className="w-full h-[100dvh] bg-[#E6ECF3] flex items-center justify-center p-1.5 sm:p-4 overflow-hidden select-none"
      >
        <div className="w-full h-full sm:max-w-[430px] sm:max-h-[860px] rounded-[34px] p-[5px] amc-console-bezel">
          {phase === 'splash' && (
            <SplashView key="splash" onContinue={() => setPhase('catalog')} />
          )}

          {phase === 'catalog' && (
            <CatalogView
              key="catalog"
              games={games}
              onSelectGame={handleSelectGame}
              onOpenMusic={() => setPhase('music')}
            />
          )}

          {phase === 'music' && (
            <MusicView key="music" onBack={() => setPhase('catalog')} />
          )}

          {phase === 'player-select' && selectedGame && (
            <PlayerSelectView
              key={`player-select-${selectedGame.id}`}
              game={selectedGame}
              onSelectPlayers={handleSelectPlayers}
              onBack={handleExitHome}
            />
          )}

          {phase === 'playing' && selectedGame && (
            <ConsoleHost
              key={`console-${selectedGame.id}-${playerCount}`}
              game={selectedGame}
              playerCount={playerCount}
              onExitHome={handleExitHome}
            />
          )}
        </div>
      </div>
    </ErrorBoundary>
  );
}
