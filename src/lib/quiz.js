const russianCollator = new Intl.Collator('ru', { sensitivity: 'base' });

function conditionMatches(condition, answers, answersByKey) {
  if (!condition) return true;

  return Object.entries(condition).every(([parameter, expectedTags]) => {
    const selection = answersByKey.get(answers[parameter]);
    return Boolean(selection?.answer.tag && expectedTags.includes(selection.answer.tag));
  });
}

export function normalizeQuizState(questions, answers, answersByKey) {
  const normalizedAnswers = {};
  const visibleQuestions = [];

  for (const question of questions) {
    if (!conditionMatches(question.condition, normalizedAnswers, answersByKey)) continue;
    visibleQuestions.push(question);

    const selection = answersByKey.get(answers[question.parameter]);
    if (selection?.question.parameter === question.parameter) {
      normalizedAnswers[question.parameter] = selection.answer.key;
    }
  }

  return { answers: normalizedAnswers, visibleQuestions };
}

export function getVisibleQuestions(questions, answers, answersByKey) {
  return normalizeQuizState(questions, answers, answersByKey).visibleQuestions;
}

export function pruneAnswers(questions, answers, answersByKey) {
  return normalizeQuizState(questions, answers, answersByKey).answers;
}

export function getMaxQuizLength(questions) {
  const answersByKey = new Map(questions.flatMap((question) =>
    question.answers.map((answer) => [answer.key, { question, answer }]),
  ));
  const conditionedParameters = new Set(questions.flatMap((question) => Object.keys(question.condition ?? {})));

  function walk(index, answers) {
    if (index === questions.length) return 0;
    const question = questions[index];
    if (!conditionMatches(question.condition, answers, answersByKey)) {
      return walk(index + 1, answers);
    }
    if (!conditionedParameters.has(question.parameter)) {
      return 1 + walk(index + 1, answers);
    }

    return 1 + Math.max(...question.answers.map((answer) => walk(index + 1, {
      ...answers,
      [question.parameter]: answer.key,
    })));
  }

  return walk(0, {});
}

export function restoreAnswers(catalog, searchParams) {
  let foundParameters = 0;
  let validParameters = 0;
  const answers = {};

  for (const question of catalog.questions) {
    if (!searchParams.has(question.parameter)) continue;
    foundParameters += 1;
    const answerKey = searchParams.get(question.parameter);
    const selection = catalog.answersByKey.get(answerKey);
    if (selection?.question.parameter === question.parameter) {
      answers[question.parameter] = answerKey;
      validParameters += 1;
    }
  }

  const prunedAnswers = pruneAnswers(catalog.questions, answers, catalog.answersByKey);
  const restoredCount = Object.keys(prunedAnswers).length;

  return {
    answers: prunedAnswers,
    hasResults: restoredCount > 0,
    hasOutdatedAnswers: foundParameters > 0 && (validParameters !== foundParameters || restoredCount !== validParameters),
    hasUnrecoverableAnswers: foundParameters > 0 && restoredCount === 0,
  };
}

function minimumAge(age) {
  const match = String(age).match(/(\d+)\s*\+/);
  return match ? Number(match[1]) : null;
}

function passesFilter(performance, filter) {
  if (filter === 'age<18') {
    const age = minimumAge(performance.age);
    return age !== null && age < 18;
  }
  return true;
}

function compareNames(a, b) {
  return russianCollator.compare(a.performance.name, b.performance.name) ||
    russianCollator.compare(a.performance['afisha-link'], b.performance['afisha-link']);
}

function compareRanked(a, b) {
  return Number(b.fullMatch) - Number(a.fullMatch) || b.score - a.score || compareNames(a, b);
}

function compareEditorial(a, b) {
  const aPriority = a.performance.editorial_priority ?? Number.POSITIVE_INFINITY;
  const bPriority = b.performance.editorial_priority ?? Number.POSITIVE_INFINITY;
  return aPriority - bPriority || compareNames(a, b);
}

export function rankPerformances(catalog, answers) {
  const normalized = normalizeQuizState(catalog.questions, answers, catalog.answersByKey);
  const selections = normalized.visibleQuestions
    .map((question) => ({
      question,
      selection: catalog.answersByKey.get(normalized.answers[question.parameter]),
    }))
    .filter(({ selection }) => selection);
  const tagSelections = selections.filter(({ selection }) => selection.answer.tag);
  const filters = selections.map(({ selection }) => selection.answer.filter).filter(Boolean);
  const eligible = catalog.performances.filter((performance) =>
    filters.every((filter) => passesFilter(performance, filter)),
  );

  if (tagSelections.length === 0) {
    const items = eligible
      .map((performance) => ({ performance, score: 0, matches: 0, fullMatch: false }))
      .sort(compareEditorial);
    return { items, allNeutral: true, eligibleCount: eligible.length };
  }

  const ranked = eligible.map((performance) => {
    let score = 0;
    let matches = 0;

    for (const { question, selection } of tagSelections) {
      if (performance[question.parameter] === selection.answer.tag) {
        score += selection.answer.weight;
        matches += 1;
      }
    }

    return {
      performance,
      score,
      matches,
      fullMatch: matches === tagSelections.length,
    };
  });

  const items = ranked.filter((item) => item.fullMatch || item.score > 0).sort(compareRanked);
  if (items.length < 3) {
    const included = new Set(items.map((item) => item.performance));
    const fallback = ranked.filter((item) => !included.has(item.performance)).sort(compareRanked);
    items.push(...fallback.slice(0, 3 - items.length));
  }

  return { items, allNeutral: false, eligibleCount: eligible.length };
}

export function answerSummary(catalog, answers) {
  const normalized = normalizeQuizState(catalog.questions, answers, catalog.answersByKey);
  return normalized.visibleQuestions
    .map((question) => {
      const label = catalog.answersByKey.get(normalized.answers[question.parameter])?.answer.label;
      return label ? { key: question.parameter, label } : null;
    })
    .filter(Boolean);
}
