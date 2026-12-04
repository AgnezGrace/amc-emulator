import test from 'node:test';
import assert from 'node:assert/strict';
import { DENOMINATIONS, GOODS, makeTicket, money, newShift, Register, restoreShift, SHIFT_LENGTH } from './register';

function scanOrder(till: Register) {
  for (const [index, line] of till.ticket.lines.entries()) {
    for (let n = till.state.scanned[index]; n < line.quantity; n++) till.act({ kind: 'scan', product: line.product });
  }
  assert.equal(till.state.phase, 'change');
}

function pay(till: Register) {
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
}

test('the same six shelf prices apply to every shift and restored receipt', () => {
  const prices = { Susu: 350, Roti: 400, Apel: 125, Telur: 275, Jeruk: 150, Mi: 200 };
  assert.deepEqual(Object.fromEntries(GOODS.map(item => [item.name, item.price])), prices);

  for (const seed of [0, 42, 987654]) {
    const till = new Register(newShift(seed));
    for (let customer = 1; customer <= SHIFT_LENGTH; customer++) {
      const restored = new Register(till.serialize());
      const expected = restored.ticket.lines.reduce((sum, line) =>
        sum + prices[GOODS[line.product].name] * line.quantity, 0);
      assert.equal(till.ticket.total, expected);
      assert.equal(restored.ticket.total, expected);
      scanOrder(till);
      pay(till);
      till.act({ kind: 'next' });
    }
  }
});

test('USD orders use distinct products and every change amount can be made in cents', () => {
  assert.equal(money(25), '$0.25');
  assert.equal(money(500), '$5.00');
  for (let seed = 0; seed < 300; seed++) {
    for (let customer = 1; customer <= SHIFT_LENGTH; customer++) {
      const ticket = makeTicket(seed, customer);
      assert.equal(ticket.total, ticket.lines.reduce((sum, line) => sum + GOODS[line.product].price * line.quantity, 0));
      assert.equal(new Set(ticket.lines.map(l => l.product)).size, ticket.lines.length);
      assert.ok(ticket.tender >= ticket.total);
      assert.equal((ticket.tender - ticket.total) % DENOMINATIONS[0], 0);
    }
  }
});

test('start on first scan, penalize wrong or excess items, and charge for wrong change', () => {
  const till = new Register(newShift(72));
  const initial = till.state.remainingMs;
  till.tick(5000);
  assert.equal(till.state.remainingMs, initial);
  const item = till.ticket.lines[0].product;
  till.act({ kind: 'scan', product: item });
  till.act({ kind: 'scan', product: item });
  assert.equal(till.state.scanned[0], 1);
  assert.equal(till.state.feedback, 'item');
  assert.equal(till.state.remainingMs, initial - 2000);
  scanOrder(till);
  till.act({ kind: 'cash', value: 20 });
  assert.equal(till.state.change, 0);
  till.act({ kind: 'cash', value: 25 });
  till.act({ kind: 'clear' });
  till.act({ kind: 'submit' });
  assert.equal(till.state.feedback, 'change');
  assert.equal(till.state.remainingMs, initial - 5000);
  pay(till);
  const score = till.state.score;
  till.act({ kind: 'submit' });
  assert.equal(till.state.served, 1);
  assert.equal(till.state.score, score);
});

test('expired customers leave, late payments cannot score, and each shift ends after eight customers', () => {
  const till = new Register(newShift(100));
  for (let i = 1; i <= SHIFT_LENGTH; i++) {
    assert.equal(till.state.customer, i);
    scanOrder(till);
    if (i % 2 === 1) {
      till.tick(till.state.remainingMs);
      till.act({ kind: 'submit' });
      assert.equal(till.state.phase, 'missed');
    } else pay(till);
    till.act({ kind: 'next' });
  }
  assert.equal(till.getStatus().state, 'gameover');
  assert.equal(till.state.served, 4);
  till.reset();
  assert.equal(till.state.phase, 'ready');
  assert.equal(till.state.score, 0);
});

test('accepts exact tender without adding cash and preserves an in-progress ticket on restore', () => {
  const seed = Array.from({ length: 100 }, (_, n) => n).find(n => {
    const t = makeTicket(n, 2);
    return t.total === t.tender;
  });
  assert.notEqual(seed, undefined);
  const till = new Register(newShift(seed));
  scanOrder(till);
  till.tick(457.25);
  till.act({ kind: 'cash', value: 25 });
  const restored = new Register(till.serialize());
  assert.deepEqual(restored.state, till.state);
  assert.deepEqual(restored.ticket, till.ticket);
  restored.act({ kind: 'clear' });
  pay(restored);
  restored.act({ kind: 'next' });
  scanOrder(restored);
  restored.act({ kind: 'submit' });
  assert.equal(restored.state.phase, 'served');
  assert.equal(restored.state.served, 2);
  assert.equal(restoreShift({ ...restored.serialize(), scanned: [999] }), null);
  assert.equal(restoreShift({ ...restored.serialize(), remainingMs: Infinity }), null);
});
