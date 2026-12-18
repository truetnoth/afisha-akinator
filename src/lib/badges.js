function stableHash(value) {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function cardBadges(performance, compact = false) {
  const hash = stableHash(performance['afisha-link']);
  const cashback = performance.cashback_percent ?? (compact ? [5, 7, 10, 15][hash % 4] : null);
  const lowStock = performance.low_stock || (compact && hash % 5 === 0);
  return { cashback, lowStock };
}
