import test from 'node:test';
import assert from 'node:assert/strict';
import { cardBadges } from '../src/lib/badges.js';

const performance = { 'afisha-link': 'https://example.com/show', cashback_percent: null, low_stock: false };

test('compact badges are stable and always include plausible demo cashback', () => {
  const first = cardBadges(performance, true);
  assert.deepEqual(first, cardBadges(performance, true));
  assert.ok([5, 7, 10, 15].includes(first.cashback));
});

test('real badge values take priority over demo values', () => {
  assert.deepEqual(cardBadges({ ...performance, cashback_percent: 12.5, low_stock: true }, true), {
    cashback: 12.5,
    lowStock: true,
  });
  assert.equal(cardBadges(performance).cashback, null);
});
