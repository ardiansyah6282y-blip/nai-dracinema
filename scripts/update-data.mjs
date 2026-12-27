import fs from 'node:fs/promises';
import * as s from '../scraper/dracinema.js';

const out = new URL('../data/', import.meta.url);
await fs.mkdir(out, { recursive: true });
const write = async (name, obj) => {
  await fs.writeFile(new URL(name, out), JSON.stringify(obj));
  console.log(name, Array.isArray(obj) ? obj.length : (obj.items?.length ?? obj.genres?.length ?? ''));
};
const slugify = t => String(t||'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');

const [home, popular, trending, latest, genresRes] = await Promise.all([
  s.getHome().catch(e => { console.error('home', e.message); return {featured:[],popular:[],genres:[],cards:[]}; }),
  s.getPopular(500), s.getTrending(), s.getLatest(300), s.getGenres()
]);

// Katalog gabungan, diperkaya genre dari semua halaman genre (konkurensi terbatas)
const catalog = new Map();
const add = (item, genreName) => {
  if (!item?.movieId || !item?.title) return;
  const cur = catalog.get(item.movieId) || { ...item, genres: item.genres || [] };
  for (const k of ['cover','synopsis','episodeCount','url','provider','publishedAt'])
    if (!cur[k] && item[k]) cur[k] = item[k];
  const gs = new Set(cur.genres || []);
  (item.genres || []).forEach(g => gs.add(g));
  if (genreName) gs.add(genreName);
  cur.genres = [...gs];
  catalog.set(item.movieId, cur);
};
[...home.featured, ...home.popular, ...home.cards, ...popular.items, ...trending.items, ...latest.items].forEach(i => add(i));

const genres = genresRes.genres;
let idx = 0, ok = 0, fail = 0;
async function worker() {
  while (idx < genres.length) {
    const g = genres[idx++];
    try {
      const r = await s.getByGenre(g.slug, { limit: 50 });
      r.items.forEach(i => add(i, g.name));
      ok++;
    } catch (e) { fail++; console.error('genre', g.slug, e.message); }
    if ((ok + fail) % 50 === 0) console.log(`genre ${ok+fail}/${genres.length} katalog=${catalog.size}`);
  }
}
await Promise.all(Array.from({length: 5}, worker));

const catalogArr = [...catalog.values()];
await write('home.json', home);
await write('popular.json', popular);
await write('trending.json', trending);
await write('latest.json', latest);
await write('genres.json', genresRes);
await write('catalog.json', { count: catalogArr.length, items: catalogArr });
await write('meta.json', {
  updatedAt: new Date().toISOString(),
  source: home.source || 'https://www.dracinema.com',
  counts: { featured: home.featured.length, popular: popular.count, trending: trending.count,
            latest: latest.count, genres: genres.length, catalog: catalogArr.length,
            genrePagesOk: ok, genrePagesFail: fail }
});
console.log('SELESAI katalog', catalogArr.length, 'genre ok', ok, 'gagal', fail);
