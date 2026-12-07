import { MUSIC_TRACKS, nextTrackIndex } from './tracks';

export type MusicPlayerState = {
  currentIndex: number | null;
  isPlaying: boolean;
  progress: number;
};

export type MusicPlayer = {
  getState: () => MusicPlayerState;
  subscribe: (listener: () => void) => () => void;
  playTrack: (index: number) => void;
  toggleTrack: (index: number) => void;
};

/**
 * One shared player for the whole console. The audio element lives here, not
 * inside MusicView, so a track keeps playing when the user leaves the music
 * page, opens the catalog, or enters a game.
 */
export function createMusicPlayer(): MusicPlayer {
  let audio: HTMLAudioElement | null = null;
  let state: MusicPlayerState = { currentIndex: null, isPlaying: false, progress: 0 };
  const listeners = new Set<() => void>();

  const emit = (): void => {
    for (const listener of listeners) listener();
  };

  const setState = (patch: Partial<MusicPlayerState>): void => {
    state = { ...state, ...patch };
    emit();
  };

  const playTrack = (index: number): void => {
    const track = MUSIC_TRACKS[index];
    if (!track) return;
    const el = ensureAudio();
    el.src = track.file;
    setState({ currentIndex: index, progress: 0 });
    void el
      .play()
      .then(() => setState({ isPlaying: true }))
      .catch(() => setState({ isPlaying: false }));
  };

  const ensureAudio = (): HTMLAudioElement => {
    if (audio) return audio;
    const el = new Audio();
    el.preload = 'metadata';
    el.addEventListener('timeupdate', () => {
      if (el.duration > 0) setState({ progress: el.currentTime / el.duration });
    });
    el.addEventListener('ended', () => {
      const next = nextTrackIndex(state.currentIndex);
      if (next !== null) {
        playTrack(next);
      } else {
        setState({ currentIndex: null, isPlaying: false, progress: 0 });
      }
    });
    audio = el;
    return el;
  };

  const toggleTrack = (index: number): void => {
    const el = audio;
    if (state.currentIndex === index && el) {
      if (state.isPlaying) {
        el.pause();
        setState({ isPlaying: false });
      } else {
        void el
          .play()
          .then(() => setState({ isPlaying: true }))
          .catch(() => setState({ isPlaying: false }));
      }
      return;
    }
    playTrack(index);
  };

  return {
    getState: () => state,
    subscribe: (listener: () => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    playTrack,
    toggleTrack,
  };
}

export const musicPlayer = createMusicPlayer();
