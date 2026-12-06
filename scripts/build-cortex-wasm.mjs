import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = resolve(root, 'native/cortex-wasm/Cargo.toml');
const targetWasm = resolve(
  root,
  'native/cortex-wasm/target/wasm32-unknown-unknown/release/amc_cortex_planner.wasm'
);
const publicWasm = resolve(root, 'public/wasm/cortex_planner.wasm');

execFileSync(
  'cargo',
  [
    'build',
    '--manifest-path',
    manifestPath,
    '--target',
    'wasm32-unknown-unknown',
    '--release',
  ],
  { stdio: 'inherit', cwd: root }
);

mkdirSync(dirname(publicWasm), { recursive: true });
copyFileSync(targetWasm, publicWasm);
const sizeBytes = statSync(publicWasm).size;
console.log(`[build:wasm] Built ${publicWasm} (${sizeBytes} bytes)`);
