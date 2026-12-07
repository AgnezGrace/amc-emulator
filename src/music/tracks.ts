export type MusicTrack = {
  id: string;
  title: string;
  file: string;
  accentClass: string;
};

export const MUSIC_TRACKS: readonly MusicTrack[] = [
  {
    id: 'jump-over-the-sun',
    title: 'Jump Over the Sun',
    file: '/music/jump-over-the-sun.mp3',
    accentClass: 'text-[#2563EB]',
  },
  {
    id: 'last-vector-locked',
    title: 'Last Vector Locked',
    file: '/music/last-vector-locked.mp3',
    accentClass: 'text-[#0D9488]',
  },
  {
    id: 'the-glass-submarine',
    title: 'The Glass Submarine',
    file: '/music/the-glass-submarine.mp3',
    accentClass: 'text-[#0891B2]',
  },
  {
    id: 'the-promise-at-midnight',
    title: 'The Promise at Midnight',
    file: '/music/the-promise-at-midnight.mp3',
    accentClass: 'text-[#1D4ED8]',
  },
];

/** Index of the track after `current`, or null when the list is finished. */
export function nextTrackIndex(current: number | null): number | null {
  if (current === null) return null;
  const next = current + 1;
  return next < MUSIC_TRACKS.length ? next : null;
}
