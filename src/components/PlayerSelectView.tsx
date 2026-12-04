import { useCallback, useEffect, useRef, useState, type FC } from 'react';
import type { AmcGameDefinition } from '../types/amc';
import { BackChevronIcon, PlayerCountIcon } from './icons/AmcIcons';
import { amcAudio } from '../core/audioSynth';

type PlayerSelectViewProps = {
  game: AmcGameDefinition;
  onSelectPlayers: (count: number) => void;
  onBack: () => void;
};

type ViewStage = 'entering' | 'idle' | 'launching' | 'exiting';

const TRANSITION_MS = 270;

export const PlayerSelectView: FC<PlayerSelectViewProps> = ({
  game,
  onSelectPlayers,
  onBack,
}) => {
  const [stage, setStage] = useState<ViewStage>('entering');
  const [pickedCount, setPickedCount] = useState<number | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setStage((current) => current === 'entering' ? 'idle' : current);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleBack = useCallback((): void => {
    if (stage === 'launching' || stage === 'exiting') return;
    amcAudio.click();
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      onBack();
      return;
    }
    setStage('exiting');
    timerRef.current = window.setTimeout(() => {
      onBack();
    }, TRANSITION_MS);
  }, [onBack, stage]);

  const handlePickMode = useCallback(
    (count: number): void => {
      if (stage === 'launching' || stage === 'exiting') return;
      amcAudio.select();
      amcAudio.haptic(12);
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        onSelectPlayers(count);
        return;
      }
      setPickedCount(count);
      setStage('launching');
      timerRef.current = window.setTimeout(() => {
        onSelectPlayers(count);
      }, TRANSITION_MS);
    },
    [onSelectPlayers, stage]
  );

  const Icon = game.Icon;
  const modes = game.playerModes;

  const gridClass =
    modes.length === 3
      ? 'grid-cols-3 gap-3 max-w-[280px]'
      : modes.length >= 4
        ? 'grid-cols-2 gap-4 max-w-[208px]'
        : 'grid-cols-2 gap-7 max-w-[236px]';

  const isEntering = stage === 'entering';
  const isLeaving = stage === 'launching' || stage === 'exiting';

  return (
    <main
      className="amc-ceramic-shell w-full h-full rounded-[29px] border border-[#CBD5E1] relative flex flex-col items-center justify-center p-6 overflow-hidden"
      aria-label={`Select players for ${game.title}`}
    >
      <button
        type="button"
        aria-label="Back to catalog"
        onClick={handleBack}
        className={`amc-keycap amc-key-press absolute top-4 left-4 w-11 h-11 rounded-full border border-[#CBD5E1] text-[#334155] hover:text-[#2563EB] flex items-center justify-center focus-visible:outline-2 focus-visible:outline-[#2563EB] cursor-pointer transition-[scale,translate,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isEntering || isLeaving
            ? '-translate-x-4 opacity-0 pointer-events-none'
            : 'translate-x-0 opacity-100'
        }`}
      >
        <BackChevronIcon className="text-[28px]" />
      </button>

      <div className="flex flex-col items-center gap-10 w-full">
        <div
          className={`amc-cartridge-tile w-32 h-32 rounded-[26px] border border-[#CBD5E1] text-[#2563EB] flex items-center justify-center p-4 transition-[scale,translate,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            isEntering
              ? 'scale-[0.82] opacity-0'
              : stage === 'exiting'
                ? 'scale-[1.1] opacity-0'
                : stage === 'launching'
                  ? '-translate-y-6 scale-[0.88] opacity-0'
                  : 'scale-100 opacity-100'
          }`}
        >
          <Icon className="w-[78%] h-[78%]" />
        </div>

        <div className={`w-full grid ${gridClass}`} data-testid="amc-player-grid">
          {modes.map((count, idx) => {
            const isChosen = stage === 'launching' && pickedCount === count;
            const tileMotion = isEntering
              ? 'translate-y-6 scale-[0.86] opacity-0'
              : stage === 'exiting'
                ? 'translate-y-7 scale-[0.82] opacity-0 pointer-events-none'
                : stage === 'launching'
                  ? isChosen
                    ? 'scale-[1.14] border-[#93C5FD] text-[#2563EB] shadow-[0_14px_28px_-8px_rgba(37,99,235,0.32)] opacity-100'
                    : 'scale-[0.8] opacity-0 pointer-events-none'
                  : 'translate-y-0 scale-100 opacity-100 hover:scale-[1.04] active:translate-y-[2px] active:scale-[0.94]';

            return (
              <button
                key={count}
                type="button"
                aria-label={`${count} Player${count > 1 ? 's' : ''}`}
                onClick={() => handlePickMode(count)}
                style={stage === 'idle' ? { transitionDelay: `${idx * 35}ms` } : undefined}
                className={`amc-cartridge-tile aspect-square rounded-[22px] border border-[#CBD5E1] text-[#1E293B] hover:text-[#2563EB] hover:border-[#93C5FD] flex items-center justify-center p-2.5 transition-[scale,translate,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer ${tileMotion}`}
              >
                <PlayerCountIcon count={count} className="w-[82%] h-[82%]" />
              </button>
            );
          })}
        </div>
      </div>
    </main>
  );
};
