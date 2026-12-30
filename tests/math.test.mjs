import test from 'node:test';
import assert from 'node:assert/strict';

import {
  calculateEqualShares,
  calculateGroupBalances,
  calculateUserOverview,
  formatMoney,
  getUserExpenseImpact,
  simplifyDebts,
  validateCustomShares,
} from '../js/math.js';
import { buildSeedState } from '../js/seed.js';

test('SplitMate proposal example matches exact balances (Section 7)', () => {
  const memberIds = ['nahum', 'friendA', 'friendB'];
  const expenses = [
    {
      id: 'e1',
      amount: 900,
      category: 'food',
      payerId: 'nahum',
      splitType: 'equal',
      participants: memberIds,
    },
    {
      id: 'e2',
      amount: 300,
      category: 'transport',
      payerId: 'friendA',
      splitType: 'equal',
      participants: memberIds,
    },
  ];

  const result = calculateGroupBalances(memberIds, expenses, []);

  assert.equal(result.totalExpenses, 1200);
  assert.equal(result.isSettled, false);
  assert.equal(result.members.nahum.paid, 900);
  assert.equal(result.members.nahum.share, 400);
  assert.equal(result.members.nahum.balance, 500);

  assert.equal(result.members.friendA.paid, 300);
  assert.equal(result.members.friendA.share, 400);
  assert.equal(result.members.friendA.balance, -100);

  assert.equal(result.members.friendB.paid, 0);
  assert.equal(result.members.friendB.share, 400);
  assert.equal(result.members.friendB.balance, -400);

  // Sum of balances must always be zero
  const sum = Object.values(result.members).reduce((acc, m) => acc + m.balanceSantim, 0);
  assert.equal(sum, 0);

  // Minimum transfers should settle in 2 exact payments
  assert.deepEqual(
    result.settlements.map((s) => ({ from: s.fromUserId, to: s.toUserId, amount: s.amount })),
    [
      { from: 'friendB', to: 'nahum', amount: 400 },
      { from: 'friendA', to: 'nahum', amount: 100 },
    ],
  );
});

test('recording full repayments brings group balances to exact zero (settled)', () => {
  const memberIds = ['nahum', 'friendA', 'friendB'];
  const expenses = [
    { id: 'e1', amount: 900, category: 'food', payerId: 'nahum', splitType: 'equal', participants: memberIds },
    { id: 'e2', amount: 300, category: 'transport', payerId: 'friendA', splitType: 'equal', participants: memberIds },
  ];
  const repayments = [
    { id: 'r1', fromUserId: 'friendB', toUserId: 'nahum', amount: 400 },
    { id: 'r2', fromUserId: 'friendA', toUserId: 'nahum', amount: 100 },
  ];

  const result = calculateGroupBalances(memberIds, expenses, repayments);
  assert.equal(result.isSettled, true);
  assert.equal(result.totalRepayments, 500);
  assert.equal(result.totalOutstanding, 0);
  assert.equal(result.settlements.length, 0);
  for (const uid of memberIds) {
    assert.equal(result.members[uid].balance, 0);
  }
});

test('equal split distributes remainder santims deterministically without rounding drift', () => {
  const shares = calculateEqualShares(100, ['u1', 'u2', 'u3']);
  assert.deepEqual(shares, { u1: 33.34, u2: 33.33, u3: 33.33 });

  const sumSantim = Math.round((shares.u1 + shares.u2 + shares.u3) * 100);
  assert.equal(sumSantim, 10000);
});

test('equal split throws on invalid amount or empty participants', () => {
  assert.throws(() => calculateEqualShares(0, ['u1']), /greater than zero/i);
  assert.throws(() => calculateEqualShares(-50, ['u1']), /greater than zero/i);
  assert.throws(() => calculateEqualShares(50, []), /at least one/i);
});

test('custom split validates exact sum, rejects mismatch, negative, or zero allocation', () => {
  const ok = validateCustomShares(1200, { a: 400, b: 300, c: 250, d: 250 });
  assert.equal(ok.valid, true);
  assert.equal(ok.difference, 0);
  assert.deepEqual(ok.shares, { a: 400, b: 300, c: 250, d: 250 });

  const short = validateCustomShares(1000, { a: 400, b: 400 });
  assert.equal(short.valid, false);
  assert.equal(short.difference, 200);
  assert.match(short.error, /200\.00 ETB remaining/);

  const over = validateCustomShares(500, { a: 300, b: 250 });
  assert.equal(over.valid, false);
  assert.equal(over.difference, -50);
  assert.match(over.error, /50\.00 ETB over/);

  const neg = validateCustomShares(500, { a: -10, b: 510 });
  assert.equal(neg.valid, false);

  const empty = validateCustomShares(500, { a: 0, b: '' });
  assert.equal(empty.valid, false);
});

test('simplifyDebts handles multi-creditor and multi-debtor graphs with minimal transfers', () => {
  const transfers = simplifyDebts({
    a: { balanceSantim: 60000 },
    b: { balanceSantim: 40000 },
    c: { balanceSantim: -70000 },
    d: { balanceSantim: -30000 },
  });
  assert.equal(transfers.length, 3);
  const totalMoved = transfers.reduce((s, t) => s + t.amountSantim, 0);
  assert.equal(totalMoved, 100000);
});

test('getUserExpenseImpact distinguishes payer, participant, and uninvolved user', () => {
  const exp = {
    amount: 900,
    payerId: 'nahum',
    splitType: 'equal',
    participants: ['nahum', 'dawit', 'sara'],
  };
  assert.equal(getUserExpenseImpact(exp, 'nahum').net, 600);
  assert.equal(getUserExpenseImpact(exp, 'dawit').net, -300);
  const yonas = getUserExpenseImpact(exp, 'yonas');
  assert.equal(yonas.net, 0);
  assert.equal(yonas.involved, false);
});

test('seeded state calculates consistent user overview for Nahum across groups', () => {
  const seed = buildSeedState('test-hash');
  const overview = calculateUserOverview('u-nahum', seed.groups, seed.expenses, seed.repayments);

  // Nahum is in University Friends (+500) and Bole Apartment:
  // Rent 8000 paid by Nahum (share 2000), Utilities 1200 paid by Dawit (Nahum share 400),
  // Movie 1000 paid by Yonas (Nahum share 250).
  // Repayments received: 1500 from Dawit + 1000 from Sara = 2500.
  // Bole Apartment Nahum balance = (8000 - 2650) - 2500 = +2850.
  assert.equal(overview.groupCount, 2);
  assert.equal(overview.owedToYou, 3350);
  assert.equal(overview.youOwe, 0);
  assert.equal(overview.netBalance, 3350);
});

test('formatMoney formats positive, negative, and zero Birr consistently', () => {
  assert.equal(formatMoney(500, { showSign: true, unit: 'ETB' }), '+500.00 ETB');
  assert.equal(formatMoney(-100.5, { showSign: true, unit: 'ETB' }), '−100.50 ETB');
  assert.equal(formatMoney(0, { showSign: true, unit: 'Birr' }), '0.00 Birr');
  assert.equal(formatMoney(1200, { unit: 'none', decimals: 0 }), '1,200');
});
