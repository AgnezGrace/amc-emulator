import { MPS_TO_KNOTS } from './config';
import type { RadioAltimeterCalloutId, WarningId } from './types';

/**
 * Pre-recorded ATC / GPWS voice clips (Qwen3-TTS, recorded in Colab as
 * "Lunarica Voice Studio" — two voices: a calm ATC tower controller and a
 * dry cockpit/GPWS voice). The 96 MP3 files live in `public/atc-voice/` and
 * are served verbatim, so a clip is addressed as `/atc-voice/<id>.mp3`.
 *
 * Fixed phrases play as one whole clip. Slotted templates (wind, elevation,
 * altitude, callsign) are stitched from fragment + word clips at playback
 * time — see atc-phrases.md for the full inventory. If a clip file is
 * missing or fails to decode, the audio system falls back to the browser's
 * speechSynthesis voice, so the game never goes silent.
 */
export const ATC_VOICE_BASE_URL = '/atc-voice';

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const TEENS = [
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/**
 * Clip ids spelling out a number (0-999) in words, e.g. 35 ->
 * ['word_thirty', 'word_five'], 170 -> ['word_one', 'word_hundred', 'word_seventy'].
 * Only the values the game actually produces are used: wind 2-15 kt,
 * elevation 15-95 m, altitude in multiples of 10 (170, 260-520 m).
 */
export function numberWordClips(n: number): string[] {
  const v = Math.round(n);
  if (!Number.isFinite(v) || v < 0) return [];
  if (v < 10) return [`word_${ONES[v]}`];
  if (v < 20) return [`word_${TEENS[v - 10]}`];
  if (v < 100) {
    const tens = Math.floor(v / 10);
    const units = v % 10;
    return units === 0 ? [`word_${TENS[tens]}`] : [`word_${TENS[tens]}`, `word_${ONES[units]}`];
  }
  if (v < 1000) {
    const hundreds = Math.floor(v / 100);
    const rest = v % 100;
    const head = [`word_${ONES[hundreds]}`, 'word_hundred'];
    return rest === 0 ? head : [...head, ...numberWordClips(rest)];
  }
  return [];
}

/** Airport name as spoken in the game ('MEADOW FIELD' -> 'word_meadow_field'). */
export function airportWordClip(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `word_${slug}`;
}

/**
 * Callsign as spoken by traffic.ts ('Skyline One Seven' ->
 * ['word_skyline', 'word_one', 'word_seven']). The callsign is always
 * exactly `<Airline> <Digit> <Digit>`, so splitting on spaces is exact.
 */
export function callsignWordClips(spokenCallsign: string): string[] {
  return spokenCallsign
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .map((word) => `word_${word.toLowerCase()}`);
}

/**
 * Wind slot clips for the cleared-to-land phrase, from the raw wind component
 * (m/s, same input as atc.ts `formatWindPhrase`): 'word_wind_calm' below 2 kt,
 * otherwise `<headwind|tailwind> <number> knots`.
 */
export function windWordClips(baseWindX: number): string[] {
  const windKt = Math.round(Math.abs(baseWindX) * MPS_TO_KNOTS);
  if (windKt < 2) return ['word_wind_calm'];
  const direction = baseWindX < 0 ? 'word_headwind' : 'word_tailwind';
  return [direction, ...numberWordClips(windKt), 'word_knots'];
}

/** Whole-phrase clip for each GPWS warning (cockpit voice). */
export const WARNING_CLIP_IDS: Readonly<Record<WarningId, string>> = {
  PULL_UP: 'cockpit_pull_up',
  STALL: 'cockpit_stall',
  ENGINE_FAILURE: 'cockpit_engine_failure',
  TERRAIN: 'cockpit_terrain',
  SINK_RATE: 'cockpit_sink_rate',
  TOO_LOW_GEAR: 'cockpit_too_low_gear',
  DONT_SINK: 'cockpit_dont_sink',
  OVERSPEED: 'cockpit_overspeed',
  LOW_FUEL: 'cockpit_low_fuel',
};

/** Whole-phrase clip for each radio-altimeter callout (cockpit voice). */
export const RA_CLIP_IDS: Readonly<Record<RadioAltimeterCalloutId, string>> = {
  '2500': 'ra_2500',
  '1000': 'ra_1000',
  '500': 'ra_500',
  '400': 'ra_400',
  '300': 'ra_300',
  '200': 'ra_200',
  '100': 'ra_100',
  '50': 'ra_50',
  '40': 'ra_40',
  '30': 'ra_30',
  '20': 'ra_20',
  '10': 'ra_10',
  RETARD: 'ra_retard',
};

/** Whole-phrase clip for each TCAS cue phrase (cockpit voice). */
export const TCAS_CLIP_IDS: Readonly<Record<string, string>> = {
  'Traffic, traffic.': 'tcas_traffic',
  'Climb, climb.': 'tcas_climb',
  'Descend, descend.': 'tcas_descend',
  'Maintain vertical speed.': 'tcas_maintain_vs',
  'Monitor vertical speed.': 'tcas_monitor_vs',
  'Adjust speed.': 'tcas_adjust_speed',
  'Clear of conflict.': 'tcas_clear',
};
