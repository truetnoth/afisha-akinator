import Papa from 'papaparse';

export const LIVE_CSV_URLS = {
  performances: 'https://docs.google.com/spreadsheets/d/1yScb059Q9FVF7PYl8Bg8E0WVd7XTt8mEwUxPrPCCoi8/export?format=csv&gid=0',
  tags: 'https://docs.google.com/spreadsheets/d/1yScb059Q9FVF7PYl8Bg8E0WVd7XTt8mEwUxPrPCCoi8/export?format=csv&gid=47461968',
};

const TAG_HEADERS = [
  '№',
  'Вопрос',
  'Ключ параметра',
  'Ключ ответа',
  'Вариант ответа',
  'Значение тега',
  'Значение для редактора',
  'Баллы',
  'Условие показа',
  'Обязательный фильтр',
  'Спектаклей с тегом',
];

const PERFORMANCE_HEADERS = [
  'afisha-link',
  'name',
  'image',
  'theatre',
  'price',
  'age',
  'length',
  'description',
  'genre',
  'editorial_priority',
];

function parseRows(csv, label) {
  const result = Papa.parse(csv, {
    skipEmptyLines: 'greedy',
    transform: (value) => value.trim(),
  });

  if (result.errors.length > 0) {
    const error = result.errors[0];
    throw new Error(`${label}: CSV error at row ${error.row}: ${error.message}`);
  }

  if (result.data.length < 2) {
    throw new Error(`${label}: CSV is empty`);
  }

  return result.data;
}

function assertHeaders(headers, required, label) {
  for (const header of required) {
    if (!headers.includes(header)) {
      throw new Error(`${label}: missing column "${header}"`);
    }
  }
}

function cell(row, indexes, header) {
  return row[indexes[header]] ?? '';
}

function parseCondition(value, rowNumber) {
  if (!value || value === 'Всегда') return null;

  let condition;
  try {
    condition = JSON.parse(value);
  } catch {
    throw new Error(`Tags: invalid show condition at row ${rowNumber}`);
  }

  if (
    !condition ||
    Array.isArray(condition) ||
    typeof condition !== 'object' ||
    Object.values(condition).some(
      (tags) => !Array.isArray(tags) || tags.length === 0 || tags.some((tag) => typeof tag !== 'string' || !tag),
    )
  ) {
    throw new Error(`Tags: invalid show condition at row ${rowNumber}`);
  }

  return condition;
}

function parseWeight(value, rowNumber) {
  if (!value) return 0;
  const weight = Number(value.replace(',', '.'));
  if (!Number.isFinite(weight) || weight < 0) {
    throw new Error(`Tags: invalid weight at row ${rowNumber}`);
  }
  return weight;
}

function parseTags(csv) {
  const rows = parseRows(csv, 'Tags');
  const headers = rows[0];
  assertHeaders(headers, TAG_HEADERS, 'Tags');

  const indexes = Object.fromEntries(TAG_HEADERS.map((header) => [header, headers.indexOf(header)]));
  const allowedTags = new Map();
  const questions = [];
  const questionsByParameter = new Map();
  const answerKeys = new Set();

  const addAllowedTag = (parameter, tag) => {
    if (!parameter || !tag) return;
    if (!allowedTags.has(parameter)) allowedTags.set(parameter, new Set());
    allowedTags.get(parameter).add(tag);
  };

  headers.forEach((parameter, columnIndex) => {
    if (TAG_HEADERS.includes(parameter) || !parameter) return;
    for (const row of rows.slice(1)) {
      addAllowedTag(parameter, row[columnIndex]);
    }
  });

  rows.slice(1).forEach((row, rowIndex) => {
    const rowNumber = rowIndex + 2;
    const parameter = cell(row, indexes, 'Ключ параметра');
    const tag = cell(row, indexes, 'Значение тега');
    const answerKey = cell(row, indexes, 'Ключ ответа');
    addAllowedTag(parameter, tag);

    const condition = parseCondition(cell(row, indexes, 'Условие показа'), rowNumber);
    if (!answerKey) return;

    const questionText = cell(row, indexes, 'Вопрос');
    const label = cell(row, indexes, 'Вариант ответа');
    const number = Number(cell(row, indexes, '№'));
    const filter = cell(row, indexes, 'Обязательный фильтр');

    if (!parameter || !questionText || !label || !Number.isInteger(number)) {
      throw new Error(`Tags: incomplete answer at row ${rowNumber}`);
    }
    if (answerKeys.has(answerKey)) {
      throw new Error(`Tags: duplicate answer key "${answerKey}"`);
    }
    if (filter && filter !== 'age<18') {
      throw new Error(`Tags: unsupported filter "${filter}" at row ${rowNumber}`);
    }
    answerKeys.add(answerKey);

    const answer = {
      key: answerKey,
      label,
      tag,
      weight: parseWeight(cell(row, indexes, 'Баллы'), rowNumber),
      filter: filter || null,
      editorLabel: cell(row, indexes, 'Значение для редактора'),
    };

    if (!questionsByParameter.has(parameter)) {
      const question = {
        parameter,
        number,
        text: questionText,
        condition,
        answers: [],
      };
      questionsByParameter.set(parameter, question);
      questions.push(question);
    }

    const question = questionsByParameter.get(parameter);
    if (
      question.text !== questionText ||
      question.number !== number ||
      JSON.stringify(question.condition) !== JSON.stringify(condition)
    ) {
      throw new Error(`Tags: inconsistent question "${parameter}" at row ${rowNumber}`);
    }
    question.answers.push(answer);
  });

  if (questions.length === 0) throw new Error('Tags: no questions found');

  const questionNumbers = new Set();
  for (const question of questions) {
    if (question.number <= 0 || questionNumbers.has(question.number)) {
      throw new Error(`Tags: question numbers must be unique and positive ("${question.parameter}")`);
    }
    questionNumbers.add(question.number);

    if (question.answers.length < 2) {
      throw new Error(`Tags: question "${question.parameter}" has fewer than two answers`);
    }
    for (const answer of question.answers) {
      if (answer.tag) addAllowedTag(question.parameter, answer.tag);
    }
  }

  for (const question of questions) {
    for (const [parameter, expectedTags] of Object.entries(question.condition ?? {})) {
      const referencedQuestion = questionsByParameter.get(parameter);
      if (!referencedQuestion || referencedQuestion.number >= question.number) {
        throw new Error(`Tags: condition in "${question.parameter}" must reference an earlier question`);
      }
      const answerTags = new Set(referencedQuestion.answers.map((answer) => answer.tag));
      if (expectedTags.some((tag) => !answerTags.has(tag))) {
        throw new Error(`Tags: condition in "${question.parameter}" references an unknown answer tag`);
      }
    }
  }

  questions.sort((a, b) => a.number - b.number);
  return { questions, allowedTags };
}

function validateUrl(value, field, rowNumber) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error();
  } catch {
    throw new Error(`Performances: invalid ${field} at row ${rowNumber}`);
  }
}

function parsePerformances(csv, questions, allowedTags) {
  const rows = parseRows(csv, 'Performances');
  const headers = rows[0];
  assertHeaders(headers, PERFORMANCE_HEADERS, 'Performances');
  const links = new Set();

  const performances = rows.slice(1).map((row, rowIndex) => {
    const rowNumber = rowIndex + 2;
    const performance = Object.fromEntries(headers.map((header, index) => [header, row[index] ?? '']));

    for (const field of ['afisha-link', 'name', 'image', 'theatre', 'description']) {
      if (!performance[field]) throw new Error(`Performances: missing ${field} at row ${rowNumber}`);
    }
    validateUrl(performance['afisha-link'], 'afisha-link', rowNumber);
    validateUrl(performance.image, 'image', rowNumber);
    if (links.has(performance['afisha-link'])) {
      throw new Error(`Performances: duplicate afisha-link at row ${rowNumber}`);
    }
    links.add(performance['afisha-link']);

    if (performance.editorial_priority) {
      const priority = Number(performance.editorial_priority);
      if (!Number.isFinite(priority)) {
        throw new Error(`Performances: invalid editorial_priority at row ${rowNumber}`);
      }
      performance.editorial_priority = priority;
    } else {
      performance.editorial_priority = null;
    }

    const cashback = Number(String(performance.cashback_percent ?? '').replace(',', '.'));
    performance.cashback_percent = Number.isFinite(cashback) && cashback > 0 && cashback <= 100 ? cashback : null;
    performance.low_stock = ['1', 'true', 'yes', 'да'].includes(String(performance.low_stock).toLowerCase());

    for (const question of questions) {
      if (!headers.includes(question.parameter)) {
        throw new Error(`Performances: missing tag column "${question.parameter}"`);
      }
      const value = performance[question.parameter];
      if (!allowedTags.get(question.parameter)?.has(value)) {
        throw new Error(
          `Performances: unknown tag "${value}" for "${question.parameter}" at row ${rowNumber}`,
        );
      }
    }

    return performance;
  });

  if (performances.length === 0) throw new Error('Performances: no performances found');
  return performances;
}

export function parseCatalog(performancesCsv, tagsCsv) {
  const { questions, allowedTags } = parseTags(tagsCsv);
  const performances = parsePerformances(performancesCsv, questions, allowedTags);
  const answersByKey = new Map();

  for (const question of questions) {
    for (const answer of question.answers) {
      answersByKey.set(answer.key, { question, answer });
    }
  }

  return { questions, performances, answersByKey };
}
