import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendCardKey,
  DENOMINATIONS,
  GOODS,
  makePaymentSchedule,
  makeTicket,
  masteryStars,
  money,
  newShift,
  parseCardCents,
  Register,
  restoreShift,
  SHIFT_LENGTH,
} from './register';

function scanOrder(till: Register) {
  for (const [index, line] of till.ticket.lines.entries()) {
    for (let n = till.state.scanned[index]; n < line.quantity; n++) {
      till.act({ kind: 'scan', product: line.product });
    }
  }
  if (till.ticket.paymentMethod === 'qris') {
    assert.equal(till.state.phase, 'served');
  } else {
    assert.equal(till.state.phase, 'pay');
  }
}

function enterCardAmount(till: Register, cents: number) {
  const formatted = (cents / 100).toFixed(2);
  for (const ch of formatted) {
    if (ch === '.' || (ch >= '0' && ch <= '9')) {
      till.act({
        kind: 'cardKey',
        key: ch as '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '.',
      });
    }
  }
}

function settlePayment(till: Register) {
  if (till.ticket.paymentMethod === 'qris') {
    assert.equal(till.state.phase, 'served');
    return;
  }
  if (till.ticket.paymentMethod === 'cash') {
    let due = till.ticket.tender - till.ticket.total;
    for (const value of [...DENOMINATIONS].reverse()) {
      while (due >= value) {
        till.act({ kind: 'cash', value });
        due -= value;
      }
    }
    assert.equal(due, 0);
    till.act({ kind: 'submit' });
    assert.equal(till.state.phase, 'served');
    return;
  }
  enterCardAmount(till, till.ticket.total);
  till.act({ kind: 'submit' });
  assert.equal(till.state.phase, 'served');
}

test('all 12 goods have unique fixed prices payable in quarters across every shift', () => {
  assert.equal(GOODS.length, 12);
  const priceValues = GOODS.map((g) => g.price);
  assert.equal(new Set(priceValues).size, 12);
  for (const item of GOODS) {
    assert.ok(item.price >= 125 && item.price <= 500);
    assert.equal(item.price % 25, 0);
  }

  for (const seed of [0, 42, 987654]) {
    const till = new Register(newShift(seed));
    for (let customer = 1; customer <= SHIFT_LENGTH; customer++) {
      const restored = new Register(till.serialize());
      const expected = restored.ticket.lines.reduce(
        (sum, line) => sum + GOODS[line.product].price * line.quantity,
        0
      );
      assert.equal(till.ticket.total, expected);
      assert.equal(restored.ticket.total, expected);
      scanOrder(till);
      settlePayment(till);
      till.act({ kind: 'next' });
    }
    assert.equal(till.state.phase, 'finished');
    assert.equal(till.state.served, SHIFT_LENGTH);
    assert.equal(till.state.bestStreak, SHIFT_LENGTH);
    assert.equal(masteryStars(till.state), 3);
  }
});

test('every shift contains all three payment methods and scales order count up to peak rush', () => {
  for (let seed = 0; seed < 50; seed++) {
    const schedule = makePaymentSchedule(seed);
    assert.equal(schedule.length, SHIFT_LENGTH);
    assert.notEqual(schedule[0], 'qris');
    assert.equal(schedule.filter((m) => m === 'cash').length, 3);
    assert.equal(schedule.filter((m) => m === 'card').length, 3);
    assert.equal(schedule.filter((m) => m === 'qris').length, 2);

    const early = makeTicket(seed, 1);
    const mid = makeTicket(seed, 4);
    const peak = makeTicket(seed, 8);
    assert.equal(early.lines.length, 2);
    assert.equal(mid.lines.length, 3);
    assert.equal(peak.lines.length, 4);
    assert.ok(peak.limitMs < early.limitMs);
  }
});

test('USD orders use distinct products and valid change denominations for cash tickets', () => {
  assert.equal(money(25), '$0.25');
  assert.equal(money(500), '$5.00');
  for (let seed = 0; seed < 150; seed++) {
    for (let customer = 1; customer <= SHIFT_LENGTH; customer++) {
      const ticket = makeTicket(seed, customer);
      assert.equal(
        ticket.total,
        ticket.lines.reduce((sum, line) => sum + GOODS[line.product].price * line.quantity, 0)
      );
      assert.equal(new Set(ticket.lines.map((l) => l.product)).size, ticket.lines.length);
      assert.ok(ticket.tender >= ticket.total);
      if (ticket.paymentMethod === 'cash') {
        assert.equal((ticket.tender - ticket.total) % DENOMINATIONS[0], 0);
        assert.ok(ticket.tender - ticket.total <= 5000);
      } else {
        assert.equal(ticket.tender, ticket.total);
      }
    }
  }
});

test('EDC card input parses decimal and whole dollars cleanly without floating point drift', () => {
  assert.equal(parseCardCents(''), null);
  assert.equal(parseCardCents('4'), 400);
  assert.equal(parseCardCents('4.'), 400);
  assert.equal(parseCardCents('4.5'), 450);
  assert.equal(parseCardCents('2.75'), 275);
  assert.equal(parseCardCents('12.25'), 1225);

  let s = '';
  s = appendCardKey(s, '.');
  assert.equal(s, '0.');
  s = appendCardKey(s, '7');
  s = appendCardKey(s, '5');
  s = appendCardKey(s, '9');
  assert.equal(s, '0.75');
  s = appendCardKey(s, 'back');
  assert.equal(s, '0.7');
});

test('mistakes break precision streak and penalize timer across cash and card payments', () => {
  const seed = Array.from({ length: 100 }, (_, n) => n).find((n) => {
    const t = makeTicket(n, 1);
    return t.paymentMethod === 'cash' && t.tender > t.total;
  });
  assert.notEqual(seed, undefined);
  const till = new Register(newShift(seed));
  const initial = till.state.remainingMs;
  const item = till.ticket.lines[0].product;
  till.act({ kind: 'scan', product: item });
  till.act({ kind: 'scan', product: item });
  assert.equal(till.state.feedback, 'item');
  assert.equal(till.state.hadMistake, true);
  assert.equal(till.state.remainingMs, initial - 2500);
  scanOrder(till);
  till.act({ kind: 'submit' });
  assert.equal(till.state.feedback, 'change');
  assert.equal(till.state.remainingMs, initial - 6000);
  settlePayment(till);
  assert.equal(till.state.streak, 0);
  assert.equal(till.state.served, 1);
});

test('card payment requires matching total on EDC keypad and builds streak on clean clear', () => {
  const seed = Array.from({ length: 100 }, (_, n) => n).find(
    (n) => makeTicket(n, 1).paymentMethod === 'card'
  );
  assert.notEqual(seed, undefined);
  const till = new Register(newShift(seed));
  scanOrder(till);
  enterCardAmount(till, till.ticket.total);
  const restored = new Register(till.serialize());
  assert.deepEqual(restored.state, till.state);
  restored.act({ kind: 'submit' });
  assert.equal(restored.state.phase, 'served');
  assert.equal(restored.state.streak, 1);
  assert.equal(restored.state.bestStreak, 1);
  assert.ok(restored.state.lastPoints > 0);
});

test('QRIS passes automatically straight to served after scanning last item', () => {
  const till = new Register(newShift(7));
  while (till.ticket.paymentMethod !== 'qris') {
    scanOrder(till);
    settlePayment(till);
    till.act({ kind: 'next' });
  }
  const streakBefore = till.state.streak;
  scanOrder(till);
  assert.equal(till.state.phase, 'served');
  assert.equal(till.state.streak, streakBefore + 1);
});

test('masteryStars reflects easy completion versus hard flawless mastery', () => {
  assert.equal(masteryStars({ served: 3, bestStreak: 2, score: 900 }), 0);
  assert.equal(masteryStars({ served: 5, bestStreak: 2, score: 1500 }), 1);
  assert.equal(masteryStars({ served: 7, bestStreak: 4, score: 2400 }), 2);
  assert.equal(masteryStars({ served: 8, bestStreak: 7, score: 5200 }), 3);
});

test('expired customers break streak and invalid or legacy saves are rejected', () => {
  const till = new Register(newShift(100));
  for (let i = 1; i <= SHIFT_LENGTH; i++) {
    if (i % 2 === 1 && till.ticket.paymentMethod !== 'qris') {
      scanOrder(till);
      till.tick(till.state.remainingMs);
      assert.equal(till.state.phase, 'missed');
      assert.equal(till.state.streak, 0);
    } else if (i % 2 === 1) {
      till.act({ kind: 'scan', product: till.ticket.lines[0].product });
      till.tick(till.state.remainingMs);
      assert.equal(till.state.phase, 'missed');
    } else {
      scanOrder(till);
      settlePayment(till);
    }
    till.act({ kind: 'next' });
  }
  assert.equal(till.getStatus().state, 'gameover');
  assert.equal(till.state.served, 4);
  assert.equal(restoreShift({ ...till.serialize(), version: 2 }), null);
  assert.equal(restoreShift({ ...till.serialize(), scanned: [999] }), null);
  assert.equal(restoreShift({ ...till.serialize(), remainingMs: Infinity }), null);
  till.reset();
  assert.equal(till.state.phase, 'ready');
  assert.equal(till.state.score, 0);
  assert.equal(till.state.streak, 0);
});
