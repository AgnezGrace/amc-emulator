import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FELINE_ANATOMY,
  LIMB_ORDER,
  buildFelineBodySilhouette,
  buildFelineEarGeometry,
  createAmcFelineEngine,
  createDefaultFelineBodyPlan,
  smoothClosedChaikin,
  stepAmcFelineEngine,
} from './amcFelineEngine';

test('Chaikin corner-cutting produces smooth closed procedural cat silhouette', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const smoothed = smoothClosedChaikin(square, 2);
  assert.equal(smoothed.length, 16);
  for (const pt of smoothed) {
    assert.ok(pt.x >= 0 && pt.x <= 10);
    assert.ok(pt.y >= 0 && pt.y <= 10);
  }

  const engine = createAmcFelineEngine(120, 300, 1);
  const plan = createDefaultFelineBodyPlan();
  const hull = buildFelineBodySilhouette(engine.spineChain, 1, plan, 1.5, 0.2);
  assert.ok(hull.length >= 24);
  for (const pt of hull) {
    assert.ok(Number.isFinite(pt.x) && Number.isFinite(pt.y));
  }
});

test('Quadratic ear geometry generates continuous boundary and interior pinna folds', () => {
  const ear = buildFelineEarGeometry(
    { x: -5, y: -3 },
    { x: -7, y: -12 },
    { x: 0, y: -5 },
    0.25
  );
  assert.ok(ear.boundary.length >= 12);
  assert.equal(ear.interiorStrokes.length, 3);
  assert.ok(ear.apex.y < -9);
});

test('AMC Feline Engine drives articulated 7-node spine chain, landing compression spring, and surface sampling', () => {
  const engine = createAmcFelineEngine(160, 260, 1);
  const dt = 1 / 60;

  let pose = stepAmcFelineEngine(engine, dt, {
    x: 162,
    y: 268,
    vx: 60,
    vy: 210,
    facing: 1,
    grounded: false,
    sneaking: false,
    crouching: false,
    startled: false,
    carriedWeight: 2,
  });
  assert.equal(pose.spineChain.length, 7);
  assert.equal(pose.tail.length, FELINE_ANATOMY.tailSegmentCount + 1);
  assert.equal(pose.limbs.rh.state, 'air');

  pose = stepAmcFelineEngine(engine, dt, {
    x: 164,
    y: 300,
    vx: 60,
    vy: 180,
    facing: 1,
    grounded: true,
    sneaking: false,
    crouching: false,
    startled: false,
    carriedWeight: 2,
    sampleGroundY: (wx, ry) => (wx > 170 ? ry - 2.5 : ry),
  });

  let peakCompression = pose.landingCompression;
  for (let i = 0; i < 12; i += 1) {
    pose = stepAmcFelineEngine(engine, dt, {
      x: 164 + (i + 1) * 1.4,
      y: 300,
      vx: 84,
      vy: 0,
      facing: 1,
      grounded: true,
      sneaking: false,
      crouching: false,
      startled: false,
      carriedWeight: 2,
      sampleGroundY: (wx, ry) => (wx > 170 ? ry - 2.5 : ry),
    });
    peakCompression = Math.max(peakCompression, pose.landingCompression);
  }

  assert.ok(peakCompression > 0.4, `expected spring landing compression, got ${peakCompression}`);
  assert.ok(pose.limbs.rf.pawWorld.y < 299.2, 'expected front paw to adapt to raised ground sample');
});

test('Feline lunge-jump keeps head locked to neck, lunges front-first, reaches forepaws on descent, and never tears limbs', () => {
  const engine = createAmcFelineEngine(180, 300, 1);
  const dt = 1 / 60;
  let x = 180;
  let y = 300;
  let vx = 165;
  let vy = -512;
  const gravity = 1180;

  let peakTakeoffPitch = 0;
  let minDescentPitch = 0;
  let observedTakeoffLunge = false;
  let observedDescentForeReach = false;

  for (let frame = 0; frame < 52; frame += 1) {
    vy = Math.min(620, vy + gravity * dt);
    x += vx * dt;
    y += vy * dt;

    const pose = stepAmcFelineEngine(engine, dt, {
      x,
      y,
      vx,
      vy,
      facing: 1,
      grounded: false,
      sneaking: false,
      crouching: false,
      startled: false,
      carriedWeight: 0,
    });

    const neckDist = Math.hypot(pose.head.x - pose.neckBase.x, pose.head.y - pose.neckBase.y);
    assert.ok(
      neckDist <= FELINE_ANATOMY.neckLen + 0.05,
      `head detached during flight on frame ${frame}: neckDist=${neckDist}`
    );

    const headLagY = Math.abs(pose.head.y - pose.shoulders.y);
    assert.ok(
      headLagY < 14,
      `head lagged behind shoulders on frame ${frame}: deltaY=${headLagY}`
    );

    for (const id of LIMB_ORDER) {
      const limb = pose.limbs[id];
      const upperLen = Math.hypot(
        limb.midJointWorld.x - limb.socketWorld.x,
        limb.midJointWorld.y - limb.socketWorld.y
      );
      const lowerLen = Math.hypot(
        limb.distalJointWorld.x - limb.midJointWorld.x,
        limb.distalJointWorld.y - limb.midJointWorld.y
      );
      assert.ok(
        Math.abs(upperLen - limb.upperLen) < 0.05,
        `upper limb ${id} stretched on frame ${frame}: ${upperLen} vs ${limb.upperLen}`
      );
      assert.ok(
        Math.abs(lowerLen - limb.lowerLen) < 0.05,
        `lower limb ${id} stretched on frame ${frame}: ${lowerLen} vs ${limb.lowerLen}`
      );
      const socketToPaw = Math.hypot(
        limb.pawWorld.x - limb.socketWorld.x,
        limb.pawWorld.y - limb.socketWorld.y
      );
      assert.ok(
        socketToPaw <= limb.upperLen + limb.lowerLen + limb.pawLen,
        `limb ${id} hyper-extended on frame ${frame}: ${socketToPaw}`
      );
    }

    if (vy < -220) {
      peakTakeoffPitch = Math.max(peakTakeoffPitch, pose.lungePitch);
      const foreForward = pose.limbs.rf.pawWorld.x - pose.limbs.rf.socketWorld.x;
      const hindBackward = pose.limbs.rh.pawWorld.x - pose.limbs.rh.socketWorld.x;
      if (foreForward > 4 && hindBackward < -4) {
        observedTakeoffLunge = true;
      }
    }

    if (vy > 220) {
      minDescentPitch = Math.min(minDescentPitch, pose.lungePitch);
      if (pose.limbs.rf.pawWorld.y > pose.limbs.rh.pawWorld.y + 2) {
        observedDescentForeReach = true;
      }
    }
  }

  assert.ok(peakTakeoffPitch > 0.18, `expected nose-up lunge pitch on takeoff, got ${peakTakeoffPitch}`);
  assert.ok(observedTakeoffLunge, 'expected forelimbs forward and hindlimbs driving back on takeoff');
  assert.ok(minDescentPitch < -0.05, `expected nose-down pitch on descent, got ${minDescentPitch}`);
  assert.ok(observedDescentForeReach, 'expected forepaws reaching lower than hindpaws on descent');
});

test('Feline gait transitions smoothly from 4-beat walk to diagonal trot at run speed and back when sneaking', () => {
  const engine = createAmcFelineEngine(100, 300, 1);
  const dt = 1 / 60;
  let x = 100;

  let pose = engine.pose;
  for (let i = 0; i < 45; i += 1) {
    x += 70 * dt;
    pose = stepAmcFelineEngine(engine, dt, {
      x,
      y: 300,
      vx: 70,
      vy: 0,
      facing: 1,
      grounded: true,
      sneaking: false,
      crouching: false,
      startled: false,
      carriedWeight: 0,
    });
  }
  assert.ok(pose.trotBlend < 0.05, `expected walk gait at 70 px/s, got trotBlend=${pose.trotBlend}`);

  for (let i = 0; i < 90; i += 1) {
    x += 146 * dt;
    pose = stepAmcFelineEngine(engine, dt, {
      x,
      y: 300,
      vx: 146,
      vy: 0,
      facing: 1,
      grounded: true,
      sneaking: false,
      crouching: false,
      startled: false,
      carriedWeight: 0,
    });
  }
  assert.ok(pose.trotBlend > 0.85, `expected trot gait at 146 px/s, got trotBlend=${pose.trotBlend}`);
  assert.ok(
    Math.abs(pose.limbs.rf.phaseOffset - pose.limbs.lh.phaseOffset) < 0.05,
    'expected diagonal pair RF/LH to synchronize during trot'
  );
  assert.ok(pose.stanceRatio < 0.55, `expected shorter stance ratio during trot, got ${pose.stanceRatio}`);

  for (let i = 0; i < 60; i += 1) {
    x += 67 * dt;
    pose = stepAmcFelineEngine(engine, dt, {
      x,
      y: 300,
      vx: 67,
      vy: 0,
      facing: 1,
      grounded: true,
      sneaking: true,
      crouching: false,
      startled: false,
      carriedWeight: 0,
    });
  }
  assert.ok(pose.trotBlend < 0.1, `expected return to walk gait when sneaking, got trotBlend=${pose.trotBlend}`);
});

