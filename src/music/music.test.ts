import test from 'node:test';
import assert from 'node:assert/strict';
import { MUSIC_TRACKS, nextTrackIndex } from './tracks';

test('music tracks: four tracks with titles and unique mp3 files', () => {
  assert.equal(MUSIC_TRACKS.length, 4);
  assert.deepEqual(
    MUSIC_TRACKS.map((track) => track.title),
    [
      'Jump Over the Sun',
      'Last Vector Locked',
      'The Glass Submarine',
      'The Promise at Midnight',
    ]
  );
  const files = MUSIC_TRACKS.map((track) => track.file);
  assert.equal(new Set(files).size, 4);
  for (const file of files) {
    assert.ok(file.startsWith('/music/'));
    assert.ok(file.endsWith('.mp3'));
  }
});

test('nextTrackIndex advances and stops after the last track', () => {
  assert.equal(nextTrackIndex(0), 1);
  assert.equal(nextTrackIndex(2), 3);
  assert.equal(nextTrackIndex(3), null);
  assert.equal(nextTrackIndex(null), null);
});
