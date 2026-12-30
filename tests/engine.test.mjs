import test from 'node:test';
import assert from 'node:assert/strict';

import { applyAction, hashPasswordServer, sanitizeState } from '../lib/engine.js';
import { buildSeedState, DEMO_PASSWORD_PLAIN } from '../js/seed.js';

test('register uses nickname + optional CBE and Telebirr accounts and never leaks passwordHash', () => {
  const db = buildSeedState(hashPasswordServer(DEMO_PASSWORD_PLAIN));

  const { result, mutated } = applyAction(db, 'register', {
    nickname: 'Abel',
    email: 'abel@splitmate.et',
    cbeAccount: '1000999888777',
    telebirrAccount: '0911998877',
    password: 'secret123',
  });

  assert.equal(mutated, true);
  assert.equal(result.user.name, 'Abel');
  assert.equal(result.user.shortName, 'Abel');
  assert.equal(result.user.cbeAccount, '1000999888777');
  assert.equal(result.user.telebirrAccount, '0911998877');
  assert.equal('passwordHash' in result.user, false);

  const safe = sanitizeState(db);
  for (const u of safe.users) {
    assert.equal('passwordHash' in u, false);
  }
});

test('updateProfile updates nickname, CBE, and Telebirr payout accounts', () => {
  const db = buildSeedState(hashPasswordServer(DEMO_PASSWORD_PLAIN));

  const { result } = applyAction(db, 'updateProfile', {
    nickname: 'Sari',
    phone: '+251 913 000 111',
    cbeAccount: '1000777666555',
    telebirrAccount: '0913000111',
  }, 'u-sara');

  assert.equal(result.user.shortName, 'Sari');
  assert.equal(result.user.cbeAccount, '1000777666555');
  assert.equal(result.user.telebirrAccount, '0913000111');
});

test('permissions: non-creator cannot delete another member expense', () => {
  const db = buildSeedState(hashPasswordServer(DEMO_PASSWORD_PLAIN));
  assert.throws(
    () => applyAction(db, 'deleteExpense', { expenseId: 'e-univ-1' }, 'u-dawit'),
    /Only the member who recorded/i,
  );
});
