import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RA_CLIP_IDS,
  TCAS_CLIP_IDS,
  WARNING_CLIP_IDS,
  airportWordClip,
  callsignWordClips,
  numberWordClips,
  windWordClips,
} from './atcVoiceClips';

test('numberWordClips spells out the numbers the game actually produces', () => {
  assert.deepEqual(numberWordClips(0), ['word_zero']);
  assert.deepEqual(numberWordClips(2), ['word_two']);
  assert.deepEqual(numberWordClips(15), ['word_fifteen']);
  assert.deepEqual(numberWordClips(19), ['word_nineteen']);
  assert.deepEqual(numberWordClips(20), ['word_twenty']);
  assert.deepEqual(numberWordClips(35), ['word_thirty', 'word_five']);
  assert.deepEqual(numberWordClips(95), ['word_ninety', 'word_five']);
  assert.deepEqual(numberWordClips(99), ['word_ninety', 'word_nine']);
  assert.deepEqual(numberWordClips(170), ['word_one', 'word_hundred', 'word_seventy']);
  assert.deepEqual(numberWordClips(260), ['word_two', 'word_hundred', 'word_sixty']);
  assert.deepEqual(numberWordClips(340), ['word_three', 'word_hundred', 'word_forty']);
  assert.deepEqual(numberWordClips(500), ['word_five', 'word_hundred']);
  assert.deepEqual(numberWordClips(520), ['word_five', 'word_hundred', 'word_twenty']);
  assert.deepEqual(numberWordClips(-3), []);
  assert.deepEqual(numberWordClips(1000), []);
});

test('airportWordClip lowercases the airport name into a word clip id', () => {
  assert.equal(airportWordClip('MEADOW FIELD'), 'word_meadow_field');
  assert.equal(airportWordClip('GREENVALE'), 'word_greenvale');
  assert.equal(airportWordClip('PRAIRIE CROSS'), 'word_prairie_cross');
});

test('callsignWordClips splits the spoken callsign into word clips', () => {
  assert.deepEqual(callsignWordClips('Skyline One Seven'), [
    'word_skyline',
    'word_one',
    'word_seven',
  ]);
  assert.deepEqual(callsignWordClips('Horizon Zero Five'), [
    'word_horizon',
    'word_zero',
    'word_five',
  ]);
});

test('windWordClips mirrors formatWindPhrase: calm below 2 kt, else direction + number + knots', () => {
  assert.deepEqual(windWordClips(0.5), ['word_wind_calm']);
  assert.deepEqual(windWordClips(-2.06), ['word_headwind', 'word_four', 'word_knots']);
  assert.deepEqual(windWordClips(3.09), ['word_tailwind', 'word_six', 'word_knots']);
  assert.deepEqual(windWordClips(-7.7), ['word_headwind', 'word_fifteen', 'word_knots']);
});

test('warning, RA and TCAS clip maps cover every spoken phrase', () => {
  assert.deepEqual(Object.keys(WARNING_CLIP_IDS).sort(), [
    'DONT_SINK',
    'ENGINE_FAILURE',
    'LOW_FUEL',
    'OVERSPEED',
    'PULL_UP',
    'SINK_RATE',
    'STALL',
    'TERRAIN',
    'TOO_LOW_GEAR',
  ]);
  assert.deepEqual(Object.keys(RA_CLIP_IDS).sort(), [
    '10',
    '100',
    '1000',
    '20',
    '200',
    '2500',
    '30',
    '300',
    '40',
    '400',
    '50',
    '500',
    'RETARD',
  ]);
  assert.deepEqual(Object.keys(TCAS_CLIP_IDS).sort(), [
    'Adjust speed.',
    'Clear of conflict.',
    'Climb, climb.',
    'Descend, descend.',
    'Maintain vertical speed.',
    'Monitor vertical speed.',
    'Traffic, traffic.',
  ]);
  for (const id of Object.values(WARNING_CLIP_IDS)) {
    assert.match(id, /^cockpit_/);
  }
  for (const id of Object.values(RA_CLIP_IDS)) {
    assert.match(id, /^ra_/);
  }
  for (const id of Object.values(TCAS_CLIP_IDS)) {
    assert.match(id, /^tcas_/);
  }
});
