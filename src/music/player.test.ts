import test from 'node:test';
import assert from 'node:assert/strict';
import { createMusicPlayer } from './player';

type AudioListener = () => void;

class FakeAudio {
  static instances: FakeAudio[] = [];
  src = '';
  preload = '';
  duration = 120;
  currentTime = 0;
  paused = true;
  private listeners = new Map<string, AudioListener[]>();

  constructor() {
    FakeAudio.instances.push(this);
  }

  addEventListener(type: string, fn: AudioListener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: AudioListener): void {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((f) => f !== fn)
    );
  }

  emit(type: string): void {
    for (const fn of this.listeners.get(type) ?? []) fn();
  }

  play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  load(): void {}
}

(globalThis as unknown as { Audio: typeof FakeAudio }).Audio = FakeAudio;

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

test('player: playing a track sets state and keeps the audio element', async () => {
  FakeAudio.instances = [];
  const player = createMusicPlayer();
  player.playTrack(0);
  await flush();
  assert.equal(player.getState().currentIndex, 0);
  assert.equal(player.getState().isPlaying, true);
  assert.equal(FakeAudio.instances.length, 1);
  assert.equal(FakeAudio.instances[0]?.src, '/music/jump-over-the-sun.mp3');
});

test('player: tapping the same track pauses and resumes it', async () => {
  FakeAudio.instances = [];
  const player = createMusicPlayer();
  player.playTrack(1);
  await flush();
  assert.equal(player.getState().isPlaying, true);
  player.toggleTrack(1);
  assert.equal(player.getState().isPlaying, false);
  assert.equal(FakeAudio.instances[0]?.paused, true);
  player.toggleTrack(1);
  await flush();
  assert.equal(player.getState().isPlaying, true);
});

test('player: ending a track auto-plays the next one, and stops after the last', async () => {
  FakeAudio.instances = [];
  const player = createMusicPlayer();
  player.playTrack(2);
  await flush();
  FakeAudio.instances[0]?.emit('ended');
  await flush();
  assert.equal(player.getState().currentIndex, 3);
  assert.equal(player.getState().isPlaying, true);
  FakeAudio.instances[0]?.emit('ended');
  await flush();
  assert.equal(player.getState().currentIndex, null);
  assert.equal(player.getState().isPlaying, false);
});

test('player: progress follows timeupdate', async () => {
  FakeAudio.instances = [];
  const player = createMusicPlayer();
  player.playTrack(0);
  await flush();
  const audio = FakeAudio.instances[0];
  assert.ok(audio);
  audio.currentTime = 60;
  audio.emit('timeupdate');
  assert.equal(player.getState().progress, 0.5);
});
