import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CLUSTER_OFFSET,
  MAX_CONTROL_SCALE,
  MAX_DECK_HEIGHT_PERCENT,
  MIN_CONTROL_SCALE,
  MIN_DECK_HEIGHT_PERCENT,
  adjustClusterScale,
  adjustLayoutScale,
  clampClusterDeltaToDeck,
  clampLayout,
  createDefaultLayout,
  detectLayoutCollisions,
  getEffectiveClusterScale,
  nudgeClusterOffset,
  setDeckHeightPercent,
} from './layoutEngine';

test('clampLayout enforces safe scale, deck height, and cluster bounds', () => {
  const clamped = clampLayout({
    scale: 4.5,
    mirrored: true,
    leftCluster: { x: 999, y: -500 },
    rightCluster: { x: -300, y: 260 },
    metaCluster: { x: 85, y: -60 },
    auxCluster: { x: 400, y: 40 },
    clusterScales: { rightCluster: 2.5, leftCluster: 0.2 },
    deckHeightPercent: 95,
  });

  assert.equal(clamped.scale, MAX_CONTROL_SCALE);
  assert.equal(clamped.mirrored, true);
  assert.deepEqual(clamped.leftCluster, { x: MAX_CLUSTER_OFFSET, y: -MAX_CLUSTER_OFFSET });
  assert.deepEqual(clamped.rightCluster, { x: -MAX_CLUSTER_OFFSET, y: MAX_CLUSTER_OFFSET });
  assert.deepEqual(clamped.metaCluster, { x: 85, y: -60 });
  assert.deepEqual(clamped.auxCluster, { x: MAX_CLUSTER_OFFSET, y: 40 });
  assert.equal(clamped.clusterScales?.rightCluster, MAX_CONTROL_SCALE);
  assert.equal(clamped.clusterScales?.leftCluster, MIN_CONTROL_SCALE);
  assert.equal(clamped.deckHeightPercent, MAX_DECK_HEIGHT_PERCENT);
});

test('adjustLayoutScale and adjustClusterScale scale modules independently and clamp safely', () => {
  const base = createDefaultLayout();
  const shrunk = adjustLayoutScale(base, -1.5);
  assert.equal(shrunk.scale, MIN_CONTROL_SCALE);

  const custom = adjustClusterScale(base, 'rightCluster', 0.25);
  assert.equal(getEffectiveClusterScale(custom, 'rightCluster'), 1.25);
  assert.equal(getEffectiveClusterScale(custom, 'leftCluster'), 1);

  const deckLow = setDeckHeightPercent(base, 5);
  assert.equal(deckLow.deckHeightPercent, MIN_DECK_HEIGHT_PERCENT);
});

test('nudgeClusterOffset accumulates free offsets and clamps at ceiling', () => {
  const base = createDefaultLayout();
  const moved = nudgeClusterOffset(base, 'leftCluster', 110, -75);
  assert.deepEqual(moved.leftCluster, { x: 110, y: -75 });
  const capped = nudgeClusterOffset(moved, 'leftCluster', 250, -250);
  assert.deepEqual(capped.leftCluster, { x: MAX_CLUSTER_OFFSET, y: -MAX_CLUSTER_OFFSET });
});

test('clampClusterDeltaToDeck allows free movement inside deck and stops at inner margin', () => {
  const deck = { left: 0, right: 340, top: 500, bottom: 760 };
  const element = { left: 20, right: 140, top: 560, bottom: 680 };

  const freeMove = clampClusterDeltaToDeck(deck, element, 120, -40, 6);
  assert.deepEqual(freeMove, { x: 120, y: -40 });

  const clampedOverflow = clampClusterDeltaToDeck(deck, element, 300, 150, 6);
  assert.deepEqual(clampedOverflow, { x: 194, y: 74 });

  const clampedNegative = clampClusterDeltaToDeck(deck, element, -100, -100, 6);
  assert.deepEqual(clampedNegative, { x: -14, y: -54 });
});

test('detectLayoutCollisions flags overlapping modules, obstacle hits, and deck overflow', () => {
  const deck = { left: 0, right: 340, top: 500, bottom: 760 };
  const clean = detectLayoutCollisions(
    {
      leftCluster: { left: 16, right: 140, top: 560, bottom: 680 },
      rightCluster: { left: 210, right: 274, top: 560, bottom: 624 },
    },
    [{ left: 290, right: 330, top: 510, bottom: 550 }],
    deck
  );
  assert.deepEqual(clean, []);

  const overlapping = detectLayoutCollisions(
    {
      leftCluster: { left: 100, right: 220, top: 560, bottom: 680 },
      rightCluster: { left: 190, right: 260, top: 580, bottom: 644 },
    },
    [],
    deck
  );
  assert.deepEqual(overlapping.sort(), ['leftCluster', 'rightCluster']);

  const obstacleHit = detectLayoutCollisions(
    {
      rightCluster: { left: 270, right: 330, top: 520, bottom: 580 },
    },
    [{ left: 290, right: 330, top: 510, bottom: 550 }],
    deck
  );
  assert.deepEqual(obstacleHit, ['rightCluster']);

  const outOfDeck = detectLayoutCollisions(
    {
      metaCluster: { left: 120, right: 220, top: 730, bottom: 780 },
    },
    [],
    deck
  );
  assert.deepEqual(outOfDeck, ['metaCluster']);
});
