import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadCatalog } from '../src/lib/loadCatalog.js';
import { hangingFetch } from './fixtures.js';

const [performancesCsv, tagsCsv] = await Promise.all([
  readFile(new URL('../public/data/performances.csv', import.meta.url), 'utf8'),
  readFile(new URL('../public/data/tags.csv', import.meta.url), 'utf8'),
]);
const snapshotUrls = {
  performances: 'snapshot-performances',
  tags: 'snapshot-tags',
};

function snapshotFetch(url) {
  return Promise.resolve(new Response(url === snapshotUrls.performances ? performancesCsv : tagsCsv));
}

test('a hanging live request times out and falls back to the snapshot', async () => {
  const result = await loadCatalog({
    fetchImpl: (url, options) => url.startsWith('https://docs.google.com/')
      ? hangingFetch(url, options)
      : snapshotFetch(url),
    snapshotUrls,
    timeoutMs: 20,
  });
  assert.equal(result.source, 'snapshot');
  assert.equal(result.catalog.performances.length, 100);
  assert.equal(result.error.name, 'TimeoutError');
});

test('an external abort does not start a fallback request', async () => {
  const controller = new AbortController();
  let snapshotRequests = 0;
  const pending = loadCatalog({
    fetchImpl: (url, options) => {
      if (!url.startsWith('https://docs.google.com/')) {
        snapshotRequests += 1;
        return snapshotFetch(url);
      }
      return hangingFetch(url, options);
    },
    snapshotUrls,
    signal: controller.signal,
    timeoutMs: 1000,
  });
  controller.abort(new Error('Cancelled'));
  await assert.rejects(pending, /Cancelled/);
  assert.equal(snapshotRequests, 0);
});

test('two timed-out sources reject so the UI can offer a retry', async () => {
  await assert.rejects(
    loadCatalog({ fetchImpl: hangingFetch, snapshotUrls, timeoutMs: 10 }),
    (error) => {
      assert.equal(error.name, 'AggregateError');
      assert.equal(error.errors.length, 2);
      return true;
    },
  );
});
