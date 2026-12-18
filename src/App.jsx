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

function RestartIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M19.5 10.5C20.052 10.5 20.5 10.948 20.5 11.5L20.5 12.701C20.5 13.524 20.501 14.202 20.456 14.752C20.41 15.314 20.312 15.831 20.064 16.317C19.681 17.069 19.069 17.681 18.316 18.065C17.831 18.312 17.314 18.41 16.752 18.456C16.202 18.501 15.524 18.5 14.7 18.5L8.25 18.5L8.25 19.126C8.25 19.885 7.405 20.338 6.773 19.917L4.334 18.29C3.77 17.914 3.77 17.086 4.334 16.71L6.773 15.083L6.894 15.015C7.507 14.72 8.25 15.163 8.25 15.874L8.25 16.5L14.7 16.5C15.557 16.5 16.139 16.5 16.589 16.463C17.027 16.427 17.252 16.362 17.408 16.283C17.784 16.091 18.09 15.785 18.282 15.409C18.362 15.252 18.427 15.027 18.463 14.589C18.5 14.139 18.5 13.557 18.5 12.701L18.5 11.5C18.5 10.948 18.948 10.5 19.5 10.5ZM15.75 3.874C15.75 3.116 16.595 2.663 17.227 3.083L19.666 4.71C20.23 5.086 20.23 5.914 19.666 6.29L17.227 7.917L17.106 7.986C16.493 8.28 15.75 7.837 15.75 7.126L15.75 6.5L9.3 6.5C8.443 6.5 7.861 6.501 7.411 6.537C6.973 6.573 6.748 6.638 6.592 6.718C6.216 6.91 5.909 7.216 5.718 7.592C5.638 7.748 5.573 7.973 5.537 8.411C5.5 8.861 5.5 9.444 5.5 10.3L5.5 11.5C5.5 12.052 5.052 12.5 4.5 12.5C3.948 12.5 3.5 12.052 3.5 11.5L3.5 10.3C3.5 9.477 3.499 8.799 3.544 8.248C3.59 7.686 3.688 7.169 3.936 6.684C4.319 5.931 4.931 5.319 5.684 4.936C6.169 4.689 6.686 4.59 7.248 4.544C7.798 4.499 8.476 4.5 9.3 4.5L15.75 4.5L15.75 3.874Z" />
    </svg>
  );
}

function PerformanceCard({ performance, featured = false }) {
  const [hasImage, setHasImage] = useState(false);
  const { cashback, lowStock } = cardBadges(performance);
  const cashbackLabel = cashback && `Кэшбэк ${new Intl.NumberFormat('ru-RU').format(cashback)}%`;
  const accessibilityLabel = [
    performance.name,
    lowStock && 'Успейте купить',
    cashbackLabel,
    'подробнее в Афише',
  ].filter(Boolean).join(' — ');
  const cashbackBadge = cashback && (
    <span className="badge badge--cashback">
      <span className="badge__cashback-icon" aria-hidden="true" />
      {new Intl.NumberFormat('ru-RU').format(cashback)}%
    </span>
  );
  const badges = (
    <>
      {lowStock && <span className="badge badge--low-stock">Успейте купить</span>}
      {!featured && cashbackBadge}
    </>
  );

  if (featured) {
    return (
      <a
        className={`performance-card performance-card--featured${hasImage ? ' performance-card--with-image' : ''}`}
        href={performance['afisha-link']}
        target="_blank"
        rel="noreferrer"
        aria-label={accessibilityLabel}
      >
        <img
          src={performance.image}
          alt=""
          loading="lazy"
          onLoad={() => setHasImage(true)}
          onError={() => setHasImage(false)}
        />
        {badges}
        <div className="performance-card__body">
          <h3>{performance.name}</h3>
          <p className="performance-card__theatre">{performance.theatre}</p>
          <p className="performance-card__dates">{formatDates(performance.date)}</p>
          <p className="performance-card__description">{performance.description}</p>
          <div className="performance-card__details">
            <span className="performance-card__price">{formatPrice(performance.price)}</span>
            {cashbackBadge}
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
              Поделиться подборкой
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
                    key={performance['afisha-link']}
                  />
                ))}
              </div>
              {ranking.items.length > 6 && <h3 className="results__subtitle">Что ещё можете посмотреть</h3>}
              {visibleCount > 6 && (
                <div className="performance-list performance-list--compact">
                  {ranking.items.slice(6, visibleCount).map(({ performance }) => (
                    <PerformanceCard performance={performance} key={performance['afisha-link']} />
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
