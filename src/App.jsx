import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadCatalog } from './lib/loadCatalog.js';
import {
  answerSummary,
  normalizeQuizState,
  pruneAnswers,
  rankPerformances,
  restoreAnswers,
} from './lib/quiz.js';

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
  return `${new Intl.NumberFormat('ru-RU').format(value)} ₽`;
}

function formatLength(performance) {
  const approximate = performance.meta_notes?.toLowerCase().includes('длительность');
  return `${approximate ? '≈' : ''}${performance.length} мин`;
}

function PerformanceCard({ performance, score, fullMatch }) {
  return (
    <article className="performance-card">
      <img src={performance.image} alt={`Афиша спектакля «${performance.name}»`} loading="lazy" />
      <div className="performance-card__body">
        <p className="performance-card__genre">{performance.genre}</p>
        <h3>{performance.name}</h3>
        <p className="performance-card__match">
          {fullMatch && 'Полное совпадение · '}Баллы: {score}
        </p>
        <p className="performance-card__meta">
          {performance.theatre}<br />
          {formatLength(performance)} · {performance.age} · от {formatPrice(performance.price)}
        </p>
        <p className="performance-card__description">{performance.description}</p>
        <a className="button button--secondary" href={performance['afisha-link']} target="_blank" rel="noreferrer">
          Подобрать дату в Афише
        </a>
      </div>
    </article>
  );
}

export default function App() {
  const [catalog, setCatalog] = useState(null);
  const [status, setStatus] = useState('loading');
  const [source, setSource] = useState('live');
  const [screen, setScreen] = useState('start');
  const [answers, setAnswers] = useState({});
  const [currentIndex, setCurrentIndex] = useState(0);
  const [notice, setNotice] = useState('');
  const [visibleCount, setVisibleCount] = useState(6);
  const [shareMessage, setShareMessage] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const requestId = useRef(0);
  const requestController = useRef(null);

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
          setScreen('start');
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
    setVisibleCount(6);
    setShareMessage('');
    setShareUrl('');
  }, [answers, screen]);

  useEffect(() => {
    if (currentIndex >= quizState.visibleQuestions.length) {
      setCurrentIndex(Math.max(0, quizState.visibleQuestions.length - 1));
    }
  }, [currentIndex, quizState.visibleQuestions.length]);

  const start = () => {
    setCurrentIndex(0);
    setScreen('quiz');
  };

  const restart = () => {
    if (catalog) window.history.replaceState(null, '', answersUrl(catalog, {}));
    setAnswers({});
    setCurrentIndex(0);
    setNotice('');
    setScreen('start');
  };

  const chooseAnswer = (parameter, answerKey) => {
    setAnswers((current) => pruneAnswers(
      catalog.questions,
      { ...current, [parameter]: answerKey },
      catalog.answersByKey,
    ));
  };

  const showResults = () => {
    const normalizedAnswers = pruneAnswers(catalog.questions, answers, catalog.answersByKey);
    setAnswers(normalizedAnswers);
    window.history.replaceState(null, '', answersUrl(catalog, normalizedAnswers));
    setNotice(source === 'live'
      ? 'Подборка пересчитана по актуальной афише.'
      : 'Подборка пересчитана по сохранённому снимку афиши.');
    setScreen('results');
  };

  const next = () => {
    if (!answers[currentQuestion?.parameter]) return;
    if (currentIndex < quizState.visibleQuestions.length - 1) setCurrentIndex(currentIndex + 1);
    else showResults();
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

  return (
    <main className="app">
      <header className="header">
        <span className="header__label">Театральный подборщик</span>
        {screen !== 'start' && <button className="text-button" type="button" onClick={restart}>Начать заново</button>}
      </header>

      {source === 'snapshot' && (
        <p className="notice" role="status">Онлайн-таблица недоступна. Используем сохранённый снимок афиши.</p>
      )}
      {notice && <p className="notice" role="status">{notice}</p>}

      {screen === 'start' && (
        <section className="start-screen">
          <h1>Какой спектакль вам подойдёт?</h1>
          <p>Ответьте на несколько вопросов о настроении и компании — мы подберём спектакли из московской афиши.</p>
          <p>Один вопрос — один ответ. Можно вернуться назад и изменить выбор.</p>
          <button className="button" type="button" onClick={start}>Начать подбор</button>
        </section>
      )}

      {screen === 'quiz' && currentQuestion && (
        <section className="quiz">
          <div className="progress" aria-label={`Вопрос ${currentIndex + 1} из ${quizState.visibleQuestions.length}`}>
            <div className="progress__track">
              <div
                className="progress__bar"
                style={{ width: `${((currentIndex + 1) / quizState.visibleQuestions.length) * 100}%` }}
              />
            </div>
            <span>Вопрос {currentIndex + 1} из {quizState.visibleQuestions.length}</span>
          </div>

          <fieldset>
            <legend>{currentQuestion.text}</legend>
            <div className="answers">
              {currentQuestion.answers.map((answer) => (
                <label className={`answer ${selectedAnswerKey === answer.key ? 'answer--selected' : ''}`} key={answer.key}>
                  <input
                    type="radio"
                    name={currentQuestion.parameter}
                    value={answer.key}
                    checked={selectedAnswerKey === answer.key}
                    onChange={() => chooseAnswer(currentQuestion.parameter, answer.key)}
                  />
                  <span>{answer.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="quiz__controls">
            <button
              className="button button--secondary"
              type="button"
              disabled={currentIndex === 0}
              onClick={() => setCurrentIndex(currentIndex - 1)}
            >
              Назад
            </button>
            <button className="button" type="button" disabled={!selectedAnswerKey} onClick={next}>
              {currentIndex === quizState.visibleQuestions.length - 1 ? 'Показать спектакли' : 'Далее'}
            </button>
          </div>
        </section>
      )}

      {screen === 'results' && ranking && (
        <section className="results">
          <h1>{ranking.allNeutral ? 'Спектакли, с которых хорошо начинать' : 'Ваша подборка спектаклей'}</h1>
          <p>{ranking.allNeutral
            ? 'Вы выбрали нейтральные ответы, поэтому сначала показываем редакционные рекомендации.'
            : 'Совпадения с вашими ответами — выше в подборке.'}</p>

          <div className="results__actions">
            <button className="button button--secondary" type="button" onClick={share}>Поделиться ссылкой</button>
            <button className="button button--secondary" type="button" onClick={restart}>Начать заново</button>
          </div>
          {shareMessage && <p role="status">{shareMessage}</p>}
          {shareUrl && (
            <input className="share-url" type="text" readOnly value={shareUrl} onFocus={(event) => event.target.select()} />
          )}

          <details className="answer-summary">
            <summary>Ваши ответы</summary>
            <ul>{answerSummary(catalog, answers).map((item) => <li key={item.key}>{item.label}</li>)}</ul>
          </details>

          {ranking.items.length > 0 ? (
            <>
              <div className="performance-list">
                {ranking.items.slice(0, visibleCount).map(({ performance, score, fullMatch }) => (
                  <PerformanceCard
                    performance={performance}
                    score={score}
                    fullMatch={fullMatch}
                    key={performance['afisha-link']}
                  />
                ))}
              </div>
              {visibleCount < ranking.items.length && (
                <button className="button button--more" type="button" onClick={() => setVisibleCount(visibleCount + 6)}>
                  Ещё
                </button>
              )}
            </>
          ) : (
            <div className="empty-results">
              <h2>Подходящих спектаклей не нашлось</h2>
              <p>Попробуйте пройти опрос ещё раз и изменить ответы.</p>
              <button className="button" type="button" onClick={restart}>Начать заново</button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
