import { useCallback, type FC } from 'react';
import type { AmcGameDefinition } from '../types/amc';
import { BackChevronIcon, PlayerCountIcon } from './icons/AmcIcons';
import { amcAudio } from '../core/audioSynth';

type PlayerSelectViewProps = {
  game: AmcGameDefinition;
  onSelectPlayers: (count: number) => void;
  onBack: () => void;
};

export const PlayerSelectView: FC<PlayerSelectViewProps> = ({
  game,
  onSelectPlayers,
  onBack,
}) => {
  const handleBack = useCallback((): void => {
    amcAudio.click();
    onBack();
  }, [onBack]);

  const handlePickMode = useCallback(
    (count: number): void => {
      amcAudio.select();
      amcAudio.haptic(12);
      onSelectPlayers(count);
    },
    [onSelectPlayers]
  );

  const Icon = game.Icon;
  const modes = game.playerModes;

  const gridClass =
    modes.length === 3
      ? 'grid-cols-3 gap-3 max-w-[280px]'
      : modes.length >= 4
        ? 'grid-cols-2 gap-4 max-w-[208px]'
        : 'grid-cols-2 gap-7 max-w-[236px]';

  return (
    <main
      className="amc-view-enter amc-ceramic-shell w-full h-full rounded-[29px] border border-[#CBD5E1] relative flex flex-col items-center justify-center p-6 overflow-hidden"
      aria-label={`Select players for ${game.title}`}
    >
      <button
        type="button"
        aria-label="Back to catalog"
        onClick={handleBack}
        className="amc-hud-enter amc-keycap amc-key-press absolute top-4 left-4 w-11 h-11 rounded-full border border-[#CBD5E1] text-[#334155] hover:text-[#2563EB] flex items-center justify-center focus-visible:outline-2 focus-visible:outline-[#2563EB] cursor-pointer"
      >
        <BackChevronIcon className="text-[28px]" />
      </button>

      <div className="flex flex-col items-center gap-10 w-full">
        <div className="amc-screen-enter amc-cartridge-tile w-32 h-32 rounded-[26px] border border-[#CBD5E1] text-[#2563EB] flex items-center justify-center p-4">
          <Icon className="w-[78%] h-[78%]" />
        </div>

        <div className={`w-full grid ${gridClass}`} data-testid="amc-player-grid">
          {modes.map((count, idx) => (
            <button
              key={count}
              type="button"
              aria-label={`${count} Player${count > 1 ? 's' : ''}`}
              onClick={() => handlePickMode(count)}
              style={{ animationDelay: `${idx * 28}ms` }}
              className="amc-cartridge-tile amc-catalog-tile-in aspect-square rounded-[22px] border border-[#CBD5E1] text-[#1E293B] hover:text-[#2563EB] hover:border-[#93C5FD] flex items-center justify-center p-2.5 transition-[transform,border-color,color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.04] active:translate-y-[2px] active:scale-[0.94] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer"
            >
              <PlayerCountIcon count={count} className="w-[82%] h-[82%]" />
            </button>
          ))}
        </div>
      </div>
    </main>
  );
};
