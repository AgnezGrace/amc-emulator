import { useCallback, useEffect, useRef, useState, type FC } from 'react';
import { BackChevronIcon, MusicNoteIcon, PauseIcon } from './icons/AmcIcons';
import { amcAudio } from '../core/audioSynth';
import { MUSIC_TRACKS, nextTrackIndex } from '../music/tracks';

type MusicViewProps = {
  onBack: () => void;
};

export const MusicView: FC<MusicViewProps> = ({ onBack }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const currentIndexRef = useRef<number | null>(null);
  const [currentIndex, setCurrentIndex] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);

  const playTrack = useCallback((index: number): void => {
    const track = MUSIC_TRACKS[index];
    const audio = audioRef.current;
    if (!track || !audio) return;
    audio.src = track.file;
    currentIndexRef.current = index;
    setCurrentIndex(index);
    setProgress(0);
    void audio
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => setIsPlaying(false));
  }, []);

  const playTrackRef = useRef(playTrack);
  playTrackRef.current = playTrack;

  useEffect(() => {
    const audio = new Audio();
    audio.preload = 'metadata';
    const onTimeUpdate = (): void => {
      if (audio.duration > 0) setProgress(audio.currentTime / audio.duration);
    };
    const onEnded = (): void => {
      const next = nextTrackIndex(currentIndexRef.current);
      if (next !== null) {
        playTrackRef.current(next);
      } else {
        setIsPlaying(false);
        setCurrentIndex(null);
        currentIndexRef.current = null;
        setProgress(0);
      }
    };
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);
    audioRef.current = audio;
    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      audioRef.current = null;
    };
  }, []);

  const handleTrackTap = useCallback(
    (index: number): void => {
      const audio = audioRef.current;
      if (!audio) return;
      amcAudio.select();
      amcAudio.haptic(8);
      if (currentIndexRef.current === index) {
        if (isPlaying) {
          audio.pause();
          setIsPlaying(false);
        } else {
          void audio
            .play()
            .then(() => setIsPlaying(true))
            .catch(() => setIsPlaying(false));
        }
        return;
      }
      playTrack(index);
    },
    [isPlaying, playTrack]
  );

  const handleBack = useCallback((): void => {
    amcAudio.click();
    amcAudio.haptic(6);
    onBack();
  }, [onBack]);

  return (
    <main
      className="amc-view-enter amc-ceramic-shell w-full h-full rounded-[29px] border border-[#CBD5E1] relative flex flex-col items-center justify-center p-6 overflow-hidden"
      aria-label="Music"
    >
      <button
        type="button"
        aria-label="Back to catalog"
        onClick={handleBack}
        className="amc-hud-enter amc-keycap amc-key-press absolute top-4 left-4 w-11 h-11 rounded-full border border-[#CBD5E1] text-[#334155] hover:text-[#2563EB] flex items-center justify-center focus-visible:outline-2 focus-visible:outline-[#2563EB] cursor-pointer"
      >
        <BackChevronIcon className="text-[28px]" />
      </button>

      <div
        className="w-full max-w-[320px] flex flex-col gap-3"
        data-testid="amc-music-list"
      >
        {MUSIC_TRACKS.map((track, index) => {
          const isCurrent = currentIndex === index;
          const isThisPlaying = isCurrent && isPlaying;
          return (
            <button
              key={track.id}
              type="button"
              aria-label={`${track.title}${isThisPlaying ? ' (playing)' : ''}`}
              onClick={() => handleTrackTap(index)}
              style={{ animationDelay: `${index * 28}ms` }}
              className={`amc-cartridge-tile amc-catalog-tile-in relative w-full flex items-center gap-3 rounded-[18px] border px-4 py-3.5 text-left overflow-hidden transition-[transform,border-color] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.02] active:translate-y-[2px] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] cursor-pointer ${
                isCurrent
                  ? 'border-[#93C5FD] bg-white'
                  : 'border-[#CBD5E1] bg-white/60 hover:border-[#94A3B8]'
              }`}
            >
              <span
                className={`shrink-0 w-10 h-10 rounded-full border border-[#CBD5E1] flex items-center justify-center ${track.accentClass}`}
              >
                {isThisPlaying ? (
                  <PauseIcon className="w-5 h-5" />
                ) : (
                  <MusicNoteIcon className="w-5 h-5" />
                )}
              </span>
              <span className="min-w-0 flex-1 text-[15px] font-medium text-[#1E293B] truncate">
                {track.title}
              </span>
              {isCurrent && (
                <span
                  className="absolute bottom-0 left-0 h-[3px] bg-[#2563EB]/70 transition-[width] duration-200"
                  style={{ width: `${Math.round(progress * 100)}%` }}
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>
    </main>
  );
};
