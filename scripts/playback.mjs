// Lapisan playback Dracinema (file baru, scraper asli Fauzan tidak diubah).
//
// Endpoint resmi yang dipakai player dracinema.com (ditemukan dari pola
// network player + verifikasi live 2026-12-28):
//   POST https://www.dracinema.com/api/playback
//   Header: X-API-Key (sama dengan scraper), Origin/Referer dracinema.com
//   Body:   { "movieKey": "<movieId>", "episode": <n> }
//   Balasan: { token: "<JWT>" } — payload JWT (tanpa verifikasi signature,
//   hanya dibaca) berisi data.meta {movieName, cover, totalEps, releasedEps},
//   data.detail {chapterId, chapterName, videoUrls:[{quality,url}]},
//   subtitle (WebVTT inline untuk sebagian provider), exp (token 5 menit;
//   URL stream bertanda tangan berlaku lebih lama, terpendek teramati ±4 jam).
//
// Catatan batas: endpoint menolak Origin selain dracinema.com
// (403 + CORS hanya untuk origin sendiri), jadi browser di GitHub Pages
// tidak bisa memanggilnya langsung. Karena itu stream di-prefetch
// server-side oleh GitHub Actions (scripts/update-streams.mjs).
import fs from 'node:fs';
import crypto from 'node:crypto';

const BASE = 'https://www.dracinema.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

// API key diturunkan dari scraper asli (watermark Fauzan) persis seperti
// mekanisme unlock di file itu, supaya key tidak ditulis plaintext di sini
// dan watermark tetap utuh. Kalau watermark diubah, fungsi ini ikut gagal.
function deriveApiKey() {
  const src = fs.readFileSync(new URL('../scraper/dracinema.js', import.meta.url), 'utf8');
  const head = src.replace(/\r\n/g, '\n').slice(0, 600);
  const pick = re => ((head.match(re) || [])[1] || '').trim();
  const metaField = name => ((src.match(new RegExp(name + ":\\s*'([^']*)'")) || [])[1] || '').trim();
  const payload = [
    pick(/Sumber\s*:\s*(\S+)/i),
    pick(/Dibuat\s+oleh\s*:\s*([^\n\r*]+)/i),
    pick(/Nomor\s*:\s*(\d+)/i),
    metaField('source'), metaField('author'), metaField('contact')
  ].join('|');
  const key = crypto.createHash('sha256').update(payload).digest();
  const hex = (src.match(/_API_KEY\s*=\s*_unlock\('([0-9a-f]+)'\)/i) || [])[1];
  if (!hex) throw new Error('Konstanta API key tidak ditemukan di scraper');
  const raw = Buffer.from(hex, 'hex');
  const out = Buffer.alloc(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw[i] ^ key[i % key.length];
  return out.toString('utf8');
}
let cachedKey = null;
const apiKey = () => (cachedKey ??= deriveApiKey());

const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function fetchPlayback(movieId, episode = 1, { retries = 4 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(BASE + '/api/playback', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': apiKey(),
          'User-Agent': UA,
          Origin: BASE,
          Referer: `${BASE}/play/${movieId}/${episode}`
        },
        body: JSON.stringify({ movieKey: movieId, episode }),
        signal: AbortSignal.timeout(20000)
      });
      const json = await res.json().catch(() => null);
      if (json?.error === 'rate_limited') {
        // Kuota playback per IP/key cepat habis saat burst (teramati
        // rate_limited setelah ±150 request sukses): tunggu lebih lama.
        await sleep(15000 * (attempt + 1));
        throw new Error('playback rate_limited');
      }
      if (!res.ok) throw new Error('playback HTTP ' + res.status);
      if (!json?.token) throw new Error('playback tanpa token');
      const part = json.token.split('.')[1];
      const payload = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
      const data = payload?.data || {};
      const detail = data.detail || {};
      const qualities = (detail.videoUrls || [])
        .filter(v => v?.url)
        .map(v => ({ quality: Number(v.quality) || null, url: String(v.url) }))
        .sort((a, b) => (b.quality || 0) - (a.quality || 0));
      if (!qualities.length) { const e=new Error('playback tanpa videoUrls'); e.debug={detailKeys:Object.keys(detail),meta:data.meta,provider:payload.providerCode}; throw e; }
      return {
        movieId,
        episode,
        title: data.meta?.movieName || '',
        cover: data.meta?.cover || '',
        totalEps: data.meta?.totalEps || null,
        releasedEps: data.meta?.releasedEps || null,
        chapterName: detail.chapterName || ('Episode ' + episode),
        qualities,
        subtitle: typeof payload.subtitle === 'string' && payload.subtitle.startsWith('WEBVTT')
          ? payload.subtitle : null,
        providerCode: payload.providerCode || null
      };
    } catch (e) {
      lastErr = e;
      if (attempt < retries) await sleep(800 * (attempt + 1));
    }
  }
  throw lastErr;
}

// Daftar episode: jumlah resmi dari meta playback episode 1.
export async function getEpisodes(movieId) {
  const first = await fetchPlayback(movieId, 1);
  const total = first.releasedEps || first.totalEps || 1;
  return {
    movieId, title: first.title, cover: first.cover,
    totalEps: first.totalEps, releasedEps: first.releasedEps,
    episodes: Array.from({ length: total }, (_, i) => i + 1),
    first
  };
}

export async function getStream(movieId, episode = 1) {
  return fetchPlayback(movieId, episode);
}

// Perkiraan kedaluwarsa URL stream dari parameter tanda tangan yang dikenal.
export function streamExpiry(urls) {
  let min = null;
  for (const { url } of urls) {
    try {
      const u = new URL(url);
      for (const k of ['Expires', 'expires', 'exp', 'ts']) {
        const v = Number(u.searchParams.get(k));
        if (v > 1e9 && v < 1e11) min = min === null ? v : Math.min(min, v);
      }
      const auth = u.searchParams.get('auth_key');
      if (auth) {
        const v = Number(auth.split('-')[0]);
        if (v > 1e9) min = min === null ? v : Math.min(min, v);
      }
    } catch {}
  }
  return min ? new Date(min * 1000).toISOString() : null;
}
