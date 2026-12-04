import type {
  JellySilhouette,
  PulseHopState,
  ReefGate,
  SeaZone,
} from './types';

export const SUB_X = 0.28;
export const CEILING_Y = 0.065;
export const FLOOR_Y = 0.905;
export const GRAVITY = 1.52;
export const PULSE_VELOCITY = -0.54;
export const GATE_HALF_HIT_X = 0.056;
export const SUB_HIT_RADIUS_Y = 0.032;

export type PulseStepEvents = {
  pulsed: boolean;
  scored: boolean;
  crashed: boolean;
  restarted: boolean;
};

function createInitialJellies(): JellySilhouette[] {
  return [
    { x: 0.18, y: 0.26, scale: 0.9, speed: 0.028, phase: 0.4 },
    { x: 0.56, y: 0.44, scale: 1.15, speed: 0.022, phase: 2.1 },
    { x: 0.84, y: 0.22, scale: 0.78, speed: 0.032, phase: 4.0 },
  ];
}

export function getZoneForScore(score: number): SeaZone {
  if (score >= 16) return 'abyss';
  if (score >= 7) return 'twilight';
  return 'lagoon';
}

export function createInitialState(best = 0): PulseHopState {
  return {
    y: 0.48,
    vy: 0,
    pitch: 0,
    finKick: 0,
    propAngle: 0,
    score: 0,
    best: Math.max(0, Math.round(best)),
    started: false,
    gameOver: false,
    gameOverLock: 0,
    shakeTimer: 0,
    scorePulse: 0,
    elapsed: 0,
    scrollDistance: 0,
    spawnTimer: 1.15,
    gateCounter: 0,
    gates: [],
    bubbles: [],
    rings: [],
    sparks: [],
    jellies: createInitialJellies(),
  };
}

export function spawnReefGate(
  state: PulseHopState,
  randomFn: () => number = Math.random
): ReefGate {
  const gapH = Math.max(0.245, 0.345 - state.score * 0.0038);
  const minCenter = CEILING_Y + gapH * 0.5 + 0.085;
  const maxCenter = FLOOR_Y - gapH * 0.5 - 0.085;
  const gapY = minCenter + randomFn() * Math.max(0.05, maxCenter - minCenter);
  const gate: ReefGate = {
    x: 1.14,
    gapY,
    gapH,
    passed: false,
    passFlash: 0,
    variant: state.gateCounter % 3,
    crystalHue: (state.gateCounter * 52) % 360,
  };
  state.gateCounter += 1;
  state.gates.push(gate);
  return gate;
}

export function emitThrustParticles(
  state: PulseHopState,
  randomFn: () => number = Math.random
): void {
  state.rings.push({
    x: SUB_X - 0.03,
    y: state.y + 0.005,
    radius: 0.014,
    maxRadius: 0.085,
    life: 0.42,
    maxLife: 0.42,
  });

  for (let i = 0; i < 5; i += 1) {
    state.bubbles.push({
      x: SUB_X - 0.045 - randomFn() * 0.02,
      y: state.y + (randomFn() - 0.5) * 0.028,
      vx: -0.14 - randomFn() * 0.14,
      vy: -0.05 - randomFn() * 0.14,
      radius: 0.006 + randomFn() * 0.009,
      life: 0.55 + randomFn() * 0.45,
      maxLife: 1,
      wobblePhase: randomFn() * Math.PI * 2,
    });
  }
}

function emitScoreSparks(
  state: PulseHopState,
  gx: number,
  gy: number,
  randomFn: () => number = Math.random
): void {
  const palette = ['#FEF08A', '#5EEAD4', '#FDE047', '#FFFFFF'];
  for (let i = 0; i < 8; i += 1) {
    const angle = (Math.PI * 2 * i) / 8 + randomFn() * 0.35;
    const spd = 0.09 + randomFn() * 0.14;
    state.sparks.push({
      x: gx,
      y: gy + (randomFn() - 0.5) * 0.06,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      size: 0.005 + randomFn() * 0.005,
      color: palette[i % palette.length],
      life: 0.45 + randomFn() * 0.2,
      maxLife: 0.65,
    });
  }
}

function emitCrashBurst(
  state: PulseHopState,
  randomFn: () => number = Math.random
): void {
  const colors = ['#FB923C', '#FACC15', '#E2E8F0', '#38BDF8'];
  for (let i = 0; i < 14; i += 1) {
    const angle = (Math.PI * 2 * i) / 14 + (randomFn() - 0.5) * 0.3;
    const spd = 0.12 + randomFn() * 0.24;
    state.sparks.push({
      x: SUB_X,
      y: state.y,
      vx: Math.cos(angle) * spd,
      vy: Math.sin(angle) * spd,
      size: 0.006 + randomFn() * 0.007,
      color: colors[i % colors.length],
      life: 0.5 + randomFn() * 0.35,
      maxLife: 0.85,
    });
  }
  for (let i = 0; i < 8; i += 1) {
    state.bubbles.push({
      x: SUB_X + (randomFn() - 0.5) * 0.04,
      y: state.y + (randomFn() - 0.5) * 0.04,
      vx: (randomFn() - 0.5) * 0.16,
      vy: -0.1 - randomFn() * 0.18,
      radius: 0.008 + randomFn() * 0.011,
      life: 0.7 + randomFn() * 0.45,
      maxLife: 1.15,
      wobblePhase: randomFn() * Math.PI * 2,
    });
  }
}

export function checkGateCollision(subY: number, gate: ReefGate): boolean {
  if (Math.abs(gate.x - SUB_X) >= GATE_HALF_HIT_X) {
    return false;
  }
  const topEdge = gate.gapY - gate.gapH * 0.5 + SUB_HIT_RADIUS_Y;
  const botEdge = gate.gapY + gate.gapH * 0.5 - SUB_HIT_RADIUS_Y;
  return subY < topEdge || subY > botEdge;
}

function stepAmbientEffects(
  state: PulseHopState,
  dt: number,
  speed: number,
  randomFn: () => number
): void {
  state.shakeTimer = Math.max(0, state.shakeTimer - dt);
  state.scorePulse = Math.max(0, state.scorePulse - dt * 3.2);
  state.finKick = Math.max(0, state.finKick - dt * 4.5);

  for (const j of state.jellies) {
    j.phase += dt * 2.1;
    j.x -= (j.speed + speed * 0.12) * dt;
    j.y += Math.sin(j.phase) * 0.014 * dt;
    if (j.x < -0.14) {
      j.x = 1.16;
      j.y = 0.16 + randomFn() * 0.56;
    }
  }

  for (let i = state.bubbles.length - 1; i >= 0; i -= 1) {
    const b = state.bubbles[i];
    b.life -= dt;
    b.wobblePhase += dt * 7;
    b.x += (b.vx - speed * 0.35 + Math.sin(b.wobblePhase) * 0.025) * dt;
    b.y += b.vy * dt;
    b.vy -= 0.12 * dt;
    if (b.life <= 0 || b.y < CEILING_Y) {
      state.bubbles.splice(i, 1);
    }
  }

  for (let i = state.rings.length - 1; i >= 0; i -= 1) {
    const r = state.rings[i];
    r.life -= dt;
    const progress = 1 - Math.max(0, r.life / r.maxLife);
    r.radius = 0.014 + (r.maxRadius - 0.014) * progress;
    r.x -= speed * 0.5 * dt;
    if (r.life <= 0) {
      state.rings.splice(i, 1);
    }
  }

  for (let i = state.sparks.length - 1; i >= 0; i -= 1) {
    const s = state.sparks[i];
    s.life -= dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.vx *= Math.max(0, 1 - dt * 2.4);
    s.vy *= Math.max(0, 1 - dt * 2.4);
    if (s.life <= 0) {
      state.sparks.splice(i, 1);
    }
  }
}

export function stepPulseHop(
  state: PulseHopState,
  dt: number,
  actionPressed: boolean,
  anyPressed: boolean,
  randomFn: () => number = Math.random
): PulseStepEvents {
  const events: PulseStepEvents = {
    pulsed: false,
    scored: false,
    crashed: false,
    restarted: false,
  };

  state.elapsed += dt;
  const speed = state.started && !state.gameOver ? 0.35 + Math.min(0.19, state.score * 0.0055) : 0.08;

  if (state.gameOver) {
    state.gameOverLock = Math.max(0, state.gameOverLock - dt);
    state.propAngle += dt * 3;
    if (state.y < FLOOR_Y - 0.025) {
      state.vy = Math.min(0.75, state.vy + GRAVITY * 0.85 * dt);
      state.y = Math.min(FLOOR_Y - 0.025, state.y + state.vy * dt);
      state.pitch = Math.min(0.95, state.pitch + dt * 2.8);
    }
    stepAmbientEffects(state, dt, 0, randomFn);

    if (state.gameOverLock <= 0 && anyPressed) {
      const preservedBest = state.best;
      Object.assign(state, createInitialState(preservedBest));
      events.restarted = true;
    }
    return events;
  }

  state.scrollDistance += speed * dt;
  state.propAngle += dt * (state.started ? 20 + state.finKick * 18 : 11);

  if (actionPressed) {
    state.started = true;
    state.vy = PULSE_VELOCITY;
    state.finKick = 1;
    emitThrustParticles(state, randomFn);
    events.pulsed = true;
  }

  if (!state.started) {
    state.y = 0.48 + Math.sin(state.elapsed * 3.1) * 0.032;
    state.pitch = Math.cos(state.elapsed * 3.1) * 0.09;
    if (randomFn() < dt * 2.6) {
      state.bubbles.push({
        x: SUB_X - 0.05,
        y: state.y + 0.004,
        vx: -0.06,
        vy: -0.09 - randomFn() * 0.06,
        radius: 0.005 + randomFn() * 0.005,
        life: 0.75,
        maxLife: 0.75,
        wobblePhase: randomFn() * Math.PI * 2,
      });
    }
    stepAmbientEffects(state, dt, speed, randomFn);
    return events;
  }

  state.vy += GRAVITY * dt;
  state.y += state.vy * dt;

  const targetPitch = Math.max(-0.42, Math.min(0.68, state.vy * 0.95));
  state.pitch += (targetPitch - state.pitch) * Math.min(1, dt * 11);

  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0) {
    spawnReefGate(state, randomFn);
    state.spawnTimer = Math.max(1.06, 1.54 - state.score * 0.014);
  }

  let crashed = state.y < CEILING_Y + SUB_HIT_RADIUS_Y || state.y > FLOOR_Y - SUB_HIT_RADIUS_Y;

  for (let i = state.gates.length - 1; i >= 0; i -= 1) {
    const g = state.gates[i];
    g.x -= speed * dt;
    if (g.passFlash > 0) {
      g.passFlash = Math.max(0, g.passFlash - dt * 2.6);
    }
    if (!g.passed && g.x < SUB_X) {
      g.passed = true;
      g.passFlash = 1;
      state.score += 1;
      state.best = Math.max(state.best, state.score);
      state.scorePulse = 1;
      emitScoreSparks(state, g.x, g.gapY, randomFn);
      events.scored = true;
    }
    if (checkGateCollision(state.y, g)) {
      crashed = true;
    }
    if (g.x < -0.14) {
      state.gates.splice(i, 1);
    }
  }

  if (crashed) {
    state.gameOver = true;
    state.gameOverLock = 0.28;
    state.shakeTimer = 0.24;
    emitCrashBurst(state, randomFn);
    events.crashed = true;
  }

  stepAmbientEffects(state, dt, speed, randomFn);
  return events;
}

export function serializePulseState(state: PulseHopState): Record<string, unknown> {
  return {
    score: state.score,
    best: state.best,
  };
}

export function deserializePulseState(
  state: PulseHopState,
  saved: Record<string, unknown>
): boolean {
  if (typeof saved.score !== 'number') {
    return false;
  }
  const restoredScore = Math.max(0, Math.round(saved.score));
  const restoredBest = Math.max(
    state.best,
    restoredScore,
    typeof saved.best === 'number' ? Math.round(saved.best) : restoredScore
  );
  Object.assign(state, createInitialState(restoredBest));
  state.score = restoredScore;
  return true;
}
