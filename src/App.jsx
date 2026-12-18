import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cardBadges } from './lib/badges.js';
import { loadCatalog } from './lib/loadCatalog.js';
import { getMaxQuizLength, normalizeQuizState, rankPerformances, restoreAnswers } from './lib/quiz.js';

const SNAPSHOT_URLS = {
  performances: `${import.meta.env.BASE_URL}data/performances.csv`,
  tags: `${import.meta.env.BASE_URL}data/tags.csv`,
};

const LAYOUTS = ['default', 'mixed', 'tile'];

function initialLayout() {
  const routeLayout = window.location.pathname.match(/\/([123])\/?$/)?.[1];
  if (routeLayout) return LAYOUTS[Number(routeLayout) - 1];
  const value = new URLSearchParams(window.location.search).get('layout');
  return LAYOUTS.includes(value) ? value : 'default';
}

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

function ShareIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12h14m-6-6 6 6-6 6" />
    </svg>
  );
}

function RestartIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m8 7-5 5 5 5m8-10 5 5-5 5M3 12h18" />
    </svg>
  );
}

function PerformanceCard({ performance, featured = false, compact = false }) {
  const { cashback, lowStock } = cardBadges(performance, compact);
  const cashbackLabel = cashback && `Кэшбэк ${new Intl.NumberFormat('ru-RU').format(cashback)}%`;
  const accessibilityLabel = [
    performance.name,
    lowStock && 'Успейте купить',
    cashbackLabel,
    'подробнее в Афише',
  ].filter(Boolean).join(' — ');
  const badges = (
    <>
      {lowStock && <span className="badge badge--low-stock">Успейте купить</span>}
      {cashback && (
        <span className="badge badge--cashback">
          <span className="badge__cashback-icon" aria-hidden="true" />
          {new Intl.NumberFormat('ru-RU').format(cashback)}%
        </span>
      )}
    </>
  );

  if (featured) {
    return (
      <a
        className="performance-card performance-card--featured"
        href={performance['afisha-link']}
        target="_blank"
        rel="noreferrer"
        aria-label={accessibilityLabel}
      >
        <img src={performance.image} alt="" loading="lazy" />
        {badges}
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
      aria-label={accessibilityLabel}
    >
      <div className="performance-card__image">
        <img src={performance.image} alt="" loading="lazy" />
        {badges}
      </div>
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
  const [screen, setScreen] = useState('quiz');
  const [answers, setAnswers] = useState({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [maxProgressStep, setMaxProgressStep] = useState(1);
  const [shareMessage, setShareMessage] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [layout] = useState(initialLayout);
  const [visibleCount, setVisibleCount] = useState(6);
  const requestId = useRef(0);
  const requestController = useRef(null);
  const focusTarget = useRef(null);
  const loadMoreTarget = useRef(null);

  const load = useCallback(() => {
    const id = ++requestId.current;
    requestController.current?.abort();
    const controller = new AbortController();
    requestController.current = controller;
    setStatus('loading');

    loadCatalog({ snapshotUrls: SNAPSHOT_URLS, signal: controller.signal })
      .then((result) => {
        if (id !== requestId.current) return;
        const restored = restoreAnswers(result.catalog, new URLSearchParams(window.location.search));
        setCatalog(result.catalog);
        setAnswers(restored.answers);
        setCurrentIndex(0);
        setMaxProgressStep(restored.hasResults ? getMaxQuizLength(result.catalog.questions) : 1);
        setStatus('ready');

        if (restored.hasResults) {
          window.history.replaceState(null, '', answersUrl(result.catalog, restored.answers));
          setScreen('results');
        } else {
          setScreen('quiz');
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
  const quizLength = useMemo(
    () => catalog ? getMaxQuizLength(catalog.questions) : 0,
    [catalog],
  );

  const ranking = useMemo(
    () => catalog ? rankPerformances(catalog, answers) : null,
    [catalog, answers],
  );

  useEffect(() => {
    setShareMessage('');
    setShareUrl('');
    setVisibleCount(6);
  }, [answers, screen]);

  const hasMore = Boolean(ranking && visibleCount < ranking.items.length);
  useEffect(() => {
    const target = loadMoreTarget.current;
    if (!target || screen !== 'results' || !hasMore) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisibleCount((count) => Math.min(count + 10, ranking.items.length));
      }
    }, { rootMargin: '200px 0px' });
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasMore, ranking, screen]);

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
    setMaxProgressStep(1);
    setScreen('quiz');
  };

  const showResults = (nextAnswers) => {
    window.history.replaceState(null, '', answersUrl(catalog, nextAnswers));
    setMaxProgressStep(quizLength);
    setScreen('results');
  };

  const chooseAnswer = (parameter, answerKey) => {
    const { answers: nextAnswers, visibleQuestions } = normalizeQuizState(
      catalog.questions,
      { ...answers, [parameter]: answerKey },
      catalog.answersByKey,
    );
    setAnswers(nextAnswers);
    if (currentIndex < visibleQuestions.length - 1) {
      setMaxProgressStep((maximum) => Math.max(maximum, currentIndex + 2));
      setCurrentIndex(currentIndex + 1);
    } else showResults(nextAnswers);
  };

  const goBack = () => {
    if (screen === 'results') {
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
  const progressStep = maxProgressStep;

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

      {screen === 'quiz' && currentQuestion && (
        <>
          <div className="quiz-progress">
            <div
              className="quiz-progress__track"
              role="progressbar"
              aria-label="Прогресс теста"
              aria-valuemin={0}
              aria-valuemax={quizLength}
              aria-valuenow={progressStep}
              aria-valuetext={`${progressStep} из ${quizLength}`}
            >
              <span style={{ width: `${progressStep / quizLength * 100}%` }} />
            </div>
            <span className="quiz-progress__label">{progressStep}/{quizLength}</span>
          </div>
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
        </>
      )}

      {screen === 'results' && ranking && (
        <section className="results">
          <h2 className="results__title" ref={focusTarget} tabIndex={-1}>{ranking.allNeutral
            ? 'Вот спектакли, с которых хорошо начинать'
            : 'Вот какие спектакли мы советуем, опираясь на ваши ответы'}</h2>

          <div className="results__actions">
            <button className="button button--share" type="button" onClick={share}>
              Поделиться подборкой <ShareIcon />
            </button>
            <button className="restart-button" type="button" onClick={restart} aria-label="Ещё раз">
              <RestartIcon />
            </button>
          </div>
          {shareMessage && <p className="share-message" role="status">{shareMessage}</p>}
          {shareUrl && (
            <input className="share-url" type="text" readOnly aria-label="Ссылка на подборку" value={shareUrl} onFocus={(event) => event.target.select()} />
          )}

          {ranking.items.length > 0 ? (
            <>
              <div className={`performance-list performance-list--${layout}`}>
                {ranking.items.slice(0, 6).map(({ performance }, index) => (
                  <PerformanceCard
                    performance={performance}
                    featured={layout === 'default' || (layout === 'mixed' && (index === 0 || index === 3))}
                    compact={layout === 'tile' || (layout === 'mixed' && index !== 0 && index !== 3)}
                    key={performance['afisha-link']}
                  />
                ))}
              </div>
              {ranking.items.length > 6 && <h3 className="results__subtitle">Что ещё можете посмотреть</h3>}
              {visibleCount > 6 && (
                <div className="performance-list performance-list--compact">
                  {ranking.items.slice(6, visibleCount).map(({ performance }) => (
                    <PerformanceCard performance={performance} compact key={performance['afisha-link']} />
                  ))}
                </div>
              )}
              {hasMore && <div className="load-more" ref={loadMoreTarget} aria-hidden="true" />}
            </>
          ) : (
            <div className="empty-results">
              <h2>Подходящих спектаклей не нашлось</h2>
              <p>Попробуйте пройти опрос ещё раз и изменить ответы.</p>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
