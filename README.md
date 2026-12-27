# Nai Dracinema 🎬

Website nonton **drama pendek China sub Indo** bergaya Netflix (glass gradasi gelap):
hero unggulan berganti otomatis, baris Populer / Trending / Rilis Terbaru, katalog
6.000+ drama, pencarian, filter **416 genre**, detail drama (poster, sinopsis,
jumlah episode, genre), favorit (tersimpan di browser), dan tombol **Nonton**
yang membuka halaman drama di sumber aslinya (Dracinema).

## Cara kerja

API Dracinema tidak mengizinkan akses langsung dari browser (CORS diblokir +
butuh API key), jadi datanya diambil **server-side** secara berkala:

1. `scraper/dracinema.js` — scraper asli oleh **Fauzan**
   ([channel WhatsApp](https://whatsapp.com/channel/0029Vb9noMi1dAwBYFjvAx26)),
   watermark dipertahankan persis, jangan diubah/dihapus.
2. `scripts/update-data.mjs` — menjalankan scraper (beranda, populer, trending,
   rilis terbaru, semua 416 halaman genre) lalu menulis `data/*.json`
   (katalog gabungan ±6.173 drama).
3. GitHub Actions `update-data.yml` — menjalankan update tiap 6 jam dan
   meng-commit JSON terbaru.
4. `index.html` — website statis yang membaca `data/*.json`;
   pencarian & filter genre berjalan di sisi browser dari katalog itu.
5. GitHub Actions `deploy-pages.yml` — deploy otomatis ke GitHub Pages
   setiap push ke `main` (termasuk commit data dari workflow update).

## Player internal

Player resmi Dracinema memakai `POST /api/playback {movieKey, episode}`
(header `X-API-Key` sama dengan scraper) yang mengembalikan token JWT berisi
`data.detail.videoUrls` (MP4/HLS per kualitas), `data.meta.totalEps`, dan
subtitle WebVTT untuk sebagian provider. Endpoint itu menolak Origin selain
dracinema.com, jadi browser di GitHub Pages tidak bisa memanggilnya langsung.

Solusinya: `scripts/playback.mjs` + `scripts/update-streams.mjs` mem-prefetch
stream **30 drama teratas** (populer + trending + terbaru, semua episode) ke
`data/streams/<movieId>.json` lewat GitHub Actions tiap **2 jam** — URL stream
bertanda tangan kedaluwarsa terpendek ±4 jam. Website memutarnya di player
internal (MP4 langsung, HLS via hls.js, pilihan kualitas, grid episode,
prev/next, auto-next, subtitle, riwayat Lanjut Nonton). Drama di luar
cakupan / stream kedaluwarsa otomatis fallback ke deep-link episode
`https://www.dracinema.com/play/<slug>-<movieId>/<episode>`.

## Deploy ke GitHub Pages

1. Buat repo GitHub (mis. `nai-dracinema`), lalu push folder ini ke branch `main`.
2. Di repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Selesai — workflow `deploy-pages.yml` menerbitkan website di
   `https://<username>.github.io/nai-dracinema/`.
4. (Opsional) Jalankan workflow **Update Data Dracinema** sekali secara manual
   dari tab Actions untuk memastikan data ter-refresh; setelah itu otomatis
   tiap 6 jam.

## Jalankan lokal

```bash
npm install
npm run update-data   # ambil data terbaru ke data/*.json
npx serve .           # atau server statis apa pun
```

## Struktur

```
index.html                  website (satu file, tanpa build)
data/*.json                 katalog hasil scraper (diperbarui Actions)
scraper/dracinema.js        scraper Fauzan (watermark jangan diubah)
scripts/update-data.mjs     pengambil data -> data/*.json
scripts/test-scraper.mjs    tes live semua fungsi scraper
.github/workflows/          update data terjadwal + deploy Pages
```

## Kredit

Scraper Dracinema oleh **Fauzan** — WhatsApp 6285933887116 ·
https://whatsapp.com/channel/0029Vb9noMi1dAwBYFjvAx26
