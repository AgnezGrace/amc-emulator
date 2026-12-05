import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmptyButtonRecord } from '../../types/amc';
import { createAmcFelineEngine, createDefaultFelineBodyPlan, stepAmcFelineEngine } from './amcFelineEngine';
import { createCatBurglarWorld, serializeCatBurglar } from './engine';
import { FELINE_COATS, pickFelineCoat } from './felineCoats';
import catBurglar from './index';

test('each quarter of the random range selects one coat with the same moving silhouette', t => {
  let roll = 0;
  t.mock.method(Math, 'random', () => roll);
  const coats = [FELINE_COATS.orange, FELINE_COATS.gray, FELINE_COATS.white, FELINE_COATS.black];
  const poses = coats.map((coat, i) => {
    for (roll of [i / 4, (i + 1) / 4 - Number.EPSILON]) {
      assert.equal(pickFelineCoat(), coat);
    }
    const engine = createAmcFelineEngine(100, 300, 1, undefined, createDefaultFelineBodyPlan(coat));
    const { bodyPlan, ...pose } = stepAmcFelineEngine(engine, 1 / 60, {
      x: 102, y: 300, vx: 120, vy: 0, facing: 1, grounded: true,
      sneaking: false, crouching: false, startled: false, carriedWeight: 0,
    });
    assert.equal(bodyPlan.coat, coat);
    return pose;
  });
  for (const pose of poses.slice(1)) assert.deepEqual(pose, poses[0]);
});

test('a restored session rolls once, keeps its coat across nights, and rolls again on reset', t => {
  const roll = t.mock.method(Math, 'random', () => 0.9);
  const world = createCatBurglarWorld(1);
  for (const food of world.foods.slice(0, world.quota)) food.status = 'carried';
  world.cat.x = world.hideout.x + world.hideout.w / 2;
  world.cat.y = world.floorY;
  const save = serializeCatBurglar(world);
  const engine = catBurglar.createEngine({ playerCount: 1, savedState: save });
  assert.equal(roll.mock.callCount(), 1);
  assert.ok(engine.deserialize(save));
  const input = { held: createEmptyButtonRecord(), justPressed: createEmptyButtonRecord() };
  for (let i = 0; i < 120; i++) engine.update(1 / 60, input);
  assert.equal(engine.serialize().night, 2);
  assert.ok(catBurglar.acceptsSave(engine.serialize()));
  assert.equal(roll.mock.callCount(), 1);
  engine.reset();
  assert.equal(roll.mock.callCount(), 2);
});

test('getting caught keeps the coat until a game-over retry actually starts a new run', t => {
  const roll = t.mock.method(Math, 'random', () => 0.5);
  const { door } = createCatBurglarWorld(1);
  // A noisy landing in the doorway puts the cat in the homeowner's flashlight.
  const exposed = { night: 1, score: 500, noise: 95, catX: door.x, catY: door.y + 8 };
  const engine = catBurglar.createEngine({ playerCount: 1, savedState: { ...exposed, lives: 2 } });
  const input = { held: createEmptyButtonRecord(), justPressed: createEmptyButtonRecord() };

  for (let i = 0; i < 150; i++) engine.update(1 / 60, input);
  assert.equal(engine.serialize().lives, 1);
  assert.equal(roll.mock.callCount(), 1);
  assert.ok(engine.deserialize({ ...exposed, lives: 1 }));
  for (let i = 0; i < 150; i++) engine.update(1 / 60, input);
  assert.equal(engine.getStatus().state, 'gameover');
  assert.equal(roll.mock.callCount(), 1);

  input.justPressed.a = true;
  engine.update(1 / 60, input);
  assert.equal(engine.getStatus().state, 'playing');
  assert.equal(roll.mock.callCount(), 2);
});
