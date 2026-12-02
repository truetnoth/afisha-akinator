import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import Papa from 'papaparse';
import { parseCatalog } from '../src/lib/catalog.js';
import { getVisibleQuestions, rankPerformances } from '../src/lib/quiz.js';

const [performancesCsv, tagsCsv] = await Promise.all([
  readFile(new URL('../public/data/performances.csv', import.meta.url), 'utf8'),
  readFile(new URL('../public/data/tags.csv', import.meta.url), 'utf8'),
]);

function csvFixture(rows) {
  const parameters = [...new Set(rows.map((row) => row.parameter))];
  const tagHeaders = [
    '№', 'Вопрос', 'Ключ параметра', 'Ключ ответа', 'Вариант ответа',
    'Значение тега', 'Значение для редактора', 'Баллы', 'Условие показа',
    'Обязательный фильтр', 'Спектаклей с тегом',
  ];
  const tagRows = rows.map((row) => [
    row.number, `Question ${row.parameter}`, row.parameter, row.key, row.key,
    row.tag, row.key, row.weight ?? 1,
    row.condition ? JSON.stringify(row.condition) : 'Всегда', '', '',
  ]);
  const performanceHeaders = [
    'afisha-link', 'name', 'image', 'date', 'theatre', 'price', 'age', 'length',
    'description', ...parameters, 'genre', 'meta_notes', 'meta_source', 'editorial_priority',
  ];
  const firstAnswers = Object.fromEntries(rows.map((row) => [row.parameter, row.tag]));
  const performanceRow = [
    'https://example.com/show', 'Show', 'https://example.com/image.jpg', '', 'Theatre',
    '1000', '12+', '120', 'Description', ...parameters.map((parameter) => firstAnswers[parameter]),
    'Drama', '', '', '1',
  ];

  return {
    tags: Papa.unparse({ fields: tagHeaders, data: tagRows }),
    performances: Papa.unparse({ fields: performanceHeaders, data: [performanceRow] }),
  };
}

function parseRows(rows) {
  const fixture = csvFixture(rows);
  return parseCatalog(fixture.performances, fixture.tags);
}

test('real snapshot parses as 100 performances and 10 ordered questions', () => {
  const catalog = parseCatalog(performancesCsv, tagsCsv);
  assert.equal(catalog.performances.length, 100);
  assert.equal(catalog.questions.length, 10);
  assert.deepEqual(catalog.questions.map((item) => item.number), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.equal(catalog.performances[1].name, '"Бешеные деньги"');
  assert.equal(catalog.answersByKey.get('stage_format.puppets').question.parameter, 'stage_format');
});

test('real children branch excludes 18+ and recalculates editorial neutral results', () => {
  const catalog = parseCatalog(performancesCsv, tagsCsv);
  const answers = {
    style: 'style.any',
    source_material: 'source_material.any',
    mood: 'mood.any',
    audience: 'audience.children',
    stage_format: 'stage_format.puppets',
    genre_family: 'genre_family.musical',
    musical_style: 'musical_style.singing',
    known_cast: 'known_cast.any',
    known_director: 'known_director.any',
  };
  assert.deepEqual(
    getVisibleQuestions(catalog.questions, answers, catalog.answersByKey).map((item) => item.parameter),
    ['style', 'source_material', 'mood', 'audience', 'stage_format', 'genre_family', 'musical_style', 'known_cast', 'known_director'],
  );

  const result = rankPerformances(catalog, answers);
  assert.ok(result.items.length >= 6);
  assert.ok(result.items.every((item) => Number.parseInt(item.performance.age, 10) < 18));

  const neutralAnswers = {
    style: 'style.any',
    source_material: 'source_material.any',
    mood: 'mood.any',
    audience: 'audience.any',
    genre_family: 'genre_family.any',
    known_cast: 'known_cast.any',
    known_director: 'known_director.any',
  };
  const neutral = rankPerformances(catalog, neutralAnswers);
  assert.equal(neutral.allNeutral, true);
  assert.equal(neutral.items[0].performance.editorial_priority, 1);
});

test('question numbers determine order regardless of CSV row order', () => {
  const catalog = parseRows([
    { number: 2, parameter: 'second', key: 'second.a', tag: 'a' },
    { number: 2, parameter: 'second', key: 'second.b', tag: 'b' },
    { number: 1, parameter: 'first', key: 'first.a', tag: 'a' },
    { number: 1, parameter: 'first', key: 'first.b', tag: 'b' },
  ]);
  assert.deepEqual(catalog.questions.map((item) => item.number), [1, 2]);
});

test('question numbers must be unique and positive', () => {
  assert.throws(() => parseRows([
    { number: 1, parameter: 'first', key: 'first.a', tag: 'a' },
    { number: 1, parameter: 'first', key: 'first.b', tag: 'b' },
    { number: 1, parameter: 'second', key: 'second.a', tag: 'a' },
    { number: 1, parameter: 'second', key: 'second.b', tag: 'b' },
  ]), /unique and positive/);

  assert.throws(() => parseRows([
    { number: 0, parameter: 'first', key: 'first.a', tag: 'a' },
    { number: 0, parameter: 'first', key: 'first.b', tag: 'b' },
  ]), /unique and positive/);
});

test('conditions must reference earlier questions and existing answer tags', () => {
  assert.throws(() => parseRows([
    { number: 1, parameter: 'first', key: 'first.a', tag: 'a', condition: { second: ['a'] } },
    { number: 1, parameter: 'first', key: 'first.b', tag: 'b', condition: { second: ['a'] } },
    { number: 2, parameter: 'second', key: 'second.a', tag: 'a' },
    { number: 2, parameter: 'second', key: 'second.b', tag: 'b' },
  ]), /earlier question/);

  assert.throws(() => parseRows([
    { number: 1, parameter: 'first', key: 'first.a', tag: 'a' },
    { number: 1, parameter: 'first', key: 'first.b', tag: 'b' },
    { number: 2, parameter: 'second', key: 'second.a', tag: 'a', condition: { first: ['missing'] } },
    { number: 2, parameter: 'second', key: 'second.b', tag: 'b', condition: { first: ['missing'] } },
  ]), /unknown answer tag/);
});
