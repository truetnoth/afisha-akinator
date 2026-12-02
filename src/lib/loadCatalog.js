import { LIVE_CSV_URLS, parseCatalog } from './catalog.js';

async function fetchCsvPair(urls, fetchImpl, signal) {
  const [performancesResponse, tagsResponse] = await Promise.all([
    fetchImpl(urls.performances, { cache: 'no-store', signal }),
    fetchImpl(urls.tags, { cache: 'no-store', signal }),
  ]);

  if (!performancesResponse.ok || !tagsResponse.ok) {
    throw new Error(`CSV request failed: ${performancesResponse.status}/${tagsResponse.status}`);
  }

  const [performancesCsv, tagsCsv] = await Promise.all([
    performancesResponse.text(),
    tagsResponse.text(),
  ]);
  return parseCatalog(performancesCsv, tagsCsv);
}

async function fetchWithTimeout(urls, fetchImpl, timeoutMs, parentSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort(parentSignal.reason);
  if (parentSignal?.aborted) abort();
  else parentSignal?.addEventListener('abort', abort, { once: true });

  const timeout = setTimeout(() => {
    const error = new Error('CSV request timed out');
    error.name = 'TimeoutError';
    controller.abort(error);
  }, timeoutMs);

  try {
    return await fetchCsvPair(urls, fetchImpl, controller.signal);
  } finally {
    clearTimeout(timeout);
    parentSignal?.removeEventListener('abort', abort);
  }
}

export async function loadCatalog({ fetchImpl = fetch, snapshotUrls, signal, timeoutMs = 8000 }) {
  try {
    const catalog = await fetchWithTimeout(LIVE_CSV_URLS, fetchImpl, timeoutMs, signal);
    return { catalog, source: 'live', error: null };
  } catch (liveError) {
    if (signal?.aborted) throw liveError;
    try {
      const catalog = await fetchWithTimeout(snapshotUrls, fetchImpl, timeoutMs, signal);
      return { catalog, source: 'snapshot', error: liveError };
    } catch (snapshotError) {
      throw new AggregateError([liveError, snapshotError], 'Unable to load live CSV or snapshot');
    }
  }
}
