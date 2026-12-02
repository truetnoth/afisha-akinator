export function answer(key, tag, weight = 1, filter = null) {
  return { key, tag, weight, filter, label: key, editorLabel: key };
}

export function question(parameter, number, answers, condition = null) {
  return { parameter, number, answers, condition, text: `Question ${parameter}` };
}

export function catalogFixture(questions, performances) {
  const answersByKey = new Map();
  for (const item of questions) {
    for (const itemAnswer of item.answers) answersByKey.set(itemAnswer.key, { question: item, answer: itemAnswer });
  }

  return {
    questions,
    answersByKey,
    performances: performances.map((performance, index) => ({
      'afisha-link': `https://example.com/${index}`,
      image: 'https://example.com/image.jpg',
      theatre: 'Theatre',
      price: '1000',
      age: '12+',
      length: '120',
      description: 'Description',
      genre: 'Drama',
      editorial_priority: null,
      ...performance,
    })),
  };
}

export function hangingFetch(url, options) {
  return new Promise((resolve, reject) => {
    const rejectWithAbort = () => reject(options.signal.reason);
    if (options.signal.aborted) rejectWithAbort();
    else options.signal.addEventListener('abort', rejectWithAbort, { once: true });
  });
}
