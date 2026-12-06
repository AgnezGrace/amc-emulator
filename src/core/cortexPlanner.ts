import {
  DEFAULT_TRAINED_WEIGHTS,
  NEUROPHAGE_TACTICS,
  PLANNER_ABI_VERSION,
  PLANNER_MAX_WALLS,
  PLANNER_PRIORS_LEN,
  PLANNER_SCORES_LEN,
  PLANNER_STATE_LEN,
  PLANNER_TACTIC_COUNT,
  PLANNER_WALLS_LEN,
  PLANNER_WEIGHTS_LEN,
  PLAYER_MODES,
  evaluateNeurophageRolloutsTs,
  packWallsBuffer,
} from './cortexPlannerTs';

export {
  DEFAULT_TRAINED_WEIGHTS,
  NEUROPHAGE_TACTICS,
  PLANNER_ABI_VERSION,
  PLANNER_MAX_WALLS,
  PLANNER_PRIORS_LEN,
  PLANNER_SCORES_LEN,
  PLANNER_STATE_LEN,
  PLANNER_TACTIC_COUNT,
  PLANNER_WALLS_LEN,
  PLANNER_WEIGHTS_LEN,
  PLAYER_MODES,
  evaluateNeurophageRolloutsTs,
  packWallsBuffer,
};

export type PlannerRuntime = 'wasm' | 'js' | 'off';

type CortexWasmExports = {
  memory: WebAssembly.Memory;
  abi_version: () => number;
  get_state_ptr: () => number;
  get_priors_ptr: () => number;
  get_weights_ptr: () => number;
  get_walls_ptr: () => number;
  get_scores_ptr: () => number;
  evaluate_neurophage_rollouts: () => number;
};

let wasmExports: CortexWasmExports | null = null;
let wasmMemoryBuffer: ArrayBuffer | null = null;
let stateView: Float32Array | null = null;
let priorsView: Float32Array | null = null;
let weightsView: Float32Array | null = null;
let wallsView: Float32Array | null = null;
let scoresView: Float32Array | null = null;
let preloadPromise: Promise<boolean> | null = null;
let wasmDiagnostic = 'uninitialized';

export function getCortexWasmDiagnostic(): string {
  return wasmDiagnostic;
}

function isValidWasmExports(raw: unknown): raw is CortexWasmExports {
  if (raw === null || typeof raw !== 'object') return false;
  const ex = raw as Record<string, unknown>;
  const mem = ex.memory as { buffer?: unknown } | undefined;
  return (
    mem !== null &&
    mem !== undefined &&
    typeof mem === 'object' &&
    mem.buffer instanceof ArrayBuffer &&
    typeof ex.abi_version === 'function' &&
    typeof ex.get_state_ptr === 'function' &&
    typeof ex.get_priors_ptr === 'function' &&
    typeof ex.get_weights_ptr === 'function' &&
    typeof ex.get_walls_ptr === 'function' &&
    typeof ex.get_scores_ptr === 'function' &&
    typeof ex.evaluate_neurophage_rollouts === 'function'
  );
}

function bindWasmViews(exportsObj: CortexWasmExports): void {
  const buf = exportsObj.memory.buffer;
  const statePtr = exportsObj.get_state_ptr() >>> 0;
  const priorsPtr = exportsObj.get_priors_ptr() >>> 0;
  const weightsPtr = exportsObj.get_weights_ptr() >>> 0;
  const wallsPtr = exportsObj.get_walls_ptr() >>> 0;
  const scoresPtr = exportsObj.get_scores_ptr() >>> 0;

  wasmMemoryBuffer = buf;
  stateView = new Float32Array(buf, statePtr, PLANNER_STATE_LEN);
  priorsView = new Float32Array(buf, priorsPtr, PLANNER_PRIORS_LEN);
  weightsView = new Float32Array(buf, weightsPtr, PLANNER_WEIGHTS_LEN);
  wallsView = new Float32Array(buf, wallsPtr, PLANNER_WALLS_LEN);
  scoresView = new Float32Array(buf, scoresPtr, PLANNER_SCORES_LEN);
}

export async function loadCortexWasmFromBytes(bytes: BufferSource): Promise<boolean> {
  if (typeof WebAssembly === 'undefined') {
    wasmDiagnostic = 'webassembly-undefined';
    return false;
  }
  try {
    const result = await WebAssembly.instantiate(bytes, {});
    const instance = 'instance' in result ? result.instance : result;
    const rawExports = instance.exports;
    if (!isValidWasmExports(rawExports)) {
      wasmDiagnostic = 'invalid-exports';
      return false;
    }
    const abi = rawExports.abi_version();
    if (abi !== PLANNER_ABI_VERSION) {
      wasmDiagnostic = `abi-mismatch:${abi}`;
      return false;
    }
    bindWasmViews(rawExports);
    wasmExports = rawExports;
    wasmDiagnostic = 'ok';
    return true;
  } catch (err) {
    wasmDiagnostic = `instantiate-err:${err instanceof Error ? `${err.name}:${err.message}` : String(err)}`;
    return false;
  }
}

function resolveDefaultWasmUrl(): string {
  const envBase =
    typeof import.meta !== 'undefined' &&
    (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL;
  const base = typeof envBase === 'string' && envBase.length > 0 ? envBase : '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}wasm/cortex_planner.wasm`;
}

export async function preloadCortexWasm(customUrl?: string): Promise<boolean> {
  if (wasmExports) {
    wasmDiagnostic = 'ok';
    return true;
  }
  if (preloadPromise) {
    return preloadPromise;
  }
  if (typeof fetch !== 'function' || typeof WebAssembly === 'undefined') {
    wasmDiagnostic = typeof fetch !== 'function' ? 'fetch-undefined' : 'webassembly-undefined';
    return false;
  }

  const url = customUrl ?? resolveDefaultWasmUrl();
  wasmDiagnostic = `loading:${url}`;
  preloadPromise = (async () => {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        wasmDiagnostic = `fetch-http-${response.status}:${url}`;
        return false;
      }
      const bytes = await response.arrayBuffer();
      return await loadCortexWasmFromBytes(bytes);
    } catch (err) {
      wasmDiagnostic = `fetch-err:${err instanceof Error ? `${err.name}:${err.message}` : String(err)}`;
      return false;
    }
  })();

  const ok = await preloadPromise;
  if (!ok) {
    preloadPromise = null;
  }
  return ok;
}

export function resetCortexWasmForTests(): void {
  wasmExports = null;
  wasmMemoryBuffer = null;
  stateView = null;
  priorsView = null;
  weightsView = null;
  wallsView = null;
  scoresView = null;
  preloadPromise = null;
  wasmDiagnostic = 'uninitialized';
}

export function getCortexPlannerRuntime(enabled = true): PlannerRuntime {
  if (!enabled) return 'off';
  return wasmExports !== null ? 'wasm' : 'js';
}

export function evaluateNeurophageRollouts(
  state: Float32Array,
  priors: Float32Array,
  weights: Float32Array,
  outScores: Float32Array,
  walls?: Float32Array
): { bestIndex: number; runtime: 'wasm' | 'js' } {
  if (wasmExports !== null) {
    try {
      if (
        wasmMemoryBuffer !== wasmExports.memory.buffer ||
        stateView === null ||
        priorsView === null ||
        weightsView === null ||
        wallsView === null ||
        scoresView === null
      ) {
        bindWasmViews(wasmExports);
      }
      stateView!.set(state);
      priorsView!.set(priors);
      weightsView!.set(weights);
      if (walls && walls.length > 0) {
        const len = Math.min(PLANNER_WALLS_LEN, walls.length);
        for (let i = 0; i < len; i += 1) {
          wallsView![i] = walls[i];
        }
      } else {
        wallsView![0] = 0;
      }
      const bestIndex = wasmExports.evaluate_neurophage_rollouts();
      outScores.set(scoresView!);
      return { bestIndex, runtime: 'wasm' };
    } catch {
      // Fall through cleanly to deterministic TypeScript fallback.
    }
  }

  const bestIndex = evaluateNeurophageRolloutsTs(state, priors, weights, outScores, walls);
  return { bestIndex, runtime: 'js' };
}
