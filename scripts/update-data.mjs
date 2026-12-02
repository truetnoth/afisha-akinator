import { mkdir, writeFile } from 'node:fs/promises';
import { LIVE_CSV_URLS, parseCatalog } from '../src/lib/catalog.js';

async function download(url) {
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}: ${url}`);
  return response.text();
}

const [performancesCsv, tagsCsv] = await Promise.all([
  download(LIVE_CSV_URLS.performances),
  download(LIVE_CSV_URLS.tags),
]);
const catalog = parseCatalog(performancesCsv, tagsCsv);

await mkdir(new URL('../public/data/', import.meta.url), { recursive: true });
await Promise.all([
  writeFile(new URL('../public/data/performances.csv', import.meta.url), performancesCsv),
  writeFile(new URL('../public/data/tags.csv', import.meta.url), tagsCsv),
]);

console.log(`Snapshot updated: ${catalog.performances.length} performances, ${catalog.questions.length} questions.`);
