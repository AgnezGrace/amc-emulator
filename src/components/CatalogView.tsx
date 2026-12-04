import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FC } from 'react';
import {
  ALL_CONSOLE_MODELS,
  type AmcGameDefinition,
  type SecurityRejectionReason,
} from '../types/amc';
import { EmptyCartridgeIcon, ExportSaveIcon, ImportSaveIcon } from './icons/AmcIcons';
import { SecurityAlertModal } from './SecurityAlertModal';
import { amcAudio } from '../core/audioSynth';
import { exportAllLocalMemory, restoreAllLocalMemory } from '../core/layoutEngine';
import { serializeAmcMemoryCard, validateAmcMemoryCard } from '../core/saveSecurity';

type CatalogViewProps = {
  games: readonly AmcGameDefinition[];
  onSelectGame: (game: AmcGameDefinition) => void;
};

const MIN_CATALOG_SLOTS = 12;
const LAUNCH_DURATION_MS = 280;

const COOL_CARTRIDGE_ACCENTS: readonly string[] = [
  'text-[#2563EB] hover:border-[#93C5FD]',
  'text-[#0284C7] hover:border-[#7DD3FC]',
  'text-[#0D9488] hover:border-[#5EEAD4]',
  'text-[#1E293B] hover:border-[#94A3B8]',
  'text-[#0891B2] hover:border-[#67E8F9]',
  'text-[#1D4ED8] hover:border-[#93C5FD]',
  'text-[#059669] hover:border-[#6EE7B7]',
];

export const CatalogView: FC<CatalogViewProps> = ({ games, onSelectGame }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const launchTimerRef = useRef<number | null>(null);
  const [nudgedSlot, setNudgedSlot] = useState<number | null>(null);
  const [launchingGameId, setLaunchingGameId] = useState<string | null>(null);
  const [securityError, setSecurityError] = useState<SecurityRejectionReason | null>(null);
  const [memoryFeedback, setMemoryFeedback] = useState<'exported' | 'imported' | null>(null);

  useEffect(() => {
    return () => {
      if (launchTimerRef.current !== null) {
        window.clearTimeout(launchTimerRef.current);
      }
    };
  }, []);

  const totalSlots = Math.max(MIN_CATALOG_SLOTS, Math.ceil(games.length / 3) * 3);
  const slots = Array.from({ length: totalSlots }, (_, index) => games[index] ?? null);

  const handleLaunchGame = useCallback(
    (game: AmcGameDefinition): void => {
      if (launchingGameId !== null) return;
      amcAudio.select();
      amcAudio.haptic(10);
      const reduced =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduced) {
        onSelectGame(game);
        return;
      }
      setLaunchingGameId(game.id);
      launchTimerRef.current = window.setTimeout(() => {
        onSelectGame(game);
      }, LAUNCH_DURATION_MS);
    },
    [launchingGameId, onSelectGame]
  );

  const handleEmptyTap = (slotIndex: number): void => {
    if (launchingGameId !== null) return;
    amcAudio.click();
    amcAudio.haptic(6);
    setNudgedSlot(slotIndex);
    window.setTimeout(() => {
      setNudgedSlot((prev) => (prev === slotIndex ? null : prev));
    }, 240);
  };

  const handleExportMemory = useCallback((): void => {
    amcAudio.select();
    amcAudio.haptic(8);
    const snapshot = exportAllLocalMemory(
      games.map((g) => g.id),
      ALL_CONSOLE_MODELS
    );
    const content = serializeAmcMemoryCard(snapshot);
    const blob = new Blob([content], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'AMC_SAVE.amc';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 500);
    setMemoryFeedback('exported');
    window.setTimeout(() => setMemoryFeedback(null), 1400);
  }, [games]);

  const handleTriggerImport = useCallback((): void => {
    amcAudio.click();
    amcAudio.haptic(6);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  }, []);

  const handleImportFile = useCallback(async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const result = validateAmcMemoryCard(text, file.name);
      if (!result.ok) {
        amcAudio.alert();
        setSecurityError(result.reason);
        return;
      }
      restoreAllLocalMemory(result.envelope.games, result.envelope.layouts);
      amcAudio.score();
      setMemoryFeedback('imported');
      window.setTimeout(() => setMemoryFeedback(null), 1400);
    } catch {
      amcAudio.alert();
      setSecurityError('MALFORMED_STRUCTURE');
    }
  }, []);

  const isLaunching = launchingGameId !== null;

  return (
    <main
      className="amc-ceramic-shell w-full h-full rounded-[29px] border border-[#CBD5E1] flex flex-col items-center justify-between p-6 overflow-hidden relative"
      aria-label="Game catalog"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".amc"
        onChange={handleImportFile}
        className="sr-only"
        aria-label="Import AMC memory card"
        data-testid="amc-import-input"
      />

      <div className="h-11 shrink-0" aria-hidden="true" />

      <div
        className="w-full max-w-[300px] grid grid-cols-3 gap-3.5 my-auto"
        data-testid="amc-catalog-grid"
      >
        {slots.map((game, index) => {
          const staggerMs = (index % 3) * 18 + Math.floor(index / 3) * 24;

          if (game) {
            const Icon = game.Icon;
            const accentClass = COOL_CARTRIDGE_ACCENTS[index % COOL_CARTRIDGE_ACCENTS.length];
            const isSelectedTile = launchingGameId === game.id;
            const motionClass = isLaunching
              ? isSelectedTile
                ? 'scale-[1.15] z-20 border-[#93C5FD] shadow-[0_14px_30px_-8px_rgba(37,99,235,0.34)] opacity-100'
                : 'scale-[0.8] opacity-0 pointer-events-none'
              : 'amc-catalog-tile-in hover:scale-[1.03] active:translate-y-[2px] active:scale-[0.96]';

            return (
              <button
                key={game.id}
                type="button"
                aria-label={game.title}
                onClick={() => handleLaunchGame(game)}
                style={isLaunching ? undefined : { animationDelay: `${staggerMs}ms` }}
                className={`amc-cartridge-tile aspect-square rounded-[22px] border border-[#CBD5E1]/90 flex items-center justify-center p-3 transition-[scale,translate,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer ${accentClass} ${motionClass}`}
              >
                <Icon className="w-[72%] h-[72%]" />
              </button>
            );
          }

          const isNudged = nudgedSlot === index;
          return (
            <button
              key={`empty-slot-${index}`}
              type="button"
              aria-label={`Empty cartridge slot ${index + 1}`}
              onClick={() => handleEmptyTap(index)}
              style={isLaunching ? undefined : { animationDelay: `${staggerMs}ms` }}
              className={`aspect-square rounded-[22px] bg-[#E8EEF5]/80 border border-dashed border-[#CBD5E1] text-[#94A3B8] flex items-center justify-center p-2 hover:bg-[#E2EAF3] transition-[scale,translate,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer ${
                isLaunching
                  ? 'scale-[0.8] opacity-0 pointer-events-none'
                  : isNudged
                    ? 'amc-nudge'
                    : 'amc-catalog-tile-in'
              }`}
            >
              <EmptyCartridgeIcon className="w-[82%] h-[82%]" />
            </button>
          );
        })}
      </div>

      <div
        className={`shrink-0 pt-4 flex items-center justify-center gap-3 transition-[scale,translate,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isLaunching
            ? 'translate-y-6 scale-90 opacity-0 pointer-events-none'
            : 'amc-bar-rise-in'
        }`}
        data-testid="amc-memory-controls"
      >
        <button
          type="button"
          aria-label="Export SAVE.amc"
          onClick={handleExportMemory}
          className="amc-keycap amc-key-press w-11 h-11 rounded-full border border-[#CBD5E1] text-[#334155] flex items-center justify-center hover:text-[#2563EB] hover:border-[#93C5FD] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer"
        >
          <ExportSaveIcon className="w-5 h-5" />
        </button>

        <div className="h-5 w-px bg-[#CBD5E1]" aria-hidden="true" />

        <button
          type="button"
          aria-label="Import SAVE.amc"
          onClick={handleTriggerImport}
          className="amc-keycap amc-key-press w-11 h-11 rounded-full border border-[#CBD5E1] text-[#334155] flex items-center justify-center hover:text-[#2563EB] hover:border-[#93C5FD] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer"
        >
          <ImportSaveIcon className="w-5 h-5" />
        </button>
      </div>

      {memoryFeedback && (
        <div className="amc-drawer-reveal absolute top-6 left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-full bg-[#0F172A] text-[#F8FAFC] font-mono text-[11px] tracking-wider shadow-lg pointer-events-none">
          {memoryFeedback === 'exported' ? 'AMC_SAVE.amc' : 'LOADED'}
        </div>
      )}

      {securityError && (
        <SecurityAlertModal reason={securityError} onDismiss={() => setSecurityError(null)} />
      )}
    </main>
  );
};
