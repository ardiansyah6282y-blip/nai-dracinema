// Prefetch URL stream untuk drama teratas (populer + trending + terbaru),
// karena /api/playback menolak Origin selain dracinema.com sehingga browser
// di GitHub Pages tidak bisa mengambil stream saat runtime.
//
// URL stream bertanda tangan dan kedaluwarsa (terpendek teramati ±4 jam),
// jadi workflow ini dijalankan tiap 2 jam. Cakupan dibatasi STREAM_LIMIT
// drama (default 30) — bukan seluruh katalog 6.173 drama × semua episode
// yang akan jadi ratusan ribu request. Drama di luar cakupan tetap bisa
// ditonton lewat deep-link episode di dracinema.com dari website.
import fs from 'node:fs/promises';
import { fetchPlayback, streamExpiry } from './playback.mjs';

const LIMIT = Number(process.env.STREAM_LIMIT || 30);
const dataDir = new URL('../data/', import.meta.url);
const streamsDir = new URL('streams/', dataDir);
await fs.mkdir(streamsDir, { recursive: true });

const read = async name => JSON.parse(await fs.readFile(new URL(name, dataDir), 'utf8'));
const [popular, trending, latest] = await Promise.all([
  read('popular.json').catch(() => ({ items: [] })),
  read('trending.json').catch(() => ({ items: [] })),
  read('latest.json').catch(() => ({ items: [] }))
]);

const selected = [];
const seen = new Set();
for (const item of [...popular.items.slice(0, 30), ...trending.items, ...latest.items.slice(0, 20)]) {
  if (!item?.movieId || seen.has(item.movieId)) continue;
  seen.add(item.movieId);
  selected.push(item);
  if (selected.length >= LIMIT) break;
}
console.log('prefetch stream untuk', selected.length, 'drama');

async function mapPool(items, size, fn) {
  let idx = 0;
  const out = new Array(items.length);
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      out[i] = await fn(items[i], i).catch(e => { console.error(items[i]?.movieId, e.message); return null; });
    }
  }));
  return out;
}

const index = {};
let okDrama = 0, okEps = 0, failEps = 0;

await mapPool(selected, 2, async item => {
  const first = await fetchPlayback(item.movieId, 1);
  const total = first.releasedEps || first.totalEps || item.episodeCount || 1;
  const eps = Array.from({ length: total }, (_, i) => i + 1);
  const results = await mapPool(eps, 2, async ep => {
    await new Promise(r => setTimeout(r, 350)); // jeda anti rate-limit
    const s = ep === 1 ? first : await fetchPlayback(item.movieId, ep);
    return {
      ep,
      chapterName: s.chapterName,
      qualities: s.qualities,
      ...(s.subtitle && s.subtitle.length < 40000 ? { subtitle: s.subtitle } : {})
    };
  });
  const episodes = results.filter(Boolean);
  okEps += episodes.length;
  failEps += total - episodes.length;
  if (!episodes.length) return;
  const expiries = episodes.map(e => streamExpiry(e.qualities)).filter(Boolean).sort();
  const doc = {
    movieId: item.movieId,
    title: first.title || item.title,
    cover: first.cover || item.cover || '',
    totalEps: first.totalEps, releasedEps: first.releasedEps,
    updatedAt: new Date().toISOString(),
    // Tanpa parameter kedaluwarsa yang dikenal, anggap 3 jam (di bawah
    // masa berlaku terpendek yang teramati) supaya player fallback tepat waktu.
    expiresAt: expiries[0] || new Date(Date.now() + 3 * 3600e3).toISOString(),
    episodes
  };
  await fs.writeFile(new URL(item.movieId + '.json', streamsDir), JSON.stringify(doc));
  index[item.movieId] = { totalEps: doc.totalEps, releasedEps: doc.releasedEps, expiresAt: doc.expiresAt, episodes: episodes.length };
  okDrama++;
  console.log(item.movieId, doc.title, episodes.length + '/' + total, 'episode, kedaluwarsa', doc.expiresAt);
});

// Buang file stream drama yang sudah keluar dari cakupan supaya repo ramping.
for (const f of await fs.readdir(streamsDir)) {
  if (f.endsWith('.json') && !index[f.slice(0, -5)]) await fs.unlink(new URL(f, streamsDir));
}
await fs.writeFile(new URL('streams-index.json', dataDir), JSON.stringify({
  updatedAt: new Date().toISOString(), count: okDrama, items: index
}));
console.log('SELESAI drama', okDrama, 'episode ok', okEps, 'gagal', failEps);
