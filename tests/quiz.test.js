import test from 'node:test';
import assert from 'node:assert/strict';
import {
  answerSummary,
  getMaxQuizLength,
  getVisibleQuestions,
  normalizeQuizState,
  rankPerformances,
  restoreAnswers,
} from '../src/lib/quiz.js';
import { answer, catalogFixture, question } from './fixtures.js';

function branchCatalog() {
  return catalogFixture([
    question('root', 1, [answer('root.children', 'children'), answer('root.adults', 'adults')]),
    question('branch', 2, [answer('branch.puppets', 'puppets'), answer('branch.live', 'live')], { root: ['children'] }),
    question('grandchild', 3, [answer('grandchild.singing', 'singing'), answer('grandchild.dancing', 'dancing')], { branch: ['puppets'] }),
    question('final', 4, [answer('final.any', '', 0), answer('final.yes', 'yes')]),
  ], [
    { name: 'A', root: 'adults', branch: '', grandchild: '', final: '' },
  ]);
}

test('nested branches use only valid answers to visible earlier questions', () => {
  const catalog = branchCatalog();
  const rawAnswers = {
    root: 'root.adults',
    branch: 'branch.puppets',
    grandchild: 'grandchild.singing',
    final: 'final.any',
  };

  assert.deepEqual(
    getVisibleQuestions(catalog.questions, rawAnswers, catalog.answersByKey).map((item) => item.parameter),
    ['root', 'final'],
  );
  assert.deepEqual(
    normalizeQuizState(catalog.questions, rawAnswers, catalog.answersByKey).answers,
    { root: 'root.adults', final: 'final.any' },
  );

  rawAnswers.root = 'root.children';
  assert.deepEqual(
    getVisibleQuestions(catalog.questions, rawAnswers, catalog.answersByKey).map((item) => item.parameter),
    ['root', 'branch', 'grandchild', 'final'],
  );

  rawAnswers.branch = 'branch.live';
  assert.deepEqual(
    normalizeQuizState(catalog.questions, rawAnswers, catalog.answersByKey).answers,
    { root: 'root.children', branch: 'branch.live', final: 'final.any' },
  );
});

test('maximum progress length follows the longest compatible branch', () => {
  assert.equal(getMaxQuizLength(branchCatalog().questions), 4);

  const incompatible = catalogFixture([
    question('root', 1, [answer('root.children', 'children'), answer('root.adults', 'adults')]),
    question('child', 2, [answer('child.musical', 'musical'), answer('child.drama', 'drama')], { root: ['children'] }),
    question('adultOnly', 3, [answer('adultOnly.opera', 'opera'), answer('adultOnly.ballet', 'ballet')], { root: ['adults'], child: ['musical'] }),
    question('final', 4, [answer('final.any', '', 0), answer('final.yes', 'yes')]),
  ], []);
  assert.equal(getMaxQuizLength(incompatible.questions), 3);

  const impossibleLongBranch = catalogFixture([
    question('root', 1, [answer('root.children', 'children'), answer('root.adults', 'adults')]),
    question('child', 2, [answer('child.musical', 'musical'), answer('child.drama', 'drama')], { root: ['children'] }),
    question('impossible', 3, [answer('impossible.a', 'a'), answer('impossible.b', 'b')], { root: ['adults'], child: ['musical'] }),
  ], []);
  assert.equal(getMaxQuizLength(impossibleLongBranch.questions), 2);
});

test('maximum quiz length enumerates incompatible branches and neutral answers', () => {
  assert.equal(getMaxQuizLength(branchCatalog().questions), 4);

  const neutralCatalog = catalogFixture([
    question('first', 1, [answer('first.any', '', 0), answer('first.yes', 'yes')]),
    question('child', 2, [answer('child.any', '', 0), answer('child.yes', 'yes')], { first: ['yes'] }),
    question('last', 3, [answer('last.any', '', 0), answer('last.yes', 'yes')]),
  ], []);
  assert.equal(getMaxQuizLength(neutralCatalog.questions), 3);
});
test('an answer key from another question is rejected everywhere', () => {
  const catalog = branchCatalog();
  const answers = { root: 'branch.puppets', final: 'final.any' };
  assert.deepEqual(normalizeQuizState(catalog.questions, answers, catalog.answersByKey).answers, {
    final: 'final.any',
  });

  const restored = restoreAnswers(catalog, new URLSearchParams(answers));
  assert.deepEqual(restored.answers, { final: 'final.any' });
  assert.equal(restored.hasOutdatedAnswers, true);
});

test('restoring a shared URL drops hidden and outdated answers', () => {
  const catalog = branchCatalog();
  const restored = restoreAnswers(catalog, new URLSearchParams({
    root: 'root.adults',
    branch: 'branch.puppets',
    final: 'final.any',
  }));
  assert.deepEqual(restored.answers, { root: 'root.adults', final: 'final.any' });
  assert.equal(restored.hasResults, true);
  assert.equal(restored.hasOutdatedAnswers, true);

  const unrecoverable = restoreAnswers(catalog, new URLSearchParams({ root: 'removed.answer' }));
  assert.equal(unrecoverable.hasUnrecoverableAnswers, true);
});

test('ranking uses scores and Russian alphabetical order for ties', () => {
  const catalog = catalogFixture([
    question('first', 1, [answer('first.yes', 'yes', 5), answer('first.no', 'no', 0)]),
    question('second', 2, [answer('second.yes', 'yes', 2), answer('second.no', 'no', 0)]),
    question('third', 3, [answer('third.yes', 'yes', 1), answer('third.no', 'no', 0)]),
  ], [
    { name: 'Яблоко', first: 'no', second: 'yes', third: 'yes' },
    { name: 'Ёлка', first: 'yes', second: 'no', third: 'no' },
    { name: 'Аист', first: 'yes', second: 'no', third: 'no' },
  ]);

  const result = rankPerformances(catalog, {
    first: 'first.yes',
    second: 'second.yes',
    third: 'third.yes',
  });
  assert.deepEqual(result.items.map((item) => item.performance.name), ['Аист', 'Ёлка', 'Яблоко']);
  assert.deepEqual(result.items.map((item) => item.score), [5, 5, 3]);
});

test('zero-score full matches remain ahead of partial matches', () => {
  const questions = [
    question('first', 1, [answer('first.yes', 'yes', 0), answer('first.no', 'no', 0)]),
    question('second', 2, [answer('second.yes', 'yes', 0), answer('second.no', 'no', 0)]),
  ];
  const performances = [
    { name: 'Partial A', first: 'yes', second: 'no' },
    { name: 'Partial B', first: 'no', second: 'yes' },
    ...['Full D', 'Full C', 'Full B', 'Full A'].map((name) => ({ name, first: 'yes', second: 'yes' })),
  ];
  const result = rankPerformances(catalogFixture(questions, performances), {
    first: 'first.yes',
    second: 'second.yes',
  });

  assert.equal(result.items.length, 4);
  assert.deepEqual(result.items.map((item) => item.performance.name), ['Full A', 'Full B', 'Full C', 'Full D']);
  assert.ok(result.items.every((item) => item.fullMatch && item.score === 0));
});

test('fewer than three positive matches are filled from eligible performances', () => {
  const catalog = catalogFixture([
    question('mood', 1, [answer('mood.relax', 'relax'), answer('mood.reflect', 'reflect')]),
  ], [
    { name: 'Positive', mood: 'relax' },
    { name: 'Вторая', mood: 'reflect' },
    { name: 'Альфа', mood: 'reflect' },
    { name: 'Not included', mood: 'reflect' },
  ]);
  const result = rankPerformances(catalog, { mood: 'mood.relax' });
  assert.deepEqual(result.items.map((item) => item.performance.name), ['Positive', 'Альфа', 'Вторая']);
});

test('age<18 excludes adult and unknown age ratings', () => {
  const catalog = catalogFixture([
    question('audience', 1, [answer('audience.children', 'children', 1, 'age<18'), answer('audience.any', '', 0)]),
  ], [
    { name: 'Children', age: '6+', audience: 'children' },
    { name: 'Teens', age: '16+', audience: 'children' },
    { name: 'Adults', age: '18+', audience: 'children' },
    { name: 'Unknown', age: '', audience: 'children' },
  ]);
  const result = rankPerformances(catalog, { audience: 'audience.children' });
  assert.deepEqual(result.items.map((item) => item.performance.name), ['Children', 'Teens']);
});

test('all neutral answers use editorial priority and summary keys stay unique', () => {
  const catalog = catalogFixture([
    question('first', 1, [answer('first.any', '', 0), answer('first.yes', 'yes')]),
    question('second', 2, [answer('second.any', '', 0), answer('second.yes', 'yes')]),
  ], [
    { name: 'No priority', first: '', second: '' },
    { name: 'Second', first: '', second: '', editorial_priority: 2 },
    { name: 'First', first: '', second: '', editorial_priority: 1 },
  ]);
  const answers = { first: 'first.any', second: 'second.any' };
  const result = rankPerformances(catalog, answers);
  assert.equal(result.allNeutral, true);
  assert.deepEqual(result.items.map((item) => item.performance.name), ['First', 'Second', 'No priority']);
  assert.deepEqual(answerSummary(catalog, answers).map((item) => item.key), ['first', 'second']);
});
