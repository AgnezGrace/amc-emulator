import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDefaultLayout } from '../../core/layoutEngine';
import {
  isGameId,
  serializeAmcSave,
  validateAmcSaveFile,
} from '../../core/saveSecurity';
import { NEUROPHAGE_CONFIG } from './config';
import { distanceBetween } from './arena';
import {
  damageAppendage,
  estimateTimeUntilImpact,
  setMoveIntent,
} from './combat';
import {
  createFixedStepRunner,
  createNeurophageWorld,
  handleArenaTap,
  resetNeurophageDuel,
  stepNeurophageFixed,
} from './engine';
import {
  WHITE_LABYRINTH_WALLS,
  distanceToNearestObstacle,
  ensureBfsField,
  hasLineOfSight,
  nearestFreeCell,
} from './labyrinth';
import { stepOrganismLocomotion } from './locomotion';
import { buildOrganismContour, computeLimbBalance, countFunctionalLimbs } from './morphology';
import { createRendererCache, renderNeurophageWorld } from './renderer';
import {
  acceptsNeurophageSave,
  deserializeNeurophageStats,
  serializeNeurophageStats,
} from './save';
import { applyVenomInjection, stepVenom } from './venom';
import neurophageGame from './index';
import type { NeurophageWorld, OrganismState, Vec2 } from './types';

function assertAllFinite(world: NeurophageWorld): void {
  const organisms: readonly OrganismState[] = [world.player, world.enemy];
  for (const org of organisms) {
    assert.ok(Number.isFinite(org.x));
    assert.ok(Number.isFinite(org.y));
    assert.ok(Number.isFinite(org.vx));
    assert.ok(Number.isFinite(org.vy));
    assert.ok(Number.isFinite(org.angle));
    assert.ok(Number.isFinite(org.angularVelocity));
    assert.ok(Number.isFinite(org.vitality));
    assert.ok(Number.isFinite(org.lastTraction));
    assert.ok(Number.isFinite(org.lastTorque));
    assert.ok(Number.isFinite(org.deformation.stretchX));
    assert.ok(Number.isFinite(org.deformation.stretchY));
    for (const limb of org.limbs) {
      assert.ok(Number.isFinite(limb.integrity));
      assert.ok(Number.isFinite(limb.extension));
      assert.ok(Number.isFinite(limb.anchorWorld.x));
      assert.ok(Number.isFinite(limb.anchorWorld.y));
      assert.ok(Number.isFinite(limb.tipWorld.x));
      assert.ok(Number.isFinite(limb.tipWorld.y));
      assert.ok(Number.isFinite(limb.midWorld.x));
      assert.ok(Number.isFinite(limb.midWorld.y));
      assert.ok(Number.isFinite(limb.whipWorld.x));
      assert.ok(Number.isFinite(limb.whipWorld.y));
      assert.ok(Number.isFinite(limb.whipVel.x));
      assert.ok(Number.isFinite(limb.whipVel.y));
    }
  }
}

test('tap movement crawls physically to a valid destination and a new tap replaces it', () => {
  const world = createNeurophageWorld(101);
  world.phase = 'playing';
  world.openingTimer = 0;
  world.bot.decisionTimer = 999;
  world.bot.commitmentTimer = 999;
  const startX = world.player.x;
  const startY = world.player.y;

  const firstTarget = { x: 224, y: 432 };
  const tap1 = handleArenaTap(world, firstTarget.x, firstTarget.y);
  assert.equal(tap1.kind, 'move');
  assert.equal(world.player.intent.kind, 'move');

  assert.equal(world.player.x, startX);
  assert.equal(world.player.y, startY);

  for (let i = 0; i < 45; i += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
  }
  const midX = world.player.x;
  assert.ok(midX > startX + 18);

  const secondTarget = { x: 140, y: 460 };
  const tap2 = handleArenaTap(world, secondTarget.x, secondTarget.y);
  assert.equal(tap2.kind, 'move');
  assert.equal(world.player.intent.kind, 'move');
  if (world.player.intent.kind === 'move') {
    assert.ok(Math.abs(world.player.intent.target.x - secondTarget.x) < 1);
    assert.ok(Math.abs(world.player.intent.target.y - secondTarget.y) < 1);
  }

  for (let i = 0; i < 240; i += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
  }
  const distToSecond = distanceBetween(world.player, secondTarget);
  assert.ok(distToSecond < 26);
  assertAllFinite(world);
});

test('enemy targeting emits explicit intent-detection event and distant attacks allow more reaction time', () => {
  const closeWorld = createNeurophageWorld(202, undefined, undefined, 'open');
  closeWorld.phase = 'playing';
  closeWorld.player.x = 180;
  closeWorld.player.y = 320;
  closeWorld.enemy.x = 180;
  closeWorld.enemy.y = 250;

  const closeTap = handleArenaTap(closeWorld, closeWorld.enemy.x, closeWorld.enemy.y);
  assert.equal(closeTap.kind, 'attack');
  assert.ok(closeTap.intentEvent);
  assert.equal(closeTap.intentEvent.targetSide, 'enemy');
  assert.equal(closeTap.intentEvent.acknowledgedByBot, true);
  assert.equal(closeWorld.bot.pendingThreat?.id, closeTap.intentEvent.id);

  const farWorld = createNeurophageWorld(202, undefined, undefined, 'open');
  farWorld.phase = 'playing';
  farWorld.player.x = 180;
  farWorld.player.y = 490;
  farWorld.enemy.x = 180;
  farWorld.enemy.y = 140;

  const farTap = handleArenaTap(farWorld, farWorld.enemy.x, farWorld.enemy.y);
  assert.equal(farTap.kind, 'attack');
  assert.ok(farTap.intentEvent);
  assert.ok(farTap.intentEvent.estimatedImpactTime > closeTap.intentEvent.estimatedImpactTime + 0.5);
  assert.ok(
    estimateTimeUntilImpact(farWorld.player, farWorld.enemy) >
      estimateTimeUntilImpact(closeWorld.player, closeWorld.enemy)
  );
});

test('target detection does not guarantee evasion at point-blank range', () => {
  const world = createNeurophageWorld(303, undefined, undefined, 'open');
  world.phase = 'playing';
  world.player.x = 180;
  world.player.y = 292;
  world.player.angle = -Math.PI * 0.5;
  world.enemy.x = 180;
  world.enemy.y = 238;
  world.enemy.angle = Math.PI * 0.5;
  for (let i = 0; i < 4; i += 1) {
    damageAppendage(world, world.enemy, i, 2.0, { x: world.enemy.x, y: world.enemy.y });
  }

  const initialEnemyVitality = world.enemy.vitality;
  const tap = handleArenaTap(world, world.enemy.x, world.enemy.y);
  assert.equal(tap.kind, 'attack');
  assert.equal(tap.intentEvent?.acknowledgedByBot, true);

  for (let i = 0; i < 60; i += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
  }
  assert.ok(world.player.hitsLanded >= 1);
  assert.ok(world.enemy.vitality < initialEnemyVitality);
});

test('committed attacks can miss, consume venom on commit, trigger cooldown, and allow ordinary attacks during cooldown', () => {
  const world = createNeurophageWorld(404, undefined, undefined, 'open');
  world.phase = 'playing';
  world.player.x = 180;
  world.player.y = 330;
  world.player.angle = -Math.PI * 0.5;
  world.enemy.x = 180;
  world.enemy.y = 225;
  world.enemy.angle = Math.PI * 0.5;

  assert.equal(world.player.venom.ready, true);
  handleArenaTap(world, world.enemy.x, world.enemy.y);

  let committedObserved = false;
  for (let i = 0; i < 40; i += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
    if (world.player.attack.phase === 'committed' && !committedObserved) {
      committedObserved = true;
      assert.equal(world.player.attack.venomInfused, true);
      assert.equal(world.player.venom.ready, false);
      assert.ok(world.player.venom.cooldownRemaining > 0);
      world.enemy.x = 320;
      world.enemy.y = 120;
    }
  }

  assert.equal(committedObserved, true);
  for (let i = 0; i < 55; i += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
  }
  assert.equal(world.player.attacksMissed, 1);
  assert.equal(world.player.venom.ready, false);
  assert.ok(world.player.venom.cooldownRemaining > 1);
  assert.equal(world.enemy.venom.poisonActive, false);

  world.enemy.x = world.player.x;
  world.enemy.y = world.player.y - 68;
  world.player.angle = -Math.PI * 0.5;
  handleArenaTap(world, world.enemy.x, world.enemy.y);

  let secondCommitted = false;
  for (let i = 0; i < 45; i += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
    if (world.player.attacksCommitted >= 2) {
      secondCommitted = true;
      assert.equal(world.player.attack.venomInfused, false);
      break;
    }
  }
  assert.equal(secondCommitted, true);
});

test('limb damage reduces physical traction, destroyed limbs give zero propulsion, and asymmetric damage causes directional drift', () => {
  const intactWorld = createNeurophageWorld(505, undefined, undefined, 'open');
  intactWorld.phase = 'playing';
  intactWorld.enemy.alive = false;
  intactWorld.player.x = 180;
  intactWorld.player.y = 480;
  intactWorld.player.angle = -Math.PI * 0.5;
  setMoveIntent(intactWorld.player, { x: 180, y: 120 });

  const damagedWorld = createNeurophageWorld(505, undefined, undefined, 'open');
  damagedWorld.phase = 'playing';
  damagedWorld.enemy.alive = false;
  damagedWorld.player.x = 180;
  damagedWorld.player.y = 480;
  damagedWorld.player.angle = -Math.PI * 0.5;
  for (const limb of damagedWorld.player.limbs) {
    if (limb.sideSign < 0) {
      damageAppendage(damagedWorld, damagedWorld.player, limb.id, 2.0, limb.socketWorld);
    }
  }
  setMoveIntent(damagedWorld.player, { x: 180, y: 120 });

  const limblessWorld = createNeurophageWorld(505, undefined, undefined, 'open');
  limblessWorld.phase = 'playing';
  limblessWorld.enemy.alive = false;
  limblessWorld.player.x = 180;
  limblessWorld.player.y = 480;
  limblessWorld.player.angle = -Math.PI * 0.5;
  for (const limb of limblessWorld.player.limbs) {
    damageAppendage(limblessWorld, limblessWorld.player, limb.id, 2.0, limb.socketWorld);
  }
  setMoveIntent(limblessWorld.player, { x: 180, y: 120 });

  let intactTractionSum = 0;
  let damagedTractionSum = 0;
  let limblessTractionSum = 0;

  for (let i = 0; i < 65; i += 1) {
    stepOrganismLocomotion(intactWorld, intactWorld.player, intactWorld.enemy, NEUROPHAGE_CONFIG.fixedDt);
    stepOrganismLocomotion(damagedWorld, damagedWorld.player, damagedWorld.enemy, NEUROPHAGE_CONFIG.fixedDt);
    stepOrganismLocomotion(limblessWorld, limblessWorld.player, limblessWorld.enemy, NEUROPHAGE_CONFIG.fixedDt);
    intactTractionSum += intactWorld.player.lastTraction;
    damagedTractionSum += damagedWorld.player.lastTraction;
    limblessTractionSum += limblessWorld.player.lastTraction;
  }

  assert.ok(damagedTractionSum < intactTractionSum * 0.72);
  assert.equal(limblessTractionSum, 0);
  assert.equal(countFunctionalLimbs(limblessWorld.player), 0);

  const intactForward = 480 - intactWorld.player.y;
  const limblessForward = 480 - limblessWorld.player.y;
  assert.ok(intactForward > limblessForward * 1.8);
  assert.ok(limblessForward > 5);

  const balance = computeLimbBalance(damagedWorld.player);
  assert.ok(Math.abs(balance.balanceSkew) > 0.5);
  const intactLateralDrift = Math.abs(intactWorld.player.x - 180);
  const asymmetricLateralDrift = Math.abs(damagedWorld.player.x - 180);
  assert.ok(asymmetricLateralDrift > intactLateralDrift + 6);
});

test('player and bot obey equivalent physical baseline constraints', () => {
  const world = createNeurophageWorld(606);
  assert.equal(world.player.mass, world.enemy.mass);
  assert.equal(world.player.momentOfInertia, world.enemy.momentOfInertia);
  assert.equal(world.player.maxVitality, world.enemy.maxVitality);
  assert.equal(world.player.limbs.length, world.enemy.limbs.length);
  assert.equal(world.player.venom.cooldownDuration, world.enemy.venom.cooldownDuration);
  for (let i = 0; i < world.player.limbs.length; i += 1) {
    assert.equal(world.player.limbs[i].basePullForce, world.enemy.limbs[i].basePullForce);
    assert.equal(world.player.limbs[i].maxReach, world.enemy.limbs[i].maxReach);
  }
});

test('poison effects remain bounded and expire cleanly', () => {
  const world = createNeurophageWorld(707);
  for (let i = 0; i < 10; i += 1) {
    applyVenomInjection(world.enemy);
  }
  assert.equal(world.enemy.venom.poisonActive, true);
  assert.ok(world.enemy.venom.poisonIntensity <= NEUROPHAGE_CONFIG.venomMaxIntensity);
  assert.ok(world.enemy.venom.poisonRemaining <= NEUROPHAGE_CONFIG.venomMaxPoisonDuration);

  for (let i = 0; i < 420; i += 1) {
    stepVenom(world.enemy, NEUROPHAGE_CONFIG.fixedDt);
  }
  assert.equal(world.enemy.venom.poisonActive, false);
  assert.equal(world.enemy.venom.poisonRemaining, 0);
  assert.equal(world.enemy.venom.poisonIntensity, 0);
  assert.ok(world.enemy.vitality > 0);
});

test('victory, defeat, and biological reset are all reachable and clean', () => {
  const winWorld = createNeurophageWorld(808);
  winWorld.phase = 'playing';
  winWorld.enemy.vitality = 2;
  winWorld.player.x = 180;
  winWorld.player.y = 290;
  winWorld.player.angle = -Math.PI * 0.5;
  winWorld.enemy.x = 180;
  winWorld.enemy.y = 232;
  for (let i = 0; i < winWorld.enemy.limbs.length; i += 1) {
    damageAppendage(winWorld, winWorld.enemy, i, 2.0, { x: winWorld.enemy.x, y: winWorld.enemy.y });
  }
  handleArenaTap(winWorld, winWorld.enemy.x, winWorld.enemy.y);
  for (let i = 0; i < 80; i += 1) {
    stepNeurophageFixed(winWorld, NEUROPHAGE_CONFIG.fixedDt);
  }
  assert.equal(winWorld.phase, 'victory');
  assert.equal(winWorld.stats.wins, 1);

  resetNeurophageDuel(winWorld);
  assert.equal(winWorld.phase, 'opening');
  assert.equal(winWorld.player.alive, true);
  assert.equal(winWorld.enemy.alive, true);
  assert.equal(winWorld.player.vitality, NEUROPHAGE_CONFIG.maxVitality);
  assert.equal(countFunctionalLimbs(winWorld.player), NEUROPHAGE_CONFIG.limbCount);
  assert.equal(countFunctionalLimbs(winWorld.enemy), NEUROPHAGE_CONFIG.limbCount);
  assert.equal(winWorld.player.venom.ready, true);
  assert.equal(winWorld.enemy.venom.ready, true);
  assert.equal(winWorld.stats.wins, 1);

  const loseWorld = createNeurophageWorld(909);
  loseWorld.phase = 'playing';
  loseWorld.player.vitality = 1.5;
  applyVenomInjection(loseWorld.player);
  for (let i = 0; i < 120; i += 1) {
    stepNeurophageFixed(loseWorld, NEUROPHAGE_CONFIG.fixedDt);
  }
  assert.equal(loseWorld.phase, 'defeat');
  assert.equal(loseWorld.stats.losses, 1);
  assertAllFinite(loseWorld);
});

test('fixed timestep runner produces consistent motion across 30Hz, 60Hz, and 120Hz intervals with finite state', () => {
  const simulateWithInterval = (dt: number, totalSeconds: number) => {
    const world = createNeurophageWorld(1111);
    world.phase = 'playing';
    world.openingTimer = 0;
    world.enemy.alive = false;
    handleArenaTap(world, 290, 220);
    const runner = createFixedStepRunner(world);
    const frames = Math.round(totalSeconds / dt);
    for (let i = 0; i < frames; i += 1) {
      runner.step(dt);
    }
    assertAllFinite(world);
    return { x: world.player.x, y: world.player.y };
  };

  const pos30 = simulateWithInterval(1 / 30, 1.5);
  const pos60 = simulateWithInterval(1 / 60, 1.5);
  const pos120 = simulateWithInterval(1 / 120, 1.5);

  assert.ok(distanceBetween(pos30, pos60) < 3.5);
  assert.ok(distanceBetween(pos60, pos120) < 3.5);
});

test('save payloads satisfy AMC security envelope and cartridge schema validation', () => {
  assert.equal(isGameId(neurophageGame.id), true);
  assert.equal(neurophageGame.id, 'neurophage');

  const payload = serializeNeurophageStats({
    wins: 4,
    losses: 2,
    bestStreak: 3,
    currentStreak: 1,
    duelsPlayed: 6,
  });

  assert.equal(acceptsNeurophageSave(payload), true);
  assert.equal(neurophageGame.acceptsSave(payload), true);
  assert.equal(acceptsNeurophageSave({ version: 2, wins: 1 }), false);
  assert.equal(acceptsNeurophageSave({ ...payload, wins: -1 }), false);
  assert.equal(acceptsNeurophageSave({ ...payload, extra: 1 }), false);
  assert.equal(acceptsNeurophageSave({ ...payload, wins: Number.NaN }), false);

  const restored = deserializeNeurophageStats(payload);
  assert.deepEqual(restored, {
    wins: 4,
    losses: 2,
    bestStreak: 3,
    currentStreak: 1,
    duelsPlayed: 6,
  });

  const serializedCard = serializeAmcSave({
    gameId: neurophageGame.id,
    consoleModel: neurophageGame.consoleModel,
    playerCount: 1,
    payload,
    layout: createDefaultLayout(),
    timestamp: 1730000000000,
  });

  const validated = validateAmcSaveFile(serializedCard, 'neurophage.amc', neurophageGame.id);
  assert.equal(validated.ok, true);
  if (validated.ok) {
    assert.equal(neurophageGame.acceptsSave(validated.envelope.payload), true);
  }
});

test('8-legged spider-symbiote uses alternating tetrapod gait with parabolic step lift and grounded support', () => {
  const world = createNeurophageWorld(1212);
  world.phase = 'playing';
  world.openingTimer = 0;
  world.enemy.alive = false;

  assert.equal(world.player.limbs.length, 8);
  const group0 = world.player.limbs.filter((l) => l.gaitGroup === 0).length;
  const group1 = world.player.limbs.filter((l) => l.gaitGroup === 1).length;
  assert.equal(group0, 4);
  assert.equal(group1, 4);

  handleArenaTap(world, 290, 180);

  let observedLift = false;
  let observedGroup0Swing = false;
  let observedGroup1Swing = false;
  let minAnchoredDuringCrawl = 8;

  for (let i = 0; i < 90; i += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
    let anchored = 0;
    for (const limb of world.player.limbs) {
      if (limb.state === 'anchored') {
        anchored += 1;
      } else if (limb.state === 'extending') {
        if (limb.liftHeight > 0.25) {
          observedLift = true;
        }
        if (limb.gaitGroup === 0) observedGroup0Swing = true;
        if (limb.gaitGroup === 1) observedGroup1Swing = true;
      }
    }
    if (anchored < minAnchoredDuringCrawl) {
      minAnchoredDuringCrawl = anchored;
    }
  }

  assert.equal(observedLift, true);
  assert.equal(observedGroup0Swing, true);
  assert.equal(observedGroup1Swing, true);
  assert.ok(minAnchoredDuringCrawl >= 3);
  assertAllFinite(world);
});

test('predatory bot actively hunts and commits attacks without self-canceling windups, while tentacles flex with slime trail', () => {
  const world = createNeurophageWorld(1313);
  world.phase = 'playing';
  world.openingTimer = 0;

  let maxWhipCurve = 0;
  let observedSlimeResidue = false;

  for (let i = 0; i < 60 * 10; i += 1) {
    if (i % 75 === 0) {
      handleArenaTap(
        world,
        180 + Math.cos(i * 0.06) * 80,
        360 + Math.sin(i * 0.06) * 80
      );
    }
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);

    for (const limb of world.enemy.limbs) {
      if (limb.state === 'severed') continue;
      const chordX = limb.tipWorld.x - limb.socketWorld.x;
      const chordY = limb.tipWorld.y - limb.socketWorld.y;
      const len = Math.hypot(chordX, chordY);
      if (len > 10) {
        const crossDist =
          Math.abs(
            (limb.whipWorld.x - limb.socketWorld.x) * chordY -
              (limb.whipWorld.y - limb.socketWorld.y) * chordX
          ) / len;
        if (crossDist > maxWhipCurve) {
          maxWhipCurve = crossDist;
        }
      }
    }

    if (!observedSlimeResidue && world.slimeTrail.some((s) => s.active)) {
      observedSlimeResidue = true;
    }

    if (world.phase !== 'playing') {
      break;
    }
  }

  assert.ok(world.enemy.attacksCommitted >= 3);
  assert.ok(world.enemy.hitsLanded >= 2);
  assert.ok(world.player.vitality < world.player.maxVitality);
  assert.ok(maxWhipCurve > 8);
  assert.equal(observedSlimeResidue, true);
  assertAllFinite(world);
});

test('organic anatomy breaks radial symmetry while preserving balanced physical baseline and breathing silhouette', () => {
  for (let i = 0; i < 4; i += 1) {
    assert.notEqual(
      NEUROPHAGE_CONFIG.limbMountAngles[i],
      -NEUROPHAGE_CONFIG.limbMountAngles[i + 4]
    );
  }
  assert.equal(new Set(NEUROPHAGE_CONFIG.limbReachFactors).size, NEUROPHAGE_CONFIG.limbCount);
  assert.equal(new Set(NEUROPHAGE_CONFIG.limbThicknesses).size, NEUROPHAGE_CONFIG.limbCount);
  assert.equal(new Set(NEUROPHAGE_CONFIG.limbOscFreqs).size, NEUROPHAGE_CONFIG.limbCount);

  const world = createNeurophageWorld(1414);
  world.phase = 'playing';
  world.openingTimer = 0;
  world.enemy.alive = false;

  assert.ok(Math.abs(computeLimbBalance(world.player).balanceSkew) < 0.05);
  assert.ok(Math.abs(computeLimbBalance(world.enemy).balanceSkew) < 0.05);

  const shape = world.player.deformation.staticLobeShape;
  assert.equal(shape.length, 20);
  let asymPairs = 0;
  for (let i = 1; i < 10; i += 1) {
    if (Math.abs(shape[i] - shape[20 - i]) > 0.02) {
      asymPairs += 1;
    }
  }
  assert.ok(asymPairs >= 5);

  const c0: Vec2[] = [];
  buildOrganismContour(
    world.player,
    world.player.x,
    world.player.y,
    world.player.angle,
    world.time,
    c0
  );
  assert.equal(c0.length, 20);
  const radii0 = c0.map((p) => Math.hypot(p.x - world.player.x, p.y - world.player.y));
  const minR = Math.min(...radii0);
  const maxR = Math.max(...radii0);
  const avgR = radii0.reduce((a, b) => a + b, 0) / radii0.length;
  assert.ok((maxR - minR) / avgR > 0.25);

  // Advance stationary breathing for 0.8s and verify body contour visibly contracts/expands
  for (let i = 0; i < 48; i += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
  }
  const c1: Vec2[] = [];
  buildOrganismContour(
    world.player,
    world.player.x,
    world.player.y,
    world.player.angle,
    world.time,
    c1
  );
  let changedPoints = 0;
  for (let i = 0; i < c1.length; i += 1) {
    const r0 = radii0[i];
    const r1 = Math.hypot(c1[i].x - world.player.x, c1[i].y - world.player.y);
    if (Math.abs(r1 - r0) > 0.25) {
      changedPoints += 1;
    }
  }
  assert.ok(changedPoints >= 10);
  assertAllFinite(world);
});

test('stationary idle state keeps every tentacle independently alive with spontaneous gestures and stable grounding', () => {
  const world = createNeurophageWorld(1515);
  world.phase = 'playing';
  world.openingTimer = 0;
  world.enemy.alive = false;

  const initialMid = world.player.limbs.map((l) => ({ x: l.midWorld.x, y: l.midWorld.y }));
  const initialWhip = world.player.limbs.map((l) => ({ x: l.whipWorld.x, y: l.whipWorld.y }));
  const initialPeristalsis = world.player.limbs.map((l) => l.peristalsisPhase);
  const maxMidDelta = new Array<number>(8).fill(0);
  const maxWhipDelta = new Array<number>(8).fill(0);
  const observedKinds = new Set<string>();
  let minAnchored = 8;

  for (let frame = 0; frame < 180; frame += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
    let anchored = 0;
    for (let i = 0; i < world.player.limbs.length; i += 1) {
      const limb = world.player.limbs[i];
      if (limb.state === 'anchored') {
        anchored += 1;
      }
      if (limb.spontaneousKind !== 'none') {
        observedKinds.add(limb.spontaneousKind);
      }
      const dm = Math.hypot(limb.midWorld.x - initialMid[i].x, limb.midWorld.y - initialMid[i].y);
      const dw = Math.hypot(limb.whipWorld.x - initialWhip[i].x, limb.whipWorld.y - initialWhip[i].y);
      if (dm > maxMidDelta[i]) maxMidDelta[i] = dm;
      if (dw > maxWhipDelta[i]) maxWhipDelta[i] = dw;
    }
    if (anchored < minAnchored) {
      minAnchored = anchored;
    }
  }

  for (let i = 0; i < 8; i += 1) {
    assert.ok(maxMidDelta[i] > 1.2 || maxWhipDelta[i] > 2.2);
    assert.notEqual(world.player.limbs[i].peristalsisPhase, initialPeristalsis[i]);
  }
  const distinctTipCurls = new Set(world.player.limbs.map((l) => l.tipCurl.toFixed(2)));
  assert.ok(distinctTipCurls.size >= 5);
  assert.ok(observedKinds.size >= 1);
  assert.ok(minAnchored >= 4);
  assertAllFinite(world);
});

test('sudden direction reversal creates delayed heading lag and spring-damped tentacle trailing', () => {
  const world = createNeurophageWorld(1616);
  world.phase = 'playing';
  world.openingTimer = 0;
  world.enemy.x = 32;
  world.enemy.y = 40;
  world.bot.decisionTimer = 10;
  world.bot.commitmentTimer = 10;

  handleArenaTap(world, 180, 120);
  for (let i = 0; i < 45; i += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
  }

  // Sudden perpendicular / reverse turn
  handleArenaTap(world, 325, 420);
  let maxHeadingLag = 0;
  let maxMidSpeed = 0;
  let maxWhipSpeed = 0;
  let maxTipCurl = 0;

  for (let i = 0; i < 24; i += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
    const lag = Math.abs(world.player.deformation.headingLag);
    if (lag > maxHeadingLag) maxHeadingLag = lag;
    for (const limb of world.player.limbs) {
      const ms = Math.hypot(limb.midVel.x, limb.midVel.y);
      const ws = Math.hypot(limb.whipVel.x, limb.whipVel.y);
      if (ms > maxMidSpeed) maxMidSpeed = ms;
      if (ws > maxWhipSpeed) maxWhipSpeed = ws;
      if (Math.abs(limb.tipCurl) > maxTipCurl) maxTipCurl = Math.abs(limb.tipCurl);
    }
  }

  assert.ok(maxHeadingLag > 0.12);
  assert.ok(maxMidSpeed > 15);
  assert.ok(maxWhipSpeed > 25);
  assert.ok(maxTipCurl > 0.25);
  assertAllFinite(world);
});

test('predatory strikes and kills trigger tentacle coiling, prey pulling, engorgement, and return to resting shape', () => {
  // Part A: Non-lethal hit feeding pulse & recovery
  const hitWorld = createNeurophageWorld(1717, undefined, undefined, 'open');
  hitWorld.phase = 'playing';
  hitWorld.openingTimer = 0;
  hitWorld.player.x = 180;
  hitWorld.player.y = 290;
  hitWorld.player.angle = -Math.PI * 0.5;
  hitWorld.enemy.x = 180;
  hitWorld.enemy.y = 238;
  hitWorld.enemy.angle = Math.PI * 0.5;
  for (let i = 0; i < 4; i += 1) {
    damageAppendage(hitWorld, hitWorld.enemy, i, 2.0, { x: hitWorld.enemy.x, y: hitWorld.enemy.y });
  }

  handleArenaTap(hitWorld, hitWorld.enemy.x, hitWorld.enemy.y);
  let hitTriggered = false;
  for (let i = 0; i < 60; i += 1) {
    stepNeurophageFixed(hitWorld, NEUROPHAGE_CONFIG.fixedDt);
    if (hitWorld.player.hitsLanded >= 1 && hitWorld.player.feeding.active) {
      hitTriggered = true;
      assert.ok(hitWorld.player.feeding.engorgement > 0.15);
      assert.ok(hitWorld.player.feeding.intensity > 0.3);
      assert.ok(hitWorld.player.feeding.coilingLimbIds.length >= 1);
      break;
    }
  }
  assert.equal(hitTriggered, true);

  hitWorld.enemy.alive = false;
  hitWorld.player.intent = { kind: 'idle' };
  for (let i = 0; i < 240; i += 1) {
    stepNeurophageFixed(hitWorld, NEUROPHAGE_CONFIG.fixedDt);
  }
  assert.ok(hitWorld.player.feeding.engorgement < 0.05);
  assert.equal(hitWorld.player.feeding.active, false);

  // Part B: Lethal victory consumption — coil, pull prey inward, engorge, then relax
  const killWorld = createNeurophageWorld(1818, undefined, undefined, 'open');
  killWorld.phase = 'playing';
  killWorld.openingTimer = 0;
  killWorld.enemy.vitality = 2;
  killWorld.player.x = 180;
  killWorld.player.y = 292;
  killWorld.player.angle = -Math.PI * 0.5;
  killWorld.enemy.x = 180;
  killWorld.enemy.y = 224;
  killWorld.enemy.angle = Math.PI * 0.5;
  for (let i = 0; i < killWorld.enemy.limbs.length; i += 1) {
    damageAppendage(killWorld, killWorld.enemy, i, 2.0, { x: killWorld.enemy.x, y: killWorld.enemy.y });
  }

  handleArenaTap(killWorld, killWorld.enemy.x, killWorld.enemy.y);
  for (let i = 0; i < 80; i += 1) {
    stepNeurophageFixed(killWorld, NEUROPHAGE_CONFIG.fixedDt);
    if (!killWorld.enemy.alive) {
      break;
    }
  }
  assert.equal((killWorld as NeurophageWorld).phase, 'victory');
  assert.equal(killWorld.player.feeding.active, true);
  assert.equal(killWorld.player.feeding.isLethal, true);
  assert.ok(killWorld.player.feeding.coilingLimbIds.length >= 3);

  const initialPreyDist = distanceBetween(killWorld.player, killWorld.enemy);
  let peakEngorgement = killWorld.player.feeding.engorgement;
  let maxCoilWeight = 0;
  let minPreyDist = initialPreyDist;

  for (let i = 0; i < 90; i += 1) {
    stepNeurophageFixed(killWorld, NEUROPHAGE_CONFIG.fixedDt);
    if (killWorld.player.feeding.engorgement > peakEngorgement) {
      peakEngorgement = killWorld.player.feeding.engorgement;
    }
    for (const limb of killWorld.player.limbs) {
      if (limb.coilWeight > maxCoilWeight) {
        maxCoilWeight = limb.coilWeight;
      }
    }
    const d = distanceBetween(killWorld.player, killWorld.enemy);
    if (d < minPreyDist) {
      minPreyDist = d;
    }
  }

  assert.ok(peakEngorgement > 0.5);
  assert.ok(maxCoilWeight > 0.5);
  assert.ok(minPreyDist < initialPreyDist * 0.55);

  for (let i = 0; i < 220; i += 1) {
    stepNeurophageFixed(killWorld, NEUROPHAGE_CONFIG.fixedDt);
  }
  assert.ok(killWorld.player.feeding.engorgement < 0.05);
  assertAllFinite(killWorld);
});

test('procedural renderer avoids mechanical rings or tip orbs and stays within mobile draw call budget', () => {
  type ArcCall = { x: number; y: number; r: number; start: number; end: number };
  function createSpyCtx() {
    let saveCount = 0;
    let restoreCount = 0;
    let fillCalls = 0;
    let strokeCalls = 0;
    let fillRectCalls = 0;
    let usedShadowOrFilter = false;
    let currentArcs: ArcCall[] = [];
    const strokedFullCircles: ArcCall[] = [];
    const filledSmallCircles: ArcCall[] = [];

    let _shadowBlur = 0;
    let _filter = 'none';
    let tx = 0;
    let ty = 0;
    let sx = 1;
    let sy = 1;
    const transformStack: Array<{ tx: number; ty: number; sx: number; sy: number }> = [];

    const gradMock = { addColorStop() {} };
    const ctx = {
      fillStyle: '#000',
      strokeStyle: '#000',
      lineWidth: 1,
      lineCap: 'butt',
      globalAlpha: 1,
      font: '12px sans-serif',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      get shadowBlur() {
        return _shadowBlur;
      },
      set shadowBlur(v: number) {
        _shadowBlur = v;
        if (v > 0) usedShadowOrFilter = true;
      },
      get filter() {
        return _filter;
      },
      set filter(v: string) {
        _filter = v;
        if (v && v !== 'none') usedShadowOrFilter = true;
      },
      createRadialGradient: () => gradMock,
      save() {
        saveCount += 1;
        transformStack.push({ tx, ty, sx, sy });
      },
      restore() {
        restoreCount += 1;
        const prev = transformStack.pop();
        if (prev) {
          tx = prev.tx;
          ty = prev.ty;
          sx = prev.sx;
          sy = prev.sy;
        }
      },
      translate(dx: number, dy: number) {
        tx += dx * sx;
        ty += dy * sy;
      },
      scale(fx: number, fy: number) {
        sx *= fx;
        sy *= fy;
      },
      setTransform() {
        tx = 0;
        ty = 0;
        sx = 1;
        sy = 1;
      },
      beginPath() {
        currentArcs = [];
      },
      closePath() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      bezierCurveTo() {},
      roundRect() {},
      ellipse() {},
      arc(x: number, y: number, r: number, start: number, end: number) {
        const worldX = (tx + x * sx) / sx;
        const worldY = (ty + y * sy) / sy;
        currentArcs.push({ x: worldX, y: worldY, r, start, end });
      },
      clip() {},
      setLineDash() {},
      drawImage() {},
      fillText() {},
      fillRect() {
        fillRectCalls += 1;
      },
      fill() {
        fillCalls += 1;
        for (const a of currentArcs) {
          if (Math.abs(a.end - a.start) >= Math.PI * 1.9 && a.r <= 3.5) {
            filledSmallCircles.push(a);
          }
        }
      },
      stroke() {
        strokeCalls += 1;
        for (const a of currentArcs) {
          if (Math.abs(a.end - a.start) >= Math.PI * 1.9) {
            strokedFullCircles.push(a);
          }
        }
      },
    };

    return {
      ctx: ctx as unknown as CanvasRenderingContext2D,
      resetMetrics() {
        saveCount = 0;
        restoreCount = 0;
        fillCalls = 0;
        strokeCalls = 0;
        fillRectCalls = 0;
        usedShadowOrFilter = false;
        strokedFullCircles.length = 0;
        filledSmallCircles.length = 0;
      },
      getMetrics() {
        return {
          saveCount,
          restoreCount,
          totalDrawCalls: fillCalls + strokeCalls + fillRectCalls,
          usedShadowOrFilter,
          strokedFullCircles: [...strokedFullCircles],
          filledSmallCircles: [...filledSmallCircles],
        };
      },
    };
  }

  const cache = createRendererCache();
  const spy = createSpyCtx();

  const checkFrame = (world: NeurophageWorld) => {
    world.ripples = [];
    spy.resetMetrics();
    renderNeurophageWorld(spy.ctx, 360, 640, world, cache);
    const m = spy.getMetrics();
    assert.equal(m.saveCount, m.restoreCount);
    assert.equal(m.usedShadowOrFilter, false);
    assert.ok(m.totalDrawCalls < 160, `Expected < 160 draw calls, got ${m.totalDrawCalls}`);

    for (const org of [world.player, world.enemy]) {
      if (!org.alive) continue;
      for (const c of m.strokedFullCircles) {
        const distToOrg = Math.hypot(c.x - org.x, c.y - org.y);
        assert.ok(
          !(distToOrg < 8 && c.r >= 10),
          `Found mechanical circular ring around ${org.side} at r=${c.r}`
        );
      }
      for (const limb of org.limbs) {
        if (limb.state === 'severed') continue;
        for (const c of m.filledSmallCircles) {
          const distToTip = Math.hypot(c.x - limb.tipWorld.x, c.y - limb.tipWorld.y);
          assert.ok(distToTip > 4.5, `Found sphere arc near tentacle ${limb.id} tip`);
        }
      }
    }
  };

  // 1. Idle
  const world = createNeurophageWorld(1919);
  world.phase = 'playing';
  world.openingTimer = 0;
  checkFrame(world);

  // 2. Moving
  handleArenaTap(world, 280, 420);
  for (let i = 0; i < 20; i += 1) stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
  checkFrame(world);

  // 3. Attacking
  world.player.x = 180;
  world.player.y = 295;
  world.player.angle = -Math.PI * 0.5;
  world.enemy.x = 180;
  world.enemy.y = 225;
  handleArenaTap(world, world.enemy.x, world.enemy.y);
  for (let i = 0; i < 35; i += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
    if (world.player.attack.phase === 'active') break;
  }
  checkFrame(world);

  // 4. Poisoned
  applyVenomInjection(world.player);
  applyVenomInjection(world.enemy);
  stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
  checkFrame(world);

  // 5. Lethal feeding
  world.enemy.vitality = 0;
  world.enemy.alive = false;
  world.player.feeding.active = true;
  world.player.feeding.isLethal = true;
  world.player.feeding.intensity = 1;
  world.player.feeding.engorgement = 0.75;
  world.player.feeding.coilingLimbIds = [0, 1, 4, 5];
  stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
  checkFrame(world);
});

test('18. CORTEX Apex adapts tactically while maintaining identical physical constraints and rngState isolation', async () => {
  const { CortexV2 } = await import('../../core/cortex');

  const offWorld = createNeurophageWorld(0x42424242);
  offWorld.cortex.setEnabled(false);

  const apexCortex = new CortexV2(() => 0.37, 0.92);
  for (let i = 0; i < 25; i += 1) {
    apexCortex.observe('neurophage', 'mid_neutral', 'retreat', 'bait');
    apexCortex.observe('neurophage', 'close_alert', 'evade_left', 'retreat');
    apexCortex.feedback('neurophage', 'mid_neutral', 'close_in', 0.92);
  }
  const apexWorld = createNeurophageWorld(0x42424242, undefined, apexCortex);

  // Physics parity: bot and player share identical physical bounds
  assert.equal(apexWorld.player.mass, apexWorld.enemy.mass);
  assert.equal(apexWorld.player.momentOfInertia, apexWorld.enemy.momentOfInertia);
  assert.equal(apexWorld.player.bodyRadius, apexWorld.enemy.bodyRadius);
  assert.equal(apexWorld.player.limbs[0].maxReach, apexWorld.enemy.limbs[0].maxReach);
  assert.equal(apexWorld.player.limbs[0].basePullForce, apexWorld.enemy.limbs[0].basePullForce);

  // Cortex PRNG isolation: calling Cortex methods never mutates world.rngState
  const rngBefore = apexWorld.rngState;
  apexWorld.cortex.observe('neurophage', 'far_neutral', 'bait');
  assert.equal(apexWorld.rngState, rngBefore);

  const runMultiSeed = (enable: boolean): number => {
    let totalDamageDealt = 0;
    for (let s = 1; s <= 4; s += 1) {
      const c = new CortexV2(() => ((s * 37) % 100) / 100, 0.92);
      for (let i = 0; i < 25; i += 1) {
        c.observe('neurophage', 'mid_neutral', 'retreat', 'bait');
        c.observe('neurophage', 'close_alert', 'evade_left', 'retreat');
      }
      c.setEnabled(enable);
      const w = createNeurophageWorld(0x101010 * s, undefined, c);
      w.phase = 'playing';
      w.openingTimer = 0;

      for (let step = 0; step < 660; step += 1) {
        if (!w.player.alive || !w.enemy.alive) break;
        if (step % 15 === 0) {
          const d = Math.hypot(w.enemy.x - w.player.x, w.enemy.y - w.player.y);
          if (d < 95) {
            handleArenaTap(
              w,
              w.player.x + (w.player.x - w.enemy.x),
              w.player.y + (w.player.y - w.enemy.y)
            );
          } else {
            handleArenaTap(w, w.enemy.x, w.enemy.y);
          }
        }
        stepNeurophageFixed(w, NEUROPHAGE_CONFIG.fixedDt);
      }
      totalDamageDealt += w.player.maxVitality - w.player.vitality;
    }
    return totalDamageDealt / 4;
  };

  const offDamageDealt = runMultiSeed(false);
  const apexDamageDealt = runMultiSeed(true);

  assert.ok(
    apexDamageDealt >= offDamageDealt && apexDamageDealt > 0,
    `Expected CORTEX Apex to pressure patterned opponent (>= baseline): apex=${apexDamageDealt.toFixed(1)}, off=${offDamageDealt.toFixed(1)}`
  );
  assert.equal(apexWorld.bot.lastThreatLevel > 0.8, true);
});

test('19. White Labyrinth layout matches JSON source, preserves 180-deg symmetry, and guarantees 100% reachability', () => {
  const jsonPath = path.resolve(process.cwd(), 'src/games/10-neurophage/labyrinthLayout.json');
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as {
    arenaWidth: number;
    arenaHeight: number;
    wallMargin: number;
    walls: Array<{ x: number; y: number; w: number; h: number }>;
  };

  assert.equal(raw.arenaWidth, NEUROPHAGE_CONFIG.arenaWidth);
  assert.equal(raw.arenaHeight, NEUROPHAGE_CONFIG.arenaHeight);
  assert.equal(raw.wallMargin, NEUROPHAGE_CONFIG.wallMargin);
  assert.deepEqual(raw.walls, WHITE_LABYRINTH_WALLS);

  // Verify 180-degree rotational symmetry for duel fairness
  for (const r of WHITE_LABYRINTH_WALLS) {
    const mirX = raw.arenaWidth - r.x - r.w;
    const mirY = raw.arenaHeight - r.y - r.h;
    const match = WHITE_LABYRINTH_WALLS.some(
      (o) => o.x === mirX && o.y === mirY && o.w === r.w && o.h === r.h
    );
    assert.equal(match, true, `Missing symmetric mirror for wall (${r.x},${r.y},${r.w},${r.h})`);
  }

  const world = createNeurophageWorld(2020);
  assert.equal(world.layout, 'labyrinth');
  assert.equal(world.walls.length, WHITE_LABYRINTH_WALLS.length);
  assert.ok(distanceToNearestObstacle(world, world.player.x, world.player.y) >= world.player.bodyRadius * 3);
  assert.ok(distanceToNearestObstacle(world, world.enemy.x, world.enemy.y) >= world.enemy.bodyRadius * 3);
  assert.equal(
    hasLineOfSight(world, world.player.x, world.player.y, world.enemy.x, world.enemy.y),
    false,
    'Spawns must be separated by labyrinth architecture so players choose approach lanes'
  );

  // Verify every non-blocked nav cell is reachable from player spawn
  const field = ensureBfsField(world.nav, world.player.x, world.player.y, 'player');
  let freeCells = 0;
  let reachableCells = 0;
  for (let i = 0; i < world.nav.blocked.length; i += 1) {
    if (!world.nav.blocked[i]) {
      freeCells += 1;
      if (field[i] >= 0) reachableCells += 1;
    }
  }
  assert.ok(freeCells > 350);
  assert.equal(reachableCells, freeCells, 'All free labyrinth cells must be connected');
  assert.ok(field[nearestFreeCell(world.nav, world.enemy.x, world.enemy.y)] > 20);
});

test('20. White Labyrinth walls block movement, strikes & limbs through cover, project taps cleanly, and support full-maze pathing', () => {
  const world = createNeurophageWorld(2121);
  world.phase = 'playing';
  world.openingTimer = 0;

  // Tapping directly inside the central monolith projects to a free navigable point
  const tapInWall = handleArenaTap(world, 180, 320);
  assert.equal(tapInWall.kind, 'move');
  assert.equal(world.player.intent.kind, 'move');
  if (world.player.intent.kind === 'move') {
    assert.ok(
      distanceToNearestObstacle(world, world.player.intent.target.x, world.player.intent.target.y) >=
        world.player.bodyRadius * 0.7
    );
  }

  // Place player and enemy on opposite sides of the central barrier (116..244, 312..328):
  // Strikes must NOT trigger or land through the solid thick wall!
  world.player.x = 180;
  world.player.y = 350;
  world.player.angle = -Math.PI * 0.5;
  world.enemy.x = 180;
  world.enemy.y = 290;
  world.enemy.angle = Math.PI * 0.5;
  world.bot.decisionTimer = 999;
  world.bot.commitmentTimer = 999;

  assert.equal(hasLineOfSight(world, world.player.x, world.player.y, world.enemy.x, world.enemy.y), false);
  handleArenaTap(world, world.enemy.x, world.enemy.y);
  for (let i = 0; i < 18; i += 1) {
    stepNeurophageFixed(world, NEUROPHAGE_CONFIG.fixedDt);
  }
  assert.equal(world.player.hitsLanded, 0, 'Cannot hit through central labyrinth wall');

  // Full maze traversal from bottom chamber (180, 530) through intricate corridors to top chamber (180, 110)
  const navWorld = createNeurophageWorld(2222);
  navWorld.phase = 'playing';
  navWorld.openingTimer = 0;
  navWorld.enemy.x = 36;
  navWorld.enemy.y = 42;
  navWorld.bot.decisionTimer = 999;
  navWorld.bot.commitmentTimer = 999;

  handleArenaTap(navWorld, 180, 110);
  for (let i = 0; i < 360; i += 1) {
    stepNeurophageFixed(navWorld, NEUROPHAGE_CONFIG.fixedDt);
    // Organism center must never penetrate inside any labyrinth wall
    assert.ok(
      distanceToNearestObstacle(navWorld, navWorld.player.x, navWorld.player.y) >=
        navWorld.player.bodyRadius - 1.5
    );
    // Every limb tip, mid, and whip control point must remain on the near side of walls (never step over walls)
    for (const limb of navWorld.player.limbs) {
      if (limb.state === 'severed') continue;
      assert.equal(
        hasLineOfSight(navWorld, navWorld.player.x, navWorld.player.y, limb.tipWorld.x, limb.tipWorld.y, 0.25),
        true,
        `Limb ${limb.id} tip crossed a labyrinth wall at step ${i}`
      );
      assert.equal(
        hasLineOfSight(navWorld, navWorld.player.x, navWorld.player.y, limb.midWorld.x, limb.midWorld.y, 0.25),
        true,
        `Limb ${limb.id} mid crossed a labyrinth wall at step ${i}`
      );
      assert.equal(
        hasLineOfSight(navWorld, navWorld.player.x, navWorld.player.y, limb.whipWorld.x, limb.whipWorld.y, 0.25),
        true,
        `Limb ${limb.id} whip crossed a labyrinth wall at step ${i}`
      );
    }
  }
  assert.ok(
    distanceBetween(navWorld.player, { x: 180, y: 110 }) < 28,
    `Expected player to navigate around intricate labyrinth walls to (180, 110), ended at (${navWorld.player.x.toFixed(1)}, ${navWorld.player.y.toFixed(1)})`
  );
  assertAllFinite(navWorld);
});


