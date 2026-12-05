import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_STANCE_RATIO,
  FELINE_ANATOMY,
  GAIT_PHASE_OFFSETS,
  LIMB_ORDER,
  createFelineLocomotion,
  solveTwoBoneIK,
  stepFelineLocomotion,
  type FelineKinematicInput,
  type LimbId,
} from './felineLocomotion';

function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

test('Feline gait uses 4-beat lateral-sequence offsets and 68% stance ratio', () => {
  assert.equal(GAIT_PHASE_OFFSETS.rh, 0.0);
  assert.equal(GAIT_PHASE_OFFSETS.rf, 0.25);
  assert.equal(GAIT_PHASE_OFFSETS.lh, 0.5);
  assert.equal(GAIT_PHASE_OFFSETS.lf, 0.75);
  assert.equal(DEFAULT_STANCE_RATIO, 0.68);

  const loco = createFelineLocomotion(100, 300, 1);
  let x = 100;
  const vx = 78;
  const dt = 1 / 60;
  const firstSwingOrder: LimbId[] = [];
  const prevStates: Record<LimbId, string> = { rh: 'stance', rf: 'stance', lh: 'stance', lf: 'stance' };

  for (let i = 0; i < 60; i += 1) {
    x += vx * dt;
    const pose = stepFelineLocomotion(loco, dt, {
      x,
      y: 300,
      vx,
      vy: 0,
      facing: 1,
      grounded: true,
      sneaking: false,
      crouching: false,
      startled: false,
      carriedWeight: 0,
    });
    for (const id of LIMB_ORDER) {
      if (pose.limbs[id].state === 'swing' && prevStates[id] !== 'swing' && !firstSwingOrder.includes(id)) {
        firstSwingOrder.push(id);
      }
      prevStates[id] = pose.limbs[id].state;
    }
  }

  assert.equal(firstSwingOrder.length, 4);
  const rhIdx = firstSwingOrder.indexOf('rh');
  const rotated = [
    firstSwingOrder[rhIdx],
    firstSwingOrder[(rhIdx + 1) % 4],
    firstSwingOrder[(rhIdx + 2) % 4],
    firstSwingOrder[(rhIdx + 3) % 4],
  ];
  assert.deepEqual(rotated, ['rh', 'rf', 'lh', 'lf']);
});

test('Planted paws stay stationary in world space during stance and lift cleanly during swing', () => {
  const loco = createFelineLocomotion(100, 300, 1);
  let x = 100;
  const vx = 90;
  const dt = 1 / 60;

  let trackedLimb: LimbId | null = null;
  let lockedPawX = 0;
  let stanceFramesChecked = 0;
  let sawLiftAboveGround = false;

  for (let i = 0; i < 90; i += 1) {
    x += vx * dt;
    const pose = stepFelineLocomotion(loco, dt, {
      x,
      y: 300,
      vx,
      vy: 0,
      facing: 1,
      grounded: true,
      sneaking: false,
      crouching: false,
      startled: false,
      carriedWeight: 0,
    });

    if (i > 12) {
      for (const id of LIMB_ORDER) {
        if (pose.limbs[id].state === 'swing' && pose.limbs[id].pawWorld.y < 297.5) {
          sawLiftAboveGround = true;
        }
      }

      if (!trackedLimb && pose.limbs.rh.state === 'stance' && pose.limbs.rh.stanceProgress < 0.25) {
        trackedLimb = 'rh';
        lockedPawX = pose.limbs.rh.pawWorld.x;
      } else if (trackedLimb && pose.limbs[trackedLimb].state === 'stance' && stanceFramesChecked < 8) {
        const drift = Math.abs(pose.limbs[trackedLimb].pawWorld.x - lockedPawX);
        assert.ok(drift < 0.05, `expected planted paw stationary, got drift ${drift}`);
        stanceFramesChecked += 1;
      }
    }
  }

  assert.ok(stanceFramesChecked >= 6);
  assert.equal(sawLiftAboveGround, true);
});

test('Analytic IK preserves exact segment lengths and distinct fore/hind bend directions', () => {
  const ikCheck = solveTwoBoneIK({ x: 0, y: 0 }, { x: 4, y: 12 }, 9, 9, 1);
  assert.ok(Math.abs(dist({ x: 0, y: 0 }, ikCheck.joint) - 9) < 1e-5);
  assert.ok(Math.abs(dist(ikCheck.joint, ikCheck.end) - 9) < 1e-5);

  for (const facing of [1, -1] as const) {
    const loco = createFelineLocomotion(200, 300, facing);
    let x = 200;
    const vx = 84 * facing;
    const dt = 1 / 60;

    for (let i = 0; i < 45; i += 1) {
      x += vx * dt;
      const pose = stepFelineLocomotion(loco, dt, {
        x,
        y: 300,
        vx,
        vy: 0,
        facing,
        grounded: true,
        sneaking: i > 25,
        crouching: false,
        startled: false,
        carriedWeight: 0,
      });

      for (const id of LIMB_ORDER) {
        const limb = pose.limbs[id];
        assert.ok(Math.abs(dist(limb.socketWorld, limb.midJointWorld) - limb.upperLen) < 1e-3);
        assert.ok(Math.abs(dist(limb.midJointWorld, limb.distalJointWorld) - limb.lowerLen) < 1e-3);
        assert.ok(Math.abs(dist(limb.distalJointWorld, limb.pawWorld) - limb.pawLen) < 1e-3);
      }

      if (i === 10) {
        const fore = pose.limbs.rf;
        const foreLineMidX = (fore.socketWorld.x + fore.distalJointWorld.x) * 0.5;
        assert.ok((fore.midJointWorld.x - foreLineMidX) * facing < 0);

        const hind = pose.limbs.rh;
        const hindLineMidX = (hind.socketWorld.x + hind.distalJointWorld.x) * 0.5;
        assert.ok((hind.midJointWorld.x - hindLineMidX) * facing > 0);
      }
    }
  }
});

test('Gait phase synchronizes with velocity, never resets on reversal, and stabilizes head with delayed tail', () => {
  const loco = createFelineLocomotion(150, 300, 1);
  let x = 150;
  const dt = 1 / 60;
  let minHeadY = Infinity;
  let maxHeadY = -Infinity;
  let minShoulderY = Infinity;
  let maxShoulderY = -Infinity;

  for (let i = 0; i < 30; i += 1) {
    x += 120 * dt;
    const pose = stepFelineLocomotion(loco, dt, {
      x,
      y: 300,
      vx: 120,
      vy: 0,
      facing: 1,
      grounded: true,
      sneaking: false,
      crouching: false,
      startled: false,
      carriedWeight: 0,
    });
    if (i > 6) {
      minHeadY = Math.min(minHeadY, pose.head.y);
      maxHeadY = Math.max(maxHeadY, pose.head.y);
      minShoulderY = Math.min(minShoulderY, pose.shoulders.y);
      maxShoulderY = Math.max(maxShoulderY, pose.shoulders.y);
    }
  }

  const phaseBeforeReverse = loco.masterPhase;
  assert.ok(phaseBeforeReverse > 0.1);

  x -= 120 * dt;
  const reverseInput: FelineKinematicInput = {
    x,
    y: 300,
    vx: -120,
    vy: 0,
    facing: -1,
    grounded: true,
    sneaking: false,
    crouching: false,
    startled: false,
    carriedWeight: 0,
  };
  const reversedPose = stepFelineLocomotion(loco, dt, reverseInput);
  assert.ok(reversedPose.masterPhase >= phaseBeforeReverse || phaseBeforeReverse > 0.9);
  assert.ok(maxHeadY - minHeadY < maxShoulderY - minShoulderY);

  for (let t = 1; t < reversedPose.tail.length; t += 1) {
    assert.ok(
      Math.abs(dist(reversedPose.tail[t - 1], reversedPose.tail[t]) - FELINE_ANATOMY.tailSegmentLen) < 1e-3
    );
  }
});
