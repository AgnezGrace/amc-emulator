import test from 'node:test';
import assert from 'node:assert/strict';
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
import { stepOrganismLocomotion } from './locomotion';
import { computeLimbBalance, countFunctionalLimbs } from './morphology';
import {
  acceptsNeurophageSave,
  deserializeNeurophageStats,
  serializeNeurophageStats,
} from './save';
import { applyVenomInjection, stepVenom } from './venom';
import neurophageGame from './index';
import type { NeurophageWorld, OrganismState } from './types';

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
  const startX = world.player.x;
  const startY = world.player.y;

  const firstTarget = { x: 280, y: 420 };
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

  const secondTarget = { x: 95, y: 460 };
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
  const closeWorld = createNeurophageWorld(202);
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

  const farWorld = createNeurophageWorld(202);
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
  const world = createNeurophageWorld(303);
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
  const world = createNeurophageWorld(404);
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
  const intactWorld = createNeurophageWorld(505);
  intactWorld.phase = 'playing';
  intactWorld.enemy.alive = false;
  intactWorld.player.x = 180;
  intactWorld.player.y = 480;
  intactWorld.player.angle = -Math.PI * 0.5;
  setMoveIntent(intactWorld.player, { x: 180, y: 120 });

  const damagedWorld = createNeurophageWorld(505);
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

  const limblessWorld = createNeurophageWorld(505);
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


