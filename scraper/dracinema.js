/**
 * Sumber      : https://whatsapp.com/channel/0029Vb9noMi1dAwBYFjvAx26
 * Dibuat oleh : Fauzan
 * Nomor       : 6285933887116  (https://wa.me/6285933887116)
 *
 * Jangan hapus atau ubah watermark di atas, atau script ini otomatis tidak berjalan.
 */

import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import axios from 'axios';
import * as cheerio from 'cheerio';

export const meta = {
  name: 'dracinema',
  description: 'Scraper Dracinema (dracinema.com): beranda, drama populer, trending, pencarian berpaginasi, 400+ genre, filter genre, dan rilis terbaru RSS',
  author: 'Fauzan',
  contact: '6285933887116',
  source: 'https://whatsapp.com/channel/0029Vb9noMi1dAwBYFjvAx26'
};

const _SIG_TAG = '25e28b3844618c4d';
const _SELF_PATH = fileURLToPath(import.meta.url.split('?')[0]);

function _readWmState() {
  try {
    const head = fs.readFileSync(_SELF_PATH, 'utf8').replace(/\r\n/g, '\n').slice(0, 600);
    const pick = (re) => ((head.match(re) || [])[1] || '').trim();
    const payload = [
      pick(/Sumber\s*:\s*(\S+)/i),
      pick(/Dibuat\s+oleh\s*:\s*([^\n\r*]+)/i),
      pick(/Nomor\s*:\s*(\d+)/i),
      String(meta?.source || '').trim(),
      String(meta?.author || '').trim(),
      String(meta?.contact || '').trim()
    ].join('|');
    const key = crypto.createHash('sha256').update(payload).digest();
    const tag = crypto.createHash('sha256').update(key).digest().subarray(0, 8).toString('hex');
    return { ok: tag === _SIG_TAG, key };
  } catch {
    return { ok: false, key: Buffer.alloc(32) };
  }
}

function _unlock(hexStr) {
  const { ok, key } = _readWmState();
  const raw = Buffer.from(hexStr, 'hex');
  const out = Buffer.alloc(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ key[i % key.length];
  return { ok, value: out.toString('utf8') };
}

const _ORIG = _unlock('b0e7e21254962f9b0996c2e233e0a68c62f858b1ae542d7918');
const _API_KEY = _unlock('a0f1a52f43db64f80cbbc7bc36d69f9979da71aba92a732b');
const BASE_ORIGIN = _ORIG.value;
const HTTP_TIMEOUT = 20000;
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

function _verifyWm() {
  const st = _readWmState();
  if (!_ORIG.ok || !_API_KEY.ok || !st.ok || !/^https:\/\//.test(BASE_ORIGIN)) {
    throw new Error('Watermark script diubah atau dihapus. Script tidak dapat dijalankan.');
  }
}

const http = axios.create({
  timeout: HTTP_TIMEOUT,
  headers: {
    'User-Agent': USER_AGENT,
    'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7'
  }
});

http.interceptors.request.use((config) => {
  _verifyWm();
  return config;
});

function slugifyTitle(title) {
  return String(title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function parseProvider(movieId) {
  const m = String(movieId || '').match(/^([a-z]{2,4})_/i);
  return m ? m[1].toLowerCase() : null;
}

function cleanCoverUrl(raw) {
  const url = String(raw || '').trim();
  if (!url) return null;
  return url.replace(/\?w=\d+&q=\d+$/, '');
}

function buildMovieUrl(movieId, title) {
  const slug = slugifyTitle(title);
  return slug ? `${BASE_ORIGIN}/movie/${slug}-${movieId}` : `${BASE_ORIGIN}/movie/${movieId}`;
}

function parseMovieIdFromHref(href) {
  const clean = String(href || '').split('?')[0].replace(/\/+$/, '');
  const m = clean.match(/-([a-z]{2,4}_[a-zA-Z0-9]+)$/);
  if (m) return m[1];
  const tail = clean.split('/').pop() || '';
  return tail || null;
}

function normalizeApiItem(item) {
  const movieId = String(item?.movieId || item?.originalBookId || '').trim();
  const title = String(item?.title || item?.bookName || '').trim();
  const cover = cleanCoverUrl(item?.cover);
  const out = {
    movieId,
    provider: parseProvider(movieId),
    title,
    cover,
    url: buildMovieUrl(movieId, title)
  };
  if (typeof item?.introduction === 'string' && item.introduction.trim()) {
    out.synopsis = item.introduction.trim();
  }
  if (typeof item?.chapterCount === 'number' && Number.isFinite(item.chapterCount)) {
    out.episodeCount = item.chapterCount;
  }
  if (Array.isArray(item?.typeTwoNames) && item.typeTwoNames.length) {
    out.genres = item.typeTwoNames.map((g) => String(g).trim()).filter(Boolean);
  }
  if (typeof item?.sim === 'number' && Number.isFinite(item.sim)) {
    out.score = Number(item.sim.toFixed(4));
  }
  return out;
}

function extractNextRscChunks(html) {
  const chunks = [];
  const re = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
  let match;
  while ((match = re.exec(html)) !== null) {
    try {
      chunks.push(JSON.parse(`"${match[1]}"`));
    } catch {}
  }
  return chunks.join('');
}

function extractRscMoviesArrays(rscText) {
  const results = [];
  let cursor = 0;
  while (cursor < rscText.length) {
    const marker = rscText.indexOf('"movies":[', cursor);
    if (marker === -1) break;
    const arrStart = marker + '"movies":'.length;
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let i = arrStart; i < rscText.length; i++) {
      const ch = rscText[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
      } else {
        if (ch === '"') inStr = true;
        else if (ch === '[') depth++;
        else if (ch === ']') {
          depth--;
          if (depth === 0) {
            end = i + 1;
            break;
          }
        }
      }
    }
    if (end !== -1) {
      try {
        const parsed = JSON.parse(rscText.slice(arrStart, end));
        if (Array.isArray(parsed) && parsed.length) {
          results.push(parsed.map(normalizeApiItem));
        }
      } catch {}
      cursor = end;
    } else {
      cursor = arrStart + 1;
    }
  }
  return results;
}

function parseMovieCardsFromHtml(html) {
  const $ = cheerio.load(html);
  const seen = new Set();
  const items = [];
  $('a[href^="/movie/"]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (!href || seen.has(href)) return;
    seen.add(href);
    const img = $(el).find('img').first();
    const title = (img.attr('alt') || $(el).text() || '').replace(/\s+/g, ' ').trim();
    const movieId = parseMovieIdFromHref(href);
    const cover = cleanCoverUrl(img.attr('src'));
    if (!movieId || !title) return;
    items.push({
      movieId,
      provider: parseProvider(movieId),
      title,
      cover,
      url: new URL(href, BASE_ORIGIN).toString()
    });
  });
  return items;
}

async function apiGet(pathname, params = {}) {
  _verifyWm();
  const { data } = await http.get(`${BASE_ORIGIN}${pathname}`, {
    params,
    headers: {
      Accept: 'application/json',
      Referer: `${BASE_ORIGIN}/`,
      'X-API-Key': _API_KEY.value
    }
  });
  return data;
}

export async function getHome() {
  _verifyWm();
  const { data: html } = await http.get(`${BASE_ORIGIN}/`, {
    headers: { Accept: 'text/html,application/xhtml+xml' }
  });
  const rsc = extractNextRscChunks(html);
  const sections = extractRscMoviesArrays(rsc);
  const $ = cheerio.load(html);
  const genres = [];
  const seenGenres = new Set();
  $('a[href^="/genre/"]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    const slug = href.replace(/^\/genre\//, '').replace(/\/+$/, '');
    const name = $(el).text().replace(/\s+/g, ' ').trim();
    if (!slug || !name || seenGenres.has(slug)) return;
    seenGenres.add(slug);
    genres.push({ name, slug, url: `${BASE_ORIGIN}/genre/${slug}` });
  });

  const featured = sections[0] || [];
  const popular = sections[1] || [];
  const cards = parseMovieCardsFromHtml(html);

  return {
    source: BASE_ORIGIN,
    featured,
    popular,
    genres,
    cards
  };
}

export async function getPopular(limit = 50) {
  const res = await apiGet('/api/popular');
  const list = Array.isArray(res?.data) ? res.data.map(normalizeApiItem) : [];
  const cap = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Number(limit) : list.length;
  return {
    total: list.length,
    count: Math.min(list.length, cap),
    items: list.slice(0, cap)
  };
}

export async function getTrending() {
  const res = await apiGet('/api/trending');
  const list = Array.isArray(res?.data) ? res.data.map(normalizeApiItem) : [];
  return {
    count: list.length,
    items: list
  };
}

export async function searchDrama(keyword, { page = 1 } = {}) {
  const q = String(keyword || '').trim();
  if (q.length < 2) {
    throw new Error('Kata kunci pencarian minimal 2 karakter.');
  }
  const pageNum = Math.max(1, Number(page) || 1);
  const res = await apiGet('/api/search', { keyword: q, page: pageNum });
  const items = Array.isArray(res?.data) ? res.data.map(normalizeApiItem) : [];
  return {
    keyword: res?.keyword || q,
    page: Number(res?.page) || pageNum,
    count: items.length,
    hasMore: typeof res?.hasMore === 'boolean' ? res.hasMore : items.length >= 12,
    items
  };
}

export async function getGenres() {
  _verifyWm();
  const { data: html } = await http.get(`${BASE_ORIGIN}/collections`, {
    headers: { Accept: 'text/html,application/xhtml+xml' }
  });
  const $ = cheerio.load(html);
  const seen = new Set();
  const genres = [];
  $('a[href^="/genre/"]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    const slug = href.replace(/^\/genre\//, '').replace(/\/+$/, '');
    const name = $(el).text().replace(/\s+/g, ' ').trim();
    if (!slug || !name || seen.has(slug)) return;
    seen.add(slug);
    genres.push({ name, slug, url: `${BASE_ORIGIN}/genre/${slug}` });
  });
  return {
    count: genres.length,
    genres
  };
}

export async function getByGenre(genreSlug, { limit = 50 } = {}) {
  _verifyWm();
  const slug = String(genreSlug || '')
    .trim()
    .replace(/^https?:\/\/[^/]+\/genre\//i, '')
    .replace(/^\/?genre\//i, '')
    .replace(/\/+$/, '');
  if (!slug) {
    throw new Error('Slug genre wajib diisi, contoh: romantis');
  }
  const url = `${BASE_ORIGIN}/genre/${encodeURIComponent(slug)}`;
  const { data: html } = await http.get(url, {
    headers: { Accept: 'text/html,application/xhtml+xml' }
  });
  const $ = cheerio.load(html);
  const heading = $('h1').first().text().replace(/\s+/g, ' ').trim() || slug;
  const allItems = parseMovieCardsFromHtml(html);
  const cap = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Number(limit) : allItems.length;
  return {
    genre: heading,
    slug,
    url,
    total: allItems.length,
    count: Math.min(allItems.length, cap),
    items: allItems.slice(0, cap)
  };
}

export async function getLatest(limit = 30) {
  _verifyWm();
  const { data: xml } = await http.get(`${BASE_ORIGIN}/rss.xml`, {
    headers: { Accept: 'application/rss+xml,application/xml,text/xml' }
  });
  const $ = cheerio.load(xml, { xmlMode: true });
  const items = [];
  $('item').each((_, el) => {
    const rawTitle = $(el).find('title').first().text().trim();
    const link = $(el).find('link').first().text().trim();
    const description = $(el).find('description').first().text().trim();
    const pubDate = $(el).find('pubDate').first().text().trim();
    const movieId = parseMovieIdFromHref(link);
    const epMatch = rawTitle.match(/\bFull\s+(\d+)\s+Episode\b/i);
    const title = rawTitle
      .replace(/\s+Sub\s+Indo\s+Full\s+\d+\s+Episode$/i, '')
      .replace(/\s+Full\s+\d+\s+Episode$/i, '')
      .trim();
    items.push({
      movieId,
      provider: parseProvider(movieId),
      title: title || rawTitle,
      ...(epMatch ? { episodeCount: Number(epMatch[1]) } : {}),
      synopsis: description,
      publishedAt: pubDate ? new Date(pubDate).toISOString() : null,
      url: link
    });
  });
  const cap = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Number(limit) : items.length;
  return {
    total: items.length,
    count: Math.min(items.length, cap),
    items: items.slice(0, cap)
  };
}

export default {
  meta,
  getHome,
  getPopular,
  getTrending,
  searchDrama,
  getGenres,
  getByGenre,
  getLatest
};

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [, , cmd = 'home', arg = ''] = process.argv;
  const run = async () => {
    if (cmd === 'popular') return getPopular(Number(arg) || 20);
    if (cmd === 'trending') return getTrending();
    if (cmd === 'search') return searchDrama(arg || 'cinta');
    if (cmd === 'genres') return getGenres();
    if (cmd === 'genre') return getByGenre(arg || 'romantis');
    if (cmd === 'latest') return getLatest(Number(arg) || 20);
    return getHome();
  };
  run()
    .then((res) => console.log(JSON.stringify(res, null, 2)))
    .catch((err) => {
      console.error(err.message || err);
      process.exit(1);
    });
}
