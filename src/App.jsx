import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadCatalog } from './lib/loadCatalog.js';
import { normalizeQuizState, rankPerformances, restoreAnswers } from './lib/quiz.js';

const SNAPSHOT_URLS = {
  performances: `${import.meta.env.BASE_URL}data/performances.csv`,
  tags: `${import.meta.env.BASE_URL}data/tags.csv`,
};

function answersUrl(catalog, answers) {
  const url = new URL(window.location.href);
  for (const question of catalog.questions) url.searchParams.delete(question.parameter);
  for (const [parameter, answerKey] of Object.entries(answers)) {
    url.searchParams.set(parameter, answerKey);
  }
  return url;
}

function formatPrice(price) {
  const value = Number(String(price).replace(/[^0-9.,]/g, '').replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return price;
  return `от ${new Intl.NumberFormat('ru-RU').format(value)} ₽`;
}

function formatDates(value) {
  const dates = (String(value).match(/\d{4}-\d{2}-\d{2}/g) ?? []).filter((date) => {
    const parsed = new Date(`${date}T12:00:00Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
  });
  if (dates.length === 0) return '';
  const format = (date, withYear = true) => new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric', month: 'long', timeZone: 'UTC', ...(withYear ? { year: 'numeric' } : {}),
  }).format(new Date(`${date}T12:00:00Z`));
  if (dates.length === 1) return format(dates[0]);
  const sameYear = dates[0].slice(0, 4) === dates.at(-1).slice(0, 4);
  return `${format(dates[0], !sameYear)} — ${format(dates.at(-1))}`;
}

function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m15 5-7 7 7 7" />
    </svg>
  );
}

function PerformanceCard({ performance, featured = false }) {
  if (featured) {
    return (
      <a
        className="performance-card performance-card--featured"
        href={performance['afisha-link']}
        target="_blank"
        rel="noreferrer"
        aria-label={`${performance.name} — подробнее в Афише`}
      >
        <img src={performance.image} alt="" loading="lazy" />
        <div className="performance-card__body">
          <h3>{performance.name}</h3>
          <p className="performance-card__theatre">{performance.theatre}</p>
          <p className="performance-card__dates">{formatDates(performance.date)}</p>
          <p className="performance-card__description">{performance.description}</p>
          <div className="performance-card__details">
            <span className="performance-card__price">{formatPrice(performance.price)}</span>
            {performance.length && <span>{performance.length} минут</span>}
          </div>
        </div>
      </a>
    );
  }

  return (
    <a
      className="performance-card"
      href={performance['afisha-link']}
      target="_blank"
      rel="noreferrer"
      aria-label={`${performance.name} — подробнее в Афише`}
    >
      <img src={performance.image} alt="" loading="lazy" />
      <div className="performance-card__body">
        <p className="performance-card__price">{formatPrice(performance.price)}</p>
        <h3>{performance.name}</h3>
        <p className="performance-card__theatre">{performance.theatre}</p>
        <p className="performance-card__dates">{formatDates(performance.date)}</p>
      </div>
    </a>
  );
}

export default function App() {
  const [catalog, setCatalog] = useState(null);
  const [status, setStatus] = useState('loading');
  const [source, setSource] = useState('live');
  const [screen, setScreen] = useState('quiz');
  const [answers, setAnswers] = useState({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [notice, setNotice] = useState('');
  const [shareMessage, setShareMessage] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [additionalResultsCount, setAdditionalResultsCount] = useState(0);
  const requestId = useRef(0);
  const requestController = useRef(null);
  const focusTarget = useRef(null);
  const additionalResults = useRef(null);

  const load = useCallback(() => {
    const id = ++requestId.current;
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    setStatus('loading');
    setNotice('');

    loadCatalog({ snapshotUrls: SNAPSHOT_URLS, signal: controller.signal })
      .then((result) => {
        if (id !== requestId.current) return;
        const restored = restoreAnswers(result.catalog, new URLSearchParams(window.location.search));
        setCatalog(result.catalog);
        setSource(result.source);
        setAnswers(restored.answers);
        setCurrentIndex(0);
        setStatus('ready');

        if (restored.hasResults) {
          window.history.replaceState(null, '', answersUrl(result.catalog, restored.answers));
          setScreen('results');
          setNotice(restored.hasOutdatedAnswers
            ? 'Часть ответов из ссылки устарела. Подборка пересчитана без них.'
            : result.source === 'live'
              ? 'Подборка пересчитана по актуальной афише.'
              : 'Подборка пересчитана по сохранённому снимку афиши.');
        } else {
          setScreen('quiz');
          setNotice(restored.hasUnrecoverableAnswers
            ? 'Не удалось восстановить ответы из ссылки. Пройдите опрос заново.'
            : '');
        }
      })
      .catch(() => {
        if (id !== requestId.current || controller.signal.aborted) return;
        setStatus('error');
      });
  }, []);

  useEffect(() => {
    load();
    return () => {
      requestId.current += 1;
      requestController.current?.abort();
    };
  }, [load]);

  const quizState = useMemo(
    () => catalog
      ? normalizeQuizState(catalog.questions, answers, catalog.answersByKey)
      : { answers: {}, visibleQuestions: [] },
    [catalog, answers],
  );

  const ranking = useMemo(
    () => catalog ? rankPerformances(catalog, answers) : null,
    [catalog, answers],
  );

  useEffect(() => {
    setShareMessage('');
    setShareUrl('');
    setAdditionalResultsCount(0);
  }, [answers, screen]);

  useEffect(() => {
    if (additionalResultsCount > 0) {
      additionalResults.current?.querySelectorAll('a')[additionalResultsCount - 10]?.focus();
    }
  }, [additionalResultsCount]);

  useEffect(() => {
    if (currentIndex >= quizState.visibleQuestions.length) {
      setCurrentIndex(Math.max(0, quizState.visibleQuestions.length - 1));
    }
  }, [currentIndex, quizState.visibleQuestions.length]);

  useEffect(() => {
    if (status === 'ready') focusTarget.current?.focus();
  }, [status, screen, currentIndex]);

  const restart = () => {
    if (catalog) window.history.replaceState(null, '', answersUrl(catalog, {}));
    setAnswers({});
    setCurrentIndex(0);
    setNotice('');
    setScreen('quiz');
  };

  const showResults = (nextAnswers) => {
    window.history.replaceState(null, '', answersUrl(catalog, nextAnswers));
    setNotice('');
    setScreen('results');
  };

  const chooseAnswer = (parameter, answerKey) => {
    const { answers: nextAnswers, visibleQuestions } = normalizeQuizState(
      catalog.questions,
      { ...answers, [parameter]: answerKey },
      catalog.answersByKey,
    );
    setAnswers(nextAnswers);
    if (currentIndex < visibleQuestions.length - 1) setCurrentIndex(currentIndex + 1);
    else showResults(nextAnswers);
  };

  const goBack = () => {
    if (screen === 'results') {
      setNotice('');
      setCurrentIndex(Math.max(0, quizState.visibleQuestions.length - 1));
      setScreen('quiz');
    } else if (currentIndex > 0) {
      setCurrentIndex(currentIndex - 1);
    }
  };

  const share = async () => {
    const url = answersUrl(catalog, quizState.answers).toString();
    setShareUrl('');
    setShareMessage('');

    if (navigator.share) {
      try {
        await navigator.share({ title: 'Моя подборка спектаклей', url });
        setShareMessage('Ссылка готова.');
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }

    try {
      await navigator.clipboard.writeText(url);
      setShareMessage('Ссылка скопирована.');
    } catch {
      setShareUrl(url);
      setShareMessage('Скопируйте ссылку ниже.');
    }
  };

  if (status === 'loading') {
    return <main className="app app--centered"><h1>Загружаем афишу…</h1><p>Ещё несколько секунд.</p></main>;
  }

  if (status === 'error') {
    return (
      <main className="app app--centered">
        <h1>Не получилось загрузить афишу</h1>
        <p>Проверьте соединение и попробуйте ещё раз.</p>
        <button className="button" type="button" onClick={load}>Повторить</button>
      </main>
    );
  }

  const currentQuestion = quizState.visibleQuestions[currentIndex];
  const selectedAnswerKey = answers[currentQuestion?.parameter];
  const canGoBack = currentIndex > 0 || screen === 'results';

  return (
    <main className={`app app--${screen}`}>
      {canGoBack && (
        <button className="back-button" type="button" onClick={goBack} aria-label="Назад">
          <BackIcon />
        </button>
      )}

      <header className="header">
        <h1>Какой спектакль<br className="mobile-break" /> вам подойдет</h1>
        <p>Тест от Т—Ж из нескольких вопросов</p>
      </header>

      {source === 'snapshot' && (
        <p className="notice" role="status">Онлайн-таблица недоступна. Используем сохранённый снимок афиши.</p>
      )}
      {notice && <p className="notice" role="status">{notice}</p>}

      {screen === 'quiz' && currentQuestion && (
        <section className="quiz">
          <fieldset key={currentQuestion.parameter}>
            <legend ref={focusTarget} tabIndex={-1}>{currentQuestion.text}</legend>
            <div className="answers">
              {currentQuestion.answers.map((answer) => (
                <button
                  className={`answer ${selectedAnswerKey === answer.key ? 'answer--selected' : ''}`}
                  type="button"
                  aria-pressed={selectedAnswerKey === answer.key}
                  key={answer.key}
                  onClick={() => chooseAnswer(currentQuestion.parameter, answer.key)}
                >
                  {answer.label}
                </button>
              ))}
            </div>
          </fieldset>
          {currentIndex > 0 && <button className="quiz__back" type="button" onClick={goBack}>Назад</button>}
        </section>
      )}

      {screen === 'results' && ranking && (
        <section className="results">
          <h2 className="results__title" ref={focusTarget} tabIndex={-1}>{ranking.allNeutral
            ? 'Вот спектакли, с которых хорошо начинать'
            : 'Вот какие спектакли мы советуем, опираясь на ваши ответы'}</h2>

          {ranking.items.length > 0 ? (
            <>
              <div className="performance-list performance-list--featured">
                {ranking.items.slice(0, 6).map(({ performance }) => (
                  <PerformanceCard performance={performance} featured key={performance['afisha-link']} />
                ))}
              </div>
              {additionalResultsCount > 0 && (
                <div className="performance-list performance-list--compact" ref={additionalResults}>
                  {ranking.items.slice(6, 6 + additionalResultsCount).map(({ performance }) => (
                    <PerformanceCard performance={performance} key={performance['afisha-link']} />
                  ))}
                </div>
              )}
              {additionalResultsCount < ranking.items.length - 6 && (
                <button className="more-button" type="button" onClick={() => setAdditionalResultsCount((count) => count + 10)}>Ещё</button>
              )}
            </>
          ) : (
            <div className="empty-results">
              <h2>Подходящих спектаклей не нашлось</h2>
              <p>Попробуйте пройти опрос ещё раз и изменить ответы.</p>
            </div>
          )}

          <div className="results__actions">
            <button className="button button--share" type="button" onClick={share}>Поделиться ссылкой на подборку</button>
            <button className="restart-button" type="button" onClick={restart}>Пройти тест еще раз</button>
          </div>
          {shareMessage && <p className="share-message" role="status">{shareMessage}</p>}
          {shareUrl && (
            <input className="share-url" type="text" readOnly aria-label="Ссылка на подборку" value={shareUrl} onFocus={(event) => event.target.select()} />
          )}
        </section>
      )}
    </main>
  );
}
